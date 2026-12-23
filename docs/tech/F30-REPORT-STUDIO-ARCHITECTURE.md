# Report Studio Architecture (`F-18`, `F-30`, `F-36`, `F-49`)

See [ADR-0015](../adr/ADR-0015-smooth-reporting-suite.md) for design rationale and [F30-REPORT-STUDIO-GUIDE.md](../handbook/F30-REPORT-STUDIO-GUIDE.md) for operator usage.

## Packages & Files

- **Core (`backend/core/`):**
  - `pentest.go`: added `EvidenceTypeImage` (`"image"`), `EvidenceContentFormat` (`"code"` | `"prose"`), `NormalizeEvidenceContentFormat`, `SanitizeCodeLanguage`, optional `EvidenceItem` fields (`Command`, `ContentFormat`, `CodeLanguage`, `PinToTimeline`, `ImageDataBase64`, `ImageMimeType`, `ImageWidth`, `ImageHeight`, `Caption`), extended `FindingItem` (`CWE`, `CVSSVersion`, `RemediationVerify`, `RemediationEffort`, `References`, `Order`), and extended `EngagementPackage` (`ReportDrafts`, `TimelineEntries`, `CleanupItems`). `ValidateEvidenceItem` validates raster magic bytes whenever `ImageDataBase64` is non-empty on any evidence type.
  - `report_media.go` / `report_media_test.go`: pure-Go 8 MiB limit, base64 canonicalization, magic-byte sniffing (`PNG`, `JPEG`, `GIF`, `WebP`), VP8/VP8L/VP8X dimension parser, strict SVG/HTML rejection.
  - `cvss.go` / `cvss_test.go`: pure-Go FIRST.org CVSS v3.1 & CVSS v4.0 scorers (BSD-2-Clause reference algorithm, integer level distances to avoid float epsilon drift).
  - `report_ops.go` / `report_ops_test.go`: `ReportDraft`, `TimelineEntry`, `CleanupItem`, `ReportReadinessIssue`, `ReportReadinessReport`, `ReportFindingIndexRow`, deterministic offline `BuildAutoReportDraft`, and `EvaluateReportReadiness`.
  - `report.go`: extended `ReportExportRequest`, `ReportEvidenceArtifact` (`Command`, `ContentFormat`, `CodeLanguage`), `CompiledReport`, and `BuildCompiledReport` (preserves explicit `FindingItem.EvidenceIDs` order before remaining linked artifacts; findings index, overall risk, optional timeline/cleanup appendices).
  - `interfaces.go`: added `ReportDrafts`, `TimelineEntries`, `CleanupItems` to `VaultPayload`.
- **Vault (`backend/vault/`):**
  - `store.go`, `pentest.go`, `merge.go`, `reporting_test.go`: non-nil slice initialization, `DeleteEngagement` cascade cleanup, encrypted `.daeng` export/import round-trip (including screenshot bytes), and ID-based 3-way Vault merge & conflict resolution.
- **Exporters (`backend/report/`):**
  - `exporter.go`: `resolveNarrative` (`ReportDraft` overrides `ReportTemplate` per field), distinct `$ <command>` bars, `code` vs `prose` rendering (no `<pre>` or fences for prose), combined command/content + image support on any evidence type, deterministic SHA-256 provenance hashing (raw bytes for image-only, combined bytes when command/content coexist), `safeImageSrcAttr` (`template.HTMLAttr` after `ValidateAndNormalizeEvidenceImage` raster magic-byte verification and strict base64 re-encoding, avoiding `html/template` escaping `+` to `&#43;`), HTML5 print-to-PDF CSS, Markdown sibling `assets/<id>.<ext>` writer with traversal guard.
  - `docx.go`: OOXML DrawingML `<w:drawing>` inline image embedding (`word/media/imageN.<ext>`, `word/_rels/document.xml.rels`, `[Content_Types].xml`, aspect-ratio EMU clamping), `$ <command>` header boxes, Consolas code boxes vs normal body prose paragraphs, combined text + screenshot support, CWE/CVSS v3.1/v4.0/Verification/References, Findings Index & SLA table, dynamic Appendix numbering, deterministic ZIP timestamps.
  - `exporter_test.go`: deterministic `.docx` XML & embedded PNG verification, HTML5 XSS/SVG rejection, Markdown sibling asset export.
