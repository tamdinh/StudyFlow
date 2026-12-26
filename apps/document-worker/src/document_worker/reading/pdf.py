"""PDF files: their text with its place on the page, tables and pictures."""

import re
import statistics
import unicodedata
from collections.abc import Callable
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

import cv2
import numpy as np
import pdfplumber
from pdfminer.pdfdocument import PDFPasswordIncorrect
from PIL import Image

from ..errors import ImportFailure
from ..model import Align, Document, Line, Page, Part, Region, TableLayout
from ..words import tidy_tags, without_tags
from .braces import find_braces
from .columns import Word, find_columns
from .figures import gather, layout, uncut
from .omml import SYMBOLS
from .paragraphs import Row, arrange
from .pictures import PAGE_MAX_SIDE, blank_outside, pixels_of, save_picture
from .scan import read_scan
from .symbols import meaning
from .tables import side, table_layout, table_text

MAX_PAGES = 30
DPI = 200
"""Enough for text recognition, and for a sharp picture of the page."""
SMALL = 0.88
"""Raised and lowered figures are smaller than this share of the usual size."""
_ITALIC = re.compile(r"(?i)italic|oblique|cmti|cmmi|cmsl|cmbxti|[-,]it$")
_BOLD = re.compile(r"(?i)bold|black|heavy|cmbx|demi|[-,]bd$")
SMALLEST_PICTURE = 30
"""Points. Anything smaller is a bullet, an underline or a logo."""

type Box = tuple[float, float, float, float]
"""Left, top, right, bottom, in points."""


def read_pdf(path: Path, folder: Path, part: Part | None = None) -> Document:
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
        if part:
            if not 1 <= part.page <= len(pdf.pages):
                raise ImportFailure("damaged")
            read = _read_page(pdf.pages[part.page - 1], folder, document, part.region)
            document.pages.append(read.model_copy(update={"number": 1}))
            return document
        for page in pdf.pages:
            document.pages.append(_read_page(page, folder, document))
            page.close()
        return document


