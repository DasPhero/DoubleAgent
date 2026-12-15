import type { ManagedListenerInfo } from './listener';
import type { FileTransferServerInfo } from './fileTransfer';
import type { PivotInstanceInfo } from './pivot';

export interface OpsHostSnapshot {
  origin: 'local' | string;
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
  activeMode: 'local' | string;
  activeSessionId?: string;
  local: OpsHostSnapshot;
  agents: OpsHostSnapshot[];
}
