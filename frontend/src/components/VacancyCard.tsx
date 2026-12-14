import { Link } from "react-router-dom";
import type { PublicVacancySummary } from "../services/apiTypes.ts";
import {
  formatEmploymentType,
  formatLocation,
  formatOpportunityType,
  formatSalary,
  formatWorkFormat,
} from "../services/vacancyService.ts";
import { StatusBadge } from "./ui.tsx";

export function VacancyCard({ vacancy }: { vacancy: PublicVacancySummary }) {
  const location = formatLocation(vacancy.city, vacancy.country, vacancy.work_format);
  const salary = formatSalary(vacancy.salary_min, vacancy.salary_max, vacancy.salary_currency);

  return (
    <article className="vacancy-row">
      <div className="vacancy-row-main">
        <div className="vacancy-row-identity">
          <h3 className="vacancy-row-heading">
            <Link to={`/vacancies/${vacancy.id}`} className="vacancy-title-link">
              {vacancy.title}
            </Link>
          </h3>
          <div className="vacancy-row-subline">
            <Link to={`/companies/${vacancy.company.id}`} className="vacancy-company-link">
              {vacancy.company.name}
            </Link>
            <span className="vacancy-location">{location}</span>
          </div>
        </div>

        <div className="vacancy-row-aside">
          {salary && <span className="vacancy-salary tabular-nums">{salary}</span>}
          {vacancy.application_deadline && (
            <span className="vacancy-deadline tabular-nums">
              Apply by {vacancy.application_deadline}
            </span>
          )}
        </div>
      </div>

      <div className="vacancy-row-tags">
        <StatusBadge tone="accent">{formatOpportunityType(vacancy.opportunity_type)}</StatusBadge>
        <StatusBadge>{formatWorkFormat(vacancy.work_format)}</StatusBadge>
        <StatusBadge>{formatEmploymentType(vacancy.employment_type)}</StatusBadge>
        <span className="vacancy-exp-note">
          {vacancy.experience_required ? "Prior experience requested" : "No experience required"}
        </span>
        {vacancy.source_type === "ats" && vacancy.source_name && (
          <StatusBadge tone="warning">Source: {vacancy.source_name}</StatusBadge>
        )}
      </div>
    </article>
  );
}
