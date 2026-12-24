"""
The language models that can find questions, each behind the same call: instructions, the pages of a
document, and the shape that the answer has to have.
"""

import base64
import logging
import re
from collections.abc import Iterator
from contextlib import contextmanager
from dataclasses import dataclass
from typing import Any, Literal, Protocol

import anthropic
import openai
from openai import OpenAI
from openai.types.chat import ChatCompletionContentPartParam
from openai.types.responses import ResponseInputMessageContentListParam
from pydantic import BaseModel, ValidationError

from .errors import ImportFailure, TemporaryFailure
from .settings import AiSettings

SECONDS = 10 * 60
MAX_OUTPUT_TOKENS = 64_000
MAX_DETAIL = 1000

BASE_URLS = {
    "gemini": "https://generativelanguage.googleapis.com/v1beta/openai/",
    "openrouter": "https://openrouter.ai/api/v1",
}


# Claude models whose safety filters can hand a declined request to another Claude model.
ANTHROPIC_WITH_FALLBACK = (
    "claude-fable-5",
    "claude-opus-5",
    "claude-sonnet-5-5",
    "claude-sonnet-5-6",
)

log = logging.getLogger(__name__)


@dataclass(frozen=True)
class Picture:
    data: bytes
    media_type: Literal["image/jpeg", "image/png"] = "image/jpeg"

    def base64(self) -> str:
        return base64.b64encode(self.data).decode()

    def data_url(self) -> str:
        return f"data:{self.media_type};base64,{self.base64()}"


Content = list[str | Picture]


class ProviderError(Exception):
    """A failure that a service reported without an error of its library."""

    def __init__(self, message: str, status_code: object = None) -> None:
        super().__init__(message)
        self.status_code = status_code if isinstance(status_code, int) else None


class LanguageModel(Protocol):
    name: str
    provider: str

    def ask[T: BaseModel](self, instructions: str, content: Content, shape: type[T]) -> T:
        """Raises `ImportFailure`, or `TemporaryFailure` when trying again later may help."""
        ...


def describe_failure(model: LanguageModel, error: Exception) -> tuple[int | None, str | None]:
    """
    What the administrator is told: the service's status and words. Anything else is only named by its
    type, because its message could quote the document.
    """
    cause = error.__cause__ or error
    if isinstance(cause, openai.APIError | anthropic.APIError | ProviderError):
        status = getattr(cause, "status_code", None)
        detail = str(cause)
        if isinstance(cause, openai.APIConnectionError | anthropic.APIConnectionError) and cause.__cause__:
            detail = f"{detail} {cause.__cause__}"
    elif isinstance(error, ImportFailure | TemporaryFailure) and error.__cause__ is None:
        return None, None
    else:
        status, detail = None, type(cause).__name__
    key = getattr(getattr(model, "client", None), "api_key", None)
    if key and len(key) >= 8:
        detail = detail.replace(key, "***")
    return status, detail.replace("\0", "")[:MAX_DETAIL]


class UnusableModel:
    """Stands in for settings that cannot work, so that they fail like any other model."""

    def __init__(self, provider: str, name: str, problem: str) -> None:
        self.provider = provider
        self.name = name
        self.problem = problem

    def ask[T: BaseModel](self, instructions: str, content: Content, shape: type[T]) -> T:
        raise ImportFailure("aiSetup") from ProviderError(self.problem)


@contextmanager
def _openai_errors(provider: str) -> Iterator[None]:
    """For every service that the OpenAI library talks to."""
    try:
        yield
    except openai.RateLimitError as error:
        if error.code == "insufficient_quota":
            log.error("%s: the account has no credit left", provider)
            raise ImportFailure("aiQuota") from error
        raise TemporaryFailure from error
    except (openai.APIConnectionError, openai.InternalServerError) as error:
        raise TemporaryFailure from error
    except openai.APIStatusError as error:
        log.error("%s answered %s: %s", provider, error.status_code, error.message)
        _fail_for_status(error.status_code, error)


