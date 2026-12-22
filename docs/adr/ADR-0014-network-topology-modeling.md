# ADR-0014: Operational Network Topology Modeling (`F-37`) & Two-Stage Nmap Integration (`F-39`)

- **Status:** Accepted
- **Date:** 2026-12-22
- **Feature IDs:** `F-37` (Network Topology Map), `F-39` (Two-Stage Nmap Import), `F-49` (Remote Daemon Parity)

## Context

The initial `F-37` Network Map rendered a read-only, SSH-centric graph of saved hosts, SSH `JumpChain`s, active `-L`/`-R`/`-D` tunnels, and `F-46` remote agents. Operators assessing mixed Linux, Windows, and Active Directory environments need to model non-SSH assets (e.g., Windows Domain Controllers, firewalls, alive-check hosts), dual-homed pivot hosts, named network zones (`DMZ`, `Internal`, `AD Domain`, `MGMT`, `Cloud`, `Isolated`), reachability paths across pivots (`ligolo-ng`, `chisel`, `sshuttle`, firewall rules, AD trusts), open ports (`PortFinding`s), and persistent layouts. In parallel, `F-39` Nmap imports already parsed both alive-check (`-sn`) and port scans, but did not enrich previously discovered hosts, update `PortFinding`s, infer roles/OS/domains, or place hosts into zones/pivot edges.

## Decision

1. **Backwards-Compatible Encrypted Vault Schema (Zero New Dependencies):**
   - Extend `core.HostRecord` and `core.HostSummary` with optional (`omitempty`) fields: `FQDN`, `Domain`, `SecondaryIPs`, `OS`, `Role`, `CompromiseStatus`, `ZoneID`, `SummaryNote`, and `AssetOnly` (so non-SSH assets never display misleading `root@ip:22`).
   - Add `TopologyZones`, `TopologyEdges`, and `TopologyLayouts` (`omitempty`) to `core.VaultPayload` and `core.EngagementPackage` (alongside `PortFindings`), covered by cascade deletes and 3-way Vault merge (`backend/vault/merge.go`).
   - Focused strictly on network/host/zone/trust topology — no AD user/ACL/GPO graph cloning (operators continue to use BloodHound for deep AD ACL paths).
2. **Absolute-Coordinate Zone Containers (`zIndex` Layering):**
   - Zones render as `reactflow` background nodes (`type: 'zoneNode'`, `zIndex: 0`) with `NodeResizer`, while hosts render at `zIndex: 10` without ReactFlow `parentNode` nesting.
   - Dragging a zone shifts its member hosts by `(dx, dy)` and persists coordinates via `SaveTopologyLayout`. This eliminates ReactFlow parent-clipping bugs, supports dual-homed hosts straddling zone boundaries, and guarantees clean cross-zone edge routing.
3. **Two-Stage Nmap Discovery & Enrichment (`F-39`):**
   - Stage 1 (`-sn` Host Discovery / `alive_check`): creates `discovered`, `AssetOnly` hosts with `FQDN`/`Domain` and `"alive-check"` tag.
   - Stage 2 (Port/Service Scan): matches existing hosts by primary IP, `SecondaryIPs`, `FQDN`, or `Label`, removes `"alive-check"`, upserts/enriches `PortFinding`s (including NSE script outputs), and fills empty `OS`/`Role`/`FQDN`/`Domain` without overwriting manual operator edits.
   - Both stages optionally place hosts into an existing or auto-created `/24` zone and create a deduplicated `reachable_via` edge from a chosen pivot host.
4. **Pure-Go Role Intelligence, Path Tracing & Exports:**
   - Pure-Go `backend/core/topology.go` provides longest-prefix CIDR zone matching, scope-to-zone generation, AD/Linux/mixed role/OS/domain inference, and sanitized Mermaid `flowchart LR` export.
   - Browser-side BFS path tracing highlights the shortest reachability path from `Client Workstation` (traversing `Pivot → Zone → Host`), and deterministic standalone SVG/PNG export avoids `foreignObject` canvas tainting on WebKit2GTK and WebView2.
5. **Security & `F-49` Remote Daemon Parity:**
   - Bound methods live in `app_topology.go` and work identically over `F-49` Remote Daemon RPC.
   - All host notes, NSE script outputs, and labels render as React text nodes / `<pre>` (zero `innerHTML`).

## Consequences

- Zero new Go or npm dependencies (`go.mod` and `package.json` unchanged).
- Existing vaults, `.daeng` packages, `F-39` tests, and `F-29` merge flows stay 100% backwards-compatible.
- Desktop binaries (Linux/Windows) and static `doubleagent-daemon-linux-{amd64,arm64}` builds stay pure Go.
