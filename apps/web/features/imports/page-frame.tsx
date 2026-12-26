"use client";

import type { PageRegion } from "@studyflow/database/schema";
import { useId, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { Button } from "@/components/ui/button";
import { getMessages } from "@/lib/i18n";
import { importPagePicturePath } from "@/lib/import-schemas";
import { areaBetween, moveArea, type Point } from "./crop-area";
import type { SourcePageData } from "./source-page";

const percent = (share: number) => `${share * 100}%`;
const MIDDLE: PageRegion = { x: 0.2, y: 0.2, width: 0.6, height: 0.3 };
const STEP = 0.01;
const DIRECTIONS: Partial<Record<string, Point>> = {
  ArrowLeft: { x: -STEP, y: 0 },
  ArrowRight: { x: STEP, y: 0 },
  ArrowUp: { x: 0, y: -STEP },
  ArrowDown: { x: 0, y: STEP },
};

/** Which page is shown, and where the frame on it is. It starts at `start`. */
export function usePageFrame(
  pages: SourcePageData[],
  start: { pageNumber: number; region: PageRegion | null },
) {
  const [number, setNumber] = useState(
    pages.some((page) => page.number === start.pageNumber)
      ? start.pageNumber
      : (pages[0]?.number ?? 1),
  );
  const [area, setArea] = useState(start.region ?? MIDDLE);
  const [isLoaded, setLoaded] = useState(false);
  const turn = (page: number) => {
    if (page === number) return;
    setNumber(page);
    setArea(MIDDLE);
    setLoaded(false);
  };
  return { number, area, setArea, isLoaded, setLoaded, turn };
}

type PageFrameProps = {
  importId: string;
  /** Only pages that have a picture. */
  pages: SourcePageData[];
  frame: ReturnType<typeof usePageFrame>;
  /** What the buttons of the pages, and the page itself, are called. */
  labels: { pages: string; area: string; hint: string };
  /** The picture of the page, for whoever cuts a part out of it. */
  imageRef?: React.Ref<HTMLImageElement>;
};

/** A page of the document, on which to draw a frame. */
export function PageFrame({ importId, pages, frame, labels, imageRef }: PageFrameProps) {
  const { imports: text } = getMessages();
  const hintId = useId();
  const anchor = useRef<Point>(null);
  const { number, area, setArea, isLoaded, setLoaded, turn } = frame;

  const pointOf = ({ currentTarget, clientX, clientY }: PointerEvent<HTMLElement>): Point => {
    const box = currentTarget.getBoundingClientRect();
    return { x: (clientX - box.left) / box.width, y: (clientY - box.top) / box.height };
  };
  const onKeyDown = (event: KeyboardEvent) => {
    const by = DIRECTIONS[event.key];
    if (!by) return;
    event.preventDefault();
    setArea((current) => moveArea(current, by, event.shiftKey));
  };

  return (
    <>
      <p id={hintId} className="text-sm text-muted-foreground">
        {labels.hint}
      </p>
      {pages.length > 1 && (
        <nav aria-label={labels.pages} className="flex flex-wrap gap-2">
          {pages.map((page) => (
            <Button
              key={page.number}
              size="sm"
              variant={page.number === number ? "default" : "outline"}
              aria-label={text.page(page.number)}
              aria-current={page.number === number ? "page" : undefined}
              onClick={() => turn(page.number)}
            >
              {page.number}
            </Button>
          ))}
        </nav>
      )}
      <div
        role="application"
        tabIndex={0}
        aria-label={labels.area}
        aria-describedby={hintId}
        data-testid="crop-page"
        // A finger draws the frame here instead of scrolling the screen.
        className="relative cursor-crosshair touch-none overflow-hidden rounded-sm border select-none"
        onKeyDown={onKeyDown}
        onPointerDown={(event) => {
          event.currentTarget.setPointerCapture(event.pointerId);
          anchor.current = pointOf(event);
        }}
        onPointerMove={(event) => {
          if (!anchor.current) return;
          const drawn = areaBetween(anchor.current, pointOf(event));
          if (drawn) setArea(drawn);
        }}
        onPointerUp={() => (anchor.current = null)}
        onPointerCancel={() => (anchor.current = null)}
      >
        {/* The canvas needs the element itself, from this site. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          key={number}
          ref={imageRef}
          src={importPagePicturePath(importId, number)}
          alt={text.pageImage(number)}
          draggable={false}
          className="pointer-events-none w-full"
          onLoad={() => setLoaded(true)}
        />
        {isLoaded && (
          <div
            // Shows the part where the question is when the page is opened.
            ref={(box) => box?.scrollIntoView({ block: "nearest" })}
            aria-hidden
            data-testid="crop-frame"
            className="pointer-events-none absolute border-2 border-primary shadow-[0_0_0_100vmax_rgb(27_37_89/0.28)]"
            style={{
              left: percent(area.x),
              top: percent(area.y),
              width: percent(area.width),
              height: percent(area.height),
            }}
          />
        )}
      </div>
    </>
  );
}
