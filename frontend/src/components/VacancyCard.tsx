import { Link } from "react-router-dom";
import type { PublicVacancySummary } from "../services/apiTypes.ts";
import {
  formatDeadlineDate,
  formatEmploymentType,
  formatLocation,
  formatOpportunityType,
  formatSalary,
  formatWorkFormat,
} from "../services/vacancyService.ts";
import { CompanyAvatar } from "./CompanyAvatar.tsx";
import {
  BriefcaseIcon,
  BuildingIcon,
  CalendarIcon,
  ChevronRightIcon,
  GlobeIcon,
  MapPinIcon,
} from "./Icons.tsx";
import { StatusBadge } from "./ui.tsx";

export function VacancyCard({ vacancy }: { vacancy: PublicVacancySummary }) {
  const location = formatLocation(vacancy.city, vacancy.country, vacancy.work_format);
  const salary = formatSalary(vacancy.salary_min, vacancy.salary_max, vacancy.salary_currency);
  const deadline = formatDeadlineDate(vacancy.application_deadline);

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
                <MapPinIcon size={14} />
                <span>{location}</span>
              </span>
            </div>
          </div>
        </div>

        <div className="vacancy-card-right">
          {salary && <span className="salary-highlight tabular-nums">{salary}</span>}
          {deadline && (
            <span className="vacancy-deadline tabular-nums">
              <CalendarIcon size={14} />
              <span>Closes {deadline}</span>
            </span>
          )}
        </div>
      </div>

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
          <StatusBadge tone={vacancy.experience_required ? "neutral" : "success"}>
            {vacancy.experience_required ? "Experience requested" : "No experience required"}
          </StatusBadge>
          {vacancy.source_type === "ats" && vacancy.source_name && (
            <StatusBadge tone="warning">Source: {vacancy.source_name}</StatusBadge>
          )}
        </div>

        <Link
          to={`/vacancies/${vacancy.id}`}
          className="vacancy-view-link"
          aria-label={`View details for ${vacancy.title}`}
        >
          <span>View role</span>
          <ChevronRightIcon size={15} className="view-role-chevron" />
        </Link>
      </div>
    </article>
  );
}
