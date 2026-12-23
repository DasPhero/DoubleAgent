import type React from 'react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import ReactFlow, {
  Background,
  BackgroundVariant,
  type Connection,
  ConnectionMode,
  Controls,
  type Edge,
  Handle,
  MarkerType,
  MiniMap,
  type Node,
  type NodeProps,
  type OnConnectStartParams,
  PanOnScrollMode,
  Position,
  type ReactFlowInstance,
  useEdgesState,
  useNodesState,
} from 'reactflow';
import 'reactflow/dist/style.css';
import { CyberIcon } from './CyberIcon';
import { TopologyZoneNode } from './TopologyZoneNode';
import { TopologyInspector } from './TopologyInspector';
import {
  COMPROMISE_META,
  EDGE_KIND_META,
  OS_META,
  PRIMARY_EDGE_KINDS,
  ROLE_META,
  ZONE_KIND_META,
  type RectBox,
  buildTopologySVG,
  computeExpandedZoneBounds,
  computeShortestReachabilityPath,
  downloadPngFromSvg,
  downloadSvgFile,
  findDropTargetZoneId,
  formatEdgeReading,
  getEffectiveHostRoles,
  getRoleIconName,
} from './TopologyExport';
import type { ForwardRule, ForwardTunnelStatus } from '../types/forward';
import type { NotePage } from '../types/note';
import type { CredentialEntry } from '../types/pentest';
import type { ProxyProfileSummary } from '../types/proxy';
import type {
  HostRole,
  PortFinding,
  TopologyAttachedAgent,
  TopologyEdgeKind,
  TopologyFilterMode,
  TopologyGroupItem,
  TopologyHostItem,
  TopologyHostRecord,
  TopologyLayoutMode,
  TopologyNodeData,
  TopologyNodePosition,
  TopologyServiceChip,
  TopologySnapshot,
  TopologyStats,
  TopologyZoneKind,
  TopologyZoneNodeData,
  WailsTopologyBindings,
} from '../types/networkMap';

function getZoneRectFromNode(
  n: Node,
  fallbackZone?: { x: number; y: number; width: number; height: number }
): RectBox {
  const rawW = Number(n.style?.width ?? n.width ?? fallbackZone?.width ?? 480);
  const rawH = Number(n.style?.height ?? n.height ?? fallbackZone?.height ?? 350);
  return {
    x: n.position.x,
    y: n.position.y,
    width: Number.isFinite(rawW) && rawW > 0 ? rawW : 480,
    height: Number.isFinite(rawH) && rawH > 0 ? rawH : 350,
  };
}

function buildHostSavePayload(h: TopologyHostItem, zoneIdOverride: string | undefined): TopologyHostRecord {
  return {
    id: h.id,
    label: h.label,
    address: h.address,
    port: h.assetOnly ? 0 : h.effectivePort || 22,
    groupId: h.groupId || undefined,
    identityId: h.identityId || undefined,
    engagementId: h.engagementId || undefined,
    tags: h.tags,
    color: h.color,
    jumpChain: h.jumpChain,
    proxyProfileId: h.proxyProfileId || undefined,
    proxyCommand: h.proxyCommand || undefined,
    fqdn: h.fqdn || undefined,
    domain: h.domain || undefined,
    secondaryIps: h.secondaryIps,
    os: h.os || undefined,
    role: h.role || undefined,
    roles: h.roles,
    compromiseStatus: h.compromiseStatus || undefined,
    zoneId: zoneIdOverride,
    summaryNote: h.summaryNote || undefined,
    assetOnly: h.assetOnly,
  };
}

function getTopologyBindings(): WailsTopologyBindings | undefined {
  const w = window as unknown as { go?: { main?: { App?: WailsTopologyBindings } } };
  return w.go?.main?.App;
}

const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', '0.0.0.0']);
const DEFAULT_EDGE_OPTIONS = { zIndex: 5 };
const CONNECTION_LINE_STYLE: React.CSSProperties = {
  stroke: '#ffaa00',
  strokeWidth: 2.4,
  strokeDasharray: '6,4',
};

export function isTunnelMatchingHost(
  tun: ForwardTunnelStatus,
  hostId: string,
  hostAddress: string,
  forwardRules?: ForwardRule[]
): boolean {
  const matchedRule = tun.ruleId && forwardRules
    ? forwardRules.find((r) => r.id === tun.ruleId)
    : undefined;
  const ownerHostId = tun.hostId || matchedRule?.hostId || '';
  if (ownerHostId) {
    return ownerHostId === hostId;
  }
  const target = (tun.targetHost || '').trim().toLowerCase();
  const addr = (hostAddress || '').trim().toLowerCase();
  if (!target || !addr || LOOPBACK_HOSTS.has(target)) {
    return false;
  }
  return target === addr;
}

export function formatBytes(bytes?: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.floor(Math.log(bytes) / Math.log(1024));
  return `${(bytes / Math.pow(1024, i)).toFixed(1)} ${units[i]}`;
}

export function formatTunnelRoute(tun: ForwardTunnelStatus, hostLabel: string, originLabel = 'Client'): string {
  const rawTarget = (tun.targetHost || '').trim();
  const displayTarget = rawTarget && !LOOPBACK_HOSTS.has(rawTarget.toLowerCase()) ? rawTarget : hostLabel;
  if (tun.type === 'L') return `${originLabel}:${tun.bindPort} -> ${displayTarget}:${tun.targetPort || 'dyn'} (-L)`;
  if (tun.type === 'R') return `${hostLabel}:${tun.bindPort} -> ${originLabel}:${tun.targetPort || 'dyn'} (-R)`;
  return `${originLabel}:${tun.bindPort} -> ${hostLabel} (-D SOCKS5)`;
}

export function formatRuleRoute(rule: ForwardRule, hostLabel: string): string {
  if (rule.type === 'L') return `Client:${rule.bindPort} -> ${hostLabel}:${rule.targetPort || 'dyn'} (-L)`;
  if (rule.type === 'R') return `${hostLabel}:${rule.bindPort} -> Client:${rule.targetPort || 'dyn'} (-R)`;
  return `Client:${rule.bindPort} -> ${hostLabel} (-D SOCKS5)`;
}

function extractSubnetCidr(address?: string): string {
  if (!address) return 'Default Network';
  const ipv4Match = address.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    return `${ipv4Match[1]}.${ipv4Match[2]}.${ipv4Match[3]}.0/24`;
  }
  return 'Cloud & Hostname Subnet';
}

export function getEffectiveJumpHopsForHost(
  h: TopologyHostItem,
  proxyProfiles?: ProxyProfileSummary[]
): string[] {
  if (h.jumpChain && h.jumpChain.length > 0) return h.jumpChain;
  if (h.proxyProfileId && proxyProfiles) {
    const profile = proxyProfiles.find((p) => p.id === h.proxyProfileId);
    if (profile) {
      if (profile.type === 'jump' && profile.jumpHostIds && profile.jumpHostIds.length > 0) return profile.jumpHostIds;
      if (profile.type === 'socks5' && profile.socksAddress) return [`SOCKS5: ${profile.socksAddress}`];
      if (profile.type === 'command' && profile.command) return [`ProxyCmd: ${profile.command}`];
    }
  }
  return EMPTY_STRINGS;
}

