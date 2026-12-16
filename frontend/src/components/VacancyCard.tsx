import { Link } from "react-router-dom";
import type { PublicVacancySummary } from "../services/apiTypes.ts";
import {
  formatDeadlineDate,
  formatEmploymentType,
  formatEnglishRequirement,
  formatLocation,
  formatOpportunityType,
  formatSalary,
  formatWorkFormat,
  safeExternalHttpUrl,
} from "../services/vacancyService.ts";
import { CompanyAvatar } from "./CompanyAvatar.tsx";
import {
  ArrowRightIcon,
  BriefcaseIcon,
  BuildingIcon,
  CalendarIcon,
  GlobeIcon,
  MapPinIcon,
  UsersIcon,
} from "./Icons.tsx";
import { StatusBadge } from "./ui.tsx";

const MAX_PREVIEW_SKILLS = 4;

export function VacancyCard({ vacancy }: { vacancy: PublicVacancySummary }) {
  const location = formatLocation(vacancy.city, vacancy.country, vacancy.work_format);
  const salary = formatSalary(vacancy.salary_min, vacancy.salary_max, vacancy.salary_currency);
  const deadline = formatDeadlineDate(vacancy.application_deadline);
  const englishLabel =
    vacancy.english_requirement && vacancy.english_requirement !== "none"
      ? `English: ${formatEnglishRequirement(vacancy.english_requirement)}`
      : null;
  const previewSkills = vacancy.required_skills?.filter(Boolean) ?? [];
  const visibleSkills = previewSkills.slice(0, MAX_PREVIEW_SKILLS);
  const hiddenSkillCount = Math.max(0, previewSkills.length - visibleSkills.length);
  const safeSourceUrl = safeExternalHttpUrl(vacancy.source_url);

  return (
    <article className="vacancy-card">
      <div className="vacancy-card-top">
        <div className="vacancy-card-lead">
          <CompanyAvatar name={vacancy.company.name} size="md" />
          <div className="vacancy-card-titles">
            <h3 className="vacancy-row-heading">
              <Link to={`/vacancies/${vacancy.id}`} className="vacancy-title-link">
                {vacancy.title}
              </Link>
            </h3>
            <div className="vacancy-card-subline">
              <Link to={`/companies/${vacancy.company.id}`} className="vacancy-company-link">
                {vacancy.company.name}
              </Link>
              <span className="inline-meta">
                <MapPinIcon size={13} />
                <span>{location}</span>
              </span>
              {englishLabel && <span className="inline-meta">{englishLabel}</span>}
              {vacancy.position_count > 1 && (
                <span className="inline-meta tabular-nums">
                  <UsersIcon size={13} />
                  <span>{vacancy.position_count} openings</span>
                </span>
              )}
            </div>
          </div>
        </div>

        <div className="vacancy-card-right">
          {salary ? (
            <span className="salary-figure tabular-nums">{salary}</span>
          ) : (
            <span className="salary-unstated">Salary not stated</span>
          )}
          {deadline && (
            <span className="vacancy-deadline tabular-nums">
              <CalendarIcon size={13} />
              <span>Closes {deadline}</span>
            </span>
          )}
        </div>
      </div>

      {visibleSkills.length > 0 && (
        <ul className="vacancy-skill-preview" role="list" aria-label="Required skills preview">
          {visibleSkills.map((skill) => (
            <li key={skill} className="skill-tag-mini">
              {skill}
            </li>
          ))}
          {hiddenSkillCount > 0 && (
            <li className="skill-tag-mini skill-tag-more tabular-nums">+{hiddenSkillCount}</li>
          )}
        </ul>
      )}

      <div className="vacancy-card-footer">
        <div className="vacancy-row-tags">
          <StatusBadge tone="accent">{formatOpportunityType(vacancy.opportunity_type)}</StatusBadge>
          <StatusBadge>
            {vacancy.work_format === "remote" ? (
              <GlobeIcon size={13} />
            ) : (
              <BuildingIcon size={13} />
            )}
            <span>{formatWorkFormat(vacancy.work_format)}</span>
          </StatusBadge>
          <StatusBadge>
            <BriefcaseIcon size={13} />
            <span>{formatEmploymentType(vacancy.employment_type)}</span>
          </StatusBadge>
          {!vacancy.experience_required && (
            <StatusBadge tone="success">No experience required</StatusBadge>
          )}
          {vacancy.is_demo && (
            <StatusBadge tone="warning">Demo data</StatusBadge>
          )}
          {vacancy.source_type === "ats" && vacancy.source_name && (
            <StatusBadge tone="warning">
              {safeSourceUrl ? (
                <a href={safeSourceUrl} target="_blank" rel="noopener noreferrer" className="badge-link">
                  Source: {vacancy.source_name}
                </a>
              ) : (
                <>Source: {vacancy.source_name}</>
              )}
            </StatusBadge>
          )}
        </div>

        <Link
          to={`/vacancies/${vacancy.id}`}
          className="vacancy-view-link"
          aria-label={`View role: ${vacancy.title}`}
        >
          <span>View role</span>
          <ArrowRightIcon size={14} className="view-role-chevron" />
        </Link>
      </div>
    </article>
  );
}
