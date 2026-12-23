"""
Finds what a document says about the exam as a whole: its title, subject, grade, time and instructions.
Only what is printed counts. A field that the document leaves open stays None, for a person to fill in.
"""

import itertools
import re

from .model import Document, ExtractedExam
from .rules import RULES_HEADING, begins_part, is_heading, text_before_questions
from .words import without_tags, words_of

MAX_TITLE = 200
MAX_INSTRUCTIONS = 5000
MAX_MINUTES = 1440

_title = re.compile(
    r"(?i)\b(đề\s+(thi|kiểm\s+tra|khảo\s+sát|ôn|luyện|cương|số)|(bài|phiếu)\s+(thi|kiểm\s+tra|khảo\s+sát|"
    r"ôn|bài\s+tập)|kiểm\s+tra|k[ìỳ]\s+thi|cuộc\s+thi|exam(ination)?|test|quiz|contest|competition|"
    r"olympi(ad|c)s?|challenge|worksheet|championship)\b"
)
_goes_on = re.compile(
    r"(?i)^\W*((năm\s+học|school\s+year)\b.{0,20}\d{4}|((final|first|second)\s+)?round\b|vòng\b)"
)
_stated_subject = re.compile(
    r"(?i)\b(?:môn(?:\s+(?:thi|học))?|subject)\s*[:.]?\s*([^\W\d_]+(?:\s+[^\W\d_]+){0,3})"
)
_subject_before_grade = re.compile(r"(?i)\b(toán|tiếng\s+anh|khoa\s+học)\s*[-–,:]?\s*(?:lớp|khối)\s*\d")
_subjects = {
    "toán": ("toán", "toán học", "math", "maths", "mathematics", "mathematical"),
    "tiếng anh": ("tiếng anh", "anh", "anh văn", "english"),
    "khoa học": ("khoa học", "science"),
}
_grade = re.compile(
    r"(?i)(?<!vào )\b(?:lớp|khối|grades?|years?|primary)\s*:?\s*(1[0-2]|[1-9])(?!\d)(?:[A-Za-z]\d?\b)?"
    r"(\s*(?:[-–,&/]|and|to|và|đến)\s*(?:(?:lớp|khối|grade|year|primary)\s*)?\d{1,2}(?!\d))?"
)
_about_time = re.compile(r"(?i)\b(thời\s+(gian|lượng)|time|duration|làm\s+bài\s+trong|you\s+have)\b")
_hours = re.compile(
    r"(?i)\b(\d{1,2})\s*(?:giờ|tiếng|hours?|hrs?)\b(?:\s*(?:and\s+)?(\d{1,2})\s*(?:phút|min))?"
)
_minutes = re.compile(r"(?i)\b(\d{1,4})\s*(?:phút|minutes?|mins?)\b")


def find_exam(document: Document) -> ExtractedExam:
    lines = [
        plain
        for line in text_before_questions(document)
        if not is_heading(line)
        # The heading is often a table: the school on the left, the exam on the right.
        for part in re.split(r"(?<!\\)\||\n", line)
        if not part.startswith("![") and (plain := " ".join(without_tags(part).replace("\0", "").split()))
    ]
    title = _find_title(lines)
    return ExtractedExam(
        title=title,
        subject=_find_subject(lines, title),
        grade=_find_grade(lines),
        duration_minutes=_find_minutes(lines),
        instructions=_find_instructions(lines),
    )


def _find_title(lines: list[str]) -> str | None:
    for index, line in enumerate(lines):
        # Sentences about the exam, such as "This test has 20 questions.", are not its name.
        if len(line) > 120 or line.endswith((".", ";", ",")) or _about_time.search(line):
            continue
        if RULES_HEADING.match(line):
            return None
        if _title.search(line) and len(words_of(line)) >= 2:
            following = lines[index + 1] if index + 1 < len(lines) else ""
            whole = f"{line} {following}" if _goes_on.match(following) else line
            return whole[:MAX_TITLE].strip()
    return None


def _find_subject(lines: list[str], title: str | None) -> str | None:
    for line in lines:
        if found := _stated_subject.search(line) or _subject_before_grade.search(line):
            # "Môn: Toán Lớp 4"
            name = re.split(r"(?i)\s+(?:lớp|khối|thời|năm|đề|grade|time)\b", found[1])[0].strip()
            if name:
                return name
    named = {
        subject
        for subject, names in _subjects.items()
        for name in names
        # "Anh" alone is also a person.
        if len(name) > 3 and re.search(rf"(?i)\b{name}\b", title or "")
    }
    return named.pop().capitalize() if len(named) == 1 else None


def subject_name(stated: str | None) -> str | None:
    """The name of a subject in our database, in lower case, for the way a document writes it."""
    name = " ".join((stated or "").lower().split())
    return next((subject for subject, names in _subjects.items() if name in names), name or None)


def _find_grade(lines: list[str]) -> int | None:
    found = [match for line in lines for match in _grade.finditer(line)]
    grades = {int(match[1]) for match in found}
    # An exam for "grades 3 and 4" has none of its own.
    return grades.pop() if len(grades) == 1 and not any(match[2] for match in found) else None


def _find_minutes(lines: list[str]) -> int | None:
    found: set[int] = set()
    for line in lines:
        if not _about_time.search(line):
            continue
        if hours := _hours.search(line):
            found.add(int(hours[1]) * 60 + int(hours[2] or 0))
        elif minutes := _minutes.search(line):
            found.add(int(minutes[1]))
    return found.pop() if len(found) == 1 and 1 <= min(found) <= MAX_MINUTES else None


def _find_instructions(lines: list[str]) -> str | None:
    start = next((index for index, line in enumerate(lines) if RULES_HEADING.match(line)), None)
    if start is None:
        return None
    rules = itertools.takewhile(lambda line: not begins_part(line), lines[start + 1 :])
    return "\n".join(rules)[:MAX_INSTRUCTIONS].strip() or None


def only_stated(exam: ExtractedExam, document: Document) -> ExtractedExam:
    """Drops what a language model says about the exam, but the document does not."""
    words = words_of("\n".join(line.text for page in document.pages for line in page.lines))
    known = set(words)

    def text(value: str | None, limit: int) -> str | None:
        # What is said about the exam is plain text, whatever the model saw in print.
        plain = without_tags(value or "")
        wanted = words_of(plain)
        return plain[:limit].strip() if wanted and known.issuperset(wanted) else None

    grade, minutes = exam.grade, exam.duration_minutes
    # "4A" is a class of grade 4.
    has_grade = grade is not None and any(re.fullmatch(rf"{grade}[a-z]?\d?", word) for word in known)
    has_minutes = minutes is not None and (
        str(minutes) in known
        or (str(minutes // 60) in known and (minutes % 60 == 0 or str(minutes % 60) in known))
    )
    title = " ".join(without_tags(exam.title or "").split())
    return ExtractedExam(
        title=text(title, MAX_TITLE),
        subject=text(exam.subject, 80),
        grade=grade if has_grade and grade and 1 <= grade <= 12 else None,
        duration_minutes=minutes if has_minutes and minutes and minutes <= MAX_MINUTES else None,
        instructions=text(exam.instructions, MAX_INSTRUCTIONS),
    )
