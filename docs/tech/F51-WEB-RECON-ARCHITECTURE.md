# Technical Architecture — Web Recon & Fuzzer (`F-51`)

- **Feature ID:** `F-51`
- **Decision Record:** [`ADR-0012`](../adr/ADR-0012-web-recon-fuzzer.md)
- **Dependencies Added:** None (pure Go stdlib + existing `golang.org/x/net/proxy` + `backend/apiclient` resolvers)

---

## 1. Package & File Map

| Layer | File | Responsibility |
| --- | --- | --- |
| Core (pure Go, zero network/crypto imports) | `backend/core/webrecon.go` | Domain models (`WebReconScanConfig`, `WebReconFinding`, `WebReconScanStatus`, `WebReconCalibrationRule`, `WebReconFilter`, `WebReconWordlistInfo`, `WebReconVaultCredSummary`, `WebReconCredCandidate`), strict config normalization/clamping, IP-rejection in `NormalizeDomainHost`, Engagement Credential Pool projection & summary (`F-36`), subdir extension expansion, ffuf-style filter compiler, static + reflected-input HTTP & wildcard DNS auto-calibration, secret redaction, deterministic `ffuf`/`curl`/`dig` export |
| Core Tests | `backend/core/webrecon_test.go` | Unit tests for validation, clamping, extension expansion, filters, static & reflected soft-404 calibration, DNS wildcard calibration, Engagement Credential Pool projection/masking (`F-36`), and secret redaction |
| Engine — Wordlists | `backend/webrecon/wordlists.go` | 4 embedded starter wordlists, bounded OS wordlist auto-discovery (Linux/macOS/Windows), streaming deduplicated file reader (`<= 250,000` entries) |
| Engine — Runner | `backend/webrecon/engine.go` | Concurrent worker pool with `Pause`/`Resume`/`Stop`, token-bucket rate limiter & delay, SOCKS5/HTTP proxy transport reuse (`apiclient.ProxyTarget`), Vault secret/auth & `ResolveVaultCreds` resolution with full response/header/URL secret echo redaction, HTTP/DNS auto-calibration, BFS recursive `subdir` queue (`depth 1..4`, disabled on secret payloads), custom DNS resolver, capped plain-text body previews (`<= 32 KiB`), bounded findings (`<= 5,000`) |
| Engine Tests | `backend/webrecon/engine_test.go` | Offline `httptest.NewServer` & mock DNS tests covering reflected soft-404 + recursion, DNS wildcards + custom resolver, VHost calibration, Fuzz + Vault secret redaction, `vault-creds` secret masking + echo redaction + lockout warning, Pause/Resume/Stop, and system wordlist discovery |
| App Bindings | `app_webrecon.go`, `app.go` | Minimal bound surface on `App`, `GetWebReconVaultCredSummary` + Go-only `buildWebReconVaultCredsResolver`, shutdown cleanup (`webReconEngine.StopAll()`), automatic `F-49` Remote Daemon RPC & `EventHub` forwarding |
| App & Daemon Parity Tests | `app_webrecon_test.go` | Local workflow test (`TestApp_WebReconLocalScanAndExport_F51`), TLS 1.3 `F-49` Remote Daemon RPC + EventHub parity test (`TestApp_WebReconRemoteDaemonParity_F51_F49`), and `TestApp_WebReconVaultCredsAndDaemonParity_F51_F36_F49` |
| Frontend Types & UI | `frontend/src/types/webrecon.ts`, `frontend/src/components/WebReconView.tsx`, `frontend/src/components/WebReconInspector.tsx` | 4-mode tactical HUD (`SUBDIR`, `SUBDOMAIN`, `VHOST`, `URL / FUZZ`), tokenized across all 13 Dark HUD themes (`docs/styleguide.md`), zero emojis, zero `innerHTML` |
| Frontend Wiring & Styles | `frontend/src/types/workspace.ts`, `frontend/src/App.tsx`, `frontend/src/styles.css` | Dockable `tabType: 'web-recon'` tab, Recon & Exploit dropdown, `Ctrl+K` Command Palette, Engagement target pass-through, API Tester / Evidence / Notes handoffs, `.webrecon-*` CSS block |
| Frontend Tests | `frontend/src/components/WebReconView.test.tsx` | Vitest suite verifying scan execution, live event ingestion, plain-text XSS safety, 1-click `-FS` filter, mode switching, CLI export, and API Tester / Evidence / Notes callbacks |

