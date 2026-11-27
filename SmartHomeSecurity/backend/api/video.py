import cv2
import time
import os
import numpy as np
from fastapi import APIRouter, HTTPException, Response
from fastapi.responses import StreamingResponse
from datetime import datetime

from ..database.session import SessionLocal
from ..models.models import VisitorLog
from ..recognition.engine import face_engine
from ..arduino.service import arduino_service

import threading

router = APIRouter()

camera = None
camera_lock = threading.Lock()
active_stream_clients = 0
active_clients_lock = threading.Lock()

system_enabled = False # ON/OFF Toggle state
motion_detected = False
last_motion_time = 0
current_raw_frame = None
door_unlocked_until = 0  # epoch timestamp until which door is considered unlocked
DOOR_UNLOCK_DURATION = 6  # seconds door stays unlocked after recognition

last_log_time = {}
LOG_THROTTLE_SECONDS = 30

BASE_DIR = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
IMAGES_DIR = os.path.join(BASE_DIR, "images")
os.makedirs(IMAGES_DIR, exist_ok=True)

def init_camera():
    global camera
    with camera_lock:
        if camera is None or not camera.isOpened():
            try:
                # DirectShow on Windows opens significantly faster than default MSMF
                camera = cv2.VideoCapture(0, cv2.CAP_DSHOW)
                if camera is None or not camera.isOpened():
                    camera = cv2.VideoCapture(0)
            except Exception:
                camera = None

            if camera is not None and camera.isOpened():
                try:
                    camera.set(cv2.CAP_PROP_FRAME_WIDTH, 640)
                    camera.set(cv2.CAP_PROP_FRAME_HEIGHT, 480)
                    camera.set(cv2.CAP_PROP_FPS, 30)
                    camera.set(cv2.CAP_PROP_BUFFERSIZE, 1)
                except Exception:
                    pass

def release_camera():
    global camera
    with camera_lock:
        if camera is not None:
            try:
                camera.release()
            except Exception:
                pass
            camera = None

