// Prints the CSP script-src sources for the built index.html (#68): a sha256 for
// each inline <script> and each inline event handler (onload=...), so the CSP
// can stay strict without 'unsafe-inline'. Fails if index.html has none of the
// expected inline code, so a changed page cannot silently weaken the policy.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

const html = readFileSync(process.argv[2] ?? "dist/index.html", "utf8");
const hash = (code) => `'sha256-${createHash("sha256").update(code, "utf8").digest("base64")}'`;

const scripts = [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
const handlers = [...html.matchAll(/\son[a-z]+="([^"]*)"/g)].map((m) => m[1]);

if (scripts.length === 0 && handlers.length === 0) {
  console.error("csp-hashes: no inline script found in index.html; check the CSP by hand");
  process.exit(1);
}
const sources = scripts.map(hash);
if (handlers.length) sources.push("'unsafe-hashes'", ...handlers.map(hash));
process.stdout.write(sources.join(" "));
