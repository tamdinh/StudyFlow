"use client";

import { questionTypes, type QuestionType } from "@studyflow/question-schema";
import Form from "next/form";
import { FormButton } from "@/components/form-button";
import { FormField } from "@/components/form-field";
import { NativeSelect } from "@/components/ui/native-select";
import { getMessages } from "@/lib/i18n";

/** Opens the same page with the question read as another type. Works without JavaScript. */
export function TypePicker({ current }: { current: QuestionType }) {
  const { imports: text, questions } = getMessages();
  return (
    <Form action="" className="flex flex-col items-start gap-3">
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
      <FormButton variant="outline" size="sm">
        {text.apply}
      </FormButton>
    </Form>
  );
}