def _read_page(page: Any, folder: Path, document: Document, only: Region | None = None) -> Page:
    """With `only`, only what is there; the picture of the page is that part alone."""
    pictures, layouts = document.pictures, document.layouts
    image: Image.Image = page.to_image(resolution=DPI).original.convert("RGB")
    if _is_unreadable(page):
        if only:
            image = blank_outside(image, only)
        return read_scan(image, page.page_number, folder, pictures, layouts, document.tables)
    whole = image
    if only:
        whole, image = image.crop(pixels_of(only, image)), blank_outside(image, only)
    result = Page(
        number=page.page_number,
        lines=[],
        image=save_picture(whole, folder, f"page-{page.page_number}", photo=True, max_side=PAGE_MAX_SIDE),
    )
    # Some files keep the neighbouring page, or notes for the printer, beside what is shown.
    left, top, right, bottom = page.bbox
    if only:
        # The same shares of the page as the lines' own regions are.
        width, height = float(page.width), float(page.height)
        left, right = max(left, only.x * width), min(right, (only.x + only.width) * width)
        top, bottom = max(top, only.y * height), min(bottom, (only.y + only.height) * height)
    page = page.filter(
        lambda item: (
            left <= (item["x0"] + item["x1"]) / 2 <= right
            and top <= (item["top"] + item["bottom"]) / 2 <= bottom
        )
    )
    for char in page.chars:
        char["text"] = meaning(char)
        # The file counts letters as turned that are a hair wider than high, or minimally slanted.
        a, b, c, d = char["matrix"][:4]
        char["upright"] = abs(b) + abs(c) < abs(a) + abs(d)
    # Drawn twice to look bold, letters would be read twice.
    page = page.dedupe_chars()
    words = [Word(w["text"], w["x0"], w["top"], w["x1"], w["bottom"]) for w in page.extract_words()]
    columns = find_columns(words, float(page.width))

    def part_of(box: Box) -> int:
        return columns.part((box[0] + box[2]) / 2, (box[1] + box[3]) / 2) if columns else 0

    tables: list[Any] = []
    grids: list[Box] = []
    for table in page.find_tables():
        if _is_real_table(table):
            box = table.bbox
            beside = [
                word
                for word in words
                if box[1] < (word.top + word.bottom) / 2 < box[3]
                and not box[0] <= (word.left + word.right) / 2 <= box[2]
                and part_of((word.left, word.top, word.right, word.bottom)) == part_of(box)
            ]
            # A grid with text beside it is a figure, such as a magic square with some cells shaded.
            is_figure = sum(len(word.text) for word in beside) >= 30 and _letters_in(page, box) < 40
            (grids if is_figure else tables).append(box if is_figure else table)
    table_boxes: list[Box] = [table.bbox for table in tables]
    picture_boxes = gather(
        [_with_labels(box, words) for box in _picture_boxes(page, [*table_boxes, *grids], grids)],
        words,
        lambda a, b: part_of(a) == part_of(b),
    )
    elsewhere = _outside(page.chars, table_boxes, picture_boxes)
    ink = np.asarray(image.convert("L")) < 200
    scale = DPI / 72
    around = [
        (char["x0"] * scale, char["top"] * scale, char["x1"] * scale, char["bottom"] * scale)
        for char in elsewhere
        if char["text"].strip()
    ]
    # Where the text of each column begins and ends, to tell how wide a picture is beside it.
    spans: dict[int, tuple[float, float]] = {}
    for char in page.chars:
        if char["text"].strip():
            part = part_of((char["x0"], char["top"], char["x1"], char["bottom"]))
            left, right = spans.get(part, (char["x0"], char["x1"]))
            spans[part] = (min(left, char["x0"]), max(right, char["x1"]))

    def picture(box: Box) -> str:
        name = f"picture-{len(pictures) + 1}"
        left, top, right, bottom = (value * scale for value in box)
        pixels = (int(left), int(top), int(right) + 1, int(bottom) + 1)
        # Three millimetres are more than the widest line of a figure reaches out.
        cut = image.crop(uncut(ink, pixels, around, limit=round(DPI / 25.4 * 3)))
        pictures[name] = save_picture(cut, folder, name, photo=False)
        part = part_of(box)
        least = float(page.width) * (0.35 if part in (1, 2) else 0.7)
        if shown := layout(box, spans.get(part, (box[0], box[2])), least):
            layouts[name] = shown
        return f"![]({name})"

    for table in tables:
        part = part_of(table.bbox)
        least = float(page.width) * (0.35 if part in (1, 2) else 0.7)
        shown = layout(table.bbox, spans.get(part, (table.bbox[0], table.bbox[2])), least)
        document.tables.append(_table_layout(table, page.chars, shown.align if shown else None))

    # What is left of the drawing once the braces are taken away.
    drawn = np.asarray(image.convert("L")) < 128
    braces = [
        ((left / scale, top / scale, right / scale, bottom / scale), is_over)
        for (left, top, right, bottom), is_over in find_braces(drawn, DPI)
    ]
    in_line = _signs_in_line(page, elsewhere, picture_boxes, drawn, picture)
    for word in words:
        if box := _option_picture(word, picture_boxes, elsewhere):
            picture_boxes.remove(box)
            sign = _sign(f" {picture(box)} ", box[0], box[2], word.top, word.bottom)
            # The line is as high as its letter, and the picture is higher.
            in_line.append({**sign, "reach": (box[1], box[3])})
    elsewhere += in_line
    rules = _rules(page)
    elsewhere, rules = _join_formulas(elsewhere, rules)
    elsewhere = _join_braces(elsewhere, braces)

    # Each piece with its vertical place, to put them in reading order.
    parts: dict[int, list[dict[str, Any]]] = {}
    for char in elsewhere:
        parts.setdefault(part_of((char["x0"], char["top"], char["x1"], char["bottom"])), []).append(char)
    height = float(page.height)

    def is_edge(box: Box) -> bool:
        return box[1] < height * 0.08 or box[3] > height * 0.9

    pieces: list[tuple[int, float, str, Box, Row | None]] = []
    for part, chars in parts.items():
        for row in _rows(chars):
            text, box = row.text(rules), row.box
            measured = Row(text, box, part, row.first_word, row.style, is_edge(box), row.reach)
            pieces.append((part, row.top, text, box, measured))
    for table, box in zip(tables, table_boxes, strict=True):
        pieces.append((part_of(box), (box[1] + box[3]) / 2, "\n".join(_table_lines(table)), box, None))
    places: list[tuple[float, float]] = []
    for box in sorted(picture_boxes):
        # By its middle: beside a question, it often starts a little higher than the text.
        middle = (box[1] + box[3]) / 2
        # Pictures beside each other go from left to right.
        place = next(
            (place for bottom, place in places if box[1] < place < box[3] and middle < bottom), middle
        )
        places.append((box[3], place))
        text = picture(box)
        if letters := _options_inside(box, words):
            text += "\n" + "   ".join(f"{letter}. {letter}" for letter in letters)
        pieces.append((part_of(box), place, text, box, None))

    width = float(page.width)
    kept = []
    for *_, text, box, line in sorted(pieces, key=lambda piece: piece[:2]):
        is_at_edge = box[1] < height * 0.08 or box[3] > height * 0.92
        if text.strip() and not (is_at_edge and _is_page_number(without_tags(text))):
            kept.append((text, box, line))
    order, wraps = arrange([line for *_, line in kept], [*table_boxes, *picture_boxes, *grids])
    ordered = (kept[i] for i in order)
    for (text, (left, top, right, bottom), laid), goes_on in zip(ordered, wraps, strict=True):
        if laid and laid.reach:
            top, bottom = min(top, laid.reach[0]), max(bottom, laid.reach[1])
        region = Region(
            x=max(0, left / width),
            y=max(0, top / height),
            width=min(1, (right - left) / width),
            height=min(1, (bottom - top) / height),
        )
        result.lines.append(Line(text=text, region=region, wraps=goes_on))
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
    cells = sum(cell is not None for row in rows for cell in row)
    # A frame around text is one cell. A grid with a few signs in it is a drawing.
    return len(rows) >= 2 and max(len(row) for row in rows) >= 2 and filled >= 2 and filled >= cells * 0.4


