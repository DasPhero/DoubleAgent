import type { ManagedListenerInfo } from './listener';
import type { FileTransferServerInfo } from './fileTransfer';
import type { PivotInstanceInfo } from './pivot';

export const ELEVATION_PASSWORD_REQUIRED_PREFIX = 'ELEVATION_PASSWORD_REQUIRED:';

export interface RemoteDirEntry {
  name: string;
  relPath: string;
  fullPath: string;
  size: number;
  isDir: boolean;
  modTime: string;
  sha256?: string;
  md5?: string;
}

export interface RemoteAgentInfo {
  sessionId: string;
  label: string;
  hostname: string;
  os: string;
  arch: string;
  homeDir: string;
  defaultShell: string;
  stagingDir: string;
  primaryIp?: string;
  connectedAt: string;
  active: boolean;
}

export interface RemoteExecutionContext {
  mode: 'local' | 'agent';
  activeSessionId?: string;
  activeAgent?: RemoteAgentInfo | null;
  attachedAgents: RemoteAgentInfo[];
}

export interface RemoteDirListing {
  path: string;
  parent: string;
  entries: RemoteDirEntry[];
}

export interface AttachableSshSession {
  sessionId: string;
  label: string;
}

export interface OpsHostSnapshot {
  origin: 'local' | 'agent' | string;
  sessionId?: string;
  label: string;
  hostname?: string;
  ip?: string;
  active: boolean;
  listeners: ManagedListenerInfo[];
  fileServers: FileTransferServerInfo[];
  pivots: PivotInstanceInfo[];
}

export interface GlobalOpsOverview {
  activeMode: 'local' | 'agent' | string;
  activeSessionId?: string;
  local: OpsHostSnapshot;
  agents: OpsHostSnapshot[];
}
