"""`python -m document_worker.reading <type> <file> <folder> [part]`: writes `result.json` in the folder."""

import json
import subprocess
import sys
from pathlib import Path

from ..errors import ImportFailure
from ..model import Document, Part, PictureLayout, TableLayout
from .margins import remove_margins
from .pdf import read_pdf
from .pictures import open_picture
from .scan import read_part_of_scan, read_scan
from .word import read_word


def read_image(path: Path, folder: Path, part: Part | None = None) -> Document:
    try:
        image = open_picture(path)
    except Exception as error:
        raise ImportFailure("damaged") from error
    pictures: dict[str, str] = {}
    layouts: dict[str, PictureLayout] = {}
    tables: list[TableLayout] = []
    if part:
        page = read_part_of_scan(image, part.region, folder, pictures, layouts, tables)
    else:
        page = read_scan(image, 1, folder, pictures, layouts, tables)
    return Document(pages=[page], pictures=pictures, layouts=layouts, tables=tables)


def main(kind: str, file: str, folder: str, wanted: str | None = None) -> None:
    part = Part.model_validate_json(wanted) if wanted else None
    result: dict[str, object]
    try:
        if kind == "docx":
            document = read_word(Path(file), Path(folder))
        else:
            read = read_pdf if kind == "pdf" else read_image
            document = read(Path(file), Path(folder), part)
        remove_margins(document)
        result = {"document": document.model_dump()}
    except ImportFailure as failure:
        result = {"failure": failure.code}
    except subprocess.TimeoutExpired:
        result = {"failure": "timeout"}
    (Path(folder) / "result.json").write_text(json.dumps(result), encoding="utf-8")


main(*sys.argv[1:])
