import type { ApiAuthConfig, ApiKeyValue, ApiRouteOption } from './apitester';
import type { WebReconWordlistRecord } from './webrecon';

export type WebSpiderScope = 'same-host' | 'same-domain';

export type WebSpiderState =
  | 'pending'
  | 'running'
  | 'paused'
  | 'completed'
  | 'stopped'
  | 'error';

export type WebSpiderBucket =
  | 'paths'
  | 'words'
  | 'usernames'
  | 'emails'
  | 'params'
  | 'subdomains'
  | 'endpoints'
  | 'secrets';

export interface WebSpiderSecretFinding {
  kind: 'secret' | 'internal_url' | 'hidden_input' | 'comment' | string;
  rule: string;
  value: string;
  sourceUrl: string;
}

export interface WebSpiderConfig {
  crawlId?: string;
  engagementId?: string;
  envId?: string;
  startUrl: string;
  scope: WebSpiderScope;
  maxDepth: number;
  maxPages: number;
  concurrency: number;
  delayMs?: number;
  timeoutSec?: number;
  minWordLen: number;
  maxWordLen: number;
  parseJs: boolean;
  seedRobotsSitemap: boolean;
  deriveUsernames: boolean;
  tlsSkipVerify?: boolean;
  routeId?: string;
  userAgent?: string;
  headers?: ApiKeyValue[];
  auth?: ApiAuthConfig;
  variables?: ApiKeyValue[];
}

export interface WebSpiderPage {
  url: string;
  statusCode: number;
  contentType?: string;
  sizeBytes: number;
  depth: number;
  title?: string;
  linksFound: number;
  durationMs: number;
  crawledAt: string;
}

export interface WebSpiderWordStat {
  word: string;
  count: number;
}

export interface WebSpiderHarvest {
  paths: string[];
  words: WebSpiderWordStat[];
  emails: string[];
  usernames: string[];
  params: string[];
  subdomains: string[];
  endpoints: string[];
  secrets?: WebSpiderSecretFinding[];
}

export interface WebSpiderStatus {
  crawlId: string;
  startUrl: string;
  scope: WebSpiderScope;
  state: WebSpiderState;
  routeUsed?: string;
  pagesCrawled: number;
  pagesQueued: number;
  maxPages: number;
  currentDepth: number;
  errorCount: number;
  pathsCount: number;
  wordsCount: number;
  emailsCount: number;
  usernamesCount: number;
  paramsCount: number;
  subdomainsCount: number;
  endpointsCount: number;
  secretsCount?: number;
  startedAt?: string;
  updatedAt?: string;
  finishedAt?: string;
  lastError?: string;
}

export interface WebSpiderSnapshot {
  status: WebSpiderStatus;
  config: WebSpiderConfig;
  pages: WebSpiderPage[];
  harvest: WebSpiderHarvest;
}

export interface WailsWebSpiderBindings {
  ListApiRoutes?: () => Promise<ApiRouteOption[]>;
  StartWebSpiderCrawl?: (cfg: WebSpiderConfig) => Promise<WebSpiderStatus>;
  PauseWebSpiderCrawl?: (crawlId: string) => Promise<WebSpiderStatus>;
  ResumeWebSpiderCrawl?: (crawlId: string) => Promise<WebSpiderStatus>;
  StopWebSpiderCrawl?: (crawlId: string) => Promise<WebSpiderStatus>;
  GetWebSpiderCrawl?: (crawlId: string) => Promise<WebSpiderSnapshot>;
  ListWebSpiderCrawls?: () => Promise<WebSpiderStatus[]>;
  DeleteWebSpiderCrawl?: (crawlId: string) => Promise<boolean>;
  SaveSpiderHarvestAsWordlist?: (
    crawlId: string,
    bucket: string,
    name: string,
    engagementId: string,
    maxEntries: number
  ) => Promise<WebReconWordlistRecord>;
}
