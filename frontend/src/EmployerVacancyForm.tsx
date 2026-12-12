import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { formatApiError } from "./accountApi.js";
import {
  createEmployerVacancy,
  loadEmployerVacancies,
  saveEmployerVacancy,
  submitEmployerVacancy,
} from "./vacancyApi.js";
import type { Vacancy, VacancyInput } from "./vacancyApi.js";

type Draft = {
  title: string;
  description: string;
  required_skills_text: string;
  opportunity_type: string;
  experience_required: boolean;
  salary_min: string;
  salary_max: string;
  salary_currency: string;
  city: string;
  country: string;
  work_format: string;
  employment_type: string;
  application_deadline: string;
  english_requirement: string;
  position_count: string;
};

const emptyDraft: Draft = {
  title: "", description: "", required_skills_text: "", opportunity_type: "",
  experience_required: false, salary_min: "", salary_max: "", salary_currency: "",
  city: "", country: "", work_format: "", employment_type: "",
  application_deadline: "", english_requirement: "none", position_count: "1",
};

const choiceLabels: Record<string, string> = {
  opportunity_type: "Opportunity type",
  work_format: "Work format",
  employment_type: "Employment type",
  english_requirement: "English requirement",
};

function toDraft(vacancy?: Vacancy | null): Draft {
  if (!vacancy) return { ...emptyDraft };
  return {
    title: vacancy.title,
    description: vacancy.description,
    required_skills_text: vacancy.required_skills.join(", "),
    opportunity_type: vacancy.opportunity_type,
    experience_required: vacancy.experience_required,
    salary_min: vacancy.salary_min ?? "",
    salary_max: vacancy.salary_max ?? "",
    salary_currency: vacancy.salary_currency,
    city: vacancy.city,
    country: vacancy.country,
    work_format: vacancy.work_format,
    employment_type: vacancy.employment_type,
    application_deadline: vacancy.application_deadline ?? "",
    english_requirement: vacancy.english_requirement,
    position_count: String(vacancy.position_count),
  };
}

function toPayload(draft: Draft): Partial<VacancyInput> {
  const skills = draft.required_skills_text.split(",").map((item) => item.trim()).filter(Boolean);
  return {
    title: draft.title,
    description: draft.description,
    required_skills: skills,
    opportunity_type: draft.opportunity_type,
    experience_required: draft.experience_required,
    salary_min: draft.salary_min === "" ? null : draft.salary_min,
    salary_max: draft.salary_max === "" ? null : draft.salary_max,
    salary_currency: draft.salary_currency,
    city: draft.city,
    country: draft.country,
    work_format: draft.work_format,
    employment_type: draft.employment_type,
    application_deadline: draft.application_deadline || null,
    english_requirement: draft.english_requirement,
    position_count: draft.position_count === "" ? 0 : Number(draft.position_count),
  };
}

function apiFieldErrors(error: unknown): Record<string, string> {
  if (typeof error !== "object" || error === null || Array.isArray(error)) return {};
  return Object.fromEntries(Object.entries(error).map(([key, value]) => [
    key,
    (Array.isArray(value) ? value : [value]).map(String).join(" "),
  ]));
}

