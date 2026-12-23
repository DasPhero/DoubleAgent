import type React from 'react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CyberIcon } from './CyberIcon';
import type { ApiAuthConfig, ApiKeyValue, ApiRouteOption } from '../types/apitester';
import type {
  WailsWebSpiderBindings,
  WebSpiderBucket,
  WebSpiderConfig,
  WebSpiderHarvest,
  WebSpiderPage,
  WebSpiderScope,
  WebSpiderStatus,
} from '../types/webspider';

function getWebSpiderBindings(): WailsWebSpiderBindings | undefined {
  const w = window as unknown as { go?: { main?: { App?: WailsWebSpiderBindings } } };
  return w.go?.main?.App;
}

export interface WebSpiderViewProps {
  activeEngagementId: string | null;
  activeEngagementName: string | null;
  activeTargetAddress?: string | null;
  activeTargetDomain?: string | null;
  eventsOn?: (eventName: string, callback: (...data: unknown[]) => void) => () => void;
  onOpenWebRecon?: () => void;
  onSaveToEvidence?: (title: string, category: string, content: string) => Promise<void>;
  onClose?: () => void;
}

type LeftTab = WebSpiderBucket | 'pages';

const EMPTY_HARVEST: WebSpiderHarvest = {
  paths: [],
  words: [],
  emails: [],
  usernames: [],
  params: [],
  subdomains: [],
  endpoints: [],
  secrets: [],
};

const BUCKET_META: Array<{ id: WebSpiderBucket; label: string; categoryHint: string; desc: string }> = [
  { id: 'paths', label: 'PATHS', categoryHint: 'subdir', desc: 'Crawled paths, robots.txt entries, and JS endpoints.' },
  { id: 'secrets', label: 'SECRETS & NOTES', categoryHint: 'custom', desc: 'Leaked keys/tokens, HTML comments, hidden form inputs, and internal URLs.' },
  { id: 'words', label: 'WORDS', categoryHint: 'custom', desc: 'Frequency-sorted visible page words (CeWL-style).' },
  { id: 'usernames', label: 'USERNAMES', categoryHint: 'usernames', desc: 'Username candidates derived from emails for user enum.' },
  { id: 'emails', label: 'EMAILS', categoryHint: 'usernames', desc: 'Email addresses extracted from HTML, mailto links, and JS.' },
  { id: 'params', label: 'PARAMS', categoryHint: 'params', desc: 'Form field names and URL/JS query parameter keys.' },
  { id: 'subdomains', label: 'SUBDOMAINS', categoryHint: 'subdomain', desc: 'Hostnames discovered under the target root domain.' },
  { id: 'endpoints', label: 'JS API', categoryHint: 'subdir', desc: 'Relative paths and API endpoints mined from JS bundles.' },
];

