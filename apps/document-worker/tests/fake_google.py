"""Enough of Google's token service and Drive API, served on this machine, for `drive.py`."""

import json
import re
import threading
import uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Any
from urllib.parse import parse_qs, urlsplit

FOLDER = "application/vnd.google-apps.folder"


class Drive:
    def __init__(self) -> None:
        self.files: dict[str, dict[str, Any]] = {}
        """By id: name, parent, kind and, for a file, content."""
        self.failures: list[tuple[int, str]] = []
        """Answered, one each, to the next calls of the Drive API: status and reason."""
        self.refused_token = False
        self.tokens_given = 0
        self.page_size = 1000
        drive = self

        class Handler(BaseHTTPRequestHandler):
            def log_message(self, *arguments: object) -> None:
                pass

            def do_GET(self) -> None:
                drive.answer(self, "GET")

            def do_POST(self) -> None:
                drive.answer(self, "POST")

            def do_PUT(self) -> None:
                drive.answer(self, "PUT")

            def do_DELETE(self) -> None:
                drive.answer(self, "DELETE")

        self._server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self.url = f"http://127.0.0.1:{self._server.server_address[1]}"
        threading.Thread(target=self._server.serve_forever, daemon=True).start()

    def close(self) -> None:
        self._server.shutdown()
        self._server.server_close()

    def paths(self) -> dict[str, bytes]:
        """Every file by the names of its folders and its own."""

        def path(identifier: str) -> str:
            found = self.files[identifier]
            above = found["parent"]
            return found["name"] if above == "root" else f"{path(above)}/{found['name']}"

        return {path(i): f["content"] for i, f in self.files.items() if f["kind"] != FOLDER}

    def answer(self, handler: BaseHTTPRequestHandler, method: str) -> None:
        address = urlsplit(handler.path)
        body = handler.rfile.read(int(handler.headers.get("Content-Length") or 0))

        def send(status: int, content: Any = None, headers: dict[str, str] | None = None) -> None:
            data = json.dumps(content).encode() if content is not None else b""
            handler.send_response(status)
            for name, value in {**(headers or {}), "Content-Length": str(len(data))}.items():
                handler.send_header(name, value)
            handler.end_headers()
            handler.wfile.write(data)

        if address.path == "/token":
            if self.refused_token:
                return send(400, {"error": "invalid_grant"})
            self.tokens_given += 1
            return send(200, {"access_token": f"access-{self.tokens_given}"})
        if handler.headers.get("Authorization") != f"Bearer access-{self.tokens_given}":
            return send(401, {"error": {"errors": [{"reason": "authError"}]}})
        if self.failures:
            status, reason = self.failures.pop(0)
            return send(status, {"error": {"errors": [{"reason": reason}]}})

        parts = address.path.strip("/").split("/")
        if method == "GET" and parts == ["files"]:
            query = parse_qs(address.query)
            wanted = query["q"][0]
            parent = re.search(r"'([^']*)' in parents", wanted)
            name = re.search(r"name = '([^']*)'", wanted)
            found = [
                {"id": i, "name": f["name"]}
                for i, f in self.files.items()
                if parent and f["parent"] == parent[1] and (not name or f["name"] == name[1])
            ]
            start = int(query.get("pageToken", ["0"])[0])
            page: dict[str, Any] = {"files": found[start : start + self.page_size]}
            if start + self.page_size < len(found):
                page["nextPageToken"] = str(start + self.page_size)
            return send(200, page)
        if method == "POST" and parts == ["files"]:
            metadata = json.loads(body)
            return send(200, {"id": self._add(metadata, metadata["mimeType"], b"")})
        if method == "POST" and parts == ["upload"]:
            identifier = self._add(json.loads(body), "file", b"")
            return send(200, None, {"Location": f"{self.url}/session/{identifier}"})
        if method == "PUT" and parts[0] == "session":
            self.files[parts[1]]["content"] = body
            return send(200, {"id": parts[1]})
        if method == "DELETE" and parts[0] == "files":
            return send(204 if self.files.pop(parts[1], None) else 404)
        return send(404)

    def _add(self, metadata: dict[str, Any], kind: str, content: bytes) -> str:
        identifier = uuid.uuid4().hex
        self.files[identifier] = {
            "name": metadata["name"],
            "parent": metadata["parents"][0],
            "kind": kind,
            "content": content,
        }
        return identifier
