"""
`python -m document_worker.restore` puts a backup into an empty project whose migrations are applied.
`docs/BACKUPS.md` explains it. Everything it needs comes from environment variables, so that it cannot
write to the project that the worker itself serves.
"""

import argparse
import getpass
import json
import os
import shutil
import subprocess
import tarfile
import tempfile
from pathlib import Path
from typing import Any, Protocol

from psycopg import sql

from .backup import migrations, table_file
from .encryption import Cipher
from .jobs import Connection, connect
from .settings import StorageSettings
from .storage import Storage


def restore_rows(connection: Connection, folder: Path, manifest: dict[str, Any]) -> None:
    """All or nothing."""
    if migrations(connection) != manifest["migrations"]:
        raise SystemExit(
            f"The backup was made with {len(manifest['migrations'])} migrations, and the database has "
            f"{len(migrations(connection))} or different ones. Apply those of the version that made it."
        )
    with connection.transaction():
        users = connection.execute("select count(*) from auth.users").fetchone()
        if users != (0,):
            raise SystemExit("The database has accounts already. Restore only into a new project.")
        # No triggers and no checking of references while the rows go in, in whatever order.
        connection.execute("set local session_replication_role = replica")
        # Migrations fill some tables; the backup has those rows too.
        ours = [t["name"] for t in manifest["tables"] if t["schema"] == "public"]
        connection.execute(
            sql.SQL("truncate {}").format(
                sql.SQL(", ").join(sql.Identifier("public", name) for name in [*ours, "student_sessions"])
            )
        )
        for table in manifest["tables"]:
            statement = sql.SQL("copy {} ({}) from stdin").format(
                sql.Identifier(table["schema"], table["name"]),
                sql.SQL(", ").join(map(sql.Identifier, table["columns"])),
            )
            with (
                connection.cursor() as cursor,
                (folder / table_file(table["schema"], table["name"])).open("rb") as file,
                cursor.copy(statement) as copy,
            ):
                while block := file.read(1024 * 1024):
                    copy.write(block)
        # Their keys stayed in the old project's Vault. They are entered again on the admin page.
        connection.execute("update ai_providers set secret_id = null, key_hint = null")
        connection.execute(
            "update app_settings set ai_provider = null, solver_provider = null, solver_model = null"
        )
        connection.execute("delete from ai_subject_models")


class Source(Protocol):
    def keys(self, prefix: str) -> list[str]: ...

    def fetch(self, key: str, path: Path) -> bool: ...


class Download:
    """
    The backup folder as downloaded from the destination, such as from Google Drive: a folder with
    `database` and `files-...` in it. In names from Drive, `~` stands for `/`.
    """

    def __init__(self, folder: Path, name: str) -> None:
        self._folder = folder
        self._name = name

    def _files(self) -> dict[str, Path]:
        return {
            f"{self._name}/{path.relative_to(self._folder).as_posix().replace('~', '/')}": path
            for path in self._folder.rglob("*")
            if path.is_file()
        }

    def keys(self, prefix: str) -> list[str]:
        return sorted(key for key in self._files() if key.startswith(prefix))

    def fetch(self, key: str, path: Path) -> bool:
        found = self._files().get(key)
        if found is not None:
            shutil.copyfile(found, path)
        return found is not None


DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"


def content_type(path: Path) -> str:
    """Of the kinds of files that the app stores, decided by their first bytes, as it does itself."""
    with path.open("rb") as file:
        start = file.read(1024)
    if start.startswith(b"\x89PNG"):
        return "image/png"
    if start.startswith(b"\xff\xd8\xff"):
        return "image/jpeg"
    if start.startswith(b"RIFF") and start[8:12] == b"WEBP":
        return "image/webp"
    if b"%PDF-" in start:
        return "application/pdf"
    # The only kind of ZIP archive that can be uploaded.
    return DOCX if start.startswith(b"PK\x03\x04") else "application/octet-stream"


def restore_files(source: Source, target: Storage, cipher: Cipher, files: dict[str, str]) -> None:
    with tempfile.TemporaryDirectory(prefix="restore-") as temporary:
        sealed, plain = Path(temporary) / "file.gpg", Path(temporary) / "file"
        for key, stored in files.items():
            if not source.fetch(stored, sealed):
                raise SystemExit(f"The backup no longer has {stored}")
            cipher.decrypt(sealed, plain)
            target.put_file(plain, key, content_type(plain))


def _storage(prefix: str) -> Storage | None:
    names = [f"{prefix}{name}" for name in ("ENDPOINT", "BUCKET", "ACCESS_KEY_ID", "SECRET_ACCESS_KEY")]
    values = [os.environ.get(name, "").strip() for name in names]
    if not any(values):
        return None
    if not all(values):
        raise SystemExit(f"Set all of: {', '.join(names)}")
    endpoint, bucket, access_key_id, secret_access_key = values
    region = os.environ.get(f"{prefix}REGION", "").strip() or "auto"
    return Storage(StorageSettings(endpoint, bucket, access_key_id, secret_access_key, region))


def main() -> None:
    parser = argparse.ArgumentParser(prog="python -m document_worker.restore", description=__doc__)
    parser.add_argument("backup", nargs="?", help="which one, as --list names it; else the newest")
    parser.add_argument("--list", action="store_true", help="only list the backups")
    parser.add_argument("--from", dest="download", type=Path, help="a downloaded copy of the backup folder")
    arguments = parser.parse_args()
    folder = os.environ.get("BACKUP_FOLDER", "").strip().strip("/") or "studyflow"
    source: Source | None
    if arguments.download:
        source = Download(arguments.download, folder)
    else:
        source = _storage("BACKUP_")
    if source is None:
        raise SystemExit("Set BACKUP_ENDPOINT and the other variables of the destination, or use --from")
    backups = sorted(source.keys(f"{folder}/database/"))
    if arguments.list:
        print("\n".join(backups) or "No backups")
        return
    key = arguments.backup or (backups[-1] if backups else None)
    if key not in backups:
        raise SystemExit("There is no such backup; see --list")
    url = os.environ.get("RESTORE_DATABASE_URL", "").strip()
    if not url:
        raise SystemExit("Set RESTORE_DATABASE_URL to the new project's database")
    target = _storage("RESTORE_R2_")
    password = os.environ.get("BACKUP_PASSWORD") or getpass.getpass("Backup password: ")

    with tempfile.TemporaryDirectory(prefix="restore-") as temporary, Cipher(password) as cipher:
        work = Path(temporary)
        print(f"Restoring {key}")
        if not source.fetch(key, work / "backup.gpg"):
            raise SystemExit("The backup is gone")
        try:
            cipher.decrypt(work / "backup.gpg", work / "backup.tar.gz")
        except subprocess.CalledProcessError:
            raise SystemExit("Wrong password, or the file is damaged") from None
        with tarfile.open(work / "backup.tar.gz") as tar:
            tar.extractall(work / "rows", filter="data")
        manifest = json.loads((work / "rows" / "manifest.json").read_text())
        with connect(url) as connection:
            restore_rows(connection, work / "rows", manifest)
        print("The database is restored.")
        if target is None:
            print(f"RESTORE_R2_* is not set, so the {len(manifest['files'])} files were not restored.")
        else:
            restore_files(source, target, cipher, manifest["files"])
            print(f"{len(manifest['files'])} files are restored.")


if __name__ == "__main__":
    main()
