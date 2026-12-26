"use client";

import type { PageRegion } from "@studyflow/database/schema";
import { useId, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { uploadImage } from "@/features/questions/upload-image";
import { getMessages } from "@/lib/i18n";
import { importPagePicturePath } from "@/lib/import-schemas";
import { areaBetween, moveArea, type Point } from "./crop-area";
import type { SourcePageData } from "./source-page";

type CropPictureProps = {
  importId: string;
  /** Only pages that have a picture. */
  pages: SourcePageData[];
  /** Where the question is, to start there. */
  pageNumber: number;
  region: PageRegion | null;
  /** Keeps the uploaded picture with the question, `width` percent as wide as its text. */
  onCut: (assetId: string, width: number) => Promise<boolean>;
  onClose: () => void;
};

const percent = (share: number) => `${share * 100}%`;
const MIDDLE: PageRegion = { x: 0.2, y: 0.2, width: 0.6, height: 0.3 };
const STEP = 0.01;
/** The share of a page that its text usually takes up, between the margins. */
const TEXT_SHARE = 0.8;
const DIRECTIONS: Partial<Record<string, Point>> = {
  ArrowLeft: { x: -STEP, y: 0 },
  ArrowRight: { x: STEP, y: 0 },
  ArrowUp: { x: 0, y: -STEP },
  ArrowDown: { x: 0, y: STEP },
};

async function cutOut(image: HTMLImageElement, area: PageRegion): Promise<File> {
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(area.width * image.naturalWidth));
  canvas.height = Math.max(1, Math.round(area.height * image.naturalHeight));
  canvas
    .getContext("2d")
    ?.drawImage(
      image,
      area.x * image.naturalWidth,
      area.y * image.naturalHeight,
      canvas.width,
      canvas.height,
      0,
      0,
      canvas.width,
      canvas.height,
    );
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!blob) throw new Error("The picture could not be cut out");
  return new File([blob], "picture.png", { type: blob.type });
}

/** A page of the document, on which to draw a frame around the picture of a question. */
export function CropPicture({ importId, pages, onCut, onClose, ...start }: CropPictureProps) {
  const { form, imports: text } = getMessages();
  const titleId = useId();
  const hintId = useId();
  const image = useRef<HTMLImageElement>(null);
  const anchor = useRef<Point>(null);
  const [number, setNumber] = useState(
    pages.some((page) => page.number === start.pageNumber) ? start.pageNumber : pages[0]!.number,
  );
  const [area, setArea] = useState(start.region ?? MIDDLE);
  const [isLoaded, setLoaded] = useState(false);
  const [isSaving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);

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
  const save = async () => {
    setSaving(true);
    setFailed(false);
    try {
      // As large beside the text as on the page.
      const width = Math.min(100, Math.max(10, Math.round((area.width / TEXT_SHARE) * 100)));
      if (await onCut(await uploadImage(await cutOut(image.current!, area)), width)) {
        onClose();
        return;
      }
      setFailed(true);
    } catch {
      setFailed(true);
    }
    setSaving(false);
  };

  return (
    <section aria-labelledby={titleId} className="flex flex-col gap-3">
      <h4 id={titleId} className="font-bold">
        {text.cropTitle}
      </h4>
      <p id={hintId} className="text-sm text-muted-foreground">
        {text.cropHint}
      </p>
      {pages.length > 1 && (
        <nav aria-label={text.cropPages} className="flex flex-wrap gap-2">
          {pages.map((page) => (
            <Button
              key={page.number}
              size="sm"
              variant={page.number === number ? "default" : "outline"}
              aria-label={text.page(page.number)}
              aria-current={page.number === number ? "page" : undefined}
              onClick={() => {
                if (page.number === number) return;
                setNumber(page.number);
                setArea(MIDDLE);
                setLoaded(false);
              }}
            >
              {page.number}
            </Button>
          ))}
        </nav>
      )}
      <div
        role="application"
        tabIndex={0}
        aria-label={text.cropArea}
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
          ref={image}
          src={importPagePicturePath(importId, number)}
          alt={text.pageImage(number)}
          draggable={false}
          className="pointer-events-none w-full"
          onLoad={() => setLoaded(true)}
        />
        {isLoaded && (
          <div
            // Shows the part where the question is when the page is opened.
            ref={(frame) => frame?.scrollIntoView({ block: "nearest" })}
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
      {failed && <Alert variant="error">{text.cropFailed}</Alert>}
      <div className="flex flex-wrap gap-2">
        <Button disabled={!isLoaded} pending={isSaving} className="max-sm:w-full" onClick={save}>
          {text.useCrop}
        </Button>
        <Button variant="outline" disabled={isSaving} onClick={onClose}>
          {form.cancel}
        </Button>
      </div>
    </section>
  );
}