def _table_lines(table: Any) -> list[str]:
    rows = [[cell or "" for cell in row] for row in table.extract()]
    return table_text([[unicodedata.normalize("NFC", cell) for cell in row] for row in rows])


def _table_layout(table: Any, chars: list[dict[str, Any]], align: Align | None) -> TableLayout:
    sides: list[list[Align | None]] = []
    for row in table.rows:
        sides.append([])
        for cell in row.cells:
            inside = [c for c in chars if cell and c["text"].strip() and _holds(cell, c)]
            sides[-1].append(
                side(
                    min(c["x0"] for c in inside) - cell[0],
                    cell[2] - max(c["x1"] for c in inside),
                    cell[2] - cell[0],
                )
                if cell and inside
                else None
            )
    return table_layout([[cell or "" for cell in row] for row in table.extract()], sides, align)


# --- Pictures -------------------------------------------------------------------------------------


def _picture_boxes(page: Any, tables: list[Box], grids: list[Box]) -> list[Box]:
    area = page.width * page.height
    # Longer lines are between two questions, or at the edges of the page.
    longest = page.width * 0.6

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
            is_line = (
                min(box[2] - box[0], box[3] - box[1]) < 2 and box[2] - box[0] + box[3] - box[1] > longest
            )
            # A frame or a background covers most of the page and is not a picture.
            if size < area / 2 and not is_line and not any(_overlap(box, table) for table in tables):
                found.append(box)
        return found

    def is_large(box: Box) -> bool:
        return box[2] - box[0] >= SMALLEST_PICTURE and box[3] - box[1] >= SMALLEST_PICTURE

    photos = [box for box in boxes(page.images) if is_large(box)]
    # Without the cap, a page made of thousands of tiny strokes would take minutes.
    strokes = boxes([*page.curves, *page.lines, *page.rects][:20000])
    drawings = [
        box
        for box in _join(strokes)
        # A frame around a paragraph is not a drawing. A drawing has a few letters in it.
        if is_large(box) and _letters_in(page, box) < 40
    ]
    return _join([*photos, *drawings, *grids])


def _letters_in(page: Any, box: Box) -> int:
    """Without those that are turned, as beside the axis of a chart."""
    letters = [char for char in page.chars if char["text"].isalpha() and char.get("upright", True)]
    return sum(_holds(box, char) for char in letters)


