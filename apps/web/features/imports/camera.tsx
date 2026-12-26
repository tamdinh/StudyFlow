"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Button, buttonVariants } from "@/components/ui/button";
import { findSheet, type Sheet } from "@/lib/find-sheet";
import { getMessages } from "@/lib/i18n";
import { cn } from "@/lib/utils";

type CameraProps = {
  /** How many pages were chosen before, so that the numbers go on. */
  before: number;
  /** How many more may be taken. */
  room: number;
  onDone: (files: File[]) => void;
  onCancel: () => void;
};

/** Pixels of the longer side of the small picture in which the edges are looked for. */
const SEARCH_SIDE = 240;
const SEARCH_EVERY_MS = 300;
/** As large as the camera has: small print has to stay readable. */
const WISHED: MediaTrackConstraints = {
  facingMode: { ideal: "environment" },
  width: { ideal: 4096 },
  height: { ideal: 3072 },
};

type PhotoSize = { imageWidth: number; imageHeight: number };
type StillCamera = new (track: MediaStreamTrack) => {
  takePhoto: (size?: PhotoSize) => Promise<Blob>;
  getPhotoCapabilities: () => Promise<Record<keyof PhotoSize, { max: number }>>;
};

/**
 * Some Android phones show nothing when asked for a picture as large as WISHED. Their browser takes
 * photos apart from the picture on the screen, so that one can be of an ordinary size.
 */
function wished(): MediaTrackConstraints {
  if (!("ImageCapture" in window && /Android/i.test(navigator.userAgent))) return WISHED;
  return { ...WISHED, width: { ideal: 1920 }, height: { ideal: 1440 } };
}

function look(video: HTMLVideoElement, canvas: HTMLCanvasElement): Sheet | null {
  const scale = SEARCH_SIDE / Math.max(video.videoWidth, video.videoHeight);
  canvas.width = Math.round(video.videoWidth * scale);
  canvas.height = Math.round(video.videoHeight * scale);
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context || !canvas.width || !canvas.height) return null;
  context.drawImage(video, 0, 0, canvas.width, canvas.height);
  const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
  const grey = new Uint8Array(canvas.width * canvas.height);
  for (let index = 0; index < grey.length; index += 1) {
    const at = index * 4;
    grey[index] = (data[at]! * 299 + data[at + 1]! * 587 + data[at + 2]! * 114) / 1000;
  }
  return findSheet(grey, canvas.width, canvas.height);
}

/** A photo from the camera itself where the browser can, otherwise the picture on the screen. */
async function photograph(video: HTMLVideoElement): Promise<Blob> {
  const { ImageCapture } = window as { ImageCapture?: StillCamera };
  const [track] = (video.srcObject as MediaStream).getVideoTracks();
  if (ImageCapture && track) {
    const camera = new ImageCapture(track);
    // Without a size, the photo can be as small as the picture on the screen.
    const large = camera.getPhotoCapabilities().then(({ imageWidth, imageHeight }) =>
      camera.takePhoto({
        imageWidth: Math.min(imageWidth.max, 4096),
        imageHeight: Math.min(imageHeight.max, 3072),
      }),
    );
    const still = await large.catch(() => camera.takePhoto()).catch(() => null);
    if (still) return still;
  }
  const canvas = document.createElement("canvas");
  canvas.width = video.videoWidth;
  canvas.height = video.videoHeight;
  canvas.getContext("2d")?.drawImage(video, 0, 0);
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, "image/jpeg", 0.92),
  );
  if (!blob) throw new Error("The browser cannot write a JPEG");
  return blob;
}