def _fail_for_status(status: object, cause: Exception | None = None) -> None:
    if status == 402:
        raise ImportFailure("aiQuota") from cause
    if status == 413:
        raise ImportFailure("tooLong") from cause
    if status in (408, 409, 429) or (isinstance(status, int) and status >= 500):
        raise TemporaryFailure from cause
    # A wrong key, a model that this account cannot use, or a request that it does not take.
    raise ImportFailure("aiSetup") from cause


def _parse[T: BaseModel](text: str, shape: type[T]) -> T:
    # Some models put their JSON in a code block although the request asks for JSON only.
    text = re.sub(r"^```(?:json)?\s*|\s*```$", "", text.strip())
    try:
        return shape.model_validate_json(text)
    except ValidationError as error:
        log.error("The answer does not have the requested shape: %s", error.errors()[:3])
        raise ImportFailure("aiAnswer") from error


class OpenAIModel:
    """OpenAI, through its Responses API."""

    provider = "openai"

    def __init__(self, client: OpenAI, name: str) -> None:
        self.client = client
        self.name = name

    def ask[T: BaseModel](self, instructions: str, content: Content, shape: type[T]) -> T:
        parts: ResponseInputMessageContentListParam = [
            {"type": "input_text", "text": part}
            if isinstance(part, str)
            else {"type": "input_image", "image_url": part.data_url(), "detail": "high"}
            for part in content
        ]
        with _openai_errors("OpenAI"):
            try:
                response = self.client.responses.parse(
                    model=self.name,
                    instructions=instructions,
                    input=[{"role": "user", "content": parts}],
                    text_format=shape,
                    max_output_tokens=MAX_OUTPUT_TOKENS,
                    # OpenAI would otherwise keep the document for 30 days.
                    store=False,
                    timeout=SECONDS,
                )
            except ValidationError as error:
                # The answer broke off in the middle, most likely because it reached the limit.
                raise ImportFailure("tooLong") from error
        if response.status == "incomplete":
            raise ImportFailure("tooLong")
        if response.output_parsed is None:
            raise ImportFailure("aiRefused")
        if response.usage:
            log.info(
                "OpenAI used %s + %s tokens", response.usage.input_tokens, response.usage.output_tokens
            )
        return response.output_parsed


class ChatModel:
    """
    Any service with OpenAI's Chat Completions API: Gemini, OpenRouter, or one that the server's owner
    names. The model has to read pictures and to follow a JSON schema.
    """

    def __init__(
        self, client: OpenAI, name: str, provider: str, extra: dict[str, Any] | None = None
    ) -> None:
        self.client = client
        self.name = name
        self.provider = provider
        self.extra = extra

    def ask[T: BaseModel](self, instructions: str, content: Content, shape: type[T]) -> T:
        parts: list[ChatCompletionContentPartParam] = [
            {"type": "text", "text": part}
            if isinstance(part, str)
            else {"type": "image_url", "image_url": {"url": part.data_url(), "detail": "high"}}
            for part in content
        ]
        # The library's own way to turn a pydantic model into a strict JSON schema.
        schema = openai.pydantic_function_tool(shape)["function"]["parameters"]
        with _openai_errors(self.provider):
            response = self.client.chat.completions.create(
                model=self.name,
                messages=[{"role": "system", "content": instructions}, {"role": "user", "content": parts}],
                response_format={
                    "type": "json_schema",
                    "json_schema": {"name": "exam", "strict": True, "schema": schema},
                },
                extra_body=self.extra,
                timeout=SECONDS,
            )
        if not response.choices:
            # OpenRouter can report the failure of the company behind it in a successful response.
            error = (response.model_extra or {}).get("error") or {}
            log.error("%s gave no answer: %s", self.provider, error)
            code = error.get("code")
            cause = ProviderError(str(error.get("message") or "The answer had no choices"), code)
            if code is None:
                raise TemporaryFailure from cause
            _fail_for_status(code, cause)
        choice = response.choices[0]
        if response.usage:
            usage = response.usage
            log.info("%s used %s + %s tokens", self.provider, usage.prompt_tokens, usage.completion_tokens)
        reason: str | None = choice.finish_reason
        if reason == "length":
            raise ImportFailure("tooLong")
        if reason == "error":
            raise TemporaryFailure
        if reason == "content_filter" or choice.message.refusal or not choice.message.content:
            raise ImportFailure("aiRefused")
        return _parse(choice.message.content, shape)


