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

function tsTypeForSchema(schema) {
  if (!schema || typeof schema !== "object") return "unknown";
  if (Array.isArray(schema.enum) && schema.enum.length > 0) {
    return toUnion(schema.enum);
  }
  switch (schema.type) {
    case "string":
      return "string";
    case "integer":
    case "number":
      return "number";
    case "boolean":
      return "boolean";
    case "array":
      return `readonly (${tsTypeForSchema(schema.items)})[]`;
    case "object": {
      const props = schema.properties;
      if (!props || typeof props !== "object") {
        return "Record<string, unknown>";
      }
      const required = new Set(Array.isArray(schema.required) ? schema.required : []);
      const lines = Object.entries(props).map(([key, propSchema]) => {
        const opt = required.has(key) ? "" : "?";
        return `  readonly ${JSON.stringify(key)}${opt}: ${tsTypeForSchema(propSchema)};`;
      });
      return `{\n${lines.join("\n")}\n}`;
    }
    default:
      return "unknown";
  }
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

  const matchResponseSchema =
    spec.paths?.["/api/candidate/vacancies/{vacancy_id}/match/"]?.post?.responses?.["200"]
      ?.content?.["application/json"]?.schema;
  const matchLevels = matchResponseSchema?.properties?.match_level?.enum ?? [
    "strong",
    "moderate",
    "developing",
    "insufficient_data",
  ];
  const matchSources = matchResponseSchema?.properties?.source?.enum ?? ["ai", "rule_based"];

  const queryParamLines = vacancyParams.map((param) => {
    const name = param.name;
    let type = tsTypeForSchema(param.schema);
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

export type VacancySourceAttribution = ${tsTypeForSchema(spec.components.schemas.VacancySourceAttribution)};

export type SecuritySchemeName = ${toUnion(securitySchemes)};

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

export interface PublicVacancyQueryParams {
${queryParamLines.join("\n")}
}

export interface CandidateVacancyMatchResponse {
  readonly match_level: MatchLevel;
  readonly matched_skills: readonly string[];
  readonly skill_gaps: readonly string[];
  readonly explanation: string;
  readonly source: MatchSource;
  readonly notice: string;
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
