"""
Compares what was found with the document's own text. This is what the web application shows as
confidence, because a model's opinion of its own work says little.
"""

import re

from .ai import Quoted
from .model import Document, ExtractedFields, FoundQuestion, Line, Region
from .words import contains, has_formula, without_tags, words_of

_mentions_picture = re.compile(
    r"(?i)hình (vẽ|bên|dưới|sau|trên|minh họa)|(biểu|sơ) đồ (bên|dưới|sau|trên)|bức tranh|"
    r"\b(picture|figure|diagram|image) (below|above|shows)|\blook at the picture"
)


_OPTION_LETTER = re.compile(r"(?:^|\s)[A-H][.)](?=\s)")


def locate(texts: list[str], lines: list[Line]) -> tuple[Region | None, float]:
    """Where on a page a question is, and the share of its words that are there."""
    wanted = [word for text in texts for word in words_of(text)]
    if not wanted:
        return None, 0.0
    known = set(wanted)
    # The run of lines that has the most of the question's words, and the fewest others.
    best = total = 0.0
    start = best_start = best_end = 0
    for index, line in enumerate(lines):
        words = words_of(_OPTION_LETTER.sub(" ", without_tags(line.text)))
        if total <= 0:
            start, total = index, 0.0
        total += sum(1.0 if word in known else -1.5 for word in words)
        if total > best:
            best, best_start, best_end = total, start, index + 1
    chosen = lines[best_start:best_end]
    there = [word for line in chosen for word in words_of(line.text)]
    share = _share(wanted, there)
    regions = [line.region for line in chosen if line.region]
    if not regions or share < 0.3:
        return None, share
    left, top = min(r.x for r in regions), min(r.y for r in regions)
    right = max(r.x + r.width for r in regions)
    bottom = max(r.y + r.height for r in regions)
    return Region(x=left, y=top, width=right - left, height=bottom - top), share


def _share(wanted: list[str], there: list[str]) -> float:
    left = list(there)
    found = 0
    for word in wanted:
        if word in left:
            left.remove(word)
            found += 1
    return found / len(wanted)


def verify_answers(quoted: Quoted, document: Document) -> None:
    """Drops every answer whose source is not in the document. An invented answer does harm."""
    text = "\n".join(line.text for page in document.pages for line in page.lines)
    words = words_of(text)
    marks = [words_of(mark) for mark in re.findall(r"<(?:mark|u)>(.*?)</(?:mark|u)>", text, re.S)]
    data = quoted.found.data
    fields: list[tuple[ExtractedFields, str]] = [(data, data.type)]
    fields += [(part, part.type) for part in data.questions]
    # All of the question: a quote from it is not a source, whichever part it is for.
    own = [words_of(each) for each in data.all_texts()]
    for (item, kind), quote in zip(fields, quoted.quotes, strict=True):
        if item.answers and not _is_stated(item, kind, quote or "", words, own, marks):
            item.answers = []
            if "answerUnverified" not in quoted.found.warnings:
                quoted.found.warnings.append("answerUnverified")


def _is_stated(
    item: ExtractedFields,
    kind: str,
    quote: str,
    words: list[str],
    own: list[list[str]],
    marks: list[list[str]],
) -> bool:
    lines = [found for line in quote.split("\n") if (found := words_of(line))]
    if not lines or not all(contains(words, line) for line in lines):
        return False
    said = [word for line in lines for word in line]
    if kind in ("single_choice", "multiple_choice"):
        letters = [answer.strip().lower() for answer in item.answers]
        chosen = [
            words_of(item.options[ord(letter) - ord("a")])
            for letter in letters
            if len(letter) == 1 and 0 <= ord(letter) - ord("a") < len(item.options)
        ]
        if len(chosen) != len(letters):
            return False
        # An option quotes itself. That says something only if the document marks it.
        plain = said[1:] if said[0] in letters else said
        if plain in own or not plain:
            return all(
                any(mark and (mark[0] == letter or mark == option) for mark in marks)
                for letter, option in zip(letters, chosen, strict=True)
            )
        return all(letter in said for letter in letters) or all(contains(said, option) for option in chosen)
    # For the other types, a line that only repeats the question states no answer.
    return len(said) >= 2 and not any(contains(each, said) for each in own)


def judge(found: FoundQuestion, document: Document, *, by_model: bool) -> None:
    """Adds the place on the page, the confidence and what to look at."""
    page = next(page for page in document.pages if page.number == found.page)
    texts = found.data.all_texts()
    found.region, share = locate(texts, page.lines)
    following = next((p for p in document.pages if p.number == found.page + 1), None)
    if following and share < 1:
        # It may continue on the next page.
        _, share = locate(texts, [*page.lines, *following.lines])
    whole = "\n".join(texts)
    if by_model:
        # Without words, as in "$2 + 3 =$", there is nothing to compare.
        found.confidence = share if words_of(whole) else 0.7
    if page.scanned_accuracy is not None:
        found.confidence = min(found.confidence, page.scanned_accuracy)
        found.warnings.append("scanned")
    elif by_model and share < 0.9 and words_of(whole):
        found.warnings.append("textDiffers")
    if by_model and page.image and has_formula(whole):
        found.warnings.append("checkFormulas")
    if _mentions_picture.search(whole) and "![](" not in whole:
        found.warnings.append("missingPicture")
    if "[?]" in whole:
        found.warnings.append("unreadablePart")
    found.confidence = round(min(max(found.confidence, 0), 1), 2)
