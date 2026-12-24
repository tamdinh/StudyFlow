"""
Backups of the database and of the uploaded files, encrypted, to S3 storage or to Google Drive.
The admin page sets where and when; the queue and the history are the table `backup_runs`.

At the destination, inside the folder that the administrator chose:

    database/<UTC time>.tar.gz.gpg    every backup: the rows of the database, and which files it has
    files-<password version>/<key>.gpg    each uploaded file, copied once

Only the rows are in a backup. The tables come from the migrations, which `restore.py` asks for.
"""

import contextlib
import datetime
import json
import logging
import tarfile
import tempfile
import uuid
from collections.abc import Iterator
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Protocol

import psycopg
from psycopg import sql
from psycopg.rows import class_row

from .drive import DriveFailure, GoogleDrive
from .encryption import Cipher
from .errors import TemporaryFailure
from .jobs import Connection
from .settings import StorageSettings
from .storage import Storage

log = logging.getLogger("document_worker")

STALE = datetime.timedelta(hours=3)
"""A backup that is still running after this long has lost its worker."""

AUTH_TABLES = ["users", "identities", "mfa_factors"]
"""The accounts. Sessions are left out: after a restore everyone logs in again."""

LEFT_OUT = ["backup_settings", "backup_runs", "student_sessions"]
"""The backups' own tables, whose secrets stay in this project's Vault, and sessions."""


class Place(Protocol):
    """Where the backups go."""

    def keys(self, prefix: str) -> list[str]: ...

    def put_file(self, path: Path, key: str) -> None: ...

    def delete(self, key: str) -> None: ...


@dataclass(frozen=True)
class Destination:
    """What the admin page stores. The fields of the kind that is not chosen do not matter."""

    destination: str
    folder: str
    password: str | None
    password_version: uuid.UUID
    keep: int
    endpoint: str | None
    region: str | None
    bucket: str | None
    access_key_id: str | None
    secret_access_key: str | None
    google_client_id: str | None
    google_client_secret: str | None
    google_refresh_token: str | None

    def place(self) -> Place:
        if self.destination == "google_drive":
            if not (self.google_client_id and self.google_client_secret and self.google_refresh_token):
                raise BackupFailed("google_auth")
            return GoogleDrive(self.google_client_id, self.google_client_secret, self.google_refresh_token)
        if not (self.endpoint and self.bucket and self.access_key_id and self.secret_access_key):
            raise BackupFailed("setup")
        return Storage(
            StorageSettings(
                self.endpoint,
                self.bucket,
                self.access_key_id,
                self.secret_access_key,
                self.region or "auto",
            )
        )


class BackupFailed(Exception):
    """`code` is what the admin page explains."""

    def __init__(self, code: str) -> None:
        super().__init__(code)
        self.code = code


@contextlib.contextmanager
def _stage(code: str) -> Iterator[None]:
    try:
        yield
    except DriveFailure as error:
        # Google says more than that it did not work.
        raise BackupFailed(error.code or code) from error
    except (TemporaryFailure, psycopg.Error) as error:
        raise BackupFailed(code) from error


def schedule(connection: Connection) -> None:
    """Queues a backup when one is due, and sets the date of the next."""
    connection.execute(
        """
        with due as (
          update backup_settings set next_run_at = next_run_at + wanted.step * (
            floor(extract(epoch from now() - next_run_at) / extract(epoch from wanted.step)) + 1
          )
          from (
            select case frequency when 'weekly' then interval '7 days' else interval '1 day' end as step
            from backup_settings
          ) wanted
          where frequency <> 'off' and next_run_at <= now()
          returning 1
        )
        insert into backup_runs (status) select 'queued' from due on conflict do nothing
        """
    )


def claim(connection: Connection) -> uuid.UUID | None:
    connection.execute(
        """
        update backup_runs set status = 'failed', error_code = 'interrupted', finished_at = now()
        where status = 'running' and started_at < now() - %s
        """,
        (STALE,),
    )
    row = connection.execute(
        """
        update backup_runs set status = 'running', started_at = now()
        where id = (select id from backup_runs where status = 'queued' for update skip locked limit 1)
        returning id
        """
    ).fetchone()
    return row[0] if row else None  # type: ignore[return-value]


def read_destination(connection: Connection) -> Destination | None:
    with connection.cursor(row_factory=class_row(Destination)) as cursor:
        return cursor.execute(
            """
            select s.destination, s.folder, p.decrypted_secret as password, s.password_version, s.keep,
              s.endpoint, s.region, s.bucket, s.access_key_id, k.decrypted_secret as secret_access_key,
              s.google_client_id, c.decrypted_secret as google_client_secret,
              t.decrypted_secret as google_refresh_token
            from backup_settings s
            left join vault.decrypted_secrets p on p.id = s.password_id
            left join vault.decrypted_secrets k on k.id = s.secret_key_id
            left join vault.decrypted_secrets c on c.id = s.google_client_secret_id
            left join vault.decrypted_secrets t on t.id = s.google_token_id
            """
        ).fetchone()


def _tables(connection: Connection) -> list[tuple[str, str]]:
    rows = connection.execute(
        r"""
        select tablename from pg_tables
        where schemaname = 'public' and tablename <> all(%s) and tablename not like 'test\_%%'
        order by tablename
        """,
        (LEFT_OUT,),
    ).fetchall()
    return [*(("auth", name) for name in AUTH_TABLES), *(("public", str(name)) for (name,) in rows)]


def migrations(connection: Connection) -> list[str]:
    rows = connection.execute("select hash from drizzle.__drizzle_migrations order by created_at, id")
    return [str(row[0]) for row in rows.fetchall()]


def table_file(schema: str, name: str) -> str:
    return f"{schema}.{name}.copy"