def detect_motion(prev_gray, curr_gray, threshold_value=25, min_area=1000):
    """
    OpenCV Frame Differencing Motion Detection
    """
    if prev_gray is None:
        return False, 0
        
    diff = cv2.absdiff(prev_gray, curr_gray)
    blur = cv2.GaussianBlur(diff, (5, 5), 0)
    _, thresh = cv2.threshold(blur, threshold_value, 255, cv2.THRESH_BINARY)
    contours, _ = cv2.findContours(thresh, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    
    total_area = sum(cv2.contourArea(c) for c in contours if cv2.contourArea(c) > min_area)
    has_motion = total_area > min_area
    return has_motion, total_area

def make_standby_frame(message="SYSTEM STANDBY / OFF"):
    """Creates a sleek dark standby image with timestamp when system is OFF"""
    img = np.zeros((480, 640, 3), dtype=np.uint8)
    img[:, :] = (15, 23, 42) # #0f172a
    
    cv2.putText(img, message, (140, 230), cv2.FONT_HERSHEY_SIMPLEX, 0.9, (100, 116, 139), 2)
    cv2.putText(img, "Toggle System Switch ON to Resume Live Camera", (110, 270), cv2.FONT_HERSHEY_SIMPLEX, 0.5, (71, 85, 105), 1)
    
    current_time_str = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    cv2.putText(img, f"Time: {current_time_str}", (190, 310), cv2.FONT_HERSHEY_SIMPLEX, 0.5, (51, 65, 85), 1)
    
    ret, buffer = cv2.imencode('.jpg', img)
    return buffer.tobytes()

def make_simulated_frame(counter=0):
    """Creates a synthetic camera frame when physical camera is unavailable"""
    img = np.zeros((480, 640, 3), dtype=np.uint8)
    img[:, :] = (20, 28, 45)
    
    for x in range(0, 640, 80):
        cv2.line(img, (x, 0), (x, 480), (35, 45, 65), 1)
    for y in range(0, 480, 60):
        cv2.line(img, (0, y), (640, y), (35, 45, 65), 1)

    cv2.putText(img, "SECURITY CAM #1 - VIRTUAL SURVEILLANCE FEED", (20, 40), cv2.FONT_HERSHEY_SIMPLEX, 0.5, (0, 220, 255), 2)
    cv2.putText(img, "(Physical camera index unavailable. Simulated feed active.)", (20, 65), cv2.FONT_HERSHEY_SIMPLEX, 0.4, (140, 150, 170), 1)
    
    current_time_str = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    cv2.putText(img, f"REC [●]  {current_time_str}", (20, 460), cv2.FONT_HERSHEY_SIMPLEX, 0.5, (0, 0, 255), 1)
    
    x_pos = int(320 + 180 * np.sin(counter * 0.08))
    y_pos = int(240 + 80 * np.cos(counter * 0.08))
    cv2.circle(img, (x_pos, y_pos), 25, (255, 170, 40), -1)
    cv2.putText(img, "SIMULATED TARGET", (x_pos - 45, y_pos - 35), cv2.FONT_HERSHEY_SIMPLEX, 0.4, (255, 255, 255), 1)
    
    return img

def extract_clothing_color(frame, face_box=None):
    """
    Analyzes torso/body region directly below face to classify clothing color & physical features
    """
    if frame is None or frame.size == 0:
        return "Unknown Attire", "Standard"
    
    h, w, _ = frame.shape
    if face_box is not None:
        x1, y1, x2, y2 = face_box
        torso_y1 = min(h - 1, y2)
        torso_y2 = min(h, y2 + int((y2 - y1) * 1.8))
        torso_x1 = max(0, x1 - int((x2 - x1) * 0.3))
        torso_x2 = min(w, x2 + int((x2 - x1) * 0.3))
        
        if (torso_y2 - torso_y1) > 10 and (torso_x2 - torso_x1) > 10:
            roi = frame[torso_y1:torso_y2, torso_x1:torso_x2]
        else:
            roi = frame[int(h*0.4):int(h*0.9), int(w*0.2):int(w*0.8)]
    else:
        roi = frame[int(h*0.4):int(h*0.9), int(w*0.2):int(w*0.8)]
        
    if roi.size == 0:
        return "Dark Attire", "Standard Upper Wear"
        
    hsv = cv2.cvtColor(roi, cv2.COLOR_BGR2HSV)
    s_vals = hsv[:, :, 1].flatten()
    v_vals = hsv[:, :, 2].flatten()
    h_vals = hsv[:, :, 0].flatten()
    
    avg_s = float(np.mean(s_vals))
    avg_v = float(np.mean(v_vals))
    avg_h = float(np.mean(h_vals))
    
    if avg_v < 60:
        color_name = "Black / Dark Attire"
    elif avg_v > 200 and avg_s < 45:
        color_name = "White / Light Outfit"
    elif avg_s < 45:
        color_name = "Grey / Neutral Clothing"
    else:
        if avg_h < 10 or avg_h > 170:
            color_name = "Red / Crimson Top"
        elif 10 <= avg_h < 25:
            color_name = "Orange / Amber Wear"
        elif 25 <= avg_h < 35:
            color_name = "Yellow Top"
        elif 35 <= avg_h < 85:
            color_name = "Green / Emerald Outfit"
        elif 85 <= avg_h < 130:
            color_name = "Blue / Navy Clothing"
        elif 130 <= avg_h < 160:
            color_name = "Purple / Violet Wear"
        else:
            color_name = "Colored Attire"
            
    features = f"Upper Body: {color_name} | Brightness Index: {int(avg_v)}"
    return color_name, features

active_visitor_sessions = {}

def generate_frames():
    global camera, system_enabled, motion_detected, last_motion_time, last_log_time, current_raw_frame, active_visitor_sessions, active_stream_clients, door_unlocked_until
    with active_clients_lock:
        active_stream_clients += 1
    init_camera()
    
    db = SessionLocal()
    prev_gray = None
    cached_results = []
    frame_counter = 0
    PROCESS_EVERY_N_FRAMES = 3
    
    try:
        while True:
            if not system_enabled:
                with camera_lock:
                    if camera is not None:
                        try:
                            camera.release()
                        except Exception:
                            pass
                        camera = None
                standby_bytes = make_standby_frame("SYSTEM STANDBY (OFF)")
                try:
                    yield (b'--frame\r\n'
                           b'Content-Type: image/jpeg\r\n'
                           b'Content-Length: ' + str(len(standby_bytes)).encode() + b'\r\n\r\n'
                           + standby_bytes + b'\r\n')
                except (GeneratorExit, StopIteration):
                    break
                except Exception:
                    break
                time.sleep(0.15)
                continue
                
            if camera is None or not camera.isOpened():
                init_camera()

            frame = None
            with camera_lock:
                if camera is not None and camera.isOpened():
                    try:
                        success, captured = camera.read()
                        if success:
                            frame = captured
                    except Exception:
                        frame = None

            frame_counter += 1
            if frame is None:
                frame = make_simulated_frame(frame_counter)
                
            current_raw_frame = frame.copy()
            
            # 1. Motion Detection
            gray = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)
            has_motion, motion_area = detect_motion(prev_gray, gray)
            prev_gray = gray.copy()
            
            current_time = time.time()
            if has_motion:
                motion_detected = True
                last_motion_time = current_time
            elif (current_time - last_motion_time) > 4.0:
                motion_detected = False

            # Draw Motion Status Indicator on Frame
            if motion_detected:
                cv2.circle(frame, (30, 30), 8, (0, 165, 255), -1) # Orange Dot
                cv2.putText(frame, "MOTION DETECTED", (45, 35), cv2.FONT_HERSHEY_SIMPLEX, 0.5, (0, 165, 255), 2)
            else:
                cv2.circle(frame, (30, 30), 8, (100, 100, 100), -1)
                cv2.putText(frame, "NO MOTION (IDLE WAKEUP READY)", (45, 35), cv2.FONT_HERSHEY_SIMPLEX, 0.4, (150, 150, 150), 1)

            # 2. AI Face Recognition
            if frame_counter % PROCESS_EVERY_N_FRAMES == 0 and (motion_detected or frame_counter % 12 == 0):
                small_frame = cv2.resize(frame, (320, 240))
                scale_x = frame.shape[1] / 320.0
                scale_y = frame.shape[0] / 240.0
                
                raw_results = face_engine.recognize_faces(small_frame)
                
                cached_results = []
                for res in raw_results:
                    x1, y1, x2, y2 = res['box']
                    res['box'] = (int(x1 * scale_x), int(y1 * scale_y), int(x2 * scale_x), int(y2 * scale_y))
                    cached_results.append(res)
            
            for res in cached_results:
                x1, y1, x2, y2 = res['box']
                name = res['name']
                is_recognized = res['is_recognized']
                conf = res['confidence']
                
                color = (0, 255, 0) if is_recognized else (0, 0, 255)
                cv2.rectangle(frame, (x1, y1), (x2, y2), color, 2)
                
                label = f"{name} ({int(conf * 100)}%)"
                cv2.putText(frame, label, (x1, y1 - 10), cv2.FONT_HERSHEY_SIMPLEX, 0.6, color, 2)
                
                clothing_color, feature_info = extract_clothing_color(frame, (x1, y1, x2, y2))
                cv2.putText(frame, f"Wear: {clothing_color}", (x1, y2 + 18), cv2.FONT_HERSHEY_SIMPLEX, 0.45, (255, 255, 200), 1)

                session_key = name if is_recognized else f"Unknown_{int(current_time // 15)}"
                
                if session_key not in active_visitor_sessions:
                    ts = int(current_time)
                    prefix = 'rec' if is_recognized else 'unk'
                    
                    # 1. Save Full Camera View Snapshot (Full Scene/Window)
                    full_filename = f"full_{prefix}_{ts}_{x1}.jpg"
                    full_filepath = os.path.join(IMAGES_DIR, full_filename)
                    cv2.imwrite(full_filepath, current_raw_frame)
                    image_path = f"/images/{full_filename}"
                    
                    # 2. Save Face / Person Crop Snapshot
                    face_image_path = None
                    if res.get('face_crop_bgr') is not None and res['face_crop_bgr'].size > 0:
                        face_filename = f"face_{prefix}_{ts}_{x1}.jpg"
                        face_filepath = os.path.join(IMAGES_DIR, face_filename)
                        cv2.imwrite(face_filepath, res['face_crop_bgr'])
                        face_image_path = f"/images/{face_filename}"
                    else:
                        face_image_path = image_path
                        
                    now_dt = datetime.now()
                    status_str = "Recognized (Authorized)" if is_recognized else "Unknown Intrusion"
                    
                    log_entry = VisitorLog(
                        recognized_name=name,
                        status=status_str,
                        confidence=conf,
                        timestamp=now_dt,
                        entry_time=now_dt,
                        exit_time=None,
                        clothing_color=clothing_color,
                        features=feature_info,
                        image_path=image_path,
                        face_image_path=face_image_path
                    )
                    db.add(log_entry)
                    db.commit()
                    db.refresh(log_entry)
                    
                    # Unlock door when a registered user is recognized
                    if is_recognized:
                        from ..database.settings_manager import get_auto_lock_duration
                        lock_duration = get_auto_lock_duration()
                        door_unlocked_until = current_time + lock_duration
                        # Signal Arduino to energise relay with dynamic duration (non-blocking; safe if disconnected)
                        arduino_service.unlock(name, duration_sec=lock_duration)
                    
                    active_visitor_sessions[session_key] = {
                        "visitor_id": log_entry.visitor_id,
                        "name": name,
                        "entry_time": now_dt,
                        "last_seen": current_time
                    }
                else:
                    active_visitor_sessions[session_key]["last_seen"] = current_time

            # Expire sessions when subject exits camera range (> 2.5s inactivity)
            expired_keys = []
            for skey, sess in list(active_visitor_sessions.items()):
                if (current_time - sess["last_seen"]) > 2.5:
                    expired_keys.append(skey)
                    try:
                        log_rec = db.query(VisitorLog).filter(VisitorLog.visitor_id == sess["visitor_id"]).first()
                        if log_rec and log_rec.exit_time is None:
                            log_rec.exit_time = datetime.fromtimestamp(sess["last_seen"])
                            db.commit()
                    except Exception as ex:
                        print("Error updating exit time:", ex)

            for skey in expired_keys:
                if skey in active_visitor_sessions:
                    del active_visitor_sessions[skey]

            ret, buffer = cv2.imencode('.jpg', frame, [int(cv2.IMWRITE_JPEG_QUALITY), 80])
            frame_bytes = buffer.tobytes()
            
            try:
                yield (b'--frame\r\n'
                       b'Content-Type: image/jpeg\r\n'
                       b'Content-Length: ' + str(len(frame_bytes)).encode() + b'\r\n\r\n'
                       + frame_bytes + b'\r\n')
            except (GeneratorExit, StopIteration):
                break
            except Exception:
                break
            
            time.sleep(0.01)
            
    finally:
        with active_clients_lock:
            active_stream_clients = max(0, active_stream_clients - 1)
            should_release = (active_stream_clients == 0)
        if should_release and not system_enabled:
            release_camera()
        try:
            db.close()
        except Exception:
            pass

