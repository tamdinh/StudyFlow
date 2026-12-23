# syntax=docker/dockerfile:1
# The document worker. Build from the repository root.
# Ubuntu, because it maintains both Python and Tesseract with its Vietnamese data until 2029.
FROM ubuntu:24.04 AS base
RUN apt-get update \
  && apt-get install -y --no-install-recommends \
    ca-certificates gpg gpg-agent python3 python3-venv tesseract-ocr tesseract-ocr-vie \
  && rm -rf /var/lib/apt/lists/*
ENV PATH=/opt/venv/bin:$PATH PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1

FROM base AS packages
COPY apps/document-worker/requirements.txt /tmp/
RUN python3 -m venv /opt/venv && pip install --no-cache-dir -r /tmp/requirements.txt

FROM base AS worker
COPY --from=packages /opt/venv /opt/venv
COPY apps/document-worker/src /app
WORKDIR /app
RUN useradd --system --no-create-home worker
USER worker
CMD ["python", "-m", "document_worker"]
