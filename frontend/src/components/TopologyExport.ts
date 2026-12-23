import type { Edge, Node } from 'reactflow';
import type { CyberIconName } from './CyberIcon';
import type {
  HostCompromiseStatus,
  HostOS,
  HostRole,
  PortFinding,
  TopologyEdge,
  TopologyEdgeKind,
  TopologyHostItem,
  TopologyNodeData,
  TopologyZone,
  TopologyZoneKind,
} from '../types/networkMap';

export const ZONE_KIND_META: Record<
  TopologyZoneKind,
  { label: string; shortLabel: string; icon: CyberIconName }
> = {
  external: { label: 'External / Attacker', shortLabel: 'EXT', icon: 'globe' },
  dmz: { label: 'DMZ / Edge', shortLabel: 'DMZ', icon: 'firewall' },
  internal: { label: 'Internal LAN', shortLabel: 'LAN', icon: 'network' },
  ad_domain: { label: 'AD Domain / Forest', shortLabel: 'AD', icon: 'crown' },
  mgmt: { label: 'Management / Admin', shortLabel: 'MGMT', icon: 'shield' },
  cloud: { label: 'Cloud / VPC', shortLabel: 'CLOUD', icon: 'cloud' },
  isolated: { label: 'Isolated / OT / Tier 0', shortLabel: 'ISO', icon: 'lock' },
};

export const ROLE_META: Record<
  Exclude<HostRole, ''>,
  { label: string; shortLabel: string; icon: CyberIconName }
> = {
  dc: { label: 'Domain Controller', shortLabel: 'DC', icon: 'crown' },
  adcs: { label: 'ADCS / CA', shortLabel: 'ADCS', icon: 'certificate' },
  web: { label: 'Web Server', shortLabel: 'Web', icon: 'globe' },
  db: { label: 'Database', shortLabel: 'DB', icon: 'database' },
  fileserver: { label: 'File Server', shortLabel: 'File Server', icon: 'folder' },
  mail: { label: 'Mail Server', shortLabel: 'Mail', icon: 'mail' },
  workstation: { label: 'Workstation', shortLabel: 'Workstation', icon: 'desktop' },
  server: { label: 'Server', shortLabel: 'Server', icon: 'server' },
  pivot: { label: 'Pivot / Bastion', shortLabel: 'Pivot', icon: 'pivot-hop' },
  firewall: { label: 'Firewall / Router', shortLabel: 'Firewall', icon: 'firewall' },
  app: { label: 'App Server', shortLabel: 'App', icon: 'layers' },
  other: { label: 'Other', shortLabel: 'Other', icon: 'terminal' },
};

export const OS_META: Record<Exclude<HostOS, ''>, { label: string; shortLabel: string }> = {
  windows: { label: 'Windows', shortLabel: 'Windows' },
  linux: { label: 'Linux', shortLabel: 'Linux' },
  macos: { label: 'macOS', shortLabel: 'macOS' },
  network: { label: 'Network Appliance', shortLabel: 'Network' },
  other: { label: 'Other', shortLabel: 'Other' },
};

export const COMPROMISE_META: Record<
  Exclude<HostCompromiseStatus, ''>,
  { label: string; shortLabel: string; className: string }
> = {
  discovered: { label: 'Discovered', shortLabel: 'DISC', className: 'is-discovered' },
  foothold: { label: 'Foothold', shortLabel: 'FOOT', className: 'is-foothold' },
  privileged: { label: 'Privileged', shortLabel: 'PRIV', className: 'is-privileged' },
  owned: { label: 'Owned / Admin', shortLabel: 'OWNED', className: 'is-owned' },
  out_of_scope: { label: 'Out of Scope', shortLabel: 'OOS', className: 'is-oos' },
};

export const PRIMARY_EDGE_KINDS: TopologyEdgeKind[] = [
  'pivot',
  'firewall_allow',
  'ad_trust',
  'info',
];

export const EDGE_KIND_META: Record<
  TopologyEdgeKind,
  {
    label: string;
    shortLabel: string;
    stroke: string;
    markerColor: string;
    dash?: string;
    animated?: boolean;
    description: string;
  }
