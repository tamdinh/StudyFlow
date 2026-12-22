# Document worker

Reads the exams that people import, and finds the questions in them. How it fits into the platform is in
[ARCHITECTURE.md](../../docs/ARCHITECTURE.md#document-import).

| File in `src/document_worker` | Does                                                                     |
| ----------------------------- | ------------------------------------------------------------------------ |
| `jobs.py`                     | The queue, which is the table `document_imports`                         |
| `pipeline.py`                 | What happens to one document                                             |
| `sandbox.py`, `reading/`      | Opens the file in a process without secrets: text, tables, pictures, OCR |
| `ai.py`                       | Asks OpenAI for the questions                                            |
| `rules.py`                    | Finds them without OpenAI, when there is no key                          |
| `check.py`                    | Compares the result with the document: place, answers, warnings          |
| `model.py`                    | The data, the same as `packages/question-schema/src/extracted.ts`        |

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

## Check it

From this folder. None of the tests calls OpenAI or costs anything.

```bash
ruff check . && ruff format --check . && mypy
pytest                  # nothing external
pytest -m database      # needs `pnpm supabase:start`, `pnpm db:migrate` and DATABASE_URL
```
