"""
Arduino Serial Service
======================
Manages the USB serial connection to the Arduino Uno.
Runs a background reader thread so FastAPI is never blocked.

Responsibilities:
  - Auto-detect / connect to Arduino via pyserial
  - Non-blocking receive loop in a daemon thread
  - Dispatch incoming events (KEY:<pin>, DOOR_LOCKED, DOOR_UNLOCKED, …)
  - Provide send_command() used by the rest of the backend
  - Track arduino_connected and lock_state for status polling

No sensitive PINs are logged here.
"""

import serial
import serial.tools.list_ports
import threading
import time
import logging
from typing import Optional, Callable

logger = logging.getLogger(__name__)

BAUD_RATE = 115200
READ_TIMEOUT = 1          # seconds
RECONNECT_DELAY = 3       # seconds between reconnection attempts
AUTO_LOCK_AFTER = 5.5     # seconds – slightly longer than firmware timer (5 s)
                          # so Arduino locks first; backend just syncs


class ArduinoService:
    """Singleton serial service for the Arduino."""

    def __init__(self):
        self._port: Optional[str] = None
        self._ser: Optional[serial.Serial] = None
        self._lock = threading.Lock()

        # Public state (read from API endpoints)
        self.arduino_connected: bool = False
        self.lock_state: str = "LOCKED"       # "LOCKED" | "UNLOCKED"
        self.unlock_timestamp: float = 0.0
        self.auto_lock_duration: int = 5      # configured duration in seconds

        # Callbacks set by the API layer
        self._on_pin_received: Optional[Callable[[str], None]] = None

        self._reader_thread: Optional[threading.Thread] = None
        self._stop_event = threading.Event()
        self.recent_logs = []  # store last 20 serial lines for debugging

    # ── Configuration ─────────────────────────────────────────────────────────

    def configure(self, port: Optional[str] = None):
        """Call once at app startup.  port=None → auto-detect."""
        self._port = port if (port and port.upper() != "AUTO") else None
        self._start_connection_loop()

    def set_port(self, port: Optional[str]):
        """Dynamically update configured COM port."""
        self._port = port if (port and port.upper() != "AUTO") else None
        self._handle_disconnect()

    @staticmethod
    def list_ports():
        """List all available serial COM ports."""
        return [
            {"device": p.device, "description": p.description or p.device}
            for p in serial.tools.list_ports.comports()
        ]

    # ── Callback registration ─────────────────────────────────────────────────

    def on_pin_received(self, callback: Callable[[str], None]):
        """Register the function to call when Arduino sends KEY:<digits>."""
        self._on_pin_received = callback

    # ── Public API ────────────────────────────────────────────────────────────

    def send_command(self, cmd: str) -> bool:
        """Send a newline-terminated command to Arduino. Returns True on success."""
        with self._lock:
            if self._ser is None or not self._ser.is_open:
                logger.warning("send_command(%s): Arduino not connected", cmd)
                return False
            try:
                self._ser.write((cmd + "\n").encode())
                self._ser.flush()
                self.recent_logs.append(f"{time.strftime('%H:%M:%S')} [TX]: {cmd}")
                if len(self.recent_logs) > 30:
                    self.recent_logs.pop(0)
                logger.debug("→ Arduino: %s", cmd)
                return True
            except serial.SerialException as exc:
                logger.error("send_command error: %s", exc)
                self._handle_disconnect()
                return False

    def unlock(self, name: str = "", duration_sec: Optional[int] = None) -> bool:
        """Tell Arduino to unlock with dynamic auto-lock duration. Returns False if not connected."""
        if duration_sec is None:
            try:
                from ..database.settings_manager import get_auto_lock_duration
                duration_sec = get_auto_lock_duration()
            except Exception:
                duration_sec = 5
        duration_ms = max(1000, duration_sec * 1000)

        cmd = f"FACE_UNLOCK:{name}:{duration_ms}" if name else f"UNLOCK:{duration_ms}"
        ok = self.send_command(cmd)
        if ok:
            self.lock_state = "UNLOCKED"
            self.unlock_timestamp = time.time()
            self.auto_lock_duration = duration_sec
        return ok

    def lock(self) -> bool:
        ok = self.send_command("LOCK")
        if ok:
            self.lock_state = "LOCKED"
        return ok

    def access_granted(self, duration_sec: Optional[int] = None) -> bool:
        if duration_sec is None:
            try:
                from ..database.settings_manager import get_auto_lock_duration
                duration_sec = get_auto_lock_duration()
            except Exception:
                duration_sec = 5
        duration_ms = max(1000, duration_sec * 1000)

        cmd = f"ACCESS_GRANTED:{duration_ms}"
        ok = self.send_command(cmd)
        if ok:
            self.lock_state = "UNLOCKED"
            self.unlock_timestamp = time.time()
            self.auto_lock_duration = duration_sec
        return ok

    def access_denied(self) -> bool:
        return self.send_command("ACCESS_DENIED")

    def status(self) -> dict:
        import math
        remaining = 0
        if self.lock_state == "UNLOCKED":
            elapsed = time.time() - self.unlock_timestamp
            if elapsed >= (self.auto_lock_duration + 0.8):
                # Safety timeout fallback in case Arduino DOOR_LOCKED packet is dropped
                self.lock_state = "LOCKED"
                remaining = 0
            else:
                remaining = max(0, int(math.ceil(self.auto_lock_duration - elapsed)))
        return {
            "arduino_connected": self.arduino_connected,
            "lock_state": self.lock_state,
            "remaining_seconds": remaining,
            "auto_lock_duration": getattr(self, "auto_lock_duration", 5)
        }

    # ── Internal – connection management ──────────────────────────────────────

    def _start_connection_loop(self):
        t = threading.Thread(target=self._connection_loop, daemon=True)
        t.start()

    def _connection_loop(self):
        """Keeps trying to connect; on disconnect, waits and retries."""
        while not self._stop_event.is_set():
            if not self.arduino_connected:
                self._try_connect()
            time.sleep(RECONNECT_DELAY)

    def _find_port(self) -> Optional[str]:
        if self._port:
            return self._port
        # Look for typical Arduino / CH340 / FTDI / USB UART descriptors
        ports = list(serial.tools.list_ports.comports())
        for p in ports:
            desc = (p.description or "").lower()
            hwid = (p.hwid or "").lower()
            if any(kw in desc or kw in hwid for kw in
                   ("arduino", "ch340", "ftdi", "2341", "2a03", "0403", "usb serial", "cp210", "ch910")):
                return p.device
        # Fallback: if only one USB serial port exists, use it
        if len(ports) == 1 and ports[0].device.upper() != "COM1":
            return ports[0].device
        return None

    def _try_connect(self):
        port = self._find_port()
        if port is None:
            return  # no Arduino visible yet

        try:
            ser = serial.Serial(port, BAUD_RATE, timeout=READ_TIMEOUT)
            time.sleep(2)          # allow Arduino to reset after DTR
            with self._lock:
                self._ser = ser
            self.arduino_connected = True
            logger.info("Arduino connected on %s", port)
            self._start_reader()
        except serial.SerialException as exc:
            logger.debug("Could not open %s: %s", port, exc)

    def _start_reader(self):
        self._reader_thread = threading.Thread(
            target=self._reader_loop, daemon=True
        )
        self._reader_thread.start()

    def _reader_loop(self):
        """Reads lines from Arduino in a daemon thread."""
        while self.arduino_connected and not self._stop_event.is_set():
            try:
                with self._lock:
                    ser = self._ser
                if ser is None or not ser.is_open:
                    break
                line = ser.readline().decode("utf-8", errors="replace").strip()
                if line:
                    self.recent_logs.append(f"{time.strftime('%H:%M:%S')} [RX]: {line}")
                    if len(self.recent_logs) > 30:
                        self.recent_logs.pop(0)
                    logger.debug("← Arduino: %s", line)
                    self._dispatch(line)
            except serial.SerialException as exc:
                logger.warning("Serial read error: %s", exc)
                self._handle_disconnect()
                break
            except Exception as exc:
                logger.error("Reader error: %s", exc)
                break

    def _dispatch(self, line: str):
        """Handle one line received from the Arduino."""
        if line == "ARDUINO_READY":
            logger.info("Arduino firmware ready")
            from ..api import video as video_module
            command = "SECURITY_ON" if video_module.system_enabled else "SECURITY_OFF"
            self.send_command(command)

        elif line.startswith("KEY:"):
            pin = line[4:].strip()
            # Do NOT log the PIN value
            logger.info("Keypad PIN received (length=%d)", len(pin))
            if self._on_pin_received:
                try:
                    self._on_pin_received(pin)
                except Exception as exc:
                    logger.error("on_pin_received callback error: %s", exc)

        elif line == "DOOR_UNLOCKED":
            self.lock_state = "UNLOCKED"
            self.unlock_timestamp = time.time()
            try:
                from ..database.settings_manager import get_auto_lock_duration
                self.auto_lock_duration = get_auto_lock_duration()
            except Exception:
                self.auto_lock_duration = 5

        elif line == "DOOR_LOCKED":
            was_unlocked = (self.lock_state == "UNLOCKED")
            self.lock_state = "LOCKED"
            try:
                from ..api import video as video_module
                from ..security.two_factor import two_factor_manager
                video_module.door_unlocked_until = 0
                two_factor_manager.clear()
            except Exception:
                pass
            if was_unlocked:
                logger.info("Door confirmed auto-relocked by Arduino")
                # Record the auto-lock event in the security logs
                try:
                    from ..database.session import SessionLocal
                    from ..models.models import VisitorLog
                    from datetime import datetime
                    db = SessionLocal()
                    try:
                        now = datetime.now()
                        entry = VisitorLog(
                            recognized_name="System Auto-Lock",
                            status="Auto-Locked (Timeout)",
                            confidence=1.0,
                            timestamp=now,
                            entry_time=now,
                            exit_time=now,
                            clothing_color="N/A",
                            features=f"Automatic Relocking ({self.auto_lock_duration}s expired)",
                            image_path=None,
                            face_image_path=None,
                        )
                        db.add(entry)
                        db.commit()
                    finally:
                        db.close()
                except Exception as ex:
                    logger.error("Failed to log auto-lock event: %s", ex)

        elif line == "KEYPAD_CANCEL":
            logger.info("Keypad entry cancelled")
            try:
                from ..security.two_factor import two_factor_manager
                two_factor_manager.clear()
            except Exception:
                pass

        elif line.startswith("STATUS:"):
            self.lock_state = line[7:].strip()

    def _handle_disconnect(self):
        with self._lock:
            if self._ser:
                try:
                    self._ser.close()
                except Exception:
                    pass
                self._ser = None
        self.arduino_connected = False
        self.lock_state = "LOCKED"   # fail-safe
        logger.warning("Arduino disconnected")


# Module-level singleton
arduino_service = ArduinoService()

