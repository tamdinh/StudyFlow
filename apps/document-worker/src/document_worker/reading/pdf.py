"""PDF files: their text with its place on the page, tables and pictures."""

import re
import statistics
import unicodedata
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

import pdfplumber
from pdfminer.pdfdocument import PDFPasswordIncorrect
from PIL import Image

from ..errors import ImportFailure
from ..model import Document, Line, Page, Region
from .ocr import recognise
from .pictures import save_picture

MAX_PAGES = 30
DPI = 200
"""Enough for text recognition, and for a sharp picture of the page."""
SMALL = 0.88
"""Raised and lowered figures are smaller than this share of the usual size."""
SMALLEST_PICTURE = 30
"""Points. Anything smaller is a bullet, an underline or a logo."""

type Box = tuple[float, float, float, float]
"""Left, top, right, bottom, in points."""


def read_pdf(path: Path, folder: Path) -> Document:
    try:
        pdf = pdfplumber.open(path)
    except Exception as error:
        # pdfplumber wraps the errors of pdfminer.
        is_locked = any(isinstance(cause, PDFPasswordIncorrect) for cause in (error, *error.args))
        raise ImportFailure("password" if is_locked else "damaged") from error
    with pdf:
        if len(pdf.pages) > MAX_PAGES:
            raise ImportFailure("tooManyPages")
        document = Document(pages=[], pictures={})
        for page in pdf.pages:
            document.pages.append(_read_page(page, folder, document.pictures))
            page.close()
        return document


def _read_page(page: Any, folder: Path, pictures: dict[str, str]) -> Page:
    image: Image.Image = page.to_image(resolution=DPI).original.convert("RGB")
    result = Page(
        number=page.page_number,
        lines=[],
        image=save_picture(image, folder, f"page-{page.page_number}", photo=True),
    )
    if _is_unreadable(page):
        result.lines, result.scanned_accuracy = recognise(image)
        return result

    # Drawn twice to look bold, letters would be read twice.
    page = page.dedupe_chars()
    tables = [table for table in page.find_tables() if _is_real_table(table)]
    table_boxes: list[Box] = [table.bbox for table in tables]
    picture_boxes = _picture_boxes(page, table_boxes)
    elsewhere = [
        char for char in page.chars if not any(_holds(box, char) for box in (*table_boxes, *picture_boxes))
    ]

    # Each piece with its vertical place, to put them in reading order.
    pieces = [(row.top, row.text(_rules(page)), row.box) for row in _rows(elsewhere)]
    for table, box in zip(tables, table_boxes, strict=True):
        pieces.append((box[1], "\n".join(_table_lines(table)), box))
    scale = DPI / 72
    for box in picture_boxes:
        name = f"picture-{len(pictures) + 1}"
        left, top, right, bottom = (value * scale for value in box)
        cut = image.crop((int(left), int(top), int(right) + 1, int(bottom) + 1))
        pictures[name] = save_picture(cut, folder, name, photo=False)
        # By its middle: beside a question, it often starts a little higher than the text.
        pieces.append(((box[1] + box[3]) / 2, f"![]({name})", box))

    width, height = float(page.width), float(page.height)
    for _, text, (left, top, right, bottom) in sorted(pieces, key=lambda piece: piece[0]):
        is_at_edge = top < height * 0.08 or bottom > height * 0.92
        if not text.strip() or (is_at_edge and _is_page_number(text)):
            continue
        region = Region(
            x=max(0, left / width),
            y=max(0, top / height),
            width=min(1, (right - left) / width),
            height=min(1, (bottom - top) / height),
        )
        result.lines.append(Line(text=text, region=region))
    return result


def _is_unreadable(page: Any) -> bool:
    """A scan has no letters. Some fonts do not say which letters they show."""
    letters = [char["text"] for char in page.chars if char["text"].strip()]
    unknown = sum(text.startswith("(cid:") or text == "\ufffd" for text in letters)
    return len(letters) < 20 or unknown > len(letters) / 10


