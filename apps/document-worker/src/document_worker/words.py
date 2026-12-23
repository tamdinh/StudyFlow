"""Comparing texts by their words, whatever their notation."""

import re
import unicodedata
from collections.abc import Iterable

from .model import Line

_tag = re.compile(r"</?(?:b|i|u|sup|sub|mark)>")
_formula = re.compile(r"\$\$.+?\$\$|\$(?=\S)[^$\n]*[^$\s]\$(?!\d)")
_picture = re.compile(r"!\[\]\([^)]*\)")


def without_tags(text: str) -> str:
    return _tag.sub("", text)


def has_formula(text: str) -> bool:
    return _formula.search(text) is not None


def words_of(text: str) -> list[str]:
    """Lower case, without punctuation or formulas: one formula can be written in many ways."""
    plain = _picture.sub(" ", _formula.sub(" ", without_tags(text)))
    return re.findall(r"\w+", unicodedata.normalize("NFC", plain).lower().replace("_", " "))


def contains(words: list[str], wanted: list[str]) -> bool:
    """Whether the words appear one after the other."""
    size = len(wanted)
    return size > 0 and any(words[start : start + size] == wanted for start in range(len(words) - size + 1))


_EMPHASIS = re.compile(r"(</?[bi]>)")


def without_emphasis(text: str) -> str:
    """Without bold and italic, which say nothing about where a question or an option begins."""
    return _EMPHASIS.sub("", text)


def tidy_tags(text: str) -> str:
    """One pair of tags around what has one style, without the spaces at its ends."""
    while True:
        tidy = re.sub(r"</(b|i|u|sup|sub|mark)>(\s*)<\1>", r"\2", text)
        tidy = re.sub(r"<(b|i)>(\s+)", r"\2<\1>", tidy)
        tidy = re.sub(r"(\s+)</(b|i)>", r"</\2>\1", tidy)
        tidy = re.sub(r"<(b|i|u|sup|sub|mark)></\1>", "", tidy)
        if tidy == text:
            return text
        text = tidy


def cut(text: str, start: int, end: int | None = None) -> str:
    """The part of a line between two places that are counted without `<b>` and `<i>`, with both."""
    styles: list[str] = []
    parts: list[str] = []
    at = 0
    for index, token in enumerate(_EMPHASIS.split(text)):
        if index % 2:
            if token[1] != "/":
                styles.append(token[1])
            elif token[2] in styles:
                styles.remove(token[2])
            continue
        piece = token[max(0, start - at) : None if end is None else max(0, end - at)]
        at += len(token)
        if piece:
            opened = "".join(f"<{style}>" for style in styles)
            closed = "".join(f"</{style}>" for style in reversed(styles))
            parts.append(f"{opened}{piece}{closed}")
    return tidy_tags("".join(parts))


def paragraphs(lines: Iterable[Line]) -> list[str]:
    """The text of one page, with each paragraph that the page broke into lines as one again."""
    texts: list[str] = []
    goes_on = False
    for line in lines:
        if goes_on:
            # A word that is divided at the end of its line keeps its hyphen, and gets no space.
            space = "" if re.search(r"[^\W\d_]-(</\w+>)*$", texts[-1]) else " "
            texts[-1] = tidy_tags(f"{texts[-1]}{space}{line.text}")
        else:
            texts.append(line.text)
        goes_on = line.wraps
    return texts
