"""
Environment variables, with the same names as in the web application. Which AI reads documents can also
be chosen on the admin page, which the database holds and which then wins.
"""

import os
from dataclasses import dataclass, replace

# For each provider: the variable with its key, and the model to use when AI_MODEL does not name one.
PROVIDERS: dict[str, tuple[str, str | None]] = {
    "openai": ("OPENAI_API_KEY", "gpt-6.1-terra"),
    "anthropic": ("ANTHROPIC_API_KEY", "claude-opus-5-6"),
    "gemini": ("GEMINI_API_KEY", "gemini-4-hydrogen"),
    "openrouter": ("OPENROUTER_API_KEY", None),
    # Any other service with OpenAI's Chat Completions API, at AI_BASE_URL.
    "compatible": ("AI_API_KEY", None),
}


@dataclass(frozen=True)
class StorageSettings:
    endpoint: str
    bucket: str
    access_key_id: str
    secret_access_key: str
    region: str = "auto"


@dataclass(frozen=True)
class AiSettings:
    provider: str
    api_key: str
    model: str
    base_url: str | None = None
    """None: the provider's own address."""
    allow_training: bool = True
    """Only of "openrouter": whether a company that trains with what is sent will do."""


@dataclass(frozen=True)
class Settings:
    database_url: str
    storage: StorageSettings | None
    """None when file storage is not set up. Then nobody can upload a document either."""
    ai: AiSettings | None
    """None: questions are found by rules."""


def _read_ai(env: dict[str, str]) -> AiSettings | None:
    # A server that was set up before there was a choice has only OPENAI_API_KEY.
    provider = env.get("AI_PROVIDER", "").lower() or ("openai" if "OPENAI_API_KEY" in env else "")
    if not provider:
        return None
    if provider not in PROVIDERS:
        raise SystemExit(f"AI_PROVIDER has to be one of: {', '.join(PROVIDERS)}")
    key_name, default_model = PROVIDERS[provider]
    base_url = None
    if provider == "compatible":
        base_url = env.get("AI_BASE_URL")
        if not base_url:
            raise SystemExit("AI_BASE_URL is missing, which AI_PROVIDER=compatible needs")
    elif key_name not in env:
        raise SystemExit(f"{key_name} is missing, which AI_PROVIDER={provider} needs")
    old_name = env.get("OPENAI_MODEL") if provider == "openai" else None
    model = env.get("AI_MODEL") or old_name or default_model
    if not model:
        raise SystemExit(f"AI_MODEL is missing, which AI_PROVIDER={provider} needs")
    # A server of one's own may ask for no key, but the client library wants some text.
    return AiSettings(provider, env.get(key_name, "none"), model, base_url)


@dataclass(frozen=True)
class AiChoice:
    """What the administrator entered. A part that is not stored is None."""

    provider: str
    """One of `PROVIDERS`, or "none"."""
    model: str | None = None
    base_url: str | None = None
    api_key: str | None = None
    allow_training: bool = True


def choose_ai(choice: AiChoice | None, from_environment: AiSettings | None) -> AiSettings | None:
    """Raises `ValueError` when the stored choice cannot work, such as a key that is gone."""
    if choice is None:
        return from_environment
    if choice.provider == "none":
        return None
    env = {
        "AI_PROVIDER": choice.provider,
        "AI_MODEL": choice.model,
        "AI_BASE_URL": choice.base_url,
        PROVIDERS[choice.provider][0]: choice.api_key,
    }
    try:
        settings = _read_ai({name: value for name, value in env.items() if value})
    except SystemExit as problem:
        raise ValueError(str(problem)) from problem
    return replace(settings, allow_training=choice.allow_training) if settings else None


def read_settings() -> Settings:
    # Hosting dashboards produce empty values, which count as missing.
    env = {name: value.strip() for name, value in os.environ.items() if value.strip()}
    if "DATABASE_URL" not in env:
        raise SystemExit("DATABASE_URL is missing")
    names = ["R2_ENDPOINT", "R2_BUCKET", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY"]
    missing = [name for name in names if name not in env]
    if missing and len(missing) < len(names):
        raise SystemExit(f"File storage is only partly set up. Missing: {', '.join(missing)}")
    return Settings(
        database_url=env["DATABASE_URL"],
        storage=None if missing else StorageSettings(*(env[name] for name in names)),
        ai=_read_ai(env),
    )
