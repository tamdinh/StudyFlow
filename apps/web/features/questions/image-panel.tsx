"use client";

import { useState, useTransition } from "react";
import { FormField } from "@/components/form-field";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { getMessages } from "@/lib/i18n";
import { uploadImage } from "./upload-image";

type ImagePanelProps = {
  onDone: (image: { assetId: string; alt: string }) => void;
  onCancel: () => void;
};

export function ImagePanel({ onDone, onCancel }: ImagePanelProps) {
  const { form, questions } = getMessages();
  const text = questions.image;
  const [file, setFile] = useState<File>();
  const [alt, setAlt] = useState("");
  const [failed, setFailed] = useState(false);
  const [pending, startTransition] = useTransition();

  const upload = () =>
    startTransition(async () => {
      if (!file) return;
      setFailed(false);
      try {
        onDone({ assetId: await uploadImage(file), alt: alt.trim() });
      } catch {
        setFailed(true);
      }
    });

  return (
    <div className="flex flex-col gap-3 border-t bg-accent/40 p-3">
      {failed && <Alert variant="error">{text.failed}</Alert>}
      <FormField label={text.choose}>
        {(control) => (
          <Input
            {...control}
            type="file"
            accept="image/png,image/jpeg,image/webp,.heic,.heif"
            className="py-2"
            onChange={(event) => setFile(event.target.files?.[0])}
          />
        )}
      </FormField>
      <FormField label={text.alt} hint={text.altHint}>
        {(control) => (
          <Input
            {...control}
            value={alt}
            maxLength={300}
            onChange={(event) => setAlt(event.target.value)}
          />
        )}
      </FormField>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" disabled={!file || pending} aria-busy={pending} onClick={upload}>
          {pending ? text.uploading : text.insert}
        </Button>
        <Button size="sm" variant="outline" disabled={pending} onClick={onCancel}>
          {form.cancel}
        </Button>
      </div>
    </div>
  );
}
