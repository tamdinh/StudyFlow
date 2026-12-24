"""Suggested answers: what is asked of the model, what is kept of its reply, and that nothing else changes."""

import uuid
from pathlib import Path

import pytest
from pydantic import BaseModel

from document_worker import jobs
from document_worker.ai import suggest_answers
from document_worker.errors import ImportFailure, TemporaryFailure
from document_worker.model import AskedQuestion
from document_worker.pipeline import QUESTIONS_AT_ONCE, process_suggestions
from document_worker.providers import Content, Picture


def question(key: str, page: int = 1, prompt: str = "6 + 6 = ?", **changes: object) -> dict[str, object]:
    return {"key": key, "number": key, "page": page, "type": "numeric", "prompt": prompt, **changes}


class Model:
    """Answers "12" to whatever it is asked, or raises what it is told to, once per request."""

    provider = "test"
    name = "solver"

    def __init__(self, *failures: Exception | None) -> None:
        self.failures = list(failures)
        self.asked: list[Content] = []

    def ask[T: BaseModel](self, instructions: str, content: Content, shape: type[T]) -> T:
        self.asked.append(content)
        if self.failures and (failure := self.failures.pop(0)):
            raise failure
        listed = str(content[-1])
        keys = [part.split('"')[0] for part in listed.split('"key": "')[1:]]
        return shape.model_validate(
            {"answers": [{"key": key, "reason": "Cộng.", "answer": " 12 ", "sure": True} for key in keys]}
        )


def test_only_what_was_asked_is_kept():
    class Chatty(Model):
        def ask[T: BaseModel](self, instructions: str, content: Content, shape: type[T]) -> T:
            def reply(key: str, answer: str) -> dict[str, object]:
                reason = "Xem ![](picture-1) hình."
                return {"key": key, "reason": reason, "answer": answer, "sure": False}

            return shape.model_validate(
                {"answers": [reply("a", "B"), reply("a", "C"), reply("b", "  "), reply("z", "A")]}
            )

    found = suggest_answers(Chatty(), [AskedQuestion(**question(key)) for key in "ab"], {}, {})
    assert [(each.key, each.answer, each.reason, each.sure) for each in found] == [
        ("a", "B", "Xem  hình.", False)
    ]


def test_the_model_sees_the_pages_and_pictures_of_the_questions():
    model = Model()
    asked = AskedQuestion(**question("a", options=["3", "4"], passage="Cho hình vẽ."))
    page, picture = Picture(b"page"), Picture(b"picture", "image/png")
    suggest_answers(model, [asked], {1: page}, {"id-1": picture})
    [content] = model.asked
    assert [part for part in content if isinstance(part, Picture)] == [page, picture]
    assert picture.data_url().startswith("data:image/png;base64,")
    assert '"options": {"A": "3", "B": "4"}' in str(content[-1])


class Store:
    def download(self, key: str, path: Path) -> None:
        path.write_bytes(key.encode())


@pytest.mark.database
def test_suggestions_are_stored_and_no_question_changes(database, owner):
    import_id = an_import(database, owner)
    keys = [str(number) for number in range(QUESTIONS_AT_ONCE + 1)]
    job_id = ask(database, owner, import_id, [question(key) for key in keys])
    before = snapshot(database, import_id)

    job = jobs.claim_suggestions(database)
    assert job and job.id == job_id
    model = Model()
    assert process_suggestions(database, Store(), model, job)
    assert len(model.asked) == 2
    status, name, suggestions = row(database, job_id, "status::text, model, suggestions")
    assert (status, name) == ("ready", "solver")
    assert [each["key"] for each in suggestions] == keys
    assert suggestions[0] == {"key": "0", "answer": "12", "reason": "Cộng.", "sure": True}
    assert snapshot(database, import_id) == before


@pytest.mark.database
def test_what_was_answered_is_kept_when_the_rest_fails(database, owner):
    import_id = an_import(database, owner)
    keys = [str(number) for number in range(QUESTIONS_AT_ONCE + 1)]
    job_id = ask(database, owner, import_id, [question(key) for key in keys])
    job = jobs.claim_suggestions(database)
    assert job
    assert process_suggestions(database, Store(), Model(None, ImportFailure("aiRefused")), job)
    status, suggestions = row(database, job_id, "status::text, suggestions")
    assert status == "ready"
    assert len(suggestions) == QUESTIONS_AT_ONCE


@pytest.mark.database
def test_a_model_that_does_not_answer_is_asked_again_later(database, owner):
    import_id = an_import(database, owner)
    job_id = ask(database, owner, import_id, [question("a")])
    job = jobs.claim_suggestions(database)
    assert job
    assert not process_suggestions(database, Store(), Model(TemporaryFailure()), job)
    assert row(database, job_id, "status::text, attempts, error_code") == ("queued", 1, None)


@pytest.mark.database
def test_without_a_model_it_says_so(database, owner):
    import_id = an_import(database, owner)
    job_id = ask(database, owner, import_id, [question("a")])
    job = jobs.claim_suggestions(database)
    assert job
    assert process_suggestions(database, Store(), None, job)
    assert row(database, job_id, "status::text, error_code") == ("failed", "noAi")


def an_import(database, owner) -> uuid.UUID:
    """One that has been read, with a question that waits for review."""
    import_id = database.execute(
        """
        insert into document_imports
          (owner_id, file_name, file_type, byte_size, storage_key, details, status, method)
        values (%s, 'a.pdf', 'pdf', 1, %s, '{}', 'ready', 'rules') returning id
        """,
        (owner, f"test/{uuid.uuid4()}"),
    ).fetchone()[0]
    database.execute(
        "insert into document_import_pages (import_id, owner_id, number, text, is_scanned, image_key)"
        " values (%s, %s, 1, '', false, %s)",
        (import_id, owner, f"test/{uuid.uuid4()}"),
    )
    database.execute(
        "insert into extracted_questions (import_id, owner_id, position, page_number, data, confidence, warnings)"
        " values (%s, %s, 1, 1, '{\"prompt\": \"6 + 6 = ?\"}', 1, '{}')",
        (import_id, owner),
    )
    return import_id


def ask(database, owner, import_id: uuid.UUID, questions: list[dict[str, object]]) -> uuid.UUID:
    """Older than anything else in the database, so that it is taken first."""
    return database.execute(
        "insert into import_answer_suggestions (import_id, owner_id, questions, created_at)"
        " values (%s, %s, %s, make_timestamptz(1900, 1, 1, 0, 0, 0)) returning id",
        (import_id, owner, jobs.Jsonb(questions)),
    ).fetchone()[0]


def row(database, job_id: uuid.UUID, columns: str):
    query = f"select {columns} from import_answer_suggestions where id = %s"  # noqa: S608
    return database.execute(query, (job_id,)).fetchone()


def snapshot(database, import_id: uuid.UUID):
    return database.execute(
        "select data, edited, status::text, updated_at from extracted_questions where import_id = %s",
        (import_id,),
    ).fetchall()
