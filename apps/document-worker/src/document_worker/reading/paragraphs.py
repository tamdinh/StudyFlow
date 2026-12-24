"""
Which lines of a page are one paragraph. A page breaks a paragraph where it runs out of room, and
those breaks must not end up in a question, while the breaks that the author meant must stay.
"""

import itertools
import re
import statistics
from dataclasses import dataclass

from ..words import without_tags

type Box = tuple[float, float, float, float]
"""Left, top, right, bottom."""

_STARTS_ITEM = re.compile(
    r"(?i)^\s*(?:"
    r"(?:câu|bài|question|part|phần|section)\b\s*(?:\d|[ivx]+\b)"
    r"|\(?(?:1\d\d|\d{1,2}|[a-h])\s*[.)](?![^\W_])"
    r"|[-–•*▪●○□]\s"
    r"|(?:đáp\s+án|lời\s+giải|giải\s+thích|answers?\b\s*:)"
    r")"
)
_UNFINISHED = re.compile(r"(?i)(,|\b(and|or|than|is|are|of|và|hoặc|là))$")
_VIETNAMESE = re.compile(r"(?i)[ăâđêôơưàảãáạằẳẵắặầẩẫấậèẻẽéẹềểễếệìỉĩíịòỏõóọồổỗốộờởỡớợùủũúụừửữứựỳỷỹýỵ]")


@dataclass(frozen=True)
class Row:
    """One line of text on a page, with what tells whether the next one goes on with it."""

    text: str
    box: Box
    part: int
    """Which column of the page."""
    first_word: float
    """How wide the first word is: it moved down only if it did not fit above."""
    style: tuple[object, ...] = ()
    """Such as italic or the colour. A translation often differs from the original in it."""
    is_edge: bool = False
    """At the top or bottom of the page, where headers may be wider than the text."""
    reach: tuple[float, float] | None = None
    """Top and bottom with the whole of a tall formula or picture, which `box` does not have."""


def arrange(rows: list[Row | None], figures: list[Box]) -> tuple[list[int], list[bool]]:
    """
    Takes each line of a page in reading order, with None for a picture or a table, and returns the
    order to keep them in, and for each place in that order whether its paragraph goes on in the next.
    `figures` are where the pictures and tables are: text beside one has less room. A picture beside
    a paragraph comes after it, not in the middle of a sentence.
    """
    heights = [row.box[3] - row.box[1] for row in rows if row]
    if not heights:
        return list(range(len(rows))), [False] * len(rows)
    size = statistics.median(heights)
    margins = _margins(rows, figures, size)
    following: dict[int, int] = {}
    lines = [(index, row) for index, row in enumerate(rows) if row]
    for (index, row), (next_index, below) in itertools.pairwise(lines):
        if not _goes_on(row, below, margins[index], size):
            continue
        # Only pictures that stand beside the text can be moved out of the way.
        between = _between(row, below, figures) if next_index > index + 1 else []
        if all(_is_beside(box, row, below) for box in between):
            following[index] = next_index
    order: list[int] = []
    wraps: list[bool] = []
    waiting: list[int] = []
    at = 0
    while at < len(rows):
        if rows[at] is None:
            order.append(at)
            wraps.append(False)
            at += 1
            continue
        while at in following:
            order.append(at)
            wraps.append(True)
            waiting += range(at + 1, following[at])
            at = following[at]
        order.append(at)
        wraps.append(False)
        order += waiting
        wraps += [False] * len(waiting)
        waiting = []
        at += 1
    return order, wraps


def _between(row: Row, below: Row, figures: list[Box]) -> list[Box]:
    """The pictures and tables that the reading order puts between two lines."""
    return [box for box in figures if row.box[1] < (box[1] + box[3]) / 2 < below.box[3]]


def _is_beside(box: Box, row: Row, below: Row) -> bool:
    return box[0] >= max(row.box[2], below.box[2]) - 2


def _follows(row: Row, below: Row, size: float) -> bool:
    """Whether a line stands right below another one, at about the same place."""
    gap = below.box[1] - row.box[3]
    return (
        row.part == below.part
        and -0.3 * size <= gap <= 1.8 * size
        and abs(below.box[0] - row.box[0]) <= 4 * size
    )


def _is_one_text(row: Row, below: Row, size: float) -> bool:
    """Whether two lines belong to one text, though maybe to different paragraphs of it."""
    is_item = _STARTS_ITEM.match(without_tags(below.text)) is not None
    return row.style == below.style and not is_item and _follows(row, below, size)


def _margins(rows: list[Row | None], figures: list[Box], size: float) -> dict[int, float]:
    """Where the text of each line has to end."""
    blocks: list[list[tuple[int, Row]]] = []
    for index, row in enumerate(rows):
        if not row:
            continue
        if blocks and _is_one_text(blocks[-1][-1][1], row, size):
            blocks[-1].append((index, row))
        else:
            blocks.append([(index, row)])
    widest: dict[int, float] = {}
    for row in filter(None, rows):
        if not row.is_edge:
            widest[row.part] = max(widest.get(row.part, 0), row.box[2])
    margins: dict[int, float] = {}
    for block in blocks:
        end = max(row.box[2] for _, row in block)
        # Text beside a picture has a narrower column, often also below the picture.
        is_narrow = (
            any(
                box[0] >= row.box[2] - 2 and box[1] < row.box[3] and box[3] > row.box[1]
                for box in figures
                for _, row in block
            )
            and len(block) > 1
        )
        for index, row in block:
            margins[index] = end if is_narrow else max(row.box[2], widest.get(row.part, 0))
    return margins


def _goes_on(row: Row, below: Row, margin: float, size: float) -> bool:
    """Whether the paragraph of a line was broken only because the line was full."""
    left, _, right, _ = row.box
    next_left = below.box[0]
    if row.style != below.style or not _follows(row, below, size):
        return False
    # The next word would have fitted, or the line is too short to be one of a paragraph.
    if margin - right >= below.first_word + 0.6 * size or right - left < 0.6 * (margin - next_left):
        return False
    text, following = without_tags(row.text).rstrip(), without_tags(below.text)
    if text.startswith(("!", "|")) or following.startswith(("!", "|")):
        return False
    # "1, 2, 3, 4, 5 and" goes on with "6. Each of them".
    if _STARTS_ITEM.match(following) and not _UNFINISHED.search(text):
        return False
    # A sentence that ends, and another language after it.
    ends = text.endswith((".", "?", "!", "…", ":"))
    return not (ends and bool(_VIETNAMESE.search(text)) != bool(_VIETNAMESE.search(following)))