> = {
  pivot: {
    label: 'Can Reach / Pivot',
    shortLabel: 'Access',
    stroke: 'var(--hud-amber, #ffaa00)',
    markerColor: '#ffaa00',
    dash: '6,4',
    animated: true,
    description: 'Source can reach or pivot into target',
  },
  reachable_via: {
    label: 'Can Reach / Pivot',
    shortLabel: 'Access',
    stroke: 'var(--hud-amber, #ffaa00)',
    markerColor: '#ffaa00',
    dash: '6,4',
    animated: true,
    description: 'Source can reach or pivot into target',
  },
  firewall_allow: {
    label: 'Firewall Allows',
    shortLabel: 'Allows',
    stroke: 'var(--hud-cyan, #00f0ff)',
    markerColor: '#00f0ff',
    dash: '3,4',
    animated: false,
    description: 'Firewall or ACL permits traffic from source to target',
  },
  ad_trust: {
    label: 'AD Trust',
    shortLabel: 'AD Trust',
    stroke: 'var(--accent-text, #5eead4)',
    markerColor: '#5eead4',
    animated: false,
    description: 'Active Directory domain or forest trust',
  },
  info: {
    label: 'Custom Note',
    shortLabel: 'Note',
    stroke: 'var(--text-muted, #94a3b8)',
    markerColor: '#94a3b8',
    animated: false,
    description: 'Informational relationship or operator note',
  },
  lateral_path: {
    label: 'Lateral Movement',
    shortLabel: 'Lateral',
    stroke: 'var(--hud-crimson, #ff003c)',
    markerColor: '#ff003c',
    dash: '8,4',
    animated: true,
    description: 'Post-exploitation movement path from source to target',
  },
  dependency: {
    label: 'Service Dependency',
    shortLabel: 'Uses',
    stroke: 'var(--text-muted, #94a3b8)',
    markerColor: '#94a3b8',
    dash: '2,3',
    animated: false,
    description: 'Source depends on a service hosted on target',
  },
};

export function getEffectiveHostRoles(host: {
  roles?: HostRole[];
  role?: HostRole;
}): Array<Exclude<HostRole, ''>> {
  const out: Array<Exclude<HostRole, ''>> = [];
  const seen = new Set<string>();
  const add = (raw?: HostRole | string) => {
    if (!raw) return;
    const key = String(raw).trim().toLowerCase() as Exclude<HostRole, ''>;
    if (!key || !(key in ROLE_META) || seen.has(key)) return;
    seen.add(key);
    out.push(key);
  };
  if (Array.isArray(host.roles)) {
    for (const r of host.roles) add(r);
  }
  if (out.length === 0 && host.role) {
    add(host.role);
  }
  return out;
}

export function getRoleIconName(roleOrRoles?: HostRole | HostRole[]): CyberIconName {
  if (!roleOrRoles) return 'server';
  const primary = Array.isArray(roleOrRoles) ? roleOrRoles.find((r) => Boolean(r)) : roleOrRoles;
  if (!primary) return 'server';
  return ROLE_META[primary]?.icon || 'server';
}

export function formatEdgeReading(
  kind: TopologyEdgeKind,
  sourceName: string,
  targetName: string,
  port?: string,
  bidirectional?: boolean
): string {
  const p = port?.trim();
  const portSuffix = p ? ` (port ${p})` : '';
  const colonPort = p ? ` (:${p})` : '';
  switch (kind) {
    case 'pivot':
    case 'reachable_via':
      return bidirectional
        ? `${sourceName} and ${targetName} can reach each other${portSuffix}`
        : `${sourceName} can reach ${targetName}${portSuffix}`;
    case 'firewall_allow':
      return `Firewall allows ${sourceName} -> ${targetName}${p ? ` on port ${p}` : ''}`;
    case 'ad_trust':
      return bidirectional
        ? `Two-way AD Trust: ${sourceName} <-> ${targetName}`
        : `${sourceName} trusts ${targetName} (One-way AD Trust)`;
    case 'lateral_path':
      return `Lateral path: ${sourceName} -> ${targetName}${colonPort}`;
    case 'dependency':
      return `${sourceName} depends on ${targetName}${colonPort}`;
    default:
      return `${sourceName} ${bidirectional ? '<->' : '->'} ${targetName}${colonPort}`;
  }
}

export interface ReachabilityPathResult {
  nodeIds: Set<string>;
  edgeIds: Set<string>;
  steps: Array<{ id: string; label: string; via?: string }>;
}

