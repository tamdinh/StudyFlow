import os
import subprocess
import sys
import uuid
from pathlib import Path
from urllib.parse import urlsplit

import pytest

from document_worker import jobs
from document_worker.model import Document, FileType
from document_worker.sandbox import read_document

FIXTURES = Path(__file__).parent / "fixtures"


@pytest.fixture
def read(tmp_path: Path):
    """Reads a file as the worker does, in its own process."""

    def run(kind: FileType, file: Path) -> Document:
        folder = tmp_path / "work"
        folder.mkdir(exist_ok=True)
        return read_document(kind, file, folder)

    return run


@pytest.fixture(scope="session", autouse=True)
def needs_tesseract() -> None:
    languages = subprocess.run(["tesseract", "--list-langs"], capture_output=True, text=True).stdout
    if "vie" not in languages.split():
        sys.exit("Install tesseract-ocr and tesseract-ocr-vie first")


@pytest.fixture
def database():
    url = os.environ["DATABASE_URL"]
    # These tests write, so they refuse any database that is not on this machine.
    assert urlsplit(url).hostname in ("localhost", "127.0.0.1")
    with jobs.connect(url) as connection:
        yield connection


@pytest.fixture
def owner(database):
    user = uuid.uuid4()
    database.execute("insert into auth.users (id, email) values (%s, %s)", (user, f"{user}@example.com"))
    yield user
    database.execute("delete from auth.users where id = %s", (user,))
