"""
Arduino API Router  –  /api/arduino/…
======================================
Exposes Arduino / physical lock status to the frontend, and provides
endpoints that the frontend can call for manual lock/unlock (keypad-PIN
validation lives here too so the existing unlock-passcode flow reuses it).
"""

import os
import time
import logging
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session
from pydantic import BaseModel
from datetime import datetime

from ..database.session import get_db
from ..models.models import VisitorLog
from ..arduino.service import arduino_service
from ..security.two_factor import two_factor_manager
from ..notifications.telegram_service import send_telegram_alert
from . import video as video_module       # for system_enabled check

logger = logging.getLogger(__name__)

router = APIRouter()

MAX_FAILED_ATTEMPTS = 5
LOCKOUT_DURATION = 60          # seconds
_failed_attempts: int = 0
_lockout_until: float = 0.0


# ── Status endpoint ───────────────────────────────────────────────────────────

@router.get("/status")
def get_arduino_status():
    """
    Returns Arduino connection state and physical lock state.
    Frontend polls this alongside /api/users/status.
    """
    s = arduino_service.status()
    lock = s["lock_state"]
    connected = s["arduino_connected"]

    return {
        "arduino_connected": connected,
        "lock_state": lock if connected else "UNKNOWN",
        "door_unlocked": (lock == "UNLOCKED") and connected,
        "configured_port": arduino_service._port or "AUTO"
    }


@router.get("/debug-logs")
def get_debug_logs():
    """Returns recent raw serial RX/TX communication lines."""
    return {
        "connected": arduino_service.arduino_connected,
        "port": getattr(arduino_service, "_port", "AUTO"),
        "lock_state": arduino_service.lock_state,
        "recent_logs": getattr(arduino_service, "recent_logs", [])
    }


@router.get("/ports")
def get_available_ports():
    """Returns available COM ports and current configuration."""
    return {
        "ports": arduino_service.list_ports(),
        "configured_port": arduino_service._port or "AUTO"
    }


class PortConfigPayload(BaseModel):
    port: str


@router.post("/configure-port")
def configure_port(payload: PortConfigPayload):
    """Update COM port (e.g. 'COM3' or 'AUTO')."""
    arduino_service.set_port(payload.port)
    return {
        "success": True,
        "configured_port": arduino_service._port or "AUTO",
        "message": f"Port configured to {payload.port}"
    }


# ── Manual lock ───────────────────────────────────────────────────────────────

@router.post("/lock")
def manual_lock():
    if not arduino_service.arduino_connected:
        raise HTTPException(status_code=503, detail="Arduino not connected")
    two_factor_manager.clear()
    video_module.door_unlocked_until = 0
    arduino_service.lock()
    return {"success": True, "message": "Lock command sent"}


# ── Keypad PIN validation ─────────────────────────────────────────────────────

class PinPayload(BaseModel):
    pin: str