---

## 2. Bound-Method Surface & Events

All methods are exported on `App` (`app_webrecon.go`) and automatically exposed to headless **`F-49` Remote Daemon** clients via `remotedaemon.RPCDispatcher`:

- `ListWebReconWordlists() []core.WebReconWordlistInfo`
- `GetWebReconVaultCredSummary(engagementID string) core.WebReconVaultCredSummary` (non-secret counts + lockout policy only; zero plaintext secrets cross IPC)
- `BrowseWebReconWordlistFile() (string, error)` (desktop OS file picker; returns explicit Remote Daemon guidance on headless `UIHost`)
- `StartWebReconScan(cfg core.WebReconScanConfig) (*core.WebReconScanStatus, error)`
- `PauseWebReconScan(scanID string) (*core.WebReconScanStatus, error)`
- `ResumeWebReconScan(scanID string) (*core.WebReconScanStatus, error)`
- `StopWebReconScan(scanID string) (*core.WebReconScanStatus, error)`
- `GetWebReconScan(scanID string) (*core.WebReconScanSnapshot, error)`
- `ListWebReconScans() []core.WebReconScanStatus`
- `DeleteWebReconScan(scanID string) bool`
- `ExportWebReconCommand(cfg core.WebReconScanConfig, format string) (string, error)`

**Emitted Wails / EventHub events:**
- `webrecon:finding` (`core.WebReconFinding`) — emitted per matched hit
- `webrecon:progress` (`core.WebReconScanStatus`) — emitted every `250ms` while active
- `webrecon:status` (`core.WebReconScanStatus`) — emitted on state transitions (`calibrating`, `running`, `paused`, `completed`, `stopped`, `error`)

---

## 3. Security Boundary & Hardening

1. **Golden Rule 2 (Go Security Boundary):** All sockets, DNS lookups, wordlist reads, `{{SECRET:id}}`/Vault Auth resolutions, and `vault-creds` Engagement Credential Pool payloads (`F-36`) occur strictly inside Go. `GetWebReconVaultCredSummary` exposes only non-secret counts/lockout limits; secret findings replace payloads with `[Vault: <label>]` / `<user>:*** [Vault: <label>]` and redact echoed secrets across `Target`, `HostHeader`, `RedirectLocation`, `Headers`, `RawHeaders`, and `BodyPreview`. `RedactWebReconConfig` strips inline tokens, passwords, and sensitive header values (`Authorization`, `Cookie`, `X-API-Key`) before persisting scan snapshots or exporting CLI commands (`<engagement-vault-creds:<mode>>`).
2. **XSS Prevention:** Response previews are checked for binary content, hard-capped at `32 KiB`, and rendered exclusively inside React `<pre>` text nodes (never `innerHTML`).
3. **Resource Bounds:** Concurrency clamped to `1..100`, timeout `1..60s`, recursion depth `1..4` (max 128 queued directories per scan), wordlist entries capped at `250,000`, per-probe body read capped at `512 KiB`, findings per scan capped at `5,000`, and retained scans pruned to `20`.
4. **OPSEC Guard (`F-40`):** Scans are strictly user-triggered with no external OSINT calls; engagement lockout thresholds emit a visible warning when exceeded on fuzz/authenticated scans.

---

## 4. Verification Commands

```bash
make test    # frontend build/lint/Vitest + go vet + go test ./... (incl. F-51 & F-49 daemon parity tests)
make build   # Linux + Windows desktop binaries + static doubleagent-daemon-linux-{amd64,arm64}
```
