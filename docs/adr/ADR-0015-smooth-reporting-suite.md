# ADR-0015: Smooth Pentest Reporting Suite & Report Studio (`F-18`, `F-30`, `F-36`, `F-49`)

- **Status:** Accepted
- **Date:** 2026-12-23
- **Feature IDs:** `F-18`, `F-30`, `F-36`, `F-49`

## Context

DoubleAgent already stored findings, evidence artifacts, and report narrative templates (`finding_templates.json`, `evidence_templates.json`, `report_templates.json`) and exported deterministic Markdown, HTML5, and Word (`.docx`) reports. However, real-world pentest reporting remained the highest-friction engagement phase because:

1. Screenshots could not be pasted, redacted, stored encrypted in the Vault, or embedded into `.docx` / HTML5 / Markdown reports.
2. Findings lacked `CWE`, `CVSS v4.0` scoring, `RemediationVerify`, `RemediationEffort`, and `References`.
3. Per-engagement narratives lived only in shared templates rather than editable Vault-backed drafts with deterministic offline auto-drafting.
4. Engagement Timeline entries and Cleanup/State-Change verification items had no structured ledger or preflight readiness audit.
5. Reporting lived exclusively inside `EvidenceVaultModal`, which was too narrow for long-form writing, master-detail editing, screenshot curation, and full-height live previews.

## Decision

1. **Zero-Dependency Image Evidence Pipeline (`backend/core/report_media.go`):**
   - Extend `EvidenceItem` with `EvidenceTypeImage` (`"image"`) and optional `ImageDataBase64`, `ImageMimeType`, `ImageWidth`, `ImageHeight`, and `Caption` fields (keeping all existing Vault payloads 100% backward compatible).
   - Enforce an 8 MiB decoded byte cap, strict base64 decoding, and magic-byte sniffing strictly limited to `image/png`, `image/jpeg`, `image/gif`, and `image/webp`. Explicitly reject SVG, HTML, text, and arbitrary binaries.
   - Convert WebP images to PNG client-side when preparing for Vault storage so OOXML `.docx` embedding always succeeds natively across Word and LibreOffice.
   - Embed images natively via OOXML DrawingML (`<w:drawing>` + `word/media/imageN.<ext>` with deterministic ZIP timestamps) in `.docx`, allowlisted `data:` URIs (`template.URL` only after MIME + strict base64 validation) in HTML5 (with print-to-PDF `@media print` styling), and sibling `assets/<sanitized-id>.<ext>` files alongside Markdown exports with SHA-256 digests in `manifest.sha256`.

2. **Exact Pure-Go & TypeScript FIRST.org CVSS v3.1 & v4.0 Scorers (`backend/core/cvss.go`, `frontend/src/utils/cvss.ts`):**
   - Implement CVSS v3.1 Base formula and the official BSD-2-Clause FIRST.org CVSS v4.0 MacroVector lookup + distance interpolation algorithm directly in-repo with zero external dependencies, verifying exact official test vectors in both Go and Vitest.

3. **Encrypted Vault-Backed Reporting Workflow (`backend/core/report_ops.go`, `backend/vault/`):**
   - Add `ReportDraft`, `TimelineEntry`, and `CleanupItem` slices to `VaultPayload`, `.daeng` `EngagementPackage` export/import, `DeleteEngagement` cascade cleanup, and 3-way Vault merge (`backend/vault/merge.go`).
   - Add deterministic offline `BuildAutoReportDraft` and `EvaluateReportReadiness` (0–100 score across open cleanup items, draft/incomplete findings, missing evidence, unresolved `[TODO]`/`[AUTHOR NOTE` markers, missing narrative sections, and unlinked reportable evidence).
   - Expose all operations as minimal bound methods on `App` (`app_reporting.go`) so `F-49` Remote Daemon Mode gets automatic parity via `InvokeRemoteDaemonRPC`.

4. **Dockable `ReportStudioView` (`tabType: 'report-studio'`) + Inline Redactor:**
   - Add a spacious 5-stage workspace tab (`1 · OVERVIEW`, `2 · FINDINGS`, `3 · EVIDENCE & SCREENSHOTS`, `4 · TIMELINE & CLEANUP`, `5 · PREVIEW & EXPORT`) reachable from **Engagement ▾**, `Ctrl+K`, and a 1-click button in `EvidenceVaultModal`.
   - Include a zero-dependency HTML5 `<canvas>` `ScreenshotRedactorModal` that permanently flattens black redaction boxes and highlight callouts into a clean PNG before saving.
   - Retain `EvidenceVaultModal` with full backward compatibility (re-exporting `computeCvssV31` and `COMMON_MITRE_TECHNIQUES`).

## Addendum: Evidence-First Capture & Triage Workflow (2026-12-23)

After initial review, the workflow was inverted to match real pentesting practice—**collect low-friction Evidence items first during testing, then bundle them into Findings afterward**:

- **Structured `EvidenceItem`:** added optional `Command`, `ContentFormat` (`"code"` vs `"prose"`), `CodeLanguage`, and `PinToTimeline` fields (`omitempty`, 100% backward compatible). Any evidence type may now carry an attached raster screenshot (`ImageDataBase64`, still strictly validated against magic bytes and SVG rejection) alongside its command and output/prose body.
- **Explicit Code vs. Free Text Rendering:** `prose` items render as clean body paragraphs (never `<pre>` or fenced code blocks) across Markdown, HTML5, and `.docx`, while `code` items render with a distinct `$ <command>` bar, optional language pill/fence, and monospace box.
- **Explicit Steps-to-Reproduce Order:** `BuildCompiledReport` preserves `FindingItem.EvidenceIDs` order first (deduplicated) before appending remaining linked artifacts.
- **Quick-Capture & Shortcut (`Ctrl+Shift+E`):** upgraded `SaveSelectionEvidenceModal` with shell-prompt extraction (`parseEvidenceSelection`), editable captured timestamp, `Code / Output` vs `Free Text (Prose)` switch, language selector, inline text `[REDACTED]` & ANSI stripping, integrated `Ctrl+V` screenshot paste + `ScreenshotRedactorModal`, and `Pin to Engagement Timeline`.
- **Evidence-First `ReportStudioView`:** reordered stages to `1 · EVIDENCE INBOX`, `2 · FINDINGS`, `3 · TIMELINE & CLEANUP`, `4 · OVERVIEW & NARRATIVE`, `5 · PREVIEW & EXPORT`, added multi-select bulk bundling (`PromoteEvidencesToFinding`, `AttachEvidencesToFinding`), step reordering (`Move Up`/`Down`), and a Timeline toggle mirroring unpinned evidence captures.

## Consequences

- Zero new Go or npm dependencies; pure-Go static `F-49` daemon builds stay intact.
- Screenshots remain encrypted inside the Vault (and `.daeng` exports) alongside findings and notes.
- `.docx`, `.html`, and `.md` exports remain byte-for-byte deterministic with SHA-256 provenance digests.
- Operators can move from raw screenshot paste → redaction → finding promotion → auto-drafted executive summary → preflight readiness check → customer deliverable in one workflow.