def _with_labels(box: Box, words: list[Word]) -> Box:
    """A picture and the numbers around it, such as those at the axis of a chart."""

    def is_alone(word: Word) -> bool:
        row = [other for other in words if other is not word and abs(other.bottom - word.bottom) < 4]
        return not any(
            max(other.left - word.right, word.left - other.right) < 10
            # "D.    20" is an option.
            or (re.fullmatch(r"\(?\w{1,3}[.)]+", other.text) and 0 < word.left - other.right < 60)
            for other in row
        )

    labels = [word for word in words if re.fullmatch(r"[\w−-]{1,3}", word.text) and is_alone(word)]
    while near := [
        label
        for label in labels
        if not _holds(box, {"x0": label.left, "x1": label.right, "top": label.top, "bottom": label.bottom})
        and _overlap(box, (label.left, label.top, label.right, label.bottom), 12)
    ]:
        box = (
            min(box[0], *(label.left for label in near)),
            min(box[1], *(label.top for label in near)),
            max(box[2], *(label.right for label in near)),
            max(box[3], *(label.bottom for label in near)),
        )
    return box


def _option_picture(word: Word, pictures: list[Box], letters: list[dict[str, Any]]) -> Box | None:
    """The picture that is an option: the letter is at its left, and no other text."""
    if not re.fullmatch(r"\(?[A-F][.)]", word.text):
        return None
    has_text = any(
        -1 < char["x0"] - word.right < 25 and char["top"] < word.middle < char["bottom"]
        for char in letters
        if char["text"].strip()
    )
    beside = [box for box in pictures if -5 <= box[0] - word.right <= 25]
    return next((box for box in beside if not has_text and box[1] - 10 <= word.middle <= box[3]), None)


def _options_inside(box: Box, words: list[Word]) -> list[str]:
    """The options "(A)", "(B)", ... when they are places in a picture."""
    letters = sorted(
        found[1]
        for word in words
        if (found := re.fullmatch(r"\(([A-F])\)", word.text))
        and box[0] < (word.left + word.right) / 2 < box[2]
        and box[1] < word.middle < box[3]
    )
    return letters if len(letters) >= 3 and letters == list("ABCDEF"[: len(letters)]) else []


def _outside(chars: list[dict[str, Any]], tables: list[Box], pictures: list[Box]) -> list[dict[str, Any]]:
    """The letters of the text. A word that only touches a picture stays whole."""
    found: list[dict[str, Any]] = []
    ends: dict[int, float] = {}
    for char in sorted(chars, key=lambda char: (round(char["bottom"]), char["x0"])):
        if any(_holds(box, char) for box in tables) or not char.get("upright", True):
            continue
        row = round(char["bottom"])
        goes_on = row in ends and -1 < char["x0"] - ends[row] < char["size"] * 0.5
        if goes_on or not any(_holds(box, char) for box in pictures):
            found.append(char)
            ends[row] = char["x1"]
    return found


def _sign(text: str, left: float, right: float, top: float, bottom: float) -> dict[str, Any]:
    """Something in a line of text that is not a letter, as if it were one."""
    return {"text": text, "x0": left, "x1": right, "top": top, "bottom": bottom, "size": bottom - top}


def _signs_in_line(
    page: Any,
    chars: list[dict[str, Any]],
    pictures: list[Box],
    drawn: np.ndarray[Any, Any],
    picture: Callable[[Box], str],
) -> list[dict[str, Any]]:
    """
    Empty boxes to write in, and formulas that a file has as small pictures between the letters. The three
    dots that are found are erased from `drawn`.
    """
    letters = [char for char in chars if char["text"].strip()]

    def sign(box: Box, text: Callable[[], str]) -> dict[str, Any] | None:
        middle = (box[1] + box[3]) / 2
        if any(_overlap(box, other) for other in pictures) or any(_holds(box, char) for char in letters):
            return None
        for char in letters:
            distance = max(char["x0"] - box[2], box[0] - char["x1"])
            if char["top"] - 2 < middle < char["bottom"] + 2 and distance < char["size"] * 2:
                line = _sign(text(), box[0], box[2], char["top"], char["bottom"])
                return line | {"size": char["size"], "reach": (box[1], box[3])}
        return None

    found: list[dict[str, Any] | None] = []
    strokes = [
        (item["x0"], item["top"], item["x1"], item["bottom"])
        for item in (*page.rects, *page.lines, *page.curves)
    ]
    small = [box for box in strokes if box[2] - box[0] < 60 and box[3] - box[1] < 40]
    for box in _join(small[:2000], margin=0.5):
        width, height = box[2] - box[0], box[3] - box[1]
        inside = [each for each in small if _overlap(box, each)]
        # One frame, or the four sides of one.
        is_frame = len(inside) <= 5 and (len(inside) >= 4 or any(_is_same(box, each) for each in inside))
        if min(width, height) >= 8 and is_frame and _is_blank(drawn, box):
            found.append(sign(box, lambda: "□"))
        elif min(width, height) >= 12:
            found.append(sign(box, lambda box=box: f" {picture(box)} "))  # type: ignore[misc]
    seen: set[Box] = set()
    for item in page.images:
        box = (item["x0"], item["top"], item["x1"], item["bottom"])
        width, height = box[2] - box[0], box[3] - box[1]
        if box in seen or min(width, height) >= SMALLEST_PICTURE or max(width, height) < 10 or height < 4:
            continue
        seen.add(box)
        covered = [
            char for char in letters if _overlap(box, (char["x0"], char["top"], char["x1"], char["bottom"]))
        ]
        if dots := _dots(drawn, box, covered):
            found += [sign(each, lambda: "⋯") for each in dots]
        # Otherwise it drew nothing but braces and dots, which are read by now.
        elif drawn[_area(box)].any():
            found.append(sign(box, lambda box=box: f" {picture(box)} "))  # type: ignore[misc]
    return [each for each in found if each]