// ---------------------------------------------------------
// Custom React Flow Node: Extended Host / Asset Card
// ---------------------------------------------------------
export const HostNodeComponent: React.FC<NodeProps<TopologyNodeData>> = ({ data, selected }) => {
  const isSessionActive = data.status === 'active';
  const isTunnelActive = data.status === 'tunnel';
  const hostId = data.hostId;
  const roles = getEffectiveHostRoles(data);
  const roleTitle = roles.length > 0 ? `Role: ${roles.map((r) => ROLE_META[r].label).join(', ')}` : 'Host';
  const osLabel = data.os ? OS_META[data.os]?.shortLabel : undefined;
  const compMeta = data.compromiseStatus ? COMPROMISE_META[data.compromiseStatus] : undefined;
  const openPorts = data.openPorts || EMPTY_PORTS;
  const webPort = openPorts.find((p) => [443, 8443, 80, 8080].includes(p.port) || p.service.includes('http'));
  const webScheme = webPort && (webPort.port === 443 || webPort.port === 8443 || webPort.service.includes('https')) ? 'https' : 'http';
  const webUrl = webPort
    ? `${webScheme}://${data.fqdn || data.address}${webPort.port !== 80 && webPort.port !== 443 ? `:${webPort.port}` : ''}`
    : '';

  return (
    <div
      className={`topology-host-card ${selected ? 'selected' : ''} ${isSessionActive ? 'is-session-active' : ''} ${
        isTunnelActive ? 'is-tunnel-active' : ''
      } ${compMeta ? compMeta.className : ''} ${data.isOnHighlightedPath ? 'is-path-highlight' : ''} ${
        data.isDimmed ? 'is-path-dimmed' : ''
      }`}
      style={data.color || data.groupColor ? { borderColor: data.color || data.groupColor } : undefined}
      data-testid={`host-node-${data.id}`}
    >
      <Handle
        type="target"
        position={Position.Left}
        className="topo-handle topo-handle-target"
        title="Drag to connect or drop link here"
      />

      <div className="topo-node-header">
        <div className="topo-node-title-group">
          <span
            className="topo-color-strip"
            style={{ backgroundColor: data.color || data.groupColor || 'var(--accent-bright)' }}
            aria-hidden="true"
          />
          <span className="topo-role-icon-wrap" title={roleTitle}>
            <CyberIcon name={getRoleIconName(roles)} size={13} />
          </span>
          <strong className="topo-node-label" title={data.fqdn || data.label}>
            {data.label}
          </strong>
        </div>
        <div className="topo-node-status-badge">
          {compMeta ? (
            <span className={`topo-compromise-pill ${compMeta.className}`} title={`Status: ${compMeta.label}`}>
              {compMeta.shortLabel}
            </span>
          ) : isSessionActive ? (
            <span className="topo-status-pill active-pill" title="Live Terminal Session Connected">
              <span className="topo-pulse-dot" /> ACTIVE
            </span>
          ) : isTunnelActive ? (
            <span className="topo-status-pill tunnel-pill" title="Active Port Forwarding Tunnel">
              TUNNEL
            </span>
          ) : (
            <span className="topo-status-pill standby-pill">
              {data.assetOnly ? 'ASSET' : 'STANDBY'}
            </span>
          )}
        </div>
      </div>

      <div className="topo-node-body">
        <div className="topo-address-line" title={data.assetOnly ? data.fqdn || data.address : `${data.username || 'root'}@${data.address}:${data.port || 22}`}>
          <code>
            {data.assetOnly
              ? data.fqdn || data.address || '0.0.0.0'
              : `${data.username ? `${data.username}@` : ''}${data.address || '0.0.0.0'}:${data.port || 22}`}
          </code>
          {data.assetOnly && data.fqdn && data.address && data.fqdn !== data.address && (
            <span className="topo-sub-ip">{data.address}</span>
          )}
        </div>

        <div className="topo-meta-row">
          {roles.map((r) => (
            <span key={r} className="topo-role-badge" title={ROLE_META[r].label}>
              {ROLE_META[r].shortLabel}
            </span>
          ))}
          {osLabel && <span className="topo-os-badge">{osLabel}</span>}
          {data.domain && !data.label.toLowerCase().includes(data.domain.toLowerCase()) && (
            <span className="topo-domain-badge" title={`Domain: ${data.domain}`}>
              {data.domain}
            </span>
          )}
          {data.secondaryIps && data.secondaryIps.length > 0 && (
            <span
              className="topo-multihomed-badge"
              title={`Dual-Homed Secondary IPs: ${data.secondaryIps.join(', ')}`}
            >
              +{data.secondaryIps.length} IP
            </span>
          )}
          {data.isRemoteAgent && (
            <span className="tab-via-agent-badge" title={`Active Remote Agent${data.remoteAgentIp ? ` (${data.remoteAgentIp})` : ''}`}>
              <span className="status-led led-active led-sm" aria-hidden="true" />
              <span>AGENT</span>
            </span>
          )}
          {data.viaAgentLabel && !data.isRemoteAgent && (
            <span className="tab-via-agent-badge" title={`Routed via agent: ${data.viaAgentLabel}`}>
              <CyberIcon name="pivot-hop" size={11} />
              <span>via {data.viaAgentLabel}</span>
            </span>
          )}
          {data.groupName && (
            <span
              className="topo-group-pill"
              style={{
                borderColor: data.groupColor || undefined,
                color: data.groupColor || undefined,
              }}
            >
              {data.groupName}
            </span>
          )}
          {data.jumpHops && data.jumpHops.length > 0 && (
            <span className="topo-jump-pill" title={`Via ${data.jumpHops.length} Jump Hop(s)`}>
              <CyberIcon name="chain" size={11} /> {data.jumpHops.length}
            </span>
          )}
          {data.activeTunnelsCount && data.activeTunnelsCount > 0 ? (
            <span className="topo-tunnel-pill" title={`${data.activeTunnelsCount} Active Tunnel(s)`}>
              <CyberIcon name="arrow-left-right" size={11} /> {data.activeTunnelsCount}
            </span>
          ) : null}
        </div>

        {openPorts.length > 0 && (
          <div className="topo-ports-chip-row" aria-label="Open Ports">
            {openPorts.slice(0, 4).map((pf) => (
              <span key={pf.id} className="topo-port-chip" title={`${pf.port}/${pf.protocol} ${pf.service} ${pf.product || ''} ${pf.version || ''}`.trim()}>
                {pf.port}/{pf.service || pf.protocol}
              </span>
            ))}
            {openPorts.length > 4 && <span className="topo-port-chip is-more">+{openPorts.length - 4}</span>}
          </div>
        )}

        {data.tags && data.tags.length > 0 && (
          <div className="topo-tags-row">
            {data.tags.slice(0, 5).map((tag) => (
              <span key={tag} className="topo-tag-chip">
                #{tag}
              </span>
            ))}
          </div>
        )}

        {data.services && data.services.length > 0 && (
          <div className="topo-node-services-box is-agent-services">
            <div className="topo-tunnels-box-header">
              <span className="topo-corner-bracket">{'///'}</span>
              <span className="topo-tunnels-box-title">RUNNING ON AGENT ({data.services.length})</span>
            </div>
            <div className="topo-services-list">
              {data.services.map((svc) => (
                <div key={svc.id} className={`topo-service-chip accent-${svc.accent || 'emerald'}`}>
                  <span className="topo-service-kind">{svc.kind.toUpperCase()}</span>
                  <span className="topo-service-label">{svc.label}</span>
                  {svc.detail && <span className="topo-service-detail">{svc.detail}</span>}
                </div>
              ))}
            </div>
          </div>
        )}

        {data.hostTunnels && data.hostTunnels.length > 0 && (
          <div className="topo-node-tunnels-box active">
            <div className="topo-tunnels-box-header">
              <span className="topo-corner-bracket">{'///'}</span>
              <span className="topo-tunnels-box-title">ACTIVE TUNNELS ({data.hostTunnels.length})</span>
            </div>
            {data.hostTunnels.slice(0, 2).map((tun) => (
              <div key={tun.id} className="topo-tunnel-route-chip active">
                <span className="chip-mode">-{tun.type}</span>
                <div className="chip-endpoints">
                  <span className="ep-local">:{tun.bindPort}</span>
                  <span className="ep-arrow"><CyberIcon name="arrow-right" size={12} /></span>
                  <span className="ep-remote">{data.label}:{tun.targetPort || 'dyn'}</span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="topo-node-actions">
        {hostId && !data.isSyntheticAgent && (
          <>
            {!data.assetOnly && (
              <>
                <button
                  type="button"
                  className="topo-btn topo-btn-primary"
                  title="Connect SSH terminal"
                  onClick={(e) => {
                    e.stopPropagation();
                    data.onConnect?.(hostId);
                  }}
                >
                  <CyberIcon name="bolt" size={11} /> SSH
                </button>
                <button
                  type="button"
                  className="topo-btn topo-btn-secondary"
                  title="Split Connect"
                  onClick={(e) => {
                    e.stopPropagation();
                    data.onSplitConnect?.(hostId);
                  }}
                >
                  <CyberIcon name="split-h" size={11} />
                </button>
                <button
                  type="button"
                  className="topo-btn topo-btn-secondary"
                  title="SFTP Browser"
                  onClick={(e) => {
                    e.stopPropagation();
                    data.onOpenSftp?.(hostId, data.label);
                  }}
                >
                  <CyberIcon name="folder" size={11} />
                </button>
              </>
            )}
            {data.assetOnly && (
              <>
                <button
                  type="button"
                  className="topo-btn topo-btn-secondary"
                  title="Trace reachability path from Client Workstation"
                  onClick={(e) => {
                    e.stopPropagation();
                    data.onTracePath?.(hostId);
                  }}
                >
                  <CyberIcon name="route" size={11} /> Trace
                </button>
                {webUrl && data.onOpenWebRecon && (
                  <button
                    type="button"
                    className="topo-btn topo-btn-secondary"
                    title={`Open Web Recon on ${webUrl}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      data.onOpenWebRecon?.(webUrl);
                    }}
                  >
                    <CyberIcon name="radar" size={11} /> Web
                  </button>
                )}
              </>
            )}
            <button
              type="button"
              className="topo-btn topo-btn-secondary"
              title="Open Host Notes"
              onClick={(e) => {
                e.stopPropagation();
                data.onOpenNotes?.(hostId);
              }}
            >
              <CyberIcon name="note" size={11} /> {data.assetOnly ? 'Notes' : ''}
            </button>
          </>
        )}
      </div>

      <Handle
        type="source"
        position={Position.Right}
        className="topo-handle topo-handle-source"
        title="Drag to connect or drop link here"
      />
    </div>
  );
};

export const ClientNodeComponent: React.FC<NodeProps<TopologyNodeData>> = ({ data, selected }) => (
  <div className={`topology-client-card ${selected ? 'selected' : ''} ${data.isOnHighlightedPath ? 'is-path-highlight' : ''} ${data.isDimmed ? 'is-path-dimmed' : ''}`}>
    <Handle
      type="target"
      position={Position.Left}
      className="topo-handle topo-handle-target"
      title="Drag to connect or drop link here"
    />
    <div className="client-node-header">
      <span className="client-node-icon">
        <CyberIcon name="desktop" size={16} />
      </span>
      <div className="client-node-info">
        <strong className="client-node-title">{data.label}</strong>
        <span className="client-node-address">{data.address || '127.0.0.1 (Local)'}</span>
      </div>
    </div>
    <div className="client-node-tag-row">
      <span className="client-node-tag">LOCAL WORKSTATION</span>
      <span className="client-node-vault-tag">UI · VAULT · NOTES</span>
    </div>
    {data.services && data.services.length > 0 && (
      <div className="topo-node-services-box is-local-services">
        <div className="topo-tunnels-box-header">
          <span className="topo-corner-bracket">{'///'}</span>
          <span className="topo-tunnels-box-title">RUNNING LOCALLY ({data.services.length})</span>
        </div>
        <div className="topo-services-list">
          {data.services.map((svc) => (
            <div key={svc.id} className={`topo-service-chip accent-${svc.accent || 'cyan'}`}>
              <span className="topo-service-kind">{svc.kind.toUpperCase()}</span>
              <span className="topo-service-label">{svc.label}</span>
              {svc.detail && <span className="topo-service-detail">{svc.detail}</span>}
            </div>
          ))}
        </div>
      </div>
    )}
    <Handle
      type="source"
      position={Position.Right}
      className="topo-handle topo-handle-source"
      title="Drag to connect or drop link here"
    />
  </div>
);

const nodeTypes = {
  hostNode: HostNodeComponent,
  clientNode: ClientNodeComponent,
  zoneNode: TopologyZoneNode,
};

export interface NetworkMapViewProps {
  hosts: TopologyHostItem[];
  groups: TopologyGroupItem[];
  notes?: NotePage[];
  proxyProfiles?: ProxyProfileSummary[];
  activeSessionHostIds?: string[];
  activeTunnels?: ForwardTunnelStatus[];
  forwardRules?: ForwardRule[];
  activeAgentHostId?: string;
  activeAgentSessionId?: string;
  activeAgentLabel?: string;
  activeAgentIp?: string;
  agentRoutedHostIds?: Record<string, string>;
  localServices?: TopologyServiceChip[];
  agentServices?: TopologyServiceChip[];
  attachedAgents?: TopologyAttachedAgent[];
  activeEngagementId?: string;
  activeEngagementName?: string;
  credentials?: CredentialEntry[];
  eventsOn?: (eventName: string, callback: (...data: unknown[]) => void) => () => void;
  onConnectHost?: (hostId: string) => void;
  onSplitConnectHost?: (hostId: string) => void;
  onOpenSftp?: (hostId: string, hostLabel: string) => void;
  onOpenNotes?: (hostId: string) => void;
  onOpenNmapImport?: () => void;
  onOpenWebRecon?: (targetUrl: string) => void;
  onOpenApiTester?: (targetUrl: string) => void;
  onSaveToEvidence?: (title: string, category: string, content: string) => Promise<void>;
  onRefreshVault?: () => Promise<void>;
  onStartTunnel?: (hostId: string, ruleId: string) => void;
  onStopTunnel?: (tunnelId: string) => void;
  onOpenForwardingManager?: (preselectedHostId?: string) => void;
  onClose?: () => void;
  isDocked?: boolean;
}

const EMPTY_NOTES: NotePage[] = [];
const EMPTY_PROXY_PROFILES: ProxyProfileSummary[] = [];
const EMPTY_STRINGS: string[] = [];
const EMPTY_TUNNELS: ForwardTunnelStatus[] = [];
const EMPTY_RULES: ForwardRule[] = [];
const EMPTY_AGENT_ROUTES: Record<string, string> = {};
const EMPTY_SERVICES: TopologyServiceChip[] = [];
const EMPTY_ATTACHED_AGENTS: TopologyAttachedAgent[] = [];
const EMPTY_CREDS: CredentialEntry[] = [];
const EMPTY_PORTS: PortFinding[] = [];

const EMPTY_SNAPSHOT: TopologySnapshot = {
  zones: [],
  edges: [],
  layout: { id: 'layout-global', positions: {} },
  portFindings: [],
  routes: [],
};

export const NetworkMapView: React.FC<NetworkMapViewProps> = ({
  hosts,
  groups,
  notes = EMPTY_NOTES,
  proxyProfiles = EMPTY_PROXY_PROFILES,
  activeSessionHostIds = EMPTY_STRINGS,
  activeTunnels = EMPTY_TUNNELS,
  forwardRules = EMPTY_RULES,
  activeAgentHostId,
  activeAgentIp,
  agentRoutedHostIds = EMPTY_AGENT_ROUTES,
  localServices = EMPTY_SERVICES,
  agentServices = EMPTY_SERVICES,
  attachedAgents = EMPTY_ATTACHED_AGENTS,
  activeEngagementId,
  activeEngagementName,
  credentials = EMPTY_CREDS,
  eventsOn,
  onConnectHost,
  onSplitConnectHost,
  onOpenSftp,
  onOpenNotes,
  onOpenNmapImport,
  onOpenWebRecon,
  onOpenApiTester,
  onSaveToEvidence,
  onRefreshVault,
  onStartTunnel,
  onStopTunnel,
  onOpenForwardingManager,
  onClose,
  isDocked = false,
}) => {
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [filterMode, setFilterMode] = useState<TopologyFilterMode>('all');
  const [layoutMode, setLayoutMode] = useState<TopologyLayoutMode>('zones');
  const [scopeMode, setScopeMode] = useState<'eng' | 'all'>(activeEngagementId ? 'eng' : 'all');

  const [snapshot, setSnapshot] = useState<TopologySnapshot>(EMPTY_SNAPSHOT);
  const [selectedHostId, setSelectedHostId] = useState<string | null>(null);
  const [selectedZoneId, setSelectedZoneId] = useState<string | null>(null);
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [tracedTargetId, setTracedTargetId] = useState<string | null>(null);

  // Quick-create & popovers
  const [showZoneForm, setShowZoneForm] = useState(false);
  const [newZoneName, setNewZoneName] = useState('');
  const [newZoneKind, setNewZoneKind] = useState<TopologyZoneKind>('dmz');
  const [newZoneCIDR, setNewZoneCIDR] = useState('');
  const [newZoneDomain, setNewZoneDomain] = useState('');

  const [showHostForm, setShowHostForm] = useState(false);
  const [newHostLabel, setNewHostLabel] = useState('');
  const [newHostAddr, setNewHostAddr] = useState('');
  const [newHostRole, setNewHostRole] = useState<HostRole>('dc');
  const [newHostZoneId, setNewHostZoneId] = useState('');
  const [newHostAssetOnly, setNewHostAssetOnly] = useState(true);

  const [pendingConn, setPendingConn] = useState<{ source: string; target: string } | null>(null);
  const [connKind, setConnKind] = useState<TopologyEdgeKind>('pivot');
  const [connLabel, setConnLabel] = useState('');
  const [connPort, setConnPort] = useState('');

  const [showExportMenu, setShowExportMenu] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [navMode, setNavMode] = useState<'touchpad' | 'mouse'>(() => {
    try {
      return window.localStorage.getItem('da-topo-nav-mode') === 'mouse' ? 'mouse' : 'touchpad';
    } catch {
      return 'touchpad';
    }
  });

  const rfInstanceRef = useRef<ReactFlowInstance | null>(null);
  const canvasWrapRef = useRef<HTMLDivElement | null>(null);
  const dragStartPosRef = useRef<Map<string, { x: number; y: number }>>(new Map());
  const lastDragPosRef = useRef<Map<string, { x: number; y: number }>>(new Map());
  const dropTargetZoneIdRef = useRef<string | null>(null);
  const connectStartNodeRef = useRef<string | null>(null);
  const snapshotRef = useRef<TopologySnapshot>(snapshot);
  const effectiveEngIdRef = useRef<string>('');
  const nodesRef = useRef<Node[]>([]);
  const scopedHostsRef = useRef<TopologyHostItem[]>([]);
  const layoutModeRef = useRef<TopologyLayoutMode>(layoutMode);
  const setNodesRef = useRef<React.Dispatch<React.SetStateAction<Node[]>> | null>(null);
  const effectiveEngId = scopeMode === 'eng' ? activeEngagementId || '' : '';

  snapshotRef.current = snapshot;
  effectiveEngIdRef.current = effectiveEngId;
  layoutModeRef.current = layoutMode;

  const handleZoneResizeEnd = useCallback(
    (zoneId: string, x: number, y: number, width: number, height: number) => {
      const snap = snapshotRef.current;
      const engId = effectiveEngIdRef.current;
      const target = snap.zones.find((item) => item.id === zoneId);
      const nextPos: TopologyNodePosition = { x, y, width, height };
      const mergedPositions = { ...(snap.layout?.positions || {}), [zoneId]: nextPos };

      setSnapshot((prev) => ({
        ...prev,
        zones: prev.zones.map((z) => (z.id === zoneId ? { ...z, x, y, width, height } : z)),
        layout: {
          ...prev.layout,
          id: prev.layout?.id || (engId ? `layout-${engId}` : 'layout-global'),
          engagementId: engId,
          positions: mergedPositions,
        },
      }));
      setNodesRef.current?.((prev) =>
        prev.map((n) =>
          n.id === zoneId
            ? { ...n, position: { x, y }, style: { ...n.style, width, height }, width, height }
            : n
        )
      );

      const api = getTopologyBindings();
      if (target && api?.SaveTopologyZone) {
        void api.SaveTopologyZone({ ...target, x, y, width, height });
      }
      if (api?.SaveTopologyLayout) {
        void api.SaveTopologyLayout({
          id: snap.layout?.id || (engId ? `layout-${engId}` : 'layout-global'),
          engagementId: engId,
          positions: mergedPositions,
        });
      }
    },
    []
  );

  const toggleNavMode = useCallback(() => {
    setNavMode((prev) => {
      const next = prev === 'touchpad' ? 'mouse' : 'touchpad';
      try {
        window.localStorage.setItem('da-topo-nav-mode', next);
      } catch {
        // ignore storage restrictions
      }
      return next;
    });
  }, []);

  // Cursor-anchored touchpad pinch-to-zoom (Ctrl+Wheel) & WebKit gesture fallback
  useEffect(() => {
    const el = canvasWrapRef.current;
    if (!el) return;

    const handleWheel = (e: WheelEvent) => {
      if (!e.ctrlKey) return;
      const target = e.target;
      if (target instanceof Element && target.closest('.nowheel, .network-map-inspector')) return;
      const inst = rfInstanceRef.current;
      if (!inst) return;
      e.preventDefault();
      e.stopPropagation();

      const vp = inst.getViewport();
      const factor = Math.abs(e.deltaY) < 40 ? Math.exp(-e.deltaY * 0.01) : Math.exp(-Math.sign(e.deltaY) * 0.14);
      const nextZoom = Math.min(2.5, Math.max(0.15, vp.zoom * factor));
      const rect = el.getBoundingClientRect();
      const cx = e.clientX - rect.left;
      const cy = e.clientY - rect.top;
      const scaleRatio = nextZoom / vp.zoom;
      const nextX = cx - (cx - vp.x) * scaleRatio;
      const nextY = cy - (cy - vp.y) * scaleRatio;
      inst.setViewport({ x: nextX, y: nextY, zoom: nextZoom });
    };

    let gestureBaseZoom = 1;
    let gestureAnchor = { x: 0, y: 0 };
    const handleGestureStart = (ev: Event) => {
      const target = ev.target;
      if (target instanceof Element && target.closest('.nowheel, .network-map-inspector')) return;
      const inst = rfInstanceRef.current;
      if (!inst) return;
      ev.preventDefault();
      const vp = inst.getViewport();
      const rect = el.getBoundingClientRect();
      gestureBaseZoom = vp.zoom;
      gestureAnchor = { x: rect.width / 2, y: rect.height / 2 };
    };
    const handleGestureChange = (ev: Event) => {
      const target = ev.target;
      if (target instanceof Element && target.closest('.nowheel, .network-map-inspector')) return;
      const inst = rfInstanceRef.current;
      if (!inst) return;
      const scale = (ev as unknown as { scale?: number }).scale;
      if (!scale || !Number.isFinite(scale)) return;
      ev.preventDefault();
      const vp = inst.getViewport();
      const nextZoom = Math.min(2.5, Math.max(0.15, gestureBaseZoom * scale));
      const scaleRatio = nextZoom / vp.zoom;
      const nextX = gestureAnchor.x - (gestureAnchor.x - vp.x) * scaleRatio;
      const nextY = gestureAnchor.y - (gestureAnchor.y - vp.y) * scaleRatio;
      inst.setViewport({ x: nextX, y: nextY, zoom: nextZoom });
    };

    el.addEventListener('wheel', handleWheel, { passive: false, capture: true });
    el.addEventListener('gesturestart', handleGestureStart, { passive: false });
    el.addEventListener('gesturechange', handleGestureChange, { passive: false });
    return () => {
      el.removeEventListener('wheel', handleWheel, { capture: true });
      el.removeEventListener('gesturestart', handleGestureStart);
      el.removeEventListener('gesturechange', handleGestureChange);
    };
  }, []);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
  }, []);

  const loadSnapshot = useCallback(async () => {
    const api = getTopologyBindings();
    if (!api?.GetTopologySnapshot) return;
    try {
      const snap = await api.GetTopologySnapshot(effectiveEngId);
      setSnapshot({
        engagementId: snap.engagementId,
        zones: snap.zones || [],
        edges: snap.edges || [],
        layout: snap.layout || { id: effectiveEngId ? `layout-${effectiveEngId}` : 'layout-global', engagementId: effectiveEngId, positions: {} },
        portFindings: snap.portFindings || [],
        routes: snap.routes || [],
      });
    } catch {
      // Keep current snapshot on transient error (e.g. locked vault)
    }
  }, [effectiveEngId]);

  useEffect(() => {
    void loadSnapshot();
  }, [loadSnapshot, hosts.length]);

  useEffect(() => {
    if (!eventsOn) return;
    return eventsOn('topology:updated', () => {
      void loadSnapshot();
    });
  }, [eventsOn, loadSnapshot]);

  // Scoped hosts
  const scopedHosts = useMemo(() => {
    if (scopeMode === 'all' || !activeEngagementId) return hosts;
    return hosts.filter((h) => !h.engagementId || h.engagementId === activeEngagementId);
  }, [hosts, scopeMode, activeEngagementId]);
  scopedHostsRef.current = scopedHosts;

  const portsByHost = useMemo(() => {
    const map = new Map<string, PortFinding[]>();
    for (const pf of snapshot.portFindings) {
      if (pf.state && pf.state !== 'open') continue;
      const list = map.get(pf.hostId) || [];
      list.push(pf);
      map.set(pf.hostId, list);
    }
    for (const [, list] of map) {
      list.sort((a, b) => a.port - b.port);
    }
    return map;
  }, [snapshot.portFindings]);

  const filteredHosts = useMemo(() => {
    return scopedHosts.filter((h) => {
      const q = searchQuery.trim().toLowerCase();
      const hRoles = getEffectiveHostRoles(h);
      const osSearch = h.os ? `${h.os} ${OS_META[h.os]?.label || ''}`.toLowerCase() : '';
      const matchesSearch =
        !q ||
        h.label.toLowerCase().includes(q) ||
        h.address.toLowerCase().includes(q) ||
        (h.fqdn || '').toLowerCase().includes(q) ||
        (h.domain || '').toLowerCase().includes(q) ||
        hRoles.some((r) => r.includes(q) || ROLE_META[r].label.toLowerCase().includes(q)) ||
        osSearch.includes(q) ||
        (h.effectiveUser || '').toLowerCase().includes(q) ||
        (h.tags || []).some((t) => t.toLowerCase().includes(q));
      if (!matchesSearch) return false;

      if (filterMode === 'active') return activeSessionHostIds.includes(h.id);
      if (filterMode === 'tunnels') {
        return activeTunnels.some((t) => isTunnelMatchingHost(t, h.id, h.address, forwardRules));
      }
      if (filterMode === 'jumps') {
        if (getEffectiveJumpHopsForHost(h, proxyProfiles).length > 0) return true;
        return scopedHosts.some((o) => {
          const hops = getEffectiveJumpHopsForHost(o, proxyProfiles);
          return hops.includes(h.id) || hops.includes(h.address) || hops.includes(h.label);
        });
      }
      if (filterMode === 'pivots') {
        if (hRoles.includes('pivot') || (h.secondaryIps && h.secondaryIps.length > 0)) return true;
        return snapshot.edges.some((e) => (e.kind === 'pivot' || e.kind === 'reachable_via') && e.sourceId === h.id);
      }
      if (filterMode === 'compromised') {
        return Boolean(h.compromiseStatus && h.compromiseStatus !== 'discovered' && h.compromiseStatus !== 'out_of_scope');
      }
      return true;
    });
  }, [scopedHosts, searchQuery, filterMode, activeSessionHostIds, activeTunnels, forwardRules, proxyProfiles, snapshot.edges]);

  const stats: TopologyStats = useMemo(() => {
    const subnets = new Set<string>();
    let jumpCount = 0;
    let compromised = 0;
    for (const h of scopedHosts) {
      subnets.add(extractSubnetCidr(h.address));
      if (getEffectiveJumpHopsForHost(h, proxyProfiles).length > 0) jumpCount += 1;
      if (h.compromiseStatus && h.compromiseStatus !== 'discovered' && h.compromiseStatus !== 'out_of_scope') compromised += 1;
    }
    return {
      totalHosts: scopedHosts.length,
      totalZones: snapshot.zones.length,
      totalSubnets: subnets.size,
      activeSessions: activeSessionHostIds.length,
      activeTunnels: activeTunnels.length,
      jumpChains: jumpCount,
      compromisedHosts: compromised,
    };
  }, [scopedHosts, snapshot.zones.length, activeSessionHostIds.length, activeTunnels.length, proxyProfiles]);

  // Build base nodes & edges before applying path highlighting
  const { rawNodes, rawEdges } = useMemo(() => {
    const nodes: Node[] = [];
    const edges: Edge[] = [];
    const positions = snapshot.layout?.positions || {};

    const clientPos = positions['client-node'] || { x: 40, y: Math.max(180, filteredHosts.length * 70) };
    nodes.push({
      id: 'client-node',
      type: 'clientNode',
      position: { x: clientPos.x, y: clientPos.y },
      zIndex: 10,
      data: {
        id: 'client-node',
        label: 'DoubleAgent Client',
        nodeType: 'client',
        address: '127.0.0.1 (Localhost)',
        status: 'active',
        services: localServices,
      },
    });

    // Zone background nodes (zIndex: 0, absolute coordinates — NO parentNode nesting)
    const showZones = layoutMode === 'zones' && snapshot.zones.length > 0;
    if (showZones) {
      snapshot.zones.forEach((z, idx) => {
        const pos = positions[z.id];
        const memberCount = filteredHosts.filter((h) => h.zoneId === z.id).length;
        nodes.push({
          id: z.id,
          type: 'zoneNode',
          position: { x: pos?.x ?? z.x ?? 360 + (idx % 2) * 560, y: pos?.y ?? z.y ?? 60 + Math.floor(idx / 2) * 430 },
          style: { width: pos?.width ?? z.width ?? 480, height: pos?.height ?? z.height ?? 350 },
          selected: selectedZoneId === z.id,
          zIndex: 1,
          data: {
            id: z.id,
            zone: z,
            hostCount: memberCount,
            onResizeEnd: handleZoneResizeEnd,
          } satisfies TopologyZoneNodeData,
        });
      });
    }

    // Remote agent map
    const agentByHostId = new Map<string, TopologyAttachedAgent>();
    const bastionIds = new Set<string>();
    for (const h of filteredHosts) {
      for (const hop of getEffectiveJumpHopsForHost(h, proxyProfiles)) bastionIds.add(hop);
    }
    for (const ag of attachedAgents) {
      if (ag.hostId) {
        agentByHostId.set(ag.hostId, ag);
        bastionIds.add(ag.hostId);
      }
    }
    if (activeAgentHostId) bastionIds.add(activeAgentHostId);

    // Position helper per layout mode (persisted positions always win in 'zones' mode)
    const zoneOffsets = new Map<string, { x: number; y: number; count: number }>();
    const subnetClusters = new Map<string, TopologyHostItem[]>();
    if (layoutMode === 'subnets') {
      for (const h of filteredHosts) {
        const key = extractSubnetCidr(h.address);
        const list = subnetClusters.get(key) || [];
        list.push(h);
        subnetClusters.set(key, list);
      }
    }

    const computeFallbackPos = (h: TopologyHostItem, idx: number): { x: number; y: number } => {
      if (layoutMode === 'zones' && showZones && h.zoneId) {
        const z = snapshot.zones.find((item) => item.id === h.zoneId);
        if (z) {
          const zPos = positions[z.id] || { x: z.x, y: z.y };
          const cur = zoneOffsets.get(z.id) || { x: zPos.x, y: zPos.y, count: 0 };
          const col = cur.count % 1;
          const localY = 76 + cur.count * 155;
          cur.count += 1;
          zoneOffsets.set(z.id, cur);
          return { x: zPos.x + 28 + col * 270, y: zPos.y + localY };
        }
      }
      if (layoutMode === 'subnets') {
        let colIdx = 0;
        for (const [, list] of subnetClusters) {
          const rowIdx = list.findIndex((x) => x.id === h.id);
          if (rowIdx >= 0) return { x: 380 + colIdx * 360, y: 80 + rowIdx * 185 };
          colIdx += 1;
        }
      }
      if (layoutMode === 'hierarchical') {
        const isBastion = bastionIds.has(h.id) || bastionIds.has(h.address) || bastionIds.has(h.label) || h.role === 'pivot';
        const colX = isBastion ? 400 : 820;
        return { x: colX, y: 80 + idx * 185 };
      }
      const cols = Math.max(2, Math.min(4, Math.ceil(Math.sqrt(Math.max(1, filteredHosts.length)))));
      return { x: 380 + (idx % cols) * 320, y: 80 + Math.floor(idx / cols) * 195 };
    };

    filteredHosts.forEach((h, idx) => {
      const savedPos = layoutMode === 'zones' ? positions[h.id] : undefined;
      const pos = savedPos ? { x: savedPos.x, y: savedPos.y } : computeFallbackPos(h, idx);
      const group = groups.find((g) => g.id === h.groupId);
      const isSessionActive = activeSessionHostIds.includes(h.id);
      const matchingHostTunnels = activeTunnels.filter((t) => isTunnelMatchingHost(t, h.id, h.address, forwardRules));
      const matchingHostRules = forwardRules.filter((r) => r.hostId === h.id);
      const isTunnelActive = matchingHostTunnels.length > 0;

      nodes.push({
        id: h.id,
        type: 'hostNode',
        position: pos,
        selected: selectedHostId === h.id,
        zIndex: selectedHostId === h.id ? 20 : 10,
        data: {
          id: h.id,
          hostId: h.id,
          label: h.label,
          nodeType: 'host',
          address: h.address,
          port: h.effectivePort || 0,
          username: h.effectiveUser || 'root',
          groupName: group?.name,
          groupColor: group?.color,
          color: h.color,
          tags: h.tags,
          fqdn: h.fqdn,
          domain: h.domain,
          secondaryIps: h.secondaryIps,
          os: h.os,
          role: getEffectiveHostRoles(h)[0],
          roles: getEffectiveHostRoles(h),
          compromiseStatus: h.compromiseStatus,
          zoneId: h.zoneId,
          summaryNote: h.summaryNote,
          assetOnly: h.assetOnly,
          openPorts: portsByHost.get(h.id) || EMPTY_PORTS,
          status: isSessionActive ? 'active' : isTunnelActive ? 'tunnel' : 'configured',
          activeSessionsCount: isSessionActive ? 1 : 0,
          activeTunnelsCount: matchingHostTunnels.length,
          hostTunnels: matchingHostTunnels,
          hostRules: matchingHostRules,
          jumpHops: getEffectiveJumpHopsForHost(h, proxyProfiles),
          notesCount: notes.filter((n) => n.hostId === h.id).length,
          isRemoteAgent: Boolean(agentByHostId.has(h.id) || (activeAgentHostId && h.id === activeAgentHostId)),
          remoteAgentIp: agentByHostId.get(h.id)?.ip || (activeAgentHostId && h.id === activeAgentHostId ? activeAgentIp : undefined),
          viaAgentLabel: agentRoutedHostIds[h.id],
          services: agentByHostId.get(h.id)?.services || (activeAgentHostId && h.id === activeAgentHostId ? agentServices : undefined),
          onConnect: onConnectHost,
          onSplitConnect: onSplitConnectHost,
          onOpenSftp,
          onOpenNotes,
          onTracePath: (id: string) => setTracedTargetId((prev) => (prev === id ? null : id)),
          onOpenWebRecon,
          onStartTunnel,
          onStopTunnel,
        } satisfies TopologyNodeData,
      });
    });

    const nodeIds = new Set(nodes.map((n) => n.id));

    // Synthesize external jump hops if any
    let proxyIdx = 0;
    for (const hop of bastionIds) {
      if (scopedHosts.some((c) => c.id === hop || c.address === hop || c.label === hop)) continue;
      const pid = `proxy-node-${hop}`;
      nodes.push({
        id: pid,
        type: 'hostNode',
        position: { x: 400, y: 80 + proxyIdx * 170 },
        zIndex: 10,
        data: {
          id: pid,
          hostId: pid,
          label: hop.startsWith('SOCKS5:') ? hop : `Bastion: ${hop}`,
          nodeType: 'host',
          address: hop,
          role: 'pivot',
          assetOnly: true,
          status: 'configured',
          tags: ['proxy-jump'],
        } satisfies TopologyNodeData,
      });
      nodeIds.add(pid);
      proxyIdx += 1;
    }

    // 1. Automatic SSH Jump / Agent / Direct Edges
    for (const h of filteredHosts) {
      if (!nodeIds.has(h.id)) continue;
      const hops = getEffectiveJumpHopsForHost(h, proxyProfiles);
      if (hops.length > 0) {
        let prevId = 'client-node';
        hops.forEach((hop, idx) => {
          const hopHost = scopedHosts.find((cand) => cand.id === hop || cand.address === hop || cand.label === hop);
          const hopNodeId = hopHost ? hopHost.id : `proxy-node-${hop}`;
          if (nodeIds.has(prevId) && nodeIds.has(hopNodeId)) {
            edges.push({
              id: `jump-${prevId}-${hopNodeId}-${h.id}`,
              source: prevId,
              target: hopNodeId,
              zIndex: 5,
              animated: true,
              label: `Hop #${idx + 1}`,
              labelStyle: { fill: '#fde68a', fontFamily: 'var(--font-mono)', fontSize: '10px', fontWeight: 700 },
              labelBgStyle: { fill: '#0b101d', fillOpacity: 0.94, stroke: '#ffaa00', strokeWidth: 1 },
              labelBgPadding: [6, 3],
              labelBgBorderRadius: 2,
              style: { stroke: '#ffaa00', strokeWidth: 2, strokeDasharray: '6,4' },
              markerEnd: { type: MarkerType.ArrowClosed, color: '#ffaa00' },
              data: { edgeType: 'jump', kind: 'reachable_via' },
            });
            prevId = hopNodeId;
          }
        });
        if (nodeIds.has(prevId) && prevId !== h.id) {
          edges.push({
            id: `jump-target-${prevId}-${h.id}`,
            source: prevId,
            target: h.id,
            zIndex: 5,
            animated: true,
            label: 'SSH Jump',
            labelStyle: { fill: '#fde68a', fontFamily: 'var(--font-mono)', fontSize: '10px', fontWeight: 700 },
            labelBgStyle: { fill: '#0b101d', fillOpacity: 0.94, stroke: '#ffaa00', strokeWidth: 1 },
            labelBgPadding: [6, 3],
            labelBgBorderRadius: 2,
            style: { stroke: '#ffaa00', strokeWidth: 2.2 },
            markerEnd: { type: MarkerType.ArrowClosed, color: '#ffaa00' },
            data: { edgeType: 'jump', kind: 'reachable_via' },
          });
        }
      } else {
        const hostZone = h.zoneId ? snapshot.zones.find((z) => z.id === h.zoneId) : undefined;
        const hasIncomingModeled =
          snapshot.edges.some(
            (e) =>
              (e.targetId === h.id || (h.zoneId && e.targetId === h.zoneId)) &&
              (e.kind === 'pivot' || e.kind === 'reachable_via' || e.kind === 'firewall_allow' || e.kind === 'lateral_path')
          ) ||
          Boolean(
            hostZone?.cidr &&
              snapshot.routes.some((r) => r.subnets?.some((s) => s.trim() === hostZone.cidr?.trim()))
          );
        const isSessionActive = activeSessionHostIds.includes(h.id);
        if (!hasIncomingModeled && (isSessionActive || !h.assetOnly) && nodeIds.has('client-node')) {
          edges.push({
            id: `edge-client-${h.id}`,
            source: 'client-node',
            target: h.id,
            zIndex: 5,
            animated: isSessionActive,
            style: {
              stroke: isSessionActive ? 'var(--accent-bright)' : 'color-mix(in srgb, var(--accent-bright) 42%, transparent)',
              strokeWidth: isSessionActive ? 2.4 : 1.4,
            },
            markerEnd: {
              type: MarkerType.ArrowClosed,
              color: isSessionActive ? '#2dd4bf' : 'rgba(45, 212, 191, 0.45)',
            },
            data: { edgeType: 'direct' },
          });
        }
      }

      // Active tunnels
      const hTuns = activeTunnels.filter((t) => isTunnelMatchingHost(t, h.id, h.address, forwardRules));
      for (const tun of hTuns) {
        edges.push({
          id: `tunnel-${h.id}-${tun.id}`,
          source: 'client-node',
          target: h.id,
          zIndex: 5,
          animated: true,
          label: formatTunnelRoute(tun, h.label),
          labelStyle: { fill: '#f9a8d4', fontFamily: 'var(--font-mono)', fontSize: '10px', fontWeight: 700 },
          labelBgStyle: { fill: '#0b101d', fillOpacity: 0.96, stroke: '#ec4899', strokeWidth: 1.2 },
          labelBgPadding: [8, 4],
          labelBgBorderRadius: 2,
          style: { stroke: '#ec4899', strokeWidth: 2.3, strokeDasharray: '4,4' },
          markerEnd: { type: MarkerType.ArrowClosed, color: '#ec4899' },
          data: { edgeType: 'tunnel' },
        });
      }
    }

    // 2. Live NetworkRoute pivot edges (ligolo-ng, chisel, sshuttle) -> matching Zones
    for (const r of snapshot.routes) {
      let srcId = 'client-node';
      if (r.relayHostId && nodeIds.has(r.relayHostId)) {
        srcId = r.relayHostId;
      } else if (r.hops && r.hops.length > 0) {
        const match = scopedHosts.find((h) => r.hops?.includes(h.id) || r.hops?.includes(h.label) || r.hops?.includes(h.address));
        if (match && nodeIds.has(match.id)) srcId = match.id;
      }
      if (!r.subnets || r.subnets.length === 0) continue;
      for (const sub of r.subnets) {
        const zMatch = snapshot.zones.find((z) => z.cidr && z.cidr.trim() === sub.trim());
        if (zMatch && nodeIds.has(zMatch.id) && srcId !== zMatch.id) {
          edges.push({
            id: `route-${r.id}-${zMatch.id}`,
            source: srcId,
            target: zMatch.id,
            zIndex: 5,
            animated: r.status === 'running',
            label: `${r.tool || r.kind}: ${sub}`,
            labelStyle: { fill: '#fde68a', fontFamily: 'var(--font-mono)', fontSize: '10px', fontWeight: 700 },
            labelBgStyle: { fill: '#0b101d', fillOpacity: 0.95, stroke: '#ffaa00', strokeWidth: 1 },
            labelBgPadding: [6, 3],
            labelBgBorderRadius: 2,
            style: { stroke: '#ffaa00', strokeWidth: 2.2, strokeDasharray: '5,4' },
            markerEnd: { type: MarkerType.ArrowClosed, color: '#ffaa00' },
            data: { edgeType: 'pivot', kind: 'pivot' },
          });
        }
      }
    }

    // 3. Modeled TopologyEdges (manual & Nmap-linked)
    for (const me of snapshot.edges) {
      if (!nodeIds.has(me.sourceId) || !nodeIds.has(me.targetId)) continue;
      const meta = EDGE_KIND_META[me.kind] || EDGE_KIND_META.info;
      const lbl = [me.label || meta.shortLabel, me.port ? `:${me.port}` : ''].filter(Boolean).join(' ');
      edges.push({
        id: `modeled-${me.id}`,
        source: me.sourceId,
        target: me.targetId,
        zIndex: 5,
        animated: Boolean(meta.animated),
        label: lbl,
        selected: selectedEdgeId === me.id,
        labelStyle: { fill: 'var(--text-main)', fontFamily: 'var(--font-mono)', fontSize: '10px', fontWeight: 700 },
        labelBgStyle: { fill: '#0b101d', fillOpacity: 0.95, stroke: meta.stroke, strokeWidth: 1 },
        labelBgPadding: [6, 3],
        labelBgBorderRadius: 2,
        style: { stroke: meta.stroke, strokeWidth: 2, strokeDasharray: meta.dash },
        markerEnd: { type: MarkerType.ArrowClosed, color: meta.markerColor },
        markerStart: me.bidirectional ? { type: MarkerType.ArrowClosed, color: meta.markerColor } : undefined,
        data: { edgeType: 'modeled', edgeId: me.id, kind: me.kind, bidirectional: Boolean(me.bidirectional) },
      });
    }

    // 4. Live draft preview edge while confirming a handle-drag connection
    if (pendingConn && nodeIds.has(pendingConn.source) && nodeIds.has(pendingConn.target)) {
      const draftMeta = EDGE_KIND_META[connKind] || EDGE_KIND_META.pivot;
      edges.push({
        id: 'pending-conn-preview',
        source: pendingConn.source,
        target: pendingConn.target,
        zIndex: 6,
        animated: true,
        label: connLabel.trim() ? `${connLabel.trim()} (Draft)` : `${draftMeta.shortLabel} (Click Create Link)`,
        labelStyle: { fill: '#fde68a', fontFamily: 'var(--font-mono)', fontSize: '10px', fontWeight: 700 },
        labelBgStyle: { fill: '#0b101d', fillOpacity: 0.96, stroke: '#ffaa00', strokeWidth: 1.2 },
        labelBgPadding: [6, 3],
        labelBgBorderRadius: 2,
        style: { stroke: '#ffaa00', strokeWidth: 2.5, strokeDasharray: '6,4' },
        markerEnd: { type: MarkerType.ArrowClosed, color: '#ffaa00' },
        markerStart: connKind === 'ad_trust' ? { type: MarkerType.ArrowClosed, color: '#ffaa00' } : undefined,
        data: { edgeType: 'pending' },
      });
    }

    return { rawNodes: nodes, rawEdges: edges };
  }, [
    snapshot,
    filteredHosts,
    scopedHosts,
    groups,
    notes,
    portsByHost,
    proxyProfiles,
    activeSessionHostIds,
    activeTunnels,
    forwardRules,
    activeAgentHostId,
    activeAgentIp,
    agentRoutedHostIds,
    localServices,
    agentServices,
    attachedAgents,
    layoutMode,
    selectedEdgeId,
    selectedHostId,
    selectedZoneId,
    pendingConn,
    connKind,
    connLabel,
    onConnectHost,
    onSplitConnectHost,
    onOpenSftp,
    onOpenNotes,
    onOpenWebRecon,
    onStartTunnel,
    onStopTunnel,
    handleZoneResizeEnd,
  ]);

  const highlightedPath = useMemo(() => {
    if (!tracedTargetId) return null;
    return computeShortestReachabilityPath(tracedTargetId, rawNodes as Node<TopologyNodeData>[], rawEdges, scopedHosts, snapshot.zones);
  }, [tracedTargetId, rawNodes, rawEdges, scopedHosts, snapshot.zones]);

  const styledNodes = useMemo(() => {
    if (!highlightedPath || highlightedPath.nodeIds.size === 0) return rawNodes;
    return rawNodes.map((n) => {
      const onPath = highlightedPath.nodeIds.has(n.id);
      return {
        ...n,
        data: {
          ...n.data,
          isOnHighlightedPath: onPath,
          isDimmed: !onPath,
        },
      };
    });
  }, [rawNodes, highlightedPath]);

  const styledEdges = useMemo(() => {
    if (!highlightedPath || highlightedPath.nodeIds.size === 0) return rawEdges;
    return rawEdges.map((e) => {
      const onPath = highlightedPath.edgeIds.has(e.id);
      return {
        ...e,
        style: {
          ...e.style,
          opacity: onPath ? 1 : 0.18,
          strokeWidth: onPath ? 3.2 : 1.2,
        },
      };
    });
  }, [rawEdges, highlightedPath]);

  const [nodes, setNodes, onNodesChange] = useNodesState(styledNodes);
  const [edges, setEdges, onEdgesChange] = useEdgesState(styledEdges);
  nodesRef.current = nodes;
  setNodesRef.current = setNodes;

  useEffect(() => {
    setNodes((prevNodes) => {
      const prevById = new Map(prevNodes.map((n) => [n.id, n]));
      return styledNodes.map((nextNode) => {
        const old = prevById.get(nextNode.id);
        if (!old) return nextNode;
        const preserveDrop =
          nextNode.type === 'zoneNode' &&
          dropTargetZoneIdRef.current !== null &&
          Boolean((old.data as TopologyZoneNodeData | undefined)?.isDropTarget);
        if (old.dragging || old.resizing) {
          return {
            ...nextNode,
            position: old.position,
            style: old.style ?? nextNode.style,
            width: old.width,
            height: old.height,
            dragging: old.dragging,
            resizing: old.resizing,
            selected: old.selected,
            data: preserveDrop ? { ...nextNode.data, isDropTarget: true } : nextNode.data,
          };
        }
        return preserveDrop ? { ...nextNode, data: { ...nextNode.data, isDropTarget: true } } : nextNode;
      });
    });
    setEdges(styledEdges);
  }, [styledNodes, styledEdges, setNodes, setEdges]);

  const persistPositions = useCallback(
    async (updates: Record<string, TopologyNodePosition>) => {
      const api = getTopologyBindings();
      if (!api?.SaveTopologyLayout) return;
      const snap = snapshotRef.current;
      const engId = effectiveEngIdRef.current;
      const merged = { ...(snap.layout?.positions || {}), ...updates };
      setSnapshot((prev) => ({
        ...prev,
        layout: {
          ...prev.layout,
          id: prev.layout?.id || (engId ? `layout-${engId}` : 'layout-global'),
          engagementId: engId,
          positions: merged,
        },
      }));
      await api.SaveTopologyLayout({
        id: snap.layout?.id || (engId ? `layout-${engId}` : 'layout-global'),
        engagementId: engId,
        positions: merged,
      });
    },
    []
  );

  const onNodeDragStart = useCallback((_ev: React.MouseEvent, node: Node) => {
    dragStartPosRef.current.set(node.id, { x: node.position.x, y: node.position.y });
    lastDragPosRef.current.set(node.id, { x: node.position.x, y: node.position.y });
  }, []);

  const onNodeDrag = useCallback(
    (_ev: React.MouseEvent, node: Node) => {
      if (node.type === 'zoneNode') {
        const last = lastDragPosRef.current.get(node.id) ?? dragStartPosRef.current.get(node.id);
        if (!last) {
          lastDragPosRef.current.set(node.id, { x: node.position.x, y: node.position.y });
          return;
        }
        const stepDx = node.position.x - last.x;
        const stepDy = node.position.y - last.y;
        lastDragPosRef.current.set(node.id, { x: node.position.x, y: node.position.y });
        if (stepDx === 0 && stepDy === 0) return;

        const memberIds = new Set(
          scopedHostsRef.current.filter((h) => h.zoneId === node.id).map((h) => h.id)
        );
        if (memberIds.size === 0) return;

        setNodes((prev) =>
          prev.map((n) =>
            memberIds.has(n.id)
              ? { ...n, position: { x: n.position.x + stepDx, y: n.position.y + stepDy } }
              : n
          )
        );
        return;
      }

      if (
        node.type === 'hostNode' &&
        layoutModeRef.current === 'zones' &&
        snapshotRef.current.zones.length > 0
      ) {
        const draggedHost = scopedHostsRef.current.find((h) => h.id === node.id);
        const zoneRects = nodesRef.current
          .filter((n) => n.type === 'zoneNode')
          .map((n) => ({
            id: n.id,
            rect: getZoneRectFromNode(n, snapshotRef.current.zones.find((z) => z.id === n.id)),
          }));
        const hostRect: RectBox = {
          x: node.position.x,
          y: node.position.y,
          width: node.width || 256,
          height: node.height || 140,
        };
        const nextTarget = findDropTargetZoneId(hostRect, zoneRects, draggedHost?.zoneId);
        if (nextTarget !== dropTargetZoneIdRef.current) {
          dropTargetZoneIdRef.current = nextTarget;
          setNodes((prev) =>
            prev.map((n) =>
              n.type === 'zoneNode'
                ? { ...n, data: { ...n.data, isDropTarget: n.id === nextTarget } }
                : n
            )
          );
        }
      }
    },
    [setNodes]
  );

  const onNodeDragStop = useCallback(
    (_ev: React.MouseEvent, node: Node) => {
      const start = dragStartPosRef.current.get(node.id);
      const last = lastDragPosRef.current.get(node.id) ?? start;
      dragStartPosRef.current.delete(node.id);
      lastDragPosRef.current.delete(node.id);

      const api = getTopologyBindings();

      if (node.type === 'zoneNode') {
        const zone = snapshotRef.current.zones.find((z) => z.id === node.id);
        const zRect = getZoneRectFromNode(node, zone);
        const updates: Record<string, TopologyNodePosition> = {
          [node.id]: {
            x: Math.round(zRect.x),
            y: Math.round(zRect.y),
            width: Math.round(zRect.width),
            height: Math.round(zRect.height),
          },
        };
        const remDx = last ? node.position.x - last.x : 0;
        const remDy = last ? node.position.y - last.y : 0;
        const liveNodeById = new Map(nodesRef.current.map((n) => [n.id, n]));
        for (const h of scopedHostsRef.current) {
          if (h.zoneId === node.id) {
            const cur = liveNodeById.get(h.id)?.position;
            if (cur) {
              updates[h.id] = { x: Math.round(cur.x + remDx), y: Math.round(cur.y + remDy) };
            }
          }
        }
        if (remDx !== 0 || remDy !== 0) {
          setNodes((prev) =>
            prev.map((n) => {
              const u = updates[n.id];
              return u && n.id !== node.id ? { ...n, position: { x: u.x, y: u.y } } : n;
            })
          );
        }
        if (zone) {
          setSnapshot((prev) => ({
            ...prev,
            zones: prev.zones.map((z) =>
              z.id === zone.id ? { ...z, ...updates[node.id] } : z
            ),
          }));
          if (api?.SaveTopologyZone) {
            void api.SaveTopologyZone({ ...zone, ...updates[node.id] });
          }
        }
        void persistPositions(updates);
        return;
      }

      if (node.type === 'hostNode') {
        if (dropTargetZoneIdRef.current !== null) {
          dropTargetZoneIdRef.current = null;
          setNodes((prev) =>
            prev.map((n) =>
              n.type === 'zoneNode' && (n.data as TopologyZoneNodeData)?.isDropTarget
                ? { ...n, data: { ...n.data, isDropTarget: false } }
                : n
            )
          );
        }

        if (layoutModeRef.current === 'zones' && snapshotRef.current.zones.length > 0) {
          const draggedHost = scopedHostsRef.current.find((h) => h.id === node.id);
          const zoneNodes = nodesRef.current.filter((n) => n.type === 'zoneNode');
          const zoneRects = zoneNodes.map((n) => ({
            id: n.id,
            rect: getZoneRectFromNode(n, snapshotRef.current.zones.find((z) => z.id === n.id)),
          }));
          const hostRect: RectBox = {
            x: node.position.x,
            y: node.position.y,
            width: node.width || 256,
            height: node.height || 140,
          };
          const targetZoneId = findDropTargetZoneId(hostRect, zoneRects, draggedHost?.zoneId);

          if (targetZoneId) {
            const targetZone = snapshotRef.current.zones.find((z) => z.id === targetZoneId);
            const targetRect = zoneRects.find((zr) => zr.id === targetZoneId)?.rect;
            if (targetZone && targetRect) {
              const expanded = computeExpandedZoneBounds(targetRect, hostRect);
              const updates: Record<string, TopologyNodePosition> = {
                [node.id]: expanded.hostPos,
              };
              if (expanded.grew) {
                updates[targetZoneId] = expanded.zoneRect;
                setSnapshot((prev) => ({
                  ...prev,
                  zones: prev.zones.map((z) =>
                    z.id === targetZoneId ? { ...z, ...expanded.zoneRect } : z
                  ),
                }));
                if (api?.SaveTopologyZone) {
                  void api.SaveTopologyZone({ ...targetZone, ...expanded.zoneRect });
                }
              }
              setNodes((prev) =>
                prev.map((n) => {
                  if (n.id === node.id) {
                    return { ...n, position: expanded.hostPos };
                  }
                  if (expanded.grew && n.id === targetZoneId) {
                    return {
                      ...n,
                      position: { x: expanded.zoneRect.x, y: expanded.zoneRect.y },
                      style: { ...n.style, width: expanded.zoneRect.width, height: expanded.zoneRect.height },
                      width: expanded.zoneRect.width,
                      height: expanded.zoneRect.height,
                    };
                  }
                  return n;
                })
              );

              if (draggedHost && draggedHost.zoneId !== targetZoneId && api?.SaveTopologyHost) {
                void api
                  .SaveTopologyHost(buildHostSavePayload(draggedHost, targetZoneId))
                  .then(async () => {
                    await onRefreshVault?.();
                    showToast(`Assigned "${draggedHost.label}" to zone "${targetZone.name}".`);
                  })
                  .catch((err) => {
                    showToast(`Failed to assign zone: ${err instanceof Error ? err.message : String(err)}`);
                  });
              }
              void persistPositions(updates);
              return;
            }
          } else if (draggedHost && draggedHost.zoneId) {
            const oldZoneName =
              snapshotRef.current.zones.find((z) => z.id === draggedHost.zoneId)?.name ||
              draggedHost.zoneId;
            const updates: Record<string, TopologyNodePosition> = {
              [node.id]: { x: Math.round(node.position.x), y: Math.round(node.position.y) },
            };
            if (api?.SaveTopologyHost) {
              void api
                .SaveTopologyHost(buildHostSavePayload(draggedHost, undefined))
                .then(async () => {
                  await onRefreshVault?.();
                  showToast(`Removed "${draggedHost.label}" from zone "${oldZoneName}".`);
                })
                .catch((err) => {
                  showToast(`Failed to remove from zone: ${err instanceof Error ? err.message : String(err)}`);
                });
            }
            void persistPositions(updates);
            return;
          }
        }
      }

      const updates: Record<string, TopologyNodePosition> = {
        [node.id]: {
          x: Math.round(node.position.x),
          y: Math.round(node.position.y),
          width: node.style?.width ? Number(node.style.width) : undefined,
          height: node.style?.height ? Number(node.style.height) : undefined,
        },
      };
      void persistPositions(updates);
    },
    [onRefreshVault, persistPositions, setNodes, showToast]
  );

  const onConnectStart = useCallback(
    (_ev: React.MouseEvent | React.TouchEvent, params: OnConnectStartParams) => {
      connectStartNodeRef.current = params.nodeId ?? null;
    },
    []
  );

  const onConnectEnd = useCallback(() => {
    connectStartNodeRef.current = null;
  }, []);

  const isValidConnection = useCallback(
    (conn: Connection) => Boolean(conn.source && conn.target && conn.source !== conn.target),
    []
  );

  const onConnect = useCallback((conn: Connection) => {
    if (!conn.source || !conn.target || conn.source === conn.target) return;
    const startId = connectStartNodeRef.current;
    connectStartNodeRef.current = null;
    const source = startId && startId === conn.target ? conn.target : conn.source;
    const target = source === conn.source ? conn.target : conn.source;
    setShowZoneForm(false);
    setShowHostForm(false);
    setPendingConn({ source, target });
    setConnKind('pivot');
    setConnLabel('');
    setConnPort('');
  }, []);

  const handleConfirmPendingConn = useCallback(async () => {
    if (!pendingConn) return;
    const api = getTopologyBindings();
    if (!api?.SaveTopologyEdge) {
      showToast('Topology save binding unavailable.');
      return;
    }
    try {
      const saved = await api.SaveTopologyEdge({
        id: '',
        engagementId: effectiveEngId || undefined,
        sourceId: pendingConn.source,
        targetId: pendingConn.target,
        kind: connKind,
        label: connLabel.trim() || undefined,
        port: connPort.trim() || undefined,
        bidirectional: connKind === 'ad_trust',
        source: 'manual',
      });
      if (saved && saved.id) {
        setSnapshot((prev) => ({
          ...prev,
          edges: [...prev.edges.filter((e) => e.id !== saved.id), saved],
        }));
      }
      setPendingConn(null);
      await loadSnapshot();
      showToast('Link created.');
    } catch (err) {
      showToast(`Failed to create link: ${err instanceof Error ? err.message : String(err)}`);
    }
  }, [connKind, connLabel, connPort, effectiveEngId, loadSnapshot, pendingConn, showToast]);

  const handleAutoLayout = useCallback(async () => {
    const tierOrder: Record<TopologyZoneKind, number> = {
      external: 0,
      dmz: 1,
      internal: 2,
      ad_domain: 3,
      cloud: 2,
      mgmt: 3,
      isolated: 4,
    };
    const sortedZones = [...snapshot.zones].sort((a, b) => (tierOrder[a.kind] ?? 2) - (tierOrder[b.kind] ?? 2));
    const updates: Record<string, TopologyNodePosition> = {
      'client-node': { x: 40, y: 200 },
    };
    const api = getTopologyBindings();

    const tierY: Record<number, number> = {};
    let maxZoneBottom = 0;
    for (const z of sortedZones) {
      const t = tierOrder[z.kind] ?? 2;
      const members = scopedHosts.filter((h) => h.zoneId === z.id);
      const zH = Math.max(250, 96 + members.length * 195);
      const zW = 360;
      const zx = 340 + t * 420;
      const zy = tierY[t] ?? 50;
      tierY[t] = zy + zH + 40;
      if (zy + zH > maxZoneBottom) maxZoneBottom = zy + zH;
      updates[z.id] = { x: zx, y: zy, width: zW, height: zH };
      if (api?.SaveTopologyZone) {
        await api.SaveTopologyZone({ ...z, x: zx, y: zy, width: zW, height: zH });
      }
      members.forEach((m, idx) => {
        updates[m.id] = { x: zx + 46, y: zy + 78 + idx * 195 };
      });
    }

    const unzoned = scopedHosts.filter((h) => !h.zoneId || !snapshot.zones.some((z) => z.id === h.zoneId));
    const unzonedStartY = Math.max(460, maxZoneBottom + 60);
    unzoned.forEach((h, idx) => {
      updates[h.id] = { x: 340 + (idx % 2) * 320, y: unzonedStartY + Math.floor(idx / 2) * 195 };
    });

    await persistPositions(updates);
    await loadSnapshot();
    setLayoutMode('zones');
    showToast('Auto-layout applied and saved to Vault.');
  }, [loadSnapshot, persistPositions, scopedHosts, showToast, snapshot.zones]);

  const handleCreateZone = async () => {
    const api = getTopologyBindings();
    if (!api?.SaveTopologyZone || !newZoneName.trim()) return;
    const saved = await api.SaveTopologyZone({
      id: '',
      engagementId: effectiveEngId || undefined,
      name: newZoneName.trim(),
      kind: newZoneKind,
      cidr: newZoneCIDR.trim() || undefined,
      domain: newZoneDomain.trim() || undefined,
      x: 360 + (snapshot.zones.length % 2) * 520,
      y: 60 + Math.floor(snapshot.zones.length / 2) * 400,
      width: 440,
      height: 320,
    });
    setNewZoneName('');
    setNewZoneCIDR('');
    setNewZoneDomain('');
    setShowZoneForm(false);
    setSelectedZoneId(saved.id);
    setSelectedHostId(null);
    setSelectedEdgeId(null);
    setLayoutMode('zones');
    await loadSnapshot();
    showToast(`Created zone "${saved.name}".`);
  };

  const handleCreateHost = async () => {
    const api = getTopologyBindings();
    if (!api?.SaveTopologyHost || !newHostLabel.trim() || !newHostAddr.trim()) return;
    const targetZoneId = newHostZoneId || undefined;
    const saved = await api.SaveTopologyHost({
      id: '',
      label: newHostLabel.trim(),
      address: newHostAddr.trim(),
      port: newHostAssetOnly ? 0 : 22,
      engagementId: effectiveEngId || undefined,
      role: newHostRole || undefined,
      roles: newHostRole ? [newHostRole] : undefined,
      zoneId: targetZoneId,
      compromiseStatus: 'discovered',
      assetOnly: newHostAssetOnly,
    });
    if (targetZoneId) {
      const targetZone = snapshotRef.current.zones.find((z) => z.id === targetZoneId);
      const zoneNode = nodesRef.current.find((n) => n.id === targetZoneId);
      if (targetZone) {
        const zRect = zoneNode
          ? getZoneRectFromNode(zoneNode, targetZone)
          : { x: targetZone.x, y: targetZone.y, width: targetZone.width || 480, height: targetZone.height || 350 };
        const memberCount = scopedHostsRef.current.filter((h) => h.zoneId === targetZoneId).length;
        const proposedHostRect: RectBox = {
          x: zRect.x + 28,
          y: zRect.y + 76 + memberCount * 165,
          width: 256,
          height: 140,
        };
        const expanded = computeExpandedZoneBounds(zRect, proposedHostRect);
        const posUpdates: Record<string, TopologyNodePosition> = { [saved.id]: expanded.hostPos };
        if (expanded.grew) {
          posUpdates[targetZoneId] = expanded.zoneRect;
          if (api.SaveTopologyZone) {
            await api.SaveTopologyZone({ ...targetZone, ...expanded.zoneRect });
          }
        }
        await persistPositions(posUpdates);
      }
    }
    setNewHostLabel('');
    setNewHostAddr('');
    setShowHostForm(false);
    setSelectedHostId(saved.id);
    setSelectedZoneId(null);
    await onRefreshVault?.();
    await loadSnapshot();
    showToast(`Added asset "${saved.label}".`);
  };

  const handleGenerateFromScope = async () => {
    const api = getTopologyBindings();
    if (!api?.GenerateTopologyZonesFromScope || !activeEngagementId) return;
    const created = await api.GenerateTopologyZonesFromScope(activeEngagementId);
    await onRefreshVault?.();
    await loadSnapshot();
    setLayoutMode('zones');
    showToast(created.length > 0 ? `Generated ${created.length} zone(s) from Engagement scope.` : 'All scope ranges already have zones.');
  };

  const handleExportMermaid = async (toEvidence: boolean) => {
    const api = getTopologyBindings();
    if (!api?.ExportTopologyMermaid) return;
    const md = await api.ExportTopologyMermaid(effectiveEngId);
    if (toEvidence && onSaveToEvidence) {
      await onSaveToEvidence(
        `Network Topology — ${activeEngagementName || 'Global'}`,
        'Open Ports/Services',
        `\`\`\`mermaid\n${md}\n\`\`\``
      );
      showToast('Mermaid topology saved to Evidence Vault.');
    } else if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(md);
      showToast('Mermaid diagram copied to clipboard.');
    }
    setShowExportMenu(false);
  };

  const handleExportSvgOrPng = async (kind: 'svg' | 'png') => {
    const svg = buildTopologySVG({
      zones: snapshot.zones,
      hosts: scopedHosts,
      edges: snapshot.edges,
      portsByHost,
      positions: snapshot.layout?.positions || {},
      title: `DoubleAgent Topology — ${activeEngagementName || 'Global'}`,
    });
    const base = `doubleagent-topology-${(activeEngagementName || 'global').toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
    if (kind === 'svg') {
      downloadSvgFile(svg, `${base}.svg`);
      showToast(`Exported ${base}.svg`);
    } else {
      await downloadPngFromSvg(svg, `${base}.png`);
      showToast(`Exported ${base}.png`);
    }
    setShowExportMenu(false);
  };

  const selectedHost = useMemo(() => scopedHosts.find((h) => h.id === selectedHostId) || null, [scopedHosts, selectedHostId]);
  const selectedZone = useMemo(() => snapshot.zones.find((z) => z.id === selectedZoneId) || null, [snapshot.zones, selectedZoneId]);
  const selectedEdge = useMemo(() => snapshot.edges.find((e) => e.id === selectedEdgeId) || null, [snapshot.edges, selectedEdgeId]);

  const resolveNodeLabel = useCallback(
    (id: string) => {
      if (id === 'client-node') return 'DoubleAgent Client';
      const host = scopedHosts.find((h) => h.id === id);
      if (host) return host.label;
      const zone = snapshot.zones.find((z) => z.id === id);
      if (zone) return `Zone: ${zone.name}`;
      return id;
    },
    [scopedHosts, snapshot.zones]
  );

  const onNodeClick = useCallback((_ev: React.MouseEvent, node: Node) => {
    if (node.type === 'hostNode') {
      setSelectedHostId(node.id);
      setSelectedZoneId(null);
      setSelectedEdgeId(null);
    } else if (node.type === 'zoneNode') {
      setSelectedZoneId(node.id);
      setSelectedHostId(null);
      setSelectedEdgeId(null);
    } else {
      setSelectedHostId(null);
      setSelectedZoneId(null);
      setSelectedEdgeId(null);
    }
  }, []);

  const onEdgeClick = useCallback((_ev: React.MouseEvent, edge: Edge) => {
    const edgeId = (edge.data as { edgeId?: string } | undefined)?.edgeId;
    if (edgeId) {
      setSelectedEdgeId(edgeId);
      setSelectedHostId(null);
      setSelectedZoneId(null);
    }
  }, []);

  return (
    <div className={`network-map-view ${isDocked ? 'is-docked' : ''}`} role="region" aria-label="Network Topology Map">
      {/* Top Toolbar */}
      <header className="network-map-toolbar">
        <div className="network-map-title-group">
          <CyberIcon name="network" size={16} />
          <strong className="network-map-title">Network Topology Map</strong>
          {activeEngagementName && (
            <button
              type="button"
              className={`topo-scope-chip ${scopeMode === 'eng' ? 'is-active' : ''}`}
              onClick={() => setScopeMode((p) => (p === 'eng' ? 'all' : 'eng'))}
              title="Toggle between Active Engagement scope and All Vault hosts"
            >
              {scopeMode === 'eng' ? `ENG: ${activeEngagementName}` : 'ALL VAULT'}
            </button>
          )}
        </div>

        <div className="network-map-controls">
          <div className="network-map-search-wrapper">
            <CyberIcon name="search" size={12} />
            <input
              type="text"
              aria-label="Search Network Nodes"
              placeholder="Filter hosts, IPs, tags..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
            {searchQuery && (
              <button type="button" className="search-clear-btn" onClick={() => setSearchQuery('')}>
                <CyberIcon name="close" size={11} />
              </button>
            )}
          </div>

          <div className="network-map-filter-group" role="group" aria-label="Filter Mode">
            {([
              ['all', `All (${scopedHosts.length})`],
              ['active', `Active (${stats.activeSessions})`],
              ['pivots', 'Pivots'],
              ['compromised', `Owned (${stats.compromisedHosts})`],
              ['tunnels', `Tunnels (${stats.activeTunnels})`],
              ['jumps', `Jumps (${stats.jumpChains})`],
            ] as Array<[TopologyFilterMode, string]>).map(([id, label]) => (
              <button key={id} type="button" className={`topo-mode-btn ${filterMode === id ? 'active' : ''}`} onClick={() => setFilterMode(id)}>
                {label}
              </button>
            ))}
          </div>

          <select
            aria-label="Layout Mode"
            className="topo-layout-select"
            value={layoutMode}
            onChange={(e) => setLayoutMode(e.target.value as TopologyLayoutMode)}
          >
            <option value="zones">Zones (Persisted)</option>
            <option value="hierarchical">Hierarchical</option>
            <option value="subnets">Subnet Clusters</option>
            <option value="grid">Grid Array</option>
          </select>
          <button
            type="button"
            className={`topo-toolbar-btn ${navMode === 'touchpad' ? 'is-active' : ''}`}
            aria-label="Toggle Touchpad or Mouse Navigation"
            title={
              navMode === 'touchpad'
                ? 'Touchpad mode: 2-finger swipe pans, pinch / Ctrl+scroll zooms'
                : 'Mouse mode: wheel zooms, drag pans'
            }
            onClick={toggleNavMode}
          >
            <CyberIcon name={navMode === 'touchpad' ? 'swap' : 'target'} size={12} />
            {navMode === 'touchpad' ? 'TOUCHPAD' : 'MOUSE'}
          </button>
        </div>

        <div className="network-map-stats">
          <span className="topo-stat-pill" title="Total Configured Hosts">
            <strong>{stats.totalHosts}</strong> Hosts
          </span>
          <span className="topo-stat-pill" title="Distinct Subnets">
            <strong>{stats.totalSubnets}</strong> Subnets
          </span>
          <button type="button" className="topo-toolbar-btn" onClick={() => { setShowZoneForm((v) => !v); setShowHostForm(false); }}>
            <CyberIcon name="plus" size={12} /> ZONE
          </button>
          <button type="button" className="topo-toolbar-btn" onClick={() => { setShowHostForm((v) => !v); setShowZoneForm(false); }}>
            <CyberIcon name="plus" size={12} /> HOST
          </button>
          {activeEngagementId && (
            <button type="button" className="topo-toolbar-btn" onClick={() => void handleGenerateFromScope()} title="Generate Zones from Engagement Scope Ranges">
              <CyberIcon name="layers" size={12} /> FROM SCOPE
            </button>
          )}
          <button type="button" className="topo-toolbar-btn" onClick={() => void handleAutoLayout()} title="Arrange Zones & Hosts Left-to-Right">
            <CyberIcon name="grid" size={12} /> AUTO-LAYOUT
          </button>
          {onOpenNmapImport && (
            <button type="button" className="topo-toolbar-btn" onClick={onOpenNmapImport}>
              <CyberIcon name="radar" size={12} /> NMAP
            </button>
          )}
          <div className="topo-export-wrap">
            <button type="button" className="topo-toolbar-btn" onClick={() => setShowExportMenu((v) => !v)}>
              <CyberIcon name="download" size={12} /> EXPORT
            </button>
            {showExportMenu && (
              <div className="topo-export-menu" role="menu">
                <button type="button" role="menuitem" onClick={() => void handleExportMermaid(false)}>Copy Mermaid</button>
                <button type="button" role="menuitem" onClick={() => void handleExportSvgOrPng('svg')}>Download SVG</button>
                <button type="button" role="menuitem" onClick={() => void handleExportSvgOrPng('png')}>Download PNG</button>
                {onSaveToEvidence && (
                  <button type="button" role="menuitem" onClick={() => void handleExportMermaid(true)}>Save to Evidence Vault</button>
                )}
              </div>
            )}
          </div>
          {onClose && (
            <button type="button" className="topo-close-btn" aria-label="Close Network Map" onClick={onClose}>
              <CyberIcon name="close" size={14} />
            </button>
          )}
        </div>
      </header>

      {/* Inline Quick-Create Bars */}
      {showZoneForm && (
        <div className="topo-quickbar">
          <span className="cyber-label">NEW ZONE</span>
          <input className="cyber-hud-input" placeholder="Name (e.g. DMZ / AD Core)" value={newZoneName} onChange={(e) => setNewZoneName(e.target.value)} />
          <select className="cyber-hud-select" value={newZoneKind} onChange={(e) => setNewZoneKind(e.target.value as TopologyZoneKind)}>
            {Object.entries(ZONE_KIND_META).map(([k, v]) => (
              <option key={k} value={k}>{v.label}</option>
            ))}
          </select>
          <input className="cyber-hud-input" placeholder="CIDR (10.10.10.0/24)" value={newZoneCIDR} onChange={(e) => setNewZoneCIDR(e.target.value)} />
          <input className="cyber-hud-input" placeholder="Domain (corp.local)" value={newZoneDomain} onChange={(e) => setNewZoneDomain(e.target.value)} />
          <button type="button" className="cyber-btn cyber-btn-primary cyber-btn-sm" onClick={() => void handleCreateZone()}>Create Zone</button>
          <button type="button" className="cyber-btn cyber-btn-secondary cyber-btn-sm" onClick={() => setShowZoneForm(false)}>Cancel</button>
        </div>
      )}

      {showHostForm && (
        <div className="topo-quickbar">
          <span className="cyber-label">NEW ASSET / HOST</span>
          <input className="cyber-hud-input" placeholder="Label (DC01)" value={newHostLabel} onChange={(e) => setNewHostLabel(e.target.value)} />
          <input className="cyber-hud-input" placeholder="IP / Host (172.16.20.10)" value={newHostAddr} onChange={(e) => setNewHostAddr(e.target.value)} />
          <select className="cyber-hud-select" value={newHostRole} onChange={(e) => setNewHostRole(e.target.value as HostRole)}>
            {Object.entries(ROLE_META).map(([k, v]) => (
              <option key={k} value={k}>{v.label}</option>
            ))}
          </select>
          <select className="cyber-hud-select" value={newHostZoneId} onChange={(e) => setNewHostZoneId(e.target.value)}>
            <option value="">No Zone</option>
            {snapshot.zones.map((z) => (
              <option key={z.id} value={z.id}>{z.name}</option>
            ))}
          </select>
          <label className="webrecon-toggle-chip">
            <input type="checkbox" checked={newHostAssetOnly} onChange={(e) => setNewHostAssetOnly(e.target.checked)} />
            <span>ASSET-ONLY</span>
          </label>
          <button type="button" className="cyber-btn cyber-btn-primary cyber-btn-sm" onClick={() => void handleCreateHost()}>Create Host</button>
          <button type="button" className="cyber-btn cyber-btn-secondary cyber-btn-sm" onClick={() => setShowHostForm(false)}>Cancel</button>
        </div>
      )}

      {pendingConn && (() => {
        const srcName = resolveNodeLabel(pendingConn.source);
        const dstName = resolveNodeLabel(pendingConn.target);
        return (
          <div className="topo-quickbar topo-edge-popover">
            <span className="cyber-label">
              LINK: {srcName} &rarr; {dstName}
            </span>
            <button
              type="button"
              className="topo-mini-btn topo-swap-btn"
              aria-label="Swap Link Direction"
              title="Swap source and target direction"
              onClick={() => setPendingConn({ source: pendingConn.target, target: pendingConn.source })}
            >
              <CyberIcon name="swap" size={11} /> Swap
            </button>
            <select className="cyber-hud-select" value={connKind} onChange={(e) => setConnKind(e.target.value as TopologyEdgeKind)}>
              {PRIMARY_EDGE_KINDS.map((k) => (
                <option key={k} value={k}>
                  {EDGE_KIND_META[k].label}
                </option>
              ))}
            </select>
            <input
              className="cyber-hud-input"
              placeholder="Label (ligolo / WinRM)"
              value={connLabel}
              onChange={(e) => setConnLabel(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void handleConfirmPendingConn();
                if (e.key === 'Escape') setPendingConn(null);
              }}
            />
            <input
              className="cyber-hud-input"
              placeholder="Port"
              value={connPort}
              onChange={(e) => setConnPort(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void handleConfirmPendingConn();
                if (e.key === 'Escape') setPendingConn(null);
              }}
            />
            <button
              type="button"
              className="cyber-btn cyber-btn-primary cyber-btn-sm"
              onClick={() => void handleConfirmPendingConn()}
            >
              Create Link
            </button>
            <button type="button" className="cyber-btn cyber-btn-secondary cyber-btn-sm" onClick={() => setPendingConn(null)}>Cancel</button>
            <div className="topo-link-reading is-inline">
              {formatEdgeReading(connKind, srcName, dstName, connPort, connKind === 'ad_trust')}
            </div>
          </div>
        );
      })()}

      {toast && (
        <div className="topo-toast">
          <span>{toast}</span>
          <button type="button" className="topo-mini-btn" onClick={() => setToast(null)}>
            <CyberIcon name="close" size={11} />
          </button>
        </div>
      )}

      {/* Main Canvas */}
      <div className="network-map-canvas-container" ref={canvasWrapRef}>
        <ReactFlow
          nodes={nodes}
          edges={edges}
          onInit={(inst) => {
            rfInstanceRef.current = inst;
          }}
          onNodesChange={onNodesChange}
          onEdgesChange={onEdgesChange}
          onNodeClick={onNodeClick}
          onEdgeClick={onEdgeClick}
          onNodeDragStart={onNodeDragStart}
          onNodeDrag={onNodeDrag}
          onNodeDragStop={onNodeDragStop}
          onConnect={onConnect}
          onConnectStart={onConnectStart}
          onConnectEnd={onConnectEnd}
          onClickConnectStart={onConnectStart}
          onClickConnectEnd={onConnectEnd}
          isValidConnection={isValidConnection}
          connectionMode={ConnectionMode.Loose}
          connectionRadius={36}
          connectionLineStyle={CONNECTION_LINE_STYLE}
          nodeTypes={nodeTypes}
          elevateNodesOnSelect={false}
          defaultEdgeOptions={DEFAULT_EDGE_OPTIONS}
          panOnScroll={navMode === 'touchpad'}
          panOnScrollMode={PanOnScrollMode.Free}
          panOnScrollSpeed={0.9}
          zoomOnScroll={navMode === 'mouse'}
          zoomOnPinch={true}
          panOnDrag={true}
          fitView
          fitViewOptions={{ padding: 0.2 }}
          minZoom={0.15}
          maxZoom={2.5}
          proOptions={{ hideAttribution: true }}
        >
          <Background variant={BackgroundVariant.Dots} gap={22} size={1.2} className="network-map-flow-bg" />
          <Controls className="network-map-flow-controls" showInteractive={false} />
          <MiniMap
            className="network-map-minimap"
            maskColor="rgba(4, 8, 15, 0.78)"
            nodeColor={(n) => {
              if (n.type === 'clientNode') return 'var(--accent-bright)';
              if (n.type === 'zoneNode') return 'rgba(148, 163, 184, 0.22)';
              const d = n.data as TopologyNodeData;
              if (d.status === 'active') return '#10b981';
              if (d.status === 'tunnel') return '#ec4899';
              if (d.compromiseStatus === 'owned' || d.compromiseStatus === 'privileged') return '#ff003c';
              if (d.compromiseStatus === 'foothold') return '#ffaa00';
              return '#475569';
            }}
          />
        </ReactFlow>

        <TopologyInspector
          activeEngagementId={activeEngagementId}
          selectedHost={selectedHost}
          selectedZone={selectedZone}
          selectedEdge={selectedEdge}
          hosts={scopedHosts}
          groups={groups}
          zones={snapshot.zones}
          edges={snapshot.edges}
          ports={snapshot.portFindings}
          routes={snapshot.routes}
          credentials={credentials}
          notes={notes}
          proxyProfiles={proxyProfiles}
          hostTunnels={selectedHost ? activeTunnels.filter((t) => isTunnelMatchingHost(t, selectedHost.id, selectedHost.address, forwardRules)) : EMPTY_TUNNELS}
          hostRules={selectedHost ? forwardRules.filter((r) => r.hostId === selectedHost.id) : EMPTY_RULES}
          effectiveHops={selectedHost ? getEffectiveJumpHopsForHost(selectedHost, proxyProfiles) : EMPTY_STRINGS}
          highlightedPath={highlightedPath}
          isPathTracing={Boolean(selectedHost && tracedTargetId === selectedHost.id)}
          onToggleTracePath={(id) => setTracedTargetId((prev) => (prev === id ? null : id))}
          onSaveHost={async (rec: TopologyHostRecord) => {
            const api = getTopologyBindings();
            if (!api?.SaveTopologyHost) return;
            await api.SaveTopologyHost(rec);
            await onRefreshVault?.();
            await loadSnapshot();
          }}
          onDeleteHost={async (hostId) => {
            const api = getTopologyBindings();
            if (!api?.DeleteHost) return;
            await api.DeleteHost(hostId);
            setSelectedHostId(null);
            await onRefreshVault?.();
            await loadSnapshot();
          }}
          onSaveZone={async (z) => {
            const api = getTopologyBindings();
            if (!api?.SaveTopologyZone) return;
            await api.SaveTopologyZone(z);
            await loadSnapshot();
          }}
          onDeleteZone={async (zid) => {
            const api = getTopologyBindings();
            if (!api?.DeleteTopologyZone) return;
            await api.DeleteTopologyZone(zid);
            setSelectedZoneId(null);
            await onRefreshVault?.();
            await loadSnapshot();
          }}
          onSaveEdge={async (e) => {
            const api = getTopologyBindings();
            if (!api?.SaveTopologyEdge) return;
            const saved = await api.SaveTopologyEdge(e);
            if (saved && saved.id) {
              setSnapshot((prev) => ({
                ...prev,
                edges: [...prev.edges.filter((item) => item.id !== saved.id), saved],
              }));
            }
            await loadSnapshot();
          }}
          onDeleteEdge={async (eid) => {
            const api = getTopologyBindings();
            if (!api?.DeleteTopologyEdge) return;
            await api.DeleteTopologyEdge(eid);
            setSelectedEdgeId(null);
            await loadSnapshot();
          }}
          onSavePort={async (pf) => {
            const api = getTopologyBindings();
            if (!api?.SavePortFinding) return;
            await api.SavePortFinding(pf);
            await loadSnapshot();
          }}
          onDeletePort={async (pid) => {
            const api = getTopologyBindings();
            if (!api?.DeletePortFinding) return;
            await api.DeletePortFinding(pid);
            await loadSnapshot();
          }}
          onAddHostInZone={(zid) => {
            setNewHostZoneId(zid);
            setShowHostForm(true);
            setShowZoneForm(false);
          }}
          onConnectHost={onConnectHost}
          onSplitConnectHost={onSplitConnectHost}
          onOpenSftp={onOpenSftp}
          onOpenNotes={onOpenNotes}
          onOpenWebRecon={onOpenWebRecon}
          onOpenApiTester={onOpenApiTester}
          onStartTunnel={onStartTunnel}
          onStopTunnel={onStopTunnel}
          onOpenForwardingManager={onOpenForwardingManager}
          onClose={() => {
            setSelectedHostId(null);
            setSelectedZoneId(null);
            setSelectedEdgeId(null);
          }}
        />
      </div>

      {/* Bottom Legend */}
      <footer className="network-map-legend">
        <div className="legend-item"><span className="legend-line direct-line" /> Direct SSH Connection</div>
        <div className="legend-item"><span className="legend-line jump-line" /> Multi-Hop Jump Chain</div>
        <div className="legend-item"><span className="legend-line tunnel-line" /> Active Forward Tunnel</div>
        <div className="legend-item"><span className="legend-line trust-line" /> AD Trust / Firewall</div>
        <div className="legend-item"><span className="topo-compromise-dot is-discovered" /> Discovered</div>
        <div className="legend-item"><span className="topo-compromise-dot is-foothold" /> Foothold</div>
        <div className="legend-item"><span className="topo-compromise-dot is-owned" /> Owned</div>
        <div className="legend-item">
          Zones: <strong>{stats.totalZones}</strong> · Drag hosts into zones · Drag zone edges to resize
        </div>
      </footer>
    </div>
  );
};
