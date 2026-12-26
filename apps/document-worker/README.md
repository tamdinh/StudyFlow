# Document worker

Reads the exams that people import, and finds the questions in them. How it fits into the platform is in
[ARCHITECTURE.md](../../docs/ARCHITECTURE.md#document-import).

| File in `src/document_worker` | Does                                                                     |
| ----------------------------- | ------------------------------------------------------------------------ |
| `jobs.py`                     | The queue, which is the table `document_imports`                         |
| `pipeline.py`                 | What happens to one document                                             |
| `sandbox.py`, `reading/`      | Opens the file in a process without secrets: text, tables, pictures, OCR |
| `reading/photo.py`            | Makes a photo look like a scan, before `reading/ocr.py` reads it         |
| `reading/pdf.py`              | Letters with their places: fractions, signs, columns, drawings           |
| `reading/braces.py`           | Braces under and over a formula, found by their shape                    |
| `ai.py`                       | Asks a language model for the questions                                  |
| `providers.py`                | OpenAI, Anthropic, Gemini, OpenRouter and compatible services            |
| `reading/paragraphs.py`       | Joins the lines that a page broke only because they were full            |
| `reading/figures.py`          | Keeps figures whole, side by side, and as large as they are printed      |
| `rules.py`                    | Finds them without AI, when none is set up or the model fails            |
| `exam.py`                     | Finds the title, subject, grade, time and instructions of the exam       |
| `check.py`                    | Compares the result with the document: place, answers, warnings          |
| `model.py`                    | The data, the same as `packages/question-schema/src/extracted.ts`        |

An import may come with a second file of answers. Its pages are added after those of the exam, marked
so that neither the rules nor the model take questions from them.

A file of answers added after the import (`import_answer_files`) is a job of its own. The worker reads
only what the file states for each question number, with the model or by rules, and writes it to that row.

A request for suggested answers (`import_answer_suggestions`) is a third job. The worker asks the model to
solve the questions that the row lists, and writes its suggestions to that row. It needs a model: the one for
the row's subject, else the default one for answers, else the one that reads documents.

A question that its owner asks to have read again (`import_question_rereads`) is a fourth, taken before the
others because someone is looking at it. The row names a part of a page or a new photo. The worker reads that
alone, as a document of one page, and writes the question it finds to the row.

## Run it

It needs Python 3.12 or later, and [Tesseract](https://tesseract-ocr.github.io/tessdoc/Installation.html)
with Vietnamese (`tesseract-ocr-vie` on Ubuntu, `tesseract-lang` with Homebrew). It runs on Linux and
macOS. On Windows, use WSL or [the containers](../../docs/DEPLOYMENT.md#try-the-containers-locally).

```bash
cd apps/document-worker
python3 -m venv ../../.venv
source ../../.venv/bin/activate
pip install -r requirements-dev.txt
set -a; source ../../.env; set +a
cd src && python -m document_worker      # --once stops when no document is waiting
```

## Backups

The same worker makes the backups that the admin page asks for or schedules, and needs `gpg` for that.
`python -m document_worker.restore` puts one back: see `docs/BACKUPS.md`.

## Check it

From this folder. None of the tests calls an AI provider or costs anything.

```bash
ruff check . && ruff format --check . && mypy
pytest                  # nothing external
pytest -m database      # needs `pnpm supabase:start`, `pnpm db:migrate` and DATABASE_URL
```

## Measure how well it reads

`tests/measure.py` compares what the rules find with what a person finds, and prints the share of questions,
options and answers that are right. The format of the expected result is at the top of the file.

```bash
python tests/measure.py tests/fixtures --show
```

Try each change on real exams too, both as PDF files and as photos. **Keep them outside of the repository**:
it is public, and exams belong to the people who wrote them. For each mistake, add a small exam with invented
questions to `tests/fixtures`, or a test with a few lines of text.
