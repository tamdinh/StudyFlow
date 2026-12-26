"use client";

import Link from "@/components/link";
import { useRef, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { getMessages } from "@/lib/i18n";
import { importFilePath } from "@/lib/import-schemas";
import type { QuestionSource } from "@/services/imports";
import { DocumentWorkspace } from "./document-workspace";

/** A question of the bank beside the place in the document where it was read. */
export function QuestionSourceWorkspace({
  source,
  children,
}: {
  source: QuestionSource;
  children: ReactNode;
}) {
  const text = getMessages().imports;
  const documentBox = useRef<HTMLElement>(null);
  const { importId, foundId, fileName, number, pageNumber, region, pages } = source;
  const link = "font-semibold text-primary underline";
  return (
    <DocumentWorkspace
      importId={importId}
      pages={pages}
      pageNumber={pageNumber}
      region={region}
      regionPage={pageNumber}
      documentRef={documentBox}
      documentLast
    >
      <div className="flex flex-col gap-2 rounded-lg border bg-card px-4 py-3">
        <p className="wrap-anywhere">{text.readFrom(fileName, number, pageNumber)}</p>
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
          {/* On a small screen the document is below. */}
          <Button
            size="sm"
            variant="outline"
            className="lg:hidden"
            onClick={() => documentBox.current?.scrollIntoView()}
          >
            {text.show}
          </Button>
          <Link href={`/imports/${importId}#${foundId}`} className={link}>
            {text.compareAll}
          </Link>
          <a href={importFilePath(importId)} target="_blank" rel="noreferrer" className={link}>
            {text.openFile}
          </a>
        </div>
      </div>
      {children}
    </DocumentWorkspace>
  );
}
