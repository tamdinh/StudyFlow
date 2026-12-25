"use client";

import { Camera as CameraIcon } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { createPortal } from "react-dom";
import { PageLoading } from "@/components/page-loading";
import { getMessages } from "@/lib/i18n";
import { MAX_PAGES } from "@/lib/import-schemas";
import { Camera } from "./camera";
import { deliverPages, heldPages } from "./captured-pages";

/** The middle of the bar of a phone: opens the camera at once, over whatever page is open. */
export function CaptureButton() {
  const { nav } = getMessages();
  const router = useRouter();
  const path = usePathname();
  /** The number of photos taken before, while the camera is open. */
  const [before, setBefore] = useState<number>();
  const [leaving, startLeaving] = useTransition();

  return (
    <>
      {leaving && <PageLoading />}
      <button
        type="button"
        className="flex min-h-14 flex-[1.2] items-center justify-center gap-2 rounded-2xl bg-primary font-extrabold text-primary-foreground shadow-[0_4px_0_var(--primary-shadow)]"
        onClick={() => setBefore(heldPages())}
      >
        <CameraIcon aria-hidden />
        {nav.capture}
      </button>
      {before !== undefined &&
        // Outside the bar, which is hidden when a phone is turned on its side.
        createPortal(
          <Camera
            before={before}
            room={MAX_PAGES - before}
            onDone={(pages) => {
              setBefore(undefined);
              deliverPages(pages);
              if (path !== "/imports") startLeaving(() => router.push("/imports"));
            }}
            onCancel={() => setBefore(undefined)}
          />,
          document.body,
        )}
    </>
  );
}
