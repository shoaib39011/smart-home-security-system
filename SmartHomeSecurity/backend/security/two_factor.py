"""
Two-Factor Authentication (2FA) Coordinator
===========================================
Coordinates Face + PIN two-factor verification across the live video feed,
physical Arduino keypad, and Dashboard backup keypad.
Supports both orders:
  1. Face verified -> Enter PIN within 20s -> Unlock
  2. PIN verified  -> Scan Face within 20s -> Unlock
"""

import math
import threading
import time
from typing import Optional, Dict, Any

from ..arduino.service import arduino_service
from ..database.settings_manager import is_two_factor_enabled, consume_temp_pin

TWO_FACTOR_WINDOW_SEC = 20.0


class TwoFactorManager:
    def __init__(self):
        self._lock = threading.Lock()
        self._pending_face: Optional[Dict[str, Any]] = None
        self._pending_pin: Optional[Dict[str, Any]] = None
        self._last_prompt_sent_at: float = 0.0

    def _purge_expired_locked(self, now: float) -> bool:
        """Clears expired pending factors. Returns True if something just expired."""
        expired = False
        if self._pending_face and now > self._pending_face["expires_at"]:
            self._pending_face = None
            expired = True
        if self._pending_pin and now > self._pending_pin["expires_at"]:
            self._pending_pin = None
            expired = True
        return expired

    def clear(self) -> None:
        with self._lock:
            self._pending_face = None
            self._pending_pin = None
            self._last_prompt_sent_at = 0.0

    def has_pending_pin(self) -> bool:
        with self._lock:
            now = time.time()
            self._purge_expired_locked(now)
            return self._pending_pin is not None

    def has_pending_face(self) -> bool:
        with self._lock:
            now = time.time()
            self._purge_expired_locked(now)
            return self._pending_face is not None

    def get_state(self, door_unlocked: bool = False, system_enabled: bool = True) -> Dict[str, Any]:
        enabled = is_two_factor_enabled()
        with self._lock:
            now = time.time()
            just_expired = self._purge_expired_locked(now)
            if just_expired and system_enabled and not door_unlocked:
                arduino_service.send_command("2FA_RESET")

            if not enabled:
                return {
                    "two_factor_enabled": False,
                    "two_factor_state": "IDLE",
                    "two_factor_user": None,
                    "two_factor_remaining": 0,
                }

            if self._pending_face:
                rem = max(0, int(math.ceil(self._pending_face["expires_at"] - now)))
                return {
                    "two_factor_enabled": True,
                    "two_factor_state": "AWAITING_PIN",
                    "two_factor_user": self._pending_face["name"],
                    "two_factor_remaining": rem,
                }

            if self._pending_pin:
                rem = max(0, int(math.ceil(self._pending_pin["expires_at"] - now)))
                return {
                    "two_factor_enabled": True,
                    "two_factor_state": "AWAITING_FACE",
                    "two_factor_user": self._pending_pin["actor_name"],
                    "two_factor_remaining": rem,
                }

            return {
                "two_factor_enabled": True,
                "two_factor_state": "IDLE",
                "two_factor_user": None,
                "two_factor_remaining": 0,
            }

    def on_face_recognized(
        self,
        db,
        name: str,
        image_path: Optional[str] = None,
        face_image_path: Optional[str] = None,
        clothing_color: str = "",
        features: str = "",
        confidence: float = 1.0,
    ) -> Dict[str, Any]:
        """
        Called when an authorized face is detected while 2FA is active.
        Returns {'action': 'UNLOCK' | 'AWAIT_PIN', ...}.
        """
        with self._lock:
            now = time.time()
            self._purge_expired_locked(now)

            if self._pending_pin is not None:
                pin_info = self._pending_pin
                self._pending_pin = None
                self._pending_face = None
                consume_temp_pin(db, pin_info.get("temp_pin_id"))
                return {
                    "action": "UNLOCK",
                    "face_name": name,
                    "actor_name": pin_info["actor_name"],
                    "status_str": f"Unlocked (2FA: {name} + PIN)",
                    "source": pin_info.get("source", "Keypad"),
                }

            already_prompted = (
                self._pending_face is not None
                and self._pending_face["name"] == name
                and (now - self._last_prompt_sent_at) < 5.0
            )
            self._pending_face = {
                "name": name,
                "expires_at": now + TWO_FACTOR_WINDOW_SEC,
                "image_path": image_path,
                "face_image_path": face_image_path,
                "clothing_color": clothing_color,
                "features": features,
                "confidence": confidence,
            }
            if not already_prompted:
                self._last_prompt_sent_at = now
                arduino_service.send_command(f"2FA_FACE_OK:{name}")

            return {
                "action": "AWAIT_PIN",
                "name": name,
                "remaining": int(TWO_FACTOR_WINDOW_SEC),
                "already_prompted": already_prompted,
            }

    def on_pin_verified(
        self,
        db,
        actor_name: str,
        status_str: str,
        temp_pin_id: Optional[int],
        source: str = "Keypad",
    ) -> Dict[str, Any]:
        """
        Called when a valid PIN is entered while 2FA is active.
        Returns {'action': 'UNLOCK' | 'AWAIT_FACE', ...}.
        """
        with self._lock:
            now = time.time()
            self._purge_expired_locked(now)

            if self._pending_face is not None:
                face_info = self._pending_face
                self._pending_face = None
                self._pending_pin = None
                consume_temp_pin(db, temp_pin_id)
                return {
                    "action": "UNLOCK",
                    "face_name": face_info["name"],
                    "actor_name": actor_name,
                    "status_str": f"Unlocked (2FA: {face_info['name']} + PIN)",
                    "image_path": face_info.get("image_path"),
                    "face_image_path": face_info.get("face_image_path"),
                    "source": source,
                }

            self._pending_pin = {
                "actor_name": actor_name,
                "status_str": status_str,
                "temp_pin_id": temp_pin_id,
                "expires_at": now + TWO_FACTOR_WINDOW_SEC,
                "source": source,
            }
            self._last_prompt_sent_at = now
            arduino_service.send_command("2FA_PIN_OK")
            return {
                "action": "AWAIT_FACE",
                "actor_name": actor_name,
                "remaining": int(TWO_FACTOR_WINDOW_SEC),
            }


two_factor_manager = TwoFactorManager()
