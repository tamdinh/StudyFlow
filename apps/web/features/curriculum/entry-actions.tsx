"use client";

import { useState } from "react";
import { ConfirmAction } from "@/components/confirm-action";
import { Button } from "@/components/ui/button";
import { getMessages } from "@/lib/i18n";
import type { CurriculumKind } from "@/lib/question-schemas";
import { deleteFromCurriculumAction, renameInCurriculumAction } from "./actions";
import { NameForm } from "./name-form";

type EntryActionsProps = { kind: CurriculumKind; id: string; name: string };

/** Renames or deletes something the user added. */
export function EntryActions({ kind, id, name }: EntryActionsProps) {
  const { curriculum: text, form } = getMessages();
  const [isRenaming, setIsRenaming] = useState(false);
  if (isRenaming) {
    return (
      <div className="flex w-full flex-col gap-2">
        <NameForm
          label={text.newName}
          submitLabel={text.rename}
          defaultName={name}
          save={renameInCurriculumAction.bind(null, kind, id)}
          onSaved={() => setIsRenaming(false)}
        />
        <Button
          variant="outline"
          size="sm"
          className="self-start"
          onClick={() => setIsRenaming(false)}
        >
          {form.cancel}
        </Button>
      </div>
    );
  }
  return (
    <div className="flex gap-2">
      <Button
        variant="outline"
        size="sm"
        aria-label={`${text.rename}: ${name}`}
        onClick={() => setIsRenaming(true)}
      >
        {text.rename}
      </Button>
      <ConfirmAction
        size="sm"
        label={text.delete}
        title={text.deleteTitle(name)}
        hint={text.deleteHint}
        action={deleteFromCurriculumAction.bind(null, kind, id)}
      />
    </div>
  );
}