/** The camera of a phone, which says when it sees the whole page. One photo for each page. */
export function Camera({ before, room, onDone, onCancel }: CameraProps) {
  const { form, imports } = getMessages();
  const text = imports.camera;
  const titleId = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const [isUnavailable, setUnavailable] = useState(false);
  const [size, setSize] = useState<{ width: number; height: number }>();
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [taken, setTaken] = useState<File[]>([]);
  const [isTaking, setTaking] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    dialog.current?.showModal();
    let stream: MediaStream | undefined;
    let isGone = false;
    const element = video.current;
    const open = async () => {
      stream = await navigator.mediaDevices.getUserMedia({ video: wished(), audio: false });
      // Closed while the person was still being asked for permission.
      if (isGone || !element) return stream.getTracks().forEach((track) => track.stop());
      element.srcObject = stream;
      await element.play();
    };
    open().catch(() => !isGone && setUnavailable(true));
    const canvas = document.createElement("canvas");
    const timer = setInterval(() => {
      if (element && element.videoWidth > 0) setSheet(look(element, canvas));
    }, SEARCH_EVERY_MS);
    return () => {
      isGone = true;
      clearInterval(timer);
      stream?.getTracks().forEach((track) => track.stop());
    };
  }, []);

  const take = async () => {
    setTaking(true);
    setFailed(false);
    try {
      const blob = await photograph(video.current!);
      const name = `${text.fileName(before + taken.length + 1)}.jpg`;
      setTaken((current) => [...current, new File([blob], name, { type: "image/jpeg" })]);
    } catch {
      setFailed(true);
    }
    setTaking(false);
  };
  const fileInput = (props: { capture?: "environment"; label: string; accept: string }) => (
    <input
      type="file"
      multiple={!props.capture}
      capture={props.capture}
      accept={props.accept}
      aria-label={props.label}
      className="absolute inset-0 size-full cursor-pointer opacity-0"
      onChange={(event) => {
        const chosen = [...(event.target.files ?? [])];
        if (chosen.length) onDone([...taken, ...chosen]);
      }}
    />
  );
  const link =
    "relative flex min-h-12 items-center font-bold underline has-focus-visible:outline-3 has-focus-visible:outline-ring";

  return (
    <dialog
      ref={dialog}
      aria-labelledby={titleId}
      className="m-0 h-dvh max-h-none w-screen max-w-none bg-foreground p-4 text-card"
      onCancel={(event) => {
        event.preventDefault();
        onCancel();
      }}
    >
      <div className="flex h-full flex-col items-center gap-3">
        <div className="flex w-full items-center justify-between gap-3">
          <button type="button" className="min-h-11 min-w-11 font-bold" onClick={onCancel}>
            {form.cancel}
          </button>
          <h2 id={titleId} className="text-xl font-bold">
            {text.title(before + taken.length + 1)}
          </h2>
          <span aria-hidden="true" className="w-11" />
        </div>
        <div className="flex min-h-0 w-full flex-1 flex-col items-center justify-center gap-3">
          {isUnavailable ? (
            <>
              <p role="alert" className="max-w-sm text-center">
                {text.unavailable}
              </p>
              <div className="relative">
                <span aria-hidden="true" className={buttonVariants({ variant: "outline" })}>
                  {text.system}
                </span>
                {fileInput({ label: text.system, accept: "image/*", capture: "environment" })}
              </div>
            </>
          ) : (
            <>
              <div className="relative min-h-0 overflow-hidden rounded-xl">
                <video
                  ref={video}
                  autoPlay
                  muted
                  playsInline
                  aria-label={text.view}
                  className="block max-h-[62dvh] max-w-full"
                  onLoadedMetadata={(event) => {
                    const { videoWidth, videoHeight } = event.currentTarget;
                    setSize({ width: videoWidth, height: videoHeight });
                  }}
                />
                {sheet && (
                  <svg
                    aria-hidden="true"
                    viewBox="0 0 1 1"
                    preserveAspectRatio="none"
                    className="pointer-events-none absolute inset-0 size-full"
                  >
                    <polygon
                      points={sheet.map(({ x, y }) => `${x},${y}`).join(" ")}
                      vectorEffect="non-scaling-stroke"
                      className="fill-sun/20 stroke-sun stroke-4"
                    />
                  </svg>
                )}
              </div>
              <p
                role="status"
                className={cn(
                  "rounded-md px-4 py-2 text-center font-bold",
                  sheet ? "bg-sun text-foreground" : "bg-card/15",
                )}
              >
                {!size ? text.starting : sheet ? text.found : text.aim}
              </p>
              {failed && <p role="alert">{text.failed}</p>}
              {/* A way out on a phone that shows no picture here: its own camera. */}
              <div className={cn(link, "text-center")}>
                <span aria-hidden="true">{text.noView}</span>
                {fileInput({ label: text.noView, accept: "image/*", capture: "environment" })}
              </div>
            </>
          )}
        </div>
        <div className="grid w-full grid-cols-[1fr_auto_1fr] items-center gap-3">
          <div className={cn(link, "justify-self-start")}>
            <span aria-hidden="true">{imports.choose}</span>
            {fileInput({ label: imports.choose, accept: ".pdf,.docx,image/*,.heic,.heif" })}
          </div>
          <button
            type="button"
            aria-label={text.snap}
            disabled={!size || isUnavailable || isTaking || taken.length >= room}
            className="size-20 rounded-full border-6 border-card bg-pen ring-4 ring-foreground ring-inset disabled:opacity-40"
            onClick={take}
          />
          <Button
            variant="outline"
            className={cn("justify-self-end", taken.length === 0 && "invisible")}
            onClick={() => onDone(taken)}
          >
            {text.done(taken.length)}
          </Button>
        </div>
      </div>
    </dialog>
  );
}
