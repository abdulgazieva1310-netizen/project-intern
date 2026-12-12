export function profileJsonText(profile: Record<string, unknown>): Record<string, string>;
export function editProfileField<T extends Record<string, unknown>>(profile: T, field: string, value: unknown): T;
export function editVisibleSection<T extends Record<string, unknown>>(profile: T, section: string, visible: boolean): T;
export function submitProfileForm<T extends Record<string, unknown>>(
  profile: T,
  jsonText: Record<string, string>,
  save: (profile: Record<string, unknown>) => Promise<T>,
): Promise<{ profile: T; jsonText: Record<string, string>; error: string; message: string }>;
