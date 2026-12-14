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
      <div className="vacancy-row-top">
        <div>
          <h3 style={{ margin: 0 }}>
            <Link to={`/vacancies/${vacancy.id}`} className="vacancy-title-link">
              {vacancy.title}
            </Link>
          </h3>
          <p className="muted text-sm" style={{ margin: "4px 0 0" }}>
            <Link to={`/companies/${vacancy.company.id}`} style={{ color: "inherit" }}>
              {vacancy.company.name}
            </Link>
            {" · "}
            {location}
          </p>
        </div>

        <div className="meta-row">
          <StatusBadge tone="accent">{formatOpportunityType(vacancy.opportunity_type)}</StatusBadge>
          <StatusBadge>{formatWorkFormat(vacancy.work_format)}</StatusBadge>
        </div>
      </div>

      <div className="meta-row text-sm muted">
        <span>{formatEmploymentType(vacancy.employment_type)}</span>
        <span aria-hidden="true">·</span>
        <span>{vacancy.experience_required ? "Prior experience requested" : "No experience required"}</span>
        {salary && (
          <>
            <span aria-hidden="true">·</span>
            <strong style={{ color: "var(--text-primary)" }}>{salary}</strong>
          </>
        )}
        {vacancy.application_deadline && (
          <>
            <span aria-hidden="true">·</span>
            <span>Apply by {vacancy.application_deadline}</span>
          </>
        )}
        {vacancy.source_type === "ats" && vacancy.source_name && (
          <StatusBadge tone="warning">Source: {vacancy.source_name}</StatusBadge>
        )}
      </div>
    </article>
  );
}
