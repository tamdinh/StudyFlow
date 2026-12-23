"""Comparing texts by their words, whatever their notation."""

import re
import unicodedata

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
