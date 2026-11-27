import os
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles

from backend.database.session import engine, Base, SessionLocal
from backend.models.models import User
from backend.api import users, logs, video, arduino, settings
from backend.recognition.engine import face_engine
from backend.arduino.service import arduino_service

from sqlalchemy import inspect, text

# Create database tables & auto-migrate new columns
Base.metadata.create_all(bind=engine)
try:
    inspector = inspect(engine)
    if "visitors" in inspector.get_table_names():
        existing_cols = [c["name"] for c in inspector.get_columns("visitors")]
        with engine.connect() as conn:
            if "entry_time" not in existing_cols:
                conn.execute(text("ALTER TABLE visitors ADD COLUMN entry_time DATETIME"))
            if "exit_time" not in existing_cols:
                conn.execute(text("ALTER TABLE visitors ADD COLUMN exit_time DATETIME"))
            if "clothing_color" not in existing_cols:
                conn.execute(text("ALTER TABLE visitors ADD COLUMN clothing_color VARCHAR"))
            if "features" not in existing_cols:
                conn.execute(text("ALTER TABLE visitors ADD COLUMN features VARCHAR"))
            if "face_image_path" not in existing_cols:
                conn.execute(text("ALTER TABLE visitors ADD COLUMN face_image_path VARCHAR"))
            conn.commit()
except Exception as err:
    print("Migration notice:", err)

app = FastAPI(title="Smart Home Security API")

# Configure CORS for React frontend
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"], # In production, restrict to frontend domain
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Mount static images directory
BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
IMAGES_DIR = os.path.join(BASE_DIR, "images")
os.makedirs(IMAGES_DIR, exist_ok=True)
app.mount("/images", StaticFiles(directory=IMAGES_DIR), name="images")

# Include Routers
app.include_router(users.router, prefix="/api/users", tags=["Users"])
app.include_router(logs.router, prefix="/api/logs", tags=["Logs"])
app.include_router(video.router, prefix="/api/video", tags=["Video"])
app.include_router(arduino.router, prefix="/api/arduino", tags=["Arduino"])
app.include_router(settings.router, prefix="/api/settings", tags=["Settings"])

@app.on_event("startup")
def startup_event():
    # Load users from database into face engine memory
    print("Starting up. Loading known faces...")
    db = SessionLocal()
    try:
        users_in_db = db.query(User).all()
        face_engine.load_known_faces(users_in_db)
    finally:
        db.close()

    # Start Arduino serial service (non-blocking; tolerates no Arduino)
    # To fix a specific COM port, pass e.g. arduino_service.configure("COM3")
    arduino_service.configure()
    print("Arduino serial service started (auto-detecting port)")

if __name__ == "__main__":
    import uvicorn
    uvicorn.run("backend.main:app", host="0.0.0.0", port=8000, reload=True)
