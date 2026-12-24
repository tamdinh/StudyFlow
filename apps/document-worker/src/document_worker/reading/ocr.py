"""Text recognition with Tesseract. The only place that knows which program does it."""

import csv
import dataclasses
import io
import itertools
import re
import statistics
import subprocess
import tempfile
from collections.abc import Sequence
from dataclasses import dataclass
from pathlib import Path

import cv2
import numpy as np
from PIL import Image

from ..model import Align, Line, PictureLayout, Region, TableLayout
from .columns import Word, find_columns
from .figures import gather, layout, uncut
from .paragraphs import Row, arrange
from .photo import Pixels, black_on_white
from .tables import side, table_layout, table_text

LANGUAGES = "vie+eng"
SECONDS = 120
BEST_SIDE = 3000
"""Pixels. On a page of this height, letters are large enough to be read well."""

MOST_NUMBERS = 40
"""How many numbers of questions are read one by one."""
DARKNESS = (150, 105, 65)
"""What counts as ink. In a blurred photo, strokes that nearly touch come apart at a lower value."""

type Box = tuple[int, int, int, int]
"""Left, top, right, bottom, in pixels."""


@dataclass(frozen=True)
class _Read(Word):
    line: tuple[str, ...] = ()
    sure: float = 0.0


@dataclass
class Scan:
    """What a picture of a page says. Boxes of pictures are shares of the page, like regions."""

    lines: list[Line]
    accuracy: float
    """How sure Tesseract is, from 0 to 1."""
    drawings: dict[str, Region]
    layouts: dict[str, PictureLayout] = dataclasses.field(default_factory=dict)
    """How wide each drawing is beside the text, and where it stands."""
    tables: list[TableLayout] = dataclasses.field(default_factory=list)


