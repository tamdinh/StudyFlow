"""
Finds questions without a language model, in documents that follow the usual form: "Câu 1." or "1.",
options "A." to "F.", and the answers marked, below the question, or in a list at the end. What it
does not understand becomes a short answer question, so that nothing is lost silently.
"""

import itertools
import re
from collections import Counter
from collections.abc import Iterator
from dataclasses import dataclass, field

from .model import MAX_PARTS, Document, ExtractedQuestion, FoundQuestion, QuestionType
from .words import without_tags, words_of

_TAGS = r"(?:</?(?:u|mark)>)*"
_NUMBER = r"(\d{1,3})"
_WORD = r"(?:câu(?:\s+hỏi)?|bài|question)"
_SCORE = r"(?:\(\s*(\d+(?:[.,]\d+)?)\s*(?:điểm|đ|points?|pts?|marks?)\s*\)\s*[.:]?)?"
_named_start = re.compile(rf"(?i)^{_TAGS}{_WORD}\s*{_NUMBER}{_TAGS}\s*[.:)]?\s*{_SCORE}\s*")
_plain_start = re.compile(rf"(?i)^{_TAGS}{_NUMBER}{_TAGS}\s*[.)]{_TAGS}\s+{_SCORE}\s*")
_option = re.compile(r"(?:^|(?<=[\s>]))((?:<(?:u|mark)>)?)([A-F])((?:</(?:u|mark)>)?)\s*[.)]")
_key_heading = re.compile(
    r"(?i)^\W*(bảng\s+)?(đáp\s+án|hướng\s+dẫn\s+(chấm|giải)|lời\s+giải|answer\s+keys?|answers|keys?)"
    r"\b[^|]{0,60}$"
)
_section = re.compile(r"(?i)^\W*(phần|part|section|chương|unit)\s+([ivx]+|\d+|[a-d])\b|^[IVX]+\s*[.)]\s")
_instruction = re.compile(
    r"(?i)^\W*((em\s+)?hãy\s+)?(khoanh|chọn|đọc|điền|nối|choose|circle|mark|read|complete|fill|match)\b"
)
_answer_line = re.compile(r"(?i)^\W*(?:đáp\s+án(?:\s+đúng)?|answer|chọn)\s*(?:là)?\s*[:.]?\s+(?=\S)|"
                          r"^\W*(?:đáp\s+án|answer)\s*:\s*")  # fmt: skip
_explanation = re.compile(r"(?i)^\W*(lời\s+giải|giải\s+thích|hướng\s+dẫn(\s+giải)?|explanation)\s*[:.]?\s*")
_dots = re.compile(r"(?:\.{4,}|…+(?:\s*…)*|_{3,})")
_MARKED = re.compile(r"</?mark>")


@dataclass
class _Draft:
    number: int
    score: float | None
    page: int
    lines: list[str] = field(default_factory=list)
    options: list[str] = field(default_factory=list)
    marked: list[int] = field(default_factory=list)
    answer: str | None = None
    explanation: list[str] | None = None


def find_questions(document: Document) -> list[FoundQuestion]:
    lines = [
        (page.number, part)
        for page in document.pages
        for line in page.lines
        # A table is one line with several rows, and has to stay together.
        for part in ([line.text] if line.text.startswith("|") else line.text.split("\n"))
    ]
    body, key_lines = _split_off_key(lines)
    drafts = _read_drafts(body)
    key = _read_key([text for _, text in key_lines])
    # In a document whose numbers start again in each part, a list of answers is ambiguous.
    repeated = {number for number, count in Counter(d.number for d in drafts).items() if count > 1}
    return [
        _finish(draft, None if draft.number in repeated else key.get(draft.number))
        for draft in drafts
        if draft.lines or draft.options
    ]


def _split_off_key(
    lines: list[tuple[int, str]],
) -> tuple[list[tuple[int, str]], list[tuple[int, str]]]:
    """The answers at the end begin at the last such heading that has a list of answers below it."""
    for index in range(len(lines) - 1, -1, -1):
        text = without_tags(lines[index][1])
        # "Đáp án: B" is the answer to one question.
        if not _key_heading.match(text) or re.search(r":\s*\S|\b[A-F]\W*$", text):
            continue
        rest = lines[index + 1 :]
        key = _read_key([line for _, line in rest])
        starts = [
            m for _, line in lines[:index] if (m := _named_start.match(line) or _plain_start.match(line))
        ]
        # After "Lời giải" below one question, the numbers go on instead of beginning again.
        if len(key) >= 2 and starts and min(key) <= int(starts[-1][1]):
            return lines[:index], rest
    return lines, []


