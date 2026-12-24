"""
How a table is written as text, and how the page shows it: where it stands, and on which side of its
cells the text is.
"""

import re
from collections import Counter
from collections.abc import Sequence

from ..model import Align, TableLayout
from ..words import words_of

_SIDES: tuple[Align, ...] = ("left", "center", "right")
_RULE = {"left": "---", "center": ":---:", "right": "---:"}


def table_text(rows: list[list[str]]) -> list[str]:
    cells = [[re.sub(r"\s+", " ", cell).strip().replace("|", r"\|") for cell in row] for row in rows]
    return [f"| {' | '.join(row)} |" for row in cells]


def side(before: float, after: float, width: float) -> Align | None:
    """
    On which side of a cell its text is, from the room before and after it. None for a cell that the text
    fills, which could be either.
    """
    slack = width * 0.12
    if abs(before - after) <= slack:
        return "center" if min(before, after) > slack else None
    return "left" if before < after else "right"


def table_layout(
    rows: list[list[str]], sides: list[list[Align | None]], align: Align | None
) -> TableLayout:
    """`sides` has one for each cell of `rows`. Each column takes the one that most of its cells have."""
    columns: list[Align] = []
    for index in range(max(map(len, sides), default=0)):
        votes = Counter(row[index] for row in sides if index < len(row) and row[index])
        columns.append(max(_SIDES, key=lambda each: votes[each]))
    place = None if align == "left" else align
    return TableLayout(words=_key(table_text(rows)), align=place, columns=columns)


def _key(lines: Sequence[str]) -> list[str]:
    return words_of("\n".join(lines))


def with_alignment(text: str, tables: Sequence[TableLayout]) -> str:
    """
    Adds to each table in a text how its page shows it, as rules of hyphens with colons, which Markdown
    uses for this: the first line says where the table stands, the last where the text of each column is.
    """
    result: list[str] = []
    rows: list[str] = []

    def finish() -> None:
        key = _key([row for row in rows if not re.fullmatch(r"[|\s:-]+", row)])
        shown = next((table for table in tables if key and table.words == key), None)
        if shown and shown.align:
            result.append(f"| {_RULE[shown.align]} |")
        result.extend(rows)
        if shown and any(column != "left" for column in shown.columns):
            result.append(f"| {' | '.join(_RULE[column] for column in shown.columns)} |")
        rows.clear()

    for line in text.split("\n"):
        if line.startswith("|") and line.endswith("|"):
            rows.append(line)
        else:
            finish()
            result.append(line)
    finish()
    return "\n".join(result)