def recognise(image: Image.Image, first_picture: int = 1) -> Scan:
    if max(image.size) < BEST_SIDE:
        factor = BEST_SIDE / max(image.size)
        image = image.resize(
            (round(image.width * factor), round(image.height * factor)), Image.Resampling.LANCZOS
        )
    page = black_on_white(image)
    height, width = page.shape

    grids = _find_grids(page)
    pieces: list[tuple[Box, str]] = []
    sure: list[float] = []
    found_tables: list[tuple[Box, list[list[str]], list[list[Align | None]]]] = []
    for box, cells in grids:
        rows, accuracy = _read_cells(page, cells)
        filled = sum(bool(cell) for row in rows for cell in row)
        # A grid with a few signs in it is a drawing.
        if filled >= 2 and filled >= sum(len(row) for row in rows) * 0.4:
            pieces.append((box, "\n".join(table_text(rows))))
            found_tables.append((box, rows, [[_side(page, cell) for cell in row] for row in cells]))
            sure.extend(accuracy)
            page[box[1] : box[3], box[0] : box[2]] = 255

    words = _read(page)
    if not any(word.sure > 0.5 for word in words) and not pieces:
        return Scan([], 0.0, {})
    size = statistics.median(word.bottom - word.top for word in words) if words else 40.0
    fractions = _read_fractions(page, size)
    underlines = _take_underlines(page, size)
    # Where recognition is unsure, it may have read a part of a figure as a word.
    known = [word for word in words if word.sure > 0.6]
    split = find_columns(known, width)

    def part_of(box: tuple[float, float, float, float]) -> int:
        return split.part((box[0] + box[2]) / 2, (box[1] + box[3]) / 2) if split else 0

    figures_found = gather(
        [(float(a), float(b), float(c), float(d)) for a, b, c, d in _find_drawings(page, words)],
        known,
        lambda a, b: part_of(a) == part_of(b),
    )
    ink = page < 170
    letters = [(float(w.left), float(w.top), float(w.right), float(w.bottom)) for w in known]
    drawings = {
        f"picture-{first_picture + index}": uncut(
            ink, (int(a), int(b), round(c), round(d)), letters, limit=round(size * 0.5)
        )
        for index, (a, b, c, d) in enumerate(figures_found)
    }
    layouts: dict[str, PictureLayout] = {}
    for name, box in drawings.items():
        column = part_of(box)
        in_column = [w for w in known if part_of((w.left, w.top, w.right, w.bottom)) == column]
        span = (
            min((w.left for w in in_column), default=box[0]),
            max((w.right for w in in_column), default=box[2]),
        )
        if shown := layout(box, span, width * (0.35 if column in (1, 2) else 0.7)):
            layouts[name] = shown
    tables = []
    for box, rows, sides in found_tables:
        column = part_of(box)
        in_column = [w for w in known if part_of((w.left, w.top, w.right, w.bottom)) == column]
        span = (
            min((w.left for w in in_column), default=box[0]),
            max((w.right for w in in_column), default=box[2]),
        )
        shown = layout(box, span, width * (0.35 if column in (1, 2) else 0.7))
        tables.append(table_layout(rows, sides, shown.align if shown else None))
    if drawings:
        for name, (left, top, right, bottom) in drawings.items():
            pieces.append(((left, top, right, bottom), f"![]({name})"))
            page[top:bottom, left:right] = 255
    if drawings or fractions or underlines:
        words = _read(page)

    columns = find_columns(words, width) or find_columns(_read(page, mode="3"), width)
    if columns:
        lines = []
        x, first, last = round(columns.x), max(0, round(columns.top)), min(height, round(columns.bottom))
        for part in (
            (0, 0, width, first),
            (0, first, x, last),
            (x, first, width, last),
            (0, last, width, height),
        ):
            lines += _read_lines(page, part)
    else:
        lines = _read_lines(page)

    _add_lost_numbers(page, lines, size)

    by_line = [[rest for word in line if (rest := _without_stand_in(word, fractions))] for line in lines]
    for fraction in fractions:
        # The line that it stands in: at the same height, and nearest.
        beside = [
            (abs(word.left - fraction.left), index)
            for index, line in enumerate(by_line)
            for word in line
            if abs(word.middle - fraction.middle) < size * 0.8
            and (not columns or (word.left < columns.x) == (fraction.left < columns.x))
        ]
        if beside:
            by_line[min(beside)[1]].append(fraction)
        else:
            by_line.append([fraction])
    if underlines:
        by_line = [[_underline(page, word, underlines) for word in line] for line in by_line]
    # What each line of text is made of, by its box, to join the lines of a paragraph.
    measured: dict[Box, tuple[float, str]] = {}
    for line in filter(None, by_line):
        line = _add_gaps(page, sorted(line, key=lambda word: word.left), size)
        box = (
            round(min(word.left for word in line)),
            round(min(word.top for word in line)),
            round(max(word.right for word in line)),
            round(max(word.bottom for word in line)),
        )
        text = _tidy(" ".join(word.text for word in line))
        measured[box] = (line[0].right - line[0].left, text)
        pieces.append((box, text))
        sure.extend(word.sure for word in line)

    def place(piece: tuple[Box, str]) -> tuple[int, float]:
        left, top, right, bottom = piece[0]
        middle = (top + bottom) / 2
        return (columns.part((left + right) / 2, middle) if columns else 0, middle)

    def region(box: Box) -> Region:
        return Region(
            x=box[0] / width,
            y=box[1] / height,
            width=(box[2] - box[0]) / width,
            height=(box[3] - box[1]) / height,
        )

    pieces.sort(key=place)

    def row(box: Box) -> Row | None:
        if box not in measured:
            return None
        first_word, text = measured[box]
        is_edge = box[1] < height * 0.08 or box[3] > height * 0.9
        return Row(text, box, place((box, text))[0], first_word, is_edge=is_edge)

    figures = [
        (float(a), float(b), float(c), float(d))
        for a, b, c, d in [*(g for g, _ in grids), *drawings.values()]
    ]
    order, wraps = arrange([row(box) for box, _ in pieces], figures)
    return Scan(
        lines=[
            Line(text=pieces[index][1], region=region(pieces[index][0]), wraps=goes_on)
            for index, goes_on in zip(order, wraps, strict=True)
        ],
        accuracy=statistics.fmean(sure) if sure else 0.0,
        drawings={name: region(box) for name, box in drawings.items()},
        layouts=layouts,
        tables=tables,
    )


_LABEL = re.compile(r"(?:^|\s)[A-F]\.\s|^Câu \d")


