"""
Keeps a figure as the page shows it: whole, with the figures that stand beside it and their captions,
and as large and as far to the side as it is printed. The PDF and the scan readers both use this, each
in its own units.
"""

import itertools
import re
from collections.abc import Callable, Sequence

import numpy as np
from numpy.typing import NDArray

from ..model import PictureLayout
from .columns import Word

type Box = tuple[float, float, float, float]
"""Left, top, right, bottom."""

_CAPTION = re.compile(r"(?i)^\(?(figure|fig|hình|picture|diagram)\b\.?\s*(\d{1,2}|[a-z])?\s*[.:)]?$")
_LABEL = re.compile(r"^(\(?[A-Fa-f][.)]|\([A-Fa-f]\))$")
_ITEM = re.compile(r"^\(?([A-Fa-f]|\d{1,3})[.)]")


def _runs(words: Sequence[Word]) -> list[tuple[str, Box]]:
    """Words that follow each other on one line, without a wide gap."""
    rows: list[list[Word]] = []
    for word in sorted(words, key=lambda word: (word.middle, word.left)):
        if rows and abs(word.middle - rows[-1][-1].middle) < (word.bottom - word.top) * 0.5:
            rows[-1].append(word)
        else:
            rows.append([word])
    runs: list[list[Word]] = []
    for row in rows:
        row.sort(key=lambda word: word.left)
        runs.append([row[0]])
        for before, word in itertools.pairwise(row):
            if word.left - before.right > (word.bottom - word.top) * 1.2:
                runs.append([word])
            else:
                runs[-1].append(word)
    return [
        (
            " ".join(word.text for word in run),
            (
                run[0].left,
                min(word.top for word in run),
                run[-1].right,
                max(word.bottom for word in run),
            ),
        )
        for run in runs
    ]


def _with_caption(box: Box, runs: list[tuple[str, Box]]) -> Box:
    for text, (left, top, right, bottom) in sorted(runs, key=lambda run: run[1][1]):
        height = bottom - top
        is_below = box[3] - height <= top <= box[3] + height * 2.5
        if _CAPTION.match(text) and is_below and box[0] <= (left + right) / 2 <= box[2]:
            box = (min(box[0], left), box[1], max(box[2], right), max(box[3], bottom))
    return box


def _with_names(boxes: list[Box], runs: list[tuple[str, Box]]) -> list[Box]:
    """
    Figures in a row may each have a name of their own below, such as "First tower". It is one only if
    every piece of that line is short and stands below another of them.
    """
    boxes = list(boxes)
    lines: list[list[tuple[str, Box]]] = []
    for run in sorted(runs, key=lambda run: run[1][1]):
        if lines and run[1][1] < lines[-1][0][1][3]:
            lines[-1].append(run)
        else:
            lines.append([run])
    for line in lines:
        below: dict[int, Box] = {}
        for text, (left, top, right, bottom) in line:
            height = bottom - top
            index = next(
                (
                    index
                    for index, box in enumerate(boxes)
                    if box[0] <= (left + right) / 2 <= box[2]
                    and box[3] - height <= top <= box[3] + height * 2
                ),
                None,
            )
            is_name = len(text.split()) <= 3 and any(map(str.isalpha, text)) and not _ITEM.match(text)
            if index is None or index in below or not is_name:
                break
            below[index] = (left, top, right, bottom)
        else:
            if len(below) > 1:
                for index, (left, _, right, bottom) in below.items():
                    box = boxes[index]
                    boxes[index] = (min(box[0], left), box[1], max(box[2], right), max(box[3], bottom))
    return boxes


def _has_label(box: Box, runs: list[tuple[str, Box]]) -> bool:
    """A lone "(A)" at a picture: it is an option of its own, not a part of a figure."""
    for text, (left, top, right, bottom) in runs:
        reach = (bottom - top) * 2.5
        if _LABEL.match(text) and (
            box[0] - reach < (left + right) / 2 < box[2]
            and box[1] - reach < (top + bottom) / 2 < box[3] + reach
        ):
            return True
    return False


