"""Text recognition with Tesseract. The only place that knows which program does it."""

import csv
import io
import re
import subprocess
import tempfile
from pathlib import Path

from PIL import Image

from ..model import Line, Region

LANGUAGES = "vie+eng"
SECONDS = 120
BEST_SIDE = 3000
"""Pixels. On a page of this height, letters are large enough to be read well."""


def recognise(image: Image.Image) -> tuple[list[Line], float]:
    """The lines in a picture, and how sure Tesseract is of them, from 0 to 1."""
    if max(image.size) < BEST_SIDE:
        factor = BEST_SIDE / max(image.size)
        image = image.resize((round(image.width * factor), round(image.height * factor)))
    with tempfile.TemporaryDirectory() as folder:
        path = Path(folder) / "page.png"
        image.convert("L").save(path)
        # 4: one column with text of different sizes. The default leaves out what follows a table.
        result = subprocess.run(
            ["tesseract", str(path), "stdout", "-l", LANGUAGES, "--psm", "4", "tsv"],
            capture_output=True,
            check=True,
            timeout=SECONDS,
        )
    rows = csv.DictReader(io.StringIO(result.stdout.decode()), delimiter="\t", quoting=csv.QUOTE_NONE)
    words_by_line: dict[tuple[str, str, str], list[dict[str, str]]] = {}
    for row in rows:
        if row["level"] == "5" and row["text"].strip():
            key = (row["block_num"], row["par_num"], row["line_num"])
            words_by_line.setdefault(key, []).append(row)

    lines = []
    for words in words_by_line.values():
        left = min(int(word["left"]) for word in words)
        top = min(int(word["top"]) for word in words)
        right = max(int(word["left"]) + int(word["width"]) for word in words)
        bottom = max(int(word["top"]) + int(word["height"]) for word in words)
        region = Region(
            x=left / image.width,
            y=top / image.height,
            width=(right - left) / image.width,
            height=(bottom - top) / image.height,
        )
        text = " ".join(word["text"] for word in words)
        # The third option is easily taken for a currency.
        lines.append(Line(text=re.sub(r"€(?=\s*[.)])", "C", text), region=region))
    sure = [float(word["conf"]) / 100 for words in words_by_line.values() for word in words]
    return lines, sum(sure) / len(sure) if sure else 0.0
