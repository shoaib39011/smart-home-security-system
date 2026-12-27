from fastapi import APIRouter, Depends, HTTPException, UploadFile, File, Form
from sqlalchemy.orm import Session
from typing import List, Optional
import cv2
import numpy as np
from datetime import date, datetime
from pydantic import BaseModel

from ..database.session import get_db
from ..models.models import User, VisitorLog
from ..schemas.schemas import UserResponse
from ..recognition.engine import face_engine
from . import video
from ..arduino.service import arduino_service
from ..security.two_factor import two_factor_manager
from ..notifications.telegram_service import send_telegram_alert

router = APIRouter()


class PasscodeUnlock(BaseModel):
    passcode: str


@router.get("/status")
def get_system_status(db: Session = Depends(get_db)):
    registered = db.query(User).count()

    today = date.today()
    visitors = db.query(VisitorLog).filter(VisitorLog.timestamp >= today).all()

    recognized_count = len([v for v in visitors if "Recognized" in v.status or "Unlocked" in v.status])
    unknown_count = len([v for v in visitors if "Unknown" in v.status])

    import time as _time
    import math as _math
    from ..database.settings_manager import get_auto_lock_duration
    cfg_duration = get_auto_lock_duration()
    arduino_st = arduino_service.status()
    if arduino_st["arduino_connected"]:
        door_unlocked = (arduino_st["lock_state"] == "UNLOCKED")
        remaining = arduino_st["remaining_seconds"]
    else:
        door_unlocked = (_time.time() < video.door_unlocked_until)
        remaining = max(0, int(_math.ceil(video.door_unlocked_until - _time.time()))) if door_unlocked else 0

    tfa_state = two_factor_manager.get_state(
        door_unlocked=door_unlocked,
        system_enabled=video.system_enabled,
    )

    return {
        "status": "Online" if video.system_enabled else "Standby (OFF)",
        "system_enabled": video.system_enabled,
        "camera_active": video.camera is not None and video.camera.isOpened() and video.system_enabled,
        "motion_detected": video.motion_detected,
        "door_unlocked": door_unlocked,
        "arduino_connected": arduino_st["arduino_connected"],
        "physical_lock_state": arduino_st["lock_state"] if arduino_st["arduino_connected"] else "DISCONNECTED",
        "auto_lock_duration": cfg_duration,
        "remaining_seconds": remaining,
        "registered_users_count": registered,
        "today_recognized": recognized_count,
        "today_unknown": unknown_count,
        **tfa_state,
    }


@router.get("/", response_model=List[UserResponse])
def get_users(db: Session = Depends(get_db)):
    return db.query(User).all()


@router.post("/register")
async def register_user(
    user_id: str = Form(...),
    name: str = Form(...),
    email: Optional[str] = Form(None),
    images: List[UploadFile] = File(...),
    db: Session = Depends(get_db)
):
    existing = db.query(User).filter(User.user_id == user_id).first()
    if existing:
        raise HTTPException(status_code=400, detail="User ID already exists")

    embeddings = []

    for file in images:
        contents = await file.read()
        nparr = np.frombuffer(contents, np.uint8)
        img = cv2.imdecode(nparr, cv2.IMREAD_COLOR)

        if img is None:
            continue

        results = face_engine.recognize_faces(img)
        if len(results) == 0:
            continue
        if len(results) > 1:
            raise HTTPException(status_code=400, detail="Multiple faces detected in an image.")

        embeddings.append(results[0]["embedding"])

    if not embeddings:
        raise HTTPException(status_code=400, detail="No faces could be detected in the provided images.")

    avg_embedding = np.mean(embeddings, axis=0).tolist()

    new_user = User(
        user_id=user_id,
        name=name,
        email=email,
        embedding=avg_embedding,
        created_at=datetime.now()
    )

    db.add(new_user)
    db.commit()
    db.refresh(new_user)

    face_engine.load_known_faces(db.query(User).all())
    video.active_visitor_sessions.clear()

    return {
        "success": True,
        "message": f"User '{name}' registered successfully",
        "user_id": user_id,
        "name": name
    }


