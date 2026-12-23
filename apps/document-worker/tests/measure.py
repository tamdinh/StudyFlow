"""
Measures how well exams are read: `python tests/measure.py <folder> [--show]`.

Beside each file, such as `exam.jpg`, the folder has `exam.jpg.json`: what a person finds in it, as a list of
{"number": 1, "prompt": "...", "options": ["..."], "answer": "B" or null}. Real exams belong to someone, so
keep them outside of the repository. Uses the rules, not OpenAI.
"""

import argparse
import difflib
import json
import re
import sys
import tempfile
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent.parent / "src"))

from document_worker.errors import ImportFailure
from document_worker.rules import find_questions
from document_worker.sandbox import read_document

KINDS = {".pdf": "pdf", ".docx": "docx", ".png": "png", ".jpg": "jpeg", ".jpeg": "jpeg"}


@dataclass
class Score:
    questions: int = 0
    found: int = 0
    prompts: float = 0
    """The sum of how alike the prompts are, each from 0 to 1."""
    options: int = 0
    right_options: int = 0
    answers: int = 0
    right_answers: int = 0
    wrong_answers: int = 0
    """The worst kind of mistake: one that looks like an answer."""
    differences: list[str] = field(default_factory=list)

    def __str__(self) -> str:
        return (
            f"questions {self.found}/{self.questions}, prompts {self.prompts / max(1, self.questions):.0%}, "
            f"options {self.right_options}/{self.options}, answers {self.right_answers}/{self.answers}, "
            f"wrong answers {self.wrong_answers}"
        )


def plain(text: str) -> str:
    """Without what does not matter: spaces, dotted lines, markup, and how a fraction is written."""
    text = re.sub(r"<[^>]+>|\\frac|!\[\]\([^)]*\)|[{}$/]", "", text)
    return re.sub(r"[\s.…_—]+", "", text).lower()


def measure(file: Path) -> Score:
    expected = json.loads(file.with_name(f"{file.name}.json").read_text(encoding="utf-8"))
    score = Score()
    try:
        with tempfile.TemporaryDirectory() as folder:
            document = read_document(KINDS[file.suffix.lower()], file.resolve(), Path(folder))
        found = {question.data.number: question.data for question in find_questions(document)}
    except ImportFailure as failure:
        score.differences.append(failure.code)
        found = {}
    for question in expected:
        data = found.get(str(question["number"]))
        score.questions += 1
        score.found += data is not None
        prompt = data.prompt if data else ""
        alike = difflib.SequenceMatcher(
            None, plain(question["prompt"]), plain(prompt), autojunk=False
        ).ratio()
        score.prompts += alike
        if alike < 0.99:
            score.differences.append(f"{question['number']}: {question['prompt']!r} is read as {prompt!r}")
        for index, option in enumerate(question["options"]):
            read = data.options[index] if data and index < len(data.options) else ""
            score.options += 1
            if plain(read) == plain(option):
                score.right_options += 1
            else:
                score.differences.append(f"{question['number']}: {option!r} is read as {read!r}")
        answers = data.answers if data else []
        if question["answer"]:
            score.answers += 1
            score.right_answers += answers == [question["answer"]]
        score.wrong_answers += bool(answers) and answers != [question["answer"]]
    return score


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("folder", type=Path)
    parser.add_argument("--show", action="store_true", help="also list what differs")
    options = parser.parse_args()
    files = sorted(
        file for file in options.folder.iterdir() if file.with_name(f"{file.name}.json").exists()
    )
    with ThreadPoolExecutor(2) as pool:
        for file, score in zip(files, pool.map(measure, files), strict=True):
            print(f"{file.name}: {score}")
            if options.show:
                print("".join(f"  {line}\n" for line in score.differences), end="")


if __name__ == "__main__":
    main()
