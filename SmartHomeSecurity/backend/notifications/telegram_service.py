"""
Telegram Mobile Alert Service
=============================
Sends non-blocking security alerts (text + optional camera snapshots) via the
official Telegram Bot API. Supports resolving a user's numeric chat_id from
their @username or recent /start interaction with the bot.
"""

import html
import logging
import os
import threading
from datetime import datetime
from typing import Optional

import requests

from ..database.settings_manager import load_settings

logger = logging.getLogger(__name__)

TELEGRAM_API_BASE = "https://api.telegram.org/bot"
HTTP_TIMEOUT_SEC = 8


def _post_telegram_message(bot_token: str, chat_id: str, text: str, image_path: Optional[str] = None) -> tuple[bool, str]:
    """Synchronously sends a Telegram message or photo. Returns (ok, detail)."""
    url_photo = f"{TELEGRAM_API_BASE}{bot_token}/sendPhoto"
    url_msg = f"{TELEGRAM_API_BASE}{bot_token}/sendMessage"

    try:
        if image_path and os.path.isfile(image_path):
            with open(image_path, "rb") as img_file:
                resp = requests.post(
                    url_photo,
                    data={"chat_id": chat_id, "caption": text, "parse_mode": "HTML"},
                    files={"photo": img_file},
                    timeout=HTTP_TIMEOUT_SEC,
                )
        else:
            resp = requests.post(
                url_msg,
                json={"chat_id": chat_id, "text": text, "parse_mode": "HTML"},
                timeout=HTTP_TIMEOUT_SEC,
            )

        data = resp.json() if resp.content else {}
        if resp.ok and data.get("ok"):
            return True, "Alert delivered via Telegram."
        desc = data.get("description") or f"HTTP {resp.status_code}"
        return False, f"Telegram API error: {desc}"
    except requests.RequestException as exc:
        return False, f"Network error sending Telegram alert: {exc}"
    except Exception as exc:
        return False, f"Unexpected Telegram error: {exc}"


def send_telegram_alert(
    title: str,
    details: str,
    image_abs_path: Optional[str] = None,
    event_type: str = "general",
) -> None:
    """
    Fires a Telegram alert in a background daemon thread if enabled in settings.
    event_type: 'unknown' | 'unlock' | 'failed_pin' | 'general'
    """
    settings = load_settings()
    if not settings.get("telegram_enabled"):
        return

    bot_token = str(settings.get("telegram_bot_token") or "").strip()
    chat_id = str(settings.get("telegram_chat_id") or "").strip()
    if not bot_token or not chat_id:
        return

    if event_type == "unknown" and not settings.get("alert_on_unknown", True):
        return
    if event_type == "unlock" and not settings.get("alert_on_unlock", True):
        return
    if event_type == "failed_pin" and not settings.get("alert_on_failed_pin", True):
        return

    ts = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    caption = f"<b>{html.escape(title)}</b>\n{html.escape(details)}\n<i>Time: {ts}</i>"

    def _worker():
        ok, err = _post_telegram_message(bot_token, chat_id, caption, image_abs_path)
        if not ok:
            logger.warning("Telegram alert failed (%s): %s", event_type, err)

    threading.Thread(target=_worker, daemon=True).start()


