"""What happens to one document, from the stored file to questions that wait for review."""

import functools
import logging
import re
import tempfile
import uuid
from collections.abc import Callable
from pathlib import Path

from . import ai, check, exam, rules
from .errors import ImportFailure, TemporaryFailure
from .jobs import (
    MAX_ATTEMPTS,
    AnswerJob,
    Connection,
    Job,
    Result,
    StoredFile,
    SuggestionJob,
    fail,
    fail_answers,
    fail_suggestions,
    finish,
    finish_answers,
    finish_suggestions,
    page_image_keys,
    picture_files,
    record_ai_error,
    release,
    release_answers,
    release_suggestions,
)
from .model import AskedQuestion, Document, ExtractedExam, FoundAnswer, FoundQuestion, SuggestedAnswer
from .providers import LanguageModel, Picture, describe_failure
from .reading.pdf import MAX_PAGES
from .reading.tables import with_alignment
from .sandbox import read_document
from .storage import Storage
from .words import without_tags, words_of

MAX_QUESTIONS = 200
MAX_TEXT = 20_000
"""Of one text of a question, as in `extractedQuestionSchema`."""
log = logging.getLogger(__name__)


def add_answers(document: Document, answers: Document) -> Document:
    """The pages of the file of answers, after those of the exam. Its drawings are not kept."""
    if len(document.pages) + len(answers.pages) > MAX_PAGES:
        raise ImportFailure("tooManyPages")
    last = document.pages[-1].number
    pages = [
        page.model_copy(
            update={
                "number": last + index,
                "is_answers": True,
                "image": f"answers/{page.image}" if page.image else None,
                "lines": [
                    line.model_copy(update={"text": re.sub(r"!\[[^\]]*\]\([^)]*\)", "", line.text)})
                    for line in page.lines
                ],
            }
        )
        for index, page in enumerate(answers.pages, start=1)
    ]
    return document.model_copy(update={"pages": [*document.pages, *pages]})


def _read_answers(job: Job, storage: Storage, folder: Path) -> Document | None:
    if not job.answers_storage_key or not job.answers_file_type:
        return None
    # A folder of its own: both files have a first page and a first picture.
    folder.mkdir()
    source = folder / "original"
    storage.download(job.answers_storage_key, source)
    try:
        return read_document(job.answers_file_type, source, folder)
    except ImportFailure as failure:
        raise ImportFailure("answersFile") from failure


def analyse(
    document: Document, folder: Path, model: LanguageModel | None
) -> tuple[list[FoundQuestion], ExtractedExam]:
    exam_pages = [page for page in document.pages if not page.is_answers]
    has_pictures = any(page.image for page in exam_pages)
    if not any(words_of(line.text) for page in exam_pages for line in page.lines) and not (
        model and has_pictures
    ):
        raise ImportFailure("noText")
    if model:
        quoted, stated = ai.find_questions(model, document, folder)
        for each in quoted:
            check.verify_answers(each, document)
        found = [each.found for each in quoted]
        about = exam.only_stated(stated, document)
    else:
        found = rules.find_questions(document)
        about = exam.find_exam(document)
    found = [question for question in found if question.data.prompt or question.data.options]
    if not found:
        raise ImportFailure("noQuestions")
    if len(found) > MAX_QUESTIONS or any(
        len(text) > MAX_TEXT for question in found for text in question.data.all_texts()
    ):
        raise ImportFailure("tooLong")
    for question in found:
        check.judge(question, document, by_model=model is not None)
    return found, about


Report = Callable[[Exception, bool], None]
"""Is told of a model's failure, and whether the rules could read the document instead."""


def analyse_or_fall_back(
    document: Document, folder: Path, model: LanguageModel | None, report: Report
) -> tuple[list[FoundQuestion], ExtractedExam, LanguageModel | None]:
    """With the model, or by rules when it fails. Also says which of the two it was."""
    if model is None:
        return (*analyse(document, folder, None), None)
    try:
        return (*analyse(document, folder, model), model)
    except Exception as error:
        try:
            by_rules = analyse(document, folder, None)
        except ImportFailure:
            # The rules cannot read it, so the model's failure is what is worth mending, or trying again.
            report(error, False)
            raise error from error.__cause__
        report(error, True)
        return (*by_rules, None)


def _report(
    connection: Connection,
    model: LanguageModel | None,
    job_id: uuid.UUID,
    error: Exception,
    used_rules: bool,
) -> None:
    assert model is not None  # noqa: S101, only a model reports
    code: str
    if isinstance(error, ImportFailure):
        code = error.code
    else:
        code = "unavailable" if isinstance(error, TemporaryFailure) else "unexpected"
    status, detail = describe_failure(model, error)
    log.warning(
        "Import %s: the AI failed (%s), %s: %s",
        job_id,
        code,
        "reading by rules instead" if used_rules else "and rules cannot do it instead",
        detail,
        exc_info=error if code == "unexpected" else None,
    )
    try:
        record_ai_error(
            connection,
            provider=model.provider,
            model=model.name,
            code=code,
            http_status=status,
            detail=detail,
            used_rules=used_rules,
        )
    except Exception:
        # The import matters more than the note about it.
        log.exception("Import %s: the AI's failure was not recorded", job_id)


