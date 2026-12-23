import { redirectToImportFile } from "@/features/imports/file-response";

/** The original document. */
export async function GET(
  _request: Request,
  { params }: RouteContext<"/api/v1/document-imports/[importId]/file">,
) {
  return redirectToImportFile((await params).importId);
}
