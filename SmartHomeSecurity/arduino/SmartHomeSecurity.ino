/*
 * Smart Home Security System - Arduino Firmware
 * Hardware: Arduino Uno R3
 *   - LCD 16x2 (I2C @ 0x27) → A4 (SDA), A5 (SCL)
 *   - 4x4 Keypad → rows: D10,A0,A1,A2 | cols: D6,D7,D8,D9
 *   - Relay (active-low) → A3
 *   - Buzzer → D5
 *
 * Serial Protocol (115200 baud, newline-terminated):
 *   Arduino → Host: ARDUINO_READY, KEY:<digits>, DOOR_UNLOCKED,
 *                   DOOR_LOCKED, KEYPAD_CANCEL, STATUS:LOCKED, STATUS:UNLOCKED
 *   Host → Arduino: UNLOCK, LOCK, ACCESS_GRANTED, ACCESS_DENIED,
 *                   FACE_UNLOCK:<name>:<ms>, 2FA_FACE_OK:<name>,
 *                   2FA_PIN_OK, 2FA_RESET, SECURITY_ON, SECURITY_OFF, STATUS
 */

#include <Arduino.h>
#include <Wire.h>
#include <LiquidCrystal_I2C.h>
#include <Keypad.h>
#include <avr/wdt.h>

// ── Pin Definitions ──────────────────────────────────────────────────────────
#define RELAY_PIN   A3
#define BUZZER_PIN  5

// ── Relay helpers (active-low module) ────────────────────────────────────────
#define RELAY_LOCK()   digitalWrite(RELAY_PIN, HIGH)   // de-energise = LOCKED
#define RELAY_UNLOCK() digitalWrite(RELAY_PIN, LOW)    // energise    = UNLOCKED

// ── LCD ───────────────────────────────────────────────────────────────────────
LiquidCrystal_I2C lcd27(0x27, 16, 2);
LiquidCrystal_I2C lcd3F(0x3F, 16, 2);
LiquidCrystal_I2C* lcd = &lcd27;

// ── Keypad ────────────────────────────────────────────────────────────────────
const byte ROWS = 4;
const byte COLS = 4;

char keys[ROWS][COLS] = {
  {'D', '#', '0', '*'},
  {'C', '9', '8', '7'},
  {'B', '6', '5', '4'},
  {'A', '3', '2', '1'}
};

byte rowPins[ROWS] = {10, A0, A1, A2};
byte colPins[COLS] = {6, 7, 8, 9};

Keypad keypad = Keypad(makeKeymap(keys), rowPins, colPins, ROWS, COLS);

// ── State ─────────────────────────────────────────────────────────────────────
enum LockState { LOCKED, UNLOCKED };
LockState lockState = LOCKED;

String pinBuffer = "";
const uint8_t PIN_MAX_LEN = 6;

unsigned long unlockTimestamp = 0;
unsigned long unlockDurationMs = 5000UL;   // dynamic duration received from backend (default 5s)

bool systemOn = false;  // enabled only after the backend reports the UI state

bool twoFactorPromptActive = false;
unsigned long twoFactorPromptAt = 0;
const unsigned long TWO_FACTOR_TIMEOUT_MS = 21000UL;

// ── Serial input buffer ───────────────────────────────────────────────────────
String serialBuffer = "";

// ── Forward declarations ──────────────────────────────────────────────────────
void doLock(bool sendSerial);
void doUnlock();
void showLockScreen();
void showUnlockScreen();
void showMessage(const String& line1, const String& line2 = "", unsigned long holdMs = 0);
void buzzOk();
void buzzDeny();
void processSerial(const String& cmd);
void updatePinDisplay();
void recoverLcd();

// ─────────────────────────────────────────────────────────────────────────────
void setup() {
  wdt_disable();
  Serial.begin(115200);

  // Relay – lock immediately
  pinMode(RELAY_PIN, OUTPUT);
  RELAY_LOCK();

  // Buzzer
  pinMode(BUZZER_PIN, OUTPUT);
  digitalWrite(BUZZER_PIN, LOW);

  // LCD auto-detect & init
  Wire.begin();
#ifdef WIRE_HAS_TIMEOUT
  Wire.setWireTimeout(3000, true);
#endif
  Wire.setClock(50000); // 50 kHz I2C for better noise immunity near relay/solenoid
  uint8_t detectedAddr = 0x27;
  Wire.beginTransmission(0x27);
  if (Wire.endTransmission() == 0) {
    detectedAddr = 0x27;
    lcd = &lcd27;
  } else {
    Wire.beginTransmission(0x3F);
    if (Wire.endTransmission() == 0) {
      detectedAddr = 0x3F;
      lcd = &lcd3F;
    } else {
      for (uint8_t a = 1; a < 127; a++) {
        Wire.beginTransmission(a);
        if (Wire.endTransmission() == 0) {
          detectedAddr = a;
          lcd = new LiquidCrystal_I2C(a, 16, 2);
          break;
        }
      }
    }
  }

  Serial.print("LCD_DETECTED:0x");
  Serial.println(detectedAddr, HEX);

  lcd->init();
  delay(100);            // let the PCF8574 settle after init
  lcd->backlight();
  delay(50);
  lcd->display();
  delay(50);
  lcd->clear();
  delay(5);
  showLockScreen();
  Serial.println("ARDUINO_READY");
  wdt_enable(WDTO_4S);
}