def _are_beside(a: Box, b: Box, words: Sequence[Word]) -> bool:
    left, right = sorted((a, b))
    shared = min(a[3], b[3]) - max(a[1], b[1])
    if shared < min(a[3] - a[1], b[3] - b[1]) * 0.5 or right[0] < left[2]:
        return False
    top, bottom = min(a[1], b[1]), max(a[3], b[3])
    return not any(
        left[2] < (word.left + word.right) / 2 < right[0] and top < word.middle < bottom for word in words
    )


def gather(boxes: list[Box], words: Sequence[Word], same_part: Callable[[Box, Box], bool]) -> list[Box]:
    """
    Adds to each figure the caption below it, and makes one of figures that stand side by side, so that
    they stay so. `same_part` tells whether two are in the same column of the page.
    """
    runs = _runs(words)
    found: list[Box] = []
    for box in sorted(_with_names([_with_caption(box, runs) for box in boxes], runs)):
        current = box
        while other := next(
            (
                other
                for other in found
                if same_part(other, current)
                and _are_beside(other, current, words)
                and not _has_label(other, runs)
                and not _has_label(current, runs)
            ),
            None,
        ):
            found.remove(other)
            current = (
                min(other[0], current[0]),
                min(other[1], current[1]),
                max(other[2], current[2]),
                max(other[3], current[3]),
            )
        found.append(current)
    # A caption of all of them, below the middle.
    return [_with_caption(box, runs) for box in found]


def uncut(
    ink: NDArray[np.bool_], box: tuple[int, int, int, int], text: list[Box], limit: int
) -> tuple[int, int, int, int]:
    """
    Widens a box of pixels until nothing is drawn across its edges. A thick line reaches further than
    where the file says the figure ends. It never grows into `text`, nor more than `limit` on a side.
    """
    height, width = ink.shape
    left, top = max(0, box[0]), max(0, box[1])
    right, bottom = min(width, box[2]), min(height, box[3])
    outside = [
        other
        for other in text
        if not (other[0] < right and left < other[2] and other[1] < bottom and top < other[3])
    ]

    def is_free(a: int, b: int, c: int, d: int) -> bool:
        return not any(o[0] < c and a < o[2] and o[1] < d and b < o[3] for o in outside)

    edges = [left, top, right, bottom]
    for _ in range(limit):
        left, top, right, bottom = edges
        if left > 0 and ink[top:bottom, left].any() and is_free(left - 1, top, right, bottom):
            edges[0] -= 1
        if top > 0 and ink[top, left:right].any() and is_free(left, top - 1, right, bottom):
            edges[1] -= 1
        if right < width and ink[top:bottom, right - 1].any() and is_free(left, top, right + 1, bottom):
            edges[2] += 1
        if bottom < height and ink[bottom - 1, left:right].any() and is_free(left, top, right, bottom + 1):
            edges[3] += 1
        if edges == [left, top, right, bottom]:
            break
    return edges[0], edges[1], edges[2], edges[3]


def layout(box: Box, text: tuple[float, float], least: float) -> PictureLayout | None:
    """
    How wide a figure is compared with the text of its page, and where it stands. `text` is the left and
    right edge of that text, taken to be at least `least` apart. None for something small, such as a sign
    between words, which keeps its own size.
    """
    left, right = text
    # Text begins at the margin, but where it ends shows the other margin only if a line is full.
    right = max(right, left + least)
    room = right - left
    width = round((box[2] - box[0]) / room * 100)
    if width < 10:
        return None
    centre = (box[0] + box[2]) / 2
    if abs(centre - (left + right) / 2) < room * 0.1:
        return PictureLayout(width=min(width, 100), align="center")
    is_right = box[2] > right - room * 0.05 and box[0] > (left + right) / 2
    return PictureLayout(width=min(width, 100), align="right" if is_right else None)
