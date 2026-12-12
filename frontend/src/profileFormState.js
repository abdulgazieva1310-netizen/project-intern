import { formatApiError } from "./accountApi.js";

const listFields = ["skills", "education", "experience", "links"];

export function profileJsonText(profile) {
  return Object.fromEntries(listFields.map((field) => [field, JSON.stringify(profile[field] ?? [], null, 2)]));
}

export function editProfileField(profile, field, value) {
  return { ...profile, [field]: value };
}

export function editVisibleSection(profile, section, visible) {
  const current = profile.employer_visible_sections;
  const selected = Array.isArray(current) ? current : [];
  return editProfileField(
    profile,
    "employer_visible_sections",
    visible ? [...selected, section] : selected.filter((item) => item !== section),
  );
}

export async function submitProfileForm(profile, jsonText, save) {
  try {
    const lists = Object.fromEntries(Object.entries(jsonText).map(([key, value]) => [key, JSON.parse(value)]));
    const saved = await save({ ...profile, ...lists });
    return { profile: saved, jsonText: profileJsonText(saved), error: "", message: "Profile saved." };
  } catch (reason) {
    return {
      profile,
      jsonText,
      error: reason instanceof SyntaxError ? "Enter valid JSON in each list field." : formatApiError(reason),
      message: "",
    };
  }
}
