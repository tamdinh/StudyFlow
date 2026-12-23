"""A server on this machine that answers like a language model, so that the real client libraries are tested."""

import json
import threading
from collections.abc import Iterator
from contextlib import contextmanager
from http.server import BaseHTTPRequestHandler, HTTPServer
from typing import Any

NOTHING_STATED = dict.fromkeys(("title", "subject", "grade", "duration_minutes", "instructions"))


def answer(
    questions: list[dict[str, Any]], exam: dict[str, Any] | None = None, **changes: Any
) -> dict[str, Any]:
    text = json.dumps({"exam": NOTHING_STATED | (exam or {}), "questions": questions}, ensure_ascii=False)
    return {
        "id": "resp_1",
        "object": "response",
        "created_at": 0,
        "status": "completed",
        "model": "test",
        "output": [
            {
                "type": "message",
                "id": "msg_1",
                "status": "completed",
                "role": "assistant",
                "content": [{"type": "output_text", "text": text, "annotations": []}],
            }
        ],
        "parallel_tool_calls": False,
        "tool_choice": "auto",
        "tools": [],
        **changes,
    }


@contextmanager
def fake_openai(status: int, body: dict[str, Any] | str) -> Iterator[tuple[str, list[dict[str, Any]]]]:
    """Gives its address, and the requests that it received. A text as `body` is a stream of events."""
    requests: list[dict[str, Any]] = []

    class Handler(BaseHTTPRequestHandler):
        def do_POST(self) -> None:
            requests.append(json.loads(self.rfile.read(int(self.headers["Content-Length"]))))
            is_stream = isinstance(body, str)
            content = (body if is_stream else json.dumps(body)).encode()
            self.send_response(status)
            self.send_header("Content-Type", "text/event-stream" if is_stream else "application/json")
            self.send_header("Content-Length", str(len(content)))
            self.end_headers()
            self.wfile.write(content)

        def log_message(self, *_: Any) -> None:
            pass

    server = HTTPServer(("127.0.0.1", 0), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    try:
        yield f"http://127.0.0.1:{server.server_port}/v1", requests
    finally:
        server.shutdown()
        server.server_close()
