import { createServer, type RequestListener, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MAX_DOCUMENT_BYTES } from "@/lib/import-schemas";
import { downloadFile, type Reach } from "./download";

vi.mock("server-only", () => ({}));

const servers: Server[] = [];
async function serve(listener: RequestListener): Promise<string> {
  const server = createServer(listener);
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}
afterEach(() => {
  for (const server of servers.splice(0)) {
    server.closeAllConnections();
    server.close();
  }
});

/** Allows the server of these tests, by its number only. */
const local: Reach = {
  isAllowedAddress: (address) => address === "127.0.0.1",
  isAllowedPort: () => true,
};

describe("downloadFile", () => {
  it("follows redirects to the file", async () => {
    const address = await serve((request, response) => {
      if (request.url === "/link") response.writeHead(302, { location: "/files/de.pdf" }).end();
      else response.writeHead(200, { "content-type": "application/pdf" }).end("%PDF-1.7");
    });
    const result = await downloadFile(`${address}/link`, local);
    expect(result).toMatchObject({ fileName: "de.pdf", isWebPage: false });
    expect("bytes" in result && Buffer.from(result.bytes).toString()).toBe("%PDF-1.7");
  });

  it("never connects to an address that is not public", async () => {
    let requests = 0;
    const address = await serve((_, response) => {
      requests += 1;
      response.end("secret");
    });
    const { port } = new URL(address);
    const anyPort: Partial<Reach> = { isAllowedPort: () => true };
    const { isPublicAddress } = await import("./public-address");
    const reach = { isAllowedAddress: isPublicAddress, ...anyPort } as Reach;
    for (const host of ["127.0.0.1", "localhost", "[::1]", "[::ffff:127.0.0.1]", "2130706433"]) {
      expect(await downloadFile(`http://${host}:${port}/`, reach)).toEqual({ error: "linkFailed" });
    }
    expect(requests).toBe(0);
  });

  it("checks where a redirect leads, by number and by name", async () => {
    let secrets = 0;
    const secret = await serve((_, response) => {
      secrets += 1;
      response.end("secret");
    });
    const { port } = new URL(secret);
    for (const target of [
      `http://[::1]:${port}/`,
      `http://localhost:${port}/`,
      "file:///etc/passwd",
    ]) {
      const address = await serve((_, response) =>
        response.writeHead(302, { location: target }).end(),
      );
      // The first server is allowed, the name "localhost" and the second address are not.
      const first = new URL(address).port;
      let lookups = 0;
      const reach: Reach = {
        isAllowedAddress: () => (lookups += 1) === 1,
        isAllowedPort: (each) => each === first || each === port,
      };
      expect(await downloadFile(address, reach)).toEqual({ error: "linkFailed" });
    }
    expect(secrets).toBe(0);
  });

  it("uses only the usual ports", async () => {
    const address = await serve((_, response) => response.end("%PDF-1.7"));
    const reach = { ...local, isAllowedPort: (port: string) => port === "" };
    expect(await downloadFile(address, reach)).toEqual({ error: "linkFailed" });
  });

  it("stops at the limits", async () => {
    const endless = await serve((_, response) =>
      response.writeHead(302, { location: "/again" }).end(),
    );
    expect(await downloadFile(endless, local)).toEqual({ error: "linkFailed" });

    const declared = await serve((_, response) =>
      response.writeHead(200, { "content-length": MAX_DOCUMENT_BYTES + 1 }).write("%PDF"),
    );
    expect(await downloadFile(declared, local)).toEqual({ error: "size" });

    const undeclared = await serve((_, response) => {
      const chunk = Buffer.alloc(1024 * 1024);
      const more = () => {
        while (!response.destroyed && response.write(chunk));
      };
      response.on("drain", more);
      more();
    });
    expect(await downloadFile(undeclared, local)).toEqual({ error: "size" });
  });

  it("says when a link is closed or leads to a web page", async () => {
    const address = await serve((request, response) =>
      request.url === "/page"
        ? response.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end("<html>")
        : response.writeHead(request.url === "/closed" ? 403 : 500).end(),
    );
    expect(await downloadFile(`${address}/closed`, local)).toEqual({ error: "linkClosed" });
    expect(await downloadFile(`${address}/broken`, local)).toEqual({ error: "linkFailed" });
    expect(await downloadFile(`${address}/page`, local)).toMatchObject({ isWebPage: true });
  });
});
