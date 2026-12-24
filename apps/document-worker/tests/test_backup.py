"""
Run with `pytest -m database`, after `pnpm supabase:start` and `pnpm db:migrate`. The buckets are in
memory; the database, its Vault and gpg are real.
"""

import json
import os
import shutil
import subprocess
import tarfile
import uuid
from pathlib import Path
from urllib.parse import urlsplit

import psycopg
import pytest
from fake_google import Drive

from document_worker import backup, drive, jobs, restore
from document_worker.encryption import Cipher
from document_worker.errors import TemporaryFailure
from document_worker.settings import StorageSettings

PASSWORD = "a long backup password"
PICTURE = b"\x89PNG, a private picture"
SOURCE = StorageSettings("http://app.example", "app", "id", "secret")


class Bucket:
    def __init__(self) -> None:
        self.objects: dict[str, tuple[bytes, str]] = {}
        self.is_broken = False

    def keys(self, prefix: str = "") -> list[str]:
        if self.is_broken:
            raise TemporaryFailure
        return sorted(key for key in self.objects if key.startswith(prefix))

    def fetch(self, key: str, path: Path) -> bool:
        if key not in self.objects:
            return False
        path.write_bytes(self.objects[key][0])
        return True

    def put_file(self, path: Path, key: str, content_type: str = "application/octet-stream") -> None:
        if self.is_broken:
            raise TemporaryFailure
        self.objects[key] = (path.read_bytes(), content_type)

    def delete(self, key: str) -> None:
        self.objects.pop(key, None)


@pytest.fixture
def database():
    url = os.environ["DATABASE_URL"]
    # These tests write, so they refuse any database that is not on this machine.
    assert urlsplit(url).hostname in ("localhost", "127.0.0.1")
    with jobs.connect(url) as connection:

        def clear() -> None:
            connection.execute("delete from backup_runs")
            connection.execute(
                "delete from vault.secrets where id in (select unnest(array[secret_key_id, password_id,"
                " google_client_secret_id, google_token_id]) from backup_settings)"
            )
            connection.execute("delete from backup_settings")

        clear()
        yield connection
        clear()


@pytest.fixture
def buckets(monkeypatch: pytest.MonkeyPatch) -> dict[str, Bucket]:
    found = {"app": Bucket(), "backups": Bucket()}
    monkeypatch.setattr(backup, "Storage", lambda settings: found[settings.bucket])
    return found


@pytest.fixture
def account(database):
    user = uuid.uuid4()
    database.execute("insert into auth.users (id, email) values (%s, %s)", (user, f"{user}@example.com"))
    yield user
    database.execute("delete from auth.users where id = %s", (user,))


def set_up(database, *, keep: int = 14) -> None:
    database.execute(
        """
        insert into backup_settings
          (endpoint, region, bucket, folder, access_key_id, secret_key_id, password_id, keep)
        values ('http://backups.example', 'auto', 'backups', 'studyflow', 'id',
          vault.create_secret('secret'), vault.create_secret(%s), %s)
        """,
        (PASSWORD, keep),
    )


def set_up_drive(database, *, token: str | None) -> None:
    database.execute(
        """
        insert into backup_settings (destination, folder, google_client_id, google_client_secret_id,
          google_token_id, password_id)
        values ('google_drive', 'StudyFlow', 'id', vault.create_secret('secret'),
          case when %(token)s::text is not null then vault.create_secret(%(token)s) end,
          vault.create_secret(%(password)s))
        """,
        {"token": token, "password": PASSWORD},
    )


def back_up(database) -> tuple[str, str | None, str | None]:
    database.execute("insert into backup_runs (status) values ('queued')")
    backup.run_due(database, SOURCE)
    return database.execute(
        "select status, error_code, object_key from backup_runs order by created_at desc limit 1"
    ).fetchone()


def add(bucket: Bucket, key: str, body: bytes) -> None:
    bucket.objects[key] = (body, "image/png")


def test_a_due_schedule_queues_one_backup(database):
    set_up(database)
    database.execute(
        "update backup_settings set frequency = 'daily', next_run_at = now() - interval '3 days 1 hour'"
    )
    backup.schedule(database)
    backup.schedule(database)
    assert database.execute("select status from backup_runs").fetchall() == [("queued",)]
    # The missed days are not made up one by one, and the hour stays.
    wait = database.execute(
        "select extract(epoch from next_run_at - now()) / 3600 from backup_settings"
    ).fetchone()
    assert 22.9 < wait[0] <= 23


def test_nothing_is_scheduled_while_it_is_off(database):
    set_up(database)
    backup.schedule(database)
    assert database.execute("select count(*) from backup_runs").fetchone() == (0,)


