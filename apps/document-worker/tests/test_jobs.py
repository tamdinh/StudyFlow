"""Run with `pytest -m database`, after `pnpm supabase:start` and `pnpm db:migrate`."""

import os
import uuid
from dataclasses import replace

import psycopg
import pytest

from document_worker import jobs
from document_worker.model import (
    ExtractedExam,
    ExtractedQuestion,
    FoundAnswer,
    FoundQuestion,
    Line,
    Page,
)
from document_worker.settings import AiChoice

pytestmark = pytest.mark.database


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


def test_the_file_of_answers_comes_with_the_job(database, owner):
    import_id = queue(database, owner, 1902)
    database.execute(
        "update document_imports set answers_file_type = 'png', answers_storage_key = %s where id = %s",
        (f"test/{import_id}/answers", import_id),
    )
    job = jobs.claim(database)
    assert (job.answers_file_type, job.answers_storage_key) == ("png", f"test/{import_id}/answers")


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


def exam_of(database, import_id):
    return database.execute(
        """
        select exams.title, exams.description, exams.mode::text, exams.duration_minutes, exams.status::text,
          subjects.name, grades.level, details ->> 'topicId',
          details ->> 'subjectId' = subjects.id::text and details ->> 'gradeId' = grades.id::text
        from document_imports
        join exams on exams.id = exam_id and exams.created_by = owner_id
        join subjects on subjects.id = exams.subject_id
        join grades on grades.id = exams.grade_id
        where document_imports.id = %s
        """,
        (import_id,),
    ).fetchone()


def ask_for_exam(database, import_id):
    """With "Toán", grade 1 and a topic chosen by the owner."""
    database.execute(
        """
        update document_imports set create_exam = true, details = jsonb_build_object(
          'subjectId', (select id from subjects where name = 'Toán' and owner_id is null),
          'gradeId', (select id from grades where level = 1), 'topicId', 'some-topic', 'difficulty', 'easy')
        where id = %s
        """,
        (import_id,),
    )


@pytest.mark.parametrize(
    ("stated", "expected"),
    [
        (ExtractedExam(), ("a", None, "homework", None, "draft", "Toán", 1, "some-topic", True)),
        (
            ExtractedExam(
                title="Đề số 1", subject="English", grade=4, duration_minutes=40, instructions="Đọc kỹ đề."
            ),
            ("Đề số 1", "Đọc kỹ đề.", "timed", 40, "draft", "Tiếng Anh", 4, None, True),
        ),
        # A subject that is not in the list changes nothing.
        (
            ExtractedExam(subject="Lịch sử"),
            ("a", None, "homework", None, "draft", "Toán", 1, "some-topic", True),
        ),
    ],
)
def test_a_draft_exam_has_what_the_document_states(database, owner, stated, expected):
    import_id = queue(database, owner, 1900)
    ask_for_exam(database, import_id)
    assert jobs.finish(database, jobs.claim(database), replace(RESULT, exam=stated))
    assert exam_of(database, import_id) == expected


@pytest.mark.parametrize("official", [True, False])
def test_the_exam_of_an_official_paper_is_marked(database, owner, official):
    import_id = queue(database, owner, 1900)
    ask_for_exam(database, import_id)
    if official:
        database.execute(
            """update document_imports set details = details || '{"official": true}' where id = %s""",
            (import_id,),
        )
    assert jobs.finish(database, jobs.claim(database), RESULT)
    marked = database.execute(
        "select is_official from exams join document_imports on exam_id = exams.id where document_imports.id = %s",
        (import_id,),
    ).fetchone()
    assert marked == (official,)


def test_no_exam_unless_the_owner_asked_for_one(database, owner):
    import_id = queue(database, owner, 1900)
    assert jobs.finish(database, jobs.claim(database), replace(RESULT, exam=ExtractedExam(title="Đề số 1")))
    assert exam_of(database, import_id) is None
    assert database.execute("select count(*) from exams where created_by = %s", (owner,)).fetchone() == (0,)


