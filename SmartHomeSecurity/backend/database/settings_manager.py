import os
import json
import logging
from typing import Dict, Any, Optional

logger = logging.getLogger(__name__)

BASE_DIR = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
SETTINGS_FILE = os.path.join(BASE_DIR, "database", "settings.json")

DEFAULT_SETTINGS: Dict[str, Any] = {
    "auto_lock_duration": 5,           # in seconds (default: 5)
    "confidence_threshold": 0.80,
    "camera_index": 0,
    "arduino_port": "AUTO",
    "theme": "Light",
    "master_pin": "000000",            # 4-6 digit master PIN for keypad & backup unlock
    "two_factor_enabled": False,       # Require BOTH Face + PIN to unlock
    "telegram_enabled": False,
    "telegram_bot_token": "",
    "telegram_chat_id": "",
    "telegram_username": "",
    "alert_on_unknown": True,
    "alert_on_unlock": True,
    "alert_on_failed_pin": True,
}


def load_settings() -> Dict[str, Any]:
    if not os.path.exists(SETTINGS_FILE):
        os.makedirs(os.path.dirname(SETTINGS_FILE), exist_ok=True)
        try:
            with open(SETTINGS_FILE, "w", encoding="utf-8") as f:
                json.dump(DEFAULT_SETTINGS, f, indent=2)
        except Exception:
            pass
        return DEFAULT_SETTINGS.copy()
    try:
        with open(SETTINGS_FILE, "r", encoding="utf-8") as f:
            data = json.load(f)
            merged = DEFAULT_SETTINGS.copy()
            merged.update(data)
            return merged
    except Exception as exc:
        logger.error("Failed to read settings file: %s", exc)
        return DEFAULT_SETTINGS.copy()


def save_settings(new_settings: Dict[str, Any]) -> Dict[str, Any]:
    os.makedirs(os.path.dirname(SETTINGS_FILE), exist_ok=True)
    current = DEFAULT_SETTINGS.copy()
    if os.path.exists(SETTINGS_FILE):
        try:
            with open(SETTINGS_FILE, "r", encoding="utf-8") as f:
                current.update(json.load(f))
        except Exception:
            pass
    current.update(new_settings)
    try:
        with open(SETTINGS_FILE, "w", encoding="utf-8") as f:
            json.dump(current, f, indent=2)
    except Exception as exc:
        logger.error("Failed to write settings file: %s", exc)
    return current


def get_auto_lock_duration() -> int:
    """Returns configured duration in seconds (minimum 1 second)."""
    s = load_settings()
    val = s.get("auto_lock_duration", 5)
    try:
        duration = int(val)
        return max(1, duration)
    except (ValueError, TypeError):
        return 5


def get_master_pin() -> str:
    """Returns configured master PIN (defaults to '000000')."""
    s = load_settings()
    pin = str(s.get("master_pin", "000000")).strip()
    return pin if pin else "000000"


def is_two_factor_enabled() -> bool:
    """Returns whether Two-Factor Authentication (Face + PIN) is enabled."""
    return bool(load_settings().get("two_factor_enabled", False))


def verify_pin(db, raw_pin: str) -> Optional[Dict[str, Any]]:
    """
    Validates a keypad/backup PIN against the configured Master PIN and active TempPins
    WITHOUT consuming a TempPin use yet.
    Returns dict {actor_name, status_str, temp_pin_id} or None.
    """
    from datetime import datetime
    from ..models.models import TempPin

    pin = (raw_pin or "").strip()
    if not pin:
        return None

    if pin == get_master_pin():
        return {
            "actor_name": "Master PIN Access",
            "status_str": "Unlocked (Master PIN)",
            "temp_pin_id": None,
        }

    now = datetime.now()
    candidates = db.query(TempPin).filter(TempPin.pin == pin, TempPin.is_active == True).all()
    for tp in candidates:
        if tp.expires_at is not None and now > tp.expires_at:
            tp.is_active = False
            db.commit()
            continue
        if tp.max_uses is not None and tp.uses_count >= tp.max_uses:
            tp.is_active = False
            db.commit()
            continue

        return {
            "actor_name": f"Temp PIN ({tp.label})",
            "status_str": "Unlocked (Temp PIN)",
            "temp_pin_id": tp.id,
        }

    return None


def consume_temp_pin(db, temp_pin_id: Optional[int]) -> None:
    """Increments uses_count for a TempPin and deactivates it when exhausted."""
    if temp_pin_id is None:
        return
    from ..models.models import TempPin

    tp = db.query(TempPin).filter(TempPin.id == temp_pin_id).first()
    if not tp:
        return
    tp.uses_count += 1
    if tp.max_uses is not None and tp.uses_count >= tp.max_uses:
        tp.is_active = False
    db.commit()


def verify_and_consume_pin(db, raw_pin: str):
    """
    Validates a keypad/backup PIN against the configured Master PIN and active TempPins.
    Consumes one use of a matching TempPin. Returns (actor_name, status_str) or None.
    """
    matched = verify_pin(db, raw_pin)
    if not matched:
        return None
    consume_temp_pin(db, matched["temp_pin_id"])
    return (matched["actor_name"], matched["status_str"])
