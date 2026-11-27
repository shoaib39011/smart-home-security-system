from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session
from typing import List

from ..database.session import get_db
from ..models.models import VisitorLog
from ..schemas.schemas import VisitorLogResponse

router = APIRouter()

@router.get("/", response_model=List[VisitorLogResponse])
def get_visitor_logs(db: Session = Depends(get_db), skip: int = 0, limit: int = 100):
    logs = db.query(VisitorLog).order_by(VisitorLog.timestamp.desc()).offset(skip).limit(limit).all()
    return logs
