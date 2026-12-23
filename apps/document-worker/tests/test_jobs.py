"""Run with `pytest -m database`, after `pnpm supabase:start` and `pnpm db:migrate`."""

import os
import uuid
from urllib.parse import urlsplit

import psycopg
import pytest

from document_worker import jobs
from document_worker.model import ExtractedQuestion, FoundQuestion, Line, Page

pytestmark = pytest.mark.database


@pytest.fixture
def database():
    url = os.environ["DATABASE_URL"]
    # These tests write, so they refuse any database that is not on this machine.
    assert urlsplit(url).hostname in ("localhost", "127.0.0.1")
    with jobs.connect(url) as connection:
        yield connection


@pytest.fixture
def owner(database):
    user = uuid.uuid4()
    database.execute("insert into auth.users (id, email) values (%s, %s)", (user, f"{user}@example.com"))
    yield user
    database.execute("delete from auth.users where id = %s", (user,))


def queue(database, owner, year: int) -> uuid.UUID:
    """Older than anything else in the database, so that it is taken first."""
    row = database.execute(
        """
        insert into document_imports (owner_id, file_name, file_type, byte_size, storage_key, details, created_at)
        values (%s, 'a.pdf', 'pdf', 1, %s, '{}', make_timestamptz(%s, 1, 1, 0, 0, 0)) returning id
        """,
        (owner, f"test/{uuid.uuid4()}", year),
    ).fetchone()
    return row[0]


def state(database, import_id):
    return database.execute(
        "select status::text, attempts, error_code from document_imports where id = %s", (import_id,)
    ).fetchone()


RESULT = jobs.Result(
    method="rules",
    model=None,
    pages=[Page(number=1, lines=[Line(text="Câu 1\0")])],
    questions=[
        FoundQuestion(data=ExtractedQuestion(type="essay", prompt="Tả cây."), page=1, warnings=["scanned"])
    ],
)


def test_each_document_goes_to_one_worker(database, owner):
    first, second = queue(database, owner, 1900), queue(database, owner, 1901)
    with psycopg.connect(os.environ["DATABASE_URL"]) as other:
        # Not committed yet, so the row is still locked.
        assert jobs.claim(other).id == first
        assert jobs.claim(database).id == second
    assert state(database, first) == ("processing", 1, None)


def test_results_are_stored_once(database, owner):
    import_id = queue(database, owner, 1900)
    job = jobs.claim(database)
    assert job and job.id == import_id
    assert jobs.finish(database, job, RESULT)
    assert not jobs.finish(database, job, RESULT)
    rows = database.execute(
        "select data ->> 'prompt', status::text, warnings, owner_id from extracted_questions where import_id = %s",
        (import_id,),
    ).fetchall()
    assert rows == [("Tả cây.", "pending", ["scanned"], owner)]


def test_a_worker_that_died_loses_its_document(database, owner):
    import_id = queue(database, owner, 1900)
    lost = jobs.claim(database)
    age = "update document_imports set started_at = now() - interval '1 hour' where id = %s"
    database.execute(age, (import_id,))
    again = jobs.claim(database)
    assert lost and again and again.id == import_id and again.attempts == 2
    # The first one comes back too late.
    assert not jobs.finish(database, lost, RESULT)
    jobs.fail(database, lost, "damaged")
    assert state(database, import_id) == ("processing", 2, None)

    database.execute(age, (import_id,))
    jobs.claim(database)
    database.execute(age, (import_id,))
    jobs.claim(database)
    assert state(database, import_id) == ("failed", 3, "timeout")


def test_putting_a_document_back(database, owner):
    import_id = queue(database, owner, 1900)
    job = jobs.claim(database)
    jobs.release(database, job, counts=False)
    assert state(database, import_id) == ("queued", 0, None)
    job = jobs.claim(database)
    jobs.release(database, job, counts=True)
    assert state(database, import_id) == ("queued", 1, None)
    job = jobs.claim(database)
    jobs.fail(database, job, "aiQuota")
    assert state(database, import_id) == ("failed", 2, "aiQuota")


def test_a_deleted_import_takes_no_results(database, owner):
    import_id = queue(database, owner, 1900)
    job = jobs.claim(database)
    database.execute("delete from document_imports where id = %s", (import_id,))
    assert not jobs.finish(database, job, RESULT)
