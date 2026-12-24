"""`python -m document_worker.reading <type> <file> <folder>`: writes `result.json` in the folder."""

import json
import subprocess
import sys
from pathlib import Path

from ..errors import ImportFailure
from ..model import Document, PictureLayout, TableLayout
from .margins import remove_margins
from .pdf import read_pdf
from .pictures import open_picture
from .scan import read_scan
from .word import read_word


def read_image(path: Path, folder: Path) -> Document:
    try:
        image = open_picture(path)
    except Exception as error:
        raise ImportFailure("damaged") from error
    pictures: dict[str, str] = {}
    layouts: dict[str, PictureLayout] = {}
    tables: list[TableLayout] = []
    page = read_scan(image, 1, folder, pictures, layouts, tables)
    return Document(pages=[page], pictures=pictures, layouts=layouts, tables=tables)


def main(kind: str, file: str, folder: str) -> None:
    read = {"pdf": read_pdf, "docx": read_word}.get(kind, read_image)
    result: dict[str, object]
    try:
        document = read(Path(file), Path(folder))
        remove_margins(document)
        result = {"document": document.model_dump()}
    except ImportFailure as failure:
        result = {"failure": failure.code}
    except subprocess.TimeoutExpired:
        result = {"failure": "timeout"}
    (Path(folder) / "result.json").write_text(json.dumps(result), encoding="utf-8")


main(*sys.argv[1:])
