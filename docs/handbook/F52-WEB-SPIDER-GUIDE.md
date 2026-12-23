# Web Spider & Wordlist Harvester Guide (`F-52`)

The **Web Spider & Wordlist Harvester** provides a built-in, pure-Go breadth-first crawler inside DoubleAgent that harvests target-specific wordlists (paths, JS API endpoints, page words, parameters, subdomains, emails, and derived username candidates) directly into your encrypted Engagement or Global Vault wordlists (`F-51`).

> **Authorized testing only:** Crawls are strictly operator-triggered and hard-bounded by scope (`Same Host Only` or `Same Root Domain`), depth, page count, and per-response size caps. There is no background crawling.

---

## Opening the View

- Top navigation: **Recon & Exploit ▾ → Web Spider & Wordlist Harvester** (badge: `CRAWL`)
- Command Palette (`Ctrl+K`): search `spider`, `crawl`, `crawler`, `wordlist`, `harvester`, `cewl`, `username`, or `email`

If an **Engagement (`F-36`)** is active with a target IP or default domain, click **`TARGET`** in the control bar to populate `START URL` in one click.

---

## Crawl Controls & Scope Guards

- **`START URL`:** Entry point URL (`http://` or `https://`). Supports `{{VAR}}` / `{{SECRET:id}}` templates resolved strictly inside Go.
- **`CRAWL SCOPE`:**
  - **`Same Host Only` (`same-host`):** Fetches only URLs whose hostname matches the `START URL` host exactly.
  - **`Same Root Domain` (`same-domain`):** Allows crawling subdomains sharing the same root domain (non-IP hosts only). Out-of-scope URLs are never fetched.
- **`OUTBOUND ROUTE`:** Routes crawl requests through `Direct (No Proxy)`, SSH `-D` dynamic forwards, Ligolo/Chisel SOCKS5 tunnels, or saved `ProxyProfile` routes.
- **Limits (Row 2):**
  - **`DEPTH`** (`1–5`, default `2`): Maximum BFS link depth.
  - **`MAX PAGES`** (`1–1000`, default `100`): Maximum pages fetched per crawl.
  - **`THREADS`** (`1–32`, default `8`): Concurrent HTTP workers.
  - **`MIN WORD`** (`2–32`, default `4`): Minimum word length for CeWL-style page word harvesting (max word length `32`).
- **Extractor & TLS Toggles (Row 2):**
  - **`PARSE JS`:** Fetches and mines up to `60` same-scope JavaScript bundles for relative paths, API endpoints, query parameters, and email addresses.
  - **`ROBOTS / SITEMAP`:** Seeds the crawl queue from `/robots.txt` and `/sitemap.xml`.
  - **`DERIVE USERS`:** Converts discovered emails (stripping `+tag` aliases) into enterprise username candidates (`local`, `first.last`, `flast`, `f.last`, `firstlast`, `first`, `last`).
  - **`SKIP TLS`:** Ignores self-signed or expired HTTPS certificates.
- **`HEADERS & AUTH`:** Expands inline custom headers and authentication (`None`, `Bearer Token`, `Basic Auth`, `Custom Header`). Secrets and `{{SECRET:id}}` references are resolved exclusively in the Go process and redacted from stored snapshots.
- **Live Controls:** **`START CRAWL`**, **`PAUSE` / `RESUME`**, and **`STOP`**, plus live header telemetry chips (`PAGES`, `PATHS`, `USERS`).

Non-HTML binary, media, font, archive, and stylesheet assets (`.png`, `.jpg`, `.woff2`, `.pdf`, `.zip`, `.css`, `.map`, etc.) are automatically skipped.

---

## Harvest Buckets & Direct Vault Persistence

Inspect harvested data live across 9 tabs in the left pane (searchable plain-text view, never rendered as HTML):

| Tab | Target `F-51` Category | Contents |
| --- | --- | --- |
| **`PATHS`** | `subdir` | Crawled paths, `robots.txt` entries, and JS endpoints (leading `/` trimmed when saved) |
| **`SECRETS & NOTES`** | `custom` | Suspected leaked keys/tokens (AWS, GitHub, GitLab, JWT, Private Key headers, Slack/API keys, JS secret assignments), HTML comments, hidden `<input type="hidden">` fields, and non-self internal URLs — each row has a 1-click **Save as Evidence (`F-18`)** button |
| **`WORDS`** | `custom` | Frequency-sorted visible page words (CeWL-style) |
| **`USERNAMES`** | `usernames` | Username candidates derived from discovered email addresses |
| **`EMAILS`** | `usernames` | Deduplicated email addresses from HTML, `mailto:` links, and JS bundles |
| **`PARAMS`** | `params` | HTML form input/select/textarea names and URL/JS query parameter keys |
| **`SUBDOMAINS`** | `subdomain` | Hostnames discovered under the target root domain |
| **`JS API`** | `subdir` | Relative paths and API endpoints mined from JavaScript bundles |
| **`PAGES`** | — | Crawled URL metadata (`statusCode`, `depth`, `sizeBytes`, `title`, `linksFound`, `durationMs`) |

In the right **`SAVE TO ENGAGEMENT WORDLISTS`** pane:

1. Select a **`HARVEST BUCKET`**, edit **`WORDLIST NAME`** (pre-filled as `<host> — <bucket>`), and optionally cap **`MAX ENTRIES`**.
2. Toggle **`VAULT SCOPE`** between **`ENGAGEMENT`** (attached to the active Engagement and included in `.daeng` exports & 3-way Vault sync) and **`GLOBAL`**.
3. Click **`SAVE TO VAULT`** — the list is persisted with `source: "spider"` and appears immediately under **Web Recon & Fuzzer → `CUSTOM`** with the `SPIDER` tag.
4. Click **`COPY LIST`** to copy the active bucket to the clipboard, **`EVIDENCE`** to save a Markdown summary to the **Evidence Vault (`F-18`)**, or **`WEB RECON`** in the header to jump straight into fuzzing with your saved list.

---

## Remote Daemon Mode (`F-49`)

When attached to a headless **`doubleagent-daemon`** on a remote Linux host:

- All HTTP fetches, `robots.txt`/`sitemap.xml` seeding, JS bundle downloads, and proxy/pivot traffic originate directly from the remote daemon host.
- Live `webspider:page`, `webspider:progress`, and `webspider:status` events stream over `EventHub` to your local desktop HUD.
- Saved wordlists remain encrypted in your Vault inside the Go process.
