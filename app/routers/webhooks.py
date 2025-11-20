from __future__ import annotations

import time
from datetime import datetime

import httpx
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from ..database import get_db
from ..models import Webhook
from ..schemas import WebhookCreate, WebhookListResponse, WebhookRead, WebhookTestResult, WebhookUpdate


router = APIRouter(tags=["webhooks"], prefix="/webhooks")


@router.get("", response_model=WebhookListResponse)
def list_webhooks(db: Session = Depends(get_db)) -> WebhookListResponse:
    webhooks = db.query(Webhook).order_by(Webhook.id).all()
    return WebhookListResponse(items=webhooks, total=len(webhooks))


@router.post("", response_model=WebhookRead, status_code=status.HTTP_201_CREATED)
def create_webhook(webhook_in: WebhookCreate, db: Session = Depends(get_db)) -> WebhookRead:
    db_obj = Webhook(
        url=webhook_in.url,
        event_type=webhook_in.event_type,
        description=webhook_in.description,
        active=webhook_in.active,
    )
    db.add(db_obj)
    db.commit()
    db.refresh(db_obj)
    return db_obj


@router.put("/{webhook_id}", response_model=WebhookRead)
def update_webhook(
    webhook_id: int,
    webhook_in: WebhookUpdate,
    db: Session = Depends(get_db),
) -> WebhookRead:
    db_obj = db.query(Webhook).get(webhook_id)
    if not db_obj:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Webhook not found")

    update_data = webhook_in.dict(exclude_unset=True)
    for field, value in update_data.items():
        setattr(db_obj, field, value)

    db.commit()
    db.refresh(db_obj)

    return db_obj


@router.delete("/{webhook_id}", status_code=status.HTTP_200_OK)
def delete_webhook(webhook_id: int, db: Session = Depends(get_db)) -> dict:
    db_obj = db.query(Webhook).get(webhook_id)
    if not db_obj:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Webhook not found")

    db.delete(db_obj)
    db.commit()

    return {"deleted": True}


@router.post("/{webhook_id}/test", response_model=WebhookTestResult)
async def test_webhook(webhook_id: int, db: Session = Depends(get_db)) -> WebhookTestResult:
    db_obj = db.query(Webhook).get(webhook_id)
    if not db_obj:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Webhook not found")

    payload = {
        "event_type": db_obj.event_type,
        "test": True,
        "timestamp": datetime.utcnow().isoformat() + "Z",
    }

    async with httpx.AsyncClient(timeout=10.0) as client:
        start = time.perf_counter()
        try:
            response = await client.post(db_obj.url, json=payload)
        except httpx.RequestError as exc:  # noqa: PERF203, BLE001
            elapsed_ms = (time.perf_counter() - start) * 1000.0
            raise HTTPException(
                status_code=status.HTTP_502_BAD_GATEWAY,
                detail=f"Failed to reach webhook URL: {exc}",
            ) from exc

        elapsed_ms = (time.perf_counter() - start) * 1000.0

    return WebhookTestResult(
        status_code=response.status_code,
        response_time_ms=elapsed_ms,
        ok=response.status_code < 400,
    )
