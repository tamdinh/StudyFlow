"""
The queue is the table `document_imports`. The worker connects as the database's owner, so row level
security does not limit it: every statement here names the one import that it is working on.
"""

import datetime
import uuid
from collections.abc import Sequence
from dataclasses import dataclass, field
from pathlib import Path

import psycopg
from psycopg.rows import class_row
from psycopg.types.json import Jsonb

from .errors import FailureCode
from .exam import subject_name
from .model import (
    AskedQuestion,
    ExtractedExam,
    FileType,
    FoundAnswer,
    FoundQuestion,
    Method,
    Page,
    Part,
    Region,
    SuggestedAnswer,
)
from .settings import AiChoice
from .words import paragraphs

MAX_ATTEMPTS = 3
STALE = datetime.timedelta(minutes=45)
"""Longer than any import takes. A worker that has not finished by then has died."""
KEPT_AI_ERRORS = 100

type Connection = psycopg.Connection[tuple[object, ...]]


@dataclass(frozen=True)
class Job:
    id: uuid.UUID
    owner_id: uuid.UUID
    file_type: FileType
    storage_key: str
    attempts: int
    answers_file_type: FileType | None = None
    answers_storage_key: str | None = None
    """Both, or neither: a second file with the answers."""


@dataclass(frozen=True)
class AnswerJob:
    """A file of answers that was added to an import which had already been read."""

    id: uuid.UUID
    file_type: FileType
    storage_key: str
    attempts: int


@dataclass(frozen=True)
class RereadJob:
    """One question that its owner asked to have read again, or one that was missed."""

    id: uuid.UUID
    owner_id: uuid.UUID
    attempts: int
    file_type: FileType | None
    """Of what is to be read: the original, the picture of a page, or a photo. None if it is gone."""
    storage_key: str | None
    page: int | None
    """Where in the file, with `region`. Both None for a photo."""
    region: dict[str, float] | None
    number: str | None
    """Of the question, as the document prints it."""

    def part(self) -> Part | None:
        if self.page is None or self.region is None:
            return None
        # The picture of a page is a file of its own, so it is that file's only page.
        page = self.page if self.file_type == "pdf" else 1
        return Part(page=page, region=Region.model_validate(self.region))


@dataclass(frozen=True)
class StoredFile:
    path: Path
    key: str


@dataclass
class Result:
    method: Method
    model: str | None
    pages: list[Page]
    questions: list[FoundQuestion]
    exam: ExtractedExam = field(default_factory=ExtractedExam)
    page_files: dict[int, StoredFile] = field(default_factory=dict)
    pictures: dict[uuid.UUID, StoredFile] = field(default_factory=dict)

    def files(self) -> Sequence[StoredFile]:
        return [*self.page_files.values(), *self.pictures.values()]


def connect(url: str) -> Connection:
    # Supabase's transaction pooler does not support prepared statements.
    return psycopg.connect(url, autocommit=True, prepare_threshold=None, connect_timeout=10)


def read_ai_choice(connection: Connection) -> AiChoice | None:
    """What the admin page says, or None while nothing has been chosen there."""
    with connection.cursor(row_factory=class_row(AiChoice)) as cursor:
        return cursor.execute(
            """
            select s.ai_provider as provider, p.model, p.base_url, k.decrypted_secret as api_key,
              coalesce(p.allow_training, true) as allow_training
            from app_settings s
            left join ai_providers p on p.provider = s.ai_provider
            left join vault.decrypted_secrets k on k.id = p.secret_id
            where s.ai_provider is not null
            """
        ).fetchone()