function extractHostForLabel(rawUrl: string): string {
  try {
    return new URL(rawUrl).hostname || 'target';
  } catch {
    return rawUrl.replace(/^https?:\/\//i, '').split('/')[0] || 'target';
  }
}

export const WebSpiderView: React.FC<WebSpiderViewProps> = ({
  activeEngagementId,
  activeEngagementName,
  activeTargetAddress,
  activeTargetDomain,
  eventsOn,
  onOpenWebRecon,
  onSaveToEvidence,
  onClose,
}) => {
  const [startUrl, setStartUrl] = useState<string>(() => {
    if (activeTargetDomain) return `https://${activeTargetDomain}`;
    if (activeTargetAddress) return `http://${activeTargetAddress}`;
    return 'http://127.0.0.1:8080';
  });
  const [scope, setScope] = useState<WebSpiderScope>('same-host');
  const [routeId, setRouteId] = useState<string>('');
  const [routes, setRoutes] = useState<ApiRouteOption[]>([
    { id: '', label: 'Direct (No Proxy)', kind: 'direct', active: true },
  ]);

  // Crawl tuning & extractors
  const [maxDepth, setMaxDepth] = useState<number>(2);
  const [maxPages, setMaxPages] = useState<number>(100);
  const [concurrency, setConcurrency] = useState<number>(8);
  const [minWordLen, setMinWordLen] = useState<number>(4);
  const [parseJs, setParseJs] = useState<boolean>(true);
  const [seedRobotsSitemap, setSeedRobotsSitemap] = useState<boolean>(true);
  const [deriveUsernames, setDeriveUsernames] = useState<boolean>(true);
  const [tlsSkipVerify, setTlsSkipVerify] = useState<boolean>(true);

  // Headers / Auth (resolved strictly in Go)
  const [showAuth, setShowAuth] = useState<boolean>(false);
  const [headers, setHeaders] = useState<ApiKeyValue[]>([]);
  const [auth, setAuth] = useState<ApiAuthConfig>({ type: 'none' });

  // Live crawl state
  const [activeCrawl, setActiveCrawl] = useState<WebSpiderStatus | null>(null);
  const [recentCrawls, setRecentCrawls] = useState<WebSpiderStatus[]>([]);
  const [pages, setPages] = useState<WebSpiderPage[]>([]);
  const [harvest, setHarvest] = useState<WebSpiderHarvest>(EMPTY_HARVEST);
  const [activeTab, setActiveTab] = useState<LeftTab>('paths');
  const [searchQuery, setSearchQuery] = useState<string>('');

  // Vault Wordlist Saver state
  const [saveBucket, setSaveBucket] = useState<WebSpiderBucket>('paths');
  const [wordlistName, setWordlistName] = useState<string>('');
  const [saveScope, setSaveScope] = useState<'engagement' | 'global'>(
    activeEngagementId ? 'engagement' : 'global'
  );
  const [maxEntries, setMaxEntries] = useState<number>(1000);
  const [feedback, setFeedback] = useState<{ kind: 'info' | 'success' | 'error'; text: string } | null>(null);

  const activeCrawlIdRef = useRef<string | null>(null);

  useEffect(() => {
    activeCrawlIdRef.current = activeCrawl?.crawlId || null;
  }, [activeCrawl?.crawlId]);

  useEffect(() => {
    if (!activeEngagementId && saveScope === 'engagement') {
      setSaveScope('global');
    }
  }, [activeEngagementId, saveScope]);

  // Suggest readable wordlist name whenever target or selected bucket changes (if empty or auto-generated)
  useEffect(() => {
    const host = extractHostForLabel(activeCrawl?.startUrl || startUrl);
    setWordlistName(`${host} — ${saveBucket}`);
  }, [activeCrawl?.startUrl, saveBucket, startUrl]);

  const showNotice = useCallback((kind: 'info' | 'success' | 'error', text: string) => {
    setFeedback({ kind, text });
  }, []);

  const refreshMetadata = useCallback(async () => {
    const api = getWebSpiderBindings();
    if (!api) return;
    try {
      const [loadedRoutes, loadedCrawls] = await Promise.all([
        api.ListApiRoutes ? api.ListApiRoutes() : Promise.resolve([]),
        api.ListWebSpiderCrawls ? api.ListWebSpiderCrawls() : Promise.resolve([]),
      ]);
      if (loadedRoutes && loadedRoutes.length > 0) setRoutes(loadedRoutes);
      if (loadedCrawls) setRecentCrawls(loadedCrawls);
    } catch {
      // Keep defaults
    }
  }, []);

  const loadSnapshot = useCallback(async (crawlId: string) => {
    const api = getWebSpiderBindings();
    if (!api?.GetWebSpiderCrawl || !crawlId) return;
    try {
      const snap = await api.GetWebSpiderCrawl(crawlId);
      activeCrawlIdRef.current = snap.status.crawlId;
      setActiveCrawl(snap.status);
      setPages(snap.pages || []);
      setHarvest(snap.harvest || EMPTY_HARVEST);
    } catch {
      // ignore transient lookup failure
    }
  }, []);

  useEffect(() => {
    void refreshMetadata();
  }, [refreshMetadata]);

  useEffect(() => {
    if (!eventsOn) return;

    const unsubPage = eventsOn('webspider:page', (...args: unknown[]) => {
      const payload = args[0] as { crawlId?: string; page?: WebSpiderPage } | undefined;
      if (!payload?.crawlId || !payload.page) return;
      if (activeCrawlIdRef.current && payload.crawlId !== activeCrawlIdRef.current) return;
      const pg = payload.page;
      setPages((prev) => (prev.some((x) => x.url === pg.url && x.depth === pg.depth) ? prev : [...prev, pg]));
    });

    const unsubProgress = eventsOn('webspider:progress', (...args: unknown[]) => {
      const st = args[0] as WebSpiderStatus | undefined;
      if (!st?.crawlId) return;
      if (activeCrawlIdRef.current && st.crawlId === activeCrawlIdRef.current) {
        setActiveCrawl(st);
      }
    });

    const unsubStatus = eventsOn('webspider:status', (...args: unknown[]) => {
      const st = args[0] as WebSpiderStatus | undefined;
      if (!st?.crawlId) return;
      if (activeCrawlIdRef.current && st.crawlId === activeCrawlIdRef.current) {
        setActiveCrawl(st);
        if (st.state === 'completed' || st.state === 'stopped' || st.state === 'error') {
          void loadSnapshot(st.crawlId);
        }
      }
      setRecentCrawls((prev) => [st, ...prev.filter((c) => c.crawlId !== st.crawlId)].slice(0, 15));
    });

    return () => {
      unsubPage();
      unsubProgress();
      unsubStatus();
    };
  }, [eventsOn, loadSnapshot]);

  const isRunning = activeCrawl?.state === 'running' || activeCrawl?.state === 'pending';
  const isPaused = activeCrawl?.state === 'paused';

  const handleStartCrawl = useCallback(async () => {
    const api = getWebSpiderBindings();
    if (!api?.StartWebSpiderCrawl) {
      showNotice('error', 'Web Spider backend binding is unavailable.');
      return;
    }
    setFeedback(null);
    setPages([]);
    setHarvest(EMPTY_HARVEST);
    try {
      const cfg: WebSpiderConfig = {
        engagementId: activeEngagementId || undefined,
        startUrl: startUrl.trim(),
        scope,
        maxDepth,
        maxPages,
        concurrency,
        minWordLen,
        maxWordLen: 32,
        parseJs,
        seedRobotsSitemap,
        deriveUsernames,
        tlsSkipVerify,
        routeId: routeId || undefined,
        headers: headers.filter((h) => h.enabled && h.key.trim() !== ''),
        auth,
      };
      const st = await api.StartWebSpiderCrawl(cfg);
      activeCrawlIdRef.current = st.crawlId;
      setActiveCrawl(st);
      setRecentCrawls((prev) => [st, ...prev.filter((c) => c.crawlId !== st.crawlId)].slice(0, 15));
    } catch (err) {
      showNotice('error', err instanceof Error ? err.message : String(err));
    }
  }, [
    activeEngagementId,
    auth,
    concurrency,
    deriveUsernames,
    headers,
    maxDepth,
    maxPages,
    minWordLen,
    parseJs,
    routeId,
    scope,
    seedRobotsSitemap,
    showNotice,
    startUrl,
    tlsSkipVerify,
  ]);

  const handlePauseResume = useCallback(async () => {
    const api = getWebSpiderBindings();
    if (!api || !activeCrawl) return;
    try {
      const next = isPaused
        ? await api.ResumeWebSpiderCrawl?.(activeCrawl.crawlId)
        : await api.PauseWebSpiderCrawl?.(activeCrawl.crawlId);
      if (next) setActiveCrawl(next);
    } catch (err) {
      showNotice('error', err instanceof Error ? err.message : String(err));
    }
  }, [activeCrawl, isPaused, showNotice]);

  const handleStopCrawl = useCallback(async () => {
    const api = getWebSpiderBindings();
    if (!api?.StopWebSpiderCrawl || !activeCrawl) return;
    try {
      const next = await api.StopWebSpiderCrawl(activeCrawl.crawlId);
      setActiveCrawl(next);
      void loadSnapshot(activeCrawl.crawlId);
    } catch (err) {
      showNotice('error', err instanceof Error ? err.message : String(err));
    }
  }, [activeCrawl, loadSnapshot, showNotice]);

  const handleFillEngagementTarget = useCallback(() => {
    if (activeTargetDomain) {
      setStartUrl(`https://${activeTargetDomain}`);
      showNotice('info', `Filled Start URL from engagement domain: ${activeTargetDomain}`);
    } else if (activeTargetAddress) {
      setStartUrl(`http://${activeTargetAddress}`);
      showNotice('info', `Filled Start URL from engagement target: ${activeTargetAddress}`);
    }
  }, [activeTargetAddress, activeTargetDomain, showNotice]);

  const activeBucketEntries = useMemo((): string[] => {
    switch (saveBucket) {
      case 'paths':
        return (harvest.paths || []).map((p) => p.replace(/^\/+/, '')).filter(Boolean);
      case 'endpoints':
        return (harvest.endpoints || []).map((p) => p.replace(/^\/+/, '')).filter(Boolean);
      case 'words':
        return (harvest.words || []).map((w) => w.word);
      case 'usernames':
        return harvest.usernames || [];
      case 'emails':
        return harvest.emails || [];
      case 'params':
        return harvest.params || [];
      case 'subdomains':
        return harvest.subdomains || [];
      case 'secrets':
        return (harvest.secrets || []).map((s) => s.value);
    }
  }, [harvest, saveBucket]);

  const previewLines = useMemo(
    () => activeBucketEntries.slice(0, maxEntries > 0 ? Math.min(maxEntries, 50) : 50),
    [activeBucketEntries, maxEntries]
  );

  const handleSaveToVault = useCallback(async () => {
    const api = getWebSpiderBindings();
    if (!api?.SaveSpiderHarvestAsWordlist || !activeCrawl) {
      showNotice('error', 'Run a crawl before saving a harvested wordlist.');
      return;
    }
    const cleanName = wordlistName.trim();
    if (!cleanName) {
      showNotice('error', 'Enter a wordlist name before saving to Vault.');
      return;
    }
    const engId = saveScope === 'engagement' && activeEngagementId ? activeEngagementId : '';
    try {
      const saved = await api.SaveSpiderHarvestAsWordlist(
        activeCrawl.crawlId,
        saveBucket,
        cleanName,
        engId,
        maxEntries
      );
      showNotice(
        'success',
        `Saved "${saved.name}" (${saved.words.length} entries, SPIDER) to ${saved.engagementId ? 'Engagement' : 'Global'} Vault — ready in Web Recon -> CUSTOM.`
      );
    } catch (err) {
      showNotice('error', err instanceof Error ? err.message : String(err));
    }
  }, [activeCrawl, activeEngagementId, maxEntries, saveBucket, saveScope, showNotice, wordlistName]);

  const handleCopyList = useCallback(async () => {
    const list = activeBucketEntries.slice(0, maxEntries > 0 ? maxEntries : activeBucketEntries.length);
    if (list.length === 0) {
      showNotice('info', 'No entries in the selected bucket yet.');
      return;
    }
    try {
      await navigator.clipboard.writeText(list.join('\n'));
      showNotice('success', `Copied ${list.length} ${saveBucket} entries to clipboard.`);
    } catch {
      showNotice('info', `Clipboard unavailable (${list.length} entries ready).`);
    }
  }, [activeBucketEntries, maxEntries, saveBucket, showNotice]);

  const handleSaveEvidence = useCallback(async () => {
    if (!onSaveToEvidence || !activeCrawl) return;
    const list = activeBucketEntries.slice(0, maxEntries > 0 ? Math.min(maxEntries, 500) : 500);
    const md = [
      `## Web Spider Harvest — \`${saveBucket.toUpperCase()}\` (\`${activeCrawl.startUrl}\`)`,
      '',
      `- **Scope:** \`${activeCrawl.scope}\``,
      `- **Pages Crawled:** ${activeCrawl.pagesCrawled}`,
      `- **Entries Exported:** ${list.length} / ${activeBucketEntries.length}`,
      '',
      '```text',
      list.join('\n'),
      '```',
    ].join('\n');
    try {
      await onSaveToEvidence(`Web Spider [${saveBucket.toUpperCase()}]: ${extractHostForLabel(activeCrawl.startUrl)}`, 'Web', md);
      showNotice('success', `Saved ${saveBucket} harvest to Evidence Vault.`);
    } catch (err) {
      showNotice('error', err instanceof Error ? err.message : String(err));
    }
  }, [activeBucketEntries, activeCrawl, maxEntries, onSaveToEvidence, saveBucket, showNotice]);

  const bucketCount = useCallback(
    (b: WebSpiderBucket): number => {
      switch (b) {
        case 'paths':
          return activeCrawl?.pathsCount ?? harvest.paths.length;
        case 'words':
          return activeCrawl?.wordsCount ?? harvest.words.length;
        case 'usernames':
          return activeCrawl?.usernamesCount ?? harvest.usernames.length;
        case 'emails':
          return activeCrawl?.emailsCount ?? harvest.emails.length;
        case 'params':
          return activeCrawl?.paramsCount ?? harvest.params.length;
        case 'subdomains':
          return activeCrawl?.subdomainsCount ?? harvest.subdomains.length;
        case 'endpoints':
          return activeCrawl?.endpointsCount ?? harvest.endpoints.length;
        case 'secrets':
          return activeCrawl?.secretsCount ?? (harvest.secrets || []).length;
      }
    },
    [activeCrawl, harvest]
  );

  const filteredStringList = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    let src: string[] = [];
    if (activeTab === 'paths') src = harvest.paths;
    else if (activeTab === 'usernames') src = harvest.usernames;
    else if (activeTab === 'emails') src = harvest.emails;
    else if (activeTab === 'params') src = harvest.params;
    else if (activeTab === 'subdomains') src = harvest.subdomains;
    else if (activeTab === 'endpoints') src = harvest.endpoints;
    return q ? src.filter((s) => s.toLowerCase().includes(q)) : src;
  }, [activeTab, harvest, searchQuery]);

  const filteredWords = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return q ? harvest.words.filter((w) => w.word.toLowerCase().includes(q)) : harvest.words;
  }, [harvest.words, searchQuery]);

  const filteredSecrets = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const src = harvest.secrets || [];
    return q
      ? src.filter((s) => `${s.kind} ${s.rule} ${s.value} ${s.sourceUrl}`.toLowerCase().includes(q))
      : src;
  }, [harvest.secrets, searchQuery]);

  const filteredPages = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return q ? pages.filter((p) => `${p.url} ${p.title || ''}`.toLowerCase().includes(q)) : pages;
  }, [pages, searchQuery]);

  const progressPct = useMemo(() => {
    if (!activeCrawl || activeCrawl.maxPages <= 0) return 0;
    return Math.min(100, Math.round((activeCrawl.pagesCrawled / activeCrawl.maxPages) * 100));
  }, [activeCrawl]);

  const ledClass = useMemo(() => {
    if (!activeCrawl) return 'led-offline';
    switch (activeCrawl.state) {
      case 'running':
      case 'pending':
        return 'led-active led-pulse';
      case 'paused':
        return 'led-warn';
      case 'completed':
        return 'led-green';
      case 'error':
        return 'led-critical';
      default:
        return 'led-offline';
    }
  }, [activeCrawl]);

  const activeBucketMeta = BUCKET_META.find((b) => b.id === saveBucket) || BUCKET_META[0];

  return (
    <section className="webspider-view" aria-label="Web Spider and Wordlist Harvester">
      {/* 1. Tactical HUD Header */}
      <header className="webspider-header">
        <div className="webspider-title-cluster">
          <div className="webspider-kicker">
            <span className="webspider-hazard">{'///'}</span>
            <span>WEB-SPIDER</span>
            <span className="webspider-delim">{'//'}</span>
            <span>WORDLIST HARVESTER</span>
          </div>
          <div className="webspider-title-row">
            <span className={`status-led ${ledClass}`} aria-hidden="true" />
            <h2 className="cyber-hud-title">WEB SPIDER &amp; HARVESTER</h2>
            {activeEngagementName && (
              <span className="cyber-telemetry-chip chip-cyan">
                <CyberIcon name="target" size={11} />
                <span>{activeEngagementName}</span>
              </span>
            )}
          </div>
        </div>

        <div className="webspider-header-right">
          <div className="webspider-telemetry-strip">
            <span className="cyber-telemetry-chip chip-cyan">
              PAGES {activeCrawl?.pagesCrawled ?? pages.length}
            </span>
            <span className="cyber-telemetry-chip chip-green">
              PATHS {bucketCount('paths')}
            </span>
            <span className="cyber-telemetry-chip chip-amber">
              USERS {bucketCount('usernames')}
            </span>
          </div>
          {onOpenWebRecon && (
            <button
              type="button"
              className="cyber-btn cyber-btn-secondary cyber-btn-sm"
              onClick={onOpenWebRecon}
              title="Open Web Recon & Fuzzer to use saved spider wordlists"
            >
              <CyberIcon name="radar" size={12} />
              <span>WEB RECON</span>
            </button>
          )}
          {onClose && (
            <button
              type="button"
              className="cyber-btn-close"
              onClick={onClose}
              aria-label="Close Web Spider tab"
              title="Close Web Spider"
            >
              <CyberIcon name="close" size={14} />
            </button>
          )}
        </div>
      </header>

      {/* 2. Target & Crawler Control Deck */}
      <div className="webspider-control-deck">
        <div className="webspider-deck-row">
          <div className="webspider-field-grow">
            <label className="cyber-label" htmlFor="ws-start-url">
              START URL
            </label>
            <input
              id="ws-start-url"
              type="text"
              className="cyber-hud-input"
              value={startUrl}
              onChange={(e) => setStartUrl(e.target.value)}
              placeholder="https://target.local"
            />
          </div>

          <div className="webspider-field-scope">
            <label className="cyber-label" htmlFor="ws-scope-select">
              CRAWL SCOPE
            </label>
            <select
              id="ws-scope-select"
              className="cyber-hud-select"
              value={scope}
              onChange={(e) => setScope(e.target.value as WebSpiderScope)}
            >
              <option value="same-host">Same Host Only</option>
              <option value="same-domain">Same Root Domain</option>
            </select>
          </div>

          <div className="webspider-field-route">
            <label className="cyber-label" htmlFor="ws-route-select">
              OUTBOUND ROUTE
            </label>
            <select
              id="ws-route-select"
              className="cyber-hud-select"
              value={routeId}
              onChange={(e) => setRouteId(e.target.value)}
            >
              {routes.map((r) => (
                <option key={r.id || 'direct'} value={r.id}>
                  {r.label}
                </option>
              ))}
            </select>
          </div>

          <div className="webspider-run-cluster">
            {(activeTargetAddress || activeTargetDomain) && (
              <button
                type="button"
                className="cyber-btn cyber-btn-secondary cyber-btn-sm"
                onClick={handleFillEngagementTarget}
                title="Populate Start URL from active Engagement target"
              >
                <CyberIcon name="target" size={12} />
                <span>TARGET</span>
              </button>
            )}
            {!isRunning && !isPaused ? (
              <button
                type="button"
                className="cyber-btn cyber-btn-primary"
                onClick={() => void handleStartCrawl()}
              >
                <CyberIcon name="play" size={13} />
                <span>START CRAWL</span>
              </button>
            ) : (
              <>
                <button
                  type="button"
                  className="cyber-btn cyber-btn-secondary"
                  onClick={() => void handlePauseResume()}
                >
                  <CyberIcon name={isPaused ? 'play' : 'clock'} size={13} />
                  <span>{isPaused ? 'RESUME' : 'PAUSE'}</span>
                </button>
                <button
                  type="button"
                  className="cyber-btn cyber-btn-danger"
                  onClick={() => void handleStopCrawl()}
                >
                  <CyberIcon name="stop" size={13} />
                  <span>STOP</span>
                </button>
              </>
            )}
          </div>
        </div>

        {/* Row 2: Compact Limits & Extractor Toggles */}
        <div className="webspider-deck-row webspider-switches-row">
          <div className="webspider-inline-num">
            <label htmlFor="ws-depth">DEPTH</label>
            <input
              id="ws-depth"
              type="number"
              min={1}
              max={5}
              className="cyber-hud-input"
              value={maxDepth}
              onChange={(e) => setMaxDepth(Number(e.target.value) || 2)}
            />
          </div>
          <div className="webspider-inline-num">
            <label htmlFor="ws-max-pages">MAX PAGES</label>
            <input
              id="ws-max-pages"
              type="number"
              min={1}
              max={1000}
              className="cyber-hud-input"
              value={maxPages}
              onChange={(e) => setMaxPages(Number(e.target.value) || 100)}
            />
          </div>
          <div className="webspider-inline-num">
            <label htmlFor="ws-concurrency">THREADS</label>
            <input
              id="ws-concurrency"
              type="number"
              min={1}
              max={32}
              className="cyber-hud-input"
              value={concurrency}
              onChange={(e) => setConcurrency(Number(e.target.value) || 8)}
            />
          </div>
          <div className="webspider-inline-num">
            <label htmlFor="ws-min-word">MIN WORD</label>
            <input
              id="ws-min-word"
              type="number"
              min={2}
              max={32}
              className="cyber-hud-input"
              value={minWordLen}
              onChange={(e) => setMinWordLen(Number(e.target.value) || 4)}
            />
          </div>

          <label className="webrecon-toggle-chip" title="Fetch and mine same-scope JS bundles for API endpoints, query params, and emails.">
            <input type="checkbox" checked={parseJs} onChange={(e) => setParseJs(e.target.checked)} />
            <span>PARSE JS</span>
          </label>
          <label className="webrecon-toggle-chip" title="Seed crawl queue from /robots.txt and /sitemap.xml.">
            <input type="checkbox" checked={seedRobotsSitemap} onChange={(e) => setSeedRobotsSitemap(e.target.checked)} />
            <span>ROBOTS / SITEMAP</span>
          </label>
          <label className="webrecon-toggle-chip" title="Derive enterprise username patterns (first.last, flast, f.last, ...) from discovered email addresses.">
            <input type="checkbox" checked={deriveUsernames} onChange={(e) => setDeriveUsernames(e.target.checked)} />
            <span>DERIVE USERS</span>
          </label>
          <label className="webrecon-toggle-chip" title="Ignore self-signed or expired HTTPS certificates.">
            <input type="checkbox" checked={tlsSkipVerify} onChange={(e) => setTlsSkipVerify(e.target.checked)} />
            <span>SKIP TLS</span>
          </label>

          <button
            type="button"
            className="cyber-btn cyber-btn-secondary cyber-btn-sm webspider-auth-toggle"
            onClick={() => setShowAuth((v) => !v)}
          >
            <CyberIcon name="key" size={12} />
            <span>HEADERS &amp; AUTH</span>
            <CyberIcon name={showAuth ? 'chevron-up' : 'chevron-down'} size={12} />
          </button>
        </div>

        {showAuth && (
          <div className="webspider-auth-drawer">
            <div className="webspider-auth-col">
              <label className="cyber-label" htmlFor="ws-auth-type">
                AUTH (GO-ONLY SECRET RESOLUTION)
              </label>
              <select
                id="ws-auth-type"
                className="cyber-hud-select"
                value={auth.type}
                onChange={(e) => setAuth({ ...auth, type: e.target.value as ApiAuthConfig['type'] })}
              >
                <option value="none">None</option>
                <option value="bearer">Bearer Token</option>
                <option value="basic">Basic Auth</option>
                <option value="header">Custom Header</option>
              </select>
              {auth.type === 'bearer' && (
                <input
                  type="text"
                  className="cyber-hud-input"
                  placeholder="{{SECRET:token-id}} or bearer token"
                  value={auth.token || ''}
                  onChange={(e) => setAuth({ ...auth, token: e.target.value })}
                />
              )}
              {auth.type === 'basic' && (
                <div className="webrecon-dual-mini">
                  <input
                    type="text"
                    className="cyber-hud-input"
                    placeholder="Username"
                    value={auth.username || ''}
                    onChange={(e) => setAuth({ ...auth, username: e.target.value })}
                  />
                  <input
                    type="password"
                    className="cyber-hud-input"
                    placeholder="{{SECRET:id}} or password"
                    value={auth.password || ''}
                    onChange={(e) => setAuth({ ...auth, password: e.target.value })}
                  />
                </div>
              )}
              {auth.type === 'header' && (
                <div className="webrecon-dual-mini">
                  <input
                    type="text"
                    className="cyber-hud-input"
                    placeholder="Cookie / X-API-Key"
                    value={auth.headerName || ''}
                    onChange={(e) => setAuth({ ...auth, headerName: e.target.value })}
                  />
                  <input
                    type="text"
                    className="cyber-hud-input"
                    placeholder="{{SECRET:id}} or value"
                    value={auth.headerValue || ''}
                    onChange={(e) => setAuth({ ...auth, headerValue: e.target.value })}
                  />
                </div>
              )}
            </div>
            <div className="webspider-auth-col">
              <div className="webrecon-adv-title-row">
                <span className="cyber-label">CUSTOM HEADERS</span>
                <button
                  type="button"
                  className="cyber-btn cyber-btn-secondary cyber-btn-sm"
                  onClick={() => setHeaders((prev) => [...prev, { key: '', value: '', enabled: true }])}
                >
                  <CyberIcon name="plus" size={11} />
                  <span>HEADER</span>
                </button>
              </div>
              {headers.map((h, idx) => (
                <div key={idx} className="webrecon-header-kv-row">
                  <input
                    type="text"
                    className="cyber-hud-input"
                    placeholder="Header"
                    value={h.key}
                    onChange={(e) =>
                      setHeaders((prev) => prev.map((item, i) => (i === idx ? { ...item, key: e.target.value } : item)))
                    }
                  />
                  <input
                    type="text"
                    className="cyber-hud-input"
                    placeholder="Value or {{SECRET:id}}"
                    value={h.value}
                    onChange={(e) =>
                      setHeaders((prev) => prev.map((item, i) => (i === idx ? { ...item, value: e.target.value } : item)))
                    }
                  />
                  <button
                    type="button"
                    className="cyber-btn-icon btn-delete"
                    aria-label="Remove header"
                    onClick={() => setHeaders((prev) => prev.filter((_, i) => i !== idx))}
                  >
                    <CyberIcon name="trash" size={12} />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* 3. Progress & Notices */}
      {(activeCrawl || feedback) && (
        <div className="webrecon-status-strip">
          {activeCrawl && (
            <div className="webrecon-progress-block">
              <div className="webrecon-progress-meta">
                <span className="webrecon-state-tag">{activeCrawl.state.toUpperCase()}</span>
                <span>
                  {activeCrawl.pagesCrawled} / {activeCrawl.maxPages} PAGES ({progressPct}%)
                </span>
                <span>DEPTH {activeCrawl.currentDepth}</span>
                <span>QUEUED {activeCrawl.pagesQueued}</span>
                {activeCrawl.errorCount > 0 && (
                  <span className="webrecon-err-count">ERRORS: {activeCrawl.errorCount}</span>
                )}
              </div>
              <div className="webrecon-progress-track" role="progressbar" aria-valuenow={progressPct} aria-valuemin={0} aria-valuemax={100}>
                <div className="webrecon-progress-fill" style={{ width: `${progressPct}%` }} />
              </div>
            </div>
          )}
          {feedback && (
            <div
              className={`webrecon-banner ${
                feedback.kind === 'error'
                  ? 'cyber-banner-error'
                  : feedback.kind === 'success'
                    ? 'cyber-banner-success'
                    : 'webrecon-banner-info'
              }`}
            >
              <CyberIcon name={feedback.kind === 'error' ? 'warning' : feedback.kind === 'success' ? 'check' : 'radar'} size={13} />
              <span>{feedback.text}</span>
              <button type="button" className="webrecon-banner-dismiss" onClick={() => setFeedback(null)} aria-label="Dismiss notice">
                <CyberIcon name="close" size={11} />
              </button>
            </div>
          )}
        </div>
      )}

      {/* 4. Split Workspace: Harvested Buckets + Vault Wordlist Saver */}
      <div className="webspider-workspace">
        <div className="webspider-left-pane">
          <div className="webspider-bucket-tabs" role="tablist" aria-label="Harvested data buckets">
            {BUCKET_META.map((b) => (
              <button
                key={b.id}
                type="button"
                role="tab"
                aria-selected={activeTab === b.id}
                className={`webspider-tab-btn ${activeTab === b.id ? 'is-active' : ''}`}
                onClick={() => {
                  setActiveTab(b.id);
                  setSaveBucket(b.id);
                }}
              >
                <span>{b.label}</span>
                <span className="webspider-tab-count">{bucketCount(b.id)}</span>
              </button>
            ))}
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'pages'}
              className={`webspider-tab-btn ${activeTab === 'pages' ? 'is-active' : ''}`}
              onClick={() => setActiveTab('pages')}
            >
              <span>PAGES</span>
              <span className="webspider-tab-count">{pages.length}</span>
            </button>
          </div>

          <div className="webrecon-table-toolbar">
            <div className="webrecon-search-box">
              <CyberIcon name="search" size={13} />
              <input
                type="text"
                className="cyber-hud-input"
                aria-label="Filter harvested entries"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Filter entries..."
              />
            </div>
            {recentCrawls.length > 0 && (
              <select
                className="cyber-hud-select webrecon-history-select"
                aria-label="Recent Crawls"
                value={activeCrawl?.crawlId || ''}
                onChange={(e) => void loadSnapshot(e.target.value)}
              >
                {recentCrawls.map((c) => (
                  <option key={c.crawlId} value={c.crawlId}>
                    {extractHostForLabel(c.startUrl)} ({c.pagesCrawled}p / {c.pathsCount} paths)
                  </option>
                ))}
              </select>
            )}
            {activeCrawl && (
              <button
                type="button"
                className="cyber-btn cyber-btn-secondary cyber-btn-sm"
                onClick={() => void loadSnapshot(activeCrawl.crawlId)}
                title="Refresh harvested buckets"
              >
                <CyberIcon name="refresh" size={12} />
              </button>
            )}
          </div>

          <div className="webspider-list-scroll">
            {activeTab === 'pages' ? (
              filteredPages.length === 0 ? (
                <div className="webrecon-empty-state">
                  <CyberIcon name="globe" size={30} />
                  <div className="webrecon-empty-title">NO PAGES CRAWLED YET</div>
                  <p className="webrecon-empty-hint">Start a crawl to inspect discovered URLs, status codes, and JS bundles.</p>
                </div>
              ) : (
                <table className="webrecon-table">
                  <thead>
                    <tr>
                      <th>STATUS</th>
                      <th>URL</th>
                      <th>TITLE</th>
                      <th className="wr-num-col">DEPTH</th>
                      <th className="wr-num-col">LINKS</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredPages.map((pg) => (
                      <tr key={`${pg.url}-${pg.depth}`}>
                        <td>
                          <span className={`wr-status-badge ${pg.statusCode >= 200 && pg.statusCode < 300 ? 'wr-status-2xx' : pg.statusCode >= 300 && pg.statusCode < 400 ? 'wr-status-3xx' : 'wr-status-4xx'}`}>
                            {pg.statusCode}
                          </span>
                        </td>
                        <td className="wr-target-cell" title={pg.url}>{pg.url}</td>
                        <td className="wr-info-cell" title={pg.title || ''}>{pg.title || ''}</td>
                        <td className="wr-num-col">{pg.depth}</td>
                        <td className="wr-num-col">{pg.linksFound}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )
            ) : activeTab === 'secrets' ? (
              filteredSecrets.length === 0 ? (
                <div className="webrecon-empty-state">
                  <CyberIcon name="shield" size={30} />
                  <div className="webrecon-empty-title">NO SECRETS OR COMMENTS FOUND YET</div>
                  <p className="webrecon-empty-hint">
                    HTML comments, hidden form inputs, internal URLs, and suspected API keys/tokens extracted from crawled HTML and JS appear here.
                  </p>
                </div>
              ) : (
                <table className="webrecon-table">
                  <thead>
                    <tr>
                      <th>KIND</th>
                      <th>RULE</th>
                      <th>VALUE</th>
                      <th>SOURCE</th>
                      {onSaveToEvidence && <th className="wr-num-col">LOG</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {filteredSecrets.slice(0, 500).map((item, idx) => {
                      const kindCls =
                        item.kind === 'secret'
                          ? 'kind-secret'
                          : item.kind === 'internal_url'
                            ? 'kind-internal'
                            : item.kind === 'hidden_input'
                              ? 'kind-hidden'
                              : 'kind-comment';
                      const kindLbl =
                        item.kind === 'internal_url'
                          ? 'INTERNAL'
                          : item.kind === 'hidden_input'
                            ? 'HIDDEN'
                            : item.kind.toUpperCase();
                      return (
                        <tr key={`${item.kind}-${item.rule}-${item.sourceUrl}-${idx}`}>
                          <td>
                            <span className={`webspider-secret-badge ${kindCls}`}>{kindLbl}</span>
                          </td>
                          <td className="wr-info-cell">{item.rule}</td>
                          <td className="wr-target-cell" title={item.value}>
                            <code>{item.value}</code>
                          </td>
                          <td className="wr-info-cell" title={item.sourceUrl}>
                            {item.sourceUrl}
                          </td>
                          {onSaveToEvidence && (
                            <td className="wr-num-col">
                              <button
                                type="button"
                                className="cyber-btn cyber-btn-secondary cyber-btn-sm"
                                aria-label={`Save ${item.rule} as evidence`}
                                onClick={() => {
                                  const host = extractHostForLabel(item.sourceUrl || activeCrawl?.startUrl || startUrl);
                                  const body = [
                                    `Rule: ${item.rule} (${kindLbl})`,
                                    `Source: ${item.sourceUrl}`,
                                    '',
                                    item.value,
                                  ].join('\n');
                                  void onSaveToEvidence(`[Spider ${item.rule}] ${host}`, 'Web Applications', body);
                                  showNotice('success', `Saved "${item.rule}" to Evidence Vault.`);
                                }}
                              >
                                <CyberIcon name="shield" size={11} />
                              </button>
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )
            ) : activeTab === 'words' ? (
              filteredWords.length === 0 ? (
                <div className="webrecon-empty-state">
                  <CyberIcon name="file" size={30} />
                  <div className="webrecon-empty-title">NO WORDS HARVESTED YET</div>
                  <p className="webrecon-empty-hint">Visible text words sorted by frequency appear here after crawling.</p>
                </div>
              ) : (
                <table className="webrecon-table">
                  <thead>
                    <tr>
                      <th>WORD</th>
                      <th className="wr-num-col">COUNT</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredWords.slice(0, 500).map((ws) => (
                      <tr key={ws.word}>
                        <td className="wr-target-cell">{ws.word}</td>
                        <td className="wr-num-col">{ws.count}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )
            ) : filteredStringList.length === 0 ? (
              <div className="webrecon-empty-state">
                <CyberIcon name="radar" size={30} />
                <div className="webrecon-empty-title">NO {activeTab.toUpperCase()} HARVESTED YET</div>
                <p className="webrecon-empty-hint">{activeBucketMeta.desc}</p>
              </div>
            ) : (
              <div className="webspider-plain-list">
                {filteredStringList.slice(0, 1000).map((entry) => (
                  <div key={entry} className="webspider-plain-row">
                    {entry}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Right Pane: Save Harvested Bucket as Engagement Vault Wordlist */}
        <aside className="webspider-export-pane" aria-label="Save Harvested Wordlist">
          <div className="webspider-export-head">
            <div className="webrecon-adv-title">SAVE TO ENGAGEMENT WORDLISTS</div>
            <p className="webspider-export-desc">
              Persist any harvested bucket into the encrypted Vault with tag <code>SPIDER</code>. Available immediately in Web Recon &rarr; CUSTOM and synced in <code>.daeng</code> archives.
            </p>
          </div>

          <div className="webspider-export-form">
            <div>
              <label className="cyber-label" htmlFor="ws-save-bucket">
                HARVEST BUCKET ({activeBucketEntries.length} ENTRIES)
              </label>
              <select
                id="ws-save-bucket"
                className="cyber-hud-select"
                value={saveBucket}
                onChange={(e) => setSaveBucket(e.target.value as WebSpiderBucket)}
              >
                {BUCKET_META.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.label} ({bucketCount(b.id)}) &rarr; {b.categoryHint}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="cyber-label" htmlFor="ws-wl-name">
                WORDLIST NAME
              </label>
              <input
                id="ws-wl-name"
                type="text"
                className="cyber-hud-input"
                value={wordlistName}
                onChange={(e) => setWordlistName(e.target.value)}
                placeholder="corp.local — usernames"
              />
            </div>

            <div className="webspider-export-row">
              <div>
                <label className="cyber-label" htmlFor="ws-max-entries">
                  MAX ENTRIES
                </label>
                <input
                  id="ws-max-entries"
                  type="number"
                  min={1}
                  max={50000}
                  className="cyber-hud-input"
                  value={maxEntries}
                  onChange={(e) => setMaxEntries(Number(e.target.value) || 1000)}
                />
              </div>
              {activeEngagementId && (
                <div className="webspider-scope-col">
                  <span className="cyber-label">VAULT SCOPE</span>
                  <button
                    type="button"
                    className={`webrecon-scope-btn ${saveScope === 'engagement' ? 'is-eng' : ''}`}
                    onClick={() => setSaveScope((prev) => (prev === 'engagement' ? 'global' : 'engagement'))}
                  >
                    <CyberIcon name={saveScope === 'engagement' ? 'target' : 'globe'} size={11} />
                    <span>{saveScope === 'engagement' ? 'ENGAGEMENT' : 'GLOBAL'}</span>
                  </button>
                </div>
              )}
            </div>

            <div className="webspider-export-actions">
              <button
                type="button"
                className="cyber-btn cyber-btn-primary"
                onClick={() => void handleSaveToVault()}
                disabled={!activeCrawl || activeBucketEntries.length === 0}
              >
                <CyberIcon name="save" size={13} />
                <span>SAVE TO VAULT</span>
              </button>
              <button
                type="button"
                className="cyber-btn cyber-btn-secondary cyber-btn-sm"
                onClick={() => void handleCopyList()}
                disabled={activeBucketEntries.length === 0}
              >
                <CyberIcon name="copy" size={12} />
                <span>COPY LIST</span>
              </button>
              {onSaveToEvidence && (
                <button
                  type="button"
                  className="cyber-btn cyber-btn-secondary cyber-btn-sm"
                  onClick={() => void handleSaveEvidence()}
                  disabled={!activeCrawl || activeBucketEntries.length === 0}
                >
                  <CyberIcon name="shield" size={12} />
                  <span>EVIDENCE</span>
                </button>
              )}
            </div>
          </div>

          <div className="webspider-preview-box">
            <div className="cyber-label">PREVIEW (FIRST {previewLines.length} LINES)</div>
            <pre className="webrecon-code-pre">
              {previewLines.length > 0 ? previewLines.join('\n') : '(harvested entries will appear here)'}
            </pre>
          </div>
        </aside>
      </div>
    </section>
  );
};