def _tidy(text: str) -> str:
    """Corrects frequent mistakes, where nothing else can be meant."""
    # Vietnamese has no "Š": it is a badly read 5.
    text = re.sub(r"[Šš]", "5", text)
    text = re.sub(r"(?<=\d)[lI](?=\d)|(?<![^\W\d_])[lI](?=\d)", "1", text)
    # The third option is easily taken for a currency.
    text = re.sub(r"[€Œ©](?=\s*[.)])", "C", text)
    text = re.sub(r"^(\W*)[Cc][aáàâ]u(?=\s*\d)", r"\1Câu", text)
    text = re.sub(r"^\W*[ĐD][ÁA]P\s+[ÁA]N\b", "ĐÁP ÁN", text)
    text = re.sub(r"(?<!\S)\|(?!\S)", "I", text.replace("¡", "i"))
    # One letter in a cell, seen double.
    text = re.sub(r"^([A-F])\1$", r"\1", text, flags=re.IGNORECASE)
    text = re.sub(r"(?<=\s)D[il!](?=\d)", "D. ", text)
    # "A.12" and "A; 12", at the beginning or after a gap.
    return re.sub(r"(^|\s)([A-F])[.;,:](?=\S|\s)\s*", r"\1\2. ", text)


def _read_lines(page: Pixels, part: Box | None = None) -> list[list[_Read]]:
    """
    Reads twice. With Vietnamese alone, accents are right, but English words and single letters suffer.
    With both languages it is the other way round. So each line comes from the reading that suits it.
    """
    vietnamese, both = (
        _by_line(_read(page, part, languages=languages)) for languages in ("vie", LANGUAGES)
    )
    result = []
    for line in vietnamese:
        left, right, middle = line[0].left, line[-1].right, statistics.fmean(word.middle for word in line)
        height = max(word.bottom - word.top for word in line)
        same = [
            other
            for other in both
            if abs(statistics.fmean(word.middle for word in other) - middle) < height * 0.4
            and min(right, other[-1].right) - max(left, other[0].left) > (right - left) * 0.8
        ]
        if len(same) == 1:
            texts = [_tidy(" ".join(word.text for word in each)) for each in (line, same[0])]
            labels = [len(_LABEL.findall(text)) for text in texts]
            is_english = not re.search(r"[^\W\d_a-zA-Z]", texts[0])
            if labels[1] > labels[0] or (labels[0] == labels[1] and is_english):
                line = same[0]
        result.append(line)
    # What only the other reading saw.
    for other in both:
        middle = statistics.fmean(word.middle for word in other)
        if not any(
            word.top < middle < word.bottom and word.left < other[-1].right and word.right > other[0].left
            for line in result
            for word in line
        ):
            result.append(other)
    return result


def _add_lost_numbers(page: Pixels, lines: list[list[_Read]], size: float) -> None:
    """Reads the "7." that stands far to the left of its question, which Tesseract may leave out."""
    margin = min((line[0].left for line in lines), default=0)
    places: list[tuple[list[_Read], Box]] = []
    for line in lines:
        top, bottom = round(line[0].top - size * 0.15), round(line[0].bottom + size * 0.15)
        left, right = max(0, round(line[0].left - size * 6)), round(line[0].left - size * 0.3)
        if line[0].left > margin + size * 8 or right - left < size * 0.3 or bottom - top > size * 2:
            continue
        ink = np.flatnonzero((page[max(0, top) : bottom, left:right] < 150).any(axis=0))
        if not ink.size:
            continue
        # The marks nearest to the text, without what is beyond a wide gap.
        gaps = np.flatnonzero(np.diff(ink) > size * 0.8)
        first = int(ink[gaps[-1] + 1] if gaps.size else ink[0])
        if size * 0.2 < ink[-1] - first < size * 2.5:
            places.append((line, (left + first - 4, max(0, top), left + int(ink[-1]) + 5, bottom)))
    for line, box in places[:MOST_NUMBERS]:
        words = _read(page, box, mode="7")
        text = "".join(word.text for word in words)
        if re.fullmatch(r"\d{1,3}[.)]", text):
            line.insert(0, dataclasses.replace(line[0], text=text, left=box[0], right=box[2]))


def _by_line(words: list[_Read]) -> list[list[_Read]]:
    lines: dict[tuple[str, ...], list[_Read]] = {}
    for word in words:
        lines.setdefault(word.line, []).append(word)
    return list(lines.values())


