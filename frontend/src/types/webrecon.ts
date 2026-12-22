import type { ApiAuthConfig, ApiKeyValue, ApiRouteOption } from './apitester';

export type WebReconMode = 'subdir' | 'subdomain' | 'vhost' | 'fuzz';

export type WebReconState =
  | 'pending'
  | 'calibrating'
  | 'running'
  | 'paused'
  | 'completed'
  | 'stopped'
  | 'error';

export type WebReconWordlistSource = 'builtin' | 'file' | 'custom' | 'vault-creds';

export type WebReconCredListMode = 'users' | 'passwords' | 'userpass';

export interface WebReconVaultCredSummary {
  engagementId?: string;
  vaultLocked: boolean;
  totalEntries: number;
  uniqueUsers: number;
  uniqueSecrets: number;
  userPassPairs: number;
  lockoutMax?: number;
  lockoutWindowMin?: number;
}

export interface WebReconWordlistInfo {
  id: string;
  name: string;
  category: string;
  source: string;
  path?: string;
  description?: string;
  entryCount: number;
  sizeBytes?: number;
}

export interface WebReconFilter {
  matchStatus?: number[];
  filterStatus?: number[];
  matchSizes?: number[];
  filterSizes?: number[];
  matchWords?: number[];
  filterWords?: number[];
  matchLines?: number[];
  filterLines?: number[];
  matchRegex?: string;
  filterRegex?: string;
}

export interface WebReconCalibrationRule {
  label: string;
  kind: 'http' | 'dns' | string;
  statusCode?: number;
  sizeBytes?: number;
  sizeMinusInputLen?: number;
  matchAdjustedSize?: boolean;
  words?: number;
  lines?: number;
  dnsValues?: string[];
}

export interface WebReconScanConfig {
  scanId?: string;
  mode: WebReconMode;
  engagementId?: string;
  envId?: string;
  target: string;
  domain?: string;
  method?: string;
  headers?: ApiKeyValue[];
  body?: string;
  auth?: ApiAuthConfig;
  variables?: ApiKeyValue[];
  routeId?: string;
  tlsSkipVerify?: boolean;
  followRedirects?: boolean;
  userAgent?: string;
  dnsServer?: string;
  wordlistSource: WebReconWordlistSource;
  wordlistId?: string;
  wordlistPath?: string;
  customWords?: string[];
  credListMode?: WebReconCredListMode;
  extensions?: string[];
  recursion?: boolean;
  recursionDepth?: number;
  autoCalibrate: boolean;
  concurrency?: number;
  ratePerSec?: number;
  delayMs?: number;
  timeoutSec?: number;
  filter?: WebReconFilter;
}

export interface WebReconFinding {
  id: string;
  scanId: string;
  mode: WebReconMode;
  input: string;
  target: string;
  hostHeader?: string;
  method?: string;
  statusCode?: number;
  status?: string;
  sizeBytes?: number;
  words?: number;
  lines?: number;
  contentType?: string;
  redirectLocation?: string;
  durationMs: number;
  depth?: number;
  dnsRecords?: string[];
  headers?: Record<string, string[]>;
  rawHeaders?: string;
  bodyPreview?: string;
  bodyTruncated?: boolean;
  matchedAt: string;
}

export interface WebReconScanStatus {
  scanId: string;
  mode: WebReconMode;
  target: string;
  domain?: string;
  state: WebReconState;
  routeUsed?: string;
  wordlistLabel?: string;
  totalTasks: number;
  completed: number;
  findingsCount: number;
  filteredCount: number;
  errorCount: number;
  requestsPerSec: number;
  currentDepth?: number;
  queuedDirs?: number;
  calibration?: WebReconCalibrationRule[];
  lockoutWarning?: string;
  startedAt?: string;
  updatedAt?: string;
  finishedAt?: string;
  lastError?: string;
}

export interface WebReconScanSnapshot {
  status: WebReconScanStatus;
  config: WebReconScanConfig;
  findings: WebReconFinding[];
}

export interface WailsWebReconBindings {
  ListApiRoutes?: () => Promise<ApiRouteOption[]>;
  ListWebReconWordlists?: () => Promise<WebReconWordlistInfo[]>;
  GetWebReconVaultCredSummary?: (engagementId: string) => Promise<WebReconVaultCredSummary>;
  BrowseWebReconWordlistFile?: () => Promise<string>;
  StartWebReconScan?: (cfg: WebReconScanConfig) => Promise<WebReconScanStatus>;
  PauseWebReconScan?: (scanId: string) => Promise<WebReconScanStatus>;
  ResumeWebReconScan?: (scanId: string) => Promise<WebReconScanStatus>;
  StopWebReconScan?: (scanId: string) => Promise<WebReconScanStatus>;
  GetWebReconScan?: (scanId: string) => Promise<WebReconScanSnapshot>;
  ListWebReconScans?: () => Promise<WebReconScanStatus[]>;
  DeleteWebReconScan?: (scanId: string) => Promise<boolean>;
  ExportWebReconCommand?: (cfg: WebReconScanConfig, format: string) => Promise<string>;
}
