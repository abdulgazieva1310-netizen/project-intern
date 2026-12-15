import type { SVGProps } from "react";

type IconProps = SVGProps<SVGSVGElement> & { size?: number };

function IconBase({ size = 16, children, ...props }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.65"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...props}
    >
      {children}
    </svg>
  );
}

export function SearchIcon(props: IconProps) {
  return (
    <IconBase {...props}>
      <circle cx="9" cy="9" r="5.75" />
      <path d="M13.5 13.5L17 17" />
    </IconBase>
  );
}

export function MapPinIcon(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="M10 17.25s5.5-4.35 5.5-8.5a5.5 5.5 0 1 0-11 0c0 4.15 5.5 8.5 5.5 8.5Z" />
      <circle cx="10" cy="8.75" r="2" />
    </IconBase>
  );
}

export function BriefcaseIcon(props: IconProps) {
  return (
    <IconBase {...props}>
      <rect x="2.75" y="6" width="14.5" height="10.25" rx="2" />
      <path d="M7 6V4.75A1.75 1.75 0 0 1 8.75 3h2.5A1.75 1.75 0 0 1 13 4.75V6" />
      <path d="M2.75 10.5h14.5" />
    </IconBase>
  );
}

export function GlobeIcon(props: IconProps) {
  return (
    <IconBase {...props}>
      <circle cx="10" cy="10" r="7.25" />
      <path d="M2.75 10h14.5" />
      <path d="M10 2.75a10.5 10.5 0 0 1 0 14.5 10.5 10.5 0 0 1 0-14.5Z" />
    </IconBase>
  );
}

export function BuildingIcon(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="M4 17V4.5A1.5 1.5 0 0 1 5.5 3h9A1.5 1.5 0 0 1 16 4.5V17" />
      <path d="M2.5 17h15" />
      <path d="M8 7h.01M12 7h.01M8 10.5h.01M12 10.5h.01M8.5 17v-3h3v3" />
    </IconBase>
  );
}

export function CalendarIcon(props: IconProps) {
  return (
    <IconBase {...props}>
      <rect x="3" y="4.5" width="14" height="12.5" rx="2" />
      <path d="M6.5 2.75v3M13.5 2.75v3M3 8.5h14" />
    </IconBase>
  );
}

/** Signature InternRadar reticle icon for Fit Assessment (replaces generic AI sparkles). */
export function RadarTargetIcon(props: IconProps) {
  return (
    <IconBase {...props}>
      <circle cx="10" cy="10" r="7.25" />
      <circle cx="10" cy="10" r="3.75" strokeOpacity="0.65" />
      <path d="M10 10L15 5" />
      <circle cx="10" cy="10" r="1.25" fill="currentColor" stroke="none" />
      <circle cx="14.6" cy="5.4" r="1.35" fill="currentColor" stroke="none" />
    </IconBase>
  );
}

export function ExternalLinkIcon(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="M11 3.75h5.25V9" />
      <path d="M16 4 9.5 10.5" />
      <path d="M14.75 11.5v3.25a1.5 1.5 0 0 1-1.5 1.5h-8a1.5 1.5 0 0 1-1.5-1.5v-8a1.5 1.5 0 0 1 1.5-1.5H8.5" />
    </IconBase>
  );
}

export function ArrowRightIcon(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="M4.25 10h11.5" />
      <path d="M11 5.25 15.75 10 11 14.75" />
    </IconBase>
  );
}

export function SparklesIcon(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="M10 2.5l1.6 4.4 4.4 1.6-4.4 1.6-1.6 4.4-1.6-4.4L4 8.5l4.4-1.6L10 2.5Z" />
      <path d="M15.5 13.5l.65 1.85 1.85.65-1.85.65-.65 1.85-.65-1.85-1.85-.65 1.85-.65.65-1.85Z" />
    </IconBase>
  );
}

export function ShieldCheckIcon(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="M10 2.75 4 5.25v4.5c0 3.7 2.55 6.45 6 7.5 3.45-1.05 6-3.8 6-7.5v-4.5L10 2.75Z" />
      <path d="M7.5 10.15 9.25 11.9 12.75 8.4" />
    </IconBase>
  );
}

export function CheckCircleIcon(props: IconProps) {
  return (
    <IconBase {...props}>
      <circle cx="10" cy="10" r="7.25" />
      <path d="M7.25 10.2 9.1 12.05 13 8.15" />
    </IconBase>
  );
}

export function AlertCircleIcon(props: IconProps) {
  return (
    <IconBase {...props}>
      <circle cx="10" cy="10" r="7.25" />
      <path d="M10 6.5v4.25" />
      <circle cx="10" cy="13.5" r="0.6" fill="currentColor" stroke="none" />
    </IconBase>
  );
}

export function SlidersIcon(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="M3.5 6h13M3.5 10h13M3.5 14h13" />
      <circle cx="7" cy="6" r="1.75" fill="var(--surface)" />
      <circle cx="13" cy="10" r="1.75" fill="var(--surface)" />
      <circle cx="8.5" cy="14" r="1.75" fill="var(--surface)" />
    </IconBase>
  );
}

export function SunIcon(props: IconProps) {
  return (
    <IconBase {...props}>
      <circle cx="10" cy="10" r="3.5" />
      <path d="M10 2.75v1.5M10 15.75v1.5M2.75 10h1.5M15.75 10h1.5M4.85 4.85l1.1 1.1M14.05 14.05l1.1 1.1M15.15 4.85l-1.1 1.1M5.95 14.05l-1.1 1.1" />
    </IconBase>
  );
}

export function MoonIcon(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="M15.8 11.9A6.5 6.5 0 0 1 8.1 4.2a6.75 6.75 0 1 0 7.7 7.7Z" />
    </IconBase>
  );
}

export function MenuIcon(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="M3.5 6h13M3.5 10h13M3.5 14h13" />
    </IconBase>
  );
}

export function CloseIcon(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="M5 5l10 10M15 5L5 15" />
    </IconBase>
  );
}

export function ChevronLeftIcon(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="M12.25 4.75 7 10l5.25 5.25" />
    </IconBase>
  );
}

export function ChevronRightIcon(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="M7.75 4.75 13 10l-5.25 5.25" />
    </IconBase>
  );
}

export function UsersIcon(props: IconProps) {
  return (
    <IconBase {...props}>
      <circle cx="7.75" cy="7.25" r="2.75" />
      <path d="M3 16.25c.5-2.6 2.4-4 4.75-4s4.25 1.4 4.75 4" />
      <circle cx="13.75" cy="7.75" r="2" />
      <path d="M13.5 12.5c1.8.25 3.15 1.35 3.5 3.5" />
    </IconBase>
  );
}

export function GraduationCapIcon(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="M2.5 8.25 10 4.5l7.5 3.75L10 12 2.5 8.25Z" />
      <path d="M5.5 9.8v4c0 1.3 2 2.45 4.5 2.45s4.5-1.15 4.5-2.45v-4" />
      <path d="M17.5 8.25v4.5" />
    </IconBase>
  );
}

export function BellIcon(props: IconProps) {
  return (
    <IconBase {...props}>
      <path d="M15 13.75H5l1.25-1.75V9a3.75 3.75 0 0 1 7.5 0v3L15 13.75Z" />
      <path d="M8.5 16a1.65 1.65 0 0 0 3 0" />
    </IconBase>
  );
}