def detect_telegram_chat_id(bot_token: str, username_hint: Optional[str] = None) -> dict:
    """
    Validates bot_token via getMe and inspects getUpdates to resolve the user's
    numeric chat_id (matching username_hint if provided, or latest private chat).
    """
    token = (bot_token or "").strip()
    if not token:
        return {"success": False, "detail": "Please enter your Telegram Bot Token first."}

    try:
        me_resp = requests.get(f"{TELEGRAM_API_BASE}{token}/getMe", timeout=HTTP_TIMEOUT_SEC)
        me_data = me_resp.json() if me_resp.content else {}
        if not me_resp.ok or not me_data.get("ok"):
            desc = me_data.get("description") or f"HTTP {me_resp.status_code}"
            return {"success": False, "detail": f"Invalid Bot Token: {desc}"}
        bot_username = me_data["result"].get("username", "")

        upd_resp = requests.get(
            f"{TELEGRAM_API_BASE}{token}/getUpdates",
            params={"limit": 50},
            timeout=HTTP_TIMEOUT_SEC,
        )
        upd_data = upd_resp.json() if upd_resp.content else {}
        if not upd_resp.ok or not upd_data.get("ok"):
            desc = upd_data.get("description") or f"HTTP {upd_resp.status_code}"
            return {"success": False, "detail": f"Failed to read bot updates: {desc}"}

        updates = upd_data.get("result") or []
        hint = (username_hint or "").strip().lstrip("@").lower()

        seen_chats = {}
        matched_chat = None

        for upd in reversed(updates):
            msg = upd.get("message") or upd.get("edited_message") or upd.get("my_chat_member")
            if not msg:
                continue
            chat = msg.get("chat") or {}
            frm = msg.get("from") or {}
            cid = chat.get("id")
            if cid is None:
                continue
            uname = (chat.get("username") or frm.get("username") or "").strip()
            display_name = " ".join(
                p for p in [chat.get("first_name") or frm.get("first_name"), chat.get("last_name") or frm.get("last_name")] if p
            ).strip() or chat.get("title") or uname or str(cid)

            if str(cid) not in seen_chats:
                seen_chats[str(cid)] = {
                    "chat_id": str(cid),
                    "username": uname,
                    "name": display_name,
                }

            if hint and uname.lower() == hint and matched_chat is None:
                matched_chat = seen_chats[str(cid)]

        if hint and matched_chat:
            return {
                "success": True,
                "bot_username": bot_username,
                "chat_id": matched_chat["chat_id"],
                "username": matched_chat["username"],
                "name": matched_chat["name"],
                "message": f"Matched @{matched_chat['username']} -> Chat ID {matched_chat['chat_id']}",
            }

        if not seen_chats:
            return {
                "success": False,
                "bot_username": bot_username,
                "detail": (
                    f"Bot @{bot_username} is valid, but no messages were found yet. "
                    f"Open Telegram, message @{bot_username} (/start), then click Auto-Detect again."
                ),
            }

        if hint and not matched_chat:
            return {
                "success": False,
                "bot_username": bot_username,
                "detail": (
                    f"Could not find a recent message from @{hint} to @{bot_username}. "
                    f"Send /start to @{bot_username} from @{hint}, then click Auto-Detect again."
                ),
            }

        latest = next(iter(seen_chats.values()))
        return {
            "success": True,
            "bot_username": bot_username,
            "chat_id": latest["chat_id"],
            "username": latest["username"],
            "name": latest["name"],
            "message": f"Detected Chat ID {latest['chat_id']} ({latest['name']})",
        }
    except requests.RequestException as exc:
        return {"success": False, "detail": f"Network error reaching Telegram: {exc}"}


def send_test_telegram(bot_token: Optional[str] = None, chat_id: Optional[str] = None) -> dict:
    """Sends a synchronous test alert and returns status for the Settings UI."""
    settings = load_settings()
    token = (bot_token if bot_token is not None else settings.get("telegram_bot_token") or "").strip()
    cid = (chat_id if chat_id is not None else settings.get("telegram_chat_id") or "").strip()

    if not token:
        return {"success": False, "detail": "Telegram Bot Token is required."}
    if not cid:
        return {"success": False, "detail": "Telegram Chat ID is required. Click Auto-Detect Chat ID first."}

    ts = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    text = (
        "<b>Smart Home Security - Test Alert</b>\n"
        "Mobile alerts are configured and working properly.\n"
        f"<i>Time: {ts}</i>"
    )
    ok, detail = _post_telegram_message(token, cid, text, image_path=None)
    return {"success": ok, "message" if ok else "detail": detail}
