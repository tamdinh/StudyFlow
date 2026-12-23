import "server-only";
import { lookup } from "node:dns";
import { request as requestHttp, type IncomingMessage } from "node:http";
import { request as requestHttps } from "node:https";
import { isIP, type LookupFunction } from "node:net";
import { MAX_DOCUMENT_BYTES, type LinkError } from "@/lib/import-schemas";
import { fileAddress, fileNameFrom } from "./file-link";
import { isPublicAddress } from "./public-address";

const MAX_REDIRECTS = 5;
const TIMEOUT_MS = 45_000;

/** What the server may connect to. Only tests use others than these. */
export type Reach = {
  isAllowedAddress: (address: string) => boolean;
  isAllowedPort: (port: string) => boolean;
};
const publicWeb: Reach = {
  isAllowedAddress: isPublicAddress,
  // Empty for the usual port of the protocol.
  isAllowedPort: (port) => port === "",
};

class Refused extends Error {}

/**
 * Anyone can have our server fetch an address, so it must not reach what only our server can: its own
 * network, other containers, the cloud's metadata. The check is part of the connection itself. A
 * separate check before it could be told another address than the connection.
 */
function get(address: URL, reach: Reach, signal: AbortSignal): Promise<IncomingMessage> {
  const host = address.hostname.replace(/^\[|\]$/g, "");
  if (
    !["http:", "https:"].includes(address.protocol) ||
    !reach.isAllowedPort(address.port) ||
    // Node looks up names only.
    (isIP(host) !== 0 && !reach.isAllowedAddress(host))
  ) {
    return Promise.reject(new Refused());
  }
  const checkedLookup: LookupFunction = (name, options, callback) =>
    lookup(name, { ...options, all: true }, (error, found) => {
      if (error) return callback(error, "");
      const [first] = found;
      if (!first || !found.every((each) => reach.isAllowedAddress(each.address))) {
        return callback(new Refused(), "");
      }
      if (options.all) callback(null, found);
      else callback(null, first.address, first.family);
    });
  return new Promise((resolve, reject) => {
    const request = address.protocol === "https:" ? requestHttps : requestHttp;
    request(
      {
        host,
        port: address.port || undefined,
        path: address.pathname + address.search,
        servername: isIP(host) ? undefined : host,
        headers: { accept: "*/*", "accept-encoding": "identity", "user-agent": "Mozilla/5.0" },
        lookup: checkedLookup,
        // A connection of its own, so that it is always checked.
        agent: false,
        signal,
      },
      resolve,
    )
      .on("error", reject)
      .end();
  });
}

async function readBody(response: IncomingMessage): Promise<Uint8Array<ArrayBuffer> | null> {
  if (Number(response.headers["content-length"]) > MAX_DOCUMENT_BYTES) return null;
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of response as AsyncIterable<Buffer>) {
    size += chunk.byteLength;
    if (size > MAX_DOCUMENT_BYTES) return null;
    chunks.push(chunk);
  }
  return new Uint8Array(Buffer.concat(chunks));
}

export type Download = { fileName: string; bytes: Uint8Array<ArrayBuffer>; isWebPage: boolean };

/** The file behind a link that anyone can open. Every redirect is checked like the link itself. */
export async function downloadFile(
  link: string,
  reach: Reach = publicWeb,
): Promise<Download | { error: LinkError | "size" }> {
  const signal = AbortSignal.timeout(TIMEOUT_MS);
  try {
    let address = fileAddress(new URL(link));
    for (let redirects = 0; redirects <= MAX_REDIRECTS; redirects += 1) {
      const response = await get(address, reach, signal);
      try {
        const { statusCode = 0, headers } = response;
        if (statusCode >= 300 && statusCode < 400 && headers.location) {
          address = new URL(headers.location, address);
          continue;
        }
        if ([401, 403, 404, 410].includes(statusCode)) return { error: "linkClosed" };
        if (statusCode !== 200) return { error: "linkFailed" };
        const bytes = await readBody(response);
        if (!bytes) return { error: "size" };
        return {
          bytes,
          fileName: fileNameFrom(headers["content-disposition"], address),
          isWebPage: /^(text\/html|application\/xhtml)/i.test(headers["content-type"] ?? ""),
        };
      } finally {
        response.destroy();
      }
    }
  } catch {
    // The same answer for all of these: what our server can and cannot reach is nobody's business.
  }
  return { error: "linkFailed" };
}
