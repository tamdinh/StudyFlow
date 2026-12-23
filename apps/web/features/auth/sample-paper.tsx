import { Check } from "lucide-react";
import { Mascot } from "@/components/brand/mascot";
import { getMessages } from "@/lib/i18n";

/** A marked test lying beside the login form: what the application is for. Decoration only. */
export function SamplePaper() {
  const { sample } = getMessages().auth;
  return (
    <div aria-hidden="true" className="relative w-full max-w-md pb-28 select-none">
      <div className="flex -rotate-2 flex-col gap-6 rounded-xl border bg-card p-8 shadow-[0_12px_28px_rgb(29_33_72/0.12)]">
        <div className="flex justify-between gap-4 text-[0.95rem]">
          <span>{sample.name}</span>
          <span>{sample.grade}</span>
        </div>
        <p className="text-center text-xl font-bold">{sample.title}</p>
        <div className="flex border-[1.5px] border-foreground">
          <div className="flex w-32 flex-col items-center border-r-[1.5px] border-foreground px-3 pt-2 pb-4">
            <span className="text-[0.95rem] font-semibold">{sample.score}</span>
            <span className="font-hand text-7xl leading-tight text-pen">10</span>
          </div>
          <div className="flex flex-1 flex-col gap-2 px-4 pt-2 pb-4">
            <span className="text-[0.95rem] font-semibold">{sample.commentLabel}</span>
            <span className="font-hand text-2xl leading-tight text-pen">{sample.comment}</span>
          </div>
        </div>
        <div className="flex flex-col gap-3">
          {sample.lines.map((line) => (
            <div key={line} className="flex justify-between">
              <span>{line}</span>
              <Check className="text-pen" />
            </div>
          ))}
        </div>
      </div>
      <Mascot className="absolute -right-2 -bottom-6 w-40" />
    </div>
  );
}