def _area(box: Box) -> tuple[slice, slice]:
    """The pixels of the picture of the page that a box covers."""
    left, top, right, bottom = (max(0, int(value * DPI / 72)) for value in box)
    return slice(top, bottom + 1), slice(left, right + 1)


def _is_blank(drawn: np.ndarray[Any, Any], box: Box) -> bool:
    """Whether a frame has nothing in it, neither lines nor a colour."""
    left, top, right, bottom = (value * DPI / 72 for value in box)
    return not drawn[int(top) + 5 : int(bottom) - 4, int(left) + 5 : int(right) - 4].any()


def _is_same(a: Box, b: Box) -> bool:
    return all(abs(x - y) < 1 for x, y in zip(a, b, strict=True))


def _dots(drawn: np.ndarray[Any, Any], box: Box, letters: list[dict[str, Any]]) -> list[Box]:
    """
    Where the three dots of each sum that goes on are, in a small picture that lies among letters. None if
    it shows anything else too. They are erased from `drawn`.
    """
    scale = DPI / 72
    area = _area(box)
    dark = drawn[area].astype(np.uint8)
    top, left = area[0].start, area[1].start
    for char in letters:
        x0, x1 = (max(0, round(char[side] * scale) - left) for side in ("x0", "x1"))
        y0, y1 = (max(0, round(char[side] * scale) - top) for side in ("top", "bottom"))
        dark[y0:y1, x0:x1] = 0
    count, labels, stats, _ = cv2.connectedComponentsWithStats(dark)
    marks = stats[1:]
    if count < 4 or marks[:, 2:4].max() > DPI / 18:
        return []
    groups: list[list[Any]] = []
    for mark in sorted(marks.tolist()):
        near = [g for g in groups if mark[0] - g[-1][0] < DPI / 12 and abs(mark[1] - g[-1][1]) <= 2]
        if near:
            near[0].append(mark)
        else:
            groups.append([mark])
    if any(len(group) != 3 for group in groups):
        return []
    drawn[area][labels > 0] = False
    # As high as a line of small print around them, which is where the letters beside them are.
    return [
        (
            float(left + group[0][0]) / scale,
            float(top + group[0][1]) / scale - 4,
            float(left + group[-1][0] + group[-1][2]) / scale,
            float(top + group[0][1] + group[0][3]) / scale + 4,
        )
        for group in groups
    ]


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
    strokes = [(item["x0"], item["top"], item["x1"], item["bottom"]) for item in [*page.lines, *page.rects]]
    upright = [box for box in strokes if box[2] - box[0] < 2 and box[3] - box[1] > 5]
    return [
        box
        for box in strokes
        if box[3] - box[1] < 2
        and box[2] - box[0] > 2
        # The side of a frame underlines nothing.
        and not any(
            _overlap((x, box[1], x, box[3]), side, 0.7) for side in upright for x in (box[0], box[2])
        )
    ]


