import json
from pathlib import Path

import pytest
from pydantic import TypeAdapter

from document_worker.check import judge, locate
from document_worker.model import (
    Document,
    ExtractedExam,
    ExtractedQuestion,
    FoundQuestion,
    Line,
    Page,
    Region,
)
from document_worker.settings import read_settings

EXAMPLES = Path(__file__).parents[3] / "packages/question-schema/src"


def test_the_web_application_reads_the_same_shape():
    """The other half is in `packages/question-schema/src/extracted.test.ts`."""
    example = json.loads((EXAMPLES / "extracted.example.json").read_text(encoding="utf-8"))
    questions = TypeAdapter(list[ExtractedQuestion]).validate_python(example, strict=True)
    # Equal both ways, so neither side has a field that the other lacks.
    assert [question.model_dump() for question in questions] == example

    example = json.loads((EXAMPLES / "extracted-exam.example.json").read_text(encoding="utf-8"))
    fields = {
        ("duration_minutes" if name == "durationMinutes" else name): example[name] for name in example
    }
    assert ExtractedExam(**fields).model_dump(by_alias=True) == example


@pytest.mark.parametrize(
    ("prompt", "warnings"),
    [
        ("Quan sát hình vẽ rồi trả lời.", ["missingPicture"]),
        ("Quan sát hình vẽ rồi trả lời.\n![](picture-1)", []),
        ("Tính [?] rồi rút gọn.", ["unreadablePart"]),
        ("Vẽ hình vuông cạnh 3 cm.", []),
    ],
)
def test_warnings(prompt, warnings):
    found = FoundQuestion(data=ExtractedQuestion(type="essay", prompt=prompt), page=1)
    judge(found, Document(pages=[Page(number=1, lines=[])], pictures={}), by_model=False)
    assert found.warnings == warnings


def test_settings(monkeypatch):
    for name in ("R2_ENDPOINT", "R2_BUCKET", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY", "OPENAI_API_KEY"):
        monkeypatch.setenv(name, "")
    monkeypatch.setenv("DATABASE_URL", "postgresql://x")
    assert read_settings().storage is None
    assert read_settings().openai_api_key is None
    monkeypatch.setenv("R2_BUCKET", "studyflow")
    with pytest.raises(SystemExit, match="R2_ENDPOINT, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY"):
        read_settings()


def test_finds_the_options_that_stand_on_their_own_lines():
    texts = ["Câu 1. Ai đọc nhiều nhất?", "A. Lan", "B. Minh", "C. Hoa", "Câu 2. Tính 3 + 4."]
    lines = [
        Line(text=text, region=Region(x=0.1, y=index / 10, width=0.5, height=0.05))
        for index, text in enumerate(texts)
    ]
    region, share = locate(["Ai đọc nhiều nhất?", "Lan", "Minh", "Hoa"], lines)
    assert share == 1
    assert region is not None
    assert (region.y, region.height) == (0, pytest.approx(0.35))