/**
 * Computes the shortest reachability path from 'client-node' to targetId using BFS across active
 * and modeled graph edges, plus implicit Zone -> Member Host traversal (F-37).
 */
export function computeShortestReachabilityPath(
  targetId: string,
  nodes: Node<TopologyNodeData>[],
  edges: Edge[],
  hosts: TopologyHostItem[],
  zones: TopologyZone[]
): ReachabilityPathResult {
  const empty: ReachabilityPathResult = { nodeIds: new Set(), edgeIds: new Set(), steps: [] };
  if (!targetId) return empty;
  const startId = 'client-node';
  if (targetId === startId) {
    return {
      nodeIds: new Set([startId]),
      edgeIds: new Set(),
      steps: [{ id: startId, label: 'Client Workstation' }],
    };
  }

  const labelById = new Map<string, string>();
  for (const n of nodes) {
    if (n.type === 'zoneNode') {
      const z = zones.find((x) => x.id === n.id);
      labelById.set(n.id, z ? `Zone: ${z.name}` : n.id);
    } else {
      labelById.set(n.id, n.data?.label || n.id);
    }
  }
  for (const z of zones) {
    if (!labelById.has(z.id)) labelById.set(z.id, `Zone: ${z.name}`);
  }
  for (const h of hosts) {
    if (!labelById.has(h.id)) labelById.set(h.id, h.label);
  }

  type AdjEntry = { to: string; edgeId?: string; via?: string };
  const adj = new Map<string, AdjEntry[]>();
  const addAdj = (from: string, to: string, edgeId?: string, via?: string) => {
    const list = adj.get(from) || [];
    list.push({ to, edgeId, via });
    adj.set(from, list);
  };

  for (const e of edges) {
    const lbl = typeof e.label === 'string' ? e.label : undefined;
    addAdj(e.source, e.target, e.id, lbl);
    const edgeData = e.data as { kind?: TopologyEdgeKind; bidirectional?: boolean } | undefined;
    if (edgeData?.kind === 'ad_trust' || edgeData?.bidirectional) {
      addAdj(e.target, e.source, e.id, lbl);
    }
  }

  // Allow Pivot -> Zone -> Member Host traversal (and Member Host -> Zone for multi-hop exits)
  const zoneIds = new Set(zones.map((z) => z.id));
  for (const h of hosts) {
    if (h.zoneId && zoneIds.has(h.zoneId)) {
      addAdj(h.zoneId, h.id, undefined, 'in zone');
    }
  }

  const queue: string[] = [startId];
  const visited = new Set<string>([startId]);
  const prev = new Map<string, { from: string; edgeId?: string; via?: string }>();

  while (queue.length > 0) {
    const cur = queue.shift();
    if (!cur) break;
    if (cur === targetId) break;
    const neighbors = adj.get(cur) || [];
    for (const nb of neighbors) {
      if (visited.has(nb.to)) continue;
      visited.add(nb.to);
      prev.set(nb.to, { from: cur, edgeId: nb.edgeId, via: nb.via });
      queue.push(nb.to);
    }
  }

  if (!visited.has(targetId)) {
    return empty;
  }

  const nodeIds = new Set<string>();
  const edgeIds = new Set<string>();
  const steps: Array<{ id: string; label: string; via?: string }> = [];

  let cur: string | undefined = targetId;
  while (cur) {
    nodeIds.add(cur);
    const p = prev.get(cur);
    steps.unshift({ id: cur, label: labelById.get(cur) || cur, via: p?.via });
    if (p?.edgeId) edgeIds.add(p.edgeId);
    cur = p?.from;
  }

  return { nodeIds, edgeIds, steps };
}

function escXml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export interface TopologySVGParams {
  zones: TopologyZone[];
  hosts: TopologyHostItem[];
  edges: TopologyEdge[];
  portsByHost: Map<string, PortFinding[]>;
  positions: Record<string, { x: number; y: number; width?: number; height?: number }>;
  title?: string;
}

/**
 * Generates a standalone dark-HUD SVG representation without foreignObject
 * so export works cleanly across WebKit2GTK (Linux) and WebView2 (Windows).
 */
