import { readImportPageFile } from "@/features/imports/file-response";

/** The bytes of a picture of one page, from this site, so that a canvas may cut a part out of it. */
export async function GET(
  _request: Request,
  { params }: RouteContext<"/api/v1/document-imports/[importId]/pages/[page]/picture">,
) {
  const { importId, page } = await params;
  return readImportPageFile(importId, page);
}