export default function EmployerVacancyForm({ companyId, eligible }: { companyId: number; eligible: boolean }) {
  const [vacancies, setVacancies] = useState<Vacancy[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [draft, setDraft] = useState<Draft>({ ...emptyDraft });
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);
  const selected = vacancies.find((vacancy) => vacancy.id === selectedId) ?? null;

  async function refresh(preferredId?: number) {
    const rows = await loadEmployerVacancies(companyId);
    setVacancies(rows);
    const nextId = preferredId ?? (rows.some((row) => row.id === selectedId) ? selectedId : null);
    setSelectedId(nextId);
    setDraft(toDraft(rows.find((row) => row.id === nextId) ?? null));
  }

  useEffect(() => {
    setSelectedId(null);
    setVacancies([]);
    setDraft({ ...emptyDraft });
    refresh().catch((reason: unknown) => setError(formatApiError(reason)));
  }, [companyId]);

  function update(field: keyof Draft, value: string | boolean) {
    setDraft((current) => ({ ...current, [field]: value }));
    setFieldErrors((current) => ({ ...current, [field === "required_skills_text" ? "required_skills" : field]: "" }));
  }

  function selectVacancy(id: number | null) {
    setSelectedId(id);
    setDraft(toDraft(vacancies.find((vacancy) => vacancy.id === id) ?? null));
    setFieldErrors({}); setError(""); setMessage("");
  }

  async function saveDraft(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true); setError(""); setMessage(""); setFieldErrors({});
    try {
      const result = selectedId === null
        ? await createEmployerVacancy(companyId, toPayload(draft))
        : await saveEmployerVacancy(companyId, selectedId, toPayload(draft));
      await refresh(result.id);
      setMessage(result.status === "draft" ? "Vacancy draft saved." : `Vacancy changes saved. Status: ${result.status.replaceAll("_", " ")}.`);
    } catch (reason) {
      setFieldErrors(apiFieldErrors(reason));
      setError(formatApiError(reason));
    } finally { setSaving(false); }
  }

  async function submitForReview() {
    setSaving(true); setError(""); setMessage(""); setFieldErrors({});
    try {
      let vacancy: Vacancy;
      if (selectedId === null) {
        vacancy = await createEmployerVacancy(companyId, toPayload(draft));
        // Keep the newly created draft selected if completeness checks fail.
        await refresh(vacancy.id);
      } else {
        vacancy = await saveEmployerVacancy(companyId, selectedId, toPayload(draft));
      }
      if (vacancy.status !== "pending_review") {
        vacancy = await submitEmployerVacancy(companyId, vacancy.id);
      }
      await refresh(vacancy.id);
      setMessage("Vacancy submitted for administrator review.");
    } catch (reason) {
      setFieldErrors(apiFieldErrors(reason));
      setError(formatApiError(reason));
    } finally { setSaving(false); }
  }

  function fieldError(field: string) {
    return fieldErrors[field] ? <span className="field-error" role="alert">{fieldErrors[field]}</span> : null;
  }

  function textInput(field: keyof Draft, label: string, type = "text", required = false, step?: string) {
    const apiField = field === "required_skills_text" ? "required_skills" : field;
    return <div className="vacancy-field" key={field}>
      <label htmlFor={`vacancy-${field}`}>{label}{required ? " *" : ""}</label>
      <input id={`vacancy-${field}`} type={type} step={step} value={String(draft[field])} onChange={(event) => update(field, event.target.value)} required={required} />
      {fieldError(apiField)}
    </div>;
  }

  function choiceInput(field: keyof Draft, label: string, choices: [string, string][], required = true) {
    return <div className="vacancy-field" key={field}>
      <label htmlFor={`vacancy-${field}`}>{label}{required ? " *" : ""}</label>
      <select id={`vacancy-${field}`} value={String(draft[field])} onChange={(event) => update(field, event.target.value)} required={required}>
        <option value="">Choose {label.toLowerCase()}</option>
        {choices.map(([value, text]) => <option key={value} value={value}>{text}</option>)}
      </select>
      {fieldError(field)}
    </div>;
  }

  return <section className="vacancy-panel" aria-labelledby="vacancy-title">
    <h2 id="vacancy-title">Vacancies</h2>
    {!eligible && <p className="vacancy-gate" role="status">Vacancy changes are available after the company is verified and approved.</p>}
    {vacancies.length > 0 && <div className="vacancy-selector">
      <label htmlFor="vacancy-select">Edit vacancy</label>
      <select id="vacancy-select" value={selectedId ?? ""} onChange={(event) => selectVacancy(event.target.value ? Number(event.target.value) : null)}>
        <option value="">New vacancy draft</option>
        {vacancies.map((vacancy) => <option key={vacancy.id} value={vacancy.id}>{vacancy.title || "Untitled draft"} · {vacancy.status.replaceAll("_", " ")}</option>)}
      </select>
    </div>}
    {vacancies.length === 0 && <p>No vacancies yet.</p>}
    {selected && <p className="role-chip" aria-live="polite">Current moderation status: {selected.status.replaceAll("_", " ")}</p>}
    {selected?.moderation_reason && <p className="moderation-feedback" role="status">Administrator feedback: {selected.moderation_reason}</p>}
    {eligible && <form className="vacancy-form" onSubmit={saveDraft} noValidate>
      <div className="vacancy-grid">
        {textInput("title", "Title", "text", true)}
        {choiceInput("opportunity_type", choiceLabels.opportunity_type, [["internship", "Internship"], ["trainee", "Trainee"], ["junior", "Junior"]])}
        {choiceInput("work_format", choiceLabels.work_format, [["remote", "Remote"], ["hybrid", "Hybrid"], ["on_site", "On-site"]])}
        {choiceInput("employment_type", choiceLabels.employment_type, [["full_time", "Full-time"], ["part_time", "Part-time"]])}
        {textInput("city", "City", "text", draft.work_format === "hybrid" || draft.work_format === "on_site")}
        {textInput("country", "Country", "text", draft.work_format === "hybrid" || draft.work_format === "on_site")}
        {textInput("salary_min", "Salary minimum", "number", false, "0.01")}
        {textInput("salary_max", "Salary maximum", "number", false, "0.01")}
        {textInput("salary_currency", "Salary currency (3 letters)")}
        {textInput("application_deadline", "Application deadline", "date")}
        {choiceInput("english_requirement", choiceLabels.english_requirement, [["none", "Not required"], ["basic", "Basic"], ["intermediate", "Intermediate"], ["advanced", "Advanced"], ["fluent", "Fluent"]], false)}
        {textInput("position_count", "Number of positions", "number", true, "1")}
      </div>
      <div className="vacancy-field">
        <label htmlFor="vacancy-required_skills_text">Required skills (comma separated)</label>
        <input id="vacancy-required_skills_text" value={draft.required_skills_text} onChange={(event) => update("required_skills_text", event.target.value)} />
        {fieldError("required_skills")}
      </div>
      <div className="vacancy-field">
        <label htmlFor="vacancy-description">Description *</label>
        <textarea id="vacancy-description" rows={6} value={draft.description} onChange={(event) => update("description", event.target.value)} />
        {fieldError("description")}
      </div>
      <label className="checkbox-label"><input type="checkbox" checked={draft.experience_required} onChange={(event) => update("experience_required", event.target.checked)} /> Experience required</label>
      {fieldError("experience_required")}
      {error && <p className="form-error" role="alert">{error}</p>}
      {message && <p role="status">{message}</p>}
      <div className="vacancy-actions">
        <button type="submit" disabled={saving || !eligible || selected?.status === "closed" || selected?.status === "expired"}>{saving ? "Saving…" : selected ? "Save changes" : "Save draft"}</button>
        <button type="button" onClick={submitForReview} disabled={saving || !eligible || selected?.status === "pending_review" || selected?.status === "closed" || selected?.status === "expired"}>{saving ? "Submitting…" : "Submit for review"}</button>
      </div>
    </form>}
  </section>;
}
