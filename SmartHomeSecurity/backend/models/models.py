from sqlalchemy import Column, String, Float, DateTime, Integer, JSON, Boolean
from sqlalchemy.sql import func
from ..database.session import Base
from datetime import datetime

def get_current_time():
    return datetime.now()

class User(Base):
    __tablename__ = "users"

    user_id = Column(String, primary_key=True, index=True)
    name = Column(String, nullable=False)
    email = Column(String, nullable=True)
    embedding = Column(JSON, nullable=False)
    created_at = Column(DateTime, default=get_current_time)

class VisitorLog(Base):
    __tablename__ = "visitors"

    visitor_id = Column(Integer, primary_key=True, autoincrement=True)
    recognized_name = Column(String, nullable=False)
    status = Column(String, nullable=False)
    confidence = Column(Float, nullable=False)
    timestamp = Column(DateTime, default=get_current_time)
    entry_time = Column(DateTime, default=get_current_time)
    exit_time = Column(DateTime, nullable=True)
    clothing_color = Column(String, nullable=True)
    features = Column(String, nullable=True)
    image_path = Column(String, nullable=True)
    face_image_path = Column(String, nullable=True)

class TempPin(Base):
    __tablename__ = "temp_pins"

    id = Column(Integer, primary_key=True, autoincrement=True)
    label = Column(String, nullable=False)
    pin = Column(String, nullable=False, index=True)
    expires_at = Column(DateTime, nullable=True)
    max_uses = Column(Integer, nullable=True)
    uses_count = Column(Integer, default=0, nullable=False)
    is_active = Column(Boolean, default=True, nullable=False)
    created_at = Column(DateTime, default=get_current_time)
