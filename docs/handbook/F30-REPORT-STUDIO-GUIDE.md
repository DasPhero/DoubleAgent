# Report Studio Guide (`F-18`, `F-30`)

Report Studio is DoubleAgent's full-workspace tab for turning raw pentest evidence into polished, customer-ready deliverables with minimal friction.

## Opening Report Studio

- **Top bar:** `Engagement ▾ → Report Studio (Full Workspace)`
- **Command Palette (`Ctrl+K`):** search for `report`, `studio`, `screenshot`, `timeline`, `cleanup`, `cvss`, or `docx`
- **From Evidence Vault modal:** click **Open Report Studio** in the tab bar

## Workflow (5 Stages)

### 1 · Overview & Preflight Readiness

- **Preflight Readiness Audit:** continuously calculates a `0–100` score and lists actionable gaps:
  - **Errors (blocking hygiene):** un-reverted items in the **Cleanup Ledger**
  - **Warnings:** findings still in `Draft`, missing Description / Impact / Remediation / CVSS, unresolved `[TODO]` or `[AUTHOR NOTE` markers, findings without reportable proof attached, or missing Executive Summary / Scope
  - **Info:** reportable evidence not yet linked to a finding
- Click any issue row to jump straight to the matching item and fix it.
- **Auto-Draft Narrative:** click **Auto-Draft** to generate a deterministic, offline executive summary, business impact narrative, in-scope / out-of-scope split (from `Engagement.ScopeRanges`), and prioritized remediation roadmap straight from your findings—no external AI call required.
- Edit any field freely and click **Save Draft** to store it encrypted inside the Vault (included in `.daeng` exports and synced across vaults).

### 2 · Findings (Master-Detail Editor)

- Ordered **Critical → High → Medium → Low → Info** with severity badges, status, CVSS, and proof/screenshot counts.
- Supports **CVE**, **CWE** (with quick-pick presets), **MITRE ATT&CK** (with quick-pick presets), **Remediation Effort**, **Verification Step**, and newline-separated **References**.
- Toggle the interactive **CVSS calculator** between **CVSS v4.0** (11 base metrics, official FIRST.org MacroVector scorer) and **CVSS v3.1** (8 base metrics).
- **Paste (`Ctrl+V`) or drop screenshots** directly onto the finding editor to store them encrypted in the Vault and attach them immediately.

### 3 · Evidence & Screenshots

- Use the **Quick Screenshot Capture** bar at the top to paste (`Ctrl+V`), drag-and-drop, or browse PNG/JPEG/GIF/WebP screenshots.
- Click **Redact** to open the built-in canvas editor:
  - **Redact Box:** permanently masks passwords, tokens, or PII with solid black rectangles.
  - **Highlight:** draws crisp crimson callout boxes around proof (`whoami`, flags, admin panels).
  - Changes are **flattened into a clean PNG** before saving—hidden pixels beneath black boxes are permanently destroyed.
- Click **Promote to Finding** on any evidence card to create a linked reportable finding (and auto-log a Timeline entry) in one click.

### 4 · Timeline & Cleanup Ledger

- **Engagement Timeline:** new findings are logged automatically (`AUTO`). Add manual milestones (`RECON`, `ACCESS`, `PRIVESC`, `LATERAL`, `CLEANUP`, `NOTE`) in seconds.
- **Cleanup & State-Change Ledger:** record every uploaded file, created user, modified ACL/SPN, firewall rule, or listener with its **Revert Command**. Copy the command in one click, then click **Mark Reverted** when cleaned up (or **Accept** if intentionally left).

### 5 · Preview & Export

Choose any output format and click **Export** (or **Per-Host Batch** to write one file per target host plus `manifest.sha256`):

| Format | Notes |
| --- | --- |
| **Word (`.docx`)** | Editable customer deliverable with cover/document control, overall risk rating, severity matrix, findings index & SLA roadmap, per-host findings (CWE, CVSS v3.1/v4.0, verification step, references), **embedded screenshots** (`word/media/imageN.<ext>`), optional Timeline & Cleanup appendices, and SHA-256 provenance manifest. |
| **HTML5 / Print-to-PDF (`.html`)** | Self-contained single-file report with embedded screenshots and XSS-safe escaping. Includes `@media print` styling so opening in any browser and printing to PDF produces a crisp light-theme report. |
| **Markdown (`.md`)** | Deterministic GFM report; when saved to disk, screenshot assets are automatically written into sibling `assets/<id>.<ext>` files and linked with relative paths. |

All exports are **byte-for-byte deterministic** with SHA-256 digests and support full **`F-49` Remote Daemon** parity.
