"use client";

import { questionTypes, type QuestionType } from "@studyflow/question-schema";
import { FormField } from "@/components/form-field";
import { Button } from "@/components/ui/button";
import { NativeSelect } from "@/components/ui/native-select";
import { getMessages } from "@/lib/i18n";

/** Opens the same page with the question read as another type. Works without JavaScript. */
export function TypePicker({ current }: { current: QuestionType }) {
  const { imports: text, questions } = getMessages();
  return (
    <form className="flex flex-col items-start gap-3">
      <FormField label={text.asType} hint={text.asTypeHint}>
        {(control) => (
          <NativeSelect {...control} key={current} name="type" defaultValue={current}>
            {questionTypes.map((type) => (
              <option key={type} value={type}>
                {questions.types[type]}
              </option>
            ))}
          </NativeSelect>
        )}
      </FormField>
      <Button type="submit" variant="outline" size="sm">
        {text.apply}
      </Button>
    </form>
  );
}
