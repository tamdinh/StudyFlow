"""Each provider with its real client library, against a server on this machine."""

import json
from dataclasses import replace
from typing import Any

import pytest
from fake_openai import fake_openai
from pydantic import BaseModel

from document_worker.ai import _Answer
from document_worker.errors import ImportFailure, TemporaryFailure
from document_worker.providers import Picture, create_model
from document_worker.settings import AiChoice, AiSettings, choose_ai


class Shape(BaseModel):
    text: str
    score: float | None


CONTENT = ["Page 1", Picture(b"\xff\xd8\xff picture")]
GOOD = '{"text": "xin chào", "score": null}'


def ask(provider: str, status: int, body: dict[str, Any] | str, model: str = "test-model", shape=Shape):
    with fake_openai(status, body) as (address, requests):
        language_model = create_model(AiSettings(provider, "test", model, address), max_retries=0)
        answer = language_model.ask("Transcribe.", CONTENT, shape)
    return answer, requests


def failure(provider: str, status: int, body: dict[str, Any] | str) -> str | None:
    """The code of the failure, or None when it is worth trying again."""
    with pytest.raises((ImportFailure, TemporaryFailure)) as caught:
        ask(provider, status, body)
    return getattr(caught.value, "code", None)


# --- Chat Completions: Gemini, OpenRouter and other services ---


def chat(content: str | None = GOOD, reason: str = "stop", **message: Any) -> dict[str, Any]:
    return {
        "id": "chat_1",
        "object": "chat.completion",
        "created": 0,
        "model": "test",
        "choices": [
            {
                "index": 0,
                "finish_reason": reason,
                "message": {"role": "assistant", "content": content, **message},
            }
        ],
        "usage": {"prompt_tokens": 1, "completion_tokens": 2, "total_tokens": 3},
    }


@pytest.mark.parametrize("provider", ["gemini", "openrouter", "compatible"])
def test_what_a_chat_service_receives(provider):
    answer, (request,) = ask(provider, 200, chat())
    assert answer == Shape(text="xin chào", score=None)
    assert request["model"] == "test-model"
    system, user = request["messages"]
    assert system == {"role": "system", "content": "Transcribe."}
    assert user["content"][0] == {"type": "text", "text": "Page 1"}
    assert user["content"][1]["image_url"]["url"].startswith("data:image/jpeg;base64,/9j/")
    schema = request["response_format"]["json_schema"]
    assert request["response_format"]["type"] == "json_schema" and schema["strict"]
    assert schema["schema"]["additionalProperties"] is False
    assert schema["schema"]["required"] == ["text", "score"]
    routing = {"require_parameters": True}
    assert request.get("provider") == (routing if provider == "openrouter" else None)


def test_openrouter_can_be_kept_from_companies_that_train():
    choice = AiChoice("openrouter", "test-model", None, "test", allow_training=False)
    settings = choose_ai(choice, None)
    assert settings is not None
    with fake_openai(200, chat()) as (address, requests):
        model = create_model(replace(settings, base_url=address), max_retries=0)
        model.ask("Transcribe.", ["Page 1"], Shape)
    assert requests[0]["provider"] == {"require_parameters": True, "data_collection": "deny"}


def test_the_shape_of_an_exam_can_be_asked_for():
    empty = dict.fromkeys(("title", "subject", "grade", "duration_minutes", "instructions"))
    text = json.dumps({"exam": empty, "questions": []})
    answer, _ = ask("gemini", 200, chat(f"```json\n{text}\n```"), shape=_Answer)
    assert answer.questions == []


def test_chat_failures():
    def error(code: object = None) -> dict[str, Any]:
        return {"error": {"message": "no", "type": "x", "code": code, "param": None}}

    assert failure("openrouter", 401, error()) == "aiSetup"
    assert failure("openrouter", 402, error()) == "aiQuota"
    assert failure("openrouter", 404, error()) == "aiSetup"
    assert failure("gemini", 413, error()) == "tooLong"
    assert failure("gemini", 429, error()) is None
    assert failure("gemini", 503, error()) is None
    # OpenRouter can put the failure of the company behind it into a successful response.
    assert failure("openrouter", 200, {"error": {"code": 402, "message": "no"}}) == "aiQuota"
    assert failure("openrouter", 200, {"error": {"code": 502, "message": "no"}}) is None
    assert failure("openrouter", 200, chat(None, "error")) is None
    assert failure("gemini", 200, chat(GOOD, "length")) == "tooLong"
    assert failure("gemini", 200, chat(None, "content_filter")) == "aiRefused"
    assert failure("compatible", 200, chat(None, refusal="No")) == "aiRefused"
    assert failure("compatible", 200, chat("Here are the questions: ...")) == "aiAnswer"
    assert failure("compatible", 200, chat('{"text": "a"}')) == "aiAnswer"


