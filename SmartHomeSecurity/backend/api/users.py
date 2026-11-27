from fastapi import APIRouter, Depends, HTTPException, UploadFile, File, Form
from sqlalchemy.orm import Session
from typing import List, Optional
import cv2
import numpy as np
from datetime import date, datetime
from pydantic import BaseModel

from ..database.session import get_db
from ..models.models import User, VisitorLog
from ..schemas.schemas import UserResponse, SystemStatusResponse
from ..recognition.engine import face_engine
from . import video
from ..arduino.service import arduino_service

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
        "today_unknown": unknown_count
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

    from ..database.settings_manager import verify_and_consume_pin, get_auto_lock_duration
    matched = verify_and_consume_pin(db, payload.passcode.strip().upper())
    if matched:
        actor_name, status_str = matched
        from .video import current_raw_frame, IMAGES_DIR
        import time, os
        image_path = None
        if current_raw_frame is not None:
            try:
                ts = int(time.time())
                filename = f"pin_unlock_{ts}.jpg"
                filepath = os.path.join(IMAGES_DIR, filename)
                cv2.imwrite(filepath, current_raw_frame)
                image_path = f"/images/{filename}"
            except Exception:
                image_path = None
                
        now_dt = datetime.now()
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
            face_image_path=image_path
        )
        db.add(log_entry)
        db.commit()
        return {"success": True, "message": f"Door Unlocked via {actor_name}!", "status": "UNLOCKED"}
    else:
        arduino_service.access_denied()
        raise HTTPException(status_code=401, detail="Invalid PIN Passcode. Access Denied.")
