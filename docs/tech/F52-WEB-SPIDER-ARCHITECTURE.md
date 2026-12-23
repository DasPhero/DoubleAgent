# Technical Architecture — Web Spider & Wordlist Harvester (`F-52`)

- **Feature ID:** `F-52`
- **Decision Record:** [`ADR-0013`](../adr/ADR-0013-web-spider-harvester.md)
- **Dependencies Added:** None (pure Go stdlib + existing `golang.org/x/net/proxy` + `backend/apiclient` resolvers)

---

## 1. Package & File Map

| Layer | File | Responsibility |
| --- | --- | --- |
| Core (pure Go, zero `net/http` or crypto imports) | `backend/core/webspider.go` | Domain models (`WebSpiderScope`, `WebSpiderState`, `WebSpiderConfig`, `WebSpiderPage`, `WebSpiderWordStat`, `WebSpiderSecretFinding`, `WebSpiderHarvest`, `WebSpiderStatus`, `WebSpiderSnapshot`), `NormalizeWebSpiderConfig` (reusing `validateHTTPTargetURL` from `webrecon.go`), `RedactWebSpiderConfig`, `SpiderBaseDomain`, `IsURLInSpiderScope`, `IsCrawlablePageURL`, `CanonicalizeSpiderURL`, `ExtractHTMLArtifacts` (incl. comments, hidden inputs, secrets, internal URLs), `ExtractJSArtifacts` (incl. secrets, internal URLs), `ParseRobotsTxt`, `ParseSitemapXML`, `DeriveUsernamesFromEmails`, `BuildSpiderWordlistEntries` |
| Core Tests | `backend/core/webspider_test.go` | `TestWebSpiderConfigAndScope_F52`, `TestWebSpiderHTMLJSAndRobotsExtraction_F52`, `TestWebSpiderEmailToUsernameDerivationAndBuckets_F52`, `TestWebSpiderSecretsCommentsAndHiddenInputs_F52` |
| Engine | `backend/webspider/engine.go` | Concurrent pure-Go BFS crawler (`StartCrawl`, `PauseCrawl`, `ResumeCrawl`, `StopCrawl`, `StopAll`, `WaitCrawl`, `GetCrawl`, `ListCrawls`, `DeleteCrawl`), `robots.txt`/`sitemap.xml` seeding, JS bundle mining (`<= 60` files), `apiclient.ProxyTarget` routing (Direct/SOCKS5/HTTP), Go-only Vault secret/auth resolution, `1 MiB` response cap, `25,000` word cap, `15` stored crawls |
| Engine Tests | `backend/webspider/engine_test.go` | `TestWebSpiderEngine_MultiPageJSAndUsernameHarvest_F52`, `TestWebSpiderEngine_PauseResumeStop_F52` |
| App Bindings | `app_webspider.go`, `app.go` | Minimal bound surface on `App`, `SaveSpiderHarvestAsWordlist` delegating to `a.SaveWebReconWordlist` (`Source: "spider"`), shutdown hook (`webSpiderEngine.StopAll()`), automatic `F-49` Remote Daemon RPC & `EventHub` forwarding |
| App & Daemon Parity Test | `app_webspider_test.go` | `TestApp_WebSpiderLocalAndRemoteDaemonParity_F52_F49` |
| Frontend Types & UI | `frontend/src/types/webspider.ts`, `frontend/src/components/WebSpiderView.tsx` | Tactical HUD (`tabType: 'web-spider'`), 2-row control deck, `HEADERS & AUTH` drawer, 9-tab harvest/secrets/pages workspace (with 1-click per-row **Save as Evidence** on `SECRETS & NOTES`), Vault Wordlist Saver, `COPY LIST` / `EVIDENCE` / `WEB RECON` handoffs; 100% tokenized across all 13 Dark HUD themes (`docs/styleguide.md`), zero emojis, zero `innerHTML` |
| Frontend Wiring & Styles | `frontend/src/types/workspace.ts`, `frontend/src/App.tsx`, `frontend/src/styles.css` | Dockable `tabType: 'web-spider'`, `openWebSpiderTab`, **Recon & Exploit ▾** menu item (`CRAWL`), `Ctrl+K` Command Palette entry, `.webspider-*` CSS block (reusing shared `.webrecon-*` primitives) |
| Frontend Tests | `frontend/src/components/WebSpiderView.test.tsx` | Vitest suite verifying crawl start, `webspider:status` completion snapshot fetch, `USERNAMES` tab switch, `SaveSpiderHarvestAsWordlist` Vault save, Evidence callback, and Web Recon handoff |