def attach_layouts(
    found: list[FoundQuestion], document: Document, folder: Path, job: Job
) -> dict[uuid.UUID, StoredFile]:
    """
    Gives the pictures that questions use an id in `question_assets`, drops other references, and adds
    to pictures and tables how their pages show them.
    """
    ids: dict[str, uuid.UUID] = {}

    def replace(text: str) -> str:
        def one(match: re.Match[str]) -> str:
            name = match[1]
            if name not in document.pictures:
                return ""
            asset_id = ids.setdefault(name, uuid.uuid4())
            if shown := document.layouts.get(name):
                question.data.layouts[str(asset_id)] = shown
            return f"![]({asset_id})"

        text = re.sub(r"!\[[^\]]*\]\(([^)]*)\)", one, text)
        return with_alignment(text, document.tables)

    for question in found:
        for fields in (question.data, *question.data.questions):
            fields.prompt = replace(fields.prompt)
            fields.explanation = replace(fields.explanation) if fields.explanation else None
            for name in ("options", "left", "right", "answers"):
                setattr(fields, name, [replace(text) for text in getattr(fields, name)])
    return {
        asset_id: StoredFile(
            path=folder / document.pictures[name],
            key=f"question-assets/{job.owner_id}/{asset_id}",
        )
        for name, asset_id in ids.items()
    }


MAX_ANSWERS = 400


def read_answers(document: Document, folder: Path, model: LanguageModel | None) -> list[FoundAnswer]:
    if model:
        found = check.verify_file_answers(ai.find_answers(model, document, folder), document)
    else:
        found = [
            FoundAnswer(number=str(number), answer=answer)
            for number, answer in rules.read_answer_list(document).items()
        ]
    for each in found:
        each.number = each.number.strip(" .")[:20]
        each.answer = without_tags(each.answer).replace("\0", "").strip()[:MAX_TEXT]
        each.explanation = (each.explanation or "").replace("\0", "").strip()[:MAX_TEXT] or None
    found = [each for each in found if each.number and each.answer]
    if not found:
        raise ImportFailure("noAnswers")
    return found[:MAX_ANSWERS]


def process_answers(
    connection: Connection,
    storage: Storage,
    model: LanguageModel | None,
    job: AnswerJob,
) -> bool:
    """Reads one file of answers. False when a service did not answer, as `process`."""
    log.info("Answers %s: %s, attempt %s", job.id, job.file_type, job.attempts)
    try:
        with tempfile.TemporaryDirectory() as directory:
            folder = Path(directory)
            source = folder / "original"
            storage.download(job.storage_key, source)
            document = read_document(job.file_type, source, folder)
            used = model
            try:
                found = read_answers(document, folder, model)
            except Exception as error:
                if model is None:
                    raise
                # By rules, as for an exam.
                try:
                    found = read_answers(document, folder, None)
                except ImportFailure:
                    _report(connection, model, job.id, error, used_rules=False)
                    raise error from error.__cause__
                _report(connection, model, job.id, error, used_rules=True)
                used = None
            finish_answers(connection, job, "ai" if used else "rules", found)
            log.info("Answers %s: %s found", job.id, len(found))
        return True
    except ImportFailure as failure:
        log.warning("Answers %s failed: %s", job.id, failure.code)
        fail_answers(connection, job, failure.code)
        return True
    except (KeyboardInterrupt, SystemExit):
        release_answers(connection, job, counts=False)
        raise
    except TemporaryFailure as error:
        log.warning("Answers %s: no answer from a service: %s", job.id, error.__cause__)
    except Exception:
        log.exception("Answers %s: unexpected error", job.id)
    if job.attempts >= MAX_ATTEMPTS:
        fail_answers(connection, job, "unavailable")
    else:
        release_answers(connection, job, counts=True)
    return False


QUESTIONS_AT_ONCE = 15
"""Few enough that the model works each of them out, with the pages of only these."""
_PICTURE = re.compile(r"!\[[^\]]*\]\(([0-9a-f-]{36})\)")


def _ask_about(
    connection: Connection,
    storage: Storage,
    model: LanguageModel,
    job: SuggestionJob,
    batch: list[AskedQuestion],
    page_keys: dict[int, str],
    folder: Path,
) -> list[SuggestedAnswer]:
    """Downloads what the model has to see of these questions, and asks it."""

    def download(key: str) -> bytes:
        path = folder / str(uuid.uuid4())
        storage.download(key, path)
        return path.read_bytes()

    numbers = {question.page for question in batch}
    pages = {number: Picture(download(key)) for number, key in page_keys.items() if number in numbers}
    ids: set[uuid.UUID] = set()
    for question in batch:
        for text in question.all_texts():
            for match in _PICTURE.finditer(text):
                try:
                    ids.add(uuid.UUID(match[1]))
                except ValueError:
                    continue
    pictures = {
        asset_id: Picture(download(key), "image/png" if mime == "image/png" else "image/jpeg")
        for asset_id, (key, mime) in picture_files(connection, job, sorted(ids)).items()
    }
    return ai.suggest_answers(model, batch, pages, pictures)


