import { ForwardTunnelStatus, ForwardRule } from './forward';
import type { NetworkRoute } from './pivot';

export type TopologyNodeType = 'client' | 'host' | 'zone';
export type TopologyNodeStatus = 'active' | 'tunnel' | 'configured';
export type TopologyEdgeType = 'direct' | 'jump' | 'tunnel' | 'pivot' | 'modeled';
export type TopologyFilterMode = 'all' | 'active' | 'tunnels' | 'jumps' | 'pivots' | 'compromised';
export type TopologyLayoutMode = 'zones' | 'hierarchical' | 'subnets' | 'grid';

export type HostOS = '' | 'windows' | 'linux' | 'network' | 'macos' | 'other';

export type HostRole =
  | ''
  | 'dc'
  | 'adcs'
  | 'web'
  | 'db'
  | 'fileserver'
  | 'mail'
  | 'workstation'
  | 'server'
  | 'pivot'
  | 'firewall'
  | 'app'
  | 'other';

export type HostCompromiseStatus =
  | ''
  | 'discovered'
  | 'foothold'
  | 'privileged'
  | 'owned'
  | 'out_of_scope';

export type TopologyZoneKind =
  | 'external'
  | 'dmz'
  | 'internal'
  | 'ad_domain'
  | 'mgmt'
  | 'cloud'
  | 'isolated';

export type TopologyEdgeKind =
  | 'reachable_via'
  | 'pivot'
  | 'firewall_allow'
  | 'ad_trust'
  | 'lateral_path'
  | 'dependency'
  | 'info';

export interface ScriptResult {
  id: string;
  output: string;
}

export interface PortFinding {
  id: string;
  hostId: string;
  engagementId?: string;
  port: number;
  protocol: string;
  service: string;
  product?: string;
  version?: string;
  state: string;
  scriptResults?: ScriptResult[];
  source: string;
  createdAt?: string;
}

