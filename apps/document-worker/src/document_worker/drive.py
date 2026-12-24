"""
Google Drive as a destination of backups, with the access that the administrator gave on the admin
page. The scope is `drive.file`: only files that this app made can be seen, so nothing else in the
account is ever read or deleted.

A key such as `studyflow/files-12ab/question-assets/x.gpg` is the file `question-assets~x.gpg` in the
folder `files-12ab` of the folder `studyflow`, so that a folder that is downloaded from Drive keeps the
names.
"""

import json
import time
import urllib.error
import urllib.parse
import urllib.request
from collections.abc import Callable
from pathlib import Path
from typing import Any

from .errors import TemporaryFailure

TOKEN_URL = "https://oauth2.googleapis.com/token"  # noqa: S105
API_URL = "https://www.googleapis.com/drive/v3"
UPLOAD_URL = "https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable"
FOLDER = "application/vnd.google-apps.folder"
SEPARATOR = "~"
ATTEMPTS = 5


class DriveFailure(TemporaryFailure):
    """`code` is what the admin page explains, or None for a failure without a known cause."""

    def __init__(self, code: str | None = None) -> None:
        super().__init__(code)
        self.code = code


def _reason(error: urllib.error.HTTPError) -> str:
    try:
        body = json.loads(error.read())
        problem = body["error"]
        # The token service answers with a word, the Drive API with a list of reasons.
        return str(problem if isinstance(problem, str) else problem["errors"][0]["reason"])
    except (ValueError, KeyError, IndexError, TypeError):
        return ""


def _quoted(text: str) -> str:
    return "'" + text.replace("\\", "\\\\").replace("'", "\\'") + "'"


class GoogleDrive:
    def __init__(
        self,
        client_id: str,
        client_secret: str,
        refresh_token: str,
        sleep: Callable[[float], None] = time.sleep,
    ) -> None:
        self._form = {
            "grant_type": "refresh_token",
            "client_id": client_id,
            "client_secret": client_secret,
            "refresh_token": refresh_token,
        }
        self._sleep = sleep
        self._token: str | None = None
        self._folders: dict[tuple[str, str], str] = {}
        self._files: dict[str, dict[str, str]] = {}
        """Of each folder that was looked into: the id of every file in it, by name."""

    def keys(self, prefix: str) -> list[str]:
        """Of one folder: `prefix` is its path, with a slash at the end."""
        root, sub = prefix.rstrip("/").split("/")
        folder = self._folder(root, sub)
        return sorted(prefix + name.replace(SEPARATOR, "/") for name in self._list(folder))

    def put_file(self, path: Path, key: str) -> None:
        folder, name = self._place(key)
        size = path.stat().st_size
        headers = {
            "Content-Type": "application/json; charset=UTF-8",
            "X-Upload-Content-Type": "application/octet-stream",
            "X-Upload-Content-Length": str(size),
        }
        metadata = json.dumps({"name": name, "parents": [folder]}).encode()
        _, answered = self._call("POST", UPLOAD_URL, metadata, headers)
        with path.open("rb") as file:
            body, _ = self._call("PUT", answered["Location"], file, {"Content-Length": str(size)})
        self._list(folder)[name] = json.loads(body)["id"]

    def delete(self, key: str) -> None:
        folder, name = self._place(key)
        if found := self._list(folder).pop(name, None):
            self._call("DELETE", f"{API_URL}/files/{found}")

    def _place(self, key: str) -> tuple[str, str]:
        root, sub, rest = key.split("/", 2)
        return self._folder(root, sub), rest.replace("/", SEPARATOR)

    def _folder(self, root: str, sub: str) -> str:
        return self._child(self._child("root", root), sub)

    def _child(self, parent: str, name: str) -> str:
        """The folder of that name, made if it is not there."""
        if known := self._folders.get((parent, name)):
            return known
        query = (
            f"name = {_quoted(name)} and {_quoted(parent)} in parents"
            f" and mimeType = '{FOLDER}' and trashed = false"
        )
        found = self._query(query)
        if found:
            identifier = found[0]["id"]
        else:
            metadata = json.dumps({"name": name, "parents": [parent], "mimeType": FOLDER}).encode()
            body, _ = self._call("POST", f"{API_URL}/files", metadata, {"Content-Type": "application/json"})
            identifier = json.loads(body)["id"]
            self._files[identifier] = {}
        self._folders[(parent, name)] = identifier
        return identifier

    def _list(self, folder: str) -> dict[str, str]:
        if folder not in self._files:
            found = self._query(f"{_quoted(folder)} in parents and trashed = false")
            self._files[folder] = {file["name"]: file["id"] for file in found}
        return self._files[folder]

    def _query(self, query: str) -> list[dict[str, str]]:
        parameters = {"q": query, "pageSize": "1000", "fields": "nextPageToken, files(id, name)"}
        found: list[dict[str, str]] = []
        while True:
            body, _ = self._call("GET", f"{API_URL}/files?{urllib.parse.urlencode(parameters)}")
            page = json.loads(body)
            found += page.get("files", [])
            if not page.get("nextPageToken"):
                return found
            parameters["pageToken"] = page["nextPageToken"]

    def _authorize(self) -> str:
        body = urllib.parse.urlencode(self._form).encode()
        try:
            request = urllib.request.Request(TOKEN_URL, data=body, method="POST")
            with urllib.request.urlopen(request, timeout=60) as response:  # noqa: S310
                return str(json.load(response)["access_token"])
        except urllib.error.HTTPError as error:
            # The access was taken back, ran out, or belongs to another client.
            refused = _reason(error) in ("invalid_grant", "invalid_client", "unauthorized_client")
            raise DriveFailure("google_auth" if refused else None) from error
        except (OSError, ValueError, KeyError) as error:
            raise DriveFailure from error

    def _call(
        self, method: str, url: str, body: Any = None, headers: dict[str, str] | None = None
    ) -> tuple[bytes, Any]:
        """The answer and its headers. Waits and tries again when Google asks for that."""
        is_renewed = False
        attempt = 1
        while True:
            self._token = self._token or self._authorize()
            if hasattr(body, "seek"):
                body.seek(0)
            request = urllib.request.Request(url, data=body, method=method)  # noqa: S310
            for name, value in (headers or {}).items():
                request.add_header(name, value)
            # Not sent along if Google redirects to another address.
            request.add_unredirected_header("Authorization", f"Bearer {self._token}")
            try:
                with urllib.request.urlopen(request, timeout=300) as response:  # noqa: S310
                    return response.read(), response.headers
            except urllib.error.HTTPError as error:
                if error.code == 401 and not is_renewed:
                    # An access token lasts an hour, and the first backup may take longer.
                    self._token, is_renewed = None, True
                    continue
                if method == "DELETE" and error.code == 404:
                    return b"", error.headers
                reason = _reason(error)
                if reason == "storageQuotaExceeded":
                    raise DriveFailure("drive_full") from error
                is_busy = error.code == 429 or error.code >= 500 or "ateLimitExceeded" in reason
                if not is_busy or attempt == ATTEMPTS:
                    raise DriveFailure("google_auth" if error.code == 401 else None) from error
            except OSError as error:
                if attempt == ATTEMPTS:
                    raise DriveFailure from error
            self._sleep(2**attempt)
            attempt += 1