def _join_formulas(chars: list[dict[str, Any]], rules: list[Box]) -> tuple[list[dict[str, Any]], list[Box]]:
    """
    Replaces what belongs to a level line, such as a numerator and a denominator, by one letter that says
    all of it in LaTeX. Short lines come first, so a fraction can be part of a longer one.
    """
    letters = [char for char in chars if char["text"].strip()]
    if not letters:
        return chars, rules
    usual = statistics.median(char["size"] for char in letters)
    rest: list[Box] = []
    for rule in sorted(set(rules), key=lambda rule: rule[2] - rule[0]):
        left, right, y = rule[0], rule[2], (rule[1] + rule[3]) / 2
        inside = [
            char
            for char in letters
            if left - 1.5 <= (char["x0"] + char["x1"]) / 2 <= right + 1.5
            and char["x1"] - char["x0"] < right - left + 3
        ]
        above = _next_to([char for char in inside if _middle(char) < y], y, usual)
        below = _next_to([char for char in inside if _middle(char) > y], y, usual)
        # Letters go on at both sides of underlined text, at the same height.
        goes_on = any(
            abs(char["bottom"] - above[0]["bottom"]) < 1
            and (0 < left - char["x1"] + 1 < usual / 2 or 0 < char["x0"] - right + 1 < usual / 2)
            for char in letters
            if above and char not in above
        )
        # Words above and below a line are a table or a heading.
        has_words = bool(above and below) and all(
            re.search(r"[^\W\d_]{4}", _plain(part)) for part in (above, below)
        )
        if right - left > usual * 12 or not below or goes_on or has_words:
            rest.append(rule)
            continue
        joined = [*above, *below]
        if above:
            latex = rf"\frac{{{_plain(above)}}}{{{_plain(below)}}}"
            top, bottom = y - usual * 0.62, y + usual * 0.5
        else:
            # A line over letters, unless it underlines the row above or is the edge of a box.
            row = _plain(below)
            is_close = min(char["top"] for char in below) - y <= usual * 0.2
            if not is_close or not re.fullmatch(r"[A-Z\d]{2,12}", row):
                rest.append(rule)
                continue
            root = next(
                (
                    char
                    for char in letters
                    if char["text"] == "√"
                    and abs(char["x1"] - left) < usual * 0.3
                    and abs(char["top"] - y) < usual
                ),
                None,
            )
            joined += [root] if root else []
            latex = rf"\sqrt{{{row}}}" if root else rf"\overline{{{row}}}"
            left = root["x0"] if root else left
            top, bottom = below[0]["top"], below[0]["bottom"]
        used = {id(char) for char in joined}
        letters = [char for char in letters if id(char) not in used]
        letters.append(
            {
                **below[0],
                "text": f"${latex}$",
                "x0": left,
                "x1": right,
                "top": top,
                "bottom": bottom,
                "size": usual,
                "span": (min(_span(c)[0] for c in joined), max(_span(c)[1] for c in joined)),
            }
        )
    spaces = [char for char in chars if not char["text"].strip()]
    return letters + spaces, rest


def _join_braces(chars: list[dict[str, Any]], braces: list[tuple[Box, bool]]) -> list[dict[str, Any]]:
    """
    Replaces what a brace holds together, and the words that it is named by, by one letter that says all
    of it in LaTeX. Braces that follow each other with only a sign in between make one formula.
    """
    letters = [char for char in chars if char["text"].strip()]
    if not braces or not letters:
        return chars
    usual = statistics.median(char["size"] for char in letters)
    found: list[dict[str, Any]] = []
    for (left, top, right, bottom), is_over in sorted(braces):

        def under(char: dict[str, Any], margin: float, start: float = left, end: float = right) -> bool:
            return bool(start - margin <= (char["x0"] + char["x1"]) / 2 <= end + margin)

        above = [c for c in letters if under(c, 2) and -usual * 0.4 < top - c["bottom"] < usual * 0.6]
        below = [c for c in letters if under(c, 2) and -usual * 0.4 < c["top"] - bottom < usual * 0.6]
        body, named = (below, above) if is_over else (above, below)
        if not body or re.search(r"[^\W\d_]{4}", _plain(body)):
            continue
        if named:
            # The name may be longer than the brace.
            line = named[0]["bottom"]
            named = [c for c in letters if under(c, usual) and abs(c["bottom"] - line) < usual * 0.35]
        brace, mark = (r"\overbrace", "^") if is_over else (r"\underbrace", "_")
        latex = f"{brace}{{{_latex(body, usual)}}}"
        if named:
            name = without_tags(_Row(sorted(named, key=lambda c: c["x0"])).text([]))
            if not name.isdigit():
                name = rf"\text{{{''.join(SYMBOLS.get(sign, sign) for sign in name)}}}"
            latex += f"{mark}{{{name}}}"
        used = {id(char) for char in (*body, *named)}
        letters = [char for char in letters if id(char) not in used]
        high, low = min(_span(c)[0] for c in body), max(_span(c)[1] for c in body)
        reach = [edge for c in (*body, *named) for edge in _span(c)]
        found.append(
            {
                **body[0],
                "text": latex,
                "x0": min(c["x0"] for c in body),
                "x1": max(c["x1"] for c in body),
                "top": high,
                "bottom": low,
                "size": usual,
                "span": (high, low),
                "reach": (min(reach), max(reach)),
            }
        )
    joined: list[dict[str, Any]] = []
    for formula in found:
        # Braces are taken from left to right, so those of another line may come in between.
        before = next(
            (f for f in reversed(joined) if abs(f["bottom"] - formula["bottom"]) < usual * 0.35), None
        )
        if before:
            between = [
                c
                for c in letters
                if before["x1"] - 1 < (c["x0"] + c["x1"]) / 2 < formula["x0"] + 1
                and before["top"] < (c["top"] + c["bottom"]) / 2 < before["bottom"]
            ]
            if all(c["text"] in "×÷+−-=·" for c in between) and formula["x0"] - before["x1"] < usual * 3:
                signs = _latex(between, usual) if between else ""
                before["text"] += signs + formula["text"]
                before["x1"] = formula["x1"]
                before["reach"] = (
                    min(before["reach"][0], formula["reach"][0]),
                    max(before["reach"][1], formula["reach"][1]),
                )
                used = {id(char) for char in between}
                letters = [char for char in letters if id(char) not in used]
                continue
        joined.append(formula)
    for formula in joined:
        formula["text"] = f"${formula['text']}$"
    return letters + joined + [char for char in chars if not char["text"].strip()]