def _is_page_number(text: str) -> bool:
    return re.fullmatch(r"(?i)\s*(trang|page)?\s*\d+(\s*[/-]\s*\d+)?\s*", text) is not None


def _holds(box: Box, char: dict[str, Any]) -> bool:
    x, y = (char["x0"] + char["x1"]) / 2, (char["top"] + char["bottom"]) / 2
    return bool(box[0] <= x <= box[2] and box[1] <= y <= box[3])


# --- Tables ---------------------------------------------------------------------------------------


def _is_real_table(table: Any) -> bool:
    rows = table.extract()
    filled = sum(bool(cell and cell.strip()) for row in rows for cell in row)
    # A frame around text is one cell, and empty boxes are for the student to write in.
    return len(rows) >= 2 and max(len(row) for row in rows) >= 2 and filled >= 2


def table_text(rows: list[list[str]]) -> list[str]:
    cells = [[re.sub(r"\s+", " ", cell).strip().replace("|", r"\|") for cell in row] for row in rows]
    return [f"| {' | '.join(row)} |" for row in cells]


def _table_lines(table: Any) -> list[str]:
    rows = [[cell or "" for cell in row] for row in table.extract()]
    return table_text([[unicodedata.normalize("NFC", cell) for cell in row] for row in rows])


# --- Pictures -------------------------------------------------------------------------------------


def _picture_boxes(page: Any, tables: list[Box]) -> list[Box]:
    area = page.width * page.height

    def boxes(objects: list[dict[str, Any]]) -> list[Box]:
        found: list[Box] = []
        for item in objects:
            box = (
                max(0, item["x0"]),
                max(0, item["top"]),
                min(page.width, item["x1"]),
                min(page.height, item["bottom"]),
            )
            size = (box[2] - box[0]) * (box[3] - box[1])
            # A frame or a background covers most of the page and is not a picture.
            if size < area / 2 and not any(_overlap(box, table) for table in tables):
                found.append(box)
        return found

    def is_large(box: Box) -> bool:
        return box[2] - box[0] >= SMALLEST_PICTURE and box[3] - box[1] >= SMALLEST_PICTURE

    photos = [box for box in boxes(page.images) if is_large(box)]
    # Without the cap, a page made of thousands of tiny strokes would take minutes.
    strokes = boxes([*page.curves, *page.lines, *page.rects][:3000])
    drawings = [
        box
        for box in _join(strokes)
        # A frame around a paragraph is not a drawing. A drawing has a few letters in it.
        if is_large(box) and sum(_holds(box, char) for char in page.chars) < 40
    ]
    return _join([*photos, *drawings])


def _overlap(a: Box, b: Box, margin: float = 0) -> bool:
    return (
        a[0] <= b[2] + margin and b[0] <= a[2] + margin and a[1] <= b[3] + margin and b[1] <= a[3] + margin
    )


def _join(boxes: list[Box], margin: float = 6) -> list[Box]:
    """One box for each group that touches."""
    groups: list[Box] = []
    for box in boxes:
        current = box
        while touching := [group for group in groups if _overlap(group, current, margin)]:
            groups = [group for group in groups if group not in touching]
            every = [current, *touching]
            current = (
                min(b[0] for b in every),
                min(b[1] for b in every),
                max(b[2] for b in every),
                max(b[3] for b in every),
            )
        groups.append(current)
    return groups


# --- Text -----------------------------------------------------------------------------------------


def _rules(page: Any) -> list[Box]:
    """Horizontal strokes: one just below a letter underlines it."""
    return [
        (item["x0"], item["top"], item["x1"], item["bottom"])
        for item in [*page.lines, *page.rects]
        if item["bottom"] - item["top"] < 2 and item["x1"] - item["x0"] > 2
    ]


