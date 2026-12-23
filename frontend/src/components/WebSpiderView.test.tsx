import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WebSpiderView } from './WebSpiderView';
import type { WebSpiderConfig, WebSpiderSnapshot, WebSpiderStatus } from '../types/webspider';

type EventHandler = (...args: unknown[]) => void;

describe('WebSpiderView (F-52)', () => {
  const listeners = new Map<string, Set<EventHandler>>();
  const emit = (name: string, payload: unknown) => {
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

  let startCrawlMock: ReturnType<typeof vi.fn>;
  let getCrawlMock: ReturnType<typeof vi.fn>;
  let saveWordlistMock: ReturnType<typeof vi.fn>;

  const completedSnap: WebSpiderSnapshot = {
    status: {
      crawlId: 'ws-1',
      startUrl: 'https://corp.local',
      scope: 'same-host',
      state: 'completed',
      pagesCrawled: 2,
      pagesQueued: 0,
      maxPages: 100,
      currentDepth: 1,
      errorCount: 0,
      pathsCount: 2,
      wordsCount: 2,
      emailsCount: 1,
      usernamesCount: 3,
      paramsCount: 1,
      subdomainsCount: 1,
      endpointsCount: 1,
      secretsCount: 2,
    },
    config: {
      startUrl: 'https://corp.local',
      scope: 'same-host',
      maxDepth: 2,
      maxPages: 100,
      concurrency: 8,
      minWordLen: 4,
      maxWordLen: 32,
      parseJs: true,
      seedRobotsSitemap: true,
      deriveUsernames: true,
    },
    pages: [
      { url: 'https://corp.local/', statusCode: 200, sizeBytes: 512, depth: 0, title: 'Home', linksFound: 1, durationMs: 12, crawledAt: '2026-12-22T16:20:00Z' },
    ],
    harvest: {
      paths: ['/team', '/api/v2/export'],
      words: [{ word: 'enterprise', count: 5 }, { word: 'portal', count: 2 }],
      emails: ['john.doe@corp.local'],
      usernames: ['john.doe', 'jdoe', 'johndoe'],
      params: ['user_id'],
      subdomains: ['corp.local'],
      endpoints: ['/api/v2/export'],
      secrets: [
        {
          kind: 'secret',
          rule: 'JS Secret Assignment',
          value: 'api_key=live_9f8e7d6c5b4a',
          sourceUrl: 'https://corp.local/app.js',
        },
        {
          kind: 'comment',
          rule: 'HTML Comment',
          value: 'TODO: disable debug panel',
          sourceUrl: 'https://corp.local/',
        },
      ],
    },
  };

  beforeEach(() => {
    listeners.clear();
    startCrawlMock = vi.fn(async (cfg: WebSpiderConfig): Promise<WebSpiderStatus> => ({
      ...completedSnap.status,
      startUrl: cfg.startUrl,
      state: 'running',
      pagesCrawled: 0,
    }));
    getCrawlMock = vi.fn(async () => completedSnap);
    saveWordlistMock = vi.fn(async (_crawlId: string, bucket: string, name: string, engagementId: string) => ({
      id: 'wl-spider-1',
      engagementId,
      name,
      category: bucket === 'usernames' ? 'usernames' : 'subdir',
      source: 'spider',
      words: ['john.doe', 'jdoe', 'johndoe'],
    }));

    (window as unknown as { go?: unknown }).go = {
      main: {
        App: {
          ListApiRoutes: vi.fn(async () => [{ id: '', label: 'Direct (No Proxy)', kind: 'direct', active: true }]),
          ListWebSpiderCrawls: vi.fn(async () => []),
          StartWebSpiderCrawl: startCrawlMock,
          GetWebSpiderCrawl: getCrawlMock,
          SaveSpiderHarvestAsWordlist: saveWordlistMock,
        },
      },
    };
  });

  afterEach(() => {
    delete (window as unknown as { go?: unknown }).go;
  });

  it('starts a crawl, updates on completion, switches to USERNAMES, saves to Vault, and hands off to Web Recon', async () => {
    const onOpenWebRecon = vi.fn();
    const onSaveToEvidence = vi.fn(async () => {});

    render(
      <WebSpiderView
        activeEngagementId="eng-1"
        activeEngagementName="ACME Corp"
        activeTargetDomain="corp.local"
        eventsOn={mockEventsOn}
        onOpenWebRecon={onOpenWebRecon}
        onSaveToEvidence={onSaveToEvidence}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: /START CRAWL/i }));
    await waitFor(() => expect(startCrawlMock).toHaveBeenCalledTimes(1));

    act(() => {
      emit('webspider:status', completedSnap.status);
    });

    await waitFor(() => expect(getCrawlMock).toHaveBeenCalledWith('ws-1'));

    // Check SECRETS & NOTES tab + 1-click row Evidence button
    fireEvent.click(screen.getByRole('tab', { name: /SECRETS & NOTES/i }));
    expect(await screen.findByText('api_key=live_9f8e7d6c5b4a')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Save JS Secret Assignment as evidence/i }));
    await waitFor(() => expect(onSaveToEvidence).toHaveBeenCalledTimes(1));

    // Switch to USERNAMES tab
    fireEvent.click(screen.getByRole('tab', { name: /USERNAMES/i }));
    expect(await screen.findByText('jdoe')).toBeTruthy();

    // Save harvested usernames to Engagement Vault
    fireEvent.click(screen.getByRole('button', { name: /SAVE TO VAULT/i }));
    await waitFor(() =>
      expect(saveWordlistMock).toHaveBeenCalledWith('ws-1', 'usernames', 'corp.local — usernames', 'eng-1', 1000)
    );

    // Save Evidence & jump to Web Recon
    fireEvent.click(screen.getByRole('button', { name: /^EVIDENCE$/i }));
    await waitFor(() => expect(onSaveToEvidence).toHaveBeenCalledTimes(2));

    fireEvent.click(screen.getByRole('button', { name: /WEB RECON/i }));
    expect(onOpenWebRecon).toHaveBeenCalledTimes(1);
  });
});