def _latex(chars: list[dict[str, Any]], usual: float) -> str:
    """Letters of one line as LaTeX, with those that are raised or lowered."""
    full = [char for char in chars if char["size"] >= usual * SMALL] or chars
    middle = statistics.median((char["top"] + char["bottom"]) / 2 for char in full)
    parts: list[str] = []
    script = ""
    for char in sorted(chars, key=lambda char: char["x0"]):
        value = char["text"]
        # A fraction or a line over letters is already written in LaTeX.
        if value.startswith("$"):
            value = value.strip("$")
        else:
            value = "".join(SYMBOLS.get(sign, sign) for sign in value).replace("⋯", r"\cdots ")
            value = value.replace("…", r"\ldots ")
        now = ""
        if char["size"] < usual * SMALL:
            now = "^" if (char["top"] + char["bottom"]) / 2 < middle else "_"
        if now != script:
            parts.append("}" if script else "")
            parts.append(f"{now}{{" if now else "")
            script = now
        parts.append(value)
    parts.append("}" if script else "")
    return "".join(parts)


def _span(char: dict[str, Any]) -> tuple[float, float]:
    """Top and bottom. A fraction inside another takes more room than a letter."""
    top, bottom = char.get("span") or (char["top"], char["bottom"])
    return float(top), float(bottom)


def _middle(char: dict[str, Any]) -> float:
    return sum(_span(char)) / 2


def _next_to(chars: list[dict[str, Any]], y: float, usual: float) -> list[dict[str, Any]]:
    """The letters beside a line, and those at the same height as they are."""
    # The box of a letter has some empty space above and below what is drawn.
    near = [char for char in chars if min(abs(edge - y) for edge in _span(char)) < usual * 0.35]
    if not near:
        return []
    top, bottom = min(_span(char)[0] for char in near), max(_span(char)[1] for char in near)
    return [char for char in chars if top - usual * 0.4 < _middle(char) < bottom + usual * 0.4]


