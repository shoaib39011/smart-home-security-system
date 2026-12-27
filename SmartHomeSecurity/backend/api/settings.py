import random
import re
from datetime import datetime, timedelta
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from typing import Optional
from sqlalchemy.orm import Session
from ..database.session import get_db
from ..database.settings_manager import load_settings, save_settings, get_master_pin
from ..models.models import TempPin
from ..arduino.service import arduino_service
from ..security.two_factor import two_factor_manager
from ..notifications.telegram_service import detect_telegram_chat_id, send_test_telegram

router = APIRouter()

KEYPAD_PIN_RE = re.compile(r"^[0-9A-D]{4,6}$")


class SettingsPayload(BaseModel):
    auto_lock_duration: Optional[int] = Field(None, ge=1, le=86400, description="Auto-lock duration in seconds")
    confidence_threshold: Optional[float] = Field(None, ge=0.1, le=1.0)
    camera_index: Optional[int] = Field(None, ge=0)
    arduino_port: Optional[str] = None
    theme: Optional[str] = None
    master_pin: Optional[str] = None
    two_factor_enabled: Optional[bool] = None
    telegram_enabled: Optional[bool] = None
    telegram_bot_token: Optional[str] = None
    telegram_chat_id: Optional[str] = None
    telegram_username: Optional[str] = None
    alert_on_unknown: Optional[bool] = None
    alert_on_unlock: Optional[bool] = None
    alert_on_failed_pin: Optional[bool] = None


class TempPinCreatePayload(BaseModel):
    label: str = Field(..., min_length=1, max_length=40)
    pin: Optional[str] = None
    valid_minutes: Optional[int] = Field(None, ge=1, le=43200)
    max_uses: Optional[int] = Field(None, ge=1, le=1000)


class TelegramDetectPayload(BaseModel):
    bot_token: Optional[str] = None
    username: Optional[str] = None


class TelegramTestPayload(BaseModel):
    bot_token: Optional[str] = None
    chat_id: Optional[str] = None


@router.get("/")
def get_all_settings():
    """Retrieve currently persisted system settings."""
    return load_settings()


@router.post("/")
def update_system_settings(payload: SettingsPayload):
    """Update settings persistently and notify connected services."""
    updates = payload.model_dump(exclude_unset=True, exclude_none=True)
    if "master_pin" in updates:
        pin_val = str(updates["master_pin"]).strip().upper()
        if not KEYPAD_PIN_RE.match(pin_val):
            raise HTTPException(
                status_code=400,
                detail="Master PIN must be 4 to 6 characters using digits 0-9 (or A-D)."
            )
        updates["master_pin"] = pin_val

    if "telegram_username" in updates:
        updates["telegram_username"] = str(updates["telegram_username"]).strip().lstrip("@")
    if "telegram_bot_token" in updates:
        updates["telegram_bot_token"] = str(updates["telegram_bot_token"]).strip()
    if "telegram_chat_id" in updates:
        updates["telegram_chat_id"] = str(updates["telegram_chat_id"]).strip()
    if "theme" in updates:
        t_val = str(updates["theme"]).strip().lower()
        if t_val == "dark":
            updates["theme"] = "Dark"
        elif t_val in ("liquid glass", "liquid-glass", "liquid"):
            updates["theme"] = "Liquid Glass"
        else:
            updates["theme"] = "Light"

    saved = save_settings(updates)

    if updates.get("two_factor_enabled") is False:
        two_factor_manager.clear()

    # If port changed, update arduino_service dynamically
    if "arduino_port" in updates and updates["arduino_port"]:
        arduino_service.set_port(updates["arduino_port"])

    return {
        "success": True,
        "message": "Settings updated successfully",
        "settings": saved
    }


@router.post("/telegram/detect-chat")
def telegram_detect_chat(payload: TelegramDetectPayload):
    """Validate Telegram bot token and auto-detect chat_id from recent /start message or @username."""
    current = load_settings()
    token = (payload.bot_token if payload.bot_token is not None else current.get("telegram_bot_token") or "").strip()
    username = payload.username if payload.username is not None else current.get("telegram_username")
    result = detect_telegram_chat_id(token, username)
    if not result.get("success"):
        raise HTTPException(status_code=400, detail=result.get("detail", "Could not detect Telegram chat."))
    return result


@router.post("/telegram/test")
def telegram_send_test(payload: TelegramTestPayload):
    """Send a test Telegram message to verify mobile alerts."""
    result = send_test_telegram(payload.bot_token, payload.chat_id)
    if not result.get("success"):
        raise HTTPException(status_code=400, detail=result.get("detail", "Failed to send test alert."))
    return result


@router.get("/temp-pins")
def list_temp_pins(db: Session = Depends(get_db)):
    """List all temporary / guest PINs with their current status."""
    now = datetime.now()
    pins = db.query(TempPin).order_by(TempPin.created_at.desc()).all()
    result = []
    dirty = False
    for tp in pins:
        expired = tp.expires_at is not None and now > tp.expires_at
        exhausted = tp.max_uses is not None and tp.uses_count >= tp.max_uses
        if tp.is_active and (expired or exhausted):
            tp.is_active = False
            dirty = True
        status = "Active" if tp.is_active else ("Expired" if expired else ("Used Up" if exhausted else "Revoked"))
        result.append({
            "id": tp.id,
            "label": tp.label,
            "pin": tp.pin,
            "expires_at": tp.expires_at.isoformat() if tp.expires_at else None,
            "max_uses": tp.max_uses,
            "uses_count": tp.uses_count,
            "is_active": tp.is_active,
            "status": status,
            "created_at": tp.created_at.isoformat() if tp.created_at else None
        })
    if dirty:
        db.commit()
    return {"temp_pins": result}


@router.post("/temp-pins")
def create_temp_pin(payload: TempPinCreatePayload, db: Session = Depends(get_db)):
    """Create a new temporary / guest PIN."""
    if payload.pin and payload.pin.strip():
        pin_val = payload.pin.strip().upper()
        if not KEYPAD_PIN_RE.match(pin_val):
            raise HTTPException(
                status_code=400,
                detail="Temporary PIN must be 4 to 6 characters using digits 0-9 (or A-D)."
            )
    else:
        pin_val = "".join(str(random.randint(0, 9)) for _ in range(6))

    if pin_val == get_master_pin():
        raise HTTPException(status_code=400, detail="Temporary PIN cannot match the Master PIN.")

    expires_at = datetime.now() + timedelta(minutes=payload.valid_minutes) if payload.valid_minutes else None
    tp = TempPin(
        label=payload.label.strip(),
        pin=pin_val,
        expires_at=expires_at,
        max_uses=payload.max_uses,
        uses_count=0,
        is_active=True
    )
    db.add(tp)
    db.commit()
    db.refresh(tp)
    return {
        "success": True,
        "temp_pin": {
            "id": tp.id,
            "label": tp.label,
            "pin": tp.pin,
            "expires_at": tp.expires_at.isoformat() if tp.expires_at else None,
            "max_uses": tp.max_uses,
            "uses_count": tp.uses_count,
            "is_active": tp.is_active,
            "status": "Active"
        }
    }


@router.delete("/temp-pins/{pin_id}")
def delete_temp_pin(pin_id: int, db: Session = Depends(get_db)):
    """Delete a temporary PIN."""
    tp = db.query(TempPin).filter(TempPin.id == pin_id).first()
    if not tp:
        raise HTTPException(status_code=404, detail="Temporary PIN not found.")
    db.delete(tp)
    db.commit()
    return {"success": True, "message": "Temporary PIN deleted"}
