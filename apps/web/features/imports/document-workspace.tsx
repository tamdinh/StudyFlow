"use client";

import type { PageRegion } from "@studyflow/database/schema";
import { Maximize2, Minimize2, ZoomIn, ZoomOut } from "lucide-react";
import {
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type PointerEvent,
  type ReactNode,
  type Ref,
} from "react";
import { Button } from "@/components/ui/button";
import { getMessages } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { SourcePage, type SourcePageData } from "./source-page";

/** How large the page is shown, as a share of the width of its pane. */
const ZOOMS = [50, 75, 100, 125, 150, 200, 250, 300];
const FIT = ZOOMS.indexOf(100);

/** The share of the width that the document has, in percent. */
const SPLIT = { start: 55, min: 30, max: 75, step: 5 };
const SPLIT_KEY = "studyflow:document-split";
const clampSplit = (value: number) => Math.min(SPLIT.max, Math.max(SPLIT.min, Math.round(value)));

const splitListeners = new Set<() => void>();
const listenToSplit = (listener: () => void) => {
  splitListeners.add(listener);
  return () => splitListeners.delete(listener);
};
// Kept in memory as well, for a browser that does not let a page store anything.
let chosenSplit: number | undefined;
const readSplit = () => {
  if (chosenSplit !== undefined) return chosenSplit;
  try {
    const stored = Number(window.localStorage.getItem(SPLIT_KEY));
    if (stored) return clampSplit(stored);
  } catch {}
  return SPLIT.start;
};
const chooseSplit = (value: number) => {
  chosenSplit = clampSplit(value);
  try {
    window.localStorage.setItem(SPLIT_KEY, String(chosenSplit));
  } catch {}
  splitListeners.forEach((listener) => listener());
};

type DocumentWorkspaceProps = {
  importId: string;
  pages: SourcePageData[];
  /** The page to show. Without `onTurn`, only the one to start with. */
  pageNumber: number | null;
  onTurn?: (page: number) => void;
  region: PageRegion | null;
  /** The page on which `region` is. */
  regionPage: number | null;
  spots?: (page: number) => { id: string; label: string; region: PageRegion }[];
  onPick?: (id: string) => void;
  hint?: string;
  /** Shown above the page on a small screen, to get back to what is below it. */
  back?: ReactNode;
  documentRef?: Ref<HTMLElement>;
  /** On a small screen the document comes after the rest instead of before it. */
  documentLast?: boolean;
  /** What is beside the document. */
  children: ReactNode;
};

/**
 * The original document beside what is made of it. The two can be given more or less room, the page
 * can be made larger, and both can fill the screen.
 */