def _read_key(lines: list[str]) -> dict[int, str]:
    key: dict[int, str] = {}
    for text in lines:
        if text.startswith("|"):
            for number, answer in _key_table(text):
                key.setdefault(number, answer)
            continue
        plain = without_tags(text)
        letters = re.findall(rf"(?i)(?:{_WORD}\s*)?\b{_NUMBER}\s*[.:)\-–]?\s*([A-F])\b(?![\w'])", plain)
        if letters:
            for number, answer in letters:
                key.setdefault(int(number), answer.upper())
        elif one := _named_start.match(plain) or _plain_start.match(plain):
            if rest := plain[one.end() :].strip():
                key.setdefault(int(one[1]), rest)
    return key


def _key_table(text: str) -> Iterator[tuple[int, str]]:
    rows = [
        [without_tags(cell).strip() for cell in re.split(r"(?<!\\)\|", row.strip()[1:-1])]
        for row in text.split("\n")
    ]

    def number_in(cell: str) -> int | None:
        found = re.fullmatch(rf"(?i)(?:{_WORD}\s*)?{_NUMBER}\s*[.:]?", cell)
        return int(found[1]) if found else None

    # Numbers in one row and answers in the row below, or both beside each other.
    for upper, lower in itertools.pairwise(rows):
        pairs = [(number_in(a), b) for a, b in zip(upper, lower, strict=False)]
        if sum(a is not None for a, _ in pairs) >= 2 and all(number_in(b) is None for _, b in pairs):
            yield from ((a, b) for a, b in pairs if a is not None and b)
    for row in rows:
        for left, right in itertools.pairwise(row):
            number = number_in(left)
            if number is not None and right and number_in(right) is None:
                yield number, right
        for cell in row:
            if both := re.fullmatch(rf"{_NUMBER}\s*[.:)\-–]?\s*([A-F])", cell):
                yield int(both[1]), both[2]


def _read_drafts(lines: list[tuple[int, str]]) -> list[_Draft]:
    is_named = sum(_named_start.match(text) is not None for _, text in lines) >= 1
    drafts: list[_Draft] = []
    current: _Draft | None = None
    between: list[str] = []
    """Text between two parts, such as a passage that the next questions are about."""
    is_between = False

    for page, text in lines:
        plain = without_tags(text).strip()
        start = (_named_start if is_named else _plain_start).match(text)
        if start and not is_named:
            # "3. " can also begin an item of a list inside a question.
            expected = drafts[-1].number + 1 if drafts else 1
            start = start if int(start[1]) in (expected, 1) else None
        if start:
            score = float(start[2].replace(",", ".")) if start[2] else None
            current = _Draft(number=int(start[1]), score=score, page=page)
            drafts.append(current)
            if len(" ".join(between)) >= 150:
                current.lines.extend(between)
            between, is_between = [], False
            text = text[start.end() :]
            if not text.strip():
                continue
        elif _section.match(plain):
            is_between = True
            between = []
            continue
        elif current is None:
            continue
        elif is_between or (current.options and _instruction.match(plain)):
            is_between = True
            between.append(text)
            continue
        _add_line(current, text)
    return drafts


