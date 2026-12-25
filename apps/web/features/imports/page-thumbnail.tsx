"use client";

import { useState } from "react";
import { isPhoto } from "@/lib/open-photo";

/** A small look at a chosen photo, so that a blurred page is noticed before it is sent. */
export function PageThumbnail({ file, fallback }: { file: File; fallback: string }) {
  // Not every browser can show every photo, for example HEIC.
  const [isUnreadable, setUnreadable] = useState(false);
  return (
    <span
      aria-hidden="true"
      className="grid h-14 w-12 shrink-0 place-items-center overflow-hidden rounded-lg border-[1.5px] border-input text-xs font-bold"
    >
      {isPhoto(file) && !isUnreadable ? (
        // eslint-disable-next-line @next/next/no-img-element -- a file of this browser
        <img
          alt=""
          className="size-full object-cover"
          ref={(image) => {
            if (!image) return;
            const url = URL.createObjectURL(file);
            image.src = url;
            return () => URL.revokeObjectURL(url);
          }}
          onError={() => setUnreadable(true)}
        />
      ) : (
        fallback
      )}
    </span>
  );
}
