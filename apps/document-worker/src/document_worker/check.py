"""
Compares what was found with the document's own text. This is what the web application shows as
confidence, because a model's opinion of its own work says little.
"""

import re
from collections import Counter

from .ai import Quoted
from .model import (
    Document,
    ExtractedFields,
    ExtractedQuestion,
    FoundAnswer,
    FoundQuestion,
    Line,
    Region,
)
from .rules import begins_answers, begins_part, ends_paper, is_heading, question_starts
from .words import contains, has_formula, without_tags, words_of

_mentions_picture = re.compile(
    r"(?i)hình (vẽ|bên|dưới|sau|trên|minh họa)|(biểu|sơ) đồ (bên|dưới|sau|trên)|bức tranh|"
    r"\b(picture|figure|diagram|image) (below|above|shows)|\blook at the picture"
)


_OPTION_LETTER = re.compile(r"(?:^|\s)[A-H][.)](?=\s)")


def _line_words(line: Line) -> list[str]:
    return words_of(_OPTION_LETTER.sub(" ", without_tags(line.text)))


def _around(lines: list[Line]) -> Region | None:
    regions = [line.region for line in lines if line.region]
    if not regions:
        return None
    left, top = min(r.x for r in regions), min(r.y for r in regions)
    right = max(r.x + r.width for r in regions)
    bottom = max(r.y + r.height for r in regions)
    return Region(x=left, y=top, width=right - left, height=bottom - top)


def locate(texts: list[str], lines: list[Line]) -> tuple[Region | None, float]:
    """Where on a page a question is, and the share of its words that are there."""
    wanted = [word for text in texts for word in words_of(text)]
    if not wanted:
        return None, 0.0
    counts = Counter(wanted)
    words = [_line_words(line) for line in lines]
    # The run of lines that has the most of the question's words, and the fewest others. A word counts
    # only as often as the question has it: the next question may be worded almost the same.
    best = 0.0
    best_start = best_end = 0
    for start in range(len(lines)):
        left = counts.copy()
        total = 0.0
        for end in range(start, len(lines)):
            for word in words[end]:
                total += 1.0 if left[word] > 0 else -1.5
                left[word] -= 1
            if total > best:
                best, best_start, best_end = total, start, end + 1
    chosen = lines[best_start:best_end]
    there = [word for line in chosen for word in words_of(line.text)]
    share = _share(wanted, there)
    return (_around(chosen) if share >= 0.3 else None), share


def _numbered_block(data: ExtractedQuestion, page: int, document: Document) -> tuple[Region | None, float]:
    """
    From the line with the question's number to the next question, so that its drawing is part of it
    and its neighbour is not, however alike they are. With it, the share of the question's words that
    are there. No region when the number is not on the page.
    """
    number = (data.number or "").strip(" .")
    # A passage with questions begins before the first number.
    if data.questions or not number.isdigit():
        return None, 0.0
    lines = [(each.number, line) for each in document.pages if not each.is_answers for line in each.lines]
    starts = question_starts([line.text for _, line in lines])
    wanted = Counter(word for text in data.all_texts() for word in words_of(text))
    blocks: list[tuple[float, list[Line]]] = []
    for start, found in starts.items():
        if found != int(number) or lines[start][0] != page:
            continue
        first = lines[start][1]
        block = [first]
        for index in range(start + 1, len(lines)):
            on_page, line = lines[index]
            plain = without_tags(line.text).strip()
            ends = begins_part(plain) or begins_answers(plain) or ends_paper(plain) or is_heading(line.text)
            if on_page != page or index in starts or ends:
                break
            # The text goes on at the top of the next column, which one frame cannot show.
            if first.region and line.region and line.region.y + line.region.height <= first.region.y:
                break
            block.append(line)
        # Such as "End of paper" below the last question.
        while len(block) > 1 and _is_about_else(block[-1], wanted, number):
            block.pop()
        there = Counter(word for line in block for word in _line_words(line))
        blocks.append(((wanted & there).total(), block))
    if not blocks:
        return None, 0.0
    matched, block = max(blocks, key=lambda each: each[0])
    return _around(block), matched / max(1, wanted.total())


def _is_about_else(line: Line, wanted: Counter[str], number: str) -> bool:
    """Words that the question does not have. A drawing has none, and its caption has the number."""
    # The pictures of options may have only their letters beside them, as in "(A)".
    if "![](" in line.text:
        return False
    words = _line_words(line)
    return number not in words and 2 * sum(word in wanted for word in words) < len(words)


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


def verify_file_answers(quoted: list[tuple[FoundAnswer, str]], document: Document) -> list[FoundAnswer]:
    """
    For answers that a model read in a file of answers. A line that it quotes has to be in the file's
    text. Text recognition misses much of a photo, so there the answer is kept and marked for a look;
    where the text is the file's own, it is dropped.
    """
    words = words_of("\n".join(line.text for page in document.pages for line in page.lines))
    is_scanned = any(page.scanned_accuracy is not None or not page.lines for page in document.pages)
    found = []
    for answer, quote in quoted:
        lines = [each for line in quote.split("\n") if (each := words_of(line))]
        answer.checked = bool(lines) and all(contains(words, line) for line in lines)
        if answer.checked or is_scanned:
            found.append(answer)
    return found


def judge(found: FoundQuestion, document: Document, *, by_model: bool) -> None:
    """Adds the place on the page, the confidence and what to look at."""
    page = next(page for page in document.pages if page.number == found.page)
    texts = found.data.all_texts()
    region, share = locate(texts, page.lines)
    block, in_block = _numbered_block(found.data, found.page, document)
    # A language model may give a number that is another question's.
    found.region = block if block and 2 * in_block >= share else region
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
