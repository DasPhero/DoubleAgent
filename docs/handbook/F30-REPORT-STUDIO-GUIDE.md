# Report Studio Guide (`F-18`, `F-30`)

Report Studio is DoubleAgent's full-workspace tab for turning raw pentest evidence into polished, customer-ready deliverables with minimal friction.

## Opening Report Studio & Quick Capture

- **Quick Capture anywhere (`Ctrl+Shift+E`):** opens the slim evidence capture modal even without selecting terminal text. Paste a `Ctrl+V` screenshot, type a command/observation, adjust the timestamp, redact sensitive text or pixels, and hit Save.
- **Terminal right-click (`Save as Evidence`):** auto-fills the selected text, session host, timestamp, and extracts shell commands from Kali (`└─$` / `┌──(kali㉿kali)-[~]`), Parrot (`└──╼ $`), Starship/Powerlevel10k (`╰─❯`), Oh My Zsh (`➜`), macOS zsh, BlackArch/RHEL, Fish, virtualenv, PowerShell/Evil-WinRM, CMD, and pentest REPL prompts (`msf6`, `meterpreter`, `smb:`, Ligolo) into the **Command** field (ANSI-color safe).
- **Evidence Inbox host filter (`Engagement-wide (All Hosts)`):** defaults to showing every host in the active engagement plus hostless items, each tagged with its host badge (`label (address)`) or `No Host`, while **No Host Assigned** isolates hostless items only.
- **Engagement counts & orphaned items:** the **Engagement** dropdown in Report Studio displays finding/evidence counts per scope (including **Global / No Engagement**). Items captured without an engagement (or left behind by older deleted engagements, marked **`ORPHANED`**) appear under **Global / No Engagement** where you can reassign or delete them; deleting an engagement cascade-cleans its findings, evidence, drafts, timeline, and cleanup items while detaching hosts. Deleting a host also removes its stale port findings, topology edges, and layout positions.
- **Screenshot Redactor:** renders in a dedicated top-layer portal inside `.app-shell` so it always inherits the active HUD theme (e.g., Crimson, Teal, Neon) above capture/edit dialogs; pressing `Escape` or **Cancel** closes only the redactor without discarding your evidence form.
- **Top bar:** `Engagement ▾ → Quick Capture Evidence` or `Engagement ▾ → Report Studio (Evidence, Findings & Reports)` (replaces the former standalone Evidence Vault modal).
- **From Engagement Hub:** click **Open Report Studio (Findings & Evidence)**.

## Evidence-First Workflow (5 Stages)

Collect raw proofs quickly while testing; promote and write Findings afterward.

### 1 · Evidence Inbox & Quick Capture

- **Unified capture bar:** log a **Title**, optional **Command**, switch between **Code / Output** (with language tag `bash`, `powershell`, `http`, `sql`, `json`, `python`, or `raw`) and **Free Text** (rendered as normal paragraphs in reports, never code boxes), edit the **Captured Timestamp**, toggle **In Report** / **Pin Timeline**, and optionally paste (`Ctrl+V`), drop, or attach a PNG/JPEG/GIF/WebP **screenshot in the same item**.
- **Two-way redaction:** highlight sensitive text and click **Redact Text** (`[REDACTED]`), or click **Redact Image** to permanently flatten black boxes and crimson highlights into a clean PNG.
- **Inbox-Zero filters:** `ALL`, `INBOX` (unlinked), `LINKED`, `CODE`, `FREE TEXT`, `SCREENSHOTS`, `INTERNAL`.
- **Multi-Select Finding Builder:** check 1 or more evidence cards (or click **Select All Inbox**) to reveal the bulk bar:
  - **Build Finding from Selected:** creates one Finding referencing all selected items in order, merges distinct target hosts into `AffectedHosts`, picks the highest severity hint, and jumps straight to Stage 2.
  - **+ Attach:** attaches selected items directly to an existing Finding.
- Single items also have **Promote to Finding**, **Copy**, **Edit** (opens a dedicated **Edit Evidence Item** modal over your current scroll position with full field, format, timestamp, and screenshot controls), **Redact**, **In Report / Internal**, and **Delete**.

