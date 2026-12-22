# ADR-0012: Web Recon & Fuzzer View (`F-51`)

- **Status:** Accepted
- **Date:** 2026-12-20
- **Feature IDs:** `F-51` (Web Recon & Fuzzer View)

## Context

DoubleAgent already includes an API Tester & HTTP Repeater (`F-42`) with SOCKS5/SSH `-D`/Pivot proxy routing, Vault secret injection (`{{SECRET:id}}`), and engagement context (`F-36`), as well as a headless Remote Daemon (`F-49`). During web security assessments, operators frequently need structured, interactive active discovery that `F-42` intentionally excluded as a non-goal:

1. **Directory / path discovery (`subdir`)** with extension expansion and optional recursion.
2. **Subdomain enumeration (`subdomain`)** via DNS resolution with wildcard detection and custom resolver support (e.g., internal DNS / Active Directory DC).
3. **HTTP virtual host discovery (`vhost`)** (`Host: FUZZ.<domain>`) — critical on internal engagements and over SOCKS5/SSH pivots where DNS records do not exist.
4. **URL / query / header / body fuzzing (`fuzz`)** using a single `FUZZ` marker.

Key architectural constraints:
- **Zero new dependencies:** Must compile cleanly using Go stdlib (`net/http`, `net`, `crypto/tls`) plus existing `golang.org/x/net/proxy`, keeping `CGO_ENABLED=0` static cross-compilation intact.
- **Security Boundary (Golden Rule 2):** All network traffic, wordlist file reads, and Vault `{{SECRET:id}}` / Auth resolution stay strictly inside the Go process. Response previews returned to the WebView are hard-capped and rendered exclusively as plain text (never `innerHTML`).
- **Strictly user-triggered & active-only:** No background scanning and no third-party passive OSINT calls (e.g., external CT log services); scans execute only when explicitly started by the operator, with configurable concurrency, rate/delay throttling, and Engagement Lockout-Guard warnings (`F-40`).
- **Full `F-49` Remote Daemon Parity (Golden Rule 10):** All Web Recon methods are bound on `App` and automatically dispatched via `remotedaemon.RPCDispatcher`, while `webrecon:*` progress/finding/status events stream through `EventHub`. When attached to a remote daemon, scans and system wordlist discovery execute directly on the daemon host.

## Decision

1. **Pure-Go Core & Engine Split (`backend/core/webrecon.go` + `backend/webrecon/`):**
   - `backend/core/webrecon.go` defines all request/response/filter/calibration/wordlist/finding types, strict input validation & bounds clamping, extension & `FUZZ` template expansion, match/filter evaluation (`mc`/`fc`, `ms`/`fs`, `mw`/`fw`, `ml`/`fl`, `mr`/`fr`), Auto-Calibration baseline clustering (`-ac`), and deterministic `ffuf` / `curl` CLI command export. It imports no `net/http`, `net`, or crypto packages so it stays unit-testable in isolation.
   - `backend/webrecon/` implements the concurrent pure-Go scanning engine:
     - **Worker pool with Pause / Resume / Stop** via `context.Context` + pause gate, per-request timeout, optional token-bucket rate limit (`ratePerSec`) and per-worker delay (`delayMs`).
     - **Route & Secret Reuse:** Reuses `apiclient.ProxyTarget` / `RouteResolver`, `SecretResolver`, and `AuthLookup` patterns so Direct, SSH `-D`, Pivot SOCKS5, and saved `ProxyProfile` routes plus Vault `{{SECRET:id}}` and Bearer/Basic/Header auth work seamlessly without duplicating proxy/auth code.
     - **Auto-Calibration (`-ac`):**
       - For `subdir` / `vhost` / `fuzz`: sends 2–3 random canary probes before scanning; if canary responses cluster cleanly (consistent status + size/words/lines), records an auto-calibration signature and filters matching soft-404 / catch-all noise automatically (with live visibility of calibrated signatures and opt-out toggle).
       - For `subdomain` (DNS): resolves 2 random canary labels under `<domain>`; any IP/CNAME returned by canaries is recorded as a wildcard signature and automatically filtered from discovered subdomains.
     - **Recursive `subdir` Discovery:** Breadth-first queue of discovered directory prefixes up to configurable `recursionDepth` (bounded to `1..4`, with normalized path deduplication) when a discovered path returns a directory-like response (`200`, `301`/`302`/`307`/`308` redirecting to `path/`, or `403`).
     - **Wordlist Management:** Built-in curated compact starter wordlists (embedded Go slices for `subdir`, `api`, `subdomain`, `params`), automatic discovery of common system wordlist directories on the execution host (`/usr/share/seclists`, `/usr/share/wordlists`, `/opt/SecLists`, Windows `C:\wordlists`, etc.), custom file path selection, and inline pasted wordlist entries — read with line streaming and hard line/size safety caps.
     - **Bounded Response Snapshots:** Every HTTP hit captures status, content-length/size, word count, line count, content-type, redirect location, latency, response headers, and a capped plain-text preview (`<= 32 KiB`) for the right-hand Inspector, plus total findings cap (`<= 5000` per scan) to keep memory and WebView IPC predictable.

2. **Bound Surface (`app_webrecon.go`) & `F-49` Daemon Parity:**
   - Bound methods on `App`:
     - `ListWebReconWordlists() []core.WebReconWordlistInfo`
     - `BrowseWebReconWordlistFile() (string, error)` (local desktop file dialog; returns clear message in headless daemon mode where direct path input or auto-discovered remote paths are used)
     - `StartWebReconScan(cfg core.WebReconScanConfig) (*core.WebReconScanStatus, error)`
     - `PauseWebReconScan(scanID string) (*core.WebReconScanStatus, error)`
     - `ResumeWebReconScan(scanID string) (*core.WebReconScanStatus, error)`
     - `StopWebReconScan(scanID string) (*core.WebReconScanStatus, error)`
     - `GetWebReconScan(scanID string) (*core.WebReconScanSnapshot, error)`
     - `ListWebReconScans() []core.WebReconScanStatus`
     - `DeleteWebReconScan(scanID string) bool`
     - `ExportWebReconCommand(cfg core.WebReconScanConfig, format string) (string, error)` (`"ffuf"` | `"curl"`)
   - Live events emitted via `a.emit`: `webrecon:finding`, `webrecon:progress`, `webrecon:status`.
   - `App.shutdown()` stops all running Web Recon scans cleanly.

3. **Tactical HUD UI (`WebReconView.tsx`) & Integrations:**
   - Dockable workspace tab (`tabType: 'web-recon'`), reachable from **Recon & Exploit ▾** and `Ctrl+K`.
   - Fully tokenized across all 13 Dark HUD themes (`docs/styleguide.md`), zero emojis (`CyberIcon` only).
   - 1-click handoffs from any finding to **API Tester (`F-42`)**, **Evidence Vault (`F-18`)**, **Host Notes (`F-17`)**, and **Copy URL / Copy cURL / Copy ffuf**.

## Consequences

- Zero new Go or npm dependencies (`go.mod` and `package.json` unchanged).
- Works identically on Windows, Linux, and headless `F-49` Remote Daemons (`doubleagent-daemon-linux-{amd64,arm64}`).
- Clean separation between `backend/core` pure logic and `backend/webrecon` I/O enables fast, deterministic offline unit tests with `httptest` and mock DNS resolvers.