- **App Bindings (`app_reporting.go`, `app.go`, `app_reporting_test.go`):**
  - `GetReportDraft`, `SaveReportDraft`, `AutoDraftReportNarrative`, `EvaluateReportReadiness`
  - `PromoteEvidencesToFinding`, `PromoteEvidenceToFinding` (delegates), `AttachEvidencesToFinding`
  - `ListTimelineEntries`, `SaveTimelineEntry`, `DeleteTimelineEntry`
  - `ListCleanupItems`, `SaveCleanupItem`, `DeleteCleanupItem`
  - `CalculateCVSSv31`, `CalculateCVSSv40`
  - `SaveEvidence` canonicalizes image payloads on any evidence type, trims `Command`, sanitizes `CodeLanguage`, and mirrors `PinToTimeline: true` items into `TimelineEntries` (`tl-ev-<id>`); `DeleteEvidence` removes the auto-pinned timeline entry.
  - `SaveFinding` automatically records an `Auto: true` `TimelineEntry` when creating a new finding inside an engagement.
  - `resolveReportTemplateForRequest` auto-loads the saved `ReportDraft` (and its `TemplateID`) for `GenerateEvidenceReport` / `ExportEvidenceReportToFile`.
  - All bound methods work transparently over `F-49` Remote Daemon RPC (`TestApp_ReportingSuiteAndRemoteDaemonParity_F18_F30_F49`).
- **Frontend (`frontend/src/`):**
  - `types/pentest.ts`, `types/workspace.ts`, `types/shortcuts.ts` (`quick_capture_evidence` = `Ctrl+Shift+E`)
  - `utils/cvss.ts`, `utils/cvss.test.ts` (shared CVSS v3.1/v4.0, CWE/MITRE presets, `prepareImageFileForVault` WebP→PNG & 2400 px clamp)
  - `components/SaveSelectionModals.tsx`, `components/SaveSelectionModals.test.tsx` (`parseEvidenceSelection` shell prompt extractor, quick-capture `Code / Output` vs `Free Text (Prose)`, command, editable timestamp, ANSI strip, `[REDACTED]`, inline `Ctrl+V` screenshot + redactor, `Pin to Engagement Timeline`)
  - `components/ScreenshotRedactorModal.tsx` (HTML5 `<canvas>` flattened PNG redactor & callout highlighter)
  - `components/ReportStudioView.tsx`, `components/ReportStudioView.test.tsx` (Evidence-First 5-stage dockable workspace: `1 · EVIDENCE INBOX`, `2 · FINDINGS`, `3 · TIMELINE & CLEANUP`, `4 · OVERVIEW & NARRATIVE`, `5 · PREVIEW & EXPORT`; multi-select Finding builder & step reordering)
  - `components/EvidenceVaultModal.tsx` (re-exports `computeCvssV31` / `COMMON_MITRE_TECHNIQUES` + `Open Report Studio` button)
  - `App.tsx`, `styles.css` (wired `tabType: 'report-studio'`, Engagement menu, `Ctrl+K`, tokenized HUD CSS across all 13 themes)

## Security Notes

- **No `innerHTML`:** HTML5 preview renders strictly inside `<iframe sandbox="" srcDoc={...} />`.
- **No SVG/HTML uploads:** Magic-byte sniffing in Go rejects SVG, XML, HTML, and arbitrary binaries even if disguised with a PNG MIME hint; `safeImageSrcAttr` independently re-validates raster magic bytes and re-encodes strict base64 before emitting `template.HTMLAttr`.
- **Permanent redaction:** Redaction boxes are drawn onto an HTML5 `<canvas>` and exported as a flattened PNG before replacing the stored Vault image—original unredacted bytes are not kept in the updated record.
- **Encrypted at rest:** Screenshots, drafts, timeline entries, and cleanup items live inside the Argon2id + XChaCha20-Poly1305 encrypted Vault and `.daeng` exports.
