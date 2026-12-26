import shutil
import uuid
from pathlib import Path

import pytest

from document_worker import jobs
from document_worker.model import Part, Region
from document_worker.pipeline import numbered, process_reread, read_one
from document_worker.sandbox import read_document
from document_worker.words import without_tags

FIXTURES = Path(__file__).parent / "fixtures"


def texts(document):
    return "\n".join(without_tags(line.text) for page in document.pages for line in page.lines)


def around(document, first: str, after: str) -> Region:
    """From the line that begins with `first` to the one that begins with `after`, as a frame."""
    lines = document.pages[0].lines
    begins = next(i for i, line in enumerate(lines) if without_tags(line.text).startswith(first))
    ends = next(i for i, line in enumerate(lines) if without_tags(line.text).startswith(after))
    top = min(line.region.y for line in lines[begins:ends] if line.region)
    bottom = max(line.region.y + line.region.height for line in lines[begins:ends] if line.region)
    return Region(x=0, y=top - 0.003, width=1, height=bottom - top + 0.006)


def only(folder: Path, kind, name: str, region: Region):
    folder.mkdir()
    return read_document(kind, FIXTURES / name, folder, Part(page=1, region=region))


@pytest.mark.parametrize(("kind", "name"), [("pdf", "exam.pdf"), ("jpeg", "exam.jpg")])
def test_only_the_framed_question_is_read(kind, name, tmp_path, read):
    whole = read(kind, FIXTURES / name)
    part = only(tmp_path / "part", kind, name, around(whole, "Câu 2", "Câu 3"))
    assert [page.number for page in part.pages] == [1]
    assert "diện tích" in texts(part)
    assert "Số nào lớn nhất" not in texts(part)
    assert "phát âm" not in texts(part)
    found = read_one(part, tmp_path / "part", None, "2", lambda *_: None)
    assert found.data.number == "2"
    assert len(found.data.options) == 3


def test_a_frame_without_the_number_is_still_a_question(tmp_path, read):
    whole = read("pdf", FIXTURES / "exam.pdf")
    region = around(whole, "A. 12", "Câu 3")
    part = only(tmp_path / "part", "pdf", "exam.pdf", region)
    assert "Câu 2" not in texts(part)
    assert numbered(part, "2").pages[0].lines[0].text == "Câu 2."
    found = read_one(part, tmp_path / "part", None, "2", lambda *_: None)
    assert found.data.number == "2"
    assert len(found.data.options) == 3


class Files:
    """Storage that holds the fixtures under their names."""

    def __init__(self):
        self.uploaded: list[str] = []

    def download(self, key, path):
        shutil.copy(FIXTURES / key, path)

    def upload(self, path, key):
        self.uploaded.append(key)

    def delete(self, key):
        self.uploaded.remove(key)


@pytest.mark.database
def test_what_is_read_waits_beside_the_question(database, owner):
    import_id = database.execute(
        """
        insert into document_imports
          (owner_id, file_name, file_type, byte_size, storage_key, details, status, method)
        values (%s, 'a.pdf', 'pdf', 1, %s, '{}', 'ready', 'rules') returning id
        """,
        (owner, f"test/{uuid.uuid4()}"),
    ).fetchone()[0]
    database.execute(
        "insert into document_import_pages (import_id, owner_id, number, text, is_scanned, image_key)"
        " values (%s, %s, 1, '', true, %s)",
        (import_id, owner, "exam.jpg"),
    )
    reread_id = database.execute(
        """
        insert into import_question_rereads (import_id, owner_id, page_number, region, created_at)
        values (%s, %s, 1, '{"x": 0, "y": 0, "width": 1, "height": 1}', '1900-01-01') returning id
        """,
        (import_id, owner),
    ).fetchone()[0]
    job = jobs.claim_reread(database)
    # A scanned page is read from its picture, not from the original.
    assert job and (job.id, job.file_type, job.storage_key) == (reread_id, "jpeg", "exam.jpg")
    assert process_reread(database, Files(), None, job)
    status, data = database.execute(
        "select status::text, data from import_question_rereads where id = %s", (reread_id,)
    ).fetchone()
    assert status == "ready" and data["prompt"]
    count = database.execute(
        "select count(*) from extracted_questions where import_id = %s", (import_id,)
    ).fetchone()
    assert count == (0,)
