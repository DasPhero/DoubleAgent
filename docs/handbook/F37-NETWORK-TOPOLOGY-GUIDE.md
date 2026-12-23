# Network Topology Map & Two-Stage Nmap Guide (`F-37`, `F-39`)

The **Network Topology Map (`F-37`)** lets you model complete operational networks — **DMZs**, **Internal LANs**, **Active Directory domains/forests**, **Cloud/VPC segments**, **Management VLANs**, and **isolated/pivot-only segments** — across Linux, Windows, AD, and mixed environments inside your encrypted Vault.

> Focus: Network/host/zone/trust topology (not a BloodHound replacement for deep AD ACL/GPO user graphs).

---

## Modeling Your Network

Open **Network Topology Map** from the toolbar or Command Palette (`Ctrl+K`).

- **Scope Switch:** Toggle between **`ENG: <name>`** (active Engagement only) and **`ALL VAULT`**.
- **Navigation (`TOUCHPAD` / `MOUSE`):** Defaults to **`TOUCHPAD`** mode (2-finger swipe pans freely across the canvas; pinch or `Ctrl+scroll` zooms smoothly around the cursor; scrolling inside the right Inspector drawer stays local). Click the **`TOUCHPAD`** button in the toolbar to switch to classic **`MOUSE`** mode (scroll wheel zooms, click-drag pans); preference persists locally.
- **Zones (`+ ZONE` or `FROM SCOPE`):**
  - Click **`+ ZONE`** to create named segments (`External / Attacker`, `DMZ / Edge`, `Internal LAN`, `AD Domain / Forest`, `Management / Admin`, `Cloud / VPC`, `Isolated / OT / Tier 0`) with `CIDR`, `AD / DNS Domain`, `VLAN`, and notes.
  - Click **`FROM SCOPE`** to auto-generate zones directly from your active Engagement's `ScopeRanges` and auto-assign matching unzoned hosts by longest-prefix CIDR match.
  - Resize any zone directly from its **4 corner handles or generous edge grab strips** (dimensions persist across reloads and drags).
  - **Drag & drop hosts directly onto a zone** to assign them (highlighted drop target + `DROP TO ASSIGN` badge); the zone automatically grows to fit the host and clears the header bar. Dragging a host completely outside all zones detaches it. Dragging a zone moves all member hosts smoothly in real time.
- **Hosts & Non-SSH Assets (`+ HOST`):**
  - Model SSH hosts **and** non-SSH assets (**`ASSET-ONLY`**, e.g., Windows Domain Controllers, ADCS, firewalls, alive-check hosts) so cards show FQDN, IP, roles, OS, and open port chips instead of `root@ip:22`.
  - Assign **multiple roles** per host (e.g., `Domain Controller` + `ADCS / CA`, or `Web Server` + `Database`) via toggle chips in the Host Inspector.
  - Track **Dual-Homed / Multi-NIC** pivot hosts via comma-separated **Secondary IPs** (`+1 IP` badge on card).
  - Track **Compromise Status**: `Discovered`, `Foothold`, `Privileged`, `Owned / Admin`, `Out of Scope`.
- **Modeled Links (Drag Handle → Handle or Inspector):**
  - Drag from any host/zone handle to another host or zone to create one of **4 clear relationship types**: **`Can Reach / Pivot`** (`A` can reach or pivot into `B`), **`Firewall Allows`** (permitted traffic from `A` to `B` on port X), **`AD Trust`** (bidirectional by default), or **`Custom Note`** (free annotation). Legacy `reachable_via`, `lateral_path`, and `dependency` records remain supported and display with clear labels.
  - Every link bar and Link Inspector shows **human-readable node names**, a **`Swap`** direction button, and a **live plain-English reading preview** (e.g., *`web01-dmz can reach DC01`*).
  - Active `NetworkRoute` entries (`ligolo-ng`, `chisel`, `sshuttle`), SSH `JumpChain`s, `-L`/`-R`/`-D` tunnels, and `F-46` Remote Agents appear automatically alongside modeled links.
- **`AUTO-LAYOUT`:** Arranges zones cleanly left-to-right (`External → DMZ → Internal/Cloud → AD/MGMT → Isolated`) and persists coordinates in the Vault.

---

## Host, Zone & Link Inspector

Click any host card to open the 4-tab Inspector:

- **`OVERVIEW`:** Edit Label, Primary IP, FQDN, Domain, **Roles (Multi-Select)** (`Domain Controller`, `ADCS / CA`, `Web Server`, `Database`, `File Server`, `Mail Server`, `Workstation`, `Server`, `Pivot / Bastion`, `Firewall / Router`, `App Server`, `Other`), spelled-out **OS** (`Windows`, `Linux`, `macOS`, `Network Appliance`, `Other`), Compromise Status, Zone, Secondary IPs, Tags, `Asset Only`, and Quick Summary Note.
- **`PORTS`:** View all open/filtered `PortFinding`s (expandable plain-text NSE script outputs) and add or delete manual ports.
- **`PATHS`:** Shows a **Reachability Status** banner (**`DIRECT FROM WORKSTATION`**, **`REACHABLE VIA PIVOT`**, or **`UNLINKED ASSET`**), **`Trace Path`** shortest-path highlighting, **`Reachable via ←` / `Can reach →`** directional link creation with plain-English preview, covering `NetworkRoute` pivots / SSH Jump chains, and live `-L`/`-R`/`-D` tunnels.
- **`CREDS`:** View linked credentials (secrets stay inside Go/Vault) and jump directly to Host Notes, **Web Recon (`F-51`)**, or **API Tester (`F-42`)**.

---

## Two-Stage Nmap Import (`F-39`)

Click **`NMAP`** in the topology toolbar (or open Nmap XML Import from **Recon & Exploit ▾**):

1. **Stage 1 — Host Discovery (`nmap -sn -oX discovery.xml <cidr>`):** Creates `discovered` **Asset-Only** hosts with FQDN/Domain and the `alive-check` tag (no port clutter).
2. **Stage 2 — Port & Service Scan (`nmap -sV -sC -oX ports.xml <targets>`):** Matches existing hosts by primary IP, secondary IP, FQDN, or label, removes `alive-check`, promotes SSH-capable hosts, **upserts/updates** existing `PortFinding`s (including NSE outputs), and infers **Role / OS / Domain** without overwriting manual edits.
3. **Topology Map Integration:** Choose a **Target Zone** (existing, **`Auto-create / match Zone by Subnet`**, or none) and optionally select **`Scanned / Reachable Via (Pivot Host)`** (e.g., your DMZ pivot) to automatically create a deduplicated **`Can Reach / Pivot`** edge (`pivot`) to the zone.

---

## Exporting Your Map

Click **`EXPORT`** in the top-right toolbar:

- **`Copy Mermaid`:** Copies a sanitized `flowchart LR` diagram for Markdown notes/reports.
- **`Download SVG`:** Exports a crisp standalone dark-HUD SVG (works offline without `foreignObject` issues).
- **`Download PNG`:** Rasterizes the SVG to PNG.
- **`Save to Evidence Vault`:** Saves the Mermaid diagram directly into **Evidence Vault (`F-18`)**.

---

## Remote Daemon Mode (`F-49`)

All topology CRUD, scope generation, port findings, two-stage Nmap imports, and Mermaid exports execute through `App` bindings and work identically when attached to a headless **`doubleagent-daemon`**.
