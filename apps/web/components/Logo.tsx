/** Bounded mark: a value line that can fall but never below its floor, after Recur's mark style. */
export function LogoMark({ size = 28 }: { size?: number }) {
  return (
    <svg viewBox="0 0 32 32" width={size} height={size} aria-hidden focusable="false">
      <rect width="32" height="32" rx="8" fill="#0C0D0C" />
      <path d="M7 11.5 12.5 15.5 17 12 25 17.5" fill="none" stroke="#F4F3EE" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M7 22.5h18" stroke="#2BD98A" strokeWidth="2.4" strokeLinecap="round" />
    </svg>
  );
}

export function Logo() {
  return (
    <span className="inline-flex items-center gap-2" role="img" aria-label="Bounded">
      <LogoMark />
      <span style={{ color: "#0c0d0c", fontSize: 19, fontWeight: 600, letterSpacing: "-0.03em", lineHeight: 1 }}>bounded</span>
    </span>
  );
}
