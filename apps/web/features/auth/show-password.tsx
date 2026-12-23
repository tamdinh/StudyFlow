import { getMessages } from "@/lib/i18n";

/** Lets someone check what they typed. */
export function ShowPassword({
  checked,
  onChange,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className="flex min-h-11 cursor-pointer items-center gap-2">
      <input
        type="checkbox"
        className="size-5 accent-primary"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
      />
      {getMessages().fields.showPassword}
    </label>
  );
}
