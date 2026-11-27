from pydantic import BaseModel, ConfigDict
from typing import List, Optional
from datetime import datetime

class UserBase(BaseModel):
    user_id: str
    name: str
    email: Optional[str] = None

class UserCreate(UserBase):
    pass

class UserResponse(UserBase):
    created_at: datetime

    model_config = ConfigDict(from_attributes=True)

class VisitorLogResponse(BaseModel):
    visitor_id: int
    recognized_name: str
    status: str
    confidence: float
    timestamp: datetime
    entry_time: Optional[datetime] = None
    exit_time: Optional[datetime] = None
    clothing_color: Optional[str] = None
    features: Optional[str] = None
    image_path: Optional[str] = None
    face_image_path: Optional[str] = None

    model_config = ConfigDict(from_attributes=True)

class SystemStatusResponse(BaseModel):
    status: str
    camera_active: bool
    registered_users_count: int
    today_recognized: int
    today_unknown: int
