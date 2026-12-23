/**
 * Where the file behind a link is. A share link of Google Drive, Google Docs or Dropbox opens a page
 * about the file, so it is turned into the address of the file itself. Others stay as they are.
 */
export function fileAddress(link: URL): URL {
  const host = link.hostname;
  if (host === "drive.google.com" || host === "docs.google.com") {
    const id = /\/d\/([\w-]{10,})/.exec(link.pathname)?.[1] ?? link.searchParams.get("id");
    if (!id) return link;
    // Links to files that need no account may carry this key.
    const key = link.searchParams.get("resourcekey");
    let address: URL;
    if (/^\/document\/(u\/\d+\/)?d\//.test(link.pathname)) {
      // Word keeps formulas as formulas. In a PDF they are only drawn.
      address = new URL(`https://docs.google.com/document/d/${id}/export?format=docx`);
    } else {
      // Otherwise Google asks for a click when it cannot check a file for viruses.
      address = new URL("https://drive.usercontent.google.com/download?export=download&confirm=t");
      address.searchParams.set("id", id);
    }
    if (key) address.searchParams.set("resourcekey", key);
    return address;
  }
  if (host === "www.dropbox.com" || host === "dropbox.com") {
    const address = new URL(link);
    address.searchParams.set("dl", "1");
    return address;
  }
  return link;
}

/** The name that the server gives the file, or else the end of its address. */
export function fileNameFrom(disposition: string | undefined, address: URL): string {
  const decode = (text: string) => {
    try {
      return decodeURIComponent(text);
    } catch {
      return text;
    }
  };
  const encoded = /filename\*\s*=\s*utf-8'[^']*'([^;]+)/i.exec(disposition ?? "")?.[1];
  if (encoded) return decode(encoded.trim());
  const plain = /filename\s*=\s*(?:"([^"]+)"|([^;]+))/i.exec(disposition ?? "");
  const name = plain?.[1] ?? plain?.[2];
  // Node reads headers as Latin-1, but many servers write UTF-8.
  if (name) return Buffer.from(name.trim(), "latin1").toString("utf8");
  return decode(address.pathname.split("/").findLast(Boolean) ?? "") || address.hostname;
}