def process_suggestions(
    connection: Connection,
    storage: Storage,
    model: LanguageModel | None,
    job: SuggestionJob,
) -> bool:
    """Asks the model about questions without an answer. False when a service did not answer."""
    log.info("Suggestions %s: %s questions, attempt %s", job.id, len(job.questions), job.attempts)
    try:
        if model is None:
            # Rules find what a document says. They cannot solve anything.
            raise ImportFailure("noAi")
        # Those of one page together, so that fewer pictures are sent twice.
        questions = sorted(job.asked(), key=lambda question: question.page)
        page_keys = page_image_keys(connection, job)
        found: list[SuggestedAnswer] = []
        with tempfile.TemporaryDirectory() as directory:
            for start in range(0, len(questions), QUESTIONS_AT_ONCE):
                batch = questions[start : start + QUESTIONS_AT_ONCE]
                try:
                    found += _ask_about(connection, storage, model, job, batch, page_keys, Path(directory))
                except (ImportFailure, TemporaryFailure) as failure:
                    # What the model has answered before is kept, rather than paid for twice.
                    is_last = isinstance(failure, ImportFailure) or job.attempts >= MAX_ATTEMPTS
                    if not (found and is_last):
                        raise
                    _report(connection, model, job.id, failure, used_rules=False)
                    break
        if not found:
            raise ImportFailure("noAnswers")
        finish_suggestions(connection, job, model.name, found)
        log.info("Suggestions %s: %s found", job.id, len(found))
        return True
    except ImportFailure as failure:
        log.warning("Suggestions %s failed: %s", job.id, failure.code)
        if model is not None and failure.code != "noAnswers":
            _report(connection, model, job.id, failure, used_rules=False)
        fail_suggestions(connection, job, failure.code)
        return True
    except (KeyboardInterrupt, SystemExit):
        release_suggestions(connection, job, counts=False)
        raise
    except TemporaryFailure as error:
        log.warning("Suggestions %s: no answer from a service: %s", job.id, error.__cause__)
        if model is not None and job.attempts >= MAX_ATTEMPTS:
            _report(connection, model, job.id, error, used_rules=False)
    except Exception:
        log.exception("Suggestions %s: unexpected error", job.id)
    if job.attempts >= MAX_ATTEMPTS:
        fail_suggestions(connection, job, "unavailable")
    else:
        release_suggestions(connection, job, counts=True)
    return False


def _store(connection: Connection, storage: Storage, job: Job, result: Result) -> None:
    uploaded: list[str] = []
    is_kept = False
    try:
        for file in result.files():
            uploaded.append(file.key)
            storage.upload(file.path, file.key)
        is_kept = finish(connection, job, result)
        if not is_kept:
            log.info("Import %s was deleted or taken over meanwhile", job.id)
    finally:
        if not is_kept:
            for key in uploaded:
                try:
                    storage.delete(key)
                except Exception:
                    log.exception("File %s remains in storage", key)


def process(
    connection: Connection,
    storage: Storage,
    model: LanguageModel | None,
    job: Job,
) -> bool:
    """False when a service did not answer, so that the caller waits a little."""
    log.info("Import %s: %s, attempt %s", job.id, job.file_type, job.attempts)
    try:
        with tempfile.TemporaryDirectory() as directory:
            folder = Path(directory)
            source = folder / "original"
            storage.download(job.storage_key, source)
            document = read_document(job.file_type, source, folder)
            if answers := _read_answers(job, storage, folder / "answers"):
                document = add_answers(document, answers)
            report = functools.partial(_report, connection, model, job.id)
            found, about, used = analyse_or_fall_back(document, folder, model, report)
            result = Result(
                method="ai" if used else "rules",
                model=used.name if used else None,
                pages=document.pages,
                questions=found,
                exam=about,
                # New names each time: a worker that lost its import may still be tidying up.
                page_files={
                    page.number: StoredFile(
                        path=folder / page.image,
                        key=f"document-imports/{job.owner_id}/{job.id}/{uuid.uuid4()}",
                    )
                    for page in document.pages
                    if page.image
                },
                pictures=attach_layouts(found, document, folder, job),
            )
            _store(connection, storage, job, result)
            log.info("Import %s: %s questions", job.id, len(found))
        return True
    except ImportFailure as failure:
        log.warning("Import %s failed: %s", job.id, failure.code)
        fail(connection, job, failure.code)
        return True
    except (KeyboardInterrupt, SystemExit):
        # A new version is being deployed.
        release(connection, job, counts=False)
        raise
    except TemporaryFailure as error:
        log.warning("Import %s: no answer from a service: %s", job.id, error.__cause__)
    except Exception:
        log.exception("Import %s: unexpected error", job.id)
    if job.attempts >= MAX_ATTEMPTS:
        fail(connection, job, "unavailable")
    else:
        release(connection, job, counts=True)
    return False
