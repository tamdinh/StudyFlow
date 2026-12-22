"""`python -m document_worker.reading <type> <file> <folder>`: writes `result.json` in the folder."""

import json
import subprocess
import sys
from pathlib import Path

from ..errors import ImportFailure
from ..model import Document, Page
from .ocr import recognise
from .pdf import read_pdf
from .pictures import open_picture, save_picture
from .word import read_word


def read_image(path: Path, folder: Path) -> Document:
    try:
        image = open_picture(path)
    except Exception as error:
        raise ImportFailure("damaged") from error
    lines, accuracy = recognise(image)
    file = save_picture(image, folder, "page-1", photo=True)
    page = Page(number=1, lines=lines, image=file, scanned_accuracy=accuracy)
    return Document(pages=[page], pictures={})


def main(kind: str, file: str, folder: str) -> None:
    read = {"pdf": read_pdf, "docx": read_word}.get(kind, read_image)
    result: dict[str, object]
    try:
        result = {"document": read(Path(file), Path(folder)).model_dump()}
    except ImportFailure as failure:
        result = {"failure": failure.code}
    except subprocess.TimeoutExpired:
        result = {"failure": "timeout"}
    (Path(folder) / "result.json").write_text(json.dumps(result), encoding="utf-8")


main(*sys.argv[1:])