def test_what_the_owner_typed_wins_over_the_document(database, owner):
    import_id = queue(database, owner, 1900)
    ask_for_exam(database, import_id)
    database.execute(
        """
        update document_imports
        set details = details || '{"examTitle": "Ôn cuối tuần", "durationMinutes": 25}'::jsonb
        where id = %s
        """,
        (import_id,),
    )
    stated = ExtractedExam(title="Đề số 1", duration_minutes=40)
    assert jobs.finish(database, jobs.claim(database), replace(RESULT, exam=stated))
    title, _, mode, minutes, *_ = exam_of(database, import_id)
    assert (title, mode, minutes) == ("Ôn cuối tuần", "timed", 25)


def test_reads_the_ai_that_the_administrator_chose(database):
    # Rolled back, so that the database keeps what it had.
    with database.transaction(force_rollback=True):
        database.execute("update app_settings set ai_provider = null")
        assert jobs.read_ai_choice(database) is None
        secret = database.execute("select vault.create_secret('sk-test')").fetchone()[0]
        database.execute(
            """
            insert into ai_providers (provider, model, secret_id) values ('anthropic', 'a-model', %s)
            on conflict (provider) do update set model = excluded.model, secret_id = excluded.secret_id
            """,
            (secret,),
        )
        database.execute("update app_settings set ai_provider = 'anthropic'")
        assert jobs.read_ai_choice(database) == AiChoice("anthropic", "a-model", None, "sk-test")
        database.execute("update app_settings set ai_provider = 'none'")
        assert jobs.read_ai_choice(database) == AiChoice("none")
        database.execute("update app_settings set solver_provider = null, solver_model = null")
        assert jobs.read_solver_choice(database) is None
        database.execute("update app_settings set solver_provider = 'anthropic', solver_model = 'a-solver'")
        # Its key is that of the provider; its model is its own.
        assert jobs.read_solver_choice(database) == AiChoice("anthropic", "a-solver", None, "sk-test")

        database.execute("delete from ai_subject_models")
        english, maths = (
            database.execute(
                "select id from subjects where owner_id is null and name = %s", (name,)
            ).fetchone()[0]
            for name in ("Tiếng Anh", "Toán")
        )
        database.execute(
            "insert into ai_subject_models (subject_id, provider, model) values (%s, 'anthropic', 'english')",
            (english,),
        )
        assert jobs.read_solver_choice(database, english) == AiChoice(
            "anthropic", "english", None, "sk-test"
        )
        # A subject without a model of its own gets the default one, and so does an unknown one.
        assert jobs.read_solver_choice(database, maths).model == "a-solver"
        assert jobs.read_solver_choice(database, None).model == "a-solver"


def test_only_the_newest_failures_of_the_model_stay(database, monkeypatch):
    monkeypatch.setattr(jobs, "KEPT_AI_ERRORS", 2)
    # Rolled back, so that the database keeps what it had.
    with database.transaction(force_rollback=True):
        database.execute("delete from ai_errors")
        for detail in ("first", "second", "third"):
            # Within one transaction `now()` stands still, so the older rows are moved into the past.
            database.execute("update ai_errors set created_at = created_at - interval '1 minute'")
            jobs.record_ai_error(
                database,
                provider="openrouter",
                model="a-model",
                code="aiSetup",
                http_status=404,
                detail=detail,
                used_rules=True,
            )
        left = database.execute("select detail from ai_errors order by created_at").fetchall()
    assert [row[0] for row in left] == ["second", "third"]


def test_a_file_of_answers_is_taken_once_and_finished(database, owner):
    import_id = queue(database, owner, 1903)
    answers_id = database.execute(
        """
        insert into import_answer_files (import_id, owner_id, file_name, file_type, storage_key, created_at)
        values (%s, %s, 'dap-an.pdf', 'pdf', %s, make_timestamptz(1900, 1, 1, 0, 0, 0)) returning id
        """,
        (import_id, owner, f"test/{uuid.uuid4()}"),
    ).fetchone()[0]
    job = jobs.claim_answers(database)
    assert (job.id, job.attempts) == (answers_id, 1)
    jobs.release_answers(database, job, counts=False)
    job = jobs.claim_answers(database)
    jobs.finish_answers(database, job, "rules", [FoundAnswer(number="1", answer="A")])
    status, answers = database.execute(
        "select status::text, answers from import_answer_files where id = %s", (answers_id,)
    ).fetchone()
    assert status == "ready"
    assert answers == [{"number": "1", "answer": "A", "explanation": None, "checked": True}]