export interface TopologyZone {
  id: string;
  engagementId?: string;
  name: string;
  kind: TopologyZoneKind;
  cidr?: string;
  domain?: string;
  vlan?: string;
  color?: string;
  notes?: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface TopologyEdge {
  id: string;
  engagementId?: string;
  sourceId: string;
  targetId: string;
  kind: TopologyEdgeKind;
  label?: string;
  port?: string;
  protocol?: string;
  bidirectional?: boolean;
  notes?: string;
  source?: string;
}

export interface TopologyNodePosition {
  x: number;
  y: number;
  width?: number;
  height?: number;
}

export interface TopologyLayout {
  id: string;
  engagementId?: string;
  positions: Record<string, TopologyNodePosition>;
  updatedAt?: string;
}

export interface TopologySnapshot {
  engagementId?: string;
  zones: TopologyZone[];
  edges: TopologyEdge[];
  layout: TopologyLayout;
  portFindings: PortFinding[];
  routes: NetworkRoute[];
}

export interface TopologyHostRecord {
  id: string;
  label: string;
  address: string;
  port: number;
  groupId?: string;
  identityId?: string;
  initialDir?: string;
  tags?: string[];
  color?: string;
  favorite?: boolean;
  jumpChain?: string[];
  proxyProfileId?: string;
  proxyCommand?: string;
  engagementId?: string;
  fqdn?: string;
  domain?: string;
  secondaryIps?: string[];
  os?: HostOS;
  role?: HostRole;
  roles?: HostRole[];
  compromiseStatus?: HostCompromiseStatus;
  zoneId?: string;
  summaryNote?: string;
  assetOnly?: boolean;
}

export interface TopologyServiceChip {
  id: string;
  kind: 'listener' | 'staging' | 'pivot' | 'pty';
  label: string;
  detail?: string;
  accent?: 'emerald' | 'cyan' | 'amber' | 'magenta';
}

export interface TopologyAttachedAgent {
  sessionId: string;
  hostId?: string;
  label: string;
  hostname?: string;
  ip?: string;
  active: boolean;
  services: TopologyServiceChip[];
}

export interface TopologyZoneNodeData {
  id: string;
  zone: TopologyZone;
  hostCount: number;
  isOnHighlightedPath?: boolean;
  isDimmed?: boolean;
  isDropTarget?: boolean;
  onResizeEnd?: (zoneId: string, x: number, y: number, width: number, height: number) => void;
}

export interface TopologyNodeData {
  id: string;
  label: string;
  nodeType: TopologyNodeType;
  hostId?: string;
  address?: string;
  port?: number;
  username?: string;
  groupName?: string;
  groupColor?: string;
  color?: string;
  tags?: string[];
  status: TopologyNodeStatus;
  fqdn?: string;
  domain?: string;
  secondaryIps?: string[];
  os?: HostOS;
  role?: HostRole;
  roles?: HostRole[];
  compromiseStatus?: HostCompromiseStatus;
  zoneId?: string;
  summaryNote?: string;
  assetOnly?: boolean;
  openPorts?: PortFinding[];
  activeSessionsCount?: number;
  activeTunnelsCount?: number;
  hostTunnels?: ForwardTunnelStatus[];
  hostRules?: ForwardRule[];
  jumpHops?: string[];
  notesCount?: number;
  isRemoteAgent?: boolean;
  isSyntheticAgent?: boolean;
  remoteAgentIp?: string;
  viaAgentLabel?: string;
  isOnHighlightedPath?: boolean;
  isDimmed?: boolean;
  services?: TopologyServiceChip[];
  onConnect?: (hostId: string) => void;
  onSplitConnect?: (hostId: string) => void;
  onOpenSftp?: (hostId: string, label: string) => void;
  onOpenNotes?: (hostId: string) => void;
  onTracePath?: (hostId: string) => void;
  onOpenWebRecon?: (targetUrl: string) => void;
  onStartTunnel?: (hostId: string, ruleId: string) => void;
  onStopTunnel?: (tunnelId: string) => void;
}

export interface TopologyEdgeData {
  edgeType: TopologyEdgeType;
  label?: string;
  jumpHopIndex?: number;
  tunnelInfo?: string;
  edgeId?: string;
  kind?: TopologyEdgeKind;
  bidirectional?: boolean;
}

export interface TopologyFilterOptions {
  searchQuery: string;
  filterMode: TopologyFilterMode;
  layoutMode: TopologyLayoutMode;
  selectedGroupId?: string;
}

export interface TopologyStats {
  totalHosts: number;
  totalZones: number;
  totalSubnets: number;
  activeSessions: number;
  activeTunnels: number;
  jumpChains: number;
  compromisedHosts: number;
}

export interface TopologyHostItem {
  id: string;
  label: string;
  address: string;
  effectivePort: number;
  effectiveUser: string;
  groupId?: string;
  identityId?: string;
  engagementId?: string;
  tags?: string[];
  color?: string;
  jumpChain?: string[];
  proxyProfileId?: string;
  proxyCommand?: string;
  fqdn?: string;
  domain?: string;
  secondaryIps?: string[];
  os?: HostOS;
  role?: HostRole;
  roles?: HostRole[];
  compromiseStatus?: HostCompromiseStatus;
  zoneId?: string;
  summaryNote?: string;
  assetOnly?: boolean;
}

export interface TopologyGroupItem {
  id: string;
  name: string;
  color?: string;
}

export interface WailsTopologyBindings {
  GetTopologySnapshot?: (engagementId: string) => Promise<TopologySnapshot>;
  SaveTopologyZone?: (zone: TopologyZone) => Promise<TopologyZone>;
  DeleteTopologyZone?: (id: string) => Promise<void>;
  SaveTopologyEdge?: (edge: TopologyEdge) => Promise<TopologyEdge>;
  DeleteTopologyEdge?: (id: string) => Promise<void>;
  SaveTopologyLayout?: (layout: TopologyLayout) => Promise<void>;
  GenerateTopologyZonesFromScope?: (engagementId: string) => Promise<TopologyZone[]>;
  SavePortFinding?: (pf: PortFinding) => Promise<PortFinding>;
  DeletePortFinding?: (id: string) => Promise<void>;
  SaveTopologyHost?: (host: TopologyHostRecord) => Promise<TopologyHostItem>;
  DeleteHost?: (hostId: string) => Promise<void>;
  ExportTopologyMermaid?: (engagementId: string) => Promise<string>;
}
