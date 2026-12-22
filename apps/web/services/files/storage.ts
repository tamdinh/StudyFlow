import "server-only";
import { AwsClient } from "aws4fetch";
import { getStorageEnv } from "@/lib/env/server";

const LINK_SECONDS = 5 * 60;

/** Private object storage: Cloudflare R2, through the S3 protocol. */
export type Storage = {
  put: (key: string, body: Uint8Array<ArrayBuffer>, mimeType: string) => Promise<void>;
  delete: (key: string) => Promise<void>;
  /** A link that opens the file for five minutes, for anyone who has it. */
  link: (key: string) => Promise<string>;
};

/** Null when storage is not set up. */
export function getStorage(): Storage | null {
  const env = getStorageEnv();
  if (!env) return null;
  const { accessKeyId, secretAccessKey, endpoint, bucket } = env;
  const client = new AwsClient({ accessKeyId, secretAccessKey, service: "s3", region: "auto" });
  const address = (key: string) => `${endpoint.replace(/\/$/, "")}/${bucket}/${key}`;
  const send = async (key: string, init: RequestInit) => {
    const response = await client.fetch(address(key), init);
    if (!response.ok) throw new Error(`File storage answered ${response.status}`);
  };
  return {
    put: (key, body, mimeType) =>
      send(key, { method: "PUT", body, headers: { "Content-Type": mimeType } }),
    delete: (key) => send(key, { method: "DELETE" }),
    async link(key) {
      const url = new URL(address(key));
      url.searchParams.set("X-Amz-Expires", String(LINK_SECONDS));
      const signed = await client.sign(url, { method: "GET", aws: { signQuery: true } });
      return signed.url;
    },
  };
}
