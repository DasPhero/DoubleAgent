import type React from 'react';
import { useEffect, useState } from 'react';
import { CyberIcon } from './CyberIcon';
import {
  COMPROMISE_META,
  EDGE_KIND_META,
  OS_META,
  PRIMARY_EDGE_KINDS,
  ROLE_META,
  ZONE_KIND_META,
  formatEdgeReading,
  getEffectiveHostRoles,
  getRoleIconName,
  type ReachabilityPathResult,
} from './TopologyExport';
import type { ForwardRule, ForwardTunnelStatus } from '../types/forward';
import type { NotePage } from '../types/note';
import type { CredentialEntry } from '../types/pentest';
import type { NetworkRoute } from '../types/pivot';
import type { ProxyProfileSummary } from '../types/proxy';
import type {
  HostCompromiseStatus,
  HostOS,
  HostRole,
  PortFinding,
  TopologyEdge,
  TopologyEdgeKind,
  TopologyGroupItem,
  TopologyHostItem,
  TopologyHostRecord,
  TopologyZone,
  TopologyZoneKind,
} from '../types/networkMap';

export type InspectorTab = 'overview' | 'ports' | 'paths' | 'creds';

export interface TopologyInspectorProps {
  activeEngagementId?: string;
  selectedHost: TopologyHostItem | null;
  selectedZone: TopologyZone | null;
  selectedEdge: TopologyEdge | null;
  hosts: TopologyHostItem[];
  groups: TopologyGroupItem[];
  zones: TopologyZone[];
  edges: TopologyEdge[];
  ports: PortFinding[];
  routes: NetworkRoute[];
  credentials: CredentialEntry[];
  notes: NotePage[];
  proxyProfiles: ProxyProfileSummary[];
  hostTunnels: ForwardTunnelStatus[];
  hostRules: ForwardRule[];
  effectiveHops: string[];
  highlightedPath: ReachabilityPathResult | null;
  isPathTracing: boolean;
  onToggleTracePath: (targetId: string) => void;
  onSaveHost: (host: TopologyHostRecord) => Promise<void>;
  onDeleteHost: (hostId: string) => Promise<void>;
  onSaveZone: (zone: TopologyZone) => Promise<void>;
  onDeleteZone: (zoneId: string) => Promise<void>;
  onSaveEdge: (edge: TopologyEdge) => Promise<void>;
  onDeleteEdge: (edgeId: string) => Promise<void>;
  onSavePort: (pf: PortFinding) => Promise<void>;
  onDeletePort: (portId: string) => Promise<void>;
  onAddHostInZone?: (zoneId: string) => void;
  onConnectHost?: (hostId: string) => void;
  onSplitConnectHost?: (hostId: string) => void;
  onOpenSftp?: (hostId: string, label: string) => void;
  onOpenNotes?: (hostId: string) => void;
  onOpenWebRecon?: (targetUrl: string) => void;
  onOpenApiTester?: (targetUrl: string) => void;
  onStartTunnel?: (hostId: string, ruleId: string) => void;
  onStopTunnel?: (tunnelId: string) => void;
  onOpenForwardingManager?: (hostId: string) => void;
  onClose: () => void;
}

function formatBytes(bytes?: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.floor(Math.log(bytes) / Math.log(1024));
  return `${(bytes / Math.pow(1024, i)).toFixed(1)} ${units[i]}`;
}

