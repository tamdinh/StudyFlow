"""Private object storage through the S3 protocol: Cloudflare R2, and the destination of backups."""

from pathlib import Path

import boto3
from boto3.exceptions import Boto3Error
from botocore.config import Config
from botocore.exceptions import BotoCoreError, ClientError

from .errors import TemporaryFailure
from .settings import StorageSettings


class Storage:
    def __init__(self, settings: StorageSettings) -> None:
        self._bucket = settings.bucket
        self._client = boto3.client(
            "s3",
            endpoint_url=settings.endpoint,
            aws_access_key_id=settings.access_key_id,
            aws_secret_access_key=settings.secret_access_key,
            region_name=settings.region,
            config=Config(
                signature_version="s3v4",
                s3={"addressing_style": "path"},
                retries={"max_attempts": 3},
                connect_timeout=10,
                read_timeout=60,
                # R2 does not support the checksums that boto3 adds by default.
                request_checksum_calculation="when_required",
                response_checksum_validation="when_required",
            ),
        )

    def download(self, key: str, path: Path) -> None:
        try:
            response = self._client.get_object(Bucket=self._bucket, Key=key)
            path.write_bytes(response["Body"].read())
        except (BotoCoreError, ClientError) as error:
            raise TemporaryFailure from error

    def upload(self, path: Path, key: str) -> None:
        kind = "image/png" if path.suffix == ".png" else "image/jpeg"
        try:
            self._client.put_object(Bucket=self._bucket, Key=key, Body=path.read_bytes(), ContentType=kind)
        except (BotoCoreError, ClientError) as error:
            raise TemporaryFailure from error

    def delete(self, key: str) -> None:
        self._client.delete_object(Bucket=self._bucket, Key=key)

    def keys(self, prefix: str = "") -> list[str]:
        try:
            pages = self._client.get_paginator("list_objects_v2").paginate(
                Bucket=self._bucket, Prefix=prefix
            )
            return [item["Key"] for page in pages for item in page.get("Contents", [])]
        except (BotoCoreError, ClientError) as error:
            raise TemporaryFailure from error

    def fetch(self, key: str, path: Path) -> tuple[str, dict[str, str]] | None:
        """Writes the object to `path`, however large. Its type and metadata, or None if it is gone."""
        try:
            response = self._client.get_object(Bucket=self._bucket, Key=key)
            with path.open("wb") as file:
                for block in response["Body"].iter_chunks(1024 * 1024):
                    file.write(block)
        except ClientError as error:
            if error.response.get("Error", {}).get("Code") == "NoSuchKey":
                return None
            raise TemporaryFailure from error
        except BotoCoreError as error:
            raise TemporaryFailure from error
        return response.get("ContentType", "application/octet-stream"), response.get("Metadata", {})

    def put_file(
        self,
        path: Path,
        key: str,
        content_type: str = "application/octet-stream",
        metadata: dict[str, str] | None = None,
    ) -> None:
        """As `upload`, but of any type and size."""
        extra = {"ContentType": content_type, "Metadata": metadata or {}}
        try:
            self._client.upload_file(str(path), self._bucket, key, ExtraArgs=extra)
        except (Boto3Error, BotoCoreError, ClientError) as error:
            raise TemporaryFailure from error