# --- Anthropic ---


def events(*blocks: tuple[dict[str, Any], str], reason: str = "end_turn") -> str:
    """A response of Claude as a stream. Each block is how it starts, and its text."""
    message = {
        "id": "msg_1",
        "type": "message",
        "role": "assistant",
        "model": "test",
        "content": [],
        "stop_reason": None,
        "stop_sequence": None,
        "usage": {"input_tokens": 1, "output_tokens": 1},
    }
    stream: list[dict[str, Any]] = [{"type": "message_start", "message": message}]
    for index, (start, text) in enumerate(blocks):
        stream.append({"type": "content_block_start", "index": index, "content_block": start})
        if text:
            delta = {"type": "text_delta", "text": text}
            stream.append({"type": "content_block_delta", "index": index, "delta": delta})
        stream.append({"type": "content_block_stop", "index": index})
    delta = {"stop_reason": reason, "stop_sequence": None}
    stream.append({"type": "message_delta", "delta": delta, "usage": {"output_tokens": 2}})
    stream.append({"type": "message_stop"})
    return "".join(f"event: {event['type']}\ndata: {json.dumps(event)}\n\n" for event in stream)


TEXT = {"type": "text", "text": ""}


def test_what_claude_receives():
    answer, (request,) = ask("anthropic", 200, events((TEXT, GOOD)))
    assert answer == Shape(text="xin chào", score=None)
    assert request["model"] == "test-model" and request["stream"] is True
    assert request["system"] == "Transcribe."
    text, image = request["messages"][0]["content"]
    assert text == {"type": "text", "text": "Page 1"}
    assert image["source"]["media_type"] == "image/jpeg" and image["source"]["data"].startswith("/9j/")
    assert request["output_config"]["format"]["type"] == "json_schema"
    assert request["output_config"]["format"]["schema"]["additionalProperties"] is False
    # Other models may not know the parameter.
    assert "fallbacks" not in request


def test_a_current_claude_model_may_fall_back():
    handover = {
        "type": "fallback",
        "from": {"model": "claude-opus-5-6"},
        "to": {"model": "claude-opus-4-8"},
    }
    body = events((TEXT, '{"text": "cut'), (handover, ""), (TEXT, GOOD))
    answer, (request,) = ask("anthropic", 200, body, model="claude-opus-5-6")
    assert request["fallbacks"] == "default"
    assert answer.text == "xin chào"


def test_claude_failures():
    def error(kind: str, message: str = "no") -> dict[str, Any]:
        return {"type": "error", "error": {"type": kind, "message": message}}

    assert failure("anthropic", 401, error("authentication_error")) == "aiSetup"
    assert failure("anthropic", 404, error("not_found_error")) == "aiSetup"
    assert failure("anthropic", 402, error("billing_error")) == "aiQuota"
    credit = error("invalid_request_error", "Your credit balance is too low to access the Anthropic API.")
    assert failure("anthropic", 400, credit) == "aiQuota"
    assert failure("anthropic", 413, error("request_too_large")) == "tooLong"
    assert failure("anthropic", 429, error("rate_limit_error")) is None
    assert failure("anthropic", 529, error("overloaded_error")) is None
    broken = f"event: error\ndata: {json.dumps(error('overloaded_error'))}\n\n"
    assert failure("anthropic", 200, broken) is None
    assert failure("anthropic", 200, events((TEXT, GOOD), reason="max_tokens")) == "tooLong"
    assert failure("anthropic", 200, events(reason="refusal")) == "aiRefused"
    assert failure("anthropic", 200, events((TEXT, GOOD), reason="schema_enforcement_failed")) is None
    assert failure("anthropic", 200, events((TEXT, "no JSON"))) == "aiAnswer"
