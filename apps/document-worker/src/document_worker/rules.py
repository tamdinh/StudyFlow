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
from difflib import SequenceMatcher

from .model import MAX_PARTS, Document, ExtractedQuestion, FoundQuestion, QuestionType
from .words import cut, paragraphs, without_emphasis, without_tags, words_of

_TAGS = r"(?:</?(?:u|mark)>)*"
_NUMBER = r"(\d{1,3})"
_WORD = r"(?:câu(?:\s+hỏi)?|bài|question)"
_SCORE = r"(?:\(\s*(\d+(?:[.,]\d+)?)\s*(?:điểm|đ|points?|pts?|marks?)\s*\)\s*[.:]?)?"
_named_start = re.compile(rf"(?i)^{_TAGS}{_WORD}\s*{_NUMBER}{_TAGS}\s*[.:)]?\s*{_SCORE}\s*")
_plain_start = re.compile(rf"(?i)^{_TAGS}{_NUMBER}{_TAGS}\s*[.)]{{1,3}}{_TAGS}\s+{_SCORE}\s*")
_option = re.compile(r"(?:^|(?<=[\s>]))((?:<(?:u|mark)>)?)\(?([A-F])((?:</(?:u|mark)>)?)\s*[.)]")
_key_heading = re.compile(
    r"(?i)^\W*(bảng\s+)?(đáp\s+án|hướng\s+dẫn\s+(chấm|giải)|lời\s+giải|answer\s+keys?|answers|keys?)"
    r"\b[^|]{0,60}$"
)
_inline_key = re.compile(r"(?i)^\W*(?:bảng\s+)?(?:đáp\s+án|answer\s+keys?|answers|keys?)\s*:?\s*(\d.*)$")
_section = re.compile(r"(?i)^\W*(phần|part|section|chương|unit)\s+([ivxl]+|\d+|[a-d])\b|^[IVX]+\s*[.)]\s")
_range = re.compile(
    r"(?i)^\W*(?:for\s+)?(?:questions?|problems?|c[âa]u|từ\s+câu)\s+\d+\s*(?:to|-|–|đến(?:\s+câu)?)\s*(?:question\s+)?(\d+)\b"
)
_each_score = re.compile(
    r"(?i)(?:each|mỗi)\s+(?:problem|question|câu|bài)?[^\d.]{0,30}(\d+(?:[.,]\d+)?)\s*(?:points?|marks?|điểm)"
    r"|(\d+(?:[.,]\d+)?)\s*(?:points?|marks?|điểm)\s*(?:each|/\s*câu|(?:cho\s+)?mỗi\s+câu)"
)
RULES_HEADING = re.compile(
    r"(?i)^\W*(instructions?|directions|notes?|hướng\s+dẫn(\s+làm\s+bài)?|lưu\s+ý|chú\s+ý)\b[^.]{0,40}:?\s*$"
)
_instruction = re.compile(
    r"(?i)^\W*((em\s+)?hãy\s+)?(khoanh|chọn|đọc|điền|nối|choose|circle|mark|read|complete|fill|match)\b"
)
_answer_line = re.compile(r"(?i)^\W*(?:đáp\s+án(?:\s+đúng)?|answer|chọn)\s*(?:là)?\s*[:.]?\s+(?=\S)|"
                          r"^\W*(?:đáp\s+án|answer)\s*:\s*")  # fmt: skip
_result = re.compile(r"(?i)^\W*đáp\s+số\s*:\s*(?=\S)")
"""How a solution names its result."""
_explanation = re.compile(r"(?i)^\W*(lời\s+giải|giải\s+thích|hướng\s+dẫn(\s+giải)?|explanation)\s*[:.]?\s*")
# "~ End of Paper ~" or "--- HẾT ---". A lone "Hết" without capitals or strokes may be part of a question.
_the_end = re.compile(
    r"^\W*(?:(?i:the\s+end|end\s+of\s+(?:the\s+)?(?:paper|exam(?:ination)?|test|questions))|HẾT)\W*$"
    r"|^\W*[-–—~*=]{2,}\s*(?i:hết)\s*[-–—~*=]{2,}\W*$"
)
_dots = re.compile(r"(?:\.{4,}|…+(?:\s*…)*|_{3,})")
_MARKED = re.compile(r"</?mark>")
MAX_GAP = 3
"""How far the numbers may jump. Text recognition does not find every one."""