@pytest.mark.skipif(not shutil.which("gpg"), reason="needs gpg")
def test_a_backup_can_be_restored(database, buckets, account, tmp_path: Path):
    set_up(database)
    add(buckets["app"], "question-assets/a", PICTURE)

    status, error, key = back_up(database)

    assert (status, error) == ("done", None)
    stored = buckets["backups"].objects
    assert len(stored) == 2
    assert not any(PICTURE in body or b"@example.com" in body for body, _ in stored.values())

    with Cipher(PASSWORD) as cipher:
        (tmp_path / "backup.gpg").write_bytes(stored[key][0])
        cipher.decrypt(tmp_path / "backup.gpg", tmp_path / "backup.tar.gz")
        with tarfile.open(tmp_path / "backup.tar.gz") as tar:
            tar.extractall(tmp_path / "rows", filter="data")
        manifest = json.loads((tmp_path / "rows" / "manifest.json").read_text())
        target = Bucket()
        restore.restore_files(buckets["backups"], target, cipher, manifest["files"])
    assert target.objects == {"question-assets/a": (PICTURE, "image/png")}

    names = {(table["schema"], table["name"]) for table in manifest["tables"]}
    assert {("auth", "users"), ("auth", "identities"), ("public", "profiles")} <= names
    assert not {name for _, name in names} & {*backup.LEFT_OUT, "sessions", "refresh_tokens"}

    # Into "an empty project": this database without its accounts, and everything undone at the end.
    count = "select (select count(*) from auth.users), (select count(*) from public.grades)"
    before = database.execute(count).fetchone()
    with database.transaction(force_rollback=True):
        with pytest.raises(SystemExit, match="accounts already"):
            restore.restore_rows(database, tmp_path / "rows", manifest)
        database.execute("truncate auth.users cascade")
        restore.restore_rows(database, tmp_path / "rows", manifest)
        assert database.execute(count).fetchone() == before
        assert database.execute("select id from auth.users where id = %s", (account,)).fetchone()


def test_another_version_of_the_schema_is_refused(database, tmp_path: Path):
    with pytest.raises(SystemExit, match="migrations"):
        restore.restore_rows(database, tmp_path, {"migrations": ["another"], "tables": []})


def test_every_table_is_copied_or_left_out(database):
    """A sequence would need its value in the backup too."""
    assert database.execute("select count(*) from pg_sequences where schemaname = 'public'").fetchone() == (
        0,
    )


@pytest.mark.skipif(not shutil.which("gpg"), reason="needs gpg")
def test_a_wrong_password_opens_nothing(tmp_path: Path):
    (tmp_path / "plain").write_bytes(b"rows")
    with Cipher(PASSWORD) as cipher:
        cipher.encrypt(tmp_path / "plain", tmp_path / "sealed")
    with Cipher("another long password") as cipher, pytest.raises(subprocess.CalledProcessError):
        cipher.decrypt(tmp_path / "sealed", tmp_path / "opened")


@pytest.mark.skipif(not shutil.which("gpg"), reason="needs gpg")
def test_old_backups_go_with_the_files_that_only_they_had(database, buckets):
    set_up(database, keep=1)
    add(buckets["app"], "kept", b"1")
    add(buckets["app"], "removed-later", b"2")
    _, _, first = back_up(database)

    buckets["app"].delete("removed-later")
    # Archive names have the time to the second.
    database.execute("select pg_sleep(1.1)")
    _, _, second = back_up(database)

    left = buckets["backups"].keys()
    assert first not in left and second in left
    assert [key.rsplit("/", 1)[1] for key in left if "/files-" in key] == ["kept.gpg"]
    assert database.execute("select count(*) from backup_runs").fetchone() == (1,)


@pytest.mark.parametrize(("broken", "code"), [("app", "source"), ("backups", "destination")])
def test_a_failure_says_where(database, buckets, broken: str, code: str):
    set_up(database)
    add(buckets["app"], "a", b"1")
    buckets[broken].is_broken = True
    status, error, key = back_up(database)
    assert (status, error, key) == ("failed", code, None)


@pytest.mark.skipif(not shutil.which("gpg"), reason="needs gpg")
def test_a_backup_to_google_drive_can_be_restored_from_a_download(
    database, buckets, monkeypatch: pytest.MonkeyPatch, tmp_path: Path
):
    google = Drive()
    monkeypatch.setattr(drive, "TOKEN_URL", f"{google.url}/token")
    monkeypatch.setattr(drive, "API_URL", google.url)
    monkeypatch.setattr(drive, "UPLOAD_URL", f"{google.url}/upload")
    monkeypatch.setenv("no_proxy", "127.0.0.1")
    try:
        set_up_drive(database, token="refresh")
        add(buckets["app"], "document-imports/u/i/original", PICTURE)

        status, error, key = back_up(database)

        assert (status, error) == ("done", None)
        # As if the folder had been downloaded from Drive.
        download = tmp_path / "StudyFlow"
        for path, body in google.paths().items():
            file = tmp_path / path
            file.parent.mkdir(parents=True, exist_ok=True)
            file.write_bytes(body)
        source = restore.Download(download, "StudyFlow")
        assert source.keys("StudyFlow/database/") == [key]
        assert source.fetch(key, tmp_path / "backup.gpg")
        with Cipher(PASSWORD) as cipher:
            cipher.decrypt(tmp_path / "backup.gpg", tmp_path / "backup.tar.gz")
            with tarfile.open(tmp_path / "backup.tar.gz") as tar:
                tar.extractall(tmp_path / "rows", filter="data")
            files = json.loads((tmp_path / "rows" / "manifest.json").read_text())["files"]
            target = Bucket()
            restore.restore_files(source, target, cipher, files)
        assert target.objects == {"document-imports/u/i/original": (PICTURE, "image/png")}
    finally:
        google.close()


def test_google_drive_has_to_be_connected(database, buckets):
    set_up_drive(database, token=None)
    assert back_up(database)[:2] == ("failed", "google_auth")


def test_a_backup_without_settings_fails(database, buckets):
    assert back_up(database)[:2] == ("failed", "setup")


def test_a_lost_backup_does_not_block_the_next(database):
    database.execute(
        "insert into backup_runs (status, started_at) values ('running', now() - interval '4 hours')"
    )
    assert backup.claim(database) is None
    assert database.execute("select status, error_code from backup_runs").fetchone() == (
        "failed",
        "interrupted",
    )
    with pytest.raises(psycopg.errors.UniqueViolation):
        database.execute("insert into backup_runs (status) values ('queued'), ('queued')")
