"""
Pages with two columns. Only a page whose right half has questions of its own counts, with higher numbers
than those on the left: options such as "A. 5   B. 6" stand side by side too.
"""

import itertools
import re
import statistics
from collections.abc import Sequence
from dataclasses import dataclass

_start = re.compile(r"(?i)^(?:(?:c[âa]u(?:\s+hỏi)?|bài|question)\s*(\d{1,3})\b|(\d{1,3})\s*[.)](?!\d))")
_key_heading = re.compile(r"(?i)^\W*(bảng\s+)?([đd][áa]p\s+[áa]n|hướng\s+dẫn\s+chấm|answer\s+keys?)\W*$")


@dataclass(frozen=True)
class Word:
    text: str
    left: float
    top: float
    right: float
    bottom: float

    @property
    def middle(self) -> float:
        return (self.top + self.bottom) / 2


@dataclass(frozen=True)
class Columns:
    """Between `top` and `bottom`, the page is read left of `x` first, then right of it."""

    x: float
    top: float
    bottom: float

    def part(self, x: float, y: float) -> int:
        """0 above the columns, 1 left, 2 right, 3 below."""
        if y < self.top:
            return 0
        if y > self.bottom:
            return 3
        return 1 if x < self.x else 2


def _pieces(words: Sequence[Word], size: float) -> list[list[list[Word]]]:
    """Rows, and in each row the runs of words without a wide gap."""
    rows: list[list[Word]] = []
    for word in sorted(words, key=lambda word: word.middle):
        if rows and word.middle - statistics.fmean(w.middle for w in rows[-1]) < size * 0.5:
            rows[-1].append(word)
        else:
            rows.append([word])
    result = []
    for row in rows:
        row.sort(key=lambda word: word.left)
        runs = [[row[0]]]
        for before, word in itertools.pairwise(row):
            if word.left - before.right > size * 0.9:
                runs.append([word])
            else:
                runs[-1].append(word)
        result.append(runs)
    return result


def find_columns(words: Sequence[Word], page_width: float) -> Columns | None:
    if len(words) < 20:
        return None
    size = statistics.median(word.bottom - word.top for word in words)
    rows = _pieces(words, size)
    starts = [
        (int(found[1] or found[2]), run[0].left, index)
        for index, row in enumerate(rows)
        for run in row
        if (found := _start.match(" ".join(word.text for word in run)))
    ]
    for edge in sorted({left for _, left, _ in starts if left > page_width * 0.35}):
        right = [start for start in starts if abs(start[1] - edge) < size * 1.5]
        left = [start for start in starts if start[1] < edge - page_width * 0.2]
        if len(right) < 2 or not left:
            continue
        if min(number for number, *_ in right) <= max(number for number, *_ in left):
            continue
        x = min(start[1] for start in right) - size * 0.4

        def is_free(row: list[list[Word]], x: float = x) -> bool:
            return not any(word.left < x < word.right for run in row for word in run)

        def right_part(row: list[list[Word]], x: float = x) -> list[Word]:
            return [word for run in row for word in run if word.left >= x]

        first = min(index for *_, index in [*right, *left])
        last = max(index for *_, index in right)
        if sum(not is_free(row) for row in rows[first : last + 1]) > (last - first) * 0.1:
            continue
        # Above the first question, the end of another one may stand, or the heading of the page.
        while first and is_free(rows[first - 1]) and (part := right_part(rows[first - 1])):
            if abs(part[0].left - x) > size * 2:
                break
            first -= 1
        while last + 1 < len(rows) and is_free(rows[last + 1]):
            text = " ".join(word.text for run in rows[last + 1] for word in run)
            if _key_heading.match(text):
                break
            last += 1
        return Columns(
            x=x,
            top=min(word.top for run in rows[first] for word in run) - size * 0.2,
            bottom=max(word.bottom for run in rows[last] for word in run) + size * 0.2,
        )
    return None
