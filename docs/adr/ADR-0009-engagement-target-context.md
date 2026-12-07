# ADR-0009: Engagement Modes (Single Target vs. Multi-Target), Structured Scope Ranges & Local-Shell Target Context

- **Status:** Accepted
- **Date:** 2026-12-07
- **Feature IDs:** `F-15`, `F-16`, `F-17`, `F-18`, `F-19`, `F-36`

## Context

In practical pentesting workflows, operators run most reconnaissance and exploitation commands (`nmap`, `nxc`, `impacket`, `ldapsearch`, ping sweeps) from a **local workstation shell** (or an attached `F-46` Remote Companion Agent shell) against remote targets that do not yet have an SSH session.

Previously:
- `activeHostId` was derived solely from the active SSH pane/tab (`activePane?.hostId || activeTab?.hostId`), causing local shells to fall back to Global for Scratchpad notes, `NotesView`, and Terminal Selection Quick-Save (Notes / Credentials / Evidence / Findings).
- `GetSnippetContext` hardcoded `IP = "127.0.0.1"` for local shells, causing `{{IP}}`/`{{HOST}}` templates to resolve to loopback instead of the target IP.
- `Engagement.Scope` was unstructured free text with no first-class distinction between single-target engagements (e.g., standalone boxes) and multi-target engagements with selectable IP ranges/CIDRs.

## Decision

1. **Unified Engagement Model with Two Modes (`mode: "single" | "multi"`):**
   - Extend `core.Engagement` backwards-compatibly with `Mode`, `PrimaryHostID`, `DefaultDomain`, `ScopeRanges []TargetRange` (supporting an optional `Excluded` out-of-scope flag), `ActiveTargetHostID`, and `ActiveRangeID`.
   - **General / Casual (`No Engagement`):** Global workspace notes and casual SSH hosts.
   - **Single Target (`mode: "single"`):** Automatically binds a primary target `HostRecord` (`PrimaryHostID` / `ActiveTargetHostID`) so Notes, Scratchpad, Credentials, Evidence, Findings, and Reports belong to that target with zero extra clicks, and can be promoted in-place to `multi` via `PromoteEngagementToMultiTarget`.
   - **Multi-Target (`mode: "multi"`):** Supports multiple target hosts (including lightweight non-SSH targets) and structured in-scope / out-of-scope IP ranges (`TargetRange`), with a Top Bar Target/Range selector (`SetActiveEngagementTarget`).

2. **Local & Remote-Agent Shell Target Variable Resolution:**
   - Extend `core.SnippetContext` with `TargetID`, `TargetIP`, `TargetHost`, `TargetRange`, `Domain`, and `EngagementID`.
   - When `GetSnippetContext` runs for a local shell (`localSessions`) or Remote Companion Agent shell (`remotePtys`) and an active engagement target exists, `IP` and `HOST` resolve to the active target IP rather than `127.0.0.1`, while `LOCAL_IP`/`LHOST` remain local.
   - Explicit variables `{{TARGET_IP}}`/`{{RHOST}}`, `{{TARGET_HOST}}`, `{{TARGET_RANGE}}`/`{{RANGE}}`/`{{SUBNET}}`/`{{CIDR}}`, and `{{DOMAIN}}` are supported across Go resolution and frontend previews, with target & range quick-pickers in Snippet and Chain Runners.

3. **Engagement-Scoped Notes, Scratchpad & Quick-Insert Controls:**
   - `NotesView` filters by engagement (`All Workspaces`, `General / Casual Notes`, or specific engagement) and tags newly created notes with the active `engagementId` and `hostId`.
   - Sidebar Scratchpad uses distinct canonical IDs per host (`note-scratchpad-<hostId>`), per engagement (`note-scratchpad-eng-<engId>`), and global (`note-scratchpad-global`).
   - Top Bar Quick-Insert buttons (`IP`, `DOM`) and rebindable keyboard shortcuts (`insert_target_ip` `Alt+I`, `insert_target_domain` `Alt+G`, `insert_target_range` `Alt+Shift+R`) inject the active target value directly into the focused terminal.

## Consequences

- Existing vaults, `.daeng` engagement archives, and 3-way vault merges remain 100% compatible (omitted `mode` defaults to `"multi"`).
- Vault, engagements, targets, and secrets remain strictly on the local workstation (`F-46` parity preserved).
