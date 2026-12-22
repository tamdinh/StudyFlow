"""How a table is written as text."""

import re


def table_text(rows: list[list[str]]) -> list[str]:
    cells = [[re.sub(r"\s+", " ", cell).strip().replace("|", r"\|") for cell in row] for row in rows]
    return [f"| {' | '.join(row)} |" for row in cells]