export function DocumentWorkspace({
  importId,
  pages,
  pageNumber,
  onTurn,
  region,
  regionPage,
  spots,
  onPick,
  hint,
  back,
  documentRef,
  documentLast = false,
  children,
}: DocumentWorkspaceProps) {
  const { imports: text, questions } = getMessages();
  const titleId = useId();
  const documentId = useId();
  const split = useSyncExternalStore(listenToSplit, readSplit, () => SPLIT.start);
  const [zoom, setZoom] = useState(FIT);
  const [isFull, setFull] = useState(false);
  const [turned, setTurned] = useState(pageNumber);
  const shown = onTurn ? pageNumber : turned;
  const page = pages.find(({ number }) => number === shown) ?? pages[0];
  const turn = onTurn ?? setTurned;
  const dragging = useRef(false);

  useEffect(() => {
    if (!isFull) return;
    const root = document.documentElement;
    const before = root.style.overflow;
    root.style.overflow = "hidden";
    const leave = (event: KeyboardEvent) => {
      // An open dialog closes first.
      if (event.key === "Escape" && !document.querySelector("dialog[open]")) setFull(false);
    };
    window.addEventListener("keydown", leave);
    return () => {
      root.style.overflow = before;
      window.removeEventListener("keydown", leave);
    };
  }, [isFull]);

  const drag = ({ currentTarget, clientX }: PointerEvent<HTMLElement>) => {
    if (!dragging.current) return;
    const box = currentTarget.parentElement!.getBoundingClientRect();
    chooseSplit(((clientX - box.left) / box.width) * 100);
  };

  return (
    <div
      style={{ "--document": `${split}fr`, "--rest": `${100 - split}fr` } as CSSProperties}
      className={cn(
        "grid gap-y-6 lg:grid-cols-[minmax(0,var(--document))_1.5rem_minmax(0,var(--rest))]",
        isFull
          ? "fixed inset-0 z-30 grid-rows-[minmax(0,1fr)] bg-background p-2 sm:p-3"
          : "items-start",
      )}
    >
      <section
        ref={documentRef}
        aria-labelledby={titleId}
        className={cn(
          "flex min-w-0 flex-col gap-3 rounded-lg border bg-card p-3 sm:p-4",
          isFull
            ? "h-full min-h-0"
            : "max-h-[75dvh] lg:sticky lg:top-4 lg:h-[calc(100dvh-2rem)] lg:max-h-none",
          documentLast && !isFull && "max-lg:order-last",
        )}
      >
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <div className="flex flex-wrap items-baseline gap-x-3">
            <h2 id={titleId} className="text-lg font-bold">
              {text.document}
            </h2>
            {hint && <p className="text-sm text-muted-foreground max-sm:hidden">{hint}</p>}
          </div>
          <div role="group" aria-label={text.view} className="flex flex-wrap items-center gap-1">
            {page?.hasImage && (
              <>
                <Button
                  size="icon"
                  variant="ghost"
                  aria-label={text.zoomOut}
                  title={text.zoomOut}
                  disabled={zoom === 0}
                  onClick={() => setZoom(zoom - 1)}
                >
                  <ZoomOut aria-hidden />
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  className="min-w-16 tabular-nums"
                  aria-label={text.fitWidth(ZOOMS[zoom]!)}
                  title={text.fitWidth(ZOOMS[zoom]!)}
                  onClick={() => setZoom(FIT)}
                >
                  {ZOOMS[zoom]}%
                </Button>
                <Button
                  size="icon"
                  variant="ghost"
                  aria-label={text.zoomIn}
                  title={text.zoomIn}
                  disabled={zoom === ZOOMS.length - 1}
                  onClick={() => setZoom(zoom + 1)}
                >
                  <ZoomIn aria-hidden />
                </Button>
              </>
            )}
            <Button
              size="sm"
              variant="outline"
              aria-pressed={isFull}
              onClick={() => setFull(!isFull)}
            >
              {isFull ? <Minimize2 aria-hidden /> : <Maximize2 aria-hidden />}
              {isFull ? text.exitFullScreen : text.fullScreen}
            </Button>
          </div>
        </div>
        {pages.length > 1 && (
          <nav aria-label={questions.pages} className="flex flex-wrap gap-2">
            {pages.map(({ number }) => (
              <Button
                key={number}
                size="sm"
                variant={number === page?.number ? "default" : "outline"}
                aria-label={text.page(number)}
                aria-current={number === page?.number ? "page" : undefined}
                onClick={() => turn(number)}
              >
                {number}
              </Button>
            ))}
          </nav>
        )}
        {!isFull && back}
        <div
          id={documentId}
          data-scroll-box
          tabIndex={0}
          role="group"
          aria-labelledby={titleId}
          className="min-h-0 flex-1 overflow-auto"
        >
          {page && (
            <SourcePage
              importId={importId}
              page={page}
              zoom={ZOOMS[zoom]}
              region={regionPage === page.number ? region : null}
              spots={spots?.(page.number)}
              onPick={onPick}
            />
          )}
        </div>
      </section>
      {/* The line between the two, which can be moved. */}
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label={text.resize}
        aria-controls={documentId}
        aria-valuenow={split}
        aria-valuemin={SPLIT.min}
        aria-valuemax={SPLIT.max}
        tabIndex={0}
        title={text.resize}
        className={cn(
          "group flex cursor-col-resize touch-none justify-center max-lg:hidden",
          isFull ? "h-full" : "sticky top-4 h-[calc(100dvh-2rem)]",
        )}
        onPointerDown={(event) => {
          event.preventDefault();
          dragging.current = true;
          event.currentTarget.setPointerCapture(event.pointerId);
        }}
        onPointerMove={drag}
        onLostPointerCapture={() => (dragging.current = false)}
        onDoubleClick={() => chooseSplit(SPLIT.start)}
        onKeyDown={(event) => {
          const by = { ArrowLeft: -SPLIT.step, ArrowRight: SPLIT.step }[event.key];
          if (!by) return;
          event.preventDefault();
          chooseSplit(split + by);
        }}
      >
        <span className="h-full w-1 rounded-full bg-line group-hover:bg-primary group-focus-visible:bg-primary" />
      </div>
      <div
        className={cn(
          "flex min-w-0 flex-col gap-4",
          isFull && "h-full min-h-0 overflow-y-auto pr-1 max-lg:hidden",
        )}
      >
        {children}
      </div>
    </div>
  );
}
