# Technical Architecture — Network Topology Modeling (`F-37`) & Two-Stage Nmap (`F-39`)

- **Feature IDs:** `F-37`, `F-39`, `F-49`
- **Decision Record:** [`ADR-0014`](../adr/ADR-0014-network-topology-modeling.md)
- **Dependencies Added:** None (existing `reactflow` v11 + `@reactflow/node-resizer` + pure Go stdlib)

---

## 1. Package & File Map

| Layer | File | Responsibility |
| --- | --- | --- |
| Core Models | `backend/core/interfaces.go`, `backend/core/hosts.go`, `backend/core/pentest.go` | Optional `omitempty` topology fields on `HostRecord` & `HostSummary` (`FQDN`, `Domain`, `SecondaryIPs`, `OS`, `Role`, `Roles`, `CompromiseStatus`, `ZoneID`, `SummaryNote`, `AssetOnly`); `TopologyZones`/`TopologyEdges`/`TopologyLayouts` on `VaultPayload` & `EngagementPackage` |
| Core Topology | `backend/core/topology.go`, `backend/core/topology_test.go` | Pure-Go `TopologyZone`, `TopologyEdge`, `TopologyLayout`, `TopologySnapshot`, validation/normalization (multi-role dedup + legacy `Role` sync), longest-prefix `MatchIPToZone`, `GenerateZonesFromScopeRanges`, AD/Linux/mixed multi-role `InferHostRolesAndOS` (with `InferHostRoleAndOS` wrapper), sanitized `ExportTopologyMermaid` |
| Core Two-Stage Nmap | `backend/core/nmap.go`, `backend/core/nmap_test.go` | Preview suggestions (`SuggestedRole`/`SuggestedRoles`/`SuggestedOS`/`Domain`/`Subnet`), Stage 1 (`-sn`) `AssetOnly` creation, Stage 2 enrichment (removes `alive-check`, upserts/updates `PortFinding`s, preserves manual role edits), zone auto-creation/matching & deduplicated `pivot` edge creation (`"Pivot Access"`) |
| Vault Persistence & Merge | `backend/vault/topology.go`, `store.go`, `pentest.go`, `merge.go`, `topology_test.go` | Encrypted Vault CRUD, `GenerateTopologyZonesFromScope`, `SaveTopologyHost` (preserving secret/SSH fields), cascade deletes on zone & engagement removal, `.daeng` export/import, and 3-way `MergeVaultPayloads` conflict handling |
| App Bindings & Daemon Parity | `app_topology.go`, `app_topology_test.go` | Narrow `topologyStore` interface assertion (Golden Rule 4, no direct `vault` import), `vault:updated` + `topology:updated` event emission, full TLS 1.3 `F-49` Remote Daemon parity test |
| Frontend Icons & Types | `frontend/src/components/CyberIcon.tsx`, `frontend/src/types/networkMap.ts`, `frontend/src/types/nmap.ts` | Monochrome geometric SVGs (`server`, `database`, `firewall`, `crown`, `certificate`, `mail`, `cloud`, `layers`, `route`), full TypeScript types & `WailsTopologyBindings` |
| Frontend Map Modules | `frontend/src/components/TopologyZoneNode.tsx`, `TopologyExport.ts`, `TopologyInspector.tsx`, `NetworkMapView.tsx` | Absolute-coordinate `zoneNode` (`zIndex: 0`, `NodeResizer`, shifted member hosts on drag), BFS `computeShortestReachabilityPath`, standalone SVG/PNG exporter (no `foreignObject`), 4-tab Host Inspector + Zone/Edge editors, drag-to-connect, `NetworkRoute` pivot edges |
| Frontend Nmap & App Wiring | `frontend/src/components/NmapImportModal.tsx`, `frontend/src/App.tsx`, `frontend/src/styles.css` | Two-stage guidance banner, role/OS/domain preview chips, Target Zone / Pivot Host controls, App props wiring, tokenized `.topo-*` CSS block across all 13 Dark HUD themes |
| Frontend Tests | `frontend/src/components/NetworkMapView.test.tsx`, `NmapImportModal.test.tsx` | Vitest suites verifying zones, asset-only DC display, Inspector ports/path-trace, zone creation, Mermaid evidence export, and two-stage Nmap options |

---

## 2. Bound-Method Surface & Events

All methods are exported on `App` (`app_topology.go`) and exposed over **`F-49` Remote Daemon RPC**:

- `GetTopologySnapshot(engagementID string) (core.TopologySnapshot, error)`
- `SaveTopologyZone(zone core.TopologyZone) (core.TopologyZone, error)`
- `DeleteTopologyZone(id string) error`
- `SaveTopologyEdge(edge core.TopologyEdge) (core.TopologyEdge, error)`
- `DeleteTopologyEdge(id string) error`
- `SaveTopologyLayout(layout core.TopologyLayout) error`
- `GenerateTopologyZonesFromScope(engagementID string) ([]core.TopologyZone, error)`
- `SavePortFinding(pf core.PortFinding) (core.PortFinding, error)`
- `DeletePortFinding(id string) error`
- `SaveTopologyHost(host core.HostRecord) (core.HostSummary, error)`
- `ExportTopologyMermaid(engagementID string) (string, error)`

**Emitted events:**
- `topology:updated` (`{ action, engagementId }`)
- `vault:updated` (`core.VaultSummary`) on vault-mutating operations

---

## 3. Security & Layout Decisions

1. **No Secrets in Map/Inspector:** `HostSummary` and `TopologySnapshot` expose zero passwords, keys, or credential secrets (`Golden Rule 2`).
2. **XSS Prevention:** NSE script outputs, notes, host labels, and zone names render strictly via React text nodes / `<pre>` (zero `innerHTML` / `dangerouslySetInnerHTML`); Mermaid labels strip quotes, backticks, newlines, brackets, and pipes.
3. **No `parentNode` Clipping, Stable Resizing & Drag-and-Drop Auto-Growth:** Zones sit at `zIndex: 0` with absolute coordinates while hosts sit at `zIndex: 10`. `TopologyZoneNode` keeps `<NodeResizer isVisible={true} />` with stable `useCallback`/ref handlers so `d3-drag` listeners are never torn down mid-resize, and `handleZoneResizeEnd` persists both `SaveTopologyZone` and `SaveTopologyLayout`. Dragging a zone moves member hosts live via `onNodeDrag`; dropping a host onto a zone (`findDropTargetZoneId`) assigns `zoneId` via `SaveTopologyHost` and auto-grows the zone via `computeExpandedZoneBounds` (dragging completely outside detaches it).
4. **Pure-SVG Export:** `buildTopologySVG` emits standalone SVG geometry without `foreignObject`, avoiding tainted-canvas errors on Linux WebKit2GTK and Windows WebView2.

---

## 4. Verification Commands

```bash
make test    # frontend build/lint/Vitest + go vet + go test ./... (incl. F-37, F-39 & F-49 parity tests)
make build   # Linux + Windows desktop binaries + static doubleagent-daemon-linux-{amd64,arm64}
```
