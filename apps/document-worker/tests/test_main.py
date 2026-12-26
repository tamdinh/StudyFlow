import contextlib

import psycopg
import pytest

from document_worker import __main__ as worker
from document_worker.settings import Settings, StorageSettings

SETTINGS = Settings("postgresql://unused", StorageSettings("http://unused", "b", "k", "s"), None)


@pytest.fixture
def claims(monkeypatch: pytest.MonkeyPatch):
    """Runs the worker's loop with these answers to `claim`, one after the other."""
    monkeypatch.setattr(worker, "read_settings", lambda: SETTINGS)
    monkeypatch.setattr(worker, "Storage", lambda settings: object())
    monkeypatch.setattr(worker, "connect", lambda url: contextlib.nullcontext())
    monkeypatch.setattr(worker.time, "sleep", lambda seconds: None)
    monkeypatch.setattr(worker.signal, "signal", lambda *_: None)
    monkeypatch.setattr(worker.sys, "argv", ["document_worker"])
    monkeypatch.setattr(worker, "read_ai_choice", lambda connection: None)
    monkeypatch.setattr(worker, "claim_reread", lambda connection: None)
    monkeypatch.setattr(worker, "read_solver_choice", lambda connection, subject_id: None)
    monkeypatch.setattr(worker.backup, "run_due", lambda *_: None)

    def answer(*answers: BaseException) -> list[BaseException]:
        left = list(answers)

        def claim(connection: object) -> None:
            raise left.pop(0)

        monkeypatch.setattr(worker, "claim", claim)
        return left

    return answer


@pytest.mark.parametrize(
    "error", [psycopg.errors.UndefinedColumn, psycopg.errors.UndefinedTable, psycopg.OperationalError]
)
def test_the_worker_waits_for_the_database(claims, error: type[psycopg.Error]):
    left = claims(error("not yet"), error("still not"), SystemExit("stopped"))
    with pytest.raises(SystemExit):
        worker.main()
    assert left == []


def test_another_mistake_still_stops_it(claims):
    claims(psycopg.errors.SyntaxError("wrong"))
    with pytest.raises(psycopg.errors.SyntaxError):
        worker.main()
