import subprocess
import sys
from pathlib import Path

import pytest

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
