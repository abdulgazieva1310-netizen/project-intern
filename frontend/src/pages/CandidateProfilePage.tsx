import { useCallback, useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { Link } from "react-router-dom";
import { CloseIcon, ExternalLinkIcon, ShieldCheckIcon } from "../components/Icons.tsx";
import { RoleGate } from "../components/RoleGate.tsx";
import { VacancyCard } from "../components/VacancyCard.tsx";
import {
  Button,
  EmptyState,
  ErrorBanner,
  FormField,
  InlineNotice,
  LoadingState,
  StatusBadge,
  WorkspaceTabList,
  useDocumentTitle,
  workspaceTabId,
} from "../components/ui.tsx";
import {
  ALL_VISIBLE_PROFILE_SECTIONS,
  deleteCandidateDocument,
  deleteCandidateSavedSearch,
  formatDateTimeLocal,
  formatFileSize,
  getCandidateDocumentDownloadUrl,
  loadCandidateDocuments,
  loadCandidateFavorites,
  loadCandidateProfile,
  loadCandidateSavedSearches,
  removeCandidateFavorite,
  updateCandidateProfile,
  uploadCandidateDocument,
} from "../services/candidateService.ts";
import type {
  CandidateDocument,
  CandidateFavorite,
  CandidateProfile,
  CandidateSavedSearch,
  VisibleProfileSection,
} from "../services/candidateService.ts";
import { ApiError, formatApiError } from "../services/httpClient.ts";
import type { FieldErrors } from "../services/httpClient.ts";

type ProfileTab = "profile" | "documents" | "saved";

function firstError(errors: FieldErrors, key: string): string | undefined {
  return errors[key]?.[0];
}

function CandidateProfileContent() {
  const [tab, setTab] = useState<ProfileTab>("profile");
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Profile form state
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [headline, setHeadline] = useState("");
  const [biography, setBiography] = useState("");
  const [city, setCity] = useState("");
  const [country, setCountry] = useState("");
  const [skills, setSkills] = useState<string[]>([]);
  const [skillDraft, setSkillDraft] = useState("");
  const [visibleToEmployers, setVisibleToEmployers] = useState(false);
  const [visibleSections, setVisibleSections] = useState<VisibleProfileSection[]>([]);

  const [saving, setSaving] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});

  // Documents vault state
  const [documents, setDocuments] = useState<readonly CandidateDocument[]>([]);
  const [uploading, setUploading] = useState(false);
  const [docError, setDocError] = useState<string | null>(null);
  const [docSuccess, setDocSuccess] = useState<string | null>(null);
  const [deletingDocId, setDeletingDocId] = useState<number | null>(null);
  const deletingDocRef = useRef(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Saved vacancies & searches
  const [favorites, setFavorites] = useState<readonly CandidateFavorite[]>([]);
  const [savedSearches, setSavedSearches] = useState<readonly CandidateSavedSearch[]>([]);
  const [savedError, setSavedError] = useState<string | null>(null);
  const [savedAnnouncement, setSavedAnnouncement] = useState("");
  const [removingFavoriteId, setRemovingFavoriteId] = useState<number | null>(null);
  const [deletingSavedSearchId, setDeletingSavedSearchId] = useState<number | null>(null);
  const [failedSavedRetry, setFailedSavedRetry] = useState<(() => void) | null>(null);
  const removingFavoriteRef = useRef(false);
  const deletingSavedSearchRef = useRef(false);

  const hydrateProfile = (profile: CandidateProfile) => {
    setFirstName(profile.first_name);
    setLastName(profile.last_name);
    setHeadline(profile.headline);
    setBiography(profile.biography);
    setCity(profile.city);
    setCountry(profile.country);
    setSkills([...profile.skills]);
    setVisibleToEmployers(profile.visible_to_employers);
    setVisibleSections([...profile.employer_visible_sections]);
  };

  const fetchAll = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    setLoadError(null);
    try {
      const [profile, docs, favs, searches] = await Promise.all([
        loadCandidateProfile(signal),
        loadCandidateDocuments(signal),
        loadCandidateFavorites(signal),
        loadCandidateSavedSearches(signal),
      ]);
      hydrateProfile(profile);
      setDocuments(docs);
      setFavorites(favs.results);
      setSavedSearches(searches.results);
    } catch (reason) {
      if (reason instanceof DOMException && reason.name === "AbortError") return;
      setLoadError(formatApiError(reason, "Could not load your candidate profile."));
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    fetchAll(controller.signal);
    return () => controller.abort();
  }, [fetchAll]);

  const addSkillFromDraft = () => {
    const entries = skillDraft
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean);
    if (entries.length === 0) return;
    setSkills((prev) => {
      const existingLower = new Set(prev.map((item) => item.toLowerCase()));
      const merged = [...prev];
      for (const entry of entries) {
        if (!existingLower.has(entry.toLowerCase())) {
          merged.push(entry);
          existingLower.add(entry.toLowerCase());
        }
      }
      return merged;
    });
    setSkillDraft("");
  };

  const removeSkill = (target: string) => {
    setSkills((prev) => prev.filter((item) => item !== target));
  };

  const toggleSection = (key: VisibleProfileSection) => {
    setVisibleSections((prev) =>
      prev.includes(key) ? prev.filter((item) => item !== key) : [...prev, key],
    );
  };

  const handleSaveProfile = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    setSaveError(null);
    setSaveSuccess(null);
    setFieldErrors({});
    try {
      const updated = await updateCandidateProfile({
        first_name: firstName.trim(),
        last_name: lastName.trim(),
        headline: headline.trim(),
        biography: biography.trim(),
        city: city.trim(),
        country: country.trim(),
        skills,
        visible_to_employers: visibleToEmployers,
        employer_visible_sections: visibleSections,
      });
      hydrateProfile(updated);
      setSaveSuccess("Profile saved. Your updated skills are used immediately in Fit Assessment.");
    } catch (reason) {
      if (reason instanceof ApiError) setFieldErrors(reason.fieldErrors);
      setSaveError(formatApiError(reason, "Could not save profile changes. Your inputs are preserved."));
    } finally {
      setSaving(false);
    }
  };

  const handleUploadFile = async (file: File | undefined) => {
    if (!file) return;
    setUploading(true);
    setDocError(null);
    setDocSuccess(null);
    try {
      const created = await uploadCandidateDocument(file);
      setDocuments((prev) => [created, ...prev]);
      setDocSuccess(`Uploaded "${created.filename}". You can attach it when applying to vacancies.`);
      if (fileInputRef.current) fileInputRef.current.value = "";
    } catch (reason) {
      setDocError(formatApiError(reason, "Could not upload document. Upload a valid PDF or DOCX up to 10 MB."));
    } finally {
      setUploading(false);
    }
  };

  const handleDeleteDocument = async (doc: CandidateDocument) => {
    if (deletingDocRef.current) return;
    deletingDocRef.current = true;
    setDeletingDocId(doc.id);
    setDocError(null);
    setDocSuccess(null);
    try {
      await deleteCandidateDocument(doc.id);
      setDocuments((prev) => prev.filter((item) => item.id !== doc.id));
      setDocSuccess(`Removed "${doc.filename}".`);
    } catch (reason) {
      setDocError(
        formatApiError(
          reason,
          "Could not delete this document. Documents attached to submitted applications cannot be deleted.",
        ),
      );
    } finally {
      deletingDocRef.current = false;
      setDeletingDocId(null);
    }
  };

  const handleRemoveFavorite = async (vacancyId: number, vacancyTitle: string) => {
    if (removingFavoriteRef.current) return;
    removingFavoriteRef.current = true;
    setRemovingFavoriteId(vacancyId);
    setSavedError(null);
    setFailedSavedRetry(null);
    try {
      await removeCandidateFavorite(vacancyId);
      setFavorites((prev) => prev.filter((item) => item.vacancy.id !== vacancyId));
      setSavedAnnouncement(`Removed "${vacancyTitle}" from saved vacancies.`);
    } catch (reason) {
      setSavedError(formatApiError(reason, "Could not remove saved vacancy."));
      setFailedSavedRetry(() => () => void handleRemoveFavorite(vacancyId, vacancyTitle));
    } finally {
      removingFavoriteRef.current = false;
      setRemovingFavoriteId(null);
    }
  };

  const handleDeleteSavedSearch = async (savedSearchId: number, searchName: string) => {
    if (deletingSavedSearchRef.current) return;
    deletingSavedSearchRef.current = true;
    setDeletingSavedSearchId(savedSearchId);
    setSavedError(null);
    setFailedSavedRetry(null);
    try {
      await deleteCandidateSavedSearch(savedSearchId);
      setSavedSearches((prev) => prev.filter((item) => item.id !== savedSearchId));
      setSavedAnnouncement(`Deleted saved search "${searchName}".`);
    } catch (reason) {
      setSavedError(formatApiError(reason, "Could not delete saved search."));
      setFailedSavedRetry(() => () => void handleDeleteSavedSearch(savedSearchId, searchName));
    } finally {
      deletingSavedSearchRef.current = false;
      setDeletingSavedSearchId(null);
    }
  };

  if (loading) {
    return <LoadingState label="Loading candidate profile and CV vault..." />;
  }

  if (loadError) {
    return (
      <ErrorBanner
        title="Could not load candidate profile"
        message={loadError}
        onRetry={() => fetchAll()}
      />
    );
  }

  return (
    <div className="form-stack" style={{ gap: "var(--space-6)" }}>
      <header className="workspace-header">
        <div>
          <div className="meta-row" style={{ marginBottom: "var(--space-2)" }}>
            <StatusBadge tone={visibleToEmployers ? "accent" : "neutral"}>
              {visibleToEmployers ? "Visible to employers (opt-in)" : "Private by default"}
            </StatusBadge>
            <StatusBadge>{documents.length} {documents.length === 1 ? "CV" : "CVs"} stored</StatusBadge>
          </div>
          <h1 id="main-content" tabIndex={-1} className="page-title">
            Candidate profile &amp; CVs
          </h1>
          <p className="muted text-sm" style={{ margin: "6px 0 0" }}>
            Keep your listed skills up to date for Fit Assessment, store private PDF/DOCX CVs, and
            control exactly what employers can see.
          </p>
        </div>

        <Link to="/candidate/applications" className="btn btn-secondary btn-sm">
          My Applications
        </Link>
      </header>

      <WorkspaceTabList<ProfileTab>
        idPrefix="candidate-profile"
        ariaLabel="Candidate workspace sections"
        activeTab={tab}
        onSelect={setTab}
        tabs={[
          { id: "profile", label: "Profile & privacy" },
          { id: "documents", label: `Private CV vault (${documents.length})` },
          { id: "saved", label: `Saved (${favorites.length + savedSearches.length})` },
        ]}
      />

      {tab === "profile" && (
        <div
          role="tabpanel"
          aria-labelledby={workspaceTabId("candidate-profile", "profile")}
        >
        <form className="form-stack" style={{ gap: "var(--space-6)" }} onSubmit={handleSaveProfile}>
          {saveSuccess && (
            <InlineNotice tone="success" role="status">
              {saveSuccess}
            </InlineNotice>
          )}
          {saveError && <ErrorBanner title="Could not save profile" message={saveError} />}

          <div className="workspace-two-col">
            <section className="surface-card form-stack">
              <h2 className="card-title">Personal details &amp; skills</h2>

              <div className="form-grid-2">
                <FormField id="prof-first" label="First name" error={firstError(fieldErrors, "first_name")}>
                  <input
                    id="prof-first"
                    type="text"
                    className="input"
                    value={firstName}
                    onChange={(e) => setFirstName(e.target.value)}
                    placeholder="Amina"
                  />
                </FormField>
                <FormField id="prof-last" label="Last name" error={firstError(fieldErrors, "last_name")}>
                  <input
                    id="prof-last"
                    type="text"
                    className="input"
                    value={lastName}
                    onChange={(e) => setLastName(e.target.value)}
                    placeholder="Nurlan"
                  />
                </FormField>
              </div>

              <FormField
                id="prof-headline"
                label="Headline"
                hint="e.g. 4th-year CS student focusing on Python & backend engineering"
                error={firstError(fieldErrors, "headline")}
              >
                <input
                  id="prof-headline"
                  type="text"
                  className="input"
                  value={headline}
                  onChange={(e) => setHeadline(e.target.value)}
                />
              </FormField>

              <div className="form-grid-2">
                <FormField id="prof-city" label="City" error={firstError(fieldErrors, "city")}>
                  <input
                    id="prof-city"
                    type="text"
                    className="input"
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    placeholder="Almaty"
                  />
                </FormField>
                <FormField id="prof-country" label="Country" error={firstError(fieldErrors, "country")}>
                  <input
                    id="prof-country"
                    type="text"
                    className="input"
                    value={country}
                    onChange={(e) => setCountry(e.target.value)}
                    placeholder="Kazakhstan"
                  />
                </FormField>
              </div>

              <FormField id="prof-bio" label="Short biography" error={firstError(fieldErrors, "biography")}>
                <textarea
                  id="prof-bio"
                  rows={4}
                  className="textarea"
                  value={biography}
                  onChange={(e) => setBiography(e.target.value)}
                  placeholder="Highlight your projects, coursework, and career goals."
                />
              </FormField>

              <FormField
                id="prof-skill-input"
                label="Skills (used for Fit Assessment)"
                hint="Add individual skills or comma-separated values like Python, Django, SQL, Git."
                error={firstError(fieldErrors, "skills")}
              >
                <div className="password-input-row">
                  <input
                    id="prof-skill-input"
                    type="text"
                    className="input"
                    aria-describedby={
                      firstError(fieldErrors, "skills")
                        ? "prof-skill-input-hint prof-skill-input-error"
                        : "prof-skill-input-hint"
                    }
                    aria-invalid={firstError(fieldErrors, "skills") ? true : undefined}
                    value={skillDraft}
                    onChange={(e) => setSkillDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        addSkillFromDraft();
                      }
                    }}
                    placeholder="Add a skill (e.g. Python, React, PostgreSQL)"
                  />
                  <Button type="button" variant="secondary" size="sm" onClick={addSkillFromDraft}>
                    Add
                  </Button>
                </div>
              </FormField>

              {skills.length > 0 ? (
                <ul className="skill-tags" role="list" aria-label="Listed profile skills">
                  {skills.map((skill) => (
                    <li key={skill}>
                      <button
                        type="button"
                        className="filter-chip-btn"
                        onClick={() => removeSkill(skill)}
                        aria-label={`Remove ${skill}`}
                      >
                        <span>{skill}</span>
                        <CloseIcon size={12} />
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm muted" style={{ margin: 0 }}>
                  No skills added yet. Add your technical skills so Fit Assessment can compare them
                  against vacancy requirements.
                </p>
              )}
            </section>

            <aside className="surface-card form-stack">
              <div className="meta-row">
                <ShieldCheckIcon size={18} style={{ color: "var(--accent)" }} />
                <h2 className="card-title">Employer visibility &amp; privacy</h2>
              </div>

              <p className="text-sm muted" style={{ margin: 0 }}>
                Candidate profiles stay private by default. Employers only see the sections you
                explicitly choose below when you apply.
              </p>

              <label className="checkbox-card">
                <input
                  type="checkbox"
                  checked={visibleToEmployers}
                  onChange={(e) => setVisibleToEmployers(e.target.checked)}
                />
                <span>
                  <strong style={{ display: "block", color: "var(--text-primary)" }}>
                    Allow employers to view selected profile sections
                  </strong>
                  <span className="text-sm muted">
                    Your private CV is only shared with companies you directly apply to.
                  </span>
                </span>
              </label>

              <fieldset className="checkbox-fieldset" disabled={!visibleToEmployers}>
                <legend className="form-label">Visible sections when enabled</legend>
                <div className="checkbox-grid">
                  {ALL_VISIBLE_PROFILE_SECTIONS.map((section) => (
                    <label key={section.key} className="checkbox-item">
                      <input
                        type="checkbox"
                        checked={visibleSections.includes(section.key)}
                        onChange={() => toggleSection(section.key)}
                      />
                      <span className="text-sm">{section.label}</span>
                    </label>
                  ))}
                </div>
              </fieldset>

              <div className="notice-actions" style={{ marginTop: "auto" }}>
                <Button type="submit" variant="primary" loading={saving}>
                  Save profile changes
                </Button>
              </div>
            </aside>
          </div>
        </form>
        </div>
      )}

      {tab === "documents" && (
        <section
          role="tabpanel"
          aria-labelledby={workspaceTabId("candidate-profile", "documents")}
          className="surface-card form-stack"
          style={{ gap: "var(--space-5)" }}
        >
          <div className="section-header-row">
            <div>
              <h2 className="card-title">Private CV &amp; document vault</h2>
              <p className="text-sm muted" style={{ margin: "4px 0 0" }}>
                Upload PDF or DOCX files (up to 10 MB). Documents are never public and are only
                accessible to you and companies you apply to.
              </p>
            </div>
            <div>
              <input
                ref={fileInputRef}
                id="cv-upload-input"
                type="file"
                aria-label="Upload PDF or DOCX CV"
                accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                className="visually-hidden"
                onChange={(e) => handleUploadFile(e.target.files?.[0])}
              />
              <Button
                type="button"
                variant="primary"
                size="sm"
                loading={uploading}
                onClick={() => fileInputRef.current?.click()}
              >
                Upload PDF or DOCX
              </Button>
            </div>
          </div>

          {docSuccess && (
            <InlineNotice tone="success" role="status">
              {docSuccess}
            </InlineNotice>
          )}
          {docError && <ErrorBanner title="Document action failed" message={docError} />}

          {documents.length === 0 ? (
            <EmptyState
              title="No CVs uploaded yet"
              description="Upload a PDF or DOCX resume to apply directly to verified IT internships and junior roles."
              action={
                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  onClick={() => fileInputRef.current?.click()}
                >
                  Upload your first CV
                </Button>
              }
            />
          ) : (
            <ul className="entity-list" role="list">
              {documents.map((doc) => (
                <li key={doc.id} className="entity-row">
                  <div className="entity-row-main">
                    <strong>{doc.filename}</strong>
                    <span className="text-sm muted tabular-nums">
                      {doc.content_type === "application/pdf" ? "PDF" : "DOCX"} ·{" "}
                      {formatFileSize(doc.size)}
                      {doc.created_at ? ` · Uploaded ${formatDateTimeLocal(doc.created_at)}` : ""}
                    </span>
                  </div>
                  <div className="notice-actions" style={{ marginTop: 0 }}>
                    <a
                      href={getCandidateDocumentDownloadUrl(doc.id)}
                      className="btn btn-secondary btn-sm"
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={`Download ${doc.filename}`}
                    >
                      <span>Download</span>
                      <ExternalLinkIcon size={13} />
                    </a>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      loading={deletingDocId === doc.id}
                      disabled={deletingDocId !== null && deletingDocId !== doc.id}
                      aria-label={`Delete ${doc.filename}`}
                      onClick={() => handleDeleteDocument(doc)}
                    >
                      Delete
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {tab === "saved" && (
        <div
          role="tabpanel"
          aria-labelledby={workspaceTabId("candidate-profile", "saved")}
          className="form-stack"
          style={{ gap: "var(--space-6)" }}
        >
          <div className="visually-hidden" role="status" aria-live="polite">
            {savedAnnouncement}
          </div>
          {savedError && (
            <ErrorBanner
              title="Action failed"
              message={savedError}
              onRetry={failedSavedRetry ?? undefined}
            />
          )}

          <section className="form-stack">
            <h2 className="section-title">Saved vacancies ({favorites.length})</h2>
            {favorites.length === 0 ? (
              <EmptyState
                title="No saved vacancies yet"
                description="Save interesting roles from any vacancy detail page to revisit them here."
                action={
                  <Link to="/vacancies" className="btn btn-primary btn-sm">
                    Browse vacancies
                  </Link>
                }
              />
            ) : (
              <ul className="vacancy-feed" role="list">
                {favorites.map((fav) => (
                  <li key={fav.vacancy.id} className="form-stack" style={{ gap: "var(--space-2)" }}>
                    <VacancyCard vacancy={fav.vacancy} />
                    <div>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        loading={removingFavoriteId === fav.vacancy.id}
                        disabled={
                          removingFavoriteId !== null && removingFavoriteId !== fav.vacancy.id
                        }
                        aria-label={`Remove bookmark: ${fav.vacancy.title}`}
                        onClick={() => void handleRemoveFavorite(fav.vacancy.id, fav.vacancy.title)}
                      >
                        Remove bookmark
                      </Button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="surface-card form-stack">
            <h2 className="card-title">Saved searches ({savedSearches.length})</h2>
            {savedSearches.length === 0 ? (
              <p className="text-sm muted" style={{ margin: 0 }}>
                Save your current filter combination from the Vacancy Search page for one-click
                reuse.
              </p>
            ) : (
              <ul className="entity-list" role="list">
                {savedSearches.map((saved) => {
                  const qs = saved.search_url.includes("?")
                    ? saved.search_url.slice(saved.search_url.indexOf("?"))
                    : "";
                  return (
                    <li key={saved.id} className="entity-row">
                      <div className="entity-row-main">
                        <strong>{saved.name}</strong>
                        <span className="text-sm muted">
                          {Object.entries(saved.criteria)
                            .map(([k, v]) => `${k}: ${Array.isArray(v) ? v.join(", ") : v}`)
                            .join(" · ") || "All vacancies"}
                        </span>
                      </div>
                      <div className="notice-actions" style={{ marginTop: 0 }}>
                        <Link
                          to={`/vacancies${qs}`}
                          className="btn btn-secondary btn-sm"
                          aria-label={`Run search: ${saved.name}`}
                        >
                          Run search
                        </Link>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          loading={deletingSavedSearchId === saved.id}
                          disabled={
                            deletingSavedSearchId !== null && deletingSavedSearchId !== saved.id
                          }
                          aria-label={`Delete saved search: ${saved.name}`}
                          onClick={() => void handleDeleteSavedSearch(saved.id, saved.name)}
                        >
                          Delete
                        </Button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </div>
      )}
    </div>
  );
}

export function CandidateProfilePage() {
  useDocumentTitle("Candidate Profile & CVs");
  return (
    <RoleGate
      requiredRole="candidate"
      title="Candidate profile & CVs"
      description="Sign in with a verified candidate account to manage your private profile, skills for Fit Assessment, and PDF/DOCX CVs."
    >
      <CandidateProfileContent />
    </RoleGate>
  );
}
