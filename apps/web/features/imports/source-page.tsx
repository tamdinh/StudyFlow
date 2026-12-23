"use client";

import type { PageRegion } from "@studyflow/database/schema";
import { useEffect, useRef } from "react";
import { getMessages } from "@/lib/i18n";
import { importPagePath } from "@/lib/import-schemas";

export type SourcePageData = {
  number: number;
  text: string;
  isScanned: boolean;
  hasImage: boolean;
};
type SourcePageProps = {
  importId: string;
  page: SourcePageData;
  /** The part to point at. */
  region: PageRegion | null;
};

const percent = (share: number) => `${share * 100}%`;

/** A page of the original document, with a frame around one question. */
export function SourcePage({ importId, page, region }: SourcePageProps) {
  const text = getMessages().imports;
  const frame = useRef<HTMLDivElement>(null);

  // Scrolls the document's own box only. `scrollIntoView` would move the whole page as well.
  useEffect(() => {
    const box = frame.current?.closest<HTMLElement>("[data-scroll-box]");
    if (!frame.current || !box) return;
    const distance = frame.current.getBoundingClientRect().top - box.getBoundingClientRect().top;
    box.scrollTop += distance - 24;
  }, [region, page.number]);

  if (!page.hasImage) {
    return (
      <div className="flex flex-col gap-3">
        <p className="text-sm text-muted-foreground">{text.noPreview}</p>
        <p className="text-sm whitespace-pre-wrap wrap-anywhere">{page.text}</p>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-3">
      {page.isScanned && <p className="text-sm text-muted-foreground">{text.scannedPage}</p>}
      <div className="relative">
        {/* The address redirects to private storage, which next/image cannot follow for one person. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          key={page.number}
          src={importPagePath(importId, page.number)}
          alt={text.pageImage(page.number)}
          className="w-full rounded-sm border"
        />
        {region && (
          <div
            ref={frame}
            aria-hidden
            data-testid="source-region"
            className="pointer-events-none absolute rounded-sm border-2 border-primary bg-primary/10"
            style={{
              left: `calc(${percent(region.x)} - 4px)`,
              top: `calc(${percent(region.y)} - 4px)`,
              width: `calc(${percent(region.width)} + 8px)`,
              height: `calc(${percent(region.height)} + 8px)`,
            }}
          />
        )}
      </div>
    </div>
  );
}