export const TopologyInspector: React.FC<TopologyInspectorProps> = ({
  activeEngagementId,
  selectedHost,
  selectedZone,
  selectedEdge,
  hosts,
  groups,
  zones,
  edges,
  ports,
  routes,
  credentials,
  notes,
  proxyProfiles,
  hostTunnels,
  hostRules,
  effectiveHops,
  highlightedPath,
  isPathTracing,
  onToggleTracePath,
  onSaveHost,
  onDeleteHost,
  onSaveZone,
  onDeleteZone,
  onSaveEdge,
  onDeleteEdge,
  onSavePort,
  onDeletePort,
  onAddHostInZone,
  onConnectHost,
  onSplitConnectHost,
  onOpenSftp,
  onOpenNotes,
  onOpenWebRecon,
  onOpenApiTester,
  onStartTunnel,
  onStopTunnel,
  onOpenForwardingManager,
  onClose,
}) => {
  const [tab, setTab] = useState<InspectorTab>('overview');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  // Host editor draft
  const [hLabel, setHLabel] = useState('');
  const [hAddress, setHAddress] = useState('');
  const [hPort, setHPort] = useState('22');
  const [hFQDN, setHFQDN] = useState('');
  const [hDomain, setHDomain] = useState('');
  const [hSecondary, setHSecondary] = useState('');
  const [hRoles, setHRoles] = useState<Array<Exclude<HostRole, ''>>>([]);
  const [hOS, setHOS] = useState<HostOS>('');
  const [hStatus, setHStatus] = useState<HostCompromiseStatus>('');
  const [hZoneId, setHZoneId] = useState('');
  const [hGroupId, setHGroupId] = useState('');
  const [hTags, setHTags] = useState('');
  const [hAssetOnly, setHAssetOnly] = useState(false);
  const [hSummary, setHSummary] = useState('');

  // Manual port composer
  const [newPort, setNewPort] = useState('');
  const [newProto, setNewProto] = useState<'tcp' | 'udp'>('tcp');
  const [newService, setNewService] = useState('');
  const [newProduct, setNewProduct] = useState('');
  const [expandedPortId, setExpandedPortId] = useState<string | null>(null);

  // Manual edge composer inside Paths tab
  const [newEdgePeer, setNewEdgePeer] = useState('');
  const [newEdgeDir, setNewEdgeDir] = useState<'in' | 'out'>('in');
  const [newEdgeKind, setNewEdgeKind] = useState<TopologyEdgeKind>('pivot');
  const [newEdgeLabel, setNewEdgeLabel] = useState('');
  const [newEdgePort, setNewEdgePort] = useState('');

  // Zone editor draft
  const [zName, setZName] = useState('');
  const [zKind, setZKind] = useState<TopologyZoneKind>('internal');
  const [zCIDR, setZCIDR] = useState('');
  const [zDomain, setZDomain] = useState('');
  const [zVLAN, setZVLAN] = useState('');
  const [zNotes, setZNotes] = useState('');

  // Edge editor draft
  const [eSourceId, setESourceId] = useState('');
  const [eTargetId, setETargetId] = useState('');
  const [eKind, setEKind] = useState<TopologyEdgeKind>('pivot');
  const [eLabel, setELabel] = useState('');
  const [ePort, setEPort] = useState('');
  const [eProtocol, setEProtocol] = useState('');
  const [eBidir, setEBidir] = useState(false);
  const [eNotes, setENotes] = useState('');

  useEffect(() => {
    setConfirmDeleteId(null);
    setFeedback(null);
    if (selectedHost) {
      const roles = getEffectiveHostRoles(selectedHost);
      setHLabel(selectedHost.label || '');
      setHAddress(selectedHost.address || '');
      setHPort(String(selectedHost.effectivePort || 0));
      setHFQDN(selectedHost.fqdn || '');
      setHDomain(selectedHost.domain || '');
      setHSecondary((selectedHost.secondaryIps || []).join(', '));
      setHRoles(roles);
      setHOS(selectedHost.os || '');
      setHStatus(selectedHost.compromiseStatus || '');
      setHZoneId(selectedHost.zoneId || '');
      setHGroupId(selectedHost.groupId || '');
      setHTags((selectedHost.tags || []).join(', '));
      setHAssetOnly(Boolean(selectedHost.assetOnly));
      setHSummary(selectedHost.summaryNote || '');
      setNewEdgeDir(roles.includes('pivot') ? 'out' : 'in');
      setNewEdgePeer('');
      setNewEdgeKind('pivot');
    }
  }, [selectedHost]);

  useEffect(() => {
    setConfirmDeleteId(null);
    setFeedback(null);
    if (selectedZone) {
      setZName(selectedZone.name || '');
      setZKind(selectedZone.kind || 'internal');
      setZCIDR(selectedZone.cidr || '');
      setZDomain(selectedZone.domain || '');
      setZVLAN(selectedZone.vlan || '');
      setZNotes(selectedZone.notes || '');
    }
  }, [selectedZone]);

  useEffect(() => {
    setConfirmDeleteId(null);
    setFeedback(null);
    if (selectedEdge) {
      setESourceId(selectedEdge.sourceId || '');
      setETargetId(selectedEdge.targetId || '');
      setEKind(selectedEdge.kind === 'reachable_via' ? 'pivot' : selectedEdge.kind || 'pivot');
      setELabel(selectedEdge.label || '');
      setEPort(selectedEdge.port || '');
      setEProtocol(selectedEdge.protocol || '');
      setEBidir(Boolean(selectedEdge.bidirectional));
      setENotes(selectedEdge.notes || '');
    }
  }, [selectedEdge]);

  if (!selectedHost && !selectedZone && !selectedEdge) return null;

  const nodeLabel = (id: string) => {
    if (id === 'client-node') return 'Client Workstation';
    const h = hosts.find((x) => x.id === id);
    if (h) return h.label;
    const z = zones.find((x) => x.id === id);
    if (z) return `Zone: ${z.name}`;
    return id;
  };

  // --- ZONE INSPECTOR ---
  if (selectedZone && !selectedHost) {
    const members = hosts.filter((h) => h.zoneId === selectedZone.id);
    const meta = ZONE_KIND_META[selectedZone.kind] || ZONE_KIND_META.internal;

    return (
      <aside className="network-map-inspector nowheel" role="complementary" aria-label={`Zone Details for ${selectedZone.name}`}>
        <div className="inspector-header">
          <div className="inspector-title-row">
            <CyberIcon name={meta.icon} size={15} />
            <h3 className="inspector-title">{selectedZone.name}</h3>
          </div>
          <button type="button" className="inspector-close-btn" aria-label="Close Inspector" onClick={onClose}>
            <CyberIcon name="close" size={14} />
          </button>
        </div>
        <div className="inspector-body">
          {feedback && <div className="topo-inspector-feedback">{feedback}</div>}
          <div className="topo-form-grid">
            <label className="cyber-label">
              Zone Name
              <input className="cyber-hud-input" value={zName} onChange={(e) => setZName(e.target.value)} />
            </label>
            <label className="cyber-label">
              Zone Kind
              <select className="cyber-hud-select" value={zKind} onChange={(e) => setZKind(e.target.value as TopologyZoneKind)}>
                {Object.entries(ZONE_KIND_META).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="cyber-label">
              CIDR / Subnet
              <input className="cyber-hud-input" placeholder="10.10.10.0/24" value={zCIDR} onChange={(e) => setZCIDR(e.target.value)} />
            </label>
            <label className="cyber-label">
              AD / DNS Domain
              <input className="cyber-hud-input" placeholder="corp.local" value={zDomain} onChange={(e) => setZDomain(e.target.value)} />
            </label>
            <label className="cyber-label">
              VLAN
              <input className="cyber-hud-input" placeholder="20" value={zVLAN} onChange={(e) => setZVLAN(e.target.value)} />
            </label>
          </div>
          <label className="cyber-label">
            Zone Notes
            <textarea
              className="cyber-hud-input topo-textarea"
              rows={3}
              value={zNotes}
              onChange={(e) => setZNotes(e.target.value)}
              placeholder="Firewall policy, routing notes, segmentation details..."
            />
          </label>

          <div className="inspector-field">
            <div className="topo-section-bar">
              <span className="inspector-label">Member Hosts ({members.length})</span>
              {onAddHostInZone && (
                <button
                  type="button"
                  className="topo-mini-btn"
                  onClick={() => onAddHostInZone(selectedZone.id)}
                >
                  <CyberIcon name="plus" size={11} /> Host in Zone
                </button>
              )}
            </div>
            {members.length === 0 ? (
              <div className="topo-muted-hint">No hosts assigned yet. Assign hosts in Host Overview or import Nmap XML into this zone.</div>
            ) : (
              <ul className="inspector-notes-list">
                {members.map((m) => (
                  <li key={m.id} className="topo-member-row">
                    <CyberIcon name={getRoleIconName(getEffectiveHostRoles(m))} size={12} />
                    <span>{m.label}</span>
                    <code>{m.address}</code>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
        <div className="inspector-actions topo-actions-row">
          <button
            type="button"
            className="cyber-btn cyber-btn-primary cyber-btn-sm"
            onClick={() => {
              void onSaveZone({
                ...selectedZone,
                name: zName.trim() || selectedZone.name,
                kind: zKind,
                cidr: zCIDR.trim() || undefined,
                domain: zDomain.trim() || undefined,
                vlan: zVLAN.trim() || undefined,
                notes: zNotes.trim() || undefined,
              }).then(() => setFeedback('Zone saved to Vault.'));
            }}
          >
            <CyberIcon name="save" size={12} /> Save Zone
          </button>
          <button
            type="button"
            className="cyber-btn cyber-btn-danger cyber-btn-sm"
            onClick={() => {
              if (confirmDeleteId === selectedZone.id) {
                void onDeleteZone(selectedZone.id);
              } else {
                setConfirmDeleteId(selectedZone.id);
              }
            }}
          >
            <CyberIcon name="trash" size={12} />
            {confirmDeleteId === selectedZone.id ? 'Confirm?' : 'Delete'}
          </button>
        </div>
      </aside>
    );
  }

  // --- EDGE INSPECTOR ---
  if (selectedEdge && !selectedHost) {
    const editableKinds: TopologyEdgeKind[] = PRIMARY_EDGE_KINDS.includes(eKind)
      ? PRIMARY_EDGE_KINDS
      : [...PRIMARY_EDGE_KINDS, eKind];
    const srcLabel = nodeLabel(eSourceId);
    const dstLabel = nodeLabel(eTargetId);

    return (
      <aside className="network-map-inspector nowheel" role="complementary" aria-label="Topology Link Details">
        <div className="inspector-header">
          <div className="inspector-title-row">
            <CyberIcon name="route" size={15} />
            <h3 className="inspector-title">Link Inspector</h3>
          </div>
          <button type="button" className="inspector-close-btn" aria-label="Close Inspector" onClick={onClose}>
            <CyberIcon name="close" size={14} />
          </button>
        </div>
        <div className="inspector-body">
          {feedback && <div className="topo-inspector-feedback">{feedback}</div>}
          <div className="topo-link-summary">
            <span className="topo-link-endpoint">{srcLabel}</span>
            <CyberIcon name={eBidir ? 'arrow-left-right' : 'arrow-right'} size={13} />
            <span className="topo-link-endpoint">{dstLabel}</span>
            <button
              type="button"
              className="topo-mini-btn topo-swap-btn"
              aria-label="Swap Link Direction"
              title="Swap source and target direction"
              onClick={() => {
                const prevSrc = eSourceId;
                setESourceId(eTargetId);
                setETargetId(prevSrc);
              }}
            >
              <CyberIcon name="swap" size={11} /> Swap
            </button>
          </div>
          <div className="topo-link-reading">
            {formatEdgeReading(eKind, srcLabel, dstLabel, ePort, eBidir)}
          </div>
          <div className="topo-form-grid">
            <label className="cyber-label">
              Relationship Type
              <select
                className="cyber-hud-select"
                value={eKind}
                onChange={(e) => {
                  const next = e.target.value as TopologyEdgeKind;
                  setEKind(next);
                  if (next === 'ad_trust') setEBidir(true);
                }}
              >
                {editableKinds.map((k) => (
                  <option key={k} value={k}>
                    {EDGE_KIND_META[k].label}
                  </option>
                ))}
              </select>
            </label>
            <label className="cyber-label">
              Label
              <input className="cyber-hud-input" placeholder="ligolo0 / SQL allow" value={eLabel} onChange={(e) => setELabel(e.target.value)} />
            </label>
            <label className="cyber-label">
              Port
              <input className="cyber-hud-input" placeholder="1433 / 445" value={ePort} onChange={(e) => setEPort(e.target.value)} />
            </label>
            <label className="cyber-label">
              Protocol
              <input className="cyber-hud-input" placeholder="tcp / udp" value={eProtocol} onChange={(e) => setEProtocol(e.target.value)} />
            </label>
          </div>
          <label className="webrecon-toggle-chip">
            <input type="checkbox" checked={eBidir} onChange={(e) => setEBidir(e.target.checked)} />
            <span>BIDIRECTIONAL (e.g. Two-Way AD Trust)</span>
          </label>
          <label className="cyber-label">
            Notes
            <textarea className="cyber-hud-input topo-textarea" rows={3} value={eNotes} onChange={(e) => setENotes(e.target.value)} />
          </label>
        </div>
        <div className="inspector-actions topo-actions-row">
          <button
            type="button"
            className="cyber-btn cyber-btn-primary cyber-btn-sm"
            onClick={() => {
              void onSaveEdge({
                ...selectedEdge,
                sourceId: eSourceId,
                targetId: eTargetId,
                kind: eKind,
                label: eLabel.trim() || undefined,
                port: ePort.trim() || undefined,
                protocol: eProtocol.trim() || undefined,
                bidirectional: eBidir,
                notes: eNotes.trim() || undefined,
              }).then(() => setFeedback('Link saved.'));
            }}
          >
            <CyberIcon name="save" size={12} /> Save Link
          </button>
          <button
            type="button"
            className="cyber-btn cyber-btn-danger cyber-btn-sm"
            onClick={() => {
              if (confirmDeleteId === selectedEdge.id) {
                void onDeleteEdge(selectedEdge.id);
              } else {
                setConfirmDeleteId(selectedEdge.id);
              }
            }}
          >
            <CyberIcon name="trash" size={12} />
            {confirmDeleteId === selectedEdge.id ? 'Confirm?' : 'Delete'}
          </button>
        </div>
      </aside>
    );
  }

  // --- HOST INSPECTOR ---
  if (!selectedHost) return null;
  const hostRoles = getEffectiveHostRoles(selectedHost);
  const hostPorts = ports
    .filter((p) => p.hostId === selectedHost.id)
    .sort((a, b) => a.port - b.port);
  const hostEdges = edges.filter((e) => e.sourceId === selectedHost.id || e.targetId === selectedHost.id);
  const incomingAccessEdges = edges.filter(
    (e) =>
      (e.targetId === selectedHost.id || (selectedHost.zoneId && e.targetId === selectedHost.zoneId)) &&
      (e.kind === 'pivot' || e.kind === 'reachable_via' || e.kind === 'firewall_allow' || e.kind === 'lateral_path')
  );
  const pivotIncomingSources = incomingAccessEdges.filter((e) => e.sourceId !== 'client-node');
  const hasDirectIncoming = incomingAccessEdges.some((e) => e.sourceId === 'client-node');
  const hostNotes = notes.filter((n) => n.hostId === selectedHost.id);
  const hostCreds = credentials.filter(
    (c) => c.hostId === selectedHost.id || (!c.hostId && activeEngagementId && c.engagementId === activeEngagementId)
  );
  const hostZone = zones.find((z) => z.id === selectedHost.zoneId);
  const coveringRoutes = routes.filter((r) => {
    if (r.relayHostId === selectedHost.id || r.hops?.includes(selectedHost.id)) return true;
    if (hostZone?.cidr && r.subnets?.some((s) => s.trim() === hostZone.cidr?.trim())) return true;
    return false;
  });

  const webPort = hostPorts.find((p) => [443, 8443, 80, 8080].includes(p.port));
  const webScheme = webPort && (webPort.port === 443 || webPort.port === 8443 || webPort.service.includes('https')) ? 'https' : 'http';
  const webUrl = `${webScheme}://${selectedHost.fqdn || selectedHost.address}${webPort && webPort.port !== 80 && webPort.port !== 443 ? `:${webPort.port}` : ''}`;

  const profile = selectedHost.proxyProfileId
    ? proxyProfiles.find((p) => p.id === selectedHost.proxyProfileId)
    : undefined;

  const reachabilityStatus: { mode: 'pivot' | 'direct' | 'unlinked'; title: string; detail: string } =
    pivotIncomingSources.length > 0 || effectiveHops.length > 0 || coveringRoutes.length > 0
      ? {
          mode: 'pivot',
          title: 'REACHABLE VIA PIVOT',
          detail: [
            ...pivotIncomingSources.map((e) => nodeLabel(e.sourceId)),
            ...coveringRoutes.map((r) => `${r.name} (${r.tool || r.kind})`),
            ...effectiveHops.map((hop) => nodeLabel(hop)),
          ]
            .filter((v, i, arr) => Boolean(v) && arr.indexOf(v) === i)
            .join(', '),
        }
      : hasDirectIncoming || !selectedHost.assetOnly
        ? {
            mode: 'direct',
            title: 'DIRECT FROM WORKSTATION',
            detail: 'Reachable directly from DoubleAgent Client without an intermediate pivot.',
          }
        : {
            mode: 'unlinked',
            title: 'UNLINKED ASSET',
            detail: 'Add a connection below (Direct from Workstation or via a Pivot host).',
          };

  const pendingEdgeSrc = newEdgeDir === 'in' ? newEdgePeer : selectedHost.id;
  const pendingEdgeDst = newEdgeDir === 'in' ? selectedHost.id : newEdgePeer;

  return (
    <aside className="network-map-inspector nowheel" role="complementary" aria-label={`Host Details for ${selectedHost.label}`}>
      <div className="inspector-header">
        <div className="inspector-title-row">
          <CyberIcon name={getRoleIconName(hostRoles)} size={15} />
          <h3 className="inspector-title">{selectedHost.label}</h3>
        </div>
        <button type="button" className="inspector-close-btn" aria-label="Close Inspector" title="Close Inspector" onClick={onClose}>
          <CyberIcon name="close" size={14} />
        </button>
      </div>

      {/* Tab strip */}
      <div className="topo-inspector-tabs" role="tablist" aria-label="Host Inspector Sections">
        <button type="button" role="tab" aria-selected={tab === 'overview'} className={`topo-inspector-tab ${tab === 'overview' ? 'is-active' : ''}`} onClick={() => setTab('overview')}>
          OVERVIEW
        </button>
        <button type="button" role="tab" aria-selected={tab === 'ports'} className={`topo-inspector-tab ${tab === 'ports' ? 'is-active' : ''}`} onClick={() => setTab('ports')}>
          PORTS ({hostPorts.length})
        </button>
        <button type="button" role="tab" aria-selected={tab === 'paths'} className={`topo-inspector-tab ${tab === 'paths' ? 'is-active' : ''}`} onClick={() => setTab('paths')}>
          PATHS ({hostEdges.length + hostTunnels.length})
        </button>
        <button type="button" role="tab" aria-selected={tab === 'creds'} className={`topo-inspector-tab ${tab === 'creds' ? 'is-active' : ''}`} onClick={() => setTab('creds')}>
          CREDS ({hostCreds.length})
        </button>
      </div>

      <div className="inspector-body">
        {feedback && <div className="topo-inspector-feedback">{feedback}</div>}

        {tab === 'overview' && (
          <>
            <div className="topo-form-grid">
              <label className="cyber-label">
                Label / Hostname
                <input className="cyber-hud-input" value={hLabel} onChange={(e) => setHLabel(e.target.value)} />
              </label>
              <label className="cyber-label">
                Primary IP / Addr
                <input className="cyber-hud-input" value={hAddress} onChange={(e) => setHAddress(e.target.value)} />
              </label>
              <label className="cyber-label">
                FQDN
                <input className="cyber-hud-input" placeholder="dc01.corp.local" value={hFQDN} onChange={(e) => setHFQDN(e.target.value)} />
              </label>
              <label className="cyber-label">
                Domain / Realm
                <input className="cyber-hud-input" placeholder="corp.local" value={hDomain} onChange={(e) => setHDomain(e.target.value)} />
              </label>
              <label className="cyber-label">
                OS
                <select className="cyber-hud-select" value={hOS} onChange={(e) => setHOS(e.target.value as HostOS)}>
                  <option value="">Unknown</option>
                  {Object.entries(OS_META).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="cyber-label">
                Status
                <select className="cyber-hud-select" value={hStatus} onChange={(e) => setHStatus(e.target.value as HostCompromiseStatus)}>
                  <option value="">None</option>
                  {Object.entries(COMPROMISE_META).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="cyber-label">
                Network Zone
                <select className="cyber-hud-select" value={hZoneId} onChange={(e) => setHZoneId(e.target.value)}>
                  <option value="">Unassigned</option>
                  {zones.map((z) => (
                    <option key={z.id} value={z.id}>
                      {z.name} {z.cidr ? `(${z.cidr})` : ''}
                    </option>
                  ))}
                </select>
              </label>
              <label className="cyber-label">
                SSH Port
                <input className="cyber-hud-input" type="number" min={0} max={65535} value={hPort} onChange={(e) => setHPort(e.target.value)} />
              </label>
              <label className="cyber-label">
                Vault Folder
                <select className="cyber-hud-select" value={hGroupId} onChange={(e) => setHGroupId(e.target.value)}>
                  <option value="">Root</option>
                  {groups.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <div className="cyber-label">
              <span>Roles (Multi-Select)</span>
              <div className="topo-role-picker" role="group" aria-label="Host Roles">
                {(Object.entries(ROLE_META) as Array<[Exclude<HostRole, ''>, { label: string; shortLabel: string; icon: import('./CyberIcon').CyberIconName }]>).map(([k, v]) => {
                  const isSelected = hRoles.includes(k);
                  return (
                    <button
                      key={k}
                      type="button"
                      aria-pressed={isSelected}
                      className={`topo-role-toggle-chip ${isSelected ? 'is-selected' : ''}`}
                      onClick={() => {
                        setHRoles((prev) =>
                          prev.includes(k) ? prev.filter((item) => item !== k) : [...prev, k]
                        );
                      }}
                    >
                      <CyberIcon name={v.icon} size={11} />
                      <span>{v.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
            <label className="cyber-label">
              Secondary IPs (Dual-Homed, comma-separated)
              <input className="cyber-hud-input" placeholder="172.16.20.2, 10.20.0.5" value={hSecondary} onChange={(e) => setHSecondary(e.target.value)} />
            </label>
            <label className="cyber-label">
              Tags
              <input className="cyber-hud-input" placeholder="dc, tier-0, dmz" value={hTags} onChange={(e) => setHTags(e.target.value)} />
            </label>
            <label className="webrecon-toggle-chip">
              <input type="checkbox" checked={hAssetOnly} onChange={(e) => setHAssetOnly(e.target.checked)} />
              <span>Asset Only (Non-SSH — hide root@ip:22 on card)</span>
            </label>
            <label className="cyber-label">
              Quick Summary Note
              <textarea className="cyber-hud-input topo-textarea" rows={3} value={hSummary} onChange={(e) => setHSummary(e.target.value)} placeholder="Key findings, access notes, pivot role..." />
            </label>

            <div className="topo-actions-row">
              <button
                type="button"
                className="cyber-btn cyber-btn-primary cyber-btn-sm"
                onClick={() => {
                  void onSaveHost({
                    id: selectedHost.id,
                    label: hLabel.trim() || selectedHost.label,
                    address: hAddress.trim() || selectedHost.address,
                    port: Number(hPort) || 0,
                    groupId: hGroupId || undefined,
                    identityId: selectedHost.identityId || undefined,
                    engagementId: selectedHost.engagementId || activeEngagementId || undefined,
                    tags: hTags.split(',').map((t) => t.trim()).filter(Boolean),
                    color: selectedHost.color,
                    fqdn: hFQDN.trim() || undefined,
                    domain: hDomain.trim() || undefined,
                    secondaryIps: hSecondary.split(',').map((s) => s.trim()).filter(Boolean),
                    os: hOS || undefined,
                    role: hRoles[0] || undefined,
                    roles: hRoles,
                    compromiseStatus: hStatus || undefined,
                    zoneId: hZoneId || undefined,
                    summaryNote: hSummary.trim() || undefined,
                    assetOnly: hAssetOnly,
                  }).then(() => setFeedback('Host metadata saved to Vault.'));
                }}
              >
                <CyberIcon name="save" size={12} /> Save Host
              </button>
              <button
                type="button"
                className="cyber-btn cyber-btn-danger cyber-btn-sm"
                onClick={() => {
                  if (confirmDeleteId === selectedHost.id) {
                    void onDeleteHost(selectedHost.id);
                  } else {
                    setConfirmDeleteId(selectedHost.id);
                  }
                }}
              >
                <CyberIcon name="trash" size={12} />
                {confirmDeleteId === selectedHost.id ? 'Confirm?' : 'Delete'}
              </button>
            </div>
          </>
        )}

        {tab === 'ports' && (
          <>
            <div className="topo-port-add-box">
              <div className="topo-port-add-row">
                <input className="cyber-hud-input" type="number" min={1} max={65535} placeholder="Port" aria-label="New Port Number" value={newPort} onChange={(e) => setNewPort(e.target.value)} />
                <select className="cyber-hud-select" aria-label="New Port Protocol" value={newProto} onChange={(e) => setNewProto(e.target.value as 'tcp' | 'udp')}>
                  <option value="tcp">TCP</option>
                  <option value="udp">UDP</option>
                </select>
                <input className="cyber-hud-input" placeholder="Service (https)" aria-label="New Port Service" value={newService} onChange={(e) => setNewService(e.target.value)} />
              </div>
              <div className="topo-port-add-row">
                <input className="cyber-hud-input" placeholder="Product / Version (optional)" value={newProduct} onChange={(e) => setNewProduct(e.target.value)} />
                <button
                  type="button"
                  className="cyber-btn cyber-btn-primary cyber-btn-sm"
                  onClick={() => {
                    const portNum = Number(newPort);
                    if (!portNum || portNum < 1 || portNum > 65535) return;
                    void onSavePort({
                      id: '',
                      hostId: selectedHost.id,
                      engagementId: selectedHost.engagementId || activeEngagementId || undefined,
                      port: portNum,
                      protocol: newProto,
                      service: newService.trim() || 'unknown',
                      product: newProduct.trim() || undefined,
                      state: 'open',
                      source: 'manual',
                    }).then(() => {
                      setNewPort('');
                      setNewService('');
                      setNewProduct('');
                      setFeedback(`Added port ${portNum}/${newProto}.`);
                    });
                  }}
                >
                  <CyberIcon name="plus" size={11} /> Add Port
                </button>
              </div>
            </div>

            {hostPorts.length === 0 ? (
              <div className="topo-muted-hint">No open ports recorded yet. Add manually or import an Nmap port scan (-oX).</div>
            ) : (
              <div className="topo-ports-list">
                {hostPorts.map((pf) => {
                  const hasScripts = Boolean(pf.scriptResults && pf.scriptResults.length > 0);
                  const isExp = expandedPortId === pf.id;
                  return (
                    <div key={pf.id} className="topo-port-row">
                      <div className="topo-port-row-top">
                        <code className="topo-port-num">{pf.port}/{pf.protocol}</code>
                        <span className="topo-port-svc">{pf.service}</span>
                        <span className="topo-port-src">{pf.source}</span>
                        {hasScripts && (
                          <button type="button" className="topo-mini-btn" onClick={() => setExpandedPortId(isExp ? null : pf.id)}>
                            NSE ({pf.scriptResults?.length})
                          </button>
                        )}
                        <button type="button" className="topo-mini-btn is-danger" aria-label={`Delete port ${pf.port}`} onClick={() => void onDeletePort(pf.id)}>
                          <CyberIcon name="trash" size={11} />
                        </button>
                      </div>
                      {(pf.product || pf.version) && (
                        <div className="topo-port-ver">
                          {[pf.product, pf.version].filter(Boolean).join(' ')}
                        </div>
                      )}
                      {isExp && pf.scriptResults && (
                        <div className="topo-nse-box">
                          {pf.scriptResults.map((sr) => (
                            <div key={sr.id}>
                              <strong>{sr.id}</strong>
                              <pre className="webrecon-code-pre">{sr.output}</pre>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </>
        )}

        {tab === 'paths' && (
          <>
            <div className="topo-section-bar">
              <span className="inspector-label">Reachability Path</span>
              <button
                type="button"
                className={`cyber-btn cyber-btn-sm ${isPathTracing ? 'cyber-btn-primary' : 'cyber-btn-secondary'}`}
                onClick={() => onToggleTracePath(selectedHost.id)}
              >
                <CyberIcon name="route" size={12} />
                {isPathTracing ? 'Clear Trace' : 'Trace Path'}
              </button>
            </div>

            <div className={`topo-reachability-banner is-${reachabilityStatus.mode}`}>
              <strong>{reachabilityStatus.title}</strong>
              <span>{reachabilityStatus.detail}</span>
            </div>

            {highlightedPath && highlightedPath.steps.length > 0 ? (
              <div className="topo-path-chain">
                {highlightedPath.steps.map((s, idx) => (
                  <span key={`${s.id}-${idx}`} className="topo-path-step">
                    {idx > 0 && <CyberIcon name="arrow-right" size={11} />}
                    <span>
                      {s.label}
                      {s.via ? ` (${s.via})` : ''}
                    </span>
                  </span>
                ))}
              </div>
            ) : (
              <div className="topo-muted-hint">
                Click <strong>Trace Path</strong> to highlight the shortest route from Client Workstation across pivots and zones.
              </div>
            )}

            {coveringRoutes.length > 0 && (
              <div className="inspector-field">
                <span className="inspector-label">Pivot Routes ({coveringRoutes.length})</span>
                {coveringRoutes.map((r) => (
                  <div key={r.id} className="topo-route-pill">
                    <CyberIcon name="pivot-hop" size={12} />
                    <span>{r.name} ({r.tool || r.kind})</span>
                    {r.subnets && r.subnets.length > 0 && <code>{r.subnets.join(', ')}</code>}
                  </div>
                ))}
              </div>
            )}

            {(effectiveHops.length > 0 || profile) && (
              <div className="inspector-field">
                <span className="inspector-label">
                  {profile ? `Proxy Profile: ${profile.name} (${profile.type})` : 'ProxyJump Chain'}
                </span>
                <div className="inspector-jump-chain">
                  {effectiveHops.map((hop, i) => (
                    <span key={`${hop}-${i}`} className="inspector-jump-badge">
                      Hop {i + 1}: {nodeLabel(hop)}
                    </span>
                  ))}
                </div>
              </div>
            )}

            {/* Modeled Edges + Quick Add */}
            <div className="inspector-field">
              <span className="inspector-label">Modeled Links ({hostEdges.length})</span>
              {hostEdges.map((e) => {
                const eMeta = EDGE_KIND_META[e.kind] || EDGE_KIND_META.info;
                return (
                  <div key={e.id} className="topo-edge-list-row">
                    <span className="topo-edge-row-main">
                      <span className="topo-edge-kind-chip">{eMeta.shortLabel}</span>
                      <span>
                        {nodeLabel(e.sourceId)} {e.bidirectional ? '<->' : '->'} {nodeLabel(e.targetId)}
                        {e.label ? ` · ${e.label}` : ''}
                        {e.port ? ` :${e.port}` : ''}
                      </span>
                    </span>
                    <button type="button" className="topo-mini-btn is-danger" aria-label={`Delete link ${e.id}`} onClick={() => void onDeleteEdge(e.id)}>
                      <CyberIcon name="trash" size={11} />
                    </button>
                  </div>
                );
              })}
              <div className="topo-port-add-box">
                <div className="topo-dir-toggle" role="group" aria-label="Connection Direction">
                  <button
                    type="button"
                    aria-pressed={newEdgeDir === 'in'}
                    className={`topo-dir-btn ${newEdgeDir === 'in' ? 'is-active' : ''}`}
                    onClick={() => setNewEdgeDir('in')}
                  >
                    Reachable via ←
                  </button>
                  <button
                    type="button"
                    aria-pressed={newEdgeDir === 'out'}
                    className={`topo-dir-btn ${newEdgeDir === 'out' ? 'is-active' : ''}`}
                    onClick={() => setNewEdgeDir('out')}
                  >
                    Can reach →
                  </button>
                </div>
                <div className="topo-form-grid">
                  <select
                    aria-label="Connection Type"
                    className="cyber-hud-select"
                    value={newEdgeKind}
                    onChange={(e) => setNewEdgeKind(e.target.value as TopologyEdgeKind)}
                  >
                    {PRIMARY_EDGE_KINDS.map((k) => (
                      <option key={k} value={k}>
                        {EDGE_KIND_META[k].label}
                      </option>
                    ))}
                  </select>
                  <select
                    aria-label="Connection Peer Node"
                    className="cyber-hud-select"
                    value={newEdgePeer}
                    onChange={(e) => setNewEdgePeer(e.target.value)}
                  >
                    <option value="">Select Node / Zone...</option>
                    <option value="client-node">DoubleAgent Client (Direct from Workstation)</option>
                    {zones.map((z) => (
                      <option key={z.id} value={z.id}>
                        [Zone] {z.name}
                      </option>
                    ))}
                    {hosts
                      .filter((h) => h.id !== selectedHost.id)
                      .map((h) => (
                        <option key={h.id} value={h.id}>
                          {h.label} ({h.address})
                        </option>
                      ))}
                  </select>
                </div>
                {newEdgePeer && (
                  <div className="topo-link-reading">
                    {formatEdgeReading(
                      newEdgeKind,
                      nodeLabel(pendingEdgeSrc),
                      nodeLabel(pendingEdgeDst),
                      newEdgePort,
                      newEdgeKind === 'ad_trust'
                    )}
                  </div>
                )}
                <div className="topo-port-add-row">
                  <input className="cyber-hud-input" placeholder="Label (e.g. Ligolo / WinRM)" value={newEdgeLabel} onChange={(e) => setNewEdgeLabel(e.target.value)} />
                  <input className="cyber-hud-input" placeholder="Port" value={newEdgePort} onChange={(e) => setNewEdgePort(e.target.value)} />
                  <button
                    type="button"
                    className="cyber-btn cyber-btn-secondary cyber-btn-sm"
                    disabled={!newEdgePeer}
                    onClick={() => {
                      void onSaveEdge({
                        id: '',
                        engagementId: selectedHost.engagementId || activeEngagementId || undefined,
                        sourceId: pendingEdgeSrc,
                        targetId: pendingEdgeDst,
                        kind: newEdgeKind,
                        label: newEdgeLabel.trim() || undefined,
                        port: newEdgePort.trim() || undefined,
                        bidirectional: newEdgeKind === 'ad_trust',
                        source: 'manual',
                      }).then(() => {
                        setNewEdgePeer('');
                        setNewEdgeLabel('');
                        setNewEdgePort('');
                        setFeedback('Link added.');
                      });
                    }}
                  >
                    <CyberIcon name="plus" size={11} /> Add Link
                  </button>
                </div>
              </div>
            </div>

            {/* Existing Tunnel Routing Matrix */}
            <div className="inspector-field inspector-tunnel-matrix-field">
              <div className="inspector-matrix-header">
                <div className="matrix-header-title">
                  <span className="hud-corner-bracket">{'///'}</span>
                  <span className="inspector-label">TUNNEL ROUTING MATRIX</span>
                </div>
                {onOpenForwardingManager && (
                  <button type="button" className="inspector-new-tunnel-link" onClick={() => onOpenForwardingManager(selectedHost.id)}>
                    + NEW TUNNEL
                  </button>
                )}
              </div>

              {hostTunnels.length > 0 && (
                <div className="inspector-tunnels-group">
                  <div className="inspector-group-title">
                    <span className="hud-dot live" /> ACTIVE TUNNELS ({hostTunnels.length})
                  </div>
                  {hostTunnels.map((t) => (
                    <div key={t.id} className="inspector-tunnel-card active">
                      <div className="tunnel-card-header">
                        <span className="tunnel-card-badge active">
                          -{t.type} {t.type === 'L' ? 'LOCAL FORWARD' : t.type === 'R' ? 'REMOTE FORWARD' : 'DYNAMIC SOCKS5'}
                        </span>
                        <span className="tunnel-live-indicator">
                          <CyberIcon name="record" size={12} /> LIVE
                        </span>
                      </div>
                      <div className="tunnel-telemetry-bar">
                        <span className="telemetry-item">Conns: <strong>{t.activeConns}</strong></span>
                        <span className="telemetry-item">In: <strong>{formatBytes(t.bytesIn)}</strong></span>
                        <span className="telemetry-item">Out: <strong>{formatBytes(t.bytesOut)}</strong></span>
                      </div>
                      {onStopTunnel && (
                        <div className="tunnel-card-actions">
                          <button type="button" className="hud-btn-danger" onClick={() => onStopTunnel(t.id)}>
                            <CyberIcon name="stop" size={14} /> STOP TUNNEL
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {hostRules.filter((r) => !hostTunnels.some((t) => t.ruleId === r.id)).map((r) => (
                <div key={r.id} className="inspector-tunnel-card standby">
                  <div className="tunnel-card-header">
                    <span className="tunnel-card-badge standby">
                      -{r.type} {r.label || r.type} (:{r.bindPort})
                    </span>
                    <span className="tunnel-standby-indicator">STANDBY</span>
                  </div>
                  <div className="tunnel-card-actions">
                    <button type="button" className="hud-btn-primary" onClick={() => onStartTunnel?.(selectedHost.id, r.id)}>
                      <CyberIcon name="play" size={14} /> START TUNNEL
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </>
        )}

        {tab === 'creds' && (
          <>
            <div className="inspector-field">
              <span className="inspector-label">Credentials ({hostCreds.length})</span>
              {hostCreds.length === 0 ? (
                <div className="topo-muted-hint">No credentials linked to this host or engagement yet.</div>
              ) : (
                <div className="topo-creds-list">
                  {hostCreds.map((c) => (
                    <div key={c.id} className="topo-cred-row">
                      <strong>{c.realm ? `${c.realm}\\` : ''}{c.username}</strong>
                      <span className="topo-port-src">{c.category}</span>
                      <span className="topo-muted-hint">{c.label} (secret in Vault)</span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="inspector-field">
              <span className="inspector-label">Associated Notes ({hostNotes.length})</span>
              {hostNotes.length === 0 ? (
                <div className="topo-muted-hint">No host notes yet.</div>
              ) : (
                <ul className="inspector-notes-list">
                  {hostNotes.map((n) => (
                    <li key={n.id}>
                      <button type="button" className="inspector-note-link" onClick={() => onOpenNotes?.(selectedHost.id)}>
                        <CyberIcon name="file" size={13} /> {n.title}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </>
        )}
      </div>

      {/* Footer quick actions */}
      <div className="inspector-actions">
        {!selectedHost.assetOnly && (
          <div className="topo-actions-row">
            <button type="button" className="btn-primary" onClick={() => onConnectHost?.(selectedHost.id)}>
              <CyberIcon name="bolt" size={13} /> Connect SSH
            </button>
            <button type="button" className="btn-secondary" onClick={() => onSplitConnectHost?.(selectedHost.id)}>
              <CyberIcon name="split-h" size={13} /> Split
            </button>
            <button type="button" className="btn-secondary" onClick={() => onOpenSftp?.(selectedHost.id, selectedHost.label)}>
              <CyberIcon name="folder" size={13} /> SFTP
            </button>
          </div>
        )}
        <div className="topo-actions-row">
          <button type="button" className="btn-secondary" onClick={() => onOpenNotes?.(selectedHost.id)}>
            <CyberIcon name="note" size={13} /> Host Notes
          </button>
          {onOpenWebRecon && (
            <button type="button" className="btn-secondary" onClick={() => onOpenWebRecon(webUrl)}>
              <CyberIcon name="radar" size={13} /> Web Recon
            </button>
          )}
          {onOpenApiTester && (
            <button type="button" className="btn-secondary" onClick={() => onOpenApiTester(webUrl)}>
              <CyberIcon name="globe" size={13} /> API Tester
            </button>
          )}
        </div>
      </div>
    </aside>
  );
};
