import json

import pytest
from conftest import FIXTURES
from fake_openai import answer, fake_openai

from document_worker.errors import ImportFailure, TemporaryFailure
from document_worker.model import Document, ExtractedExam, Line, Page
from document_worker.pipeline import analyse, read_answers
from document_worker.providers import create_model
from document_worker.settings import AiSettings


def question(**changes):
    return {
        "number": "1",
        "page": 1,
        "type": "single_choice",
        "prompt": "",
        "options": [],
        "left": [],
        "right": [],
        "unit": "",
        "answers": [],
        "answer_quote": None,
        "explanation": None,
        "score": None,
        "questions": [],
        **changes,
    }


def analyse_with(document, folder, questions, status=200, **changes):
    body = questions if isinstance(questions, dict) else answer(questions, **changes)
    with fake_openai(status, body) as (address, requests):
        model = create_model(AiSettings("openai", "test", "test-model", address), max_retries=0)
        found, about = analyse(document, folder, model)
        # Checked here for every test: nothing about the exam comes from nowhere.
        assert "exam" in changes or about == ExtractedExam()
        return (found, about) if "exam" in changes else (found, requests)


def pages(*texts: str) -> Document:
    return Document(
        pages=[
            Page(number=number, lines=[Line(text=line) for line in text.split("\n")])
            for number, text in enumerate(texts, start=1)
        ],
        pictures={},
    )


EXAM = pages("Câu 1. Số nào chẵn?\nA. 3\nB. 4\nC. 5", "Đáp án\n| Câu | 1 | 2 |\n| Đáp án | B | C |")
FIRST = {"prompt": "Số nào chẵn?", "options": ["3", "4", "5"]}


def test_what_openai_receives_and_what_is_made_of_it(read, tmp_path):
    document = read("pdf", FIXTURES / "exam.pdf")
    questions = [
        question(
            type="single_choice",
            prompt="Hình tam giác dưới đây có diện tích là bao nhiêu?\n![](picture-1)",
            options=["$12\\,cm^2$", "$24\\,cm^2$", "$10\\,cm^2$"],
            answers=["A"],
            answer_quote="| Câu | 1 | 2 | 3 | 4 |\n| Đáp án | B | A | C | B |",
            score=1.5,
        )
    ]
    (found,), (request,) = analyse_with(document, tmp_path / "work", questions)

    assert request["model"] == "test-model"
    assert request["store"] is False
    assert request["text"]["format"]["type"] == "json_schema" and request["text"]["format"]["strict"]
    kinds = [part["type"] for part in request["input"][0]["content"]]
    assert kinds == ["input_text", "input_image"] * 2
    assert request["input"][0]["content"][1]["image_url"].startswith("data:image/jpeg;base64,/9j/")

    assert found.data.answers == ["A"] and found.data.score == 1.5
    assert found.confidence > 0.9
    assert found.warnings == ["checkFormulas"]
    assert found.region and 0.2 < found.region.y < 0.5


@pytest.mark.parametrize(
    ("answers", "quote", "is_kept"),
    [
        (["B"], "| Đáp án | B | C |", True),
        # Made up, without a source, or with a source that is not in the document.
        (["B"], None, False),
        (["B"], "Câu 1: B", False),
        (["A"], "Vì 3 là số chẵn", False),
        # The option itself is no source, because nothing marks it.
        (["B"], "B. 4", False),
        (["B"], "4", False),
        # The line does not say this.
        (["A"], "| Đáp án | B | C |", False),
        (["Z"], "| Đáp án | B | C |", False),
    ],
)  # fmt: skip
def test_an_answer_needs_a_source_in_the_document(tmp_path, answers, quote, is_kept):
    (found,), _ = analyse_with(EXAM, tmp_path, [question(**FIRST, answers=answers, answer_quote=quote)])
    assert found.data.answers == (answers if is_kept else [])
    assert ("answerUnverified" in found.warnings) is not is_kept


def test_a_marked_option_is_a_source(tmp_path):
    document = pages("Câu 1. Số nào chẵn?\nA. 3\n<u>B</u>. 4\nC. 5")
    (found,), _ = analyse_with(document, tmp_path, [question(**FIRST, answers=["B"], answer_quote="B. 4")])
    assert found.data.answers == ["B"]
    (other,), _ = analyse_with(document, tmp_path, [question(**FIRST, answers=["A"], answer_quote="A. 3")])
    assert other.data.answers == []


