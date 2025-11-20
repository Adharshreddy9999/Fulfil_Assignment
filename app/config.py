from __future__ import annotations

import os
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path

from dotenv import load_dotenv


load_dotenv()


@dataclass
class Settings:
    app_name: str
    environment: str
    database_url: str
    redis_url: str
    celery_broker_url: str
    celery_result_backend: str
    upload_dir: Path


@lru_cache
def get_settings() -> Settings:
    """Load application settings from environment variables with sensible defaults."""

    database_url = os.getenv(
        "DATABASE_URL",
        "postgresql+psycopg2://postgres:postgres@localhost:5432/postgres",
    )
    redis_url = os.getenv("REDIS_URL", "redis://localhost:6379/0")

    celery_broker_url = os.getenv("CELERY_BROKER_URL", redis_url)
    celery_result_backend = os.getenv("CELERY_RESULT_BACKEND", redis_url)

    upload_dir = Path(os.getenv("UPLOAD_DIR", "uploads"))
    upload_dir.mkdir(parents=True, exist_ok=True)

    return Settings(
        app_name=os.getenv("APP_NAME", "Acme Product Importer"),
        environment=os.getenv("ENVIRONMENT", "local"),
        database_url=database_url,
        redis_url=redis_url,
        celery_broker_url=celery_broker_url,
        celery_result_backend=celery_result_backend,
        upload_dir=upload_dir,
    )
