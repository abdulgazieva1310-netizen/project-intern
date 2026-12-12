import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { formatApiError, loadCandidateProfile, saveCandidateProfile } from "./accountApi.js";
import { editProfileField, editVisibleSection, profileJsonText, submitProfileForm } from "./profileFormState.js";

const sections = ["headline", "biography", "city", "country", "skills", "education", "experience", "links"] as const;
const textFields = ["first_name", "last_name", "headline", "biography", "city", "country"] as const;
type Profile = Record<string, unknown>;

const initialProfile: Profile = {
  first_name: "", last_name: "", headline: "", biography: "", city: "", country: "",
  skills: [], education: [], experience: [], links: [], visible_to_employers: false,
  employer_visible_sections: [],
};

export function ProfileFeedback({ error, message }: { error: string; message: string }) {
  return <>{error && <p className="form-error" role="alert">{error}</p>}{message && <p role="status">{message}</p>}</>;
}

type ProfileFormViewProps = {
  profile: Profile;
  jsonText: Record<string, string>;
  error: string;
  message: string;
  saving: boolean;
  busy: boolean;
  onSignOut: () => void;
  onFieldChange: (field: string, value: unknown) => void;
  onJsonChange: (field: string, value: string) => void;
  onSectionChange: (section: string, visible: boolean) => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
};

export function CandidateProfileFormView({ profile, jsonText, error, message, saving, busy, onSignOut, onFieldChange, onJsonChange, onSectionChange, onSubmit }: ProfileFormViewProps) {
  return <section className="profile-panel" aria-labelledby="profile-title">
    <div className="profile-heading"><div><span className="eyebrow">Candidate profile</span><h1 id="profile-title">Your professional profile</h1></div><button type="button" onClick={onSignOut} disabled={busy}>Sign out</button></div>
    <p className="intro">Your profile is private until you choose to make it visible to employers.</p>
    <form onSubmit={onSubmit}>
      {textFields.map((field) => <div key={field}><label htmlFor={field}>{field.replaceAll("_", " ").replace(/^./, (s) => s.toUpperCase())}</label>{field === "biography" ? <textarea id={field} rows={5} value={String(profile[field] ?? "")} onChange={(event) => onFieldChange(field, event.target.value)} /> : <input id={field} value={String(profile[field] ?? "")} onChange={(event) => onFieldChange(field, event.target.value)} />}</div>)}
      {["skills", "education", "experience", "links"].map((field) => <div key={field}><label htmlFor={field}>{field[0].toUpperCase() + field.slice(1)} (JSON list)</label><textarea id={field} rows={field === "skills" ? 3 : 5} value={jsonText[field]} onChange={(event) => onJsonChange(field, event.target.value)} /></div>)}
      <label className="checkbox-label"><input id="visibility-toggle" type="checkbox" checked={Boolean(profile.visible_to_employers)} onChange={(event) => onFieldChange("visible_to_employers", event.target.checked)} /> Make my profile visible to active employers</label>
      <fieldset><legend>Sections employers may see</legend>{sections.map((section) => <label className="checkbox-label" key={section}><input id={`section-${section}`} type="checkbox" checked={(profile.employer_visible_sections as string[]).includes(section)} onChange={(event) => onSectionChange(section, event.target.checked)} /> {section[0].toUpperCase() + section.slice(1)}</label>)}</fieldset>
      <ProfileFeedback error={error} message={message} />
      <button className="primary-button" disabled={saving}>{saving ? "Saving…" : "Save profile"}</button>
    </form>
  </section>;
}

export default function CandidateProfileForm({ onSignOut, busy }: { onSignOut: () => void; busy: boolean }) {
  const [profile, setProfile] = useState<Profile>(initialProfile);
  const [jsonText, setJsonText] = useState<Record<string, string>>(profileJsonText(initialProfile));
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    loadCandidateProfile().then((value: Profile) => {
      setProfile(value);
      setJsonText(profileJsonText(value));
    }).catch((reason: unknown) => setError(formatApiError(reason)));
  }, []);

  function setField(field: string, value: unknown) {
    setProfile((current) => editProfileField(current, field, value));
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setSaving(true); setError(""); setMessage("");
    try {
      const result = await submitProfileForm(profile, jsonText, saveCandidateProfile);
      setProfile(result.profile);
      setJsonText(result.jsonText);
      setMessage(result.message);
      setError(result.error);
    } catch (reason) {
      setError(formatApiError(reason));
    } finally { setSaving(false); }
  }

  return <CandidateProfileFormView
    profile={profile} jsonText={jsonText} error={error} message={message} saving={saving} busy={busy}
    onSignOut={onSignOut} onFieldChange={setField}
    onJsonChange={(field, value) => setJsonText((current) => ({ ...current, [field]: value }))}
    onSectionChange={(section, visible) => setProfile((current) => editVisibleSection(current, section, visible))}
    onSubmit={submit}
  />;
}
