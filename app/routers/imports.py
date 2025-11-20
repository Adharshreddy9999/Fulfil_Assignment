from __future__ import annotations

from pathlib import Path
from uuid import uuid4

from fastapi import APIRouter, File, HTTPException, UploadFile, status

from ..config import get_settings
from ..schemas import ImportStartResponse, ImportStatus
from ..tasks import import_products_task, init_import_status, read_import_status


router = APIRouter(tags=["imports"], prefix="/imports")

settings = get_settings()


@router.post("/upload", response_model=ImportStartResponse, status_code=status.HTTP_202_ACCEPTED)
async def upload_csv(file: UploadFile = File(...)) -> ImportStartResponse:
    if not file.filename.lower().endswith(".csv"):
        raise HTTPException(status_code=400, detail="Only CSV files are supported")

    import csv
    import tempfile

    task_id = str(uuid4())
    dest_path: Path = settings.upload_dir / f"{task_id}.csv"

    with tempfile.NamedTemporaryFile("w+b", delete=False) as tmp:
        while True:
            chunk = await file.read(1024 * 1024)
            if not chunk:
                break
            tmp.write(chunk)
        tmp.flush()

  
    def normalize_sku(sku):
        return sku.strip().lower() if sku else None

    with open(tmp.name, newline='', encoding='utf-8') as f:
        reader = csv.DictReader(f)
        fieldnames = reader.fieldnames
        deduped = {}
        for row in reader:
            sku_raw = row.get('sku') or row.get('SKU') or row.get('Sku')
            if not sku_raw:
                continue
            norm = normalize_sku(sku_raw)
            if norm:
                deduped[norm] = row  

    with dest_path.open('w', newline='', encoding='utf-8') as f:
        writer = csv.DictWriter(f, fieldnames=fieldnames)
        writer.writeheader()
        for row in deduped.values():
            writer.writerow(row)

    init_import_status(task_id)
    import_products_task.delay(task_id, str(dest_path))

    return ImportStartResponse(task_id=task_id)


@router.get("/status/{task_id}", response_model=ImportStatus)
def get_import_status(task_id: str) -> ImportStatus:
    status_data = read_import_status(task_id)
    if not status_data:
        raise HTTPException(status_code=404, detail="Unknown import task")

    return ImportStatus(task_id=task_id, **status_data)
