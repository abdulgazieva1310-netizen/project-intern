import { useEffect, useMemo, useState } from "react";
import type { FormEvent } from "react";
import {
  addCompanyMembership,
  createEmployerCompany,
  deactivateCompanyMembership,
  loadCompanyMemberships,
  loadEmployerCompanies,
  saveEmployerCompany,
} from "./companyApi.js";
import { formatApiError } from "./accountApi.js";
import { submitCompanyVerification } from "./employerVerificationApi.js";
import EmployerVacancyForm from "./EmployerVacancyForm.js";
import EmployerApplicationsPanel from "./EmployerApplicationsPanel.js";

type Company = {
  id: number;
  name: string;
  description: string;
  website: string;
  size: string;
  headquarters_city: string;
  headquarters_country: string;
  locations: { city: string; country: string }[];
  membership_role: "owner" | "admin" | "recruiter";
  can_manage: boolean;
  verification_status: string;
  approval_status: string;
};
type Membership = { id: number; email: string; role: string; is_active: boolean };

const emptyCompany: Omit<Company, "id" | "membership_role" | "can_manage" | "verification_status" | "approval_status"> = {
  name: "", description: "", website: "", size: "", headquarters_city: "",
  headquarters_country: "", locations: [],
};

export default function EmployerCompanyForm({ onSignOut, busy }: { onSignOut: () => void; busy: boolean }) {
  const [companies, setCompanies] = useState<Company[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [company, setCompany] = useState({ ...emptyCompany });
  const [members, setMembers] = useState<Membership[]>([]);
  const [memberEmail, setMemberEmail] = useState("");
  const [memberRole, setMemberRole] = useState("recruiter");
  const [verificationType, setVerificationType] = useState<"email" | "domain">("email");
  const [verificationValue, setVerificationValue] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);
  const selected = useMemo(() => companies.find((item) => item.id === selectedId) ?? null, [companies, selectedId]);

  async function refreshCompanies(preferredId?: number) {
    const rows = await loadEmployerCompanies() as Company[];
    setCompanies(rows);
    const nextId = preferredId ?? (rows.some((item) => item.id === selectedId) ? selectedId : rows[0]?.id ?? null);
    setSelectedId(nextId);
    const next = rows.find((item) => item.id === nextId);
    setCompany(next ? { ...next } : { ...emptyCompany });
  }

  async function refreshMembers(companyId: number) {
    if (!selected?.can_manage) { setMembers([]); return; }
    setMembers(await loadCompanyMemberships(companyId) as Membership[]);
  }

  useEffect(() => {
    refreshCompanies().catch((reason: unknown) => setError(formatApiError(reason)));
  }, []);

  useEffect(() => {
    if (selectedId !== null && selected?.can_manage) {
      refreshMembers(selectedId).catch((reason: unknown) => setError(formatApiError(reason)));
    } else setMembers([]);
  }, [selectedId, selected?.can_manage]);

  function setField(field: string, value: string) {
    setCompany((current) => ({ ...current, [field]: value }));
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setSaving(true); setError(""); setMessage("");
    try {
      const payload = { ...company };
      const result = selectedId === null
        ? await createEmployerCompany(payload) as Company
        : await saveEmployerCompany(selectedId, payload) as Company;
      await refreshCompanies(result.id);
      setMessage(selectedId === null ? "Company created." : "Company profile saved.");
    } catch (reason) { setError(formatApiError(reason)); }
    finally { setSaving(false); }
  }

  async function addMember(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (selectedId === null) return;
    setError(""); setMessage("");
    try {
      await addCompanyMembership(selectedId, memberEmail, memberRole);
      setMemberEmail("");
      await refreshMembers(selectedId);
      setMessage("Company member added.");
    } catch (reason) { setError(formatApiError(reason)); }
  }

  async function deactivateMember(membershipId: number) {
    if (selectedId === null) return;
    setError(""); setMessage("");
    try {
      await deactivateCompanyMembership(selectedId, membershipId);
      await refreshMembers(selectedId);
      setMessage("Membership deactivated.");
    } catch (reason) { setError(formatApiError(reason)); }
  }

  async function submitVerification(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (selectedId === null) return;
    setError(""); setMessage(""); setSaving(true);
    try {
      const result = await submitCompanyVerification(selectedId, { [verificationType]: verificationValue });
      setVerificationValue("");
      await refreshCompanies(selectedId);
      setMessage(`Verification evidence submitted for ${result.company_name}.`);
    } catch (reason) { setError(formatApiError(reason)); }
    finally { setSaving(false); }
  }

  return <section className="profile-panel" aria-labelledby="company-title">
    <div className="profile-heading"><div><span className="eyebrow">Employer workspace</span><h1 id="company-title">Company profile</h1></div><button type="button" onClick={onSignOut} disabled={busy}>Sign out</button></div>
    <p className="intro">Manage your company details and the employer accounts authorized to work with it.</p>
    {companies.length > 1 && <div><label htmlFor="company-select">Company</label><select id="company-select" value={selectedId ?? ""} onChange={(event) => setSelectedId(Number(event.target.value))}>{companies.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></div>}
    {companies.length > 0 && selected && <p className="role-chip">Your company role: {selected.membership_role}</p>}
    <form onSubmit={submit}>
      {["name", "website", "size", "headquarters_city", "headquarters_country"].map((field) => <div key={field}>
        <label htmlFor={`company-${field}`}>{field.replaceAll("_", " ").replace(/^./, (letter) => letter.toUpperCase())}{field === "name" ? " *" : ""}</label>
        {field === "size" ? <select id={`company-${field}`} value={String(company[field as keyof typeof company] ?? "")} onChange={(event) => setField(field, event.target.value)}><option value="">Choose size</option><option value="1-10">1–10</option><option value="11-50">11–50</option><option value="51-200">51–200</option><option value="201-500">201–500</option><option value="501-1000">501–1,000</option><option value="1001+">1,001+</option></select>
          : <input id={`company-${field}`} value={String(company[field as keyof typeof company] ?? "")} onChange={(event) => setField(field, event.target.value)} required={field === "name"} type={field === "website" ? "url" : "text"} />}
      </div>)}
      <div><label htmlFor="company-description">Description</label><textarea id="company-description" rows={4} value={company.description} onChange={(event) => setField("description", event.target.value)} /></div>
      <fieldset className="company-locations"><legend>Other locations</legend>
        {company.locations.map((location, index) => <div className="company-location" key={index}>
          <div><label htmlFor={`location-${index}-city`}>City</label><input id={`location-${index}-city`} value={location.city} onChange={(event) => setCompany((current) => ({ ...current, locations: current.locations.map((item, itemIndex) => itemIndex === index ? { ...item, city: event.target.value } : item) }))} /></div>
          <div><label htmlFor={`location-${index}-country`}>Country</label><input id={`location-${index}-country`} value={location.country} onChange={(event) => setCompany((current) => ({ ...current, locations: current.locations.map((item, itemIndex) => itemIndex === index ? { ...item, country: event.target.value } : item) }))} /></div>
          <button type="button" onClick={() => setCompany((current) => ({ ...current, locations: current.locations.filter((_item, itemIndex) => itemIndex !== index) }))}>Remove location</button>
        </div>)}
        <button type="button" onClick={() => setCompany((current) => ({ ...current, locations: [...current.locations, { city: "", country: "" }] }))}>Add location</button>
      </fieldset>
      {error && <p className="form-error" role="alert">{error}</p>}{message && <p role="status">{message}</p>}
      <button className="primary-button" type="submit" disabled={saving || (selected !== null && !selected.can_manage)}>{saving ? "Saving…" : selectedId === null ? "Create company" : "Save company profile"}</button>
    </form>
    {selected?.can_manage && <section className="membership-panel" aria-labelledby="membership-title">
      <h2 id="membership-title">Company members</h2>
      <ul>{members.map((member) => <li key={member.id} className="membership-row"><span>{member.email} · {member.role}{member.is_active ? "" : " · inactive"}</span>{member.is_active && <button type="button" onClick={() => deactivateMember(member.id)}>Deactivate</button>}</li>)}</ul>
      <form onSubmit={addMember}>
        <label htmlFor="member-email">Existing employer account email</label><input id="member-email" type="email" value={memberEmail} onChange={(event) => setMemberEmail(event.target.value)} required />
        <label htmlFor="member-role">Company role</label><select id="member-role" value={memberRole} onChange={(event) => setMemberRole(event.target.value)}><option value="recruiter">Recruiter</option><option value="admin">Admin</option><option value="owner">Owner</option></select>
        <button type="submit">Add or reactivate member</button>
      </form>
    </section>}
    {selected?.can_manage && <section className="membership-panel" aria-labelledby="verification-title">
      <h2 id="verification-title">Company verification</h2>
      <p>Verification: {selected.verification_status} · Approval: {selected.approval_status}</p>
      {selected.verification_status === "pending" && <p role="status">Evidence is waiting for administrator review.</p>}
      {selected.verification_status === "verified" && selected.approval_status === "approved" && <p role="status">Your company is approved to submit vacancies for moderation.</p>}
      {selected.verification_status !== "pending" && !(selected.verification_status === "verified" && selected.approval_status === "approved") && <form onSubmit={submitVerification}>
        <label htmlFor="verification-type">Evidence type</label>
        <select id="verification-type" value={verificationType} onChange={(event) => setVerificationType(event.target.value as "email" | "domain")}>
          <option value="email">Company email address</option><option value="domain">Company domain</option>
        </select>
        <label htmlFor="verification-value">{verificationType === "email" ? "Company email address" : "Company domain"}</label>
        <input id="verification-value" type={verificationType === "email" ? "email" : "text"} value={verificationValue} onChange={(event) => setVerificationValue(event.target.value)} required placeholder={verificationType === "email" ? "recruiting@example.com" : "example.com"} />
        <button type="submit" disabled={saving}>{saving ? "Submitting…" : selected.verification_status === "rejected" ? "Submit corrected evidence" : "Submit evidence"}</button>
      </form>}
    </section>}
    {selected && selectedId !== null && <EmployerVacancyForm
      companyId={selectedId}
      eligible={selected.verification_status === "verified" && selected.approval_status === "approved"}
    />}
    {selected && selectedId !== null && <EmployerApplicationsPanel companyId={selectedId} />}
  </section>;
}
