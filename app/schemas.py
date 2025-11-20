from __future__ import annotations

from datetime import datetime
from typing import List, Optional

from pydantic import BaseModel, Field


class ProductBase(BaseModel):
    sku: str = Field(..., max_length=64)
    name: str = Field(..., max_length=255)
    description: Optional[str] = None
    active: bool = True


class ProductCreate(ProductBase):
    pass


class ProductUpdate(BaseModel):
    name: Optional[str] = None
    description: Optional[str] = None
    active: Optional[bool] = None


class ProductRead(ProductBase):
    id: int
    created_at: datetime
    updated_at: datetime

    class Config:
        orm_mode = True


class ProductListResponse(BaseModel):
    items: List[ProductRead]
    total: int
    page: int
    page_size: int


class ImportStartResponse(BaseModel):
    task_id: str


class ImportStatus(BaseModel):
    task_id: str
    status: str
    phase: str
    total_rows: int
    processed_rows: int
    error: Optional[str] = None


class WebhookBase(BaseModel):
    url: str
    event_type: str
    description: Optional[str] = None
    active: bool = True


class WebhookCreate(WebhookBase):
    pass


class WebhookUpdate(BaseModel):
    url: Optional[str] = None
    event_type: Optional[str] = None
    description: Optional[str] = None
    active: Optional[bool] = None


class WebhookRead(WebhookBase):
    id: int
    created_at: datetime
    updated_at: datetime

    class Config:
        orm_mode = True


class WebhookListResponse(BaseModel):
    items: List[WebhookRead]
    total: int


class WebhookTestResult(BaseModel):
    status_code: int
    response_time_ms: float
    ok: bool