def read_solver_choice(connection: Connection, subject_id: uuid.UUID | None = None) -> AiChoice | None:
    """
    The model that suggests answers to the questions of a subject: the subject's own, or else the
    default one. None while the one that reads documents does.
    """
    with connection.cursor(row_factory=class_row(AiChoice)) as cursor:
        # A subject that someone added themselves uses the model of the shared one with its name.
        own = cursor.execute(
            """
            select m.provider, m.model, p.base_url, k.decrypted_secret as api_key,
              coalesce(p.allow_training, true) as allow_training
            from subjects asked
            join subjects shared on lower(shared.name) = lower(asked.name) and shared.owner_id is null
            join ai_subject_models m on m.subject_id = shared.id
            left join ai_providers p on p.provider = m.provider
            left join vault.decrypted_secrets k on k.id = p.secret_id
            where asked.id = %s
            """,
            (subject_id,),
        ).fetchone()
        if own:
            return own
        return cursor.execute(
            """
            select s.solver_provider as provider, s.solver_model as model, p.base_url,
              k.decrypted_secret as api_key, coalesce(p.allow_training, true) as allow_training
            from app_settings s
            left join ai_providers p on p.provider = s.solver_provider
            left join vault.decrypted_secrets k on k.id = p.secret_id
            where s.solver_provider is not null
            """
        ).fetchone()


def record_ai_error(
    connection: Connection,
    *,
    provider: str,
    model: str,
    code: str,
    http_status: int | None,
    detail: str | None,
    used_rules: bool,
) -> None:
    """For the admin page, which shows the newest. Older ones are dropped."""
    connection.execute(
        """
        insert into ai_errors (provider, model, code, http_status, detail, used_rules)
        values (%s, %s, %s, %s, %s, %s)
        """,
        (provider, model, code, http_status, detail, used_rules),
    )
    connection.execute(
        "delete from ai_errors where id not in"
        " (select id from ai_errors order by created_at desc limit %s)",
        (KEPT_AI_ERRORS,),
    )


def claim(connection: Connection) -> Job | None:
    """The oldest document that is waiting. Several workers can ask at once."""
    connection.execute(
        """
        update document_imports set status = 'failed', error_code = 'timeout', finished_at = now()
        where status = 'processing' and started_at < now() - %s and attempts >= %s
        """,
        (STALE, MAX_ATTEMPTS),
    )
    with connection.cursor(row_factory=class_row(Job)) as cursor:
        return cursor.execute(
            """
            update document_imports
            set status = 'processing', attempts = attempts + 1, started_at = now()
            where id = (
              select id from document_imports
              where status = 'queued' or (status = 'processing' and started_at < now() - %s)
              order by created_at limit 1 for update skip locked
            )
            returning id, owner_id, file_type::text, storage_key, attempts,
              answers_file_type::text, answers_storage_key
            """,
            (STALE,),
        ).fetchone()


# While this worker was busy, the import may have been deleted, or taken over as stale.
_IS_OURS = "id = %s and status = 'processing' and attempts = %s"


def release(connection: Connection, job: Job, *, counts: bool) -> None:
    """Puts it back into the queue. `counts` is false when the document is not to blame."""
    connection.execute(
        "update document_imports set status = 'queued', attempts = attempts - %s, started_at = null"
        f" where {_IS_OURS}",
        (0 if counts else 1, job.id, job.attempts),
    )


def fail(connection: Connection, job: Job, code: FailureCode) -> None:
    connection.execute(
        "update document_imports set status = 'failed', error_code = %s, finished_at = now()"
        f" where {_IS_OURS}",
        (code, job.id, job.attempts),
    )


def finish(connection: Connection, job: Job, result: Result) -> bool:
    """Stores everything at once. False if the import is no longer this worker's."""
    with connection.transaction(), connection.cursor() as cursor:
        cursor.execute(
            "update document_imports set status = 'ready', method = %s, model = %s, exam_info = %s,"
            f" finished_at = now() where {_IS_OURS}",
            (
                result.method,
                result.model,
                Jsonb(result.exam.model_dump(by_alias=True)),
                job.id,
                job.attempts,
            ),
        )
        if cursor.rowcount == 0:
            return False
        cursor.executemany(
            """
            insert into document_import_pages
              (import_id, owner_id, number, text, is_scanned, image_key)
            values (%s, %s, %s, %s, %s, %s)
            """,
            [
                (
                    job.id,
                    job.owner_id,
                    page.number,
                    "\n".join(paragraphs(page.lines)).replace("\0", ""),
                    page.scanned_accuracy is not None,
                    file.key if (file := result.page_files.get(page.number)) else None,
                )
                for page in result.pages
            ],
        )
        _add_pictures(cursor, job.owner_id, result.pictures)
        cursor.executemany(
            """
            insert into extracted_questions
              (import_id, owner_id, position, page_number, region, data, confidence, warnings)
            values (%s, %s, %s, %s, %s, %s, %s, %s)
            """,
            [
                (
                    job.id,
                    job.owner_id,
                    position,
                    found.page,
                    Jsonb(found.region.model_dump()) if found.region else None,
                    Jsonb(found.data.model_dump()),
                    found.confidence,
                    list(found.warnings),
                )
                for position, found in enumerate(result.questions, start=1)
            ],
        )
        _create_exam(cursor, job, result.exam)
    return True