@dataclass
class _Row:
    """The letters of one line."""

    chars: list[dict[str, Any]] = field(default_factory=list)
    small: list[dict[str, Any]] = field(default_factory=list)
    """Raised or lowered, such as the 2 in x²."""

    @property
    def top(self) -> float:
        return float(statistics.median(char["top"] for char in self.chars))

    @property
    def bottom(self) -> float:
        return float(statistics.median(char["bottom"] for char in self.chars))

    @property
    def box(self) -> Box:
        every = [*self.chars, *self.small]
        return (
            min(char["x0"] for char in every),
            min(char["top"] for char in every),
            max(char["x1"] for char in every),
            max(char["bottom"] for char in every),
        )

    def text(self, rules: list[Box]) -> str:
        middle = (self.top + self.bottom) / 2
        parts: list[str] = []
        style = ""
        end: float | None = None
        for char in sorted([*self.chars, *self.small], key=lambda char: char["x0"]):
            value = char["text"]
            if not value.strip():
                # The gap to the next letter says the same.
                continue
            if any(char is other for other in self.small):
                is_raised = (char["top"] + char["bottom"]) / 2 < middle
                new_style = "sup" if is_raised else "sub"
            elif _is_red(char):
                new_style = "mark"
            elif any(_underlines(rule, char) for rule in rules):
                new_style = "u"
            else:
                new_style = ""
            has_gap = end is not None and char["x0"] - end > char["size"] * 0.18
            if new_style != style:
                parts.append(f"</{style}>" if style else "")
                parts.append(" " if has_gap else "")
                parts.append(f"<{new_style}>" if new_style else "")
                style = new_style
            elif has_gap:
                parts.append(" ")
            parts.append(value)
            end = char["x1"]
        parts.append(f"</{style}>" if style else "")
        return unicodedata.normalize("NFC", "".join(parts))


def _rows(chars: list[dict[str, Any]]) -> list[_Row]:
    letters = [char for char in chars if char["text"].strip()]
    if not letters:
        return []
    usual = statistics.median(char["size"] for char in letters)
    rows: list[_Row] = []
    for char in sorted(letters, key=lambda char: (char["bottom"], char["x0"])):
        if char["size"] < usual * SMALL:
            continue
        near = [row for row in rows[-3:] if abs(row.bottom - char["bottom"]) < usual * 0.35]
        if near:
            near[-1].chars.append(char)
        else:
            rows.append(_Row([char]))
    rest: list[dict[str, Any]] = []
    for char in letters:
        if char["size"] >= usual * SMALL:
            continue
        middle = (char["top"] + char["bottom"]) / 2
        # Beside a letter of the line, slightly higher or lower.
        host = next(
            (
                row
                for row in rows
                if row.top - usual * 0.4 < middle < row.bottom + usual * 0.4
                and any(abs(char["x0"] - other["x1"]) < usual * 1.5 for other in row.chars)
            ),
            None,
        )
        if host:
            host.small.append(char)
        else:
            rest.append(char)
    # What is left is small print on lines of its own.
    for char in sorted(rest, key=lambda char: (char["bottom"], char["x0"])):
        near = [row for row in rows if abs(row.bottom - char["bottom"]) < char["size"] * 0.35]
        if near:
            near[-1].chars.append(char)
        else:
            rows.append(_Row([char]))
    return rows


def _underlines(rule: Box, char: dict[str, Any]) -> bool:
    middle = (char["x0"] + char["x1"]) / 2
    distance = rule[1] - (char["bottom"] - char["size"] * 0.15)
    return bool(rule[0] <= middle <= rule[2] and abs(distance) < char["size"] * 0.22)


def _is_red(char: dict[str, Any]) -> bool:
    color = char.get("non_stroking_color")
    if not isinstance(color, tuple | list) or len(color) != 3:
        return False
    red, green, blue = color
    return bool(red > 0.6 and green < 0.35 and blue < 0.35)