def _read(
    page: Pixels, part: Box | None = None, mode: str = "4", languages: str = LANGUAGES
) -> list[_Read]:
    """4: one column with text of different sizes. The default, 3, leaves out what follows a table."""
    left, top, right, bottom = part or (0, 0, page.shape[1], page.shape[0])
    if right - left < 15 or bottom - top < 20:
        return []
    margin = 20
    cut = cv2.copyMakeBorder(
        page[top:bottom, left:right], margin, margin, margin, margin, cv2.BORDER_CONSTANT, value=(255,)
    )
    with tempfile.TemporaryDirectory() as folder:
        path = Path(folder) / "page.png"
        Image.fromarray(cut).save(path, compress_level=1)
        result = subprocess.run(
            ["tesseract", str(path), "stdout", "-l", languages, "--psm", mode, "--dpi", "300", "tsv"],
            capture_output=True,
            check=True,
            timeout=SECONDS,
        )
    rows = csv.DictReader(io.StringIO(result.stdout.decode()), delimiter="\t", quoting=csv.QUOTE_NONE)
    words = []
    for row in rows:
        if row["level"] != "5" or not row["text"].strip():
            continue
        x, y = int(row["left"]) + left - margin, int(row["top"]) + top - margin
        words.append(
            _Read(
                text=row["text"],
                left=x,
                top=y,
                right=x + int(row["width"]),
                bottom=y + int(row["height"]),
                line=(str(part), row["block_num"], row["par_num"], row["line_num"]),
                sure=float(row["conf"]) / 100,
            )
        )
    return words


def _bars_and_letters(page: Pixels, darkness: int) -> tuple[list[Box], list[Box]]:
    """Level strokes, and all connected shapes, each as left, top, width and height."""
    ink = cv2.threshold(page, darkness, 255, cv2.THRESH_BINARY_INV)[1]
    count, _, stats, _ = cv2.connectedComponentsWithStats(ink)
    shapes = [(x, y, w, h) for x, y, w, h, area in stats[1:count].tolist() if area > 12]
    return [shape for shape in shapes if shape[2] > shape[3] * 2.5], shapes


def _take_underlines(page: Pixels, size: float) -> list[Box]:
    """Finds lines right below letters, and removes them, because "a" with one is read as "ạ"."""
    found: list[Box] = []
    candidates = [
        (bar, shapes)
        for level in DARKNESS
        for bars, shapes in [_bars_and_letters(page, level)]
        for bar in bars
    ]
    for (x, y, w, h), shapes in candidates:
        if not (size * 0.25 < w < size * 12 and h < max(8, size * 0.2)):
            continue
        if any(line[0] < x + w / 2 < line[2] and abs(line[1] - y) < size / 2 for line in found):
            continue
        over = [
            s
            for s in shapes
            if s[3] > size * 0.35
            and -3 <= y - (s[1] + s[3]) < size * 0.25
            and s[0] + s[2] > x
            and s[0] < x + w
        ]
        # The foot of a "2" ends where the other letters end. A line is below them.
        beside = [
            s[1] + s[3]
            for s in shapes
            if s[3] > size * 0.35 and abs(s[1] + s[3] - y) < size * 0.6 and abs(s[0] - x) < size * 6
        ]
        if len(beside) >= 3 and y < np.median(beside):
            continue
        # The dash of a sign such as "=" or "≤" has no letters that fill the space above it.
        if sum(min(s[0] + s[2], x + w) - max(s[0], x) for s in over) > w * 0.6:
            found.append((x, y, x + w, y + h))
    for left, top, right, bottom in found:
        page[top - 1 : bottom + 2, left - 2 : right + 2] = 255
    return found


def _underline(page: Pixels, word: _Read, underlines: list[Box]) -> _Read:
    """Marks the letters above a line, such as the sound in "c<u>a</u>t"."""
    if re.fullmatch(r"(?i)(c.u|bài|question|\d+|[A-F])?\W*", word.text):
        return word
    for left, top, right, _ in underlines:
        is_below = word.middle < top < word.bottom + (word.bottom - word.top) * 0.6
        if not is_below or right < word.left or left > word.right:
            continue
        box = page[max(0, round(word.top)) : round(word.bottom), round(word.left) : round(word.right)]
        dark = np.concatenate(([0], (box < 150).any(axis=0).astype(np.int8), [0]))
        edges = np.flatnonzero(np.diff(dark)).reshape(-1, 2) + round(word.left)
        letters = word.text
        if len(edges) != len(letters):
            # Letters that touch each other. Take them all to be equally wide.
            step = (word.right - word.left) / len(letters)
            edges = np.array(
                [(word.left + i * step, word.left + (i + 1) * step) for i in range(len(letters))]
            )
        chosen = [i for i, (a, b) in enumerate(edges) if left - 3 <= (a + b) / 2 <= right + 3]
        if chosen:
            first, last = chosen[0], chosen[-1] + 1
            text = f"{letters[:first]}<u>{letters[first:last]}</u>{letters[last:]}"
            return dataclasses.replace(word, text=text)
    return word