export function buildTopologySVG(params: TopologySVGParams): string {
  const { zones, hosts, edges, portsByHost, positions, title = 'DoubleAgent Network Topology' } = params;

  const boxW = 240;
  const boxH = 104;
  let minX = 0;
  let minY = 0;
  let maxX = 1100;
  let maxY = 640;

  const rectOf = (id: string, fallbackX: number, fallbackY: number, w: number, h: number) => {
    const pos = positions[id];
    const x = pos?.x ?? fallbackX;
    const y = pos?.y ?? fallbackY;
    const rw = pos?.width ?? w;
    const rh = pos?.height ?? h;
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x + rw > maxX) maxX = x + rw;
    if (y + rh > maxY) maxY = y + rh;
    return { x, y, w: rw, h: rh };
  };

  const clientRect = rectOf('client-node', 50, 240, 210, 84);
  const zoneRects = new Map<string, { x: number; y: number; w: number; h: number }>();
  zones.forEach((z, idx) => {
    zoneRects.set(z.id, rectOf(z.id, z.x || 360 + (idx % 2) * 540, z.y || 60 + Math.floor(idx / 2) * 410, z.width || 480, z.height || 350));
  });
  const hostRects = new Map<string, { x: number; y: number; w: number; h: number }>();
  hosts.forEach((h, idx) => {
    hostRects.set(h.id, rectOf(h.id, 400 + (idx % 3) * 310, 120 + Math.floor(idx / 3) * 160, boxW, boxH));
  });

  const pad = 48;
  const vbX = Math.floor(minX - pad);
  const vbY = Math.floor(minY - pad - 34);
  const vbW = Math.ceil(maxX - minX + pad * 2);
  const vbH = Math.ceil(maxY - minY + pad * 2 + 34);

  const centerOf = (id: string) => {
    if (id === 'client-node') return { x: clientRect.x + clientRect.w / 2, y: clientRect.y + clientRect.h / 2 };
    const hr = hostRects.get(id);
    if (hr) return { x: hr.x + hr.w / 2, y: hr.y + hr.h / 2 };
    const zr = zoneRects.get(id);
    if (zr) return { x: zr.x + zr.w / 2, y: zr.y + zr.h / 2 };
    return null;
  };

  const parts: string[] = [];
  parts.push(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vbX} ${vbY} ${vbW} ${vbH}" width="${vbW}" height="${vbH}">`);
  parts.push(`<defs><marker id="da-arrow" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8 z" fill="#2dd4bf"/></marker></defs>`);
  parts.push(`<rect x="${vbX}" y="${vbY}" width="${vbW}" height="${vbH}" fill="#070d16"/>`);
  parts.push(`<text x="${vbX + 20}" y="${vbY + 26}" fill="#2dd4bf" font-family="JetBrains Mono, monospace" font-size="14" font-weight="700">${escXml(title)}</text>`);

  // Zones
  for (const z of zones) {
    const r = zoneRects.get(z.id);
    if (!r) continue;
    const stroke = z.kind === 'dmz' ? '#f59e0b' : z.kind === 'ad_domain' ? '#a855f7' : z.kind === 'isolated' ? '#ef4444' : '#2dd4bf';
    parts.push(`<rect x="${r.x}" y="${r.y}" width="${r.w}" height="${r.h}" rx="6" fill="rgba(15,23,42,0.55)" stroke="${stroke}" stroke-width="1.5" stroke-dasharray="6,4"/>`);
    const zLbl = `${ZONE_KIND_META[z.kind]?.shortLabel || 'ZONE'} · ${z.name}${z.cidr ? ` (${z.cidr})` : ''}`;
    parts.push(`<text x="${r.x + 12}" y="${r.y + 22}" fill="${stroke}" font-family="JetBrains Mono, monospace" font-size="11" font-weight="700">${escXml(zLbl)}</text>`);
  }

  // Edges
  for (const e of edges) {
    const src = centerOf(e.sourceId);
    const dst = centerOf(e.targetId);
    if (!src || !dst) continue;
    const stroke = e.kind === 'pivot' || e.kind === 'ad_trust' ? '#f59e0b' : e.kind === 'firewall_allow' ? '#38bdf8' : '#2dd4bf';
    const dash = e.kind === 'ad_trust' ? '' : ' stroke-dasharray="6,4"';
    parts.push(`<line x1="${src.x}" y1="${src.y}" x2="${dst.x}" y2="${dst.y}" stroke="${stroke}" stroke-width="2"${dash} marker-end="url(#da-arrow)"/>`);
    const lbl = (e.label || EDGE_KIND_META[e.kind]?.shortLabel || e.kind) + (e.port ? ` :${e.port}` : '');
    const mx = (src.x + dst.x) / 2;
    const my = (src.y + dst.y) / 2 - 6;
    parts.push(`<text x="${mx}" y="${my}" text-anchor="middle" fill="#e2e8f0" font-family="JetBrains Mono, monospace" font-size="10">${escXml(lbl)}</text>`);
  }

  // Client node
  parts.push(`<rect x="${clientRect.x}" y="${clientRect.y}" width="${clientRect.w}" height="${clientRect.h}" rx="6" fill="#0d1b2a" stroke="#2dd4bf" stroke-width="2"/>`);
  parts.push(`<text x="${clientRect.x + 14}" y="${clientRect.y + 34}" fill="#ffffff" font-family="JetBrains Mono, monospace" font-size="12" font-weight="700">DoubleAgent Client</text>`);
  parts.push(`<text x="${clientRect.x + 14}" y="${clientRect.y + 54}" fill="#94a3b8" font-family="JetBrains Mono, monospace" font-size="10">LOCAL WORKSTATION</text>`);

  // Hosts
  for (const h of hosts) {
    const r = hostRects.get(h.id);
    if (!r) continue;
    const border =
      h.compromiseStatus === 'owned'
        ? '#ef4444'
        : h.compromiseStatus === 'privileged'
          ? '#f97316'
          : h.compromiseStatus === 'foothold'
            ? '#f59e0b'
            : '#334155';
    parts.push(`<rect x="${r.x}" y="${r.y}" width="${r.w}" height="${r.h}" rx="6" fill="#0f172a" stroke="${border}" stroke-width="1.8"/>`);
    const roles = getEffectiveHostRoles(h);
    const roleTxt = roles.length > 0 ? `${roles.map((roleKey) => ROLE_META[roleKey].shortLabel).join('/')} · ` : '';
    parts.push(`<text x="${r.x + 12}" y="${r.y + 24}" fill="#f8fafc" font-family="JetBrains Mono, monospace" font-size="12" font-weight="700">${escXml(roleTxt + h.label)}</text>`);
    parts.push(`<text x="${r.x + 12}" y="${r.y + 44}" fill="#2dd4bf" font-family="JetBrains Mono, monospace" font-size="10">${escXml(h.fqdn || h.address)}</text>`);
    if (h.fqdn && h.fqdn !== h.address) {
      parts.push(`<text x="${r.x + 12}" y="${r.y + 60}" fill="#94a3b8" font-family="JetBrains Mono, monospace" font-size="9.5">${escXml(h.address)}</text>`);
    }
    const openPorts = (portsByHost.get(h.id) || []).filter((p) => !p.state || p.state === 'open');
    if (openPorts.length > 0) {
      const pTxt =
        openPorts
          .slice(0, 4)
          .map((p) => `${p.port}/${p.service}`)
          .join('  ') + (openPorts.length > 4 ? ` +${openPorts.length - 4}` : '');
      parts.push(`<text x="${r.x + 12}" y="${r.y + 82}" fill="#cbd5e1" font-family="JetBrains Mono, monospace" font-size="9.5">${escXml(pTxt)}</text>`);
    }
  }

  parts.push(`</svg>`);
  return parts.join('\n');
}