### 2 · Findings (Master-Detail Editor & Steps-to-Reproduce)

- Ordered **Critical → High → Medium → Low → Info** with severity badges, status, CVSS, and proof counts.
- Supports **CVE**, **CWE** (presets), **MITRE ATT&CK** (presets), **Remediation Effort**, **Verification Step**, and newline-separated **References**.
- Toggle the interactive **CVSS calculator** between **CVSS v4.0** (11 base metrics, official FIRST.org MacroVector scorer) and **CVSS v3.1** (8 base metrics).
- **Attached Proof & Steps to Reproduce:** reorder attached evidences with **Move Up / Down** (`#1`, `#2`, `#3`...)—exported Markdown, HTML5, and `.docx` reports preserve this exact order! Unlinked Inbox proofs appear first in the **Attach Vault Proof...** dropdown.
- **Paste (`Ctrl+V`) or drop screenshots** directly onto the finding editor to store them encrypted in the Vault and attach them immediately.

### 3 · Timeline & Cleanup Ledger

- **Engagement Timeline:** new findings and pinned evidence captures are logged automatically (`AUTO`). Toggle **Include Evidence Captures** to view unpinned evidence inline chronologically and click **Pin** to persist any entry into exported report timelines.
- **Cleanup & State-Change Ledger:** record every uploaded file, created user, modified ACL/SPN, firewall rule, or listener with its **Revert Command**. Copy the command in one click, then click **Mark Reverted** when cleaned up (or **Accept** if intentionally left).

### 4 · Overview & Preflight Readiness

- **Preflight Readiness Audit:** continuously calculates a `0–100` score and lists actionable gaps (blocking errors for open cleanup items; warnings for draft/incomplete findings, missing evidence, unresolved `[TODO]`/`[AUTHOR NOTE` markers, or missing narrative; info for unlinked inbox items). Click any row to jump directly to it.
- **Auto-Draft Narrative:** click **Auto-Draft** once your findings are assembled to generate a deterministic, offline executive summary, business impact narrative, in-scope / out-of-scope split, and prioritized remediation roadmap.
- **Report Branding (Logo & Colors):** upload or drop a PNG/JPEG/GIF/WebP logo (via the native OS file picker in desktop mode to keep the WebView stable and validate magic bytes / 8 MiB limit in Go) and choose **Primary Color** (headings & table headers) and **Accent Color** (borders, rails, links) with 1-click presets (`Corporate Navy`, `Crimson Red`, `Emerald Sec`, `Royal Indigo`, `Slate Minimal`). Empty transparent padding around PNG logos is trimmed automatically and losslessly so square/padded wordmarks appear crisp and prominent above the report title across Word (`.docx`, up to `3.8" × 1.6"`), HTML5/Print-to-PDF (up to `440 × 120 px`), and Markdown (`assets/report-logo.<ext>`). All built-in templates and auto-drafts use clean ASCII hyphens (`-`) with zero em-dashes.
- Edit any field freely and click **Save Draft** to store it encrypted inside the Vault (`.daeng` compatible).

### 5 · Preview & Export

Choose any output format and click **Export** (or **Per-Host Batch** to write one file per target host plus `manifest.sha256`):

| Format | Notes |
| --- | --- |
| **Word (`.docx`)** | Editable customer deliverable with cover/document control, overall risk rating, severity matrix, findings index & SLA roadmap, per-host findings (CWE, CVSS v3.1/v4.0, verification step, references), **embedded screenshots** (`word/media/imageN.<ext>`), optional Timeline & Cleanup appendices, and SHA-256 provenance manifest. |
| **HTML5 / Print-to-PDF (`.html`)** | Self-contained single-file report with embedded screenshots and XSS-safe escaping. Includes `@media print` styling so opening in any browser and printing to PDF produces a crisp light-theme report. |
| **Markdown (`.md`)** | Deterministic GFM report; when saved to disk, screenshot assets are automatically written into sibling `assets/<id>.<ext>` files and linked with relative paths. |

All exports are **byte-for-byte deterministic** with SHA-256 digests and support full **`F-49` Remote Daemon** parity.