def dump(connection: Connection, folder: Path) -> dict[str, Any]:
    """Writes every table's rows as of one moment, and says what it wrote."""
    with connection.transaction():
        connection.execute("set transaction isolation level repeatable read, read only")
        # Rather fail than leave out rows that a policy hides.
        connection.execute("set local row_security = off")
        tables = []
        for schema, name in _tables(connection):
            columns = [
                str(column)
                for (column,) in connection.execute(
                    """
                    select attname from pg_attribute
                    where attrelid = format('%%I.%%I', %s::text, %s::text)::regclass
                      and attnum > 0 and not attisdropped and attgenerated = ''
                    order by attnum
                    """,
                    (schema, name),
                ).fetchall()
            ]
            statement = sql.SQL("copy {} ({}) to stdout").format(
                sql.Identifier(schema, name), sql.SQL(", ").join(map(sql.Identifier, columns))
            )
            with (
                connection.cursor() as cursor,
                (folder / table_file(schema, name)).open("wb") as file,
                cursor.copy(statement) as copy,
            ):
                for block in copy:
                    file.write(block)
            tables.append({"schema": schema, "name": name, "columns": columns})
        return {"migrations": migrations(connection), "tables": tables}


def _mirror(
    source: Storage, destination: Place, cipher: Cipher, prefix: str, folder: Path
) -> dict[str, str]:
    """Copies the files that the destination does not have yet. Returns where each one is."""
    with _stage("destination"):
        there = set(destination.keys(prefix))
    with _stage("source"):
        keys = source.keys()
    plain, sealed = folder / "file", folder / "file.gpg"
    files = {}
    for key in keys:
        target = f"{prefix}{key}.gpg"
        if target not in there:
            with _stage("source"):
                found = source.fetch(key, plain)
            if not found:  # Deleted in the meantime.
                continue
            cipher.encrypt(plain, sealed)
            with _stage("destination"):
                destination.put_file(sealed, target)
        files[key] = target
    return files


def _create(
    connection: Connection, source: Storage | None, settings: Destination
) -> tuple[str, int, list[str]]:
    """Returns the archive's key, its size, and the files that belong to it."""
    if settings.password is None:
        raise BackupFailed("setup")
    destination = settings.place()
    now = datetime.datetime.now(datetime.UTC)
    key = f"{settings.folder}/database/{now:%Y-%m-%dT%H-%M-%SZ}.tar.gz.gpg"
    with tempfile.TemporaryDirectory(prefix="backup-") as temporary, Cipher(settings.password) as cipher:
        folder = Path(temporary)
        rows = folder / "rows"
        rows.mkdir()
        with _stage("database"):
            manifest = dump(connection, rows)
        # After the rows, so that every file that they name is there already.
        prefix = f"{settings.folder}/files-{settings.password_version.hex[:8]}/"
        files = _mirror(source, destination, cipher, prefix, folder) if source else {}
        (rows / "manifest.json").write_text(json.dumps({**manifest, "files": files}))
        archive, sealed = folder / "backup.tar.gz", folder / "backup.tar.gz.gpg"
        with tarfile.open(archive, "w:gz") as tar:
            for file in sorted(rows.iterdir()):
                tar.add(file, arcname=file.name)
        cipher.encrypt(archive, sealed)
        with _stage("destination"):
            destination.put_file(sealed, key)
        return key, sealed.stat().st_size, sorted(files.values())


def prune(connection: Connection, destination: Place, keep: int) -> None:
    """Deletes the backups beyond the newest `keep`, and the files that only they had."""
    connection.execute(
        "delete from backup_runs where status = 'failed' and created_at < now() - interval '90 days'"
    )
    done = connection.execute(
        "select id, object_key, files from backup_runs where status = 'done' order by finished_at desc"
    ).fetchall()
    kept: set[str] = {file for _, _, files in done[:keep] for file in files}  # type: ignore[attr-defined]
    for run_id, key, files in done[keep:]:
        for unused in [str(key), *(file for file in files if file not in kept)]:  # type: ignore[attr-defined]
            destination.delete(unused)
        connection.execute("delete from backup_runs where id = %s", (run_id,))


def run(connection: Connection, source: StorageSettings | None, run_id: uuid.UUID) -> None:
    """Makes the backup that was claimed, and records how it went."""
    code = "unexpected"
    try:
        settings = read_destination(connection)
        if settings is None:
            raise BackupFailed("setup")
        key, size, files = _create(connection, Storage(source) if source else None, settings)
    except SystemExit:
        # The container stops: the next worker does it.
        with contextlib.suppress(psycopg.Error):
            connection.execute(
                "update backup_runs set status = 'queued', started_at = null where id = %s", (run_id,)
            )
        raise
    except BackupFailed as error:
        code = error.code
        log.exception("Backup %s failed: %s", run_id, code)
    except Exception:
        log.exception("Backup %s failed", run_id)
    else:
        connection.execute(
            """
            update backup_runs
            set status = 'done', object_key = %s, size_bytes = %s, files = %s, finished_at = now()
            where id = %s
            """,
            (key, size, json.dumps(files), run_id),
        )
        log.info("Backup %s: %d bytes of rows, %d files", run_id, size, len(files))
        try:
            prune(connection, settings.place(), settings.keep)
        except TemporaryFailure:
            # The next backup tries again.
            log.exception("Old backups could not be deleted")
        return
    connection.execute(
        "update backup_runs set status = 'failed', error_code = %s, finished_at = now() where id = %s",
        (code, run_id),
    )


def run_due(connection: Connection, source: StorageSettings | None) -> None:
    schedule(connection)
    if run_id := claim(connection):
        log.info("Backup %s: started", run_id)
        run(connection, source, run_id)
