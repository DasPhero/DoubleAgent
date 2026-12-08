export const DAEMON_TLS_FINGERPRINT_REQUIRED_PREFIX = 'DAEMON_TLS_FINGERPRINT_REQUIRED:';

export type DaemonTunnelKind = 'forward' | 'reverse' | 'socks5';

export interface RemoteDaemonInfo {
  hostname: string;
  os: string;
  arch: string;
  pid: number;
  homeDir: string;
  startedAt: string;
  connectedAt: string;
  mode: 'ssh' | 'tls' | string;
  target: string;
  label: string;
  socketPath?: string;
  listenAddr?: string;
  fingerprint?: string;
  version: string;
}

export interface DaemonTunnelSpec {
  id?: string;
  label?: string;
  kind: DaemonTunnelKind;
  localAddr?: string;
  localPort: number;
  remoteAddr?: string;
  remotePort?: number;
}

export interface DaemonTunnelInfo {
  id: string;
  label: string;
  kind: DaemonTunnelKind;
  localAddr: string;
  localPort: number;
  remoteAddr?: string;
  remotePort?: number;
  status: 'active' | 'error' | string;
  activeConns: number;
  bytesIn: number;
  bytesOut: number;
  startedAt: string;
  errorMsg?: string;
}

export interface RemoteDaemonStatus {
  attached: boolean;
  mode: 'local' | 'ssh' | 'tls' | string;
  info?: RemoteDaemonInfo;
  tunnels: DaemonTunnelInfo[];
}

export interface RemoteDaemonSSHRequest {
  sessionId?: string;
  hostId?: string;
  address?: string;
  port?: number;
  username?: string;
  password?: string;
  privateKey?: string;
  passphrase?: string;
  socketPath?: string;
  autoDeploy: boolean;
  label?: string;
}

export interface RemoteDaemonTLSRequest {
  address: string;
  token: string;
  fingerprint: string;
  label?: string;
}

export interface DaemonSshTargetSummary {
  kind: 'session' | 'host' | string;
  id: string;
  label: string;
  address: string;
  port: number;
  username: string;
}

export interface ActiveTerminalSessionSummary {
  sessionId: string;
  kind: 'local' | 'ssh' | 'rawtcp' | 'serial' | 'winrm' | string;
  title: string;
  hostId?: string;
  startedAt: string;
  bufferedBytes: number;
  lastLine?: string;
}

export interface SessionWorkingDirInfo {
  path: string;
  source: string;
  canDrop: boolean;
  exact: boolean;
}

export interface TerminalFileDropResult {
  uploadId: string;
  destPath: string;
  destDir: string;
  fileName: string;
  bytesWritten: number;
  done: boolean;
}

export interface RemoteDaemonProgressEvent {
  stage: string;
  message: string;
  bytesSent?: number;
  bytesTotal?: number;
  percent: number; // 0..100, or -1 for indeterminate
}

export interface LocalDaemonControlApi {
  GetRemoteDaemonStatus?: () => Promise<RemoteDaemonStatus>;
  ListLocalDaemonSshTargets?: () => Promise<DaemonSshTargetSummary[]>;
  AttachRemoteDaemonSSH?: (req: RemoteDaemonSSHRequest) => Promise<RemoteDaemonStatus>;
  AttachRemoteDaemonTLS?: (req: RemoteDaemonTLSRequest) => Promise<RemoteDaemonStatus>;
  DetachRemoteDaemon?: () => Promise<RemoteDaemonStatus>;
  StopRemoteDaemon?: () => Promise<RemoteDaemonStatus>;
  InvokeRemoteDaemonRPC?: (method: string, argsJSON: string) => Promise<string>;
  StartRemoteDaemonTunnel?: (spec: DaemonTunnelSpec) => Promise<DaemonTunnelInfo>;
  StopRemoteDaemonTunnel?: (tunnelId: string) => Promise<void>;
  ListRemoteDaemonTunnels?: () => Promise<DaemonTunnelInfo[]>;
}
