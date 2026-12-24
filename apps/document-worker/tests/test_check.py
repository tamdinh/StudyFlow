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
from document_worker.settings import AiChoice, AiSettings, choose_ai, read_settings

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


AI_VARIABLES = (
    "AI_PROVIDER",
    "AI_MODEL",
    "AI_BASE_URL",
    "AI_API_KEY",
    "OPENAI_API_KEY",
    "OPENAI_MODEL",
    "ANTHROPIC_API_KEY",
    "GEMINI_API_KEY",
    "OPENROUTER_API_KEY",
)


@pytest.fixture
def environment(monkeypatch):
    for name in ("R2_ENDPOINT", "R2_BUCKET", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY", *AI_VARIABLES):
        monkeypatch.setenv(name, "")
    monkeypatch.setenv("DATABASE_URL", "postgresql://x")
    return monkeypatch


def test_settings(environment):
    assert read_settings().storage is None
    assert read_settings().ai is None
    environment.setenv("R2_BUCKET", "studyflow")
    with pytest.raises(SystemExit, match="R2_ENDPOINT, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY"):
        read_settings()


@pytest.mark.parametrize(
    ("variables", "expected"),
    [
        # As servers were set up before there was a choice.
        ({"OPENAI_API_KEY": "o"}, AiSettings("openai", "o", "gpt-6.1-terra")),
        ({"OPENAI_API_KEY": "o", "OPENAI_MODEL": "gpt-6-luna"}, AiSettings("openai", "o", "gpt-6-luna")),
        # A key alone does not choose another provider.
        ({"ANTHROPIC_API_KEY": "a"}, None),
        (
            {
                "AI_PROVIDER": "Anthropic",
                "ANTHROPIC_API_KEY": "a",
                "OPENAI_API_KEY": "o",
                "OPENAI_MODEL": "x",
            },
            AiSettings("anthropic", "a", "claude-opus-5-6"),
        ),
        ({"AI_PROVIDER": "gemini", "GEMINI_API_KEY": "g"}, AiSettings("gemini", "g", "gemini-4-hydrogen")),
        (
            {"AI_PROVIDER": "openrouter", "OPENROUTER_API_KEY": "r", "AI_MODEL": "vendor/model"},
            AiSettings("openrouter", "r", "vendor/model"),
        ),
        (
            {"AI_PROVIDER": "compatible", "AI_BASE_URL": "http://ollama:11434/v1", "AI_MODEL": "m"},
            AiSettings("compatible", "none", "m", "http://ollama:11434/v1"),
        ),
    ],
)
def test_the_ai_that_is_chosen(environment, variables, expected):
    for name, value in variables.items():
        environment.setenv(name, value)
    assert read_settings().ai == expected


@pytest.mark.parametrize(
    ("variables", "message"),
    [
        ({"AI_PROVIDER": "claude"}, "AI_PROVIDER has to be one of"),
        ({"AI_PROVIDER": "gemini", "OPENAI_API_KEY": "o"}, "GEMINI_API_KEY is missing"),
        ({"AI_PROVIDER": "openrouter", "OPENROUTER_API_KEY": "r"}, "AI_MODEL is missing"),
        ({"AI_PROVIDER": "compatible", "AI_MODEL": "m"}, "AI_BASE_URL is missing"),
    ],
)
def test_half_an_ai_setup_stops_the_worker(environment, variables, message):
    for name, value in variables.items():
        environment.setenv(name, value)
    with pytest.raises(SystemExit, match=message):
        read_settings()


def test_the_admin_page_wins_over_the_environment():
    environment = AiSettings("openai", "o", "gpt-6.1-terra")
    assert choose_ai(None, environment) == environment
    assert choose_ai(AiChoice("none"), environment) is None
    assert choose_ai(AiChoice("anthropic", "m", None, "a"), environment) == AiSettings(
        "anthropic", "a", "m"
    )
    server = AiChoice("compatible", "m", "http://ollama:11434/v1")
    assert choose_ai(server, None) == AiSettings("compatible", "none", "m", "http://ollama:11434/v1")
    # The key is gone from Vault.
    with pytest.raises(ValueError, match="GEMINI_API_KEY is missing"):
        choose_ai(AiChoice("gemini", "m"), environment)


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


def _page(*texts):
    lines = [
        Line(text=text, region=Region(x=0.1, y=index / 20, width=0.5, height=0.04))
        for index, text in enumerate(texts)
    ]
    return Document(pages=[Page(number=1, lines=lines)], pictures={})


def _placed(document, prompt, number=None):
    """The first and the last line in the frame of a question."""
    data = ExtractedQuestion(number=number, type="short_answer", prompt=prompt)
    found = FoundQuestion(data=data, page=1)
    judge(found, document, by_model=False)
    return round(found.region.y * 20), round((found.region.y + found.region.height - 0.04) * 20)


TWINS = (
    "1. How many squares are there in the grid below?",
    "![](picture-1)",
    "Question 1",
    "2. How many squares are there in the figure below?",
    "![](picture-2)",
    "Question 2",
    "<u>Fractions</u>",
)


@pytest.mark.parametrize("numbered", [True, False])
def test_a_question_worded_like_its_neighbour_keeps_to_itself(numbered):
    document = _page(*TWINS)
    first = _placed(document, "How many squares are there in the grid below?", "1" if numbered else None)
    second = _placed(document, "How many squares are there in the figure below?", "2" if numbered else None)
    # Found by its number, a question has its drawing and the caption; by its words, only those.
    assert (first, second) == (((0, 2), (3, 5)) if numbered else ((0, 0), (3, 3)))


def test_questions_that_differ_only_in_their_formulas():
    document = _page("1. Find the value of $2+3$.", "2. Find the value of $4+5$.")
    assert _placed(document, "Find the value of $2+3$.", "1") == (0, 0)
    assert _placed(document, "Find the value of $4+5$.", "2") == (1, 1)


def test_the_frame_keeps_the_pictures_of_options_but_not_what_follows():
    document = _page(
        "7. Which card is it?", "(A) ![](picture-1)", "(B) ![](picture-2)", "~ The last page ~"
    )
    assert _placed(document, "Which card is it?", "7") == (0, 2)


def test_a_number_that_belongs_to_another_question_is_not_trusted():
    document = _page("1. Name the capital of France.", "2. What colour is a ripe banana?")
    assert _placed(document, "What colour is a ripe banana?", "1") == (1, 1)


def test_the_frame_stops_before_the_list_of_answers():
    document = _page("Câu 9. Số nào chẵn?", "ĐÁP ÁN", "| Câu | 9 |\n| Đáp án | B |")
    assert _placed(document, "Số nào chẵn?", "9") == (0, 0)
