"""
Arduino API Router  –  /api/arduino/…
======================================
Exposes Arduino / physical lock status to the frontend, and provides
endpoints that the frontend can call for manual lock/unlock (keypad-PIN
validation lives here too so the existing unlock-passcode flow reuses it).

Existing endpoints (/api/users/unlock-passcode, /api/video/state) are
NOT touched – this router only adds new routes.
"""

import time
import logging
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session
from pydantic import BaseModel
from datetime import datetime

from ..database.session import get_db
from ..models.models import VisitorLog
from ..arduino.service import arduino_service
from . import video as video_module       # for system_enabled check

logger = logging.getLogger(__name__)

router = APIRouter()

MASTER_PIN = "000000"          # 6-digit master PIN – never echoed in logs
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

    # If Arduino is disconnected, report lock state as UNKNOWN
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


# ── Manual lock (from frontend "Lock Now" button, if added) ──────────────────

@router.post("/lock")
def manual_lock():
    if not arduino_service.arduino_connected:
        raise HTTPException(status_code=503, detail="Arduino not connected")
    arduino_service.lock()
    return {"success": True, "message": "Lock command sent"}


# ── Keypad PIN validation (called internally by the service callback) ─────────
# Also exposed as an endpoint so future integrations can POST a PIN directly.

class PinPayload(BaseModel):
    pin: str


@router.post("/validate-pin")
def validate_pin(payload: PinPayload, db: Session = Depends(get_db)):
    """
    Validates a PIN submitted from the Arduino keypad.
    Backend-side only – Arduino never sees whether a PIN is master or guest.
    """
    global _failed_attempts, _lockout_until

    # Safety: system must be ON
    if not video_module.system_enabled:
        arduino_service.access_denied()
        raise HTTPException(status_code=403, detail="System is OFF")

    # Lockout check
    if time.time() < _lockout_until:
        remaining = int(_lockout_until - time.time())
        arduino_service.access_denied()
        raise HTTPException(
            status_code=429,
            detail=f"Too many failed attempts. Locked out for {remaining}s"
        )

    pin = payload.pin.strip().upper()

    # ── Master PIN & Temporary/Guest PINs ─────────────────────────────────────
    from ..database.settings_manager import verify_and_consume_pin
    matched = verify_and_consume_pin(db, pin)
    if matched:
        actor_name, status_str = matched
        _failed_attempts = 0
        _grant_access(db, actor_name, status_str)
        return {"success": True, "message": f"{actor_name} accepted"}

    # ── Failed attempt ────────────────────────────────────────────────────────
    _failed_attempts += 1
    logger.warning("Failed PIN attempt #%d", _failed_attempts)
    if _failed_attempts >= MAX_FAILED_ATTEMPTS:
        _lockout_until = time.time() + LOCKOUT_DURATION
        _failed_attempts = 0
        arduino_service.send_command("ACCESS_DENIED")
        raise HTTPException(status_code=429, detail="Too many failed attempts – locked out")

    arduino_service.access_denied()
    _log_event(db, "Keypad User", "Failed PIN Attempt", 0.0)
    raise HTTPException(status_code=401, detail="Invalid PIN")


def _grant_access(db: Session, name: str, status_str: str):
    """Sends UNLOCK to Arduino with dynamic duration and logs the event."""
    from ..database.settings_manager import get_auto_lock_duration
    lock_duration = get_auto_lock_duration()
    video_module.door_unlocked_until = time.time() + lock_duration
    arduino_service.access_granted(duration_sec=lock_duration)
    _log_event(db, name, status_str, 1.0)


def _log_event(db: Session, name: str, status: str, confidence: float):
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
            features="Physical Keypad Authentication",
            image_path=None,
            face_image_path=None,
        )
        db.add(entry)
        db.commit()
    except Exception as exc:
        logger.error("Log event error: %s", exc)


# ── Callback wired up at import time ─────────────────────────────────────────
# When Arduino sends KEY:<pin>, the service calls this function.

def _handle_keypad_pin(pin: str):
    """Called by ArduinoService when a keypad PIN arrives."""
    from ..database.session import SessionLocal
    db = SessionLocal()
    try:
        payload = PinPayload(pin=pin)
        validate_pin(payload, db)
    except HTTPException:
        pass   # Already handled inside validate_pin (sent ACCESS_DENIED)
    except Exception as exc:
        logger.error("Keypad PIN handler error: %s", exc)
        arduino_service.access_denied()
    finally:
        db.close()


arduino_service.on_pin_received(_handle_keypad_pin)