def _plain(chars: list[dict[str, Any]]) -> str:
    row = _Row(sorted(chars, key=lambda char: char["x0"]))
    return re.sub(r"</?\w+>|\$|\s", "", row.text([])).replace("%", r"\%")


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
        every = [char for char in (*self.chars, *self.small) if char["text"].strip()]
        return (
            min(char["x0"] for char in every),
            min(char["top"] for char in every),
            max(char["x1"] for char in every),
            max(char["bottom"] for char in every),
        )

    @property
    def reach(self) -> tuple[float, float]:
        spans = [char.get("reach") or _span(char) for char in self.chars if char["text"].strip()]
        return min(top for top, _ in spans), max(bottom for _, bottom in spans)

    def text(self, rules: list[Box]) -> str:
        middle = (self.top + self.bottom) / 2
        parts: list[str] = []
        opened: list[str] = []
        end: float | None = None
        has_space = False
        for char in sorted([*self.chars, *self.small], key=lambda char: char["x0"]):
            value = char["text"]
            if not value.strip():
                has_space = has_space or char["x1"] - char["x0"] > char["size"] * 0.1
                continue
            styles = [name for name, has in (("b", _is_bold(char)), ("i", _is_italic(char))) if has]
            if any(char is other for other in self.small):
                styles.append("sup" if (char["top"] + char["bottom"]) / 2 < middle else "sub")
            elif _is_red(char):
                styles.append("mark")
            elif any(_underlines(rule, char) for rule in rules):
                styles.append("u")
            # Files may have gaps without a space, and spaces that are hardly wider than nothing.
            gap = char["x0"] - end if end is not None else 0
            has_gap = gap > char["size"] * 0.18 or (has_space and gap > char["size"] * 0.05)
            has_space = False
            # Tags are closed in the reverse order of their opening, and only as far as needed.
            same = 0
            while same < min(len(opened), len(styles)) and opened[same] == styles[same]:
                same += 1
            parts.extend(f"</{style}>" for style in reversed(opened[same:]))
            parts.append(" " if has_gap else "")
            parts.extend(f"<{style}>" for style in styles[same:])
            opened = styles
            parts.append(value)
            end = char["x1"]
        parts.extend(f"</{style}>" for style in reversed(opened))
        return unicodedata.normalize("NFC", tidy_tags("".join(parts)))

    @property
    def first_word(self) -> float:
        chars = sorted((char for char in self.chars if char["text"].strip()), key=lambda char: char["x0"])
        end = chars[0]["x1"]
        for char in chars[1:]:
            if char["x0"] - end > char["size"] * 0.18:
                break
            end = char["x1"]
        return float(end - chars[0]["x0"])

    @property
    def style(self) -> tuple[object, ...]:
        """Whether most letters are italic, and the colour of most of them."""
        letters = [char for char in self.chars if char["text"].isalpha()]
        if not letters:
            return (False, None)
        italic = sum(_is_italic(char) for char in letters) * 2 > len(letters)
        colours = [str(char.get("non_stroking_color")) for char in letters]
        return (italic, max(set(colours), key=colours.count))


def _font(char: dict[str, Any]) -> str:
    """Without the letters that mark a font of which the file has only a part."""
    return re.sub(r"^[A-Z]{6}\+", "", str(char.get("fontname") or ""))


def _is_bold(char: dict[str, Any]) -> bool:
    return _BOLD.search(_font(char)) is not None


def _is_italic(char: dict[str, Any]) -> bool:
    if _ITALIC.search(_font(char)):
        return True
    # Some programs slant an upright font themselves.
    a, b, c, d = char.get("matrix", (1, 0, 0, 1))[:4]
    return bool(abs(b) < 0.01 * abs(a) and d > 0 and 0.15 < c / d < 0.6)


def _rows(chars: list[dict[str, Any]]) -> list[_Row]:
    letters = [char for char in chars if char["text"].strip()]
    spaces = [char for char in chars if not char["text"].strip()]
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
    # In some fonts, the box of a sign such as "−" is lower or higher than those of the letters, and the
    # line of a large fraction is not always at the height of the text.
    for row in list(rows):
        is_formula = all("span" in char for char in row.chars)
        if is_formula or (len(row.chars) <= 4 and not any(char["text"].isalnum() for char in row.chars)):
            top, bottom = (
                min(_span(char)[0] for char in row.chars),
                max(_span(char)[1] for char in row.chars),
            )
            hosts = [
                other
                for other in rows
                if other is not row
                and any(char["text"].isalnum() for char in other.chars)
                and (
                    top < (other.top + other.bottom) / 2 < bottom
                    if is_formula
                    else other.top - usual * 0.35 < (top + bottom) / 2 < other.bottom + usual * 0.35
                )
            ]
            if hosts:
                min(hosts, key=lambda other: abs(other.bottom - row.bottom)).chars.extend(row.chars)
                rows.remove(row)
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
    for space in spaces:
        for row in rows:
            if abs(row.bottom - space["bottom"]) < usual * 0.35:
                row.chars.append(space)
                break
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
