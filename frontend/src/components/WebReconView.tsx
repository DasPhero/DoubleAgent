import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CyberIcon, type CyberIconName } from './CyberIcon';
import { WebReconInspector, formatBytesCompact, getStatusToneClass } from './WebReconInspector';
import type { ApiAuthConfig, ApiKeyValue, ApiRequestItem, ApiRouteOption } from '../types/apitester';
import type {
  WailsWebReconBindings,
  WebReconFinding,
  WebReconMode,
  WebReconScanConfig,
  WebReconScanStatus,
  WebReconWordlistInfo,
  WebReconWordlistRecord,
  WebReconWordlistSource,
} from '../types/webrecon';

function getWebReconBindings(): WailsWebReconBindings | undefined {
  const w = window as unknown as { go?: { main?: { App?: WailsWebReconBindings } } };
  return w.go?.main?.App;
}

export interface WebReconViewProps {
  activeEngagementId: string | null;
  activeEngagementName: string | null;
  activeTargetAddress?: string | null;
  activeTargetDomain?: string | null;
  eventsOn?: (eventName: string, callback: (...data: unknown[]) => void) => () => void;
  onSendToApiTester?: (draft: ApiRequestItem) => void;
  onSaveToEvidence?: (title: string, category: string, content: string) => Promise<void>;
  onSaveToNotes?: (title: string, content: string) => Promise<void>;
  onClose?: () => void;
}

const HTTP_METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'] as const;

const MODE_META: Array<{
  id: WebReconMode;
  label: string;
  tag: string;
  icon: CyberIconName;
  defaultWordlistId: string;
  placeholder: string;
}> = [
  {
    id: 'subdir',
    label: 'SUBDIR',
    tag: 'DIRS & FILES',
    icon: 'folder',
    defaultWordlistId: 'builtin-dirs',
    placeholder: 'https://target.local',
  },
  {
    id: 'subdomain',
    label: 'SUBDOMAIN',
    tag: 'DNS ENUM',
    icon: 'globe',
    defaultWordlistId: 'builtin-subdomains',
    placeholder: 'corp.local',
  },
  {
    id: 'vhost',
    label: 'VHOST',
    tag: 'HOST HEADER',
    icon: 'network',
    defaultWordlistId: 'builtin-subdomains',
    placeholder: 'https://10.10.10.15',
  },
  {
    id: 'fuzz',
    label: 'URL / FUZZ',
    tag: 'MARKER FUZZ',
    icon: 'bolt',
    defaultWordlistId: 'builtin-params',
    placeholder: 'https://target.local/api/items?FUZZ=1',
  },
];

type StatusBucket = 'all' | '2xx' | '3xx' | '4xx' | '5xx';
type SortKey = 'time' | 'status' | 'size' | 'latency' | 'input';

function parseIntList(raw: string): number[] {
  return raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => Number.parseInt(s, 10))
    .filter((n) => Number.isFinite(n) && n >= 0);
}

function parseExtList(raw: string): string[] {
  return raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

function stripFuzzPlaceholder(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return trimmed;
  return trimmed
    .replace(/\/\?FUZZ=1$/i, '')
    .replace(/\?FUZZ=1$/i, '')
    .replace(/\/FUZZ$/i, '');
}

function shellQuoteClient(s: string): string {
  return `'${s.replace(/'/g, `'\\''`)}'`;
}

function buildFindingCurl(finding: WebReconFinding, tlsSkipVerify: boolean): string {
  const parts = ['curl', '-i', '-sS'];
  if (tlsSkipVerify) parts.push('-k');
  if (finding.method && finding.method !== 'GET') {
    parts.push('-X', finding.method);
  }
  if (finding.hostHeader) {
    parts.push('-H', shellQuoteClient(`Host: ${finding.hostHeader}`));
  }
  parts.push(shellQuoteClient(finding.target));
  return parts.join(' ');
}

function buildFindingMarkdown(finding: WebReconFinding): string {
  const lines: string[] = [
    `### Web Recon Hit — \`${finding.mode.toUpperCase()}\``,
    '',
    `- **Target:** \`${finding.target}\``,
  ];
  if (finding.hostHeader) {
    lines.push(`- **Host Header:** \`${finding.hostHeader}\``);
  }
  lines.push(`- **Input Payload:** \`${finding.input}\``);
  if (finding.mode === 'subdomain') {
    lines.push(`- **DNS Records:** ${(finding.dnsRecords || []).map((r) => `\`${r}\``).join(', ') || 'none'}`);
  } else {
    lines.push(
      `- **HTTP Status:** \`${finding.status || finding.statusCode || ''}\``,
      `- **Metrics:** ${finding.sizeBytes ?? 0} bytes · ${finding.words ?? 0} words · ${finding.lines ?? 0} lines · ${finding.durationMs} ms`
    );
    if (finding.redirectLocation) {
      lines.push(`- **Location:** \`${finding.redirectLocation}\``);
    }
    if (finding.contentType) {
      lines.push(`- **Content-Type:** \`${finding.contentType}\``);
    }
  }
  lines.push(`- **Captured At:** ${finding.matchedAt}`);
  if (finding.rawHeaders) {
    lines.push('', '#### Response Headers', '```http', finding.rawHeaders.trim(), '```');
  }
  if (finding.bodyPreview) {
    lines.push('', '#### Response Preview', '```text', finding.bodyPreview.slice(0, 4096), '```');
  }
  return lines.join('\n');
}

function buildSummaryMarkdown(status: WebReconScanStatus, findings: WebReconFinding[]): string {
  const lines: string[] = [
    `## Web Recon Summary — \`${status.mode.toUpperCase()}\` (\`${status.target}\`)`,
    '',
    `- **Wordlist:** ${status.wordlistLabel || 'n/a'}`,
    `- **Route:** ${status.routeUsed || 'Direct'}`,
    `- **Progress:** ${status.completed} / ${status.totalTasks} (${findings.length} hits, ${status.filteredCount} filtered, ${status.errorCount} errors)`,
  ];
  if (status.calibration && status.calibration.length > 0) {
    lines.push(`- **Auto-Calibration:** ${status.calibration.map((c) => `\`${c.label}\``).join('; ')}`);
  }
  lines.push('');
  if (status.mode === 'subdomain') {
    lines.push('| Subdomain | Records | Latency |', '| --- | --- | --- |');
    for (const f of findings) {
      lines.push(`| \`${f.target}\` | ${(f.dnsRecords || []).join(', ')} | ${f.durationMs} ms |`);
    }
  } else {
    lines.push('| Status | Target / Host | Size | Words | Lines | Latency | Info |', '| --- | --- | --- | --- | --- | --- | --- |');
    for (const f of findings) {
      const label = f.mode === 'vhost' && f.hostHeader ? `${f.hostHeader} (${f.target})` : f.target;
      const info = f.redirectLocation ? `-> ${f.redirectLocation}` : f.contentType || '';
      lines.push(`| ${f.statusCode || ''} | \`${label}\` | ${f.sizeBytes ?? 0} B | ${f.words ?? 0} | ${f.lines ?? 0} | ${f.durationMs} ms | ${info} |`);
    }
  }
  return lines.join('\n');
}