@dataclass
class _Start:
    """Where a question begins: in the line of that index, before the text at `end`."""

    number: int
    score: float | None
    end: int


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
    placed: list[tuple[int, str]] = field(default_factory=list)
    """Every line that went into the question, with its page."""


def find_questions(document: Document) -> list[FoundQuestion]:
    exams = list(_split_exams(_lines_of(document)))
    # With several exams in one file, a number of the file of answers could mean any of them.
    from_file = _read_answer_file(_lines_of(document, answers=True)) if len(exams) == 1 else {}
    found = [question for exam in exams for question in _find_in(exam, from_file)]
    # Some files contain a page twice, or a page was photographed twice.
    unique: list[FoundQuestion] = []
    for question in found:
        if not any(_is_same(question, other) for other in unique):
            unique.append(question)
    return unique


def _lines_of(document: Document, *, answers: bool = False) -> list[tuple[int, str]]:
    """Those of the exam, or those of the separate file of answers."""
    return [
        (page.number, part)
        for page in document.pages
        if page.is_answers == answers
        for text in paragraphs(page.lines)
        # A table is one line with several rows, and has to stay together.
        for part in ([text] if text.startswith("|") else text.split("\n"))
    ]


def text_before_questions(document: Document) -> list[str]:
    """Where a document says what it is. Empty when no question has a number."""
    lines = _lines_of(document)
    return [text for _, text in lines[: min(_starts(lines), default=0)]]


def _is_same(one: FoundQuestion, other: FoundQuestion) -> bool:
    if one.data.number != other.data.number or one.page == other.page:
        return False
    a, b = (
        re.sub(r"!\[\]\([^)]*\)", "", f"{data.prompt} {data.options}") for data in (one.data, other.data)
    )
    # Text recognition may read a letter differently, but another figure makes another question.
    return (
        re.findall(r"\d+", a) == re.findall(r"\d+", b)
        and SequenceMatcher(None, a, b, autojunk=False).ratio() > 0.95
    )


def read_answer_list(document: Document) -> dict[int, str]:
    """
    The answers of a file that has nothing but answers, by the numbers of their questions: a table, a
    list, or solutions.
    """
    lines = [(page, _result.sub("Đáp án: ", text)) for page, text in _lines_of(document)]
    return _read_answer_file(lines)


def _read_answer_file(lines: list[tuple[int, str]]) -> dict[int, str]:
    """A table or a list of answers, or solutions that say "Đáp án: B" below each number."""
    texts = [text for _, text in lines]
    key = _read_key(texts)
    number = None
    for text in texts:
        plain = without_tags(text).strip()
        if start := _named_start.match(plain) or _plain_start.match(plain):
            number = int(start[1])
            plain = plain[start.end() :]
        if number is not None and (found := _answer_line.match(plain)):
            if answer := plain[found.end() :].strip(" ."):
                key[number] = answer
    return key


def _find_in(lines: list[tuple[int, str]], from_file: dict[int, str]) -> list[FoundQuestion]:
    body, key_lines = _split_off_key(lines)
    drafts = _read_drafts(body)
    # The file of answers was chosen for this, so it wins over a list in the exam itself.
    key = _read_key([text for _, text in key_lines]) | from_file
    # In a document whose numbers start again in each part, a list of answers is ambiguous.
    repeated = {number for number, count in Counter(d.number for d in drafts).items() if count > 1}
    return [
        _finish(draft, None if draft.number in repeated else key.get(draft.number))
        for draft in drafts
        if draft.lines or draft.options
    ]


def _split_exams(lines: list[tuple[int, str]]) -> Iterator[list[tuple[int, str]]]:
    """A file may have several exams, each with its answers at the end."""
    start = 0
    for index, (_, text) in enumerate(lines):
        plain = without_tags(text)
        if index < start or not (_key_heading.match(plain) or _inline_key.match(plain)):
            continue
        following = next((i for i in range(index + 1, len(lines)) if _begins_exam(lines, i)), None)
        if following and _split_off_key(lines[start:following])[1]:
            yield lines[start:following]
            start = following
    yield lines[start:]