// ─────────────────────────────────────────────────────────────────────────────
void loop() {
  wdt_reset();

  // ── 1. Auto-relock timer ────────────────────────────────────────────────────
  if (lockState == UNLOCKED &&
      (millis() - unlockTimestamp) >= unlockDurationMs) {
    doLock(true);
  }

  // ── 1b. 2FA prompt timeout safety reset ─────────────────────────────────────
  if (twoFactorPromptActive && lockState == LOCKED && pinBuffer.length() == 0 &&
      (millis() - twoFactorPromptAt) >= TWO_FACTOR_TIMEOUT_MS) {
    twoFactorPromptActive = false;
    showLockScreen();
  }

  // ── 2. Keypad scanning ─────────────────────────────────────────────────────
  char key = keypad.getKey();
  if (key && systemOn) {
    if (key == '*') {
      // Clear / cancel
      pinBuffer = "";
      twoFactorPromptActive = false;
      Serial.println("KEYPAD_CANCEL");
      showLockScreen();

    } else if (key == '#') {
      // Submit
      if (pinBuffer.length() > 0) {
        Serial.print("KEY:");
        Serial.println(pinBuffer);
        showMessage("VERIFYING...", "Please wait...");
        pinBuffer = "";
      }

    } else if (isdigit(key) || (key >= 'A' && key <= 'D')) {
      // Digit or letter key
      if (pinBuffer.length() < PIN_MAX_LEN) {
        pinBuffer += key;
        updatePinDisplay();
      }
    }
  }

  // ── 3. Serial receive (non-blocking) ───────────────────────────────────────
  while (Serial.available()) {
    char c = (char)Serial.read();
    if (c == '\n' || c == '\r') {
      serialBuffer.trim();
      if (serialBuffer.length() > 0) {
        processSerial(serialBuffer);
        serialBuffer = "";
      }
    } else {
      serialBuffer += c;
    }
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Command dispatcher
// ─────────────────────────────────────────────────────────────────────────────
void processSerial(const String& cmd) {
  if (!systemOn && cmd != "SECURITY_ON" && cmd != "SECURITY_OFF" && cmd != "STATUS") {
    showLockScreen();
    return;
  }

  if (cmd.startsWith("UNLOCK")) {
    // Format: UNLOCK:<duration_ms> or UNLOCK
    if (cmd.length() > 7 && cmd.charAt(6) == ':') {
      long d = cmd.substring(7).toInt();
      if (d > 0) unlockDurationMs = (unsigned long)d;
    }
    doUnlock();
    showUnlockScreen();
    buzzOk();

  } else if (cmd.startsWith("ACCESS_GRANTED")) {
    // Format: ACCESS_GRANTED:<duration_ms> or ACCESS_GRANTED
    if (cmd.length() > 15 && cmd.charAt(14) == ':') {
      long d = cmd.substring(15).toInt();
      if (d > 0) unlockDurationMs = (unsigned long)d;
    }
    doUnlock();
    showUnlockScreen();
    buzzOk();

  } else if (cmd.startsWith("FACE_UNLOCK:")) {
    // Format: FACE_UNLOCK:<name>:<duration_ms> or FACE_UNLOCK:<name>
    String rest = cmd.substring(12);
    int lastColon = rest.lastIndexOf(':');
    if (lastColon > 0) {
      long d = rest.substring(lastColon + 1).toInt();
      if (d > 0) unlockDurationMs = (unsigned long)d;
    }
    doUnlock();
    showUnlockScreen();
    buzzOk();

  } else if (cmd.startsWith("2FA_FACE_OK")) {
    String name = "";
    if (cmd.length() > 12 && cmd.charAt(11) == ':') {
      name = cmd.substring(12);
      name.trim();
    }
    String line1 = name.length() > 0 ? ("FACE OK: " + name) : "FACE VERIFIED";
    if (line1.length() > 16) line1 = line1.substring(0, 16);
    showMessage(line1, "Enter PIN: #=OK ");
    tone(BUZZER_PIN, 1200, 100);
    twoFactorPromptActive = true;
    twoFactorPromptAt = millis();

  } else if (cmd == "2FA_PIN_OK") {
    showMessage("PIN VERIFIED    ", "Scan Face Now...");
    tone(BUZZER_PIN, 1200, 100);
    twoFactorPromptActive = true;
    twoFactorPromptAt = millis();

  } else if (cmd == "2FA_RESET") {
    twoFactorPromptActive = false;
    if (lockState == LOCKED && pinBuffer.length() == 0) {
      showLockScreen();
    }

  } else if (cmd == "LOCK") {
    doLock(true);

  } else if (cmd == "ACCESS_DENIED") {
    twoFactorPromptActive = false;
    showMessage("ACCESS DENIED", "Invalid PIN", 2000);
    buzzDeny();
    showLockScreen();

  } else if (cmd == "SECURITY_ON") {
    systemOn = true;
    twoFactorPromptActive = false;
    showMessage("SYSTEM ACTIVE", "Security ON", 1500);
    showLockScreen();

  } else if (cmd == "SECURITY_OFF") {
    systemOn = false;
    twoFactorPromptActive = false;
    doLock(false);

  } else if (cmd == "STATUS") {
    if (lockState == LOCKED) {
      Serial.println("STATUS:LOCKED");
    } else {
      Serial.println("STATUS:UNLOCKED");
    }
  }
  // Unknown commands are silently ignored
}

// ─────────────────────────────────────────────────────────────────────────────
// I2C / LCD recovery — reset the Wire bus after relay noise
// ─────────────────────────────────────────────────────────────────────────────
void recoverLcd() {
  Wire.end();
  delay(10);
  Wire.begin();
#ifdef WIRE_HAS_TIMEOUT
  Wire.setWireTimeout(3000, true);
#endif
  Wire.setClock(50000);
  delay(10);
  lcd->init();
  delay(50);
  lcd->backlight();
  lcd->display();
  delay(10);
}

// ─────────────────────────────────────────────────────────────────────────────
// Lock / Unlock helpers
// ─────────────────────────────────────────────────────────────────────────────
void doLock(bool sendSerial) {
  RELAY_LOCK();
  lockState = LOCKED;
  pinBuffer = "";
  twoFactorPromptActive = false;
  delay(80);             // let relay flyback transient settle before I2C reset
  if (sendSerial) Serial.println("DOOR_LOCKED");
  recoverLcd();          // reset I2C bus after relay toggles
  showLockScreen();
}

void doUnlock() {
  RELAY_UNLOCK();
  lockState = UNLOCKED;
  twoFactorPromptActive = false;
  unlockTimestamp = millis();
  delay(40);
  Serial.println("DOOR_UNLOCKED");
}

// ─────────────────────────────────────────────────────────────────────────────
// LCD helpers
// ─────────────────────────────────────────────────────────────────────────────
void showLockScreen() {
  if (!systemOn) {
    showMessage("System offline");
    return;
  }
  delay(25);
  lcd->backlight();
  lcd->display();
  lcd->clear();
  delay(5);
  lcd->setCursor(0, 0); lcd->print("STATUS: LOCKED  ");
  lcd->setCursor(0, 1); lcd->print("Enter PIN: #=OK ");
}

void showUnlockScreen() {
  delay(25);
  lcd->backlight();
  lcd->display();
  lcd->clear();
  delay(5);
  lcd->setCursor(0, 0); lcd->print("ACCESS GRANTED  ");
  lcd->setCursor(0, 1); lcd->print("DOOR UNLOCKED   ");
}

// holdMs > 0 → blocking pause (only for startup/brief messages)
void showMessage(const String& line1, const String& line2, unsigned long holdMs) {
  lcd->display();
  lcd->backlight();
  lcd->clear();
  delay(5);
  lcd->setCursor(0, 0);
  lcd->print(line1.substring(0, 16));
  if (line2.length() > 0) {
    lcd->setCursor(0, 1);
    lcd->print(line2.substring(0, 16));
  }
  if (holdMs > 0) delay(holdMs);
}

void updatePinDisplay() {
  lcd->display();
  lcd->backlight();
  lcd->clear();
  delay(5);
  lcd->setCursor(0, 0); lcd->print("Enter PIN:#=Send");
  lcd->setCursor(0, 1);
  String stars = "";
  for (uint8_t i = 0; i < pinBuffer.length(); i++) stars += '*';
  lcd->print(stars);
}

// ─────────────────────────────────────────────────────────────────────────────
// Buzzer helpers
// ─────────────────────────────────────────────────────────────────────────────
void buzzOk() {
  tone(BUZZER_PIN, 1000, 150);
  delay(200);
  tone(BUZZER_PIN, 1500, 150);
  delay(200);
  noTone(BUZZER_PIN);
}

void buzzDeny() {
  tone(BUZZER_PIN, 400, 400);
  delay(450);
  noTone(BUZZER_PIN);
}