export const WebReconView: React.FC<WebReconViewProps> = ({
  activeEngagementId,
  activeEngagementName,
  activeTargetAddress,
  activeTargetDomain,
  eventsOn,
  onSendToApiTester,
  onSaveToEvidence,
  onSaveToNotes,
  onClose,
}) => {
  // Mode & Target State
  const [mode, setMode] = useState<WebReconMode>('subdir');
  const [method, setMethod] = useState<string>('GET');
  const [target, setTarget] = useState<string>(() => {
    if (activeTargetDomain) return `https://${activeTargetDomain}`;
    if (activeTargetAddress) return `http://${activeTargetAddress}`;
    return 'http://127.0.0.1:8080';
  });
  const [domain, setDomain] = useState<string>(activeTargetDomain || '');
  const [dnsServer, setDnsServer] = useState<string>('');
  const [routeId, setRouteId] = useState<string>('');
  const [routes, setRoutes] = useState<ApiRouteOption[]>([
    { id: '', label: 'Direct (No Proxy)', kind: 'direct', active: true },
  ]);

  // Wordlist State
  const [wordlists, setWordlists] = useState<WebReconWordlistInfo[]>([]);
  const [wordlistSource, setWordlistSource] = useState<WebReconWordlistSource>('builtin');
  const [wordlistId, setWordlistId] = useState<string>('builtin-dirs');
  const [wordlistPath, setWordlistPath] = useState<string>('');
  const [customWordsText, setCustomWordsText] = useState<string>('admin\napi\nlogin\nrobots.txt\nconfig\nbackup');
  const [savedWordlists, setSavedWordlists] = useState<WebReconWordlistRecord[]>([]);
  const [selectedSavedWordlistId, setSelectedSavedWordlistId] = useState<string>('');
  const [customWordlistName, setCustomWordlistName] = useState<string>('');
  const [customWordlistScope, setCustomWordlistScope] = useState<'engagement' | 'global'>(
    activeEngagementId ? 'engagement' : 'global'
  );
  const [confirmDeleteWordlistId, setConfirmDeleteWordlistId] = useState<string | null>(null);

  // Engine & OPSEC Config
  const [extensionsText, setExtensionsText] = useState<string>('');
  const [recursion, setRecursion] = useState<boolean>(false);
  const [recursionDepth, setRecursionDepth] = useState<number>(2);
  const [autoCalibrate, setAutoCalibrate] = useState<boolean>(true);
  const [tlsSkipVerify, setTlsSkipVerify] = useState<boolean>(true);
  const [followRedirects, setFollowRedirects] = useState<boolean>(false);
  const [concurrency, setConcurrency] = useState<number>(20);
  const [ratePerSec, setRatePerSec] = useState<number>(0);
  const [delayMs, setDelayMs] = useState<number>(0);
  const [timeoutSec, setTimeoutSec] = useState<number>(10);
  const [userAgent, setUserAgent] = useState<string>('DoubleAgent-WebRecon/1.0');

  // Match / Filter Config
  const [matchStatusText, setMatchStatusText] = useState<string>('');
  const [filterStatusText, setFilterStatusText] = useState<string>('404');
  const [filterSizesText, setFilterSizesText] = useState<string>('');
  const [filterWordsText, setFilterWordsText] = useState<string>('');
  const [filterLinesText, setFilterLinesText] = useState<string>('');
  const [matchRegex, setMatchRegex] = useState<string>('');
  const [filterRegex, setFilterRegex] = useState<string>('');

  // Headers / Body / Auth (Secrets resolved strictly in Go!)
  const [headers, setHeaders] = useState<ApiKeyValue[]>([]);
  const [body, setBody] = useState<string>('');
  const [auth, setAuth] = useState<ApiAuthConfig>({ type: 'none' });

  // UI Drawer & Table State
  const [showAdvanced, setShowAdvanced] = useState<boolean>(false);
  const [activeScan, setActiveScan] = useState<WebReconScanStatus | null>(null);
  const [recentScans, setRecentScans] = useState<WebReconScanStatus[]>([]);
  const [findings, setFindings] = useState<WebReconFinding[]>([]);
  const [selectedFindingId, setSelectedFindingId] = useState<string | null>(null);

  // Instant Client-Side Table Filter State (including 1-click "Hide Size" / "Hide Status")
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [statusBucket, setStatusBucket] = useState<StatusBucket>('all');
  const [sortKey, setSortKey] = useState<SortKey>('time');
  const [hiddenSizes, setHiddenSizes] = useState<number[]>([]);
  const [hiddenStatuses, setHiddenStatuses] = useState<number[]>([]);

  // Feedback Banner
  const [feedback, setFeedback] = useState<{ kind: 'info' | 'success' | 'error'; text: string } | null>(null);
  const activeScanIdRef = useRef<string | null>(null);

  useEffect(() => {
    activeScanIdRef.current = activeScan?.scanId || null;
  }, [activeScan?.scanId]);

  const showNotice = useCallback((kind: 'info' | 'success' | 'error', text: string) => {
    setFeedback({ kind, text });
  }, []);

  const refreshMetadata = useCallback(async () => {
    const api = getWebReconBindings();
    if (!api) return;
    try {
      const [loadedRoutes, loadedWordlists, loadedScans] = await Promise.all([
        api.ListApiRoutes ? api.ListApiRoutes() : Promise.resolve([]),
        api.ListWebReconWordlists ? api.ListWebReconWordlists() : Promise.resolve([]),
        api.ListWebReconScans ? api.ListWebReconScans() : Promise.resolve([]),
      ]);
      if (loadedRoutes && loadedRoutes.length > 0) {
        setRoutes(loadedRoutes);
      }
      if (loadedWordlists) {
        setWordlists(loadedWordlists);
      }
      if (loadedScans) {
        setRecentScans(loadedScans);
      }
    } catch {
      // Keep defaults silently
    }
  }, []);

  const refreshSavedWordlists = useCallback(async () => {
    const api = getWebReconBindings();
    if (!api?.ListSavedWebReconWordlists) return;
    try {
      const list = await api.ListSavedWebReconWordlists(activeEngagementId || '');
      if (list) {
        setSavedWordlists(list);
      }
    } catch {
      // Keep current list silently (e.g. if Vault is locked)
    }
  }, [activeEngagementId]);

  useEffect(() => {
    void refreshMetadata();
  }, [refreshMetadata]);

  useEffect(() => {
    void refreshSavedWordlists();
  }, [refreshSavedWordlists]);

  useEffect(() => {
    if (!activeEngagementId && customWordlistScope === 'engagement') {
      setCustomWordlistScope('global');
    }
  }, [activeEngagementId, customWordlistScope]);

  // Subscribe to live Go Web Recon events (local & F-49 Remote Daemon EventHub)
  useEffect(() => {
    if (!eventsOn) return;

    const unsubVault = eventsOn('vault:updated', () => {
      void refreshSavedWordlists();
    });

    const unsubFinding = eventsOn('webrecon:finding', (...args: unknown[]) => {
      const f = args[0] as WebReconFinding | undefined;
      if (!f || !f.scanId) return;
      if (activeScanIdRef.current && f.scanId !== activeScanIdRef.current) return;
      setFindings((prev) => {
        if (prev.some((x) => x.id === f.id)) return prev;
        return [...prev, f];
      });
    });

    const unsubProgress = eventsOn('webrecon:progress', (...args: unknown[]) => {
      const st = args[0] as WebReconScanStatus | undefined;
      if (!st || !st.scanId) return;
      if (activeScanIdRef.current && st.scanId === activeScanIdRef.current) {
        setActiveScan(st);
      }
    });

    const unsubStatus = eventsOn('webrecon:status', (...args: unknown[]) => {
      const st = args[0] as WebReconScanStatus | undefined;
      if (!st || !st.scanId) return;
      if (activeScanIdRef.current && st.scanId === activeScanIdRef.current) {
        setActiveScan(st);
      }
      setRecentScans((prev) => {
        const filtered = prev.filter((item) => item.scanId !== st.scanId);
        return [st, ...filtered].slice(0, 20);
      });
    });

    return () => {
      unsubVault();
      unsubFinding();
      unsubProgress();
      unsubStatus();
    };
  }, [eventsOn, refreshSavedWordlists]);

  const builtinWordlists = useMemo(
    () => wordlists.filter((w) => w.source === 'builtin'),
    [wordlists]
  );
  const systemWordlists = useMemo(
    () => wordlists.filter((w) => w.source === 'system'),
    [wordlists]
  );

  const customWordsCount = useMemo(
    () =>
      customWordsText
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter((l) => l !== '' && !l.startsWith('#')).length,
    [customWordsText]
  );

  const handleModeSwitch = useCallback(
    (nextMode: WebReconMode) => {
      setMode(nextMode);
      const meta = MODE_META.find((m) => m.id === nextMode);
      if (meta && wordlistSource === 'builtin') {
        setWordlistId(meta.defaultWordlistId);
      }

      const cleaned = stripFuzzPlaceholder(target);

      if (nextMode === 'subdomain') {
        if (cleaned.includes('://')) {
          try {
            const host = new URL(cleaned).hostname;
            if (host && !/^\d+\.\d+\.\d+\.\d+$/.test(host)) {
              setTarget(host);
              setDomain(host);
            } else if (domain.trim()) {
              setTarget(domain.trim());
            } else if (activeTargetDomain) {
              setTarget(activeTargetDomain);
              setDomain(activeTargetDomain);
            } else {
              setTarget('');
            }
          } catch {
            if (domain.trim()) setTarget(domain.trim());
          }
        } else if (!cleaned && (domain.trim() || activeTargetDomain)) {
          const d = domain.trim() || activeTargetDomain || '';
          setTarget(d);
          setDomain(d);
        }
      } else if (nextMode === 'subdir' || nextMode === 'vhost') {
        // Strip any FUZZ placeholder left over from URL / FUZZ mode and ensure http(s):// scheme
        if (cleaned && !cleaned.includes('://')) {
          setTarget(`https://${cleaned}`);
          if (nextMode === 'vhost' && !domain.trim() && !/^\d+\.\d+\.\d+\.\d+$/.test(cleaned)) {
            setDomain(cleaned);
          }
        } else {
          setTarget(cleaned);
        }
      } else if (nextMode === 'fuzz') {
        const hasFuzzAnywhere =
          target.includes('FUZZ') ||
          body.includes('FUZZ') ||
          headers.some((h) => h.enabled && (h.key.includes('FUZZ') || h.value.includes('FUZZ')));
        if (!hasFuzzAnywhere) {
          let base = cleaned;
          if (base && !base.includes('://')) {
            base = `https://${base}`;
          }
          base = base.replace(/\/+$/, '');
          if (base.startsWith('http://') || base.startsWith('https://')) {
            setTarget(`${base}/?FUZZ=1`);
          }
        }
      }
      setFeedback(null);
    },
    [activeTargetDomain, body, domain, headers, target, wordlistSource]
  );

  const handleFillEngagementTarget = useCallback(() => {
    if (mode === 'subdomain') {
      if (activeTargetDomain) {
        setTarget(activeTargetDomain);
        setDomain(activeTargetDomain);
        showNotice('info', `Filled root domain from active engagement: ${activeTargetDomain}`);
        return;
      }
    } else if (mode === 'vhost') {
      if (activeTargetAddress) {
        setTarget(`http://${activeTargetAddress}`);
      }
      if (activeTargetDomain) {
        setDomain(activeTargetDomain);
      }
      showNotice(
        'info',
        `Filled VHost target (${activeTargetAddress || target}) & domain (${activeTargetDomain || domain || 'enter domain'})`
      );
      return;
    } else if (mode === 'fuzz') {
      const host = activeTargetDomain || activeTargetAddress;
      if (host) {
        setTarget(`http://${host}/?FUZZ=1`);
        showNotice('info', `Filled fuzz target from engagement: ${host}`);
        return;
      }
    } else {
      const host = activeTargetDomain || activeTargetAddress;
      if (host) {
        setTarget(`http://${host}`);
        showNotice('info', `Filled target from engagement: ${host}`);
        return;
      }
    }
    showNotice('info', 'No active engagement target IP or domain configured.');
  }, [activeTargetAddress, activeTargetDomain, domain, mode, showNotice, target]);

  const buildCurrentConfig = useCallback((): WebReconScanConfig => {
    const customWords = customWordsText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l !== '' && !l.startsWith('#'));

    return {
      mode,
      engagementId: activeEngagementId || undefined,
      target: target.trim(),
      domain: domain.trim() || undefined,
      method,
      headers: headers.filter((h) => h.enabled && h.key.trim() !== ''),
      body: body.trim() ? body : undefined,
      auth,
      routeId: routeId || undefined,
      tlsSkipVerify,
      followRedirects,
      userAgent: userAgent.trim() || undefined,
      dnsServer: dnsServer.trim() || undefined,
      wordlistSource,
      wordlistId: wordlistSource === 'builtin' ? wordlistId : undefined,
      wordlistPath: wordlistSource === 'file' ? wordlistPath.trim() : undefined,
      customWords: wordlistSource === 'custom' ? customWords : undefined,
      extensions: mode === 'subdir' ? parseExtList(extensionsText) : undefined,
      recursion: mode === 'subdir' ? recursion : false,
      recursionDepth: mode === 'subdir' && recursion ? recursionDepth : undefined,
      autoCalibrate,
      concurrency,
      ratePerSec,
      delayMs,
      timeoutSec,
      filter: {
        matchStatus: parseIntList(matchStatusText),
        filterStatus: parseIntList(filterStatusText),
        filterSizes: parseIntList(filterSizesText),
        filterWords: parseIntList(filterWordsText),
        filterLines: parseIntList(filterLinesText),
        matchRegex: matchRegex.trim() || undefined,
        filterRegex: filterRegex.trim() || undefined,
      },
    };
  }, [
    activeEngagementId,
    auth,
    autoCalibrate,
    body,
    concurrency,
    customWordsText,
    delayMs,
    dnsServer,
    domain,
    extensionsText,
    filterLinesText,
    filterRegex,
    filterSizesText,
    filterStatusText,
    filterWordsText,
    followRedirects,
    headers,
    matchRegex,
    matchStatusText,
    method,
    mode,
    ratePerSec,
    recursion,
    recursionDepth,
    routeId,
    target,
    timeoutSec,
    tlsSkipVerify,
    userAgent,
    wordlistId,
    wordlistPath,
    wordlistSource,
  ]);

  const isRunning =
    activeScan?.state === 'running' ||
    activeScan?.state === 'calibrating' ||
    activeScan?.state === 'pending';
  const isPaused = activeScan?.state === 'paused';

  const handleStartScan = useCallback(async () => {
    const api = getWebReconBindings();
    if (!api?.StartWebReconScan) {
      showNotice('error', 'Web Recon backend binding is unavailable.');
      return;
    }
    setFeedback(null);
    setFindings([]);
    setSelectedFindingId(null);
    setHiddenSizes([]);
    setHiddenStatuses([]);

    try {
      const cfg = buildCurrentConfig();
      const status = await api.StartWebReconScan(cfg);
      activeScanIdRef.current = status.scanId;
      setActiveScan(status);
      setRecentScans((prev) => [status, ...prev.filter((s) => s.scanId !== status.scanId)].slice(0, 20));
    } catch (err) {
      showNotice('error', err instanceof Error ? err.message : String(err));
    }
  }, [buildCurrentConfig, showNotice]);

  const handlePauseResume = useCallback(async () => {
    const api = getWebReconBindings();
    if (!api || !activeScan) return;
    try {
      const next = isPaused
        ? await api.ResumeWebReconScan?.(activeScan.scanId)
        : await api.PauseWebReconScan?.(activeScan.scanId);
      if (next) setActiveScan(next);
    } catch (err) {
      showNotice('error', err instanceof Error ? err.message : String(err));
    }
  }, [activeScan, isPaused, showNotice]);

  const handleStopScan = useCallback(async () => {
    const api = getWebReconBindings();
    if (!api?.StopWebReconScan || !activeScan) return;
    try {
      const next = await api.StopWebReconScan(activeScan.scanId);
      setActiveScan(next);
    } catch (err) {
      showNotice('error', err instanceof Error ? err.message : String(err));
    }
  }, [activeScan, showNotice]);

  const handleLoadScanHistory = useCallback(
    async (scanId: string) => {
      const api = getWebReconBindings();
      if (!api?.GetWebReconScan || !scanId) return;
      try {
        const snap = await api.GetWebReconScan(scanId);
        activeScanIdRef.current = snap.status.scanId;
        setActiveScan(snap.status);
        setFindings(snap.findings || []);
        setSelectedFindingId(snap.findings?.[0]?.id || null);
        setMode(snap.status.mode);
        setTarget(snap.status.target);
        if (snap.status.domain) setDomain(snap.status.domain);
        setHiddenSizes([]);
        setHiddenStatuses([]);
      } catch (err) {
        showNotice('error', err instanceof Error ? err.message : String(err));
      }
    },
    [showNotice]
  );

  const handleLoadSavedWordlist = useCallback(
    (wlId: string) => {
      setConfirmDeleteWordlistId(null);
      setSelectedSavedWordlistId(wlId);
      if (!wlId) {
        setCustomWordlistName('');
        setCustomWordlistScope(activeEngagementId ? 'engagement' : 'global');
        return;
      }
      const found = savedWordlists.find((w) => w.id === wlId);
      if (!found) return;
      setCustomWordlistName(found.name);
      setCustomWordsText((found.words || []).join('\n'));
      setCustomWordlistScope(found.engagementId ? 'engagement' : 'global');
    },
    [activeEngagementId, savedWordlists]
  );

  const handleNewCustomWordlist = useCallback(() => {
    setConfirmDeleteWordlistId(null);
    setSelectedSavedWordlistId('');
    setCustomWordlistName('');
    setCustomWordlistScope(activeEngagementId ? 'engagement' : 'global');
  }, [activeEngagementId]);

  const handleSaveCustomWordlist = useCallback(async () => {
    const api = getWebReconBindings();
    if (!api?.SaveWebReconWordlist) {
      showNotice('error', 'Vault wordlist storage binding is unavailable.');
      return;
    }
    const name = customWordlistName.trim();
    if (!name) {
      showNotice('error', 'Enter a wordlist name before saving to Vault.');
      return;
    }
    const words = customWordsText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l !== '' && !l.startsWith('#'));
    if (words.length === 0) {
      showNotice('error', 'Add at least one non-empty entry before saving.');
      return;
    }
    const existing = savedWordlists.find((w) => w.id === selectedSavedWordlistId);
    const scopeEngId =
      customWordlistScope === 'engagement' && activeEngagementId ? activeEngagementId : '';
    try {
      const saved = await api.SaveWebReconWordlist({
        id: selectedSavedWordlistId || '',
        engagementId: scopeEngId || undefined,
        name,
        category: existing?.category || mode,
        source: existing?.source || 'manual',
        description: existing?.description,
        tags: existing?.tags,
        words,
      });
      setSelectedSavedWordlistId(saved.id);
      setCustomWordlistName(saved.name);
      setCustomWordlistScope(saved.engagementId ? 'engagement' : 'global');
      setConfirmDeleteWordlistId(null);
      setSavedWordlists((prev) => {
        const rest = prev.filter((w) => w.id !== saved.id);
        return [saved, ...rest];
      });
      showNotice(
        'success',
        `Saved wordlist "${saved.name}" (${saved.words.length} entries) to ${saved.engagementId ? 'Engagement' : 'Global'} Vault.`
      );
    } catch (err) {
      showNotice('error', err instanceof Error ? err.message : String(err));
    }
  }, [
    activeEngagementId,
    customWordlistName,
    customWordlistScope,
    customWordsText,
    mode,
    savedWordlists,
    selectedSavedWordlistId,
    showNotice,
  ]);

  const handleDeleteCustomWordlist = useCallback(async () => {
    if (!selectedSavedWordlistId) return;
    if (confirmDeleteWordlistId !== selectedSavedWordlistId) {
      setConfirmDeleteWordlistId(selectedSavedWordlistId);
      return;
    }
    const api = getWebReconBindings();
    if (!api?.DeleteWebReconWordlist) {
      showNotice('error', 'Delete wordlist binding is unavailable.');
      return;
    }
    try {
      await api.DeleteWebReconWordlist(selectedSavedWordlistId);
      setSavedWordlists((prev) => prev.filter((w) => w.id !== selectedSavedWordlistId));
      setSelectedSavedWordlistId('');
      setCustomWordlistName('');
      setConfirmDeleteWordlistId(null);
      showNotice('info', 'Deleted saved custom wordlist from Vault.');
    } catch (err) {
      showNotice('error', err instanceof Error ? err.message : String(err));
    }
  }, [confirmDeleteWordlistId, selectedSavedWordlistId, showNotice]);

  const handleBrowseWordlist = useCallback(async () => {
    const api = getWebReconBindings();
    if (!api?.BrowseWebReconWordlistFile) {
      showNotice('error', 'Wordlist file browser is unavailable.');
      return;
    }
    try {
      const selected = await api.BrowseWebReconWordlistFile();
      if (selected) {
        setWordlistSource('file');
        setWordlistPath(selected);
        showNotice('info', `Selected wordlist: ${selected}`);
      }
    } catch (err) {
      showNotice('error', err instanceof Error ? err.message : String(err));
    }
  }, [showNotice]);

  const copyTextToClipboard = useCallback(
    async (text: string, label: string) => {
      try {
        await navigator.clipboard.writeText(text);
        showNotice('success', `Copied ${label} to clipboard.`);
      } catch {
        showNotice('info', `${label}: ${text}`);
      }
    },
    [showNotice]
  );

  const handleExportCommand = useCallback(
    async (format: 'ffuf' | 'curl') => {
      const api = getWebReconBindings();
      if (!api?.ExportWebReconCommand) {
        showNotice('error', 'Command export binding is unavailable.');
        return;
      }
      try {
        const cmd = await api.ExportWebReconCommand(buildCurrentConfig(), format);
        await copyTextToClipboard(cmd, `${format.toUpperCase()} command`);
      } catch (err) {
        showNotice('error', err instanceof Error ? err.message : String(err));
      }
    },
    [buildCurrentConfig, copyTextToClipboard, showNotice]
  );

  const handleFindingToApiTester = useCallback(
    (finding: WebReconFinding) => {
      if (!onSendToApiTester) return;
      const reqHeaders: ApiKeyValue[] = [];
      if (finding.hostHeader) {
        reqHeaders.push({ key: 'Host', value: finding.hostHeader, enabled: true });
      }
      for (const h of headers) {
        if (h.enabled && h.key.trim() !== '' && h.key.toLowerCase() !== 'host') {
          reqHeaders.push({ ...h });
        }
      }
      const reqUrl = finding.mode === 'subdomain' ? `https://${finding.target}` : finding.target;
      const draft: ApiRequestItem = {
        id: `wr-api-${Date.now()}`,
        engagementId: activeEngagementId || undefined,
        collectionName: 'Web Recon Hits',
        name: `[${finding.mode.toUpperCase()}] ${finding.mode === 'vhost' && finding.hostHeader ? finding.hostHeader : finding.input}`,
        method: finding.method || 'GET',
        url: reqUrl,
        headers: reqHeaders,
        auth: { ...auth },
        bodyType: body.trim() ? 'raw' : 'none',
        body: body.trim() ? body.replace(/FUZZ/g, finding.input) : '',
        routeId: routeId || undefined,
        followRedirects,
        useCookieJar: true,
        tlsSkipVerify,
      };
      onSendToApiTester(draft);
    },
    [activeEngagementId, auth, body, followRedirects, headers, onSendToApiTester, routeId, tlsSkipVerify]
  );

  const handlePivotToSubdir = useCallback(
    (nextTargetUrl: string) => {
      setMode('subdir');
      setTarget(nextTargetUrl);
      if (wordlistSource === 'builtin') {
        setWordlistId('builtin-dirs');
      }
      showNotice('info', `Pivoted to SUBDIR mode for ${nextTargetUrl}`);
    },
    [showNotice, wordlistSource]
  );

  const handleSaveFindingEvidence = useCallback(
    async (finding: WebReconFinding) => {
      if (!onSaveToEvidence) return;
      try {
        const label = finding.mode === 'vhost' && finding.hostHeader ? finding.hostHeader : finding.target;
        await onSaveToEvidence(
          `Web Recon [${finding.mode.toUpperCase()}]: ${label}`,
          'Web',
          buildFindingMarkdown(finding)
        );
        showNotice('success', `Saved finding to Evidence Vault: ${label}`);
      } catch (err) {
        showNotice('error', err instanceof Error ? err.message : String(err));
      }
    },
    [onSaveToEvidence, showNotice]
  );

  const handleSaveFindingNotes = useCallback(
    async (finding: WebReconFinding) => {
      if (!onSaveToNotes) return;
      try {
        const label = finding.mode === 'vhost' && finding.hostHeader ? finding.hostHeader : finding.target;
        await onSaveToNotes(`Web Recon: ${label}`, buildFindingMarkdown(finding));
        showNotice('success', `Saved finding to Notes: ${label}`);
      } catch (err) {
        showNotice('error', err instanceof Error ? err.message : String(err));
      }
    },
    [onSaveToNotes, showNotice]
  );

  const handleSaveSummaryEvidence = useCallback(async () => {
    if (!onSaveToEvidence || !activeScan || findings.length === 0) return;
    try {
      await onSaveToEvidence(
        `Web Recon Report [${activeScan.mode.toUpperCase()}]: ${activeScan.target}`,
        'Web',
        buildSummaryMarkdown(activeScan, findings)
      );
      showNotice('success', `Exported ${findings.length} findings to Evidence Vault.`);
    } catch (err) {
      showNotice('error', err instanceof Error ? err.message : String(err));
    }
  }, [activeScan, findings, onSaveToEvidence, showNotice]);

  // 1-click Hide Size / Hide Status directly from a result row (updates both live view & next scan filter)
  const handleHideSize = useCallback((size: number) => {
    setHiddenSizes((prev) => (prev.includes(size) ? prev : [...prev, size]));
    setFilterSizesText((prev) => {
      const nums = parseIntList(prev);
      if (nums.includes(size)) return prev;
      return [...nums, size].join(',');
    });
  }, []);

  const handleHideStatus = useCallback((code: number) => {
    setHiddenStatuses((prev) => (prev.includes(code) ? prev : [...prev, code]));
    setFilterStatusText((prev) => {
      const nums = parseIntList(prev);
      if (nums.includes(code)) return prev;
      return [...nums, code].join(',');
    });
  }, []);

  const filteredFindings = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = findings.filter((f) => {
      if (typeof f.sizeBytes === 'number' && hiddenSizes.includes(f.sizeBytes)) return false;
      if (typeof f.statusCode === 'number' && hiddenStatuses.includes(f.statusCode)) return false;
      if (statusBucket !== 'all' && f.mode !== 'subdomain') {
        const code = f.statusCode || 0;
        if (statusBucket === '2xx' && (code < 200 || code >= 300)) return false;
        if (statusBucket === '3xx' && (code < 300 || code >= 400)) return false;
        if (statusBucket === '4xx' && (code < 400 || code >= 500)) return false;
        if (statusBucket === '5xx' && code < 500) return false;
      }
      if (q) {
        const hay = `${f.input} ${f.target} ${f.hostHeader || ''} ${f.redirectLocation || ''} ${(f.dnsRecords || []).join(' ')} ${f.status || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const sorted = [...list];
    switch (sortKey) {
      case 'status':
        sorted.sort((a, b) => (a.statusCode || 0) - (b.statusCode || 0));
        break;
      case 'size':
        sorted.sort((a, b) => (b.sizeBytes || 0) - (a.sizeBytes || 0));
        break;
      case 'latency':
        sorted.sort((a, b) => a.durationMs - b.durationMs);
        break;
      case 'input':
        sorted.sort((a, b) => a.input.localeCompare(b.input));
        break;
      default:
        break;
    }
    return sorted;
  }, [findings, hiddenSizes, hiddenStatuses, searchQuery, sortKey, statusBucket]);

  const selectedFinding = useMemo(
    () => filteredFindings.find((f) => f.id === selectedFindingId) || findings.find((f) => f.id === selectedFindingId) || null,
    [filteredFindings, findings, selectedFindingId]
  );

  const progressPct = useMemo(() => {
    if (!activeScan || activeScan.totalTasks <= 0) return 0;
    return Math.min(100, Math.round((activeScan.completed / activeScan.totalTasks) * 100));
  }, [activeScan]);

  const ledClass = useMemo(() => {
    if (!activeScan) return 'led-offline';
    switch (activeScan.state) {
      case 'running':
        return 'led-active led-pulse';
      case 'calibrating':
      case 'pending':
        return 'led-info led-pulse';
      case 'paused':
        return 'led-warn';
      case 'completed':
        return 'led-green';
      case 'error':
        return 'led-critical';
      default:
        return 'led-offline';
    }
  }, [activeScan]);

  const currentModeMeta = MODE_META.find((m) => m.id === mode) || MODE_META[0];
  const isSubdomainMode = (activeScan?.mode || mode) === 'subdomain';

  const probePreview = useMemo(() => {
    const cleanTarget = target.trim();
    const cleanDomain = domain.trim();
    if (mode === 'subdir') {
      const base = (cleanTarget || currentModeMeta.placeholder).replace(/\/+$/, '');
      const exts = parseExtList(extensionsText).map((e) => (e.startsWith('.') ? e : `.${e}`));
      const extras: string[] = [];
      if (exts.length > 0) extras.push(`extensions: ${exts.join(', ')}`);
      if (recursion) extras.push(`recursive depth ${recursionDepth}`);
      return {
        text: `${method} ${base}/<word>`,
        note: extras.length > 0 ? extras.join(' · ') : 'appends each wordlist entry to the path',
        warn: false,
      };
    }
    if (mode === 'subdomain') {
      const dom = cleanTarget || cleanDomain || currentModeMeta.placeholder;
      const resolverLabel = dnsServer.trim() ? `DNS ${dnsServer.trim()}` : 'System DNS';
      return {
        text: `DNS A / AAAA / CNAME  <word>.${dom}`,
        note: `via ${resolverLabel}`,
        warn: false,
      };
    }
    if (mode === 'vhost') {
      const ep = cleanTarget || currentModeMeta.placeholder;
      const dom = cleanDomain || 'corp.local';
      return {
        text: `${method} ${ep}   [Host: <word>.${dom}]`,
        note: 'rotates the HTTP Host header against the endpoint',
        warn: Boolean(cleanTarget) && !cleanDomain && /^\s*https?:\/\/\d+\.\d+\.\d+\.\d+/.test(cleanTarget),
      };
    }
    const fuzzLocations: string[] = [];
    if (cleanTarget.includes('FUZZ')) fuzzLocations.push('URL');
    if (headers.some((h) => h.enabled && (h.key.includes('FUZZ') || h.value.includes('FUZZ')))) {
      fuzzLocations.push('Header');
    }
    if (body.includes('FUZZ')) fuzzLocations.push('Body');
    const previewTarget = cleanTarget || currentModeMeta.placeholder;
    const isExampleState = cleanTarget === '' && fuzzLocations.length === 0;
    return {
      text: `${method} ${previewTarget}`,
      note:
        fuzzLocations.length > 0
          ? `replaces FUZZ in: ${fuzzLocations.join(' + ')}`
          : isExampleState
            ? 'Example probe — place FUZZ in the URL, a header, or the body'
            : 'Add FUZZ in the URL, a custom header, or the request body',
      warn: cleanTarget !== '' && fuzzLocations.length === 0,
    };
  }, [body, currentModeMeta.placeholder, dnsServer, domain, extensionsText, headers, method, mode, recursion, recursionDepth, target]);

  return (
    <section className="webrecon-view" aria-label="Web Recon and Fuzzer">
      {/* 1. Tactical HUD Header */}
      <header className="webrecon-header">
        <div className="webrecon-title-cluster">
          <div className="webrecon-kicker">
            <span className="webrecon-hazard">{'///'}</span>
            <span>WEB-RECON</span>
            <span className="webrecon-delim">{'//'}</span>
            <span>ACTIVE FUZZ ENGINE</span>
          </div>
          <div className="webrecon-title-row">
            <span className={`status-led ${ledClass}`} aria-hidden="true" />
            <h2 className="cyber-hud-title">WEB RECON &amp; FUZZER</h2>
            {activeEngagementName && (
              <span className="cyber-telemetry-chip chip-cyan" title="Active Engagement">
                <CyberIcon name="target" size={11} />
                <span>{activeEngagementName}</span>
              </span>
            )}
          </div>
        </div>

        {/* 4-Way Tactical Mode Switcher */}
        <nav className="webrecon-mode-tabs" aria-label="Web Recon Mode">
          {MODE_META.map((m) => (
            <button
              key={m.id}
              type="button"
              className={`webrecon-mode-btn ${mode === m.id ? 'is-active' : ''}`}
              onClick={() => handleModeSwitch(m.id)}
              aria-pressed={mode === m.id}
            >
              <CyberIcon name={m.icon} size={13} />
              <span className="webrecon-mode-label">{m.label}</span>
              <span className="webrecon-mode-sub">{m.tag}</span>
            </button>
          ))}
        </nav>

        {/* Live Telemetry & CLI Export */}
        <div className="webrecon-header-right">
          <div className="webrecon-telemetry-strip">
            <span className="cyber-telemetry-chip chip-green" title="Matched findings">
              HITS {activeScan?.findingsCount ?? findings.length}
            </span>
            <span className="cyber-telemetry-chip chip-cyan" title="Requests per second">
              {activeScan ? `${activeScan.requestsPerSec.toFixed(1)}/s` : 'IDLE'}
            </span>
            {activeScan?.routeUsed && (
              <span className="cyber-telemetry-chip chip-amber" title="Active execution route">
                {activeScan.routeUsed}
              </span>
            )}
          </div>
          <div className="webrecon-header-actions">
            <button
              type="button"
              className="cyber-btn cyber-btn-secondary cyber-btn-sm"
              onClick={() => void handleExportCommand('ffuf')}
              title="Copy equivalent ffuf command (secrets redacted)"
            >
              <CyberIcon name="terminal" size={12} />
              <span>FFUF</span>
            </button>
            <button
              type="button"
              className="cyber-btn cyber-btn-secondary cyber-btn-sm"
              onClick={() => void handleExportCommand('curl')}
              title="Copy equivalent curl / dig command (secrets redacted)"
            >
              <CyberIcon name="copy" size={12} />
              <span>{mode === 'subdomain' ? 'DIG' : 'CURL'}</span>
            </button>
            {onClose && (
              <button
                type="button"
                className="cyber-btn-close"
                onClick={onClose}
                aria-label="Close Web Recon tab"
                title="Close Web Recon"
              >
                <CyberIcon name="close" size={14} />
              </button>
            )}
          </div>
        </div>
      </header>

      {/* 2. Target & Execution Deck */}
      <div className="webrecon-control-deck">
        {/* Row 1: Target, Domain/DNS, Route & Run Controls */}
        <div className="webrecon-deck-row">
          {mode !== 'subdomain' && (
            <select
              className="cyber-hud-select webrecon-method-select"
              aria-label="HTTP Method"
              value={method}
              onChange={(e) => setMethod(e.target.value)}
            >
              {HTTP_METHODS.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          )}

          <div className="webrecon-field-grow">
            <label
              className="cyber-label"
              htmlFor="webrecon-target-input"
              title={
                mode === 'fuzz'
                  ? 'Place FUZZ anywhere in the URL path, query string, custom headers, or request body.'
                  : undefined
              }
            >
              {mode === 'subdomain'
                ? 'ROOT DOMAIN'
                : mode === 'vhost'
                  ? 'ENDPOINT URL'
                  : mode === 'fuzz'
                    ? 'TARGET URL (FUZZ MARKER)'
                    : 'TARGET BASE URL'}
            </label>
            <input
              id="webrecon-target-input"
              type="text"
              className="cyber-hud-input"
              value={target}
              onChange={(e) => setTarget(e.target.value)}
              placeholder={currentModeMeta.placeholder}
            />
          </div>

          {mode === 'vhost' && (
            <div className="webrecon-field-mid">
              <label
                className="cyber-label"
                htmlFor="webrecon-domain-input"
                title="Base domain appended to each wordlist entry in the HTTP Host header (<word>.<domain>)."
              >
                BASE DOMAIN
              </label>
              <input
                id="webrecon-domain-input"
                type="text"
                className="cyber-hud-input"
                value={domain}
                onChange={(e) => setDomain(e.target.value)}
                placeholder="corp.local"
              />
            </div>
          )}

          {mode === 'subdomain' && (
            <div className="webrecon-field-mid">
              <label className="cyber-label" htmlFor="webrecon-dns-input">
                DNS RESOLVER (OPTIONAL)
              </label>
              <input
                id="webrecon-dns-input"
                type="text"
                className="cyber-hud-input"
                value={dnsServer}
                onChange={(e) => setDnsServer(e.target.value)}
                placeholder="System DNS or 10.10.10.5:53"
              />
            </div>
          )}

          {mode !== 'subdomain' && (
            <div className="webrecon-field-route">
              <label className="cyber-label" htmlFor="webrecon-route-select">
                OUTBOUND ROUTE
              </label>
              <select
                id="webrecon-route-select"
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
          )}

          <div className="webrecon-run-cluster">
            {(activeTargetAddress || activeTargetDomain) && (
              <button
                type="button"
                className="cyber-btn cyber-btn-secondary cyber-btn-sm"
                onClick={handleFillEngagementTarget}
                title="Populate target from active Engagement context"
              >
                <CyberIcon name="target" size={12} />
                <span>TARGET</span>
              </button>
            )}
            {!isRunning && !isPaused ? (
              <button
                type="button"
                className="cyber-btn cyber-btn-primary"
                onClick={() => void handleStartScan()}
              >
                <CyberIcon name="play" size={13} />
                <span>START SCAN</span>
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
                  onClick={() => void handleStopScan()}
                >
                  <CyberIcon name="stop" size={13} />
                  <span>STOP</span>
                </button>
              </>
            )}
          </div>
        </div>

        {/* Row 2: Dedicated Wordlist Bar (identical across all 4 modes) */}
        <div className="webrecon-deck-row webrecon-wordlist-row">
          <div className="webrecon-source-toggle" role="group" aria-label="Wordlist source">
            {(['builtin', 'file', 'custom'] as WebReconWordlistSource[]).map((src) => (
              <button
                key={src}
                type="button"
                className={`webrecon-seg-btn ${wordlistSource === src ? 'is-active' : ''}`}
                onClick={() => setWordlistSource(src)}
              >
                {src === 'builtin' ? 'STARTER' : src === 'file' ? 'FILE / SECLISTS' : `CUSTOM (${customWordsCount})`}
              </button>
            ))}
          </div>

          {wordlistSource === 'builtin' && (
            <div className="webrecon-wordlist-picker">
              <select
                className="cyber-hud-select"
                aria-label="Built-in Wordlist"
                value={wordlistId}
                onChange={(e) => setWordlistId(e.target.value)}
              >
                {builtinWordlists.length > 0 ? (
                  builtinWordlists.map((wl) => (
                    <option key={wl.id} value={wl.id}>
                      {wl.name} ({wl.entryCount})
                    </option>
                  ))
                ) : (
                  <>
                    <option value="builtin-dirs">Common Web Paths &amp; Files (Starter)</option>
                    <option value="builtin-api">REST / GraphQL / Cloud API (Starter)</option>
                    <option value="builtin-subdomains">Common Subdomains &amp; VHosts (Starter)</option>
                    <option value="builtin-params">Common URL / JSON / Header Params (Starter)</option>
                  </>
                )}
              </select>
            </div>
          )}

          {wordlistSource === 'file' && (
            <div className="webrecon-wordlist-file-bar">
              {systemWordlists.length > 0 && (
                <select
                  className="cyber-hud-select webrecon-sys-select"
                  aria-label="Discovered System Wordlists"
                  value={systemWordlists.some((w) => w.path === wordlistPath) ? wordlistPath : ''}
                  onChange={(e) => {
                    if (e.target.value) setWordlistPath(e.target.value);
                  }}
                >
                  <option value="">Discovered ({systemWordlists.length} lists)...</option>
                  {systemWordlists.map((wl) => (
                    <option key={wl.id} value={wl.path}>
                      [{wl.category.toUpperCase()}] {wl.name} (~{wl.entryCount})
                    </option>
                  ))}
                </select>
              )}
              <input
                type="text"
                className="cyber-hud-input"
                aria-label="Wordlist File Path"
                value={wordlistPath}
                onChange={(e) => setWordlistPath(e.target.value)}
                placeholder="/usr/share/seclists/Discovery/Web-Content/common.txt"
              />
              <button
                type="button"
                className="cyber-btn cyber-btn-secondary cyber-btn-sm"
                onClick={() => void handleBrowseWordlist()}
              >
                <CyberIcon name="folder" size={12} />
                <span>BROWSE</span>
              </button>
              <button
                type="button"
                className="cyber-btn cyber-btn-secondary cyber-btn-sm"
                onClick={() => void refreshMetadata()}
                title="Rescan system wordlist directories on the active execution host"
              >
                <CyberIcon name="refresh" size={12} />
              </button>
            </div>
          )}

          {wordlistSource === 'custom' && (
            <div className="webrecon-saved-wl-bar">
              <select
                className="cyber-hud-select webrecon-saved-wl-select"
                aria-label="Saved Vault Wordlists"
                value={selectedSavedWordlistId}
                onChange={(e) => handleLoadSavedWordlist(e.target.value)}
              >
                <option value="">-- Unsaved Draft ({customWordsCount}) --</option>
                {savedWordlists.map((wl) => (
                  <option key={wl.id} value={wl.id}>
                    [{wl.engagementId ? 'ENG' : 'GLOBAL'}] {wl.name} ({wl.words?.length ?? 0})
                    {wl.source === 'spider' ? ' · SPIDER' : ''}
                  </option>
                ))}
              </select>
              <input
                type="text"
                className="cyber-hud-input webrecon-saved-wl-name"
                aria-label="Custom Wordlist Name"
                value={customWordlistName}
                onChange={(e) => setCustomWordlistName(e.target.value)}
                placeholder="Wordlist name (save to Vault)..."
              />
              {activeEngagementId && (
                <button
                  type="button"
                  className={`webrecon-scope-btn ${customWordlistScope === 'engagement' ? 'is-eng' : ''}`}
                  onClick={() =>
                    setCustomWordlistScope((prev) => (prev === 'engagement' ? 'global' : 'engagement'))
                  }
                  title={
                    customWordlistScope === 'engagement'
                      ? 'Saved under the active Engagement (included in .daeng exports). Click to save globally.'
                      : 'Saved globally across all Engagements. Click to scope to active Engagement.'
                  }
                >
                  <CyberIcon name={customWordlistScope === 'engagement' ? 'target' : 'globe'} size={11} />
                  <span>{customWordlistScope === 'engagement' ? 'ENG' : 'GLOBAL'}</span>
                </button>
              )}
              <button
                type="button"
                className="cyber-btn cyber-btn-secondary cyber-btn-sm"
                onClick={() => void handleSaveCustomWordlist()}
                title="Save custom wordlist to encrypted Vault"
              >
                <CyberIcon name="save" size={12} />
                <span>SAVE</span>
              </button>
              <button
                type="button"
                className="cyber-btn cyber-btn-secondary cyber-btn-sm"
                onClick={handleNewCustomWordlist}
                title="Start a new unsaved wordlist draft"
              >
                <CyberIcon name="plus" size={12} />
                <span>NEW</span>
              </button>
              {selectedSavedWordlistId && (
                <button
                  type="button"
                  className={`cyber-btn cyber-btn-sm ${
                    confirmDeleteWordlistId === selectedSavedWordlistId ? 'cyber-btn-danger' : 'cyber-btn-secondary'
                  }`}
                  onClick={() => void handleDeleteCustomWordlist()}
                  title="Delete selected wordlist from Vault (click twice to confirm)"
                >
                  <CyberIcon name="trash" size={12} />
                  <span>{confirmDeleteWordlistId === selectedSavedWordlistId ? 'CONFIRM?' : 'DELETE'}</span>
                </button>
              )}
            </div>
          )}
        </div>

        {/* Row 3: Dedicated Scan Switches & Options Bar */}
        <div className="webrecon-deck-row webrecon-switches-row">
          <div className="webrecon-quick-switches">
            <label
              className="webrecon-toggle-chip"
              title="Auto-Calibrate (ffuf -ac): sends 2 random canary probes before scanning to automatically filter soft-404 pages, default VHosts, or wildcard DNS responses."
            >
              <input
                type="checkbox"
                checked={autoCalibrate}
                onChange={(e) => setAutoCalibrate(e.target.checked)}
              />
              <span>AUTO-CALIBRATE</span>
            </label>

            {mode === 'subdir' && (
              <label
                className="webrecon-toggle-chip"
                title="Recursive Directory Scan: automatically scans inside discovered subdirectories up to the configured depth (1-4)."
              >
                <input
                  type="checkbox"
                  checked={recursion}
                  onChange={(e) => setRecursion(e.target.checked)}
                />
                <span>RECURSE · DEPTH {recursionDepth}</span>
              </label>
            )}

            {mode !== 'subdomain' && (
              <label
                className="webrecon-toggle-chip"
                title="Ignore self-signed or expired HTTPS certificates (equivalent to curl -k)."
              >
                <input
                  type="checkbox"
                  checked={tlsSkipVerify}
                  onChange={(e) => setTlsSkipVerify(e.target.checked)}
                />
                <span>SKIP TLS VERIFY</span>
              </label>
            )}

            <button
              type="button"
              className={`cyber-btn cyber-btn-secondary cyber-btn-sm webrecon-options-btn ${showAdvanced ? 'is-expanded' : ''}`}
              onClick={() => setShowAdvanced((v) => !v)}
              aria-expanded={showAdvanced}
            >
              <CyberIcon name="gear" size={12} />
              <span>OPTIONS &amp; FILTERS</span>
              <CyberIcon name={showAdvanced ? 'chevron-up' : 'chevron-down'} size={12} />
            </button>
          </div>
        </div>

        {/* Live Probe Preview Strip */}
        <div className={`webrecon-preview-strip ${probePreview.warn ? 'is-warn' : ''}`}>
          <CyberIcon name={probePreview.warn ? 'warning' : 'eye'} size={12} />
          <span className="webrecon-preview-label">PROBE:</span>
          <code className="webrecon-preview-code">{probePreview.text}</code>
          <span className="webrecon-preview-note">{probePreview.note}</span>
        </div>

        {/* Custom Wordlist Textarea (inline when CUSTOM selected) */}
        {wordlistSource === 'custom' && (
          <div className="webrecon-custom-words-wrap">
            <textarea
              className="cyber-hud-input webrecon-custom-textarea"
              aria-label="Custom Wordlist Entries"
              rows={3}
              value={customWordsText}
              onChange={(e) => setCustomWordsText(e.target.value)}
              placeholder={'admin\napi\nlogin\n# lines starting with # are ignored'}
            />
          </div>
        )}

        {/* Collapsible Advanced Options, Filters, Headers & Auth Drawer */}
        {showAdvanced && (
          <div className="webrecon-advanced-drawer">
            {/* Column 1: Engine, Recursion, Extensions & Throttling */}
            <div className="webrecon-adv-card">
              <div className="webrecon-adv-title">ENGINE &amp; OPSEC THROTTLING</div>
              <div className="webrecon-adv-grid-2">
                <div>
                  <label className="cyber-label" htmlFor="wr-concurrency">
                    THREADS (1-100)
                  </label>
                  <input
                    id="wr-concurrency"
                    type="number"
                    min={1}
                    max={100}
                    className="cyber-hud-input"
                    value={concurrency}
                    onChange={(e) => setConcurrency(Number(e.target.value) || 1)}
                  />
                </div>
                <div>
                  <label className="cyber-label" htmlFor="wr-rate">
                    RATE / SEC (0=MAX)
                  </label>
                  <input
                    id="wr-rate"
                    type="number"
                    min={0}
                    max={500}
                    className="cyber-hud-input"
                    value={ratePerSec}
                    onChange={(e) => setRatePerSec(Number(e.target.value) || 0)}
                  />
                </div>
                <div>
                  <label className="cyber-label" htmlFor="wr-delay">
                    DELAY (MS)
                  </label>
                  <input
                    id="wr-delay"
                    type="number"
                    min={0}
                    max={10000}
                    className="cyber-hud-input"
                    value={delayMs}
                    onChange={(e) => setDelayMs(Number(e.target.value) || 0)}
                  />
                </div>
                <div>
                  <label className="cyber-label" htmlFor="wr-timeout">
                    TIMEOUT (SEC)
                  </label>
                  <input
                    id="wr-timeout"
                    type="number"
                    min={1}
                    max={60}
                    className="cyber-hud-input"
                    value={timeoutSec}
                    onChange={(e) => setTimeoutSec(Number(e.target.value) || 10)}
                  />
                </div>
              </div>

              {mode === 'subdir' && (
                <div className="webrecon-adv-grid-2">
                  <div>
                    <label
                      className="cyber-label"
                      htmlFor="wr-extensions"
                      title="Optional comma-separated file extensions appended to each wordlist word (empty by default). Example: .php,.bak,.json"
                    >
                      EXTENSIONS (OPTIONAL)
                    </label>
                    <input
                      id="wr-extensions"
                      type="text"
                      className="cyber-hud-input"
                      value={extensionsText}
                      onChange={(e) => setExtensionsText(e.target.value)}
                      placeholder="e.g. .php, .bak, .json (empty = none)"
                    />
                  </div>
                  <div>
                    <label
                      className="cyber-label"
                      htmlFor="wr-depth"
                      title="Maximum folder nesting depth when Recursive Directory Scan is enabled (1-4)."
                    >
                      RECURSION DEPTH (1-4)
                    </label>
                    <input
                      id="wr-depth"
                      type="number"
                      min={1}
                      max={4}
                      disabled={!recursion}
                      className="cyber-hud-input"
                      value={recursionDepth}
                      onChange={(e) => setRecursionDepth(Number(e.target.value) || 2)}
                    />
                  </div>
                </div>
              )}

              {mode !== 'subdomain' && (
                <div className="webrecon-adv-inline-row">
                  <div className="webrecon-field-grow">
                    <label className="cyber-label" htmlFor="wr-ua">
                      USER-AGENT
                    </label>
                    <input
                      id="wr-ua"
                      type="text"
                      className="cyber-hud-input"
                      value={userAgent}
                      onChange={(e) => setUserAgent(e.target.value)}
                    />
                  </div>
                  <label className="webrecon-toggle-chip">
                    <input
                      type="checkbox"
                      checked={followRedirects}
                      onChange={(e) => setFollowRedirects(e.target.checked)}
                    />
                    <span>FOLLOW REDIRECTS</span>
                  </label>
                </div>
              )}
            </div>

            {/* Column 2: Match & Filter Rules */}
            {mode !== 'subdomain' && (
              <div className="webrecon-adv-card">
                <div className="webrecon-adv-title">MATCH &amp; FILTER RULES (FFUF-STYLE)</div>
                <div className="webrecon-adv-grid-2">
                  <div>
                    <label className="cyber-label" htmlFor="wr-mc">
                      MATCH STATUS (-mc)
                    </label>
                    <input
                      id="wr-mc"
                      type="text"
                      className="cyber-hud-input"
                      value={matchStatusText}
                      onChange={(e) => setMatchStatusText(e.target.value)}
                      placeholder="200,204,301,302,403"
                    />
                  </div>
                  <div>
                    <label className="cyber-label" htmlFor="wr-fc">
                      FILTER STATUS (-fc)
                    </label>
                    <input
                      id="wr-fc"
                      type="text"
                      className="cyber-hud-input"
                      value={filterStatusText}
                      onChange={(e) => setFilterStatusText(e.target.value)}
                      placeholder="404"
                    />
                  </div>
                  <div>
                    <label className="cyber-label" htmlFor="wr-fs">
                      FILTER SIZES (-fs)
                    </label>
                    <input
                      id="wr-fs"
                      type="text"
                      className="cyber-hud-input"
                      value={filterSizesText}
                      onChange={(e) => setFilterSizesText(e.target.value)}
                      placeholder="0,1420"
                    />
                  </div>
                  <div>
                    <label className="cyber-label" htmlFor="wr-fw">
                      FILTER WORDS / LINES
                    </label>
                    <div className="webrecon-dual-mini">
                      <input
                        id="wr-fw"
                        type="text"
                        className="cyber-hud-input"
                        value={filterWordsText}
                        onChange={(e) => setFilterWordsText(e.target.value)}
                        placeholder="-fw"
                        aria-label="Filter Words"
                      />
                      <input
                        type="text"
                        className="cyber-hud-input"
                        value={filterLinesText}
                        onChange={(e) => setFilterLinesText(e.target.value)}
                        placeholder="-fl"
                        aria-label="Filter Lines"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="cyber-label" htmlFor="wr-mr">
                      MATCH REGEX (-mr)
                    </label>
                    <input
                      id="wr-mr"
                      type="text"
                      className="cyber-hud-input"
                      value={matchRegex}
                      onChange={(e) => setMatchRegex(e.target.value)}
                      placeholder="Admin|Index of"
                    />
                  </div>
                  <div>
                    <label className="cyber-label" htmlFor="wr-fr">
                      FILTER REGEX (-fr)
                    </label>
                    <input
                      id="wr-fr"
                      type="text"
                      className="cyber-hud-input"
                      value={filterRegex}
                      onChange={(e) => setFilterRegex(e.target.value)}
                      placeholder="Page Not Found"
                    />
                  </div>
                </div>
              </div>
            )}

            {/* Column 3: Custom Headers, Auth & Body */}
            {mode !== 'subdomain' && (
              <div className="webrecon-adv-card">
                <div className="webrecon-adv-title-row">
                  <span className="webrecon-adv-title">HEADERS, AUTH &amp; BODY</span>
                  <button
                    type="button"
                    className="cyber-btn cyber-btn-secondary cyber-btn-sm"
                    onClick={() => setHeaders((prev) => [...prev, { key: '', value: '', enabled: true }])}
                  >
                    <CyberIcon name="plus" size={11} />
                    <span>HEADER</span>
                  </button>
                </div>

                <div className="webrecon-auth-row">
                  <select
                    className="cyber-hud-select"
                    aria-label="Auth Type"
                    value={auth.type}
                    onChange={(e) => setAuth({ ...auth, type: e.target.value as ApiAuthConfig['type'] })}
                  >
                    <option value="none">Auth: None</option>
                    <option value="bearer">Auth: Bearer Token</option>
                    <option value="basic">Auth: Basic</option>
                    <option value="header">Auth: Custom Header</option>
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
                        placeholder="X-API-Key"
                        value={auth.headerName || ''}
                        onChange={(e) => setAuth({ ...auth, headerName: e.target.value })}
                      />
                      <input
                        type="text"
                        className="cyber-hud-input"
                        placeholder="{{SECRET:id}}"
                        value={auth.headerValue || ''}
                        onChange={(e) => setAuth({ ...auth, headerValue: e.target.value })}
                      />
                    </div>
                  )}
                </div>

                {headers.length > 0 && (
                  <div className="webrecon-headers-list">
                    {headers.map((h, idx) => (
                      <div key={idx} className="webrecon-header-kv-row">
                        <input
                          type="text"
                          className="cyber-hud-input"
                          placeholder="Header (e.g. X-Role)"
                          value={h.key}
                          onChange={(e) =>
                            setHeaders((prev) =>
                              prev.map((item, i) => (i === idx ? { ...item, key: e.target.value } : item))
                            )
                          }
                        />
                        <input
                          type="text"
                          className="cyber-hud-input"
                          placeholder={mode === 'fuzz' ? 'Value or FUZZ' : 'Value or {{SECRET:id}}'}
                          value={h.value}
                          onChange={(e) =>
                            setHeaders((prev) =>
                              prev.map((item, i) => (i === idx ? { ...item, value: e.target.value } : item))
                            )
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
                )}

                <div>
                  <label className="cyber-label" htmlFor="wr-body">
                    REQUEST BODY {mode === 'fuzz' ? '(SUPPORTS FUZZ)' : '(OPTIONAL)'}
                  </label>
                  <textarea
                    id="wr-body"
                    rows={2}
                    className="cyber-hud-input webrecon-body-textarea"
                    value={body}
                    onChange={(e) => setBody(e.target.value)}
                    placeholder={mode === 'fuzz' ? '{"param":"FUZZ"}' : 'Optional raw request payload'}
                  />
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* 3. Progress, Calibration & OPSEC Notices */}
      {(activeScan || feedback) && (
        <div className="webrecon-status-strip">
          {activeScan && (
            <div className="webrecon-progress-block">
              <div className="webrecon-progress-meta">
                <span className="webrecon-state-tag">{activeScan.state.toUpperCase()}</span>
                <span>
                  {activeScan.completed} / {activeScan.totalTasks} ({progressPct}%)
                </span>
                <span>FILTERED: {activeScan.filteredCount}</span>
                {activeScan.errorCount > 0 && (
                  <span className="webrecon-err-count">ERRORS: {activeScan.errorCount}</span>
                )}
                {activeScan.mode === 'subdir' && (activeScan.currentDepth || 0) > 0 && (
                  <span className="webrecon-depth-tag">
                    DEPTH {activeScan.currentDepth} · QUEUED DIRS {activeScan.queuedDirs || 0}
                  </span>
                )}
              </div>
              <div className="webrecon-progress-track" role="progressbar" aria-valuenow={progressPct} aria-valuemin={0} aria-valuemax={100}>
                <div className="webrecon-progress-fill" style={{ width: `${progressPct}%` }} />
              </div>
            </div>
          )}

          {activeScan?.calibration && activeScan.calibration.length > 0 && (
            <div className="webrecon-calibration-bar">
              <CyberIcon name="radar" size={12} />
              <span className="webrecon-cal-label">AUTO-CALIBRATED:</span>
              {activeScan.calibration.map((rule) => (
                <span key={rule.label} className="webrecon-cal-chip">
                  {rule.label}
                </span>
              ))}
            </div>
          )}

          {activeScan?.lockoutWarning && (
            <div className="dialog-warning-banner webrecon-banner">
              <CyberIcon name="warning" size={14} />
              <span>{activeScan.lockoutWarning}</span>
            </div>
          )}

          {activeScan?.lastError && (
            <div className="cyber-banner-error webrecon-banner">
              <CyberIcon name="warning" size={14} />
              <span>{activeScan.lastError}</span>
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
              <CyberIcon
                name={feedback.kind === 'error' ? 'warning' : feedback.kind === 'success' ? 'check' : 'radar'}
                size={13}
              />
              <span>{feedback.text}</span>
              <button
                type="button"
                className="webrecon-banner-dismiss"
                onClick={() => setFeedback(null)}
                aria-label="Dismiss notice"
              >
                <CyberIcon name="close" size={11} />
              </button>
            </div>
          )}
        </div>
      )}

      {/* 4. Main Split Workspace: Live Findings Table + Tactical Inspector */}
      <div className="webrecon-workspace">
        <div className="webrecon-results-pane">
          {/* Table Filter Toolbar */}
          <div className="webrecon-table-toolbar">
            <div className="webrecon-search-box">
              <CyberIcon name="search" size={13} />
              <input
                type="text"
                className="cyber-hud-input"
                aria-label="Filter findings"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Filter hits by path, host, status, record..."
              />
            </div>

            {!isSubdomainMode && (
              <div className="webrecon-bucket-pills" role="group" aria-label="Status code filter">
                {(['all', '2xx', '3xx', '4xx', '5xx'] as StatusBucket[]).map((b) => (
                  <button
                    key={b}
                    type="button"
                    className={`webrecon-pill-btn ${statusBucket === b ? 'is-active' : ''}`}
                    onClick={() => setStatusBucket(b)}
                  >
                    {b.toUpperCase()}
                  </button>
                ))}
              </div>
            )}

            <select
              className="cyber-hud-select webrecon-sort-select"
              aria-label="Sort findings"
              value={sortKey}
              onChange={(e) => setSortKey(e.target.value as SortKey)}
            >
              <option value="time">Sort: Discovery</option>
              {!isSubdomainMode && <option value="status">Sort: Status</option>}
              {!isSubdomainMode && <option value="size">Sort: Size</option>}
              <option value="latency">Sort: Latency</option>
              <option value="input">Sort: Input</option>
            </select>

            {recentScans.length > 0 && (
              <select
                className="cyber-hud-select webrecon-history-select"
                aria-label="Recent Scans"
                value={activeScan?.scanId || ''}
                onChange={(e) => void handleLoadScanHistory(e.target.value)}
              >
                {recentScans.map((sc) => (
                  <option key={sc.scanId} value={sc.scanId}>
                    [{sc.mode.toUpperCase()}] {sc.target} ({sc.findingsCount})
                  </option>
                ))}
              </select>
            )}

            {(hiddenSizes.length > 0 || hiddenStatuses.length > 0) && (
              <button
                type="button"
                className="cyber-btn cyber-btn-secondary cyber-btn-sm"
                onClick={() => {
                  setHiddenSizes([]);
                  setHiddenStatuses([]);
                }}
                title="Clear quick row filters"
              >
                <span>RESET HIDE ({hiddenSizes.length + hiddenStatuses.length})</span>
              </button>
            )}

            {activeScan && findings.length > 0 && onSaveToEvidence && (
              <button
                type="button"
                className="cyber-btn cyber-btn-secondary cyber-btn-sm"
                onClick={() => void handleSaveSummaryEvidence()}
                title="Export full scan findings table to Evidence Vault"
              >
                <CyberIcon name="shield" size={12} />
                <span>EXPORT ALL</span>
              </button>
            )}
          </div>

          {/* Results Table / Empty State */}
          <div className="webrecon-table-scroll">
            {filteredFindings.length === 0 ? (
              <div className="webrecon-empty-state">
                <CyberIcon name="radar" size={34} />
                <div className="webrecon-empty-title">
                  {activeScan?.state === 'calibrating'
                    ? 'CALIBRATING BASELINE...'
                    : isRunning
                      ? 'SCANNING TARGET...'
                      : findings.length > 0
                        ? 'ALL HITS HIDDEN BY ACTIVE FILTERS'
                        : 'READY FOR WEB RECON'}
                </div>
                <p className="webrecon-empty-hint">
                  {mode === 'subdir' &&
                    'Discover hidden directories and files with automatic soft-404 calibration, extension expansion, and optional recursion.'}
                  {mode === 'subdomain' &&
                    'Enumerate subdomains via pure-Go DNS resolution with automatic wildcard detection and optional custom DNS server.'}
                  {mode === 'vhost' &&
                    'Discover virtual hosts by fuzzing the HTTP Host header against a target endpoint — works seamlessly over SOCKS5 & SSH pivots.'}
                  {mode === 'fuzz' &&
                    'Place the FUZZ marker anywhere in the URL, query parameters, custom headers, or request body.'}
                </p>
              </div>
            ) : (
              <table className="webrecon-table">
                <thead>
                  {isSubdomainMode ? (
                    <tr>
                      <th>SUBDOMAIN</th>
                      <th>DNS RECORDS</th>
                      <th className="wr-num-col">MS</th>
                      <th className="wr-act-col">ACTIONS</th>
                    </tr>
                  ) : (
                    <tr>
                      <th>STATUS</th>
                      <th>{mode === 'vhost' ? 'HOST HEADER' : 'PATH / TARGET'}</th>
                      <th className="wr-num-col">SIZE</th>
                      <th className="wr-num-col">WORDS</th>
                      <th className="wr-num-col">LINES</th>
                      <th className="wr-num-col">MS</th>
                      <th>INFO</th>
                      <th className="wr-act-col">QUICK</th>
                    </tr>
                  )}
                </thead>
                <tbody>
                  {filteredFindings.map((f) => {
                    const isSelected = f.id === selectedFindingId;
                    if (isSubdomainMode) {
                      return (
                        <tr
                          key={f.id}
                          className={isSelected ? 'is-selected' : ''}
                          onClick={() => setSelectedFindingId(f.id)}
                        >
                          <td className="wr-target-cell">{f.target}</td>
                          <td className="wr-records-cell">
                            {(f.dnsRecords || []).map((rec) => (
                              <span key={rec} className="webrecon-inline-tag">
                                {rec}
                              </span>
                            ))}
                          </td>
                          <td className="wr-num-col">{f.durationMs}</td>
                          <td className="wr-act-col">
                            <button
                              type="button"
                              className="webrecon-row-btn"
                              onClick={(e) => {
                                e.stopPropagation();
                                handlePivotToSubdir(`https://${f.target}`);
                              }}
                              title="Scan directories on this subdomain"
                            >
                              DIRS
                            </button>
                            {onSendToApiTester && (
                              <button
                                type="button"
                                className="webrecon-row-btn"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleFindingToApiTester(f);
                                }}
                                title="Send to API Tester"
                              >
                                API
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    }

                    const displayTarget =
                      f.mode === 'vhost' && f.hostHeader ? f.hostHeader : f.mode === 'subdir' ? `/${f.input}` : f.target;

                    return (
                      <tr
                        key={f.id}
                        className={isSelected ? 'is-selected' : ''}
                        onClick={() => setSelectedFindingId(f.id)}
                      >
                        <td>
                          <span className={`wr-status-badge ${getStatusToneClass(f.statusCode)}`}>
                            {f.statusCode || 'ERR'}
                          </span>
                        </td>
                        <td className="wr-target-cell" title={f.target}>
                          <span>{displayTarget}</span>
                          {typeof f.depth === 'number' && f.depth > 0 && (
                            <span className="webrecon-depth-mini">D{f.depth}</span>
                          )}
                        </td>
                        <td className="wr-num-col">{formatBytesCompact(f.sizeBytes)}</td>
                        <td className="wr-num-col">{f.words ?? 0}</td>
                        <td className="wr-num-col">{f.lines ?? 0}</td>
                        <td className="wr-num-col">{f.durationMs}</td>
                        <td className="wr-info-cell" title={f.redirectLocation || f.contentType || ''}>
                          {f.redirectLocation ? `-> ${f.redirectLocation}` : f.contentType || ''}
                        </td>
                        <td className="wr-act-col">
                          {typeof f.sizeBytes === 'number' && (
                            <button
                              type="button"
                              className="webrecon-row-btn"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleHideSize(f.sizeBytes as number);
                              }}
                              title={`Hide all responses with size ${f.sizeBytes} bytes (-fs)`}
                            >
                              -FS
                            </button>
                          )}
                          {typeof f.statusCode === 'number' && (
                            <button
                              type="button"
                              className="webrecon-row-btn"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleHideStatus(f.statusCode as number);
                              }}
                              title={`Hide all responses with HTTP ${f.statusCode} (-fc)`}
                            >
                              -FC
                            </button>
                          )}
                          {onSendToApiTester && (
                            <button
                              type="button"
                              className="webrecon-row-btn wr-row-accent"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleFindingToApiTester(f);
                              }}
                              title="Send to API Tester & HTTP Repeater"
                            >
                              API
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        </div>

        {/* Right-Hand Tactical Inspector */}
        <WebReconInspector
          finding={selectedFinding}
          onSendToApiTester={onSendToApiTester ? handleFindingToApiTester : undefined}
          onPivotToSubdir={handlePivotToSubdir}
          onSaveToEvidence={onSaveToEvidence ? (f) => void handleSaveFindingEvidence(f) : undefined}
          onSaveToNotes={onSaveToNotes ? (f) => void handleSaveFindingNotes(f) : undefined}
          onCopyUrl={(f) => void copyTextToClipboard(f.mode === 'vhost' && f.hostHeader ? f.hostHeader : f.target, 'target')}
          onCopyCurl={(f) => void copyTextToClipboard(buildFindingCurl(f, tlsSkipVerify), 'curl command')}
        />
      </div>
    </section>
  );
};
