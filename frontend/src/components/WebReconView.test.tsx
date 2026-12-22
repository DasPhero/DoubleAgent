import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WebReconView } from './WebReconView';
import type { ApiRequestItem } from '../types/apitester';
import type { WebReconFinding, WebReconScanConfig, WebReconScanStatus } from '../types/webrecon';

type EventHandler = (...args: unknown[]) => void;

describe('WebReconView (F-51)', () => {
  const listeners = new Map<string, Set<EventHandler>>();
  const emitMockEvent = (name: string, payload: unknown) => {
    listeners.get(name)?.forEach((fn) => fn(payload));
  };
  const mockEventsOn = (name: string, cb: EventHandler) => {
    let set = listeners.get(name);
    if (!set) {
      set = new Set();
      listeners.set(name, set);
    }
    set.add(cb);
    return () => {
      listeners.get(name)?.delete(cb);
    };
  };

  let startScanMock: ReturnType<typeof vi.fn>;
  let exportCmdMock: ReturnType<typeof vi.fn>;
  let listSavedWordlistsMock: ReturnType<typeof vi.fn>;
  let saveWordlistMock: ReturnType<typeof vi.fn>;
  let deleteWordlistMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    listeners.clear();
    startScanMock = vi.fn(async (cfg: WebReconScanConfig): Promise<WebReconScanStatus> => ({
      scanId: 'wr-test-1',
      mode: cfg.mode,
      target: cfg.target,
      domain: cfg.domain,
      state: 'running',
      routeUsed: 'Direct',
      wordlistLabel: 'Common Web Paths & Files (Starter)',
      totalTasks: 10,
      completed: 0,
      findingsCount: 0,
      filteredCount: 0,
      errorCount: 0,
      requestsPerSec: 12.5,
      calibration: [
        {
          label: 'HTTP 200 · reflected size=42+len(input) · words=6 · lines=1',
          kind: 'http',
          statusCode: 200,
        },
      ],
    }));

    exportCmdMock = vi.fn(async () => "ffuf -u 'http://10.10.10.5/FUZZ' -w '/path/to/wordlist.txt' -ac -t 20");
    listSavedWordlistsMock = vi.fn(async () => [
      {
        id: 'wl-eng-1',
        engagementId: 'eng-1',
        name: 'ACME Portal Paths',
        category: 'subdir',
        source: 'spider',
        words: ['internal-portal', 'admin-api'],
      },
    ]);
    saveWordlistMock = vi.fn(async (rec) => ({
      ...rec,
      id: rec.id || 'wl-new-1',
    }));
    deleteWordlistMock = vi.fn(async () => {});

    (window as unknown as { go?: unknown }).go = {
      main: {
        App: {
          ListApiRoutes: vi.fn(async () => [
            { id: '', label: 'Direct (No Proxy)', kind: 'direct', active: true },
            { id: 'tunnel:t1', label: 'SSH -D Tunnel (127.0.0.1:1080)', kind: 'tunnel-socks5', active: true },
          ]),
          ListWebReconWordlists: vi.fn(async () => [
            { id: 'builtin-dirs', name: 'Common Web Paths & Files (Starter)', category: 'subdir', source: 'builtin', entryCount: 196 },
            { id: 'builtin-subdomains', name: 'Common Subdomains & VHosts (Starter)', category: 'subdomain', source: 'builtin', entryCount: 140 },
            { id: 'builtin-params', name: 'Common URL / JSON / Header Params (Starter)', category: 'params', source: 'builtin', entryCount: 110 },
            { id: 'sys:/usr/share/seclists/common.txt', name: 'common.txt', category: 'subdir', source: 'system', path: '/usr/share/seclists/common.txt', entryCount: 4700 },
          ]),
          ListWebReconScans: vi.fn(async () => []),
          StartWebReconScan: startScanMock,
          PauseWebReconScan: vi.fn(async () => ({ scanId: 'wr-test-1', state: 'paused' })),
          ResumeWebReconScan: vi.fn(async () => ({ scanId: 'wr-test-1', state: 'running' })),
          StopWebReconScan: vi.fn(async () => ({ scanId: 'wr-test-1', state: 'stopped' })),
          ExportWebReconCommand: exportCmdMock,
          ListSavedWebReconWordlists: listSavedWordlistsMock,
          SaveWebReconWordlist: saveWordlistMock,
          DeleteWebReconWordlist: deleteWordlistMock,
        },
      },
    };
  });

  afterEach(() => {
    delete (window as unknown as { go?: unknown }).go;
  });

  it('runs a subdir scan, streams findings safely as plain text, filters by size, and hands off to API Tester & Evidence', async () => {
    const onSendToApiTester = vi.fn<(draft: ApiRequestItem) => void>();
    const onSaveToEvidence = vi.fn(async () => {});
    const onSaveToNotes = vi.fn(async () => {});

    render(
      <WebReconView
        activeEngagementId="eng-1"
        activeEngagementName="ACME Corp"
        activeTargetAddress="10.10.10.5"
        activeTargetDomain="corp.local"
        eventsOn={mockEventsOn}
        onSendToApiTester={onSendToApiTester}
        onSaveToEvidence={onSaveToEvidence}
        onSaveToNotes={onSaveToNotes}
      />
    );

    // Start scan
    const targetInput = screen.getByLabelText('TARGET BASE URL') as HTMLInputElement;
    fireEvent.change(targetInput, { target: { value: 'http://10.10.10.5' } });
    fireEvent.click(screen.getByRole('button', { name: /START SCAN/i }));

    await waitFor(() => expect(startScanMock).toHaveBeenCalledTimes(1));
    const sentCfg = startScanMock.mock.calls[0][0] as WebReconScanConfig;
    expect(sentCfg.mode).toBe('subdir');
    expect(sentCfg.target).toBe('http://10.10.10.5');
    expect(sentCfg.autoCalibrate).toBe(true);

    // Auto-calibration badge rendered
    expect(await screen.findByText(/AUTO-CALIBRATED:/i)).toBeTruthy();

    // Emit live findings including XSS-like HTML payload to verify Golden Rule 2 (no innerHTML)
    const hit1: WebReconFinding = {
      id: 'hit-1',
      scanId: 'wr-test-1',
      mode: 'subdir',
      input: 'admin',
      target: 'http://10.10.10.5/admin',
      method: 'GET',
      statusCode: 200,
      status: '200 OK',
      sizeBytes: 512,
      words: 42,
      lines: 12,
      contentType: 'text/html',
      durationMs: 14,
      rawHeaders: 'Content-Type: text/html\nServer: nginx\n',
      bodyPreview: '<h1>Admin</h1><script>window.__xss_executed = true;</script>',
      matchedAt: '2026-12-20T13:55:00Z',
    };
    const hit2: WebReconFinding = {
      id: 'hit-2',
      scanId: 'wr-test-1',
      mode: 'subdir',
      input: 'noise',
      target: 'http://10.10.10.5/noise',
      method: 'GET',
      statusCode: 403,
      status: '403 Forbidden',
      sizeBytes: 999,
      words: 10,
      lines: 2,
      durationMs: 9,
      matchedAt: '2026-12-20T13:55:01Z',
    };

    act(() => {
      emitMockEvent('webrecon:finding', hit1);
      emitMockEvent('webrecon:finding', hit2);
    });

    expect(await screen.findByText('/admin')).toBeTruthy();
    expect(screen.getByText('/noise')).toBeTruthy();

    // Select hit1 and inspect plain-text body (must NOT create a <script> DOM node!)
    fireEvent.click(screen.getByText('/admin'));
    const pre = document.querySelector('.webrecon-code-pre');
    expect(pre?.textContent).toContain('<script>window.__xss_executed = true;</script>');
    expect(document.querySelector('script')).toBeNull();

    // Send to API Tester, Save Evidence, Save Notes
    fireEvent.click(screen.getByRole('button', { name: /API TESTER/i }));
    expect(onSendToApiTester).toHaveBeenCalledTimes(1);
    expect(onSendToApiTester.mock.calls[0][0].url).toBe('http://10.10.10.5/admin');

    fireEvent.click(screen.getByRole('button', { name: /EVIDENCE/i }));
    await waitFor(() => expect(onSaveToEvidence).toHaveBeenCalledTimes(1));

    fireEvent.click(screen.getByRole('button', { name: /NOTES/i }));
    await waitFor(() => expect(onSaveToNotes).toHaveBeenCalledTimes(1));

    // Quick row -FS filter hides hit2 (999 bytes)
    const hideSizeButtons = screen.getAllByRole('button', { name: '-FS' });
    fireEvent.click(hideSizeButtons[1]);
    expect(screen.queryByText('/noise')).toBeNull();
    expect(screen.getByText('/admin')).toBeTruthy();

    // Reset quick filter restores hit2
    fireEvent.click(screen.getByRole('button', { name: /RESET HIDE/i }));
    expect(screen.getByText('/noise')).toBeTruthy();
  });

  it('switches cleanly between SUBDOMAIN, VHOST, and FUZZ modes without leaking FUZZ into SUBDIR and exports ffuf command', async () => {
    render(
      <WebReconView
        activeEngagementId="eng-1"
        activeEngagementName="ACME Corp"
        activeTargetAddress="10.10.10.5"
        activeTargetDomain="corp.local"
        eventsOn={mockEventsOn}
      />
    );

    // Switch to SUBDOMAIN mode
    fireEvent.click(screen.getByRole('button', { name: /SUBDOMAIN/i }));
    expect(screen.getByLabelText('ROOT DOMAIN')).toBeTruthy();
    expect(screen.getByLabelText('DNS RESOLVER (OPTIONAL)')).toBeTruthy();
    expect(screen.getByText(/DNS A \/ AAAA \/ CNAME/i)).toBeTruthy();

    // Switch to VHOST mode
    fireEvent.click(screen.getByRole('button', { name: /VHOST/i }));
    expect(screen.getByLabelText('BASE DOMAIN')).toBeTruthy();
    expect(screen.getByText(/\[Host: <word>\.corp\.local\]/i)).toBeTruthy();

    // Switch to URL / FUZZ mode (appends /?FUZZ=1) and export FFUF
    fireEvent.click(screen.getByRole('button', { name: /URL \/ FUZZ/i }));
    const fuzzInput = screen.getByLabelText('TARGET URL (FUZZ MARKER)') as HTMLInputElement;
    expect(fuzzInput.value).toContain('FUZZ=1');

    fireEvent.click(screen.getByRole('button', { name: /FFUF/i }));
    await waitFor(() => expect(exportCmdMock).toHaveBeenCalledTimes(1));

    // Switch back to SUBDIR: /?FUZZ=1 must be stripped cleanly
    fireEvent.click(screen.getByRole('button', { name: /SUBDIR/i }));
    const subdirInput = screen.getByLabelText('TARGET BASE URL') as HTMLInputElement;
    expect(subdirInput.value).not.toContain('FUZZ');
    expect(screen.getByText(/GET https:\/\/corp\.local\/<word>/i)).toBeTruthy();
  });

  it('matches default probe preview to input placeholder and only warns for non-empty URLs missing FUZZ', () => {
    render(
      <WebReconView
        activeEngagementId="eng-1"
        activeEngagementName="ACME Corp"
        eventsOn={mockEventsOn}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: /URL \/ FUZZ/i }));
    const fuzzInput = screen.getByLabelText('TARGET URL (FUZZ MARKER)') as HTMLInputElement;
    fireEvent.change(fuzzInput, { target: { value: '' } });

    const previewStrip = document.querySelector('.webrecon-preview-strip');
    expect(previewStrip?.textContent).toContain(`GET ${fuzzInput.placeholder}`);
    expect(previewStrip?.classList.contains('is-warn')).toBe(false);

    fireEvent.change(fuzzInput, { target: { value: 'https://target.local/api' } });
    expect(previewStrip?.classList.contains('is-warn')).toBe(true);
    expect(previewStrip?.textContent).toContain('GET https://target.local/api');
  });

  it('loads, saves, and two-click deletes Engagement Custom Wordlists in the Vault', async () => {
    render(
      <WebReconView
        activeEngagementId="eng-1"
        activeEngagementName="ACME Corp"
        eventsOn={mockEventsOn}
      />
    );

    await waitFor(() => expect(listSavedWordlistsMock).toHaveBeenCalledWith('eng-1'));

    fireEvent.click(screen.getByRole('button', { name: /CUSTOM \(/i }));

    // Select saved engagement wordlist
    const savedSelect = screen.getByLabelText('Saved Vault Wordlists') as HTMLSelectElement;
    fireEvent.change(savedSelect, { target: { value: 'wl-eng-1' } });

    const textarea = screen.getByLabelText('Custom Wordlist Entries') as HTMLTextAreaElement;
    expect(textarea.value).toBe('internal-portal\nadmin-api');

    // Edit & save
    fireEvent.change(textarea, { target: { value: 'internal-portal\nadmin-api\nsecret-v2' } });
    fireEvent.click(screen.getByRole('button', { name: /^SAVE$/i }));

    await waitFor(() => expect(saveWordlistMock).toHaveBeenCalledTimes(1));
    expect(saveWordlistMock.mock.calls[0][0]).toMatchObject({
      id: 'wl-eng-1',
      engagementId: 'eng-1',
      name: 'ACME Portal Paths',
      source: 'spider',
      words: ['internal-portal', 'admin-api', 'secret-v2'],
    });

    // Two-click delete
    fireEvent.click(screen.getByRole('button', { name: /^DELETE$/i }));
    expect(deleteWordlistMock).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: /CONFIRM\?/i }));
    await waitFor(() => expect(deleteWordlistMock).toHaveBeenCalledWith('wl-eng-1'));
  });
});