def _add_pictures(
    cursor: psycopg.Cursor[tuple[object, ...]], owner_id: uuid.UUID, pictures: dict[uuid.UUID, StoredFile]
) -> None:
    cursor.executemany(
        """
        insert into question_assets (id, owner_id, storage_key, mime_type, byte_size)
        values (%s, %s, %s, %s, %s)
        """,
        [
            (
                asset_id,
                owner_id,
                file.key,
                "image/png" if file.path.suffix == ".png" else "image/jpeg",
                file.path.stat().st_size,
            )
            for asset_id, file in pictures.items()
        ],
    )


def _create_exam(cursor: psycopg.Cursor[tuple[object, ...]], job: Job, exam: ExtractedExam) -> None:
    """
    A draft without questions, if the owner asked for one. The web application adds each question when
    its owner approves it. It is official if the owner said the document is an official paper. A title or
    a duration that the owner typed wins over the document's. Subject and grade are what the document
    states, or else what the owner chose for its questions; without a title, the name of the file stands
    in for it.
    """
    cursor.execute(
        """
        update document_imports set details = details || jsonb_build_object(
          'subjectId', subject.id, 'gradeId', grade.id,
          'curriculumId', null, 'topicId', null, 'subtopicId', null
        )
        from subjects subject, grades grade, (
          select
            coalesce((
              select id from subjects
              where lower(name) = %(subject)s and (owner_id is null or owner_id = %(owner)s)
              order by owner_id nulls last limit 1
            ), (details ->> 'subjectId')::uuid) as subject_id,
            coalesce(
              (select id from grades where level = %(grade)s), (details ->> 'gradeId')::uuid
            ) as grade_id
          from document_imports where id = %(id)s
        ) wanted
        where document_imports.id = %(id)s and create_exam
          and subject.id = wanted.subject_id and grade.id = wanted.grade_id
          and (details ->> 'subjectId', details ->> 'gradeId') <> (subject.id::text, grade.id::text)
        """,
        {
            "id": job.id,
            "owner": job.owner_id,
            "subject": subject_name(exam.subject),
            "grade": exam.grade,
        },
    )
    cursor.execute(
        """
        with created as (
          insert into exams (
            created_by, title, description, subject_id, grade_id, mode, duration_minutes,
            max_attempts, shuffle_questions, shuffle_options, result_release, allow_review,
            is_official
          )
          select
            owner_id,
            coalesce(
              details ->> 'examTitle', %(title)s,
              nullif(btrim(regexp_replace(file_name, '[.][A-Za-z]{3,4}$', '')), ''), file_name
            ),
            %(instructions)s, (details ->> 'subjectId')::uuid, (details ->> 'gradeId')::uuid,
            (case when minutes is null then 'homework' else 'timed' end)::exam_mode,
            minutes, 1, false, false, 'immediate', true,
            coalesce((details ->> 'official')::boolean, false)
          from (
            select *, coalesce((details ->> 'durationMinutes')::int, %(minutes)s::int) as minutes
            from document_imports
          ) document
          where id = %(id)s and create_exam
          returning id
        )
        update document_imports set exam_id = created.id from created where document_imports.id = %(id)s
        """,
        {
            "id": job.id,
            "title": exam.title,
            "instructions": exam.instructions,
            "minutes": exam.duration_minutes,
        },
    )