def _add_line(draft: _Draft, text: str) -> None:
    plain = without_tags(text).strip()
    if draft.explanation is not None:
        draft.explanation.append(text)
        return
    if found := _explanation.match(plain):
        draft.explanation = [plain[found.end() :]]
        return
    if (found := _answer_line.match(plain)) and (draft.options or ":" in found[0]):
        draft.answer = plain[found.end() :].strip() or None
        return
    if text.startswith("![](") or (text.startswith("|") and not draft.options):
        draft.lines.append(text)
        return

    # Options have to come in order, so "vitamin A. Sau" in the middle of a text is not one.
    begins: list[re.Match[str]] = []
    for match in _option.finditer(text):
        if ord(match[2]) - ord("A") == len(draft.options) + len(begins):
            begins.append(match)
    # One letter in the middle of a line is more likely a name: "Cho tam giác vuông tại A. Tính".
    if len(begins) == 1 and not draft.options and text[: begins[0].start()].strip():
        begins = []
    before = text[: begins[0].start()] if begins else text
    if before.strip():
        if draft.options:
            draft.options[-1] += f"\n{before.strip()}"
        else:
            draft.lines.append(before.strip())
    for index, match in enumerate(begins):
        end = begins[index + 1].start() if index + 1 < len(begins) else len(text)
        content = text[match.end() : end].strip()
        is_marked = bool(match[1]) or "<mark>" in content
        # `<mark>A. 5</mark>` leaves its end behind.
        if match[1] and not match[3]:
            content = content.replace(match[1].replace("<", "</"), "", 1)
        if is_marked:
            draft.marked.append(len(draft.options))
        draft.options.append(content)


def _finish(draft: _Draft, from_key: str | None) -> FoundQuestion:
    prompt = "\n".join(line for line in draft.lines if not _is_writing_space(line))
    options = [_clean(option) for option in draft.options][:MAX_PARTS]
    answer = draft.answer or from_key
    found = FoundQuestion(
        data=ExtractedQuestion(
            number=str(draft.number),
            type="short_answer",
            prompt=_clean(prompt),
            score=draft.score,
            explanation=_clean("\n".join(draft.explanation or [])) or None,
        ),
        page=draft.page,
        # Rules cannot tell whether they understood, so nothing they find counts as certain.
        confidence=0.75,
    )
    data = found.data
    if len(options) >= 2:
        data.options = options
        letters = _letters(answer, len(options))
        if not letters and draft.marked and len(draft.marked) < len(options):
            letters = [chr(ord("A") + index) for index in draft.marked]
            found.warnings.append("answerFromMarks")
        data.answers = letters
        data.type = "multiple_choice" if len(letters) > 1 else "single_choice"
        found.confidence = 0.95 if len(options) >= 3 else 0.75
        return found

    # One option is no choice; it belongs to the text.
    data.prompt = "\n".join([data.prompt, *(f"A. {option}" for option in options)]).strip()
    data.type, data.answers = _open_question(data.prompt, answer)
    if data.type == "fill_blank":
        data.prompt = _dots.sub("___", data.prompt)
    return found


def _open_question(prompt: str, answer: str | None) -> tuple[QuestionType, list[str]]:
    lower = without_tags(prompt).lower()
    blanks = len(_dots.findall(prompt))
    if blanks:
        answers = [part.strip() for part in re.split(r"[;,]\s+" if blanks > 1 else r"\n", answer or "")]
        return "fill_blank", answers if len(answers) == blanks and all(answers) else []
    if re.search(r"đúng hay sai|đúng\s*/\s*sai|true or false|true\s*/\s*false", lower):
        verdict = {"đúng": "true", "đ": "true", "true": "true", "t": "true",
                   "sai": "false", "s": "false", "false": "false", "f": "false"}.get(
            (answer or "").strip(" .").lower()
        )  # fmt: skip
        return "true_false", [verdict] if verdict else []
    if re.search(r"đoạn văn|bài văn|bài luận|write (a|an) (paragraph|essay|letter|email)", lower):
        return "essay", [answer] if answer else []
    if answer and re.fullmatch(r"[-−–]?\d{1,15}([.,]\d{1,10})?", answer):
        return "numeric", [answer]
    return "short_answer", [answer] if answer else []


def _letters(answer: str | None, options: int) -> list[str]:
    """ "B", "A, C" or "B. 5 cm". Nothing when it is something else."""
    if not answer:
        return []
    found = re.match(r"\W*([A-F](?:\s*[,;và&]+\s*[A-F])*)(?![\w'])", answer)
    letters = re.findall(r"[A-F]", found[1]) if found else []
    return sorted(set(letters)) if all(ord(x) - ord("A") < options for x in letters) else []


def _is_writing_space(line: str) -> bool:
    """A dotted line on which a student would write."""
    return bool(_dots.search(line)) and not words_of(_dots.sub("", line))


def _clean(text: str) -> str:
    return _MARKED.sub("", text).strip()
