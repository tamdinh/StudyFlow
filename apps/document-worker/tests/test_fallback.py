"""When the language model fails, the rules read the document, and the failure is noted."""

import pytest
from fake_openai import fake_openai

from document_worker import pipeline
from document_worker.errors import ImportFailure, TemporaryFailure
from document_worker.model import Document, Line, Page
from document_worker.providers import UnusableModel, create_model, describe_failure
from document_worker.settings import AiSettings

KEY = "sk-test-0123456789"


def pages(text: str) -> Document:
    return Document(
        pages=[Page(number=1, lines=[Line(text=line) for line in text.split("\n")])], pictures={}
    )


EXAM = pages("Câu 1. Số nào chẵn?\nA. 3\nB. 4\nC. 5")


def read(document, folder, status, body, provider="openrouter"):
    reports = []
    with fake_openai(status, body) as (address, _):
        model = create_model(AiSettings(provider, KEY, "a-model", address), max_retries=0)

        def report(error, used_rules):
            reports.append((error, used_rules, describe_failure(model, error)))

        return pipeline.analyse_or_fall_back(document, folder, model, report), reports


@pytest.mark.parametrize(
    ("status", "kind"), [(401, ImportFailure), (404, ImportFailure), (503, TemporaryFailure)]
)
def test_the_rules_take_over(tmp_path, status, kind):
    body = {"error": {"message": f"No endpoints found matching your data policy, key {KEY}"}}
    (found, _, used), [(error, used_rules, (code, detail))] = read(EXAM, tmp_path, status, body)
    assert used is None and used_rules
    assert found[0].data.options == ["3", "4", "5"]
    assert isinstance(error, kind) and code == status
    assert "data policy" in detail and KEY not in detail


def test_a_document_that_the_rules_cannot_read_keeps_the_models_failure(tmp_path):
    with pytest.raises(ImportFailure) as failure:
        read(pages("Không có câu hỏi nào ở đây."), tmp_path, 401, {"error": {"message": "no"}})
    assert failure.value.code == "aiSetup"


def test_an_answer_of_the_wrong_shape_is_not_quoted(tmp_path):
    body = {
        "id": "1",
        "object": "chat.completion",
        "created": 0,
        "model": "a-model",
        "choices": [
            {
                "index": 0,
                "finish_reason": "stop",
                "message": {"role": "assistant", "content": '{"secret": "from the document"}'},
            }
        ],
    }
    _, [(error, used_rules, (code, detail))] = read(EXAM, tmp_path, 200, body)
    assert error.code == "aiAnswer" and used_rules
    assert code is None and detail == "ValidationError"


def test_a_failure_behind_openrouter_keeps_its_words(tmp_path):
    body = {
        "id": "1",
        "object": "chat.completion",
        "created": 0,
        "model": "a-model",
        "choices": [],
        "error": {"code": 402, "message": "Insufficient credits"},
    }
    _, [(error, _, described)] = read(EXAM, tmp_path, 200, body)
    assert error.code == "aiQuota"
    assert described == (402, "Insufficient credits")


def test_settings_that_cannot_work_still_leave_the_rules(tmp_path):
    reports = []
    model = UnusableModel("gemini", "", "GEMINI_API_KEY is missing")
    found, _, used = pipeline.analyse_or_fall_back(
        EXAM, tmp_path, model, lambda error, used_rules: reports.append(describe_failure(model, error))
    )
    assert used is None and len(found) == 1
    assert reports == [(None, "GEMINI_API_KEY is missing")]
