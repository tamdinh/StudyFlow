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
  /** The questions of this page, to choose one by clicking on it. */
  spots?: { id: string; label: string; region: PageRegion }[];
  onPick?: (id: string) => void;
  /** The width of the page in percent of what there is room for. */
  zoom?: number;
};

const percent = (share: number) => `${share * 100}%`;

const boxStyle = ({ x, y, width, height }: PageRegion) => ({
  left: `calc(${percent(x)} - 4px)`,
  top: `calc(${percent(y)} - 4px)`,
  width: `calc(${percent(width)} + 8px)`,
  height: `calc(${percent(height)} + 8px)`,
});

// Scrolls the document's own box only. `scrollIntoView` would move the whole page as well.
function scrollToFrame(frame: HTMLElement | null) {
  const box = frame?.closest<HTMLElement>("[data-scroll-box]");
  if (!frame || !box) return;
  const to = frame.getBoundingClientRect();
  const from = box.getBoundingClientRect();
  box.scrollTop += to.top - from.top - 24;
  box.scrollLeft += to.left - from.left - 24;
}

/** A page of the original document, with a frame around one question. */
export function SourcePage({
  importId,
  page,
  region,
  spots = [],
  onPick,
  zoom = 100,
}: SourcePageProps) {
  const text = getMessages().imports;
  const frame = useRef<HTMLDivElement>(null);

  useEffect(() => scrollToFrame(frame.current), [region, page.number, zoom]);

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
      <div className="relative mx-auto" style={{ width: `${zoom}%` }}>
        {/* The address redirects to private storage, which next/image cannot follow for one person. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          key={page.number}
          src={importPagePath(importId, page.number)}
          alt={text.pageImage(page.number)}
          // The frame has no place until the picture of a newly opened page has its height.
          onLoad={() => scrollToFrame(frame.current)}
          className="w-full rounded-sm border"
        />
        {spots.map((spot) => (
          <button
            key={spot.id}
            type="button"
            aria-label={text.pick(spot.label)}
            className="absolute rounded-sm border-2 border-transparent hover:border-primary/60"
            style={boxStyle(spot.region)}
            onClick={() => onPick?.(spot.id)}
          />
        ))}
        {region && (
          <div
            ref={frame}
            aria-hidden
            data-testid="source-region"
            className="pointer-events-none absolute rounded-sm border-2 border-primary bg-primary/10"
            style={boxStyle(region)}
          />
        )}
      </div>
    </div>
  );
}