def _add_gaps(page: Pixels, line: list[_Read], size: float) -> list[_Read]:
    """Puts back the lines to write on, "She ____ to school", which text recognition leaves out."""
    result = line[:1]
    for before, word in itertools.pairwise(line):
        left, right = round(before.right), round(word.left)
        if right - left > size * 1.5:
            top, bottom = round(word.top - size * 0.2), round(word.bottom + size * 0.6)
            ink = page[max(0, top) : bottom, left:right] < 150
            # One row of the picture that is dark nearly all along. A line may be slightly slanted.
            thick = cv2.dilate(ink.astype(np.uint8), np.ones((5, 1), np.uint8))
            if thick.size and thick.mean(axis=1).max() > 0.7 and ink.mean() < 0.35:
                result.append(_Read("______", left, word.top, right, word.bottom, word.line, word.sure))
        result.append(word)
    return result


# --- Fractions ------------------------------------------------------------------------------------


def _read_fractions(page: Pixels, size: float) -> list[_Read]:
    """Finds a short line with something close above and below it, and takes it out of the page."""
    found: list[tuple[Box, Box, Box]] = []
    candidates = [
        (bar, shapes)
        for level in DARKNESS
        for bars, shapes in [_bars_and_letters(page, level)]
        for bar in bars
    ]
    for (x, y, w, h), shapes in candidates:
        if not (size * 0.35 < w < size * 5 and h < max(8, size * 0.22)):
            continue
        if any(bar[0] < x + w / 2 < bar[2] and abs(bar[1] - y) < size / 2 for bar, *_ in found):
            continue
        near = [
            s
            for s in shapes
            if s[3] > size * 0.35
            and s[3] < size * 1.6
            and x - size * 0.15 <= s[0] + s[2] / 2 <= x + w + size * 0.15
        ]
        above = [s for s in near if 0 <= y - (s[1] + s[3]) + 2 < size * 0.55]
        below = [s for s in near if 0 <= s[1] - (y + h) + 2 < size * 0.55]
        if not above or not below:
            continue

        def around(group: Sequence[tuple[int, ...]]) -> Box:
            return (
                min(s[0] for s in group),
                min(s[1] for s in group),
                max(s[0] + s[2] for s in group),
                max(s[1] + s[3] for s in group),
            )

        upper, lower = around(above), around(below)
        # Underlined text above another line of text is wider than its line, and goes on beside it.
        beside = [
            s
            for s in shapes
            if s[3] > size * 0.35
            and abs(s[1] + s[3] - upper[3]) < size * 0.2
            and (0 < upper[0] - (s[0] + s[2]) < size * 0.5 or 0 < s[0] - upper[2] < size * 0.5)
        ]
        if beside or max(upper[2] - upper[0], lower[2] - lower[0]) > w * 1.25:
            continue
        found.append(((x, y, x + w, y + h), upper, lower))
    if not found:
        return []
    texts, _ = _read_cells(page, [[_grow(upper), _grow(lower)] for _, upper, lower in found])
    fractions = []
    for (bar, upper, lower), (top, bottom) in zip(found, texts, strict=True):
        if not re.fullmatch(r"[\w+\-−., ()]{1,12}", top) or not re.fullmatch(
            r"[\w+\-−., ()]{1,12}", bottom
        ):
            continue
        box = (min(bar[0], upper[0], lower[0]), upper[1], max(bar[2], upper[2], lower[2]), lower[3])
        page[box[1] - 2 : box[3] + 2, box[0] - 2 : box[2] + 2] = 255
        middle = (bar[1] + bar[3]) / 2
        # A letter such as "D." with nothing behind it would be taken for dirt.
        scale = size * 0.75 / 21
        cv2.putText(
            page,
            "8",
            (box[0] + 2, round(middle + size * 0.3)),
            cv2.FONT_HERSHEY_DUPLEX,
            scale,
            (0,),
            max(1, round(size / 14)),
        )
        fractions.append(
            _Read(
                rf"$\frac{{{top}}}{{{bottom}}}$",
                box[0],
                middle - size / 2,
                box[2],
                middle + size / 2,
                sure=0.8,
            )
        )
    return fractions


