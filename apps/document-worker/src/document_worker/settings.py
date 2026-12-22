"""Environment variables. The same names as in the web application."""

import os
from dataclasses import dataclass

DEFAULT_MODEL = "gpt-6.1-terra"


@dataclass(frozen=True)
class StorageSettings:
    endpoint: str
    bucket: str
    access_key_id: str
    secret_access_key: str


@dataclass(frozen=True)
class Settings:
    database_url: str
    storage: StorageSettings | None
    """None when file storage is not set up. Then nobody can upload a document either."""
    openai_api_key: str | None
    """None: questions are found by rules."""
    openai_model: str


def read_settings() -> Settings:
    # Hosting dashboards produce empty values, which count as missing.
    env = {name: value.strip() for name, value in os.environ.items() if value.strip()}
    if "DATABASE_URL" not in env:
        raise SystemExit("DATABASE_URL is missing")
    names = ["R2_ENDPOINT", "R2_BUCKET", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY"]
    missing = [name for name in names if name not in env]
    if missing and len(missing) < len(names):
        raise SystemExit(f"File storage is only partly set up. Missing: {', '.join(missing)}")
    return Settings(
        database_url=env["DATABASE_URL"],
        storage=None if missing else StorageSettings(*(env[name] for name in names)),
        openai_api_key=env.get("OPENAI_API_KEY"),
        openai_model=env.get("OPENAI_MODEL", DEFAULT_MODEL),
    )
