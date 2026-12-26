"""
`python -m document_worker`: waits for documents, and makes the backups that are asked for or due. With
`--once`, stops when nothing is left.
"""

import logging
import signal
import sys
import time

import psycopg

from . import backup
from .jobs import (
    claim,
    claim_answers,
    claim_reread,
    claim_suggestions,
    connect,
    read_ai_choice,
    read_solver_choice,
)
from .pipeline import process, process_answers, process_reread, process_suggestions
from .providers import LanguageModel, UnusableModel, create_model
from .settings import AiSettings, choose_ai, read_settings
from .storage import Storage

POLL_SECONDS = 3
RETRY_SECONDS = 20
log = logging.getLogger("document_worker")


def _describe(ai: AiSettings | None) -> str:
    return f"with {ai.model} of {ai.provider}" if ai else "by rules"


def main() -> None:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
    # Each request to a language model would be a line of its own.
    logging.getLogger("httpx2").setLevel(logging.WARNING)
    # Lets `process` put its document back before the container stops.
    signal.signal(signal.SIGTERM, lambda *_: sys.exit(0))
    is_once = "--once" in sys.argv[1:]
    settings = read_settings()
    storage = Storage(settings.storage) if settings.storage else None
    if storage is None:
        log.warning("File storage is not set up, so there are no documents to read")
    else:
        log.info(
            "Ready. Unless the admin page says otherwise, finding questions %s", _describe(settings.ai)
        )

    while True:
        try:
            with connect(settings.database_url) as connection:
                while True:
                    backup.run_due(connection, settings.storage)
                    if storage is None:
                        if is_once:
                            return
                        time.sleep(POLL_SECONDS)
                        continue
                    # Read anew each time, so that a change on the admin page needs no restart, and
                    # before a document is taken, in case the database is not migrated yet.
                    choice = read_ai_choice(connection)
                    # One question first: it is quick, and someone is looking at it.
                    reread = claim_reread(connection)
                    job = claim(connection) if reread is None else None
                    answers = claim_answers(connection) if reread is None and job is None else None
                    wanted = None
                    if reread is None and job is None and answers is None:
                        wanted = claim_suggestions(connection)
                    if reread is None and job is None and answers is None and wanted is None:
                        if is_once:
                            return
                        time.sleep(POLL_SECONDS)
                        continue
                    # Answers may be suggested by another model than the one that reads, and
                    # by another again for some subjects.
                    if wanted:
                        choice = read_solver_choice(connection, wanted.subject_id) or choice
                    model: LanguageModel | None
                    try:
                        ai = choose_ai(choice, settings.ai)
                        log.info("Reading %s", _describe(ai))
                        model = create_model(ai) if ai else None
                    except ValueError as problem:
                        # Only what the admin page holds can raise it. The rules still read the document.
                        assert choice is not None  # noqa: S101
                        model = UnusableModel(choice.provider, choice.model or "", str(problem))
                    if reread:
                        answered = process_reread(connection, storage, model, reread)
                    elif job:
                        answered = process(connection, storage, model, job)
                    elif answers:
                        answered = process_answers(connection, storage, model, answers)
                    else:
                        assert wanted is not None  # noqa: S101
                        answered = process_suggestions(connection, storage, model, wanted)
                    if not answered and not is_once:
                        time.sleep(RETRY_SECONDS)
        except psycopg.OperationalError as error:
            if is_once:
                raise
            log.warning("The database does not answer: %s", error)
            time.sleep(RETRY_SECONDS)
        except (psycopg.errors.UndefinedTable, psycopg.errors.UndefinedColumn) as error:
            # A new version is deployed, and the web application has not yet applied its migrations.
            # Exiting would make the deployment count as failed.
            if is_once:
                raise
            log.warning("Waiting for the database to be migrated: %s", error)
            time.sleep(RETRY_SECONDS)


if __name__ == "__main__":
    main()