def _without_stand_in(word: _Read, fractions: list[_Read]) -> _Read | None:
    """Takes out the figure that `_read_fractions` left, also when it was read as part of "A.8"."""
    for fraction in fractions:
        if abs(fraction.middle - word.middle) >= fraction.bottom - fraction.top:
            continue
        begins = fraction.left - 5 <= word.left <= fraction.right + 5
        ends = fraction.left - 5 <= word.right <= fraction.right + 5
        if begins and (ends or len(word.text) == 1):
            return None
        if ends:
            return dataclasses.replace(word, text=word.text[:-1], right=fraction.left)
        if begins:
            return dataclasses.replace(word, text=word.text[1:], left=fraction.right)
    return word


def _grow(box: Box) -> Box:
    # `_read_cells` cuts three pixels off, where a table has its lines.
    return (max(0, box[0] - 5), max(0, box[1] - 5), box[2] + 5, box[3] + 5)


# --- Tables ---------------------------------------------------------------------------------------


def _find_grids(page: Pixels) -> list[tuple[Box, list[list[Box]]]]:
    """Tables with drawn lines: the place of each, and of its cells, row by row."""
    ink = cv2.adaptiveThreshold(page, 255, cv2.ADAPTIVE_THRESH_MEAN_C, cv2.THRESH_BINARY_INV, 25, 12)
    length = page.shape[1] // 45
    level = cv2.morphologyEx(ink, cv2.MORPH_OPEN, np.ones((1, length * 2), np.uint8))
    upright = cv2.morphologyEx(ink, cv2.MORPH_OPEN, np.ones((length, 1), np.uint8))
    lines = cv2.dilate(cv2.bitwise_or(level, upright), np.ones((5, 5), np.uint8))
    outlines, tree = cv2.findContours(lines, cv2.RETR_CCOMP, cv2.CHAIN_APPROX_SIMPLE)
    if tree is None:
        return []
    found = []
    for index, outline in enumerate(outlines):
        if tree[0][index][3] != -1:
            continue
        x, y, w, h = cv2.boundingRect(outline)
        cells: list[Box] = []
        for inner, other in enumerate(outlines):
            if tree[0][inner][3] != index:
                continue
            cx, cy, cw, ch = cv2.boundingRect(other)
            # A cell is a rectangle. The holes in a drawing are not.
            if cw > 15 and ch > 25 and cv2.contourArea(other) > cw * ch * 0.85:
                cells.append((cx, cy, cx + cw, cy + ch))
        if len(cells) < 4:
            continue
        rows: list[list[Box]] = []
        for cell in sorted(cells, key=lambda cell: cell[1]):
            if rows and abs(cell[1] - rows[-1][0][1]) < 20:
                rows[-1].append(cell)
            else:
                rows.append([cell])
        if len(rows) >= 2 and max(len(row) for row in rows) >= 2:
            found.append(((x, y, x + w, y + h), [sorted(row) for row in rows]))
    return found


def _read_cells(page: Pixels, rows: list[list[Box]]) -> tuple[list[list[str]], list[float]]:
    """Reads all cells at once, one below the other: alone, a single letter is easily missed."""
    gap = 40
    cuts = [
        page[top + 3 : bottom - 3, left + 3 : right - 3] for row in rows for left, top, right, bottom in row
    ]
    sheet = np.full(
        (sum(len(cut) + gap for cut in cuts) + gap, max(cut.shape[1] for cut in cuts) + 2 * gap),
        255,
        np.uint8,
    )
    places = []
    y = gap
    for cut in cuts:
        sheet[y : y + len(cut), gap : gap + cut.shape[1]] = cut
        places.append((y, y + len(cut)))
        y += len(cut) + gap
    words = _read(sheet, mode="6")
    texts = iter(
        " ".join(word.text for word in words if top - gap / 2 < word.middle < bottom + gap / 2)
        for top, bottom in places
    )
    return [[_tidy(next(texts)) for _ in row] for row in rows], [word.sure for word in words]