def claim_answers(connection: Connection) -> AnswerJob | None:
    """The oldest file of answers that is waiting, taken as `claim` takes a document."""
    connection.execute(
        """
        update import_answer_files set status = 'failed', error_code = 'timeout', finished_at = now()
        where status = 'processing' and started_at < now() - %s and attempts >= %s
        """,
        (STALE, MAX_ATTEMPTS),
    )
    with connection.cursor(row_factory=class_row(AnswerJob)) as cursor:
        return cursor.execute(
            """
            update import_answer_files
            set status = 'processing', attempts = attempts + 1, started_at = now()
            where id = (
              select id from import_answer_files
              where status = 'queued' or (status = 'processing' and started_at < now() - %s)
              order by created_at limit 1 for update skip locked
            )
            returning id, file_type::text, storage_key, attempts
            """,
            (STALE,),
        ).fetchone()


def release_answers(connection: Connection, job: AnswerJob, *, counts: bool) -> None:
    connection.execute(
        "update import_answer_files set status = 'queued', attempts = attempts - %s, started_at = null"
        f" where {_IS_OURS}",
        (0 if counts else 1, job.id, job.attempts),
    )


def fail_answers(connection: Connection, job: AnswerJob, code: FailureCode) -> None:
    connection.execute(
        "update import_answer_files set status = 'failed', error_code = %s, finished_at = now()"
        f" where {_IS_OURS}",
        (code, job.id, job.attempts),
    )


def finish_answers(
    connection: Connection,
    job: AnswerJob,
    method: Method,
    answers: list[FoundAnswer],
) -> None:
    """Writes only what the file says, into this table. A person decides what becomes an answer."""
    connection.execute(
        "update import_answer_files set status = 'ready', method = %s, answers = %s, finished_at = now()"
        f" where {_IS_OURS}",
        (method, Jsonb([each.model_dump() for each in answers]), job.id, job.attempts),
    )


@dataclass(frozen=True)
class SuggestionJob:
    """Questions without an answer, about which a language model is to be asked."""

    id: uuid.UUID
    import_id: uuid.UUID
    owner_id: uuid.UUID
    attempts: int
    questions: list[dict[str, object]]
    """As `AskedQuestion` reads them."""
    subject_id: uuid.UUID | None = None

    def asked(self) -> list[AskedQuestion]:
        return [AskedQuestion.model_validate(each) for each in self.questions]


def claim_suggestions(connection: Connection) -> SuggestionJob | None:
    """The oldest request for suggestions that is waiting, taken as `claim` takes a document."""
    connection.execute(
        """
        update import_answer_suggestions
        set status = 'failed', error_code = 'timeout', finished_at = now()
        where status = 'processing' and started_at < now() - %s and attempts >= %s
        """,
        (STALE, MAX_ATTEMPTS),
    )
    with connection.cursor(row_factory=class_row(SuggestionJob)) as cursor:
        return cursor.execute(
            """
            update import_answer_suggestions
            set status = 'processing', attempts = attempts + 1, started_at = now()
            where id = (
              select id from import_answer_suggestions
              where status = 'queued' or (status = 'processing' and started_at < now() - %s)
              order by created_at limit 1 for update skip locked
            )
            returning id, import_id, owner_id, attempts, questions, subject_id
            """,
            (STALE,),
        ).fetchone()


def page_image_keys(connection: Connection, job: SuggestionJob) -> dict[int, str]:
    """Where the pictures of the document's pages are, by page number. A Word file has none."""
    rows = connection.execute(
        "select number, image_key from document_import_pages"
        " where import_id = %s and owner_id = %s and image_key is not null",
        (job.import_id, job.owner_id),
    ).fetchall()
    return {int(str(number)): str(key) for number, key in rows}


def picture_files(
    connection: Connection, job: SuggestionJob, ids: list[uuid.UUID]
) -> dict[str, tuple[str, str]]:
    """The key and type of each of the owner's pictures among `ids`. Nobody else's."""
    rows = connection.execute(
        "select id, storage_key, mime_type from question_assets where owner_id = %s and id = any(%s)",
        (job.owner_id, ids),
    ).fetchall()
    return {str(asset_id): (str(key), str(mime)) for asset_id, key, mime in rows}


