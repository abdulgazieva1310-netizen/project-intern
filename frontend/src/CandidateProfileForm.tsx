import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { formatApiError, loadCandidateProfile, saveCandidateProfile } from "./accountApi.js";

const sections = ["headline", "biography", "city", "country", "skills", "education", "experience", "links"] as const;
const textFields = ["first_name", "last_name", "headline", "biography", "city", "country"] as const;
type Profile = Record<string, unknown>;

const initialProfile: Profile = {
  first_name: "", last_name: "", headline: "", biography: "", city: "", country: "",
  skills: [], education: [], experience: [], links: [], visible_to_employers: false,
  employer_visible_sections: [],
};

export default function CandidateProfileForm({ onSignOut, busy }: { onSignOut: () => void; busy: boolean }) {
  const [profile, setProfile] = useState<Profile>(initialProfile);
  const [jsonText, setJsonText] = useState<Record<string, string>>({ skills: "[]", education: "[]", experience: "[]", links: "[]" });
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    loadCandidateProfile().then((value: Profile) => {
      setProfile(value);
      setJsonText(Object.fromEntries(["skills", "education", "experience", "links"].map((key) => [key, JSON.stringify(value[key], null, 2)])));
    }).catch((reason: unknown) => setError(formatApiError(reason)));
  }, []);

  function setField(field: string, value: unknown) {
    setProfile((current) => ({ ...current, [field]: value }));
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setSaving(true); setError(""); setMessage("");
    try {
      const lists = Object.fromEntries(Object.entries(jsonText).map(([key, value]) => [key, JSON.parse(value)]));
      const saved = await saveCandidateProfile({ ...profile, ...lists });
      setProfile(saved);
      setJsonText(Object.fromEntries(["skills", "education", "experience", "links"].map((key) => [key, JSON.stringify(saved[key], null, 2)])));
      setMessage("Profile saved.");
    } catch (reason) {
      setError(reason instanceof SyntaxError ? "Enter valid JSON in each list field." : formatApiError(reason));
    } finally { setSaving(false); }
  }

  return <section className="profile-panel" aria-labelledby="profile-title">
    <div className="profile-heading"><div><span className="eyebrow">Candidate profile</span><h1 id="profile-title">Your professional profile</h1></div><button type="button" onClick={onSignOut} disabled={busy}>Sign out</button></div>
    <p className="intro">Your profile is private until you choose to make it visible to employers.</p>
    <form onSubmit={submit}>
      {textFields.map((field) => <div key={field}><label htmlFor={field}>{field.replaceAll("_", " ").replace(/^./, (s) => s.toUpperCase())}</label>{field === "biography" ? <textarea id={field} rows={5} value={String(profile[field] ?? "")} onChange={(event) => setField(field, event.target.value)} /> : <input id={field} value={String(profile[field] ?? "")} onChange={(event) => setField(field, event.target.value)} />}</div>)}
      {["skills", "education", "experience", "links"].map((field) => <div key={field}><label htmlFor={field}>{field[0].toUpperCase() + field.slice(1)} (JSON list)</label><textarea id={field} rows={field === "skills" ? 3 : 5} value={jsonText[field]} onChange={(event) => setJsonText((current) => ({ ...current, [field]: event.target.value }))} /></div>)}
      <label className="checkbox-label"><input type="checkbox" checked={Boolean(profile.visible_to_employers)} onChange={(event) => setField("visible_to_employers", event.target.checked)} /> Make my profile visible to active employers</label>
      <fieldset><legend>Sections employers may see</legend>{sections.map((section) => <label className="checkbox-label" key={section}><input type="checkbox" checked={(profile.employer_visible_sections as string[]).includes(section)} onChange={(event) => setField("employer_visible_sections", event.target.checked ? [...profile.employer_visible_sections as string[], section] : (profile.employer_visible_sections as string[]).filter((item) => item !== section))} /> {section[0].toUpperCase() + section.slice(1)}</label>)}</fieldset>
      {error && <p className="form-error" role="alert">{error}</p>}{message && <p role="status">{message}</p>}
      <button className="primary-button" disabled={saving}>{saving ? "Saving…" : "Save profile"}</button>
    </form>
  </section>;
}
