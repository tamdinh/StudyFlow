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
from .model import FileType, FoundQuestion, Method, Page

MAX_ATTEMPTS = 3
STALE = datetime.timedelta(minutes=45)
"""Longer than any import takes. A worker that has not finished by then has died."""

type Connection = psycopg.Connection[tuple[object, ...]]


@dataclass(frozen=True)
class Job:
    id: uuid.UUID
    owner_id: uuid.UUID
    file_type: FileType
    storage_key: str
    attempts: int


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
    page_files: dict[int, StoredFile] = field(default_factory=dict)
    pictures: dict[uuid.UUID, StoredFile] = field(default_factory=dict)

    def files(self) -> Sequence[StoredFile]:
        return [*self.page_files.values(), *self.pictures.values()]


def connect(url: str) -> Connection:
    # Supabase's transaction pooler does not support prepared statements.
    return psycopg.connect(url, autocommit=True, prepare_threshold=None, connect_timeout=10)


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
            returning id, owner_id, file_type::text, storage_key, attempts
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
            "update document_imports set status = 'ready', method = %s, model = %s, finished_at = now()"
            f" where {_IS_OURS}",
            (result.method, result.model, job.id, job.attempts),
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
                    "\n".join(line.text for line in page.lines).replace("\0", ""),
                    page.scanned_accuracy is not None,
                    file.key if (file := result.page_files.get(page.number)) else None,
                )
                for page in result.pages
            ],
        )
        cursor.executemany(
            """
            insert into question_assets (id, owner_id, storage_key, mime_type, byte_size)
            values (%s, %s, %s, %s, %s)
            """,
            [
                (
                    asset_id,
                    job.owner_id,
                    file.key,
                    "image/png" if file.path.suffix == ".png" else "image/jpeg",
                    file.path.stat().st_size,
                )
                for asset_id, file in result.pictures.items()
            ],
        )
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
    return True