@router.get("/stream")
def video_feed():
    return StreamingResponse(
        generate_frames(), 
        media_type="multipart/x-mixed-replace; boundary=frame",
        headers={
            "Cache-Control": "no-cache, no-store, must-revalidate",
            "Pragma": "no-cache",
            "Expires": "0"
        }
    )

@router.get("/snapshot")
def get_snapshot():
    global current_raw_frame, system_enabled
    if not system_enabled:
        raise HTTPException(status_code=400, detail="System is currently turned OFF. Turn ON system to take snapshot.")
    if current_raw_frame is None:
        raise HTTPException(status_code=503, detail="Camera feed is initializing or unavailable.")
    ret, buffer = cv2.imencode('.jpg', current_raw_frame)
    return Response(content=buffer.tobytes(), media_type="image/jpeg")

@router.get("/state")
def get_system_state():
    global system_enabled, camera, motion_detected, door_unlocked_until
    return {
        "system_enabled": system_enabled,
        "camera_active": camera is not None and camera.isOpened() and system_enabled,
        "motion_detected": motion_detected,
        "door_unlocked": time.time() < door_unlocked_until
    }

@router.post("/toggle")
def toggle_system():
    global system_enabled
    system_enabled = not system_enabled
    if not system_enabled:
        release_camera()
        arduino_service.send_command("SECURITY_OFF")
        arduino_service.lock()
    else:
        arduino_service.send_command("SECURITY_ON")
    return {
        "system_enabled": system_enabled,
        "message": f"System turned {'ON' if system_enabled else 'OFF'}"
    }

@router.post("/enable")
def enable_system():
    global system_enabled
    system_enabled = True
    init_camera()
    arduino_service.send_command("SECURITY_ON")
    return {
        "system_enabled": True,
        "message": "System turned ON"
    }

@router.post("/disable")
def disable_system():
    global system_enabled
    system_enabled = False
    release_camera()
    arduino_service.send_command("SECURITY_OFF")
    arduino_service.lock()
    return {
        "system_enabled": False,
        "message": "System turned OFF"
    }

@router.post("/stop")
def stop_stream():
    release_camera()
    return {"message": "Stream stopped"}
