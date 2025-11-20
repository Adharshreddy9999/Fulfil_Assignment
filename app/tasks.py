from __future__ import annotations

import csv
import os
import time
from datetime import datetime
from typing import Any, Dict, List, Optional

import httpx
from redis import Redis
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from .celery_app import celery_app
from .config import get_settings
from .database import SessionLocal
from .models import Product, Webhook


settings = get_settings()

redis_client = Redis.from_url(settings.redis_url, decode_responses=True)

IMPORT_STATUS_KEY_PREFIX = "import_status:"
IMPORT_STATUS_TTL_SECONDS = 60 * 60 * 24  


def _import_status_key(task_id: str) -> str:
    return f"{IMPORT_STATUS_KEY_PREFIX}{task_id}"


def init_import_status(task_id: str) -> None:
    key = _import_status_key(task_id)
    redis_client.hset(
        key,
        mapping={
            "status": "queued",
            "phase": "queued",
            "total_rows": 0,
            "processed_rows": 0,
            "error": "",
        },
    )
    redis_client.expire(key, IMPORT_STATUS_TTL_SECONDS)


def update_import_status(task_id: str, **fields: Any) -> None:
    key = _import_status_key(task_id)
    mapping = {k: str(v) for k, v in fields.items() if v is not None}
    if mapping:
        redis_client.hset(key, mapping=mapping)


def read_import_status(task_id: str) -> Optional[Dict[str, Any]]:
    key = _import_status_key(task_id)
    data = redis_client.hgetall(key)
    if not data:
        return None
    return {
        "status": data.get("status", "unknown"),
        "phase": data.get("phase", ""),
        "total_rows": int(data.get("total_rows", 0)),
        "processed_rows": int(data.get("processed_rows", 0)),
        "error": data.get("error") or None,
    }


def _count_csv_rows(file_path: str) -> int:
    total = 0
    with open(file_path, "r", newline="", encoding="utf-8") as f:
        reader = csv.DictReader(f)
        for _ in reader:
            total += 1
    return total


def _bulk_upsert_products(session: Session, rows: List[Dict[str, Any]]) -> None:
    if not rows:
        return

    for row in rows:
        row["sku_normalized"] = row["sku_normalized"].strip().lower()

    stmt = insert(Product).values([
        {k: v for k, v in row.items() if k not in ("price", "currency")}
        for row in rows
    ])
    stmt = stmt.on_conflict_do_update(
        index_elements=[Product.sku_normalized],
        set_={
            "sku": stmt.excluded.sku,
            "name": stmt.excluded.name,
            "description": stmt.excluded.description,
            "active": stmt.excluded.active,
        },
    )
    session.execute(stmt)
    session.commit()


@celery_app.task(name="import_products")
def import_products_task(task_id: str, file_path: str) -> Dict[str, Any]:
    session: Session = SessionLocal()

    def normalize_sku(sku):
        return sku.strip().lower() if sku else None

    def deduplicate_products(rows):
        deduped = {}
        for row in rows:
            norm_sku = normalize_sku(row["sku"])
            if norm_sku:
                row["sku_normalized"] = norm_sku
                deduped[norm_sku] = row  
        return list(deduped.values())

    try:
        update_import_status(task_id, status="running", phase="parsing", processed_rows=0)
        total_rows = _count_csv_rows(file_path)
        update_import_status(task_id, total_rows=total_rows, phase="importing")

        all_rows = []
        with open(file_path, "r", newline="", encoding="utf-8") as f:
            reader = csv.DictReader(f)
            for row in reader:
                sku_raw = row.get("sku") or row.get("SKU") or row.get("Sku")
                if not sku_raw:
                    continue
                sku = sku_raw.strip()
                if not sku:
                    continue

                name = row.get("name") or row.get("Name") or sku
                description = row.get("description") or row.get("Description")
                all_rows.append({
                    "sku": sku,
                    "name": name,
                    "description": description,
                    "active": True,
                })

        deduped_rows = deduplicate_products(all_rows)

        processed = 0
        chunk_size = 1000
        for i in range(0, len(deduped_rows), chunk_size):
            chunk = deduped_rows[i:i+chunk_size]
            _bulk_upsert_products(session, chunk)
            processed += len(chunk)
            update_import_status(task_id, processed_rows=processed)

        update_import_status(
            task_id,
            status="completed",
            phase="completed",
            processed_rows=processed,
        )

        enqueue_event(
            "import.completed",
            {"task_id": task_id, "total_rows": total_rows, "processed_rows": processed},
        )

        return {"total_rows": total_rows, "processed_rows": processed}

    except Exception as exc:  
        update_import_status(task_id, status="failed", phase="failed", error=str(exc))
        raise

    finally:
        session.close()
        try:
            os.remove(file_path)
        except OSError:
            pass


def enqueue_event(event_type: str, payload: Dict[str, Any]) -> None:
    session: Session = SessionLocal()
    try:
        webhooks = (
            session.query(Webhook)
            .filter(Webhook.event_type == event_type, Webhook.active.is_(True))
            .all()
        )
        for webhook in webhooks:
            deliver_webhook_task.delay(webhook.id, event_type, payload)
    finally:
        session.close()


@celery_app.task(name="deliver_webhook")
def deliver_webhook_task(webhook_id: int, event_type: str, payload: Dict[str, Any]) -> Dict[str, Any]:
    session: Session = SessionLocal()
    try:
        webhook = session.query(Webhook).get(webhook_id)
        if not webhook or not webhook.active:
            return {"skipped": True}

        with httpx.Client(timeout=10.0) as client:
            start = time.perf_counter()
            response = client.post(
                webhook.url,
                json={
                    "event_type": event_type,
                    "data": payload,
                    "sent_at": datetime.utcnow().isoformat() + "Z",
                },
            )
            elapsed_ms = (time.perf_counter() - start) * 1000.0

        return {
            "status_code": response.status_code,
            "response_time_ms": elapsed_ms,
        }

    finally:
        session.close()