def _side(page: Pixels, cell: Box) -> Align | None:
    left, top, right, bottom = cell
    # Without what remains of the lines around it.
    ink = np.flatnonzero((page[top + 3 : bottom - 3, left + 3 : right - 3] < 150).any(axis=0))
    if not ink.size:
        return None
    return side(float(ink[0]) + 3, float(right - left - 4 - ink[-1]), right - left)


# --- Drawings -------------------------------------------------------------------------------------


def _find_drawings(page: Pixels, words: list[_Read]) -> list[Box]:
    """Large connected shapes that are not text, together with the labels inside them."""
    ink = cv2.threshold(page, 170, 255, cv2.THRESH_BINARY_INV)[1]
    known = [word for word in words if word.sure > 0.6 and len(word.text) > 1]
    size = statistics.median([word.bottom - word.top for word in known]) if known else 40.0
    joined = cv2.dilate(ink, np.ones((7, 7), np.uint8))
    count, _, stats, _ = cv2.connectedComponentsWithStats(joined)
    dark = cv2.dilate(cv2.threshold(page, 110, 255, cv2.THRESH_BINARY_INV)[1], np.ones((7, 7), np.uint8))
    height, width = page.shape
    boxes: list[Box] = []

    def is_shadow(left: int, top: int, w: int, h: int) -> bool:
        """The edge of a shadow is one faint line. Where it crosses words, it joins them."""
        inside = slice(top, top + h), slice(left, left + w)
        parts, _, sizes, _ = cv2.connectedComponentsWithStats(dark[inside])
        if any(size * 2 < each[2] and size * 1.5 < each[3] for each in sizes[1:parts].tolist()):
            return False
        faint = cv2.findNonZero(cv2.bitwise_and(ink[inside], cv2.bitwise_not(dark[inside])))
        if faint is None:
            return False
        points = faint.reshape(-1, 2).astype(np.float32)
        dx, dy, x, y = cv2.fitLine(points, cv2.DIST_HUBER, 0, 0.01, 0.01).ravel()
        away = np.abs((points[:, 0] - x) * dy - (points[:, 1] - y) * dx)
        return bool(np.percentile(away, 90) < size * 0.4)

    for left, top, w, h, _ in stats[1:count].tolist():
        is_large = w > size * 3 and h > size * 2.2
        # Shadows at the edge of a photo are not drawings, nor is a frame around the page.
        touches_edge = left < 5 or top < 5 or left + w > width - 5 or top + h > height - 5
        if (
            is_large
            and not touches_edge
            and w * h < width * height * 0.4
            and not is_shadow(left, top, w, h)
        ):
            boxes.append((left, top, left + w, top + h))
    merged: list[Box] = []
    for box in boxes:
        touching = [other for other in merged if _touch(box, other, round(size))]
        every = [box, *touching]
        merged = [other for other in merged if other not in touching]
        merged.append(
            (
                min(b[0] for b in every),
                min(b[1] for b in every),
                max(b[2] for b in every),
                max(b[3] for b in every),
            )
        )

    def text_inside(box: Box) -> int:
        return sum(
            len(word.text)
            for word in known
            if box[0] < (word.left + word.right) / 2 < box[2] and box[1] < word.middle < box[3]
        )

    def is_text(box: Box) -> bool:
        """Where lines are close together, the tail of a "g" may touch the letters below."""
        left, top, right, bottom = box
        rest = ink[top:bottom, left:right].copy()
        every = cv2.countNonZero(rest)
        for word in known:
            y0, y1 = max(0, round(word.top) - top - 3), max(0, round(word.bottom) - top + 3)
            x0, x1 = max(0, round(word.left) - left - 3), max(0, round(word.right) - left + 3)
            rest[y0:y1, x0:x1] = 0
        return cv2.countNonZero(rest) < every * 0.25

    # A frame around a paragraph has a lot of text in it.
    return [box for box in merged if text_inside(box) < 25 and not is_text(box)]


def _touch(a: Box, b: Box, margin: int) -> bool:
    return (
        a[0] <= b[2] + margin and b[0] <= a[2] + margin and a[1] <= b[3] + margin and b[1] <= a[3] + margin
    )
