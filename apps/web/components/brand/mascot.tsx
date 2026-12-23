import { cn } from "@/lib/utils";

/** The pencil who keeps the children company. Decoration only. */
export function Mascot({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 160 224"
      fill="none"
      className={cn("h-auto shrink-0", className)}
    >
      <path d="M67 186v20M93 186v20" stroke="#1B2559" strokeWidth="6" strokeLinecap="round" />
      <path d="M112 124q24-8 26-36" stroke="#1B2559" strokeWidth="6" strokeLinecap="round" />
      <path d="M48 126q-22 4-24 28" stroke="#1B2559" strokeWidth="6" strokeLinecap="round" />
      <circle cx="138" cy="84" r="8" fill="#FFC93C" />
      <circle cx="24" cy="158" r="8" fill="#FFC93C" />
      <ellipse cx="60" cy="211" rx="15" ry="8" fill="#FF6B57" />
      <ellipse cx="100" cy="211" rx="15" ry="8" fill="#FF6B57" />
      <path d="M48 80L80 14l32 66z" fill="#FFE3B8" />
      <path d="M69 36L80 14l11 22q-11 6-22 0z" fill="#3557E0" />
      <path d="M48 78h64v84H48z" fill="#FFC93C" />
      <path d="M98 78h14v84H98z" fill="#F2AC1C" />
      <path d="M48 77q11 13 21 1 11 13 22 0 10 12 21-1z" fill="#FFE3B8" />
      <rect x="45" y="158" width="70" height="11" rx="3" fill="#B7C8EE" />
      <path d="M48 169h64v8a12 12 0 0 1-12 12H60a12 12 0 0 1-12-12z" fill="#FF8F86" />
      <circle cx="68" cy="110" r="6" fill="#1B2559" />
      <circle cx="92" cy="110" r="6" fill="#1B2559" />
      <circle cx="70" cy="108" r="2" fill="#fff" />
      <circle cx="94" cy="108" r="2" fill="#fff" />
      <path d="M68 124q12 14 24 0z" fill="#1B2559" />
      <circle cx="58" cy="122" r="5" fill="#FF9E7A" />
      <circle cx="102" cy="122" r="5" fill="#FF9E7A" />
    </svg>
  );
}
