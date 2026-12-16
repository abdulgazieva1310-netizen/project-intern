#!/usr/bin/env node
/**
 * Generate TypeScript API contract types from ../openapi.yaml.
 * Run with `--check` in CI or build scripts to prevent schema drift.
 */

import { readFileSync, writeFileSync, existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const frontendRoot = path.resolve(__dirname, "..");
const repoRoot = path.resolve(frontendRoot, "..");
const schemaPath = path.join(repoRoot, "openapi.yaml");
const outputPath = path.join(frontendRoot, "src", "services", "openapi.generated.ts");

function loadOpenApiSpec() {
  const raw = readFileSync(schemaPath, "utf-8");
  const jsonBody = raw
    .split(/\r?\n/)
    .filter((line) => !line.startsWith("#"))
    .join("\n");
  return JSON.parse(jsonBody);
}

function toUnion(values) {
  return values.map((v) => JSON.stringify(v)).join(" | ");
}

function resolveRefName(ref) {
  const prefix = "#/components/schemas/";
  return typeof ref === "string" && ref.startsWith(prefix) ? ref.slice(prefix.length) : null;
}

function tsTypeForSchema(schema, spec) {
  if (!schema || typeof schema !== "object") return "unknown";
  if (typeof schema.$ref === "string") {
    const refName = resolveRefName(schema.$ref);
    if (refName) return refName;
  }
  if (Array.isArray(schema.oneOf) && schema.oneOf.length > 0) {
    return schema.oneOf.map((branch) => tsTypeForSchema(branch, spec)).join(" | ");
  }
  if (Object.prototype.hasOwnProperty.call(schema, "const")) {
    return JSON.stringify(schema.const);
  }
  if (Array.isArray(schema.enum) && schema.enum.length > 0) {
    return toUnion(schema.enum);
  }
  if (Array.isArray(schema.type)) {
    return schema.type
      .map((item) => (item === "null" ? "null" : tsTypeForSchema({ ...schema, type: item }, spec)))
      .join(" | ");
  }
  switch (schema.type) {
    case "string":
      return "string";
    case "integer":
    case "number":
      return "number";
    case "boolean":
      return "boolean";
    case "null":
      return "null";
    case "array":
      return `readonly (${tsTypeForSchema(schema.items, spec)})[]`;
    case "object": {
      const props = schema.properties;
      if (!props || typeof props !== "object") {
        if (schema.maxProperties === 0 && schema.additionalProperties === false) {
          return "Record<string, never>";
        }
        return "Record<string, unknown>";
      }
      const required = new Set(Array.isArray(schema.required) ? schema.required : []);
      const lines = Object.entries(props).map(([key, propSchema]) => {
        const opt = required.has(key) ? "" : "?";
        return `  readonly ${JSON.stringify(key)}${opt}: ${tsTypeForSchema(propSchema, spec)};`;
      });
      return `{\n${lines.join("\n")}\n}`;
    }
    default:
      return "unknown";
  }
}

function requireEnum(values, label) {
  if (!Array.isArray(values) || values.length === 0) {
    throw new Error(`Missing OpenAPI enum values: ${label}`);
  }
  return values;
}

function requireSchemaEnum(spec, schemaName) {
  return requireEnum(spec.components?.schemas?.[schemaName]?.enum, schemaName);
}

function renderObjectInterfaceLines(schema, spec, overrides = {}) {
  const props = schema?.properties;
  if (!props || typeof props !== "object") {
    throw new Error("Expected object schema with properties");
  }
  const required = new Set(Array.isArray(schema.required) ? schema.required : []);
  return Object.entries(props).map(([key, propSchema]) => {
    const opt = required.has(key) ? "" : "?";
    const type = overrides[key] ?? tsTypeForSchema(propSchema, spec);
    return `  readonly ${key}${opt}: ${type};`;
  });
}

function renderGeneratedFile(spec) {
  const vacancyParams = (spec.paths?.["/api/vacancies/"]?.get?.parameters ?? []).filter(
    (p) => p && typeof p.name === "string",
  );
  const paramByName = Object.fromEntries(vacancyParams.map((p) => [p.name, p]));

  const workFormats = paramByName.work_format?.schema?.enum ?? ["remote", "hybrid", "on_site"];
  const opportunityTypes = paramByName.opportunity_type?.schema?.enum ?? [
    "internship",
    "trainee",
    "junior",
  ];
  const employmentTypes = paramByName.employment_type?.schema?.enum ?? ["full_time", "part_time"];
  const englishRequirements = paramByName.english_requirement?.schema?.enum ?? [
    "none",
    "basic",
    "intermediate",
    "advanced",
    "fluent",
  ];

  const userRoles = requireSchemaEnum(spec, "UserRole");
  const companySizes = requireSchemaEnum(spec, "CompanySize");
  const companyVerificationStatuses = requireSchemaEnum(spec, "CompanyVerificationStatus");
  const companyApprovalStatuses = requireSchemaEnum(spec, "CompanyApprovalStatus");
  const employerMembershipRoles = requireSchemaEnum(spec, "EmployerMembershipRole");
  const vacancyStatuses = requireSchemaEnum(spec, "VacancyStatus");
  const applicationStatuses = requireSchemaEnum(spec, "ApplicationStatus");
  const interviewResponseStatuses = requireSchemaEnum(spec, "InterviewResponseStatus");
  const notificationEventTypes = requireSchemaEnum(spec, "NotificationEventType");

  const matchPost = spec.paths?.["/api/candidate/vacancies/{vacancy_id}/match/"]?.post;
  const matchRequestSchema = matchPost?.requestBody?.content?.["application/json"]?.schema;
  const matchResponseSchema = matchPost?.responses?.["200"]?.content?.["application/json"]?.schema;
  const evidenceItemsSchema = matchResponseSchema?.properties?.evidence_items;
  const evidenceItemSchema = evidenceItemsSchema?.items;
  if (!matchRequestSchema) {
    throw new Error("Missing OpenAPI request schema for candidate vacancy matching");
  }

  const matchLevels = requireEnum(
    matchResponseSchema?.properties?.match_level?.enum,
    "match_level",
  );
  const matchSources = requireEnum(matchResponseSchema?.properties?.source?.enum, "source");
  const assessmentModes = requireEnum(
    matchResponseSchema?.properties?.assessment_mode?.enum,
    "assessment_mode",
  );
  const assessmentStatuses = requireEnum(
    matchResponseSchema?.properties?.assessment_status?.enum,
    "assessment_status",
  );
  const requirementPriorities = requireEnum(
    evidenceItemSchema?.properties?.priority?.enum,
    "evidence_items.items.priority",
  );
  const evidenceItemStatuses = requireEnum(
    evidenceItemSchema?.properties?.status?.enum,
    "evidence_items.items.status",
  );

  const matchRequestType = tsTypeForSchema(matchRequestSchema, spec);
  const evidenceItemLines = renderObjectInterfaceLines(evidenceItemSchema, spec, {
    priority: "RequirementPriority",
    status: "EvidenceItemStatus",
  });
  const matchResponseLines = renderObjectInterfaceLines(matchResponseSchema, spec, {
    match_level: "MatchLevel",
    source: "MatchSource",
    assessment_mode: "AssessmentMode",
    assessment_status: "AssessmentStatus",
    evidence_items: tsTypeForSchema(
      {
        ...evidenceItemsSchema,
        items: { $ref: "#/components/schemas/CandidateVacancyEvidenceItem" },
      },
      spec,
    ),
  });

  const queryParamLines = vacancyParams.map((param) => {
    const name = param.name;
    let type = tsTypeForSchema(param.schema, spec);
    if (name === "work_format") type = "WorkFormat";
    if (name === "opportunity_type") type = "OpportunityType";
    if (name === "employment_type") type = "EmploymentType";
    if (name === "english_requirement") type = "EnglishRequirement";
    return `  readonly ${name}?: ${type};`;
  });

  const pathMethodEntries = Object.entries(spec.paths ?? {}).map(([route, methods]) => {
    const allowed = Object.keys(methods)
      .filter((m) => ["get", "post", "put", "patch", "delete"].includes(m))
      .map((m) => JSON.stringify(m.toUpperCase()))
      .join(" | ");
    return `  readonly ${JSON.stringify(route)}: ${allowed || "never"};`;
  });

  const securitySchemes = Object.keys(spec.components?.securitySchemes ?? {});

  return `// Auto-generated from ../openapi.yaml by \`npm run generate:api-types\`.
// Do not edit manually; CI and \`npm run build\` run \`npm run check:api-types\` to prevent drift.

export const OPENAPI_CONTRACT_VERSION = ${JSON.stringify(spec.openapi)} as const;
export const OPENAPI_API_VERSION = ${JSON.stringify(spec.info?.version ?? "1.0.0")} as const;

export type VacancySourceAttribution = ${tsTypeForSchema(spec.components.schemas.VacancySourceAttribution, spec)};

export type SkillGapResponse = ${tsTypeForSchema(spec.components.schemas.SkillGapResponse, spec)};

export type SecuritySchemeName = ${toUnion(securitySchemes)};

export const USER_ROLE_VALUES = ${JSON.stringify(userRoles)} as const;
export type UserRole = (typeof USER_ROLE_VALUES)[number];

export const COMPANY_SIZE_VALUES = ${JSON.stringify(companySizes)} as const;
export type CompanySize = (typeof COMPANY_SIZE_VALUES)[number];

export const COMPANY_VERIFICATION_STATUS_VALUES = ${JSON.stringify(companyVerificationStatuses)} as const;
export type CompanyVerificationStatus = (typeof COMPANY_VERIFICATION_STATUS_VALUES)[number];

export const COMPANY_APPROVAL_STATUS_VALUES = ${JSON.stringify(companyApprovalStatuses)} as const;
export type CompanyApprovalStatus = (typeof COMPANY_APPROVAL_STATUS_VALUES)[number];

export const EMPLOYER_MEMBERSHIP_ROLE_VALUES = ${JSON.stringify(employerMembershipRoles)} as const;
export type EmployerMembershipRole = (typeof EMPLOYER_MEMBERSHIP_ROLE_VALUES)[number];

export const VACANCY_STATUS_VALUES = ${JSON.stringify(vacancyStatuses)} as const;
export type VacancyStatus = (typeof VACANCY_STATUS_VALUES)[number];

export const APPLICATION_STATUS_VALUES = ${JSON.stringify(applicationStatuses)} as const;
export type ApplicationStatus = (typeof APPLICATION_STATUS_VALUES)[number];

export const INTERVIEW_RESPONSE_STATUS_VALUES = ${JSON.stringify(interviewResponseStatuses)} as const;
export type InterviewResponseStatus = (typeof INTERVIEW_RESPONSE_STATUS_VALUES)[number];

export const NOTIFICATION_EVENT_TYPE_VALUES = ${JSON.stringify(notificationEventTypes)} as const;
export type NotificationEventType = (typeof NOTIFICATION_EVENT_TYPE_VALUES)[number];

export type NotificationItem = ${tsTypeForSchema(spec.components.schemas.NotificationItem, spec)};

export const WORK_FORMAT_VALUES = ${JSON.stringify(workFormats)} as const;
export type WorkFormat = (typeof WORK_FORMAT_VALUES)[number];

export const OPPORTUNITY_TYPE_VALUES = ${JSON.stringify(opportunityTypes)} as const;
export type OpportunityType = (typeof OPPORTUNITY_TYPE_VALUES)[number];

export const EMPLOYMENT_TYPE_VALUES = ${JSON.stringify(employmentTypes)} as const;
export type EmploymentType = (typeof EMPLOYMENT_TYPE_VALUES)[number];

export const ENGLISH_REQUIREMENT_VALUES = ${JSON.stringify(englishRequirements)} as const;
export type EnglishRequirement = (typeof ENGLISH_REQUIREMENT_VALUES)[number];

export const MATCH_LEVEL_VALUES = ${JSON.stringify(matchLevels)} as const;
export type MatchLevel = (typeof MATCH_LEVEL_VALUES)[number];

export const MATCH_SOURCE_VALUES = ${JSON.stringify(matchSources)} as const;
export type MatchSource = (typeof MATCH_SOURCE_VALUES)[number];

export const ASSESSMENT_MODE_VALUES = ${JSON.stringify(assessmentModes)} as const;
export type AssessmentMode = (typeof ASSESSMENT_MODE_VALUES)[number];

export const ASSESSMENT_STATUS_VALUES = ${JSON.stringify(assessmentStatuses)} as const;
export type AssessmentStatus = (typeof ASSESSMENT_STATUS_VALUES)[number];

export const REQUIREMENT_PRIORITY_VALUES = ${JSON.stringify(requirementPriorities)} as const;
export type RequirementPriority = (typeof REQUIREMENT_PRIORITY_VALUES)[number];

export const EVIDENCE_ITEM_STATUS_VALUES = ${JSON.stringify(evidenceItemStatuses)} as const;
export type EvidenceItemStatus = (typeof EVIDENCE_ITEM_STATUS_VALUES)[number];

export interface PublicVacancyQueryParams {
${queryParamLines.join("\n")}
}

export interface JoobleVacancy {
${renderObjectInterfaceLines(spec.components.schemas.JoobleVacancy, spec).join("\n")}
}

export type CandidateVacancyMatchRequest = ${matchRequestType};

export interface CandidateVacancyEvidenceItem {
${evidenceItemLines.join("\n")}
}

export interface CandidateVacancyMatchResponse {
${matchResponseLines.join("\n")}
}

export interface OpenApiPathMethods {
${pathMethodEntries.join("\n")}
}

export type DocumentedApiPath = keyof OpenApiPathMethods;
`;
}

const spec = loadOpenApiSpec();
const expected = renderGeneratedFile(spec);
const isCheck = process.argv.includes("--check");

if (isCheck) {
  const current = existsSync(outputPath) ? readFileSync(outputPath, "utf-8") : "";
  // Git may check out the generated file with CRLF on Windows.
  if (current.replaceAll("\r\n", "\n") !== expected) {
    console.error(
      "frontend/src/services/openapi.generated.ts is out of date with openapi.yaml.\n" +
        "Run `npm run generate:api-types` in frontend/ and commit the updated file.",
    );
    process.exit(1);
  }
  console.log("openapi.generated.ts matches openapi.yaml.");
} else {
  writeFileSync(outputPath, expected, "utf-8");
  console.log(`Wrote ${path.relative(repoRoot, outputPath)}`);
}
