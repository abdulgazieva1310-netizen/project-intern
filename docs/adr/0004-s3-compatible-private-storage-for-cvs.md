# ADR 0004: Store candidate CVs in private S3-compatible object storage (MinIO locally)

- **Status:** Accepted
- **Scope:** Implemented (MVP)
- **Related:** [ARCHITECTURE.md](../specs/ARCHITECTURE.md), [DATA_MODEL.md](../specs/DATA_MODEL.md), `domain/document_api.py`, `domain/document_storage.py`, `compose.yaml`

## Context

Candidates upload PDF and DOCX CVs (up to 10 MiB by default) and attach them to applications reviewed by authorized employers. CVs contain sensitive personal data and must never be publicly accessible, guessable by URL, or leaked across candidates or unrelated companies. Storing raw binary blobs inside PostgreSQL bloats database backups and memory usage, while storing files on container local disks breaks stateless multi-replica deployments.

## Decision

Store CV bytes in a **private S3-compatible object storage bucket** (provisioned locally via **MinIO** in `compose.yaml`) and store only metadata and opaque keys in PostgreSQL (`CandidateDocument`):

- Validate uploads server-side before storage: non-empty size `<= CV_MAX_FILE_SIZE` (default 10 MiB), matching `.pdf`/`.docx` extension, and structural content inspection (PDF header/`startxref`/`%%EOF` + xref verification, or DOCX ZIP XML validation).
- Write objects under opaque UUID keys (`candidate-documents/<uuid4-hex>`) so original filenames are never used as storage paths.
- Use a minimal standard-library AWS Signature V4 path-style client (`domain/document_storage.py`) to avoid adding heavy SDK dependencies (`pyproject.toml` stays lean).
- Authorize every download server-side (owning candidate or active member of a company that received an application attaching that document) and stream bytes via `StreamingHttpResponse` with `Cache-Control: private, no-store` and `X-Content-Type-Options: nosniff`.
- Protect referenced CVs via `Application.cv_document` (`on_delete=PROTECT`), returning `409 Conflict` rather than deleting remote bytes for CVs attached to submitted applications.

## Alternatives considered

- **PostgreSQL `BinaryField`:** Simpler single-store backups, but degrades database size, RAM cache efficiency, and backup/restore speed as document volume grows.
- **Local container filesystem / shared NFS volume:** Fails on ephemeral Kubernetes pods or introduces operational complexity and weaker access isolation than object storage.
- **Direct browser-to-S3 presigned URLs:** Reduces API bandwidth, but increases CORS/bucket policy surface and makes strict download authorization and response headers (`no-store`, `nosniff`) harder to audit for an MVP.
- **`boto3` SDK:** Mature, but adds a large dependency tree when only path-style `PUT`, streaming `GET`, and `DELETE` are needed.

## Consequences

- **Positive:** Private-by-default document handling, stateless API pods, minimal dependencies, uniform local MinIO and cloud S3 interface, and strict server-side authorization on every read.
- **Negative / Trade-offs:** API pods proxy download streams (acceptable at MVP scale, revisited if bandwidth grows), backup restores must coordinate PostgreSQL snapshots with compatible object-storage snapshots (`_docs/operations.md`), and production malware scanning and automated retention purging remain follow-up operational policies.