export function downloadSvgFile(svg: string, filename: string): void {
  const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function downloadPngFromSvg(svg: string, filename: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(800, img.naturalWidth || 1280);
        canvas.height = Math.max(500, img.naturalHeight || 720);
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          URL.revokeObjectURL(url);
          reject(new Error('Canvas context unavailable'));
          return;
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        canvas.toBlob((pngBlob) => {
          URL.revokeObjectURL(url);
          if (!pngBlob) {
            reject(new Error('PNG conversion failed'));
            return;
          }
          const pngUrl = URL.createObjectURL(pngBlob);
          const a = document.createElement('a');
          a.href = pngUrl;
          a.download = filename;
          document.body.appendChild(a);
          a.click();
          document.body.removeChild(a);
          URL.revokeObjectURL(pngUrl);
          resolve();
        }, 'image/png');
      } catch (err) {
        URL.revokeObjectURL(url);
        reject(err);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Failed to render SVG for PNG export'));
    };
    img.src = url;
  });
}

export interface RectBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

function rectOverlapArea(a: RectBox, b: RectBox): number {
  const x1 = Math.max(a.x, b.x);
  const y1 = Math.max(a.y, b.y);
  const x2 = Math.min(a.x + a.width, b.x + b.width);
  const y2 = Math.min(a.y + a.height, b.y + b.height);
  if (x2 <= x1 || y2 <= y1) return 0;
  return (x2 - x1) * (y2 - y1);
}

