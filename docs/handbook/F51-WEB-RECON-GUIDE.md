# Web Recon & Fuzzer Guide (`F-51`)

The **Web Recon & Fuzzer View** provides a built-in, pure-Go active web discovery engine inside DoubleAgent with full proxy/pivot routing (`Direct`, SSH `-D`, Ligolo/Chisel SOCKS5, saved `ProxyProfile`), Vault secret resolution, and transparent **`F-49` Remote Daemon** execution.

> **Authorized testing only:** Scans are strictly operator-triggered and active-only (no background scanning, no third-party passive OSINT queries).

---

## Opening the View

- Top navigation: **Recon & Exploit ▾ → Web Recon & Fuzzer (Subdir/DNS/VHost)**
- Command Palette (`Ctrl+K`): search `web recon`, `fuzzer`, `ffuf`, `subdir`, `subdomain`, or `vhost`

If an **Engagement (`F-36`)** is active with a target IP or default domain, click **`TARGET`** in the control bar to populate the current mode's target fields in one click.

---

## Modes

### 1. `SUBDIR` — Directories & Files
Discovers hidden paths, admin panels, backups, and API routes under a target base URL (`https://target.local`).
- **Auto-Calibration (`AUTO-CALIBRATE`, default ON):** Sends two variable-length canary probes before scanning to automatically fingerprint and suppress both static soft-404 pages and reflected-path soft-404s (`"Not found: /<path>"`).
- **Extensions (`EXTENSIONS (OPTIONAL)`):** Open **OPTIONS & FILTERS** and supply comma-separated extensions (empty by default; e.g., `.php,.bak,.json,.txt`). Words that already contain a file extension or end in `/` are not double-extended.
- **Recursion (`RECURSE · DEPTH N`):** Breadth-first discovery into matched directory-like endpoints (`301`/`302`/`307`/`308` redirecting to `path/`, or extension-less `200`/`403`) up to configurable depth (`1–4`).

### 2. `SUBDOMAIN` — DNS Enumeration
Resolves candidate labels (`<word>.<domain>`) using pure-Go `A`, `AAAA`, and `CNAME` lookups.
- **Custom DNS Resolver:** Optionally specify an internal DNS server or Active Directory domain controller (e.g., `10.10.10.5` or `10.10.10.5:53`). Leave empty to use the execution host's system resolver.
- **Wildcard DNS Detection (`AUTO-CAL`):** Resolves random canary subdomains before scanning and filters any candidate whose resolved records match only the wildcard catch-all IP/CNAME.
- **1-Click Pivot:** Click **`DIRS`** on any discovered subdomain row (or **`SCAN DIRS`** in the Inspector) to pivot directly into `SUBDIR` mode targeting `https://<subdomain>`.

### 3. `VHOST` — HTTP Virtual Host Fuzzing
Sends HTTP/S requests to a target **Endpoint URL** (e.g., `https://10.10.10.15`) while fuzzing `Host: <word>.<domain>`.
- Works transparently over **SSH `-D` tunnels, Pivots, and SOCKS5 proxies**, even when no internal DNS entries exist.
- **Auto-Calibration** automatically baselines the default virtual host response and surfaces only distinct virtual hosts.

### 4. `URL / FUZZ` — Single-Marker Fuzzing
Replaces the **`FUZZ`** marker anywhere in:
- Target URL path or query string (e.g., `https://target.local/api/users?FUZZ=1` or `https://target.local/api/v1/FUZZ/profile`)
- Custom HTTP headers (`OPTIONS & FILTERS → + HEADER`, e.g., `X-Role: FUZZ`)
- Request body (`{"role":"FUZZ"}` with `POST`/`PUT`/`PATCH`)

Supports Vault secret injection (`{{SECRET:id}}`) and Bearer/Basic/Header authentication — secrets are resolved strictly inside the Go process and redacted from snapshots and CLI exports.

---

## Wordlists

Switch between four wordlist sources directly in the control bar:
1. **`STARTER` (Built-in):** Four curated, offline-ready starter lists (`Common Web Paths & Files`, `REST / GraphQL / Cloud API`, `Common Subdomains & VHosts`, `Common URL / JSON / Header Params`).
2. **`FILE / SECLISTS`:** Auto-discovers system wordlists on the execution host (`/usr/share/seclists`, `/usr/share/wordlists`, `/opt/SecLists`, `~/wordlists`, `C:\wordlists`, etc.), or browse/enter any file path manually. Click the refresh icon to rescan.
3. **`CUSTOM`:** Paste one payload per line (blank lines and `#` comments are ignored).
4. **`ENG CREDS` (`F-36`):** Uses the active **Engagement Credential Pool** directly inside the Go process without exposing secrets to the WebView UI:
   - **`Usernames`:** Deduplicated usernames from the active engagement.
   - **`Passwords` (Go-only, masked):** Deduplicated secrets resolved strictly in Go memory; findings display `[Vault: <label>]` and redact echoed secrets in URLs, headers, redirects, and body previews.
   - **`User:Pass` (Go-only, masked):** Deduplicated `username:secret` pairs displayed as `<user>:*** [Vault: <label>]`.
   - Automatically triggers the **Lockout Guard (`F-40`)** badge and scan notice whenever the selected credential count meets or exceeds the engagement's `MaxAttemptsPerUser` limit. File extensions and directory recursion are automatically disabled for secret payloads.

---

## Filtering, Controls & Handoffs

- **Live Control:** **`START SCAN`**, **`PAUSE` / `RESUME`**, and **`STOP`**, with live `REQ/S`, progress bar, and detected Auto-Calibration rules.
- **OPSEC Throttling:** Configure `THREADS` (`1–100`), `RATE / SEC` (`0 = max`), `DELAY (MS)`, and `TIMEOUT (SEC)` under **OPTIONS & FILTERS**. Engagement lockout policies (`F-40`) trigger a visible warning when fuzzing/authenticated scans exceed the threshold.
- **Quick Row Filters:** Click **`-FS`** or **`-FC`** on any noisy finding row to hide all responses with that exact byte size or HTTP status immediately and add it to the filter bar for subsequent scans. Click **`RESET HIDE`** to restore hidden rows.
- **Inspector & Handoffs:** Click any finding row to inspect its plain-text response preview (capped at 32 KiB, never rendered as HTML), canonical response headers, or DNS records/metadata, then:
  - **`API TESTER`:** Opens the hit in **API Tester & HTTP Repeater (`F-42`)** preserving method, URL, `Host` header, custom headers, auth, route, and TLS setting.
  - **`EVIDENCE` / `EXPORT ALL`:** Saves the individual finding or full Markdown summary table to the **Evidence Vault (`F-18`)**.
  - **`NOTES`:** Saves the finding as a Markdown note (`F-17`).
  - **`FFUF` / `CURL` / `DIG`:** Copies a reproducible, secret-redacted CLI command to the clipboard.

---

## Remote Daemon Mode (`F-49`)

When attached to a headless **`doubleagent-daemon`** on a remote Linux host:
- All HTTP, SOCKS5, and DNS scan traffic originates directly from the remote daemon host.
- `FILE / SECLISTS` auto-discovers SecLists and wordlists installed on the **remote** host (enter a remote path manually or pick from the discovered dropdown; native OS file dialogs are disabled in headless mode).
- Live findings, progress, and calibration telemetry stream transparently to your local desktop HUD.
