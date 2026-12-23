"""Private object storage: Cloudflare R2, through the S3 protocol."""

from pathlib import Path

import boto3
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
            region_name="auto",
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