class AnthropicModel:
    """Claude, through Anthropic's own API."""

    provider = "anthropic"

    def __init__(self, client: anthropic.Anthropic, name: str) -> None:
        self.client = client
        self.name = name

    def ask[T: BaseModel](self, instructions: str, content: Content, shape: type[T]) -> T:
        parts: list[anthropic.types.beta.BetaContentBlockParam] = [
            {"type": "text", "text": part}
            if isinstance(part, str)
            else {
                "type": "image",
                "source": {"type": "base64", "media_type": part.media_type, "data": part.base64()},
            }
            for part in content
        ]
        fallback: dict[str, Any] = {}
        if self.name.startswith(ANTHROPIC_WITH_FALLBACK):
            fallback = {"betas": ["server-side-fallback-2026-07-01"], "fallbacks": "default"}
        try:
            # Streamed, so that a long answer does not run into the time limit of one request.
            with self.client.beta.messages.stream(
                model=self.name,
                system=instructions,
                messages=[{"role": "user", "content": parts}],
                output_config={
                    "format": {"type": "json_schema", "schema": anthropic.transform_schema(shape)}
                },
                max_tokens=MAX_OUTPUT_TOKENS,
                timeout=SECONDS,
                **fallback,
            ) as stream:
                message = stream.get_final_message()
        except (anthropic.RateLimitError, anthropic.APIConnectionError) as error:
            raise TemporaryFailure from error
        except anthropic.APIStatusError as error:
            log.error("Anthropic answered %s: %s", error.status_code, error.message)
            if "credit balance" in error.message:
                raise ImportFailure("aiQuota") from error
            # An error that arrives in the middle of a stream has the status of the stream, 200.
            _fail_for_status(500 if error.status_code == 200 else error.status_code, error)
        log.info("Anthropic used %s + %s tokens", message.usage.input_tokens, message.usage.output_tokens)
        reason: str | None = message.stop_reason
        if reason in ("max_tokens", "model_context_window_exceeded"):
            raise ImportFailure("tooLong")
        if reason == "refusal":
            raise ImportFailure("aiRefused")
        if reason == "schema_enforcement_failed":
            raise TemporaryFailure
        # After a fallback, only what the model that took over wrote is the answer.
        start = max(
            (i + 1 for i, block in enumerate(message.content) if block.type == "fallback"), default=0
        )
        return _parse("".join(b.text for b in message.content[start:] if b.type == "text"), shape)


def openrouter_routing(allow_training: bool) -> dict[str, Any]:
    """
    OpenRouter passes a request on to one of many companies: only those that honour the shape of the
    answer. The admin page says whether one that keeps what is sent, or trains with it, will do; the
    account's privacy settings at OpenRouter can shut those out as well.
    """
    provider: dict[str, Any] = {"require_parameters": True}
    if not allow_training:
        provider["data_collection"] = "deny"
    return {"provider": provider}


def create_model(settings: AiSettings, **options: Any) -> LanguageModel:
    """`options` go to the client library."""
    if settings.provider == "anthropic":
        client = anthropic.Anthropic(api_key=settings.api_key, base_url=settings.base_url, **options)
        return AnthropicModel(client, settings.model)
    base_url = settings.base_url or BASE_URLS.get(settings.provider)
    openai_client = OpenAI(api_key=settings.api_key, base_url=base_url, **options)
    if settings.provider == "openai":
        return OpenAIModel(openai_client, settings.model)
    is_openrouter = settings.provider == "openrouter"
    extra = openrouter_routing(settings.allow_training) if is_openrouter else None
    return ChatModel(openai_client, settings.model, settings.provider, extra)
