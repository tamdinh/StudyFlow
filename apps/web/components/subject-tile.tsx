import { cn } from "@/lib/utils";

/** A colour and a sign for the shared subjects, so that a list can be scanned. */
const tiles: Record<string, { sign: string; color: string }> = {
  Toán: { sign: "1+2", color: "bg-sun" },
  "Tiếng Anh": { sign: "Aa", color: "bg-[#bfd3ff]" },
  "Khoa học": { sign: "H₂O", color: "bg-[#a9ebd2]" },
  "Tiếng Việt": { sign: "Ăâ", color: "bg-[#ffc2b8]" },
};

export function SubjectTile({
  subject,
  className,
}: {
  subject: string | null;
  className?: string;
}) {
  const tile = (subject && tiles[subject]) || {
    sign: subject?.slice(0, 2) ?? "?",
    color: "bg-secondary",
  };
  return (
    <span
      aria-hidden="true"
      className={cn(
        "grid size-12 shrink-0 place-items-center rounded-2xl font-heading text-lg font-extrabold",
        tile.color,
        className,
      )}
    >
      {tile.sign}
    </span>
  );
}
