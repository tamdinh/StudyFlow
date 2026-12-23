import { redirectToImportFile } from "@/features/imports/file-response";

/** A picture of one page. */
export async function GET(
  _request: Request,
  { params }: RouteContext<"/api/v1/document-imports/[importId]/pages/[page]">,
) {
  const { importId, page } = await params;
  return redirectToImportFile(importId, page);
}