---

## 2. Bound-Method Surface & Events

All methods are exported on `App` (`app_webspider.go`) and automatically exposed to headless **`F-49` Remote Daemon** clients via `remotedaemon.RPCDispatcher`:

- `StartWebSpiderCrawl(cfg core.WebSpiderConfig) (*core.WebSpiderStatus, error)`
- `PauseWebSpiderCrawl(crawlID string) (*core.WebSpiderStatus, error)`
- `ResumeWebSpiderCrawl(crawlID string) (*core.WebSpiderStatus, error)`
- `StopWebSpiderCrawl(crawlID string) (*core.WebSpiderStatus, error)`
- `GetWebSpiderCrawl(crawlID string) (*core.WebSpiderSnapshot, error)`
- `ListWebSpiderCrawls() []core.WebSpiderStatus`
- `DeleteWebSpiderCrawl(crawlID string) bool`
- `SaveSpiderHarvestAsWordlist(crawlID string, bucket string, name string, engagementID string, maxEntries int) (core.WebReconWordlistRecord, error)`

**Emitted Wails / EventHub events:**

- `webspider:page` (`{ crawlId, page: core.WebSpiderPage }`) — emitted per crawled page/JS resource
- `webspider:progress` (`core.WebSpiderStatus`) — emitted periodically (`250ms`) while crawling
- `webspider:status` (`core.WebSpiderStatus`) — emitted on state transitions (`pending`, `running`, `paused`, `completed`, `stopped`, `error`)

---

## 3. Security Boundary & Resource Bounds

1. **Golden Rule 2 (Go Security Boundary):** All HTTP requests, proxy dialing, `robots.txt`/`sitemap.xml`/JS fetches, and `{{SECRET:id}}`/Auth resolution happen strictly inside Go. `RedactWebSpiderConfig` removes sensitive secrets/headers before storing config snapshots.
2. **XSS Prevention:** All crawled page titles, URLs, paths, words, emails, parameters, and preview lines render exclusively as React text nodes and `<pre>` text content (zero `innerHTML` / `dangerouslySetInnerHTML`).
3. **Hard Scope & Resource Guards:** Strict `same-host` or `same-domain` enforcement prevents off-scope crawling; limits clamped to `MaxDepth 1..5`, `MaxPages 1..1000`, `Concurrency 1..32`, `DelayMs 0..5000`, `TimeoutSec 1..60`, `1 MiB` response cap, `60` JS bundles per crawl, `25,000` word entries, `15` retained crawls in memory, and `BuildSpiderWordlistEntries` capped at `WebReconMaxCustomVaultWords`.
4. **Vault Provenance Integration (`F-51`):** `SaveSpiderHarvestAsWordlist` persists directly into `CustomWordlists` with `Source: "spider"` and maps buckets to `F-51` categories (`paths`/`endpoints` → `subdir`, `words` → `custom`, `usernames`/`emails` → `usernames`, `params` → `params`, `subdomains` → `subdomain`).

---

## 4. Verification Commands

```bash
make test    # frontend build/lint/Vitest + go vet + go test ./... (incl. F-52 & F-49 daemon parity tests)
make build   # Linux + Windows desktop binaries + static doubleagent-daemon-linux-{amd64,arm64}
```
