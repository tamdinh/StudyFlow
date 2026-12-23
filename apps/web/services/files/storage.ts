import "server-only";
import { AwsClient } from "aws4fetch";
import { getStorageEnv } from "@/lib/env/server";

const LINK_SECONDS = 5 * 60;
const TIMEOUT_MS = 60_000;

/** Private object storage: Cloudflare R2, through the S3 protocol. */
export type Storage = {
  put: (key: string, body: Uint8Array<ArrayBuffer>, mimeType: string) => Promise<void>;
  delete: (key: string) => Promise<void>;
  read: (key: string) => Promise<Uint8Array<ArrayBuffer>>;
  /** A link that opens the file for five minutes, for anyone who has it. */
  link: (key: string) => Promise<string>;
};

export type StorageConfig = {
  endpoint: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  /** R2 takes "auto"; Amazon wants the bucket's own region. */
  region?: string;
};

/** Null when storage is not set up. */
export function getStorage(): Storage | null {
  const env = getStorageEnv();
  return env ? createStorage(env) : null;
}

/** A bucket of any service that speaks the S3 protocol. */
export function createStorage({
  accessKeyId,
  secretAccessKey,
  endpoint,
  bucket,
  region = "auto",
}: StorageConfig): Storage {
  const client = new AwsClient({ accessKeyId, secretAccessKey, service: "s3", region });
  const address = (key: string) => `${endpoint.replace(/\/$/, "")}/${bucket}/${key}`;
  const send = async (key: string, init: RequestInit) => {
    // Not `client.fetch`: it passes fetch a `Request`, whose body Next.js turns into a stream. A
    // stream is sent without Content-Length, and R2 refuses the upload with 411.
    for (let attempt = 1; ; attempt += 1) {
      const { url, method, headers } = await client.sign(address(key), init);
      const response = await fetch(url, {
        method,
        headers,
        body: init.body,
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (response.ok) return response;
      const isTemporary = response.status === 429 || response.status >= 500;
      if (!isTemporary || attempt === 3) {
        throw new Error(`File storage answered ${response.status}`);
      }
      await new Promise((resolve) => setTimeout(resolve, attempt * 500));
    }
  };
  return {
    async put(key, body, mimeType) {
      await send(key, { method: "PUT", body, headers: { "Content-Type": mimeType } });
    },
    async delete(key) {
      await send(key, { method: "DELETE" });
    },
    async read(key) {
      const response = await send(key, { method: "GET" });
      return new Uint8Array(await response.arrayBuffer());
    },
    async link(key) {
      const url = new URL(address(key));
      url.searchParams.set("X-Amz-Expires", String(LINK_SECONDS));
      const signed = await client.sign(url, { method: "GET", aws: { signQuery: true } });
      return signed.url;
    },
  };
}
