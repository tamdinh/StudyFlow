"""Why an import can fail. The web application has a message for each code (`imports.failures`)."""

from typing import Literal

FailureCode = Literal[
    "damaged",
    "answersFile",
    "noAnswers",
    "password",
    "tooManyPages",
    "noText",
    "noQuestions",
    "tooLong",
    "timeout",
    "aiSetup",
    "aiQuota",
    "aiRefused",
    "aiAnswer",
    "noAi",
    "unavailable",
]


class ImportFailure(Exception):
    """Trying again would give the same result."""

    def __init__(self, code: FailureCode) -> None:
        super().__init__(code)
        self.code: FailureCode = code


class TemporaryFailure(Exception):
    """A service did not answer. Worth another try."""
