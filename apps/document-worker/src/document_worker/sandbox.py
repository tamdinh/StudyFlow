"""
Opens uploaded files in a separate process, because a file can be made to attack the program that
reads it. That process has no passwords or keys in its environment, and limited memory and time.
"""

import json
import logging
import os
import resource
import subprocess
import sys
from pathlib import Path

from .errors import ImportFailure
from .model import Document, FileType, Part

SECONDS = 20 * 60
MEMORY_BYTES = 1536 * 1024 * 1024
log = logging.getLogger(__name__)


def _limit() -> None:
    resource.setrlimit(resource.RLIMIT_AS, (MEMORY_BYTES, MEMORY_BYTES))
    resource.setrlimit(resource.RLIMIT_CPU, (SECONDS, SECONDS))
    resource.setrlimit(resource.RLIMIT_FSIZE, (200 * 1024 * 1024, 200 * 1024 * 1024))
    resource.setrlimit(resource.RLIMIT_CORE, (0, 0))


def read_document(kind: FileType, file: Path, folder: Path, part: Part | None = None) -> Document:
    """With `part`, only what is there, as page 1. An image is then a page that has been read before."""
    source = str(Path(__file__).parent.parent)
    environment = {
        "PATH": os.environ.get("PATH", ""),
        "PYTHONPATH": source,
        "HOME": str(folder),
        "TMPDIR": str(folder),
        "LANG": "C.UTF-8",
        # Several threads are slower than one on a small server.
        "OMP_THREAD_LIMIT": "1",
        "OPENBLAS_NUM_THREADS": "1",
    }
    try:
        # `preexec_fn` is safe here: the worker has only one thread.
        finished = subprocess.run(
            [
                sys.executable,
                "-m",
                "document_worker.reading",
                kind,
                str(file),
                str(folder),
                *([part.model_dump_json()] if part else []),
            ],
            env=environment,
            cwd=folder,
            timeout=SECONDS,
            capture_output=True,
            preexec_fn=_limit,
        )
    except subprocess.TimeoutExpired as error:
        raise ImportFailure("timeout") from error
    result = folder / "result.json"
    if finished.returncode != 0 or not result.exists():
        # It ran out of memory, or met something that no one thought of.
        log.error("Reading failed: %s", finished.stderr.decode(errors="replace")[-4000:])
        raise ImportFailure("damaged")
    content = json.loads(result.read_text(encoding="utf-8"))
    if "failure" in content:
        raise ImportFailure(content["failure"])
    return Document.model_validate(content["document"])