@router.post("/validate-pin")
def validate_pin(payload: PinPayload, db: Session = Depends(get_db)):
    """
    Validates a PIN submitted from the Arduino keypad.
    Backend-side only – Arduino never sees whether a PIN is master or guest.
    """
    global _failed_attempts, _lockout_until

    if not video_module.system_enabled:
        arduino_service.access_denied()
        raise HTTPException(status_code=403, detail="System is OFF")

    if time.time() < _lockout_until:
        remaining = int(_lockout_until - time.time())
        arduino_service.access_denied()
        raise HTTPException(
            status_code=429,
            detail=f"Too many failed attempts. Locked out for {remaining}s"
        )

    pin = payload.pin.strip().upper()

    from ..database.settings_manager import verify_pin, consume_temp_pin, is_two_factor_enabled
    matched = verify_pin(db, pin)
    if matched:
        _failed_attempts = 0
        actor_name = matched["actor_name"]
        status_str = matched["status_str"]
        temp_pin_id = matched["temp_pin_id"]

        if is_two_factor_enabled():
            tfa_res = two_factor_manager.on_pin_verified(
                db,
                actor_name=actor_name,
                status_str=status_str,
                temp_pin_id=temp_pin_id,
                source="Physical Keypad",
            )
            if tfa_res["action"] == "AWAIT_FACE":
                _log_event(
                    db,
                    actor_name,
                    "2FA PIN Verified (Awaiting Face)",
                    1.0,
                    features="2FA Step 1: Physical Keypad PIN accepted, awaiting face scan",
                )
                return {
                    "success": True,
                    "two_factor_pending": True,
                    "message": "PIN accepted. Scan face to complete 2FA unlock.",
                }

            face_name = tfa_res["face_name"]
            lock_duration = _grant_access(
                db,
                f"{face_name} ({actor_name})",
                tfa_res["status_str"],
                use_face_unlock=True,
                face_name=face_name,
                features="Two-Factor Auth: Face + Physical Keypad PIN",
            )
            snap = _capture_snapshot("pin_2fa")
            send_telegram_alert(
                title="Door Unlocked (2FA: Face + Keypad)",
                details=f"User: {face_name}\nPIN: {actor_name}\nAuto-lock: {lock_duration}s",
                image_abs_path=snap,
                event_type="unlock",
            )
            return {"success": True, "two_factor_pending": False, "message": "2FA Verified & Unlocked"}

        # Standard single-factor PIN unlock
        consume_temp_pin(db, temp_pin_id)
        lock_duration = _grant_access(db, actor_name, status_str)
        snap = _capture_snapshot("pin_keypad")
        send_telegram_alert(
            title="Door Unlocked (Physical Keypad)",
            details=f"Method: {actor_name}\nAuto-lock: {lock_duration}s",
            image_abs_path=snap,
            event_type="unlock",
        )
        return {"success": True, "two_factor_pending": False, "message": f"{actor_name} accepted"}

    # ── Failed attempt ────────────────────────────────────────────────────────
    _failed_attempts += 1
    logger.warning("Failed PIN attempt #%d", _failed_attempts)
    snap = _capture_snapshot("failed_pin")
    if _failed_attempts >= MAX_FAILED_ATTEMPTS:
        _lockout_until = time.time() + LOCKOUT_DURATION
        _failed_attempts = 0
        arduino_service.send_command("ACCESS_DENIED")
        _log_event(db, "Keypad User", "Keypad Lockout (Too Many Failed PINs)", 0.0)
        send_telegram_alert(
            title="Security Alert: Keypad Lockout",
            details=f"{MAX_FAILED_ATTEMPTS} consecutive invalid PIN attempts on the physical keypad. Locked out for {LOCKOUT_DURATION}s.",
            image_abs_path=snap,
            event_type="failed_pin",
        )
        raise HTTPException(status_code=429, detail="Too many failed attempts – locked out")

    arduino_service.access_denied()
    _log_event(db, "Keypad User", "Failed PIN Attempt", 0.0)
    send_telegram_alert(
        title="Security Alert: Failed PIN Attempt",
        details=f"Invalid PIN entered on physical keypad (attempt {_failed_attempts}/{MAX_FAILED_ATTEMPTS}).",
        image_abs_path=snap,
        event_type="failed_pin",
    )
    raise HTTPException(status_code=401, detail="Invalid PIN")


def _capture_snapshot(prefix: str):
    """Best-effort snapshot of the current camera frame for Telegram alerts."""
    frame = getattr(video_module, "current_raw_frame", None)
    if frame is None:
        return None
    try:
        import cv2
        filename = f"{prefix}_{int(time.time())}.jpg"
        filepath = os.path.join(video_module.IMAGES_DIR, filename)
        cv2.imwrite(filepath, frame)
        return filepath
    except Exception:
        return None


def _grant_access(
    db: Session,
    name: str,
    status_str: str,
    use_face_unlock: bool = False,
    face_name: str = "",
    features: str = "Physical Keypad Authentication",
) -> int:
    """Sends UNLOCK to Arduino with dynamic duration and logs the event."""
    from ..database.settings_manager import get_auto_lock_duration
    lock_duration = get_auto_lock_duration()
    video_module.door_unlocked_until = time.time() + lock_duration
    if use_face_unlock:
        arduino_service.unlock(face_name, duration_sec=lock_duration)
    else:
        arduino_service.access_granted(duration_sec=lock_duration)
    _log_event(db, name, status_str, 1.0, features=features)
    return lock_duration


def _log_event(
    db: Session,
    name: str,
    status: str,
    confidence: float,
    features: str = "Physical Keypad Authentication",
):
    now = datetime.now()
    try:
        entry = VisitorLog(
            recognized_name=name,
            status=status,
            confidence=confidence,
            timestamp=now,
            entry_time=now,
            exit_time=None,
            clothing_color="N/A (Keypad Entry)",
            features=features,
            image_path=None,
            face_image_path=None,
        )
        db.add(entry)
        db.commit()
    except Exception as exc:
        logger.error("Log event error: %s", exc)


# ── Callback wired up at import time ─────────────────────────────────────────

def _handle_keypad_pin(pin: str):
    """Called by ArduinoService when a keypad PIN arrives."""
    from ..database.session import SessionLocal
    db = SessionLocal()
    try:
        payload = PinPayload(pin=pin)
        validate_pin(payload, db)
    except HTTPException:
        pass
    except Exception as exc:
        logger.error("Keypad PIN handler error: %s", exc)
        arduino_service.access_denied()
    finally:
        db.close()


arduino_service.on_pin_received(_handle_keypad_pin)