def _begins_exam(lines: list[tuple[int, str]], index: int) -> bool:
    """Question 1, with options. In a list of answers or solutions there are none."""
    text = without_emphasis(lines[index][1])
    match = _named_start.match(text) or _plain_start.match(text)
    if not match or match[1] != "1" or not text[match.end() :].strip():
        return False
    letters = [
        found[2]
        for _, line in lines[index : index + 12]
        for found in _option.finditer(without_emphasis(line))
    ]
    return letters[:3] == ["A", "B", "C"]


def _split_off_key(
    lines: list[tuple[int, str]],
) -> tuple[list[tuple[int, str]], list[tuple[int, str]]]:
    """The answers at the end begin at the last such heading that has a list of answers below it."""
    for index in range(len(lines) - 1, -1, -1):
        page, line = lines[index]
        text = without_tags(line)
        # "Đáp án: 1.B 2.C 3.A", all in one line.
        if (found := _inline_key.match(text)) and len(_read_key([found[1]])) >= 2:
            return lines[:index], [(page, found[1]), *lines[index + 1 :]]
        # "Đáp án: B" is the answer to one question.
        if not _key_heading.match(text) or re.search(r":\s*\S|\b[A-F]\W*$", text):
            continue
        rest = lines[index + 1 :]
        key = _read_key([line for _, line in rest])
        starts = [
            m
            for line in (without_emphasis(line) for _, line in lines[:index])
            if (m := _named_start.match(line) or _plain_start.match(line))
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
            number = int(one[1])
            if rest := plain[one.end() :].strip():
                for each, answer in _numbered_in_a_row(number, rest):
                    key.setdefault(each, answer)
    return key


def _numbered_in_a_row(number: int, rest: str) -> Iterator[tuple[int, str]]:
    """ "12   2) 45   3) 7" after "1)": several answers in one line, whose numbers count on."""
    while following := re.search(rf"(?<=\S)(?:\s*[;|]\s*|\s+){number + 1}\s*[.):]\s+(?=\S)", rest):
        yield number, rest[: following.start()].rstrip(" ;,")
        number, rest = number + 1, rest[following.end() :]
    yield number, rest


def _key_table(text: str) -> Iterator[tuple[int, str]]:
    rows = [
        [without_tags(cell).strip() for cell in re.split(r"(?<!\\)\|", row.strip()[1:-1])]
        for row in text.split("\n")
        # The rule below a header holds no answers.
        if not re.fullmatch(r"[|\s:-]+", row)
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
    drafts: list[_Draft] = []
    current: _Draft | None = None
    between: list[str] = []
    """Text between two parts, such as a passage that the next questions are about."""
    starts = _starts(lines)
    is_between = False
    each: float | None = None
    """The points of every question in this part."""
    last_of_part: int | None = None

    for index, (page, text) in enumerate(lines):
        plain = without_tags(text).strip()
        start = starts.get(index)
        flat = without_emphasis(text)
        caption = _named_start.match(flat)
        if (
            caption
            and drafts
            and drafts[-1].number == int(caption[1])
            and not flat[caption.end() :].strip()
        ):
            # "Question 20" below a drawing.
            continue
        if start:
            if found := _each_score.search(without_tags(" ".join(between))):
                each = float((found[1] or found[2]).replace(",", "."))
            if last_of_part and start.number > last_of_part:
                each = last_of_part = None
            score = start.score if start.score is not None else each
            if current and start.number == 1 and page > current.page and len(current.options) >= 2:
                # Between the exams of one file, there is the heading of the next one.
                _cut_off(current, page)
            current = _Draft(number=start.number, score=score, page=page)
            drafts.append(current)
            if len(" ".join(between[1:])) >= 150:
                current.lines.extend(between[1:])
                current.placed.extend((page, line) for line in between[1:])
            between, is_between = [], False
            text = cut(text, start.end)
            if not without_tags(text).strip():
                continue
        elif begins_part(plain) or is_heading(text):
            # The first entry is the heading, which is not part of a passage.
            is_between = True
            between = [plain]
            if (numbers := _range.match(plain)) or _section.match(plain):
                each, last_of_part = None, int(numbers[1]) if numbers else None
            continue
        elif current is None or ends_paper(plain):
            # What follows, such as a note to the examiner, belongs to no question.
            current, between, is_between = None, [], False
            continue
        elif is_between or (current.options and _instruction.match(plain)):
            is_between = True
            between.extend([text] if between else ["", text])
            continue
        current.placed.append((page, text))
        _add_line(current, text)
    if drafts:
        _end(drafts[-1])
    return drafts


def _end(last: _Draft) -> None:
    """After the last question, some documents have pages about something else."""
    texts = [text for page, text in last.placed if page > last.page]
    asked = " ".join(text for page, text in last.placed if page == last.page)
    if len(texts) > 8 and (len(last.options) >= 2 or "?" in asked):
        _cut_off(last, last.page + 1)


def _cut_off(draft: _Draft, page: int) -> None:
    """Takes back what was added to a question from that page on."""
    rest = _Draft(number=draft.number, score=draft.score, page=draft.page)
    for on_page, text in draft.placed:
        if on_page < page:
            _add_line(rest, text)
    draft.lines, draft.options, draft.marked = rest.lines, rest.options, rest.marked
    draft.answer, draft.explanation = rest.answer, rest.explanation


def _start(match: re.Match[str]) -> _Start:
    score = float(match[2].replace(",", ".")) if match[2] else None
    return _Start(number=int(match[1]), score=score, end=match.end())


def _starts(lines: list[tuple[int, str]]) -> dict[int, _Start]:
    """The lines where questions begin, in the style of numbers that the document uses for them."""
    is_named = _longest_run(_named_start, lines) >= _longest_run(_plain_start, lines)
    return _named_starts(lines) if is_named else _plain_starts(lines)


def _named_starts(lines: list[tuple[int, str]]) -> dict[int, _Start]:
    return {
        i: _start(match)
        for i, (_, text) in enumerate(lines)
        if (match := _named_start.match(without_emphasis(text)))
    }


def _plain_starts(lines: list[tuple[int, str]]) -> dict[int, _Start]:
    """
    "3. " can also begin an item of a list, or be left over from "= 3.", so the numbers of the questions
    are those that count on for longest. Text recognition loses some, so there may be small gaps.
    """
    found = [
        (index, _start(match))
        for index, (_, text) in enumerate(lines)
        if (match := _plain_start.match(without_emphasis(text)))
    ]
    # The questions begin after the rules for those who take the exam.
    first = _end_of_rules(lines, [(index, start.number) for index, start in found])
    found = [(index, start) for index, start in found if index >= first]
    best: list[tuple[float, int | None]] = []
    for position, (_, start) in enumerate(found):
        # A document may begin with any question, but rather with the first.
        score, previous = (1.0 if start.number == 1 else 0.6 if start.number < 60 else 0.0), None
        for before in range(max(0, position - 40), position):
            step = start.number - found[before][1].number
            if start.number == 1:
                # The next part, whose numbers begin again.
                gain = 0.9
            elif 1 <= step <= MAX_GAP:
                gain = 1.0 - 0.3 * (step - 1)
            else:
                continue
            if best[before][0] + gain > score:
                score, previous = best[before][0] + gain, before
        best.append((score, previous))
    if not found:
        return {}
    chosen: list[int] = []
    at: int | None = max(range(len(found)), key=lambda position: best[position][0])
    while at is not None:
        chosen.append(at)
        at = best[at][1]
    starts = {found[position][0]: found[position][1] for position in reversed(chosen)}
    for (upper, one), (lower, other) in itertools.pairwise(list(starts.items())):
        _find_missing(lines, starts, (upper, one.number), (lower, other.number))
    return starts


def _find_missing(
    lines: list[tuple[int, str]],
    starts: dict[int, _Start],
    before: tuple[int, int],
    after: tuple[int, int],
) -> None:
    """Between questions 1 and 3, a line that begins with "?." or "Z." is question 2."""
    missing = after[1] - before[1] - 1
    if missing <= 0:
        return
    between = {index: without_emphasis(lines[index][1]) for index in range(before[0] + 1, after[0])}
    unread = [
        (index, match.end())
        for index, text in between.items()
        if (match := re.match(rf"{_TAGS}[^\s|!]{{1,3}}?[.,)]{{1,3}}{_TAGS}\s+(?=[\"“(]?\w)", text))
        and not _option.match(text)
        and not _plain_start.match(text)
        and not re.match(r"\(?[a-z][.)]|[-–•]", text)
    ]
    if len(unread) == missing:
        for number, (index, end) in enumerate(unread, before[1] + 1):
            starts[index] = _Start(number=number, score=None, end=end)


def _end_of_rules(lines: list[tuple[int, str]], numbers: list[tuple[int, int]]) -> int:
    """The line where the questions can begin, after "Instructions" with numbers of their own."""
    heading = next(
        (i for i, (_, text) in enumerate(lines) if RULES_HEADING.match(without_tags(text))), None
    )
    if heading is None or any(index < heading for index, _ in numbers):
        return 0
    # Each list begins with 1. The questions are the last list, or the longest.
    begins = [index for index, number in numbers if number == 1]
    if len(begins) < 2:
        return 0
    lists = [
        (sum(begin <= index < end for index, _ in numbers), begin)
        for begin, end in itertools.pairwise([*begins, len(lines)])
    ]
    # What follows the rules, unless it is a second short list of them.
    return max(lists[1:])[1]


def _longest_run(start: re.Pattern[str], lines: list[tuple[int, str]]) -> int:
    """How far the numbers count on, one by one. The style that gets further is that of the questions."""
    best = run = last = 0
    for _, text in lines:
        # A number with nothing behind it may be the name of a drawing.
        flat = without_emphasis(text)
        if (found := start.match(flat)) and flat[found.end() :].strip():
            number = int(found[1])
            run = run + 1 if number == last + 1 else 1 if number != last else run
            last = number
            best = max(best, run)
    return best


def begins_answers(plain: str) -> bool:
    """The heading of the list of answers at the end, or that list itself in one line."""
    if (found := _inline_key.match(plain)) and len(_read_key([found[1]])) >= 2:
        return True
    # "Đáp án: B" is the answer to one question.
    return _key_heading.match(plain) is not None and not re.search(r":\s*\S|\b[A-F]\W*$", plain)


def ends_paper(plain: str) -> bool:
    """The line that says there are no more questions."""
    return _the_end.match(plain) is not None


def question_starts(texts: list[str]) -> dict[int, int]:
    """The lines where questions begin, each with its number. A caption under a drawing is not one."""
    found: dict[int, int] = {}
    previous = None
    for index, start in sorted(_starts([(0, text) for text in texts]).items()):
        rest = without_emphasis(texts[index])[start.end :]
        if start.number != previous or without_tags(rest).strip():
            found[index] = previous = start.number
    return found


def begins_part(plain: str) -> bool:
    """ "Phần II" or "Questions 11 to 20"."""
    return bool(_section.match(plain) or _range.match(plain))


def is_heading(text: str) -> bool:
    """A short underlined line, such as "Geometry"."""
    return re.fullmatch(r"\s*<u>[^<>\d?.:]{3,40}</u>\s*", without_emphasis(text)) is not None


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
    flat = without_emphasis(text)
    if flat.startswith("![](") or (flat.startswith("|") and not draft.options):
        draft.lines.append(text)
        return

    # "A 4   B. 5"
    if re.search(r"\sB\s*[.)]", flat):
        unmarked = r"^(\s*)A(?:\s+(?=[^\s.)])|(?=\d))"
        changed = re.sub(unmarked, r"\1A. ", flat)
        if changed != flat:
            marked = re.sub(unmarked, r"\1A. ", text)
            text, flat = (marked if without_emphasis(marked) == changed else changed), changed
    # Options have to come in order, so "vitamin A. Sau" in the middle of a text is not one.
    begins: list[re.Match[str]] = []
    for match in _option.finditer(flat):
        if ord(match[2]) - ord("A") == len(draft.options) + len(begins):
            begins.append(match)
    # One letter in the middle of a line is more likely a name: "Cho tam giác vuông tại A. Tính".
    if len(begins) == 1 and not draft.options and flat[: begins[0].start()].strip():
        begins = []
    before = cut(text, 0, begins[0].start()) if begins else text
    if before.strip():
        if draft.options:
            draft.options[-1] += f"\n{before.strip()}"
        else:
            draft.lines.append(before.strip())
    for index, match in enumerate(begins):
        end = begins[index + 1].start() if index + 1 < len(begins) else len(flat)
        content = cut(text, match.end(), end).strip()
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
