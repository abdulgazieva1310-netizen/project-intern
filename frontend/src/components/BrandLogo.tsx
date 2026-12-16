export function BrandLogo({ size = 32 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      aria-hidden="true"
      className="brand-svg"
    >
      <rect width="32" height="32" rx="9" fill="var(--accent)" />
      {/* Outer radar ring */}
      <circle
        cx="16"
        cy="16"
        r="10.25"
        stroke="var(--accent-contrast)"
        strokeOpacity="0.34"
        strokeWidth="1.5"
      />
      {/* Inner radar ring */}
      <circle
        cx="16"
        cy="16"
        r="5.75"
        stroke="var(--accent-contrast)"
        strokeOpacity="0.58"
        strokeWidth="1.5"
      />
      {/* Radar sweep wedge */}
      <path
        d="M16 16L23.2 8.8A10.25 10.25 0 0 1 26.25 16H16Z"
        fill="var(--accent-contrast)"
        fillOpacity="0.22"
      />
      {/* Sweep needle */}
      <line
        x1="16"
        y1="16"
        x2="23.2"
        y2="8.8"
        stroke="var(--accent-contrast)"
        strokeWidth="1.75"
        strokeLinecap="round"
      />
      {/* Center origin */}
      <circle cx="16" cy="16" r="2" fill="var(--accent-contrast)" />
      {/* Detected opportunity ping */}
      <circle cx="22.8" cy="10.8" r="2.2" fill="var(--accent-contrast)" />
    </svg>
  );
}