def test_wording_that_is_not_in_the_document_lowers_the_confidence(tmp_path):
    changed = question(prompt="Trong các số dưới đây, hãy tìm số chia hết cho hai", options=["3", "4", "5"])
    (found,), _ = analyse_with(EXAM, tmp_path, [changed])
    assert found.confidence < 0.7 and "textDiffers" in found.warnings


def test_parts_of_a_passage_are_checked_too(tmp_path):
    document = pages("Lan has a cat.\na) Lan has a dog.\nb) Lan has a pet.\nKey: a) false b) true")
    parts = [
        {**question(type="true_false", prompt="Lan has a dog.", answers=["false"], answer_quote=quote)}
        for quote in ("a) false", "Lan has a cat.")
    ]
    for part in parts:
        for name in ("number", "page", "questions"):
            del part[name]
    (found,), _ = analyse_with(
        document, tmp_path, [question(type="reading", prompt="Lan has a cat.", questions=parts)]
    )
    assert [part.answers for part in found.data.questions] == [["false"], []]


def test_what_the_model_says_about_the_exam_has_to_be_in_the_document(tmp_path):
    document = pages("ĐỀ THI THỬ\nToán, lớp 4A. Thời gian: 1 giờ 30 phút\nCâu 1. Số nào chẵn?")
    stated = {"title": "Đề thi thử", "subject": "Toán", "grade": 4, "duration_minutes": 90}
    invented = {"title": "Đề thi học kỳ I", "subject": "Khoa học", "grade": 5, "duration_minutes": 45}
    invented["instructions"] = "Không được dùng máy tính."
    questions = [question(prompt="Số nào chẵn?")]
    _, about = analyse_with(document, tmp_path, questions, exam=stated)
    assert about == ExtractedExam(**stated)
    _, about = analyse_with(document, tmp_path, questions, exam=invented)
    assert about == ExtractedExam()


def test_failures(tmp_path):
    def failure(kind, *args, **options):
        with pytest.raises(kind) as caught:
            analyse_with(EXAM, tmp_path, *args, **options)
        return getattr(caught.value, "code", None)

    def error(code):
        return {"error": {"message": "no", "type": "x", "code": code, "param": None}}

    assert failure(ImportFailure, []) == "noQuestions"
    assert failure(ImportFailure, error("invalid_api_key"), status=401) == "aiSetup"
    assert failure(ImportFailure, error("model_not_found"), status=404) == "aiSetup"
    assert failure(ImportFailure, error("insufficient_quota"), status=429) == "aiQuota"
    failure(TemporaryFailure, error("rate_limit_exceeded"), status=429)
    failure(TemporaryFailure, error("server_error"), status=500)
    refusal = answer([])
    refusal["output"][0]["content"] = [{"type": "refusal", "refusal": "No"}]
    assert failure(ImportFailure, refusal) == "aiRefused"
    broken = answer([])
    broken["output"][0]["content"][0]["text"] = json.dumps({"questions": [{}]})[:-4]
    broken |= {"status": "incomplete", "incomplete_details": {"reason": "max_output_tokens"}}
    assert failure(ImportFailure, broken) == "tooLong"


def test_answers_are_taken_from_a_file_of_answers(tmp_path):
    body = answer([])
    body["output"][0]["content"][0]["text"] = json.dumps(
        {
            "answers": [
                {"number": "1", "answer": "B", "explanation": None, "quote": "Câu 1: B"},
                {"number": "2", "answer": "7", "explanation": None, "quote": "Câu 2: 7"},
            ]
        }
    )
    file = Document(pages=[Page(number=1, lines=[Line(text="Câu 1: B")])], pictures={})
    with fake_openai(200, body) as (address, _):
        model = create_model(AiSettings("openai", "test", "test-model", address), max_retries=0)
        found = read_answers(file, tmp_path, model)
    # The second answer is not in the file.
    assert [(each.number, each.answer) for each in found] == [("1", "B")]