/**
 * Determines which zone a dragged host card should belong to based on center containment,
 * overlap ratio, and current-zone stickiness (F-37).
 */
export function findDropTargetZoneId(
  hostRect: RectBox,
  zoneRects: Array<{ id: string; rect: RectBox }>,
  currentZoneId?: string
): string | null {
  if (zoneRects.length === 0) return null;

  const cx = hostRect.x + hostRect.width / 2;
  const cy = hostRect.y + hostRect.height / 2;

  // 1. Prefer smallest zone containing host center
  let bestCenterZone: { id: string; area: number } | null = null;
  for (const z of zoneRects) {
    const r = z.rect;
    if (cx >= r.x && cx <= r.x + r.width && cy >= r.y && cy <= r.y + r.height) {
      const area = r.width * r.height;
      if (!bestCenterZone || area < bestCenterZone.area) {
        bestCenterZone = { id: z.id, area };
      }
    }
  }
  if (bestCenterZone) return bestCenterZone.id;

  // 2. Otherwise accept zone with >= 35% host overlap area
  const hostArea = Math.max(1, hostRect.width * hostRect.height);
  let bestOverlapZone: { id: string; overlap: number } | null = null;
  for (const z of zoneRects) {
    const overlap = rectOverlapArea(hostRect, z.rect);
    if (overlap >= 0.35 * hostArea) {
      if (!bestOverlapZone || overlap > bestOverlapZone.overlap) {
        bestOverlapZone = { id: z.id, overlap };
      }
    }
  }
  if (bestOverlapZone) return bestOverlapZone.id;

  // 3. Stickiness: if still touching current zone at all, keep membership so zone expands instead of detaching
  if (currentZoneId) {
    const current = zoneRects.find((z) => z.id === currentZoneId);
    if (current && rectOverlapArea(hostRect, current.rect) > 0) {
      return currentZoneId;
    }
  }

  return null;
}

/**
 * Computes expanded zone bounds (and header-cleared host coordinates) so a dropped or added
 * host fits cleanly inside its zone container without covering the header bar (F-37).
 */
export function computeExpandedZoneBounds(
  zoneRect: RectBox,
  hostRect: RectBox,
  opts?: { headerClearance?: number; padding?: number; minWidth?: number; minHeight?: number }
): { zoneRect: RectBox; hostPos: { x: number; y: number }; grew: boolean } {
  const headerClearance = opts?.headerClearance ?? 76;
  const padding = opts?.padding ?? 24;
  const minWidth = opts?.minWidth ?? 260;
  const minHeight = opts?.minHeight ?? 180;

  const hostX = hostRect.x;
  const hostY = hostRect.y < zoneRect.y + headerClearance ? zoneRect.y + headerClearance : hostRect.y;

  const nextX = Math.min(zoneRect.x, hostX - padding);
  const nextRight = Math.max(zoneRect.x + zoneRect.width, hostX + hostRect.width + padding);
  const nextY = zoneRect.y;
  const nextBottom = Math.max(zoneRect.y + zoneRect.height, hostY + hostRect.height + padding);

  const roundedX = Math.round(nextX);
  const roundedY = Math.round(nextY);
  const nextWidth = Math.max(minWidth, Math.round(nextRight - nextX));
  const nextHeight = Math.max(minHeight, Math.round(nextBottom - nextY));

  const grew =
    roundedX !== Math.round(zoneRect.x) ||
    roundedY !== Math.round(zoneRect.y) ||
    nextWidth !== Math.round(zoneRect.width) ||
    nextHeight !== Math.round(zoneRect.height);

  return {
    zoneRect: {
      x: roundedX,
      y: roundedY,
      width: nextWidth,
      height: nextHeight,
    },
    hostPos: {
      x: Math.round(hostX),
      y: Math.round(hostY),
    },
    grew,
  };
}