def release_suggestions(connection: Connection, job: SuggestionJob, *, counts: bool) -> None:
    connection.execute(
        "update import_answer_suggestions"
        " set status = 'queued', attempts = attempts - %s, started_at = null"
        f" where {_IS_OURS}",
        (0 if counts else 1, job.id, job.attempts),
    )


def fail_suggestions(connection: Connection, job: SuggestionJob, code: FailureCode) -> None:
    connection.execute(
        "update import_answer_suggestions set status = 'failed', error_code = %s, finished_at = now()"
        f" where {_IS_OURS}",
        (code, job.id, job.attempts),
    )


def finish_suggestions(
    connection: Connection, job: SuggestionJob, model: str, suggestions: list[SuggestedAnswer]
) -> None:
    """Writes into this table only. No question and no answer key is touched: a person decides."""
    connection.execute(
        "update import_answer_suggestions"
        " set status = 'ready', model = %s, suggestions = %s, finished_at = now()"
        f" where {_IS_OURS}",
        (model, Jsonb([each.model_dump() for each in suggestions]), job.id, job.attempts),
    )


def claim_reread(connection: Connection) -> RereadJob | None:
    """
    The oldest question that is waiting to be read again, taken as `claim` takes a document. What is
    read is the original of a PDF with letters of its own, and else the picture of the page, which is
    straight already.
    """
    connection.execute(
        """
        update import_question_rereads
        set status = 'failed', error_code = 'timeout', finished_at = now()
        where status = 'processing' and started_at < now() - %s and attempts >= %s
        """,
        (STALE, MAX_ATTEMPTS),
    )
    with connection.cursor(row_factory=class_row(RereadJob)) as cursor:
        return cursor.execute(
            """
            with taken as (
              update import_question_rereads
              set status = 'processing', attempts = attempts + 1, started_at = now()
              where id = (
                select id from import_question_rereads
                where status = 'queued' or (status = 'processing' and started_at < now() - %s)
                order by created_at limit 1 for update skip locked
              )
              returning *
            )
            select taken.id, taken.owner_id, taken.attempts,
              case
                when taken.storage_key is not null then taken.file_type::text
                when original.file_type = 'pdf' and not page.is_scanned then 'pdf'
                when page.image_key is not null then 'jpeg'
              end as file_type,
              case
                when taken.storage_key is not null then taken.storage_key
                when original.file_type = 'pdf' and not page.is_scanned then original.storage_key
                else page.image_key
              end as storage_key,
              taken.page_number as page, taken.region, question.data ->> 'number' as number
            from taken
            join document_imports original on original.id = taken.import_id
            left join document_import_pages page
              on page.import_id = taken.import_id and page.number = taken.page_number
            left join extracted_questions question on question.id = taken.found_id
            """,
            (STALE,),
        ).fetchone()


def release_reread(connection: Connection, job: RereadJob, *, counts: bool) -> None:
    connection.execute(
        "update import_question_rereads"
        " set status = 'queued', attempts = attempts - %s, started_at = null"
        f" where {_IS_OURS}",
        (0 if counts else 1, job.id, job.attempts),
    )


def fail_reread(connection: Connection, job: RereadJob, code: FailureCode) -> None:
    connection.execute(
        "update import_question_rereads set status = 'failed', error_code = %s, finished_at = now()"
        f" where {_IS_OURS}",
        (code, job.id, job.attempts),
    )


def finish_reread(
    connection: Connection,
    job: RereadJob,
    found: FoundQuestion,
    pictures: dict[uuid.UUID, StoredFile],
) -> bool:
    """
    Keeps what was read beside the question, which stays as it is until its owner takes it over. False
    if the job is no longer this worker's.
    """
    with connection.transaction(), connection.cursor() as cursor:
        cursor.execute(
            "update import_question_rereads set status = 'ready', data = %s, confidence = %s,"
            f" warnings = %s, finished_at = now() where {_IS_OURS}",
            (
                Jsonb(found.data.model_dump()),
                found.confidence,
                list(found.warnings),
                job.id,
                job.attempts,
            ),
        )
        if cursor.rowcount == 0:
            return False
        _add_pictures(cursor, job.owner_id, pictures)
    return True
