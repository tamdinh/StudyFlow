from collections.abc import Iterator
from pathlib import Path

import pytest
from fake_google import Drive

from document_worker import drive as google


@pytest.fixture
def fake(monkeypatch: pytest.MonkeyPatch) -> Iterator[Drive]:
    server = Drive()
    monkeypatch.setattr(google, "TOKEN_URL", f"{server.url}/token")
    monkeypatch.setattr(google, "API_URL", server.url)
    monkeypatch.setattr(google, "UPLOAD_URL", f"{server.url}/upload")
    # The requests stay on this machine.
    monkeypatch.setenv("no_proxy", "127.0.0.1")
    yield server
    server.close()


def client() -> google.GoogleDrive:
    return google.GoogleDrive("id", "secret", "refresh", sleep=lambda seconds: None)


def file(tmp_path: Path, body: bytes) -> Path:
    path = tmp_path / "file"
    path.write_bytes(body)
    return path


def test_files_are_kept_in_folders_and_found_again(fake: Drive, tmp_path: Path):
    client().put_file(file(tmp_path, b"one"), "StudyFlow/files-1/assets/a/b.gpg")
    client().put_file(file(tmp_path, b"two"), "StudyFlow/files-1/c.gpg")

    assert fake.paths() == {
        "StudyFlow/files-1/assets~a~b.gpg": b"one",
        "StudyFlow/files-1/c.gpg": b"two",
    }
    # Another client finds the folders instead of making them again.
    fake.page_size = 1
    assert client().keys("StudyFlow/files-1/") == [
        "StudyFlow/files-1/assets/a/b.gpg",
        "StudyFlow/files-1/c.gpg",
    ]

    client().delete("StudyFlow/files-1/assets/a/b.gpg")
    client().delete("StudyFlow/files-1/never-there.gpg")
    assert list(fake.paths()) == ["StudyFlow/files-1/c.gpg"]


def test_a_name_with_a_quote_is_looked_for_as_it_is(fake: Drive):
    assert google._quoted("Tam's \\ backups") == "'Tam\\'s \\\\ backups'"


def test_it_waits_when_google_asks_and_renews_an_old_token(fake: Drive, tmp_path: Path):
    drive = client()
    drive.put_file(file(tmp_path, b"one"), "StudyFlow/database/1.gpg")
    fake.tokens_given += 1  # The access token it holds is over.
    fake.failures = [(403, "userRateLimitExceeded"), (503, "backendError")]
    drive.put_file(file(tmp_path, b"two"), "StudyFlow/database/2.gpg")
    assert fake.paths()["StudyFlow/database/2.gpg"] == b"two"


@pytest.mark.parametrize(
    ("status", "reason", "code"),
    [(403, "storageQuotaExceeded", "drive_full"), (403, "insufficientFilePermissions", None)],
)
def test_a_refusal_says_why(fake: Drive, status: int, reason: str, code: str | None):
    fake.failures = [(status, reason)]
    with pytest.raises(google.DriveFailure) as failure:
        client().keys("StudyFlow/database/")
    assert failure.value.code == code


def test_access_that_was_taken_back_asks_to_connect_again(fake: Drive):
    fake.refused_token = True
    with pytest.raises(google.DriveFailure) as failure:
        client().keys("StudyFlow/database/")
    assert failure.value.code == "google_auth"
