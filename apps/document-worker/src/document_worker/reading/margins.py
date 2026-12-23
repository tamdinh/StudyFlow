"""Removes what a document prints at the top or bottom of its pages, again and again."""

import re
from difflib import SequenceMatcher

from ..model import Document, Line
from ..words import without_tags

LINES = 3
"""At the top and at the bottom of a page."""


def _key(line: Line) -> str:
    if line.text.startswith("![]("):
        # A logo is at the same place on each page.
        place = line.region
        return f"picture {place.x:.2f} {place.y:.2f} {place.width:.2f}" if place else line.text
    # "Page 1 of 5" and "Page 2 of 5" are the same.
    return re.sub(r"\d+", "#", re.sub(r"\s+", " ", line.text)).strip().lower()


def _is_question(line: Line) -> bool:
    text = without_tags(line.text)
    return re.match(r"(?i)\W*(câu|bài|question)?\s*\d+\s*[.:)]|\W*[A-F]\s*[.)]", text) is not None


def _is_same(a: str, b: str) -> bool:
    """Text recognition does not read a line the same way each time."""
    if a == b:
        return True
    if a.startswith("picture") or min(len(a), len(b)) <= 12:
        return False
    return SequenceMatcher(None, a, b, autojunk=False).ratio() > 0.8


def remove_margins(document: Document) -> None:
    pages = document.pages
    if len(pages) < 3:
        return
    edges = [
        {
            _key(line)
            for line in (*page.lines[:LINES], *page.lines[LINES:][-LINES:])
            if not _is_question(line)
        }
        for page in pages
    ]
    repeated = {
        key
        for key in set().union(*edges)
        if (count := sum(any(_is_same(key, other) for other in keys) for keys in edges)) >= 3
        and count * 2 > len(pages)
    }
    for page in pages:
        last = len(page.lines) - LINES
        page.lines = [
            line
            for index, line in enumerate(page.lines)
            if not ((index < LINES or index >= last) and _key(line) in repeated)
        ]
