"use client";

import type { PageRegion } from "@studyflow/database/schema";
import { useId, useRef, useState } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { uploadImage } from "@/features/questions/upload-image";
import { getMessages } from "@/lib/i18n";
import { PageFrame, usePageFrame } from "./page-frame";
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

/** The share of a page that its text usually takes up, between the margins. */
const TEXT_SHARE = 0.8;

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
  const image = useRef<HTMLImageElement>(null);
  const frame = usePageFrame(pages, start);
  const { area, isLoaded } = frame;
  const [isSaving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);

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
      <PageFrame
        importId={importId}
        pages={pages}
        frame={frame}
        imageRef={image}
        labels={{ pages: text.cropPages, area: text.cropArea, hint: text.cropHint }}
      />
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
