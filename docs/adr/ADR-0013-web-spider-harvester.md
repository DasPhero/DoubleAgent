# ADR-0013: Web Spider & Wordlist Harvester (`F-52`)

- **Status:** Accepted
- **Date:** 2026-12-22
- **Feature IDs:** `F-52` (Web Spider & Wordlist Harvester View)

## Context

In `F-51` (`ADR-0012`), DoubleAgent gained a pure-Go Web Recon & Fuzzer engine backed by Vault-persisted Engagement/Global custom wordlists (`core.WebReconWordlistRecord`, carrying `Source: "manual" | "spider" | "import"` and `Category: "subdir" | "subdomain" | "vhost" | "params" | "usernames" | "custom"`). During authorized web and internal assessments, operators routinely need to crawl an application to build target-specific wordlists (paths, JS API endpoints, CeWL-style page words, form/query parameters, subdomains, emails, and username candidates for user enumeration) without leaving the app or running external scripts over pivots.

## Decision

1. **Pure-Go Core & Engine Split (`backend/core/webspider.go` + `backend/webspider/`):**
   - Zero new Go or npm dependencies; pure stdlib HTML/JS/robots/sitemap parsing in `backend/core/webspider.go` (no `net/http` or crypto imports).
   - Concurrent BFS crawler in `backend/webspider/engine.go` with `Pause` / `Resume` / `Stop`, `apiclient.ProxyTarget` routing (Direct, SSH `-D`, Pivot, ProxyProfile), and Vault `{{SECRET:id}}`/Auth resolution strictly inside the Go process (Golden Rule 2).
2. **Strict Scope & Resource Guards:**
   - Strictly operator-triggered (no background crawling).
   - Hard scope enforcement (`same-host` exact hostname match, or `same-domain` apex match for non-IP hosts); out-of-scope links are never fetched.
   - Bounded limits: `MaxDepth` (`1..5`, default `2`), `MaxPages` (`1..1000`, default `100`), `Concurrency` (`1..32`, default `8`), `DelayMs` (`0..5000`), `TimeoutSec` (`1..60`), `1 MiB` per-response read cap, max `60` JS bundles per crawl, max `25,000` word frequency entries, and `15` retained crawls.
   - Skips non-HTML binary/media/font/CSS assets.
3. **Wordlist Harvesting & Direct `F-51` Integration:**
   - Seven harvest buckets: `paths`, `endpoints`, `words` (frequency-sorted), `usernames` (auto-derived from discovered emails), `emails`, `params`, and `subdomains`.
   - `SaveSpiderHarvestAsWordlist` persists any bucket directly into the encrypted Vault (`CustomWordlists`) with `Source: "spider"` and the matching `F-51` category, so it appears immediately inside **Web Recon & Fuzzer → `CUSTOM`** with the `· SPIDER` marker, survives restarts, syncs via 3-way Vault merge, and exports in `.daeng` packages.
4. **Full `F-49` Remote Daemon Parity:**
   - All bound methods live on `App` (`app_webspider.go`) and emit `webspider:page`, `webspider:progress`, and `webspider:status` through `EventHub`.

## Consequences

- Zero new Go or npm dependencies (`go.mod` and `package.json` unchanged).
- Desktop binaries (Windows/Linux) and static `doubleagent-daemon-linux-{amd64,arm64}` builds stay pure Go (`CGO_ENABLED=0` for daemons).
- Harvested wordlists and target HTML stay strictly inside Go until explicitly summarized as plain text in React (zero `innerHTML`).
