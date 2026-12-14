const AVATAR_TONES = [
  "avatar-tone-ocean",
  "avatar-tone-slate",
  "avatar-tone-teal",
  "avatar-tone-cobalt",
] as const;

function getInitials(name: string): string {
  const parts = name
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return "IR";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

function pickTone(name: string): (typeof AVATAR_TONES)[number] {
  let hash = 0;
  for (let i = 0; i < name.length; i += 1) {
    hash = (hash * 31 + name.charCodeAt(i)) >>> 0;
  }
  return AVATAR_TONES[hash % AVATAR_TONES.length];
}

export function CompanyAvatar({
  name,
  size = "md",
}: {
  name: string;
  size?: "sm" | "md" | "lg";
}) {
  const initials = getInitials(name);
  const tone = pickTone(name);

  return (
    <span
      className={`company-avatar company-avatar-${size} ${tone}`}
      aria-hidden="true"
    >
      {initials}
    </span>
  );
}