@router.post("/unlock-passcode")
def unlock_with_passcode(payload: PasscodeUnlock, db: Session = Depends(get_db)):
    if not video.system_enabled:
        raise HTTPException(status_code=403, detail="System is currently OFF. Please turn ON the system first.")

    from ..database.settings_manager import (
        verify_pin,
        consume_temp_pin,
        get_auto_lock_duration,
        is_two_factor_enabled,
    )

    matched = verify_pin(db, payload.passcode.strip().upper())
    if not matched:
        arduino_service.access_denied()
        send_telegram_alert(
            title="Failed PIN Attempt (Dashboard)",
            details="An invalid PIN was entered on the Dashboard keypad.",
            event_type="failed_pin",
        )
        raise HTTPException(status_code=401, detail="Invalid PIN Passcode. Access Denied.")

    actor_name = matched["actor_name"]
    status_str = matched["status_str"]
    temp_pin_id = matched["temp_pin_id"]

    from .video import current_raw_frame, IMAGES_DIR
    import time
    import os

    image_path = None
    image_abs_path = None
    if current_raw_frame is not None:
        try:
            ts = int(time.time())
            filename = f"pin_unlock_{ts}.jpg"
            filepath = os.path.join(IMAGES_DIR, filename)
            cv2.imwrite(filepath, current_raw_frame)
            image_path = f"/images/{filename}"
            image_abs_path = filepath
        except Exception:
            image_path = None
            image_abs_path = None

    now_dt = datetime.now()

    if is_two_factor_enabled():
        tfa_res = two_factor_manager.on_pin_verified(
            db,
            actor_name=actor_name,
            status_str=status_str,
            temp_pin_id=temp_pin_id,
            source="Dashboard Keypad",
        )
        if tfa_res["action"] == "AWAIT_FACE":
            log_entry = VisitorLog(
                recognized_name=actor_name,
                status="2FA PIN Verified (Awaiting Face)",
                confidence=1.0,
                timestamp=now_dt,
                entry_time=now_dt,
                exit_time=None,
                clothing_color="N/A (Keypad Entry)",
                features="2FA Step 1: Dashboard PIN accepted, awaiting face scan",
                image_path=image_path,
                face_image_path=image_path,
            )
            db.add(log_entry)
            db.commit()
            return {
                "success": True,
                "two_factor_pending": True,
                "message": "PIN verified! Please look at the camera within 20s to complete 2FA unlock.",
                "status": "AWAITING_FACE",
            }

        # 2FA Completed (Face + PIN)
        face_name = tfa_res["face_name"]
        lock_duration = get_auto_lock_duration()
        video.door_unlocked_until = time.time() + lock_duration
        arduino_service.unlock(face_name, duration_sec=lock_duration)

        exit_dt = datetime.fromtimestamp(now_dt.timestamp() + lock_duration)
        log_entry = VisitorLog(
            recognized_name=f"{face_name} ({actor_name})",
            status=tfa_res["status_str"],
            confidence=1.0,
            timestamp=now_dt,
            entry_time=now_dt,
            exit_time=exit_dt,
            clothing_color="N/A (2FA Verified)",
            features="Two-Factor Auth: Face + Dashboard Keypad PIN",
            image_path=image_path,
            face_image_path=image_path,
        )
        db.add(log_entry)
        db.commit()

        send_telegram_alert(
            title="Door Unlocked (2FA: Face + PIN)",
            details=f"User: {face_name}\nPIN: {actor_name}\nMethod: Face + Dashboard Keypad\nAuto-lock: {lock_duration}s",
            image_abs_path=image_abs_path,
            event_type="unlock",
        )
        return {
            "success": True,
            "two_factor_pending": False,
            "message": f"2FA Verified ({face_name} + PIN)! Door Unlocked.",
            "status": "UNLOCKED",
        }

    # Standard single-factor PIN unlock
    consume_temp_pin(db, temp_pin_id)
    lock_duration = get_auto_lock_duration()
    video.door_unlocked_until = time.time() + lock_duration
    arduino_service.access_granted(duration_sec=lock_duration)

    exit_dt = datetime.fromtimestamp(now_dt.timestamp() + lock_duration)

    log_entry = VisitorLog(
        recognized_name=actor_name,
        status=status_str,
        confidence=1.0,
        timestamp=now_dt,
        entry_time=now_dt,
        exit_time=exit_dt,
        clothing_color="N/A (Keypad Entry)",
        features="Dashboard Backup Keypad Access",
        image_path=image_path,
        face_image_path=image_path,
    )
    db.add(log_entry)
    db.commit()

    send_telegram_alert(
        title="Door Unlocked (Dashboard Keypad)",
        details=f"Method: {actor_name}\nAuto-lock: {lock_duration}s",
        image_abs_path=image_abs_path,
        event_type="unlock",
    )
    return {
        "success": True,
        "two_factor_pending": False,
        "message": f"Door Unlocked via {actor_name}!",
        "status": "UNLOCKED",
    }
