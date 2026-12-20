import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { CollectorView } from './CollectorView';
import type {
  CollectorImportResult,
  CollectorSdEntry,
  CollectorStatus,
  DeckDeviceInfo,
} from '../types/cyberdeck';

const mockDeck: DeckDeviceInfo = {
  connected: true,
  port: 'SIM://esp32c6',
  baudRate: 115200,
  boardId: 'esp32c6',
  boardName: 'ESP32-C6',
  firmwareVersion: '1.2.0',
  protocolVersion: 'da-bridge/1',
  modules: ['ir', 'subghz', 'sd', 'collector'],
  pins: { sd_cs: 23, cc1101_cs: 18 },
  slotCapacity: 8,
  slots: [],
  captureActive: false,
  simulated: true,
};

const baseStatus: CollectorStatus = {
  supported: true,
  active: false,
  mode: 'bridge',
  sdMounted: true,
  sdCsPin: 23,
  freeMB: 14280,
  totalMB: 15120,
  activeSession: '/captures/session_001',
  counts: { subghz: 3, ir: 1, lora: 2, rfid: 2, wifi: 3 },
  config: {
    autoStartNoUsbMs: 3000,
    subGhzEnabled: true,
    subGhzFreqsMHz: [433.92, 868.35],
    subGhzDwellMs: 400,
    subGhzRssiSquelch: -75,
    subGhzMinEdges: 20,
    subGhzSilenceMs: 250,
    subGhzModulation: 'OOK',
    irEnabled: true,
    loRaEnabled: false,
    loRaFreqMHz: 868.1,
    loRaSF: 7,
    rfidNfcEnabled: true,
    wifiIntervalSec: 15,
  },
};

const mockRootEntries: CollectorSdEntry[] = [
  { name: 'session_001', path: '/captures/session_001', size: 0, isDir: true, category: 'session' },
];

const mockSubEntries: CollectorSdEntry[] = [
  {
    name: '0001_OOK_433920000_r-61.sub',
    path: '/captures/session_001/subghz/433.92/0001_OOK_433920000_r-61.sub',
    size: 512,
    isDir: false,
    category: 'subghz',
  },
];

describe('CollectorView (F-50)', () => {
  const getStatus = vi.fn<() => Promise<CollectorStatus>>();
  const setConfig = vi.fn<(cfg: CollectorStatus['config']) => Promise<CollectorStatus>>();
  const startCollector = vi.fn<() => Promise<CollectorStatus>>();
  const stopCollector = vi.fn<() => Promise<CollectorStatus>>();
  const listFiles = vi.fn<(dir: string) => Promise<CollectorSdEntry[]>>();
  const importCapture = vi.fn<(path: string) => Promise<CollectorImportResult>>();
  const deletePath = vi.fn<(path: string) => Promise<void>>();

  beforeEach(() => {
    vi.clearAllMocks();
    getStatus.mockResolvedValue(baseStatus);
    setConfig.mockImplementation(async (cfg) => ({ ...baseStatus, config: cfg }));
    startCollector.mockResolvedValue({ ...baseStatus, active: true, mode: 'collector' });
    stopCollector.mockResolvedValue({ ...baseStatus, active: false, mode: 'bridge' });
    listFiles.mockImplementation(async (dir) => (dir === '/captures' ? mockRootEntries : mockSubEntries));
    importCapture.mockResolvedValue({
      path: mockSubEntries[0].path,
      kind: 'signal',
      captures: [
        {
          id: 'sd-cap-1',
          kind: 'subghz',
          name: '0001_OOK_433920000_r-61.sub',
          capturedAt: '2026-12-17T20:00:00Z',
          protocol: 'EV1527',
          rawTimingsUs: [350, -1050],
          pulseCount: 2,
        },
      ],
      rawText: 'RAW_Data: 350 -1050',
      records: 1,
      summary: 'Imported 1 signal capture(s)',
    });
    deletePath.mockResolvedValue(undefined);

    (window as unknown as { go: { main: { App: Record<string, unknown> } } }).go = {
      main: {
        App: {
          GetCyberdeckCollectorStatus: getStatus,
          SetCyberdeckCollectorConfig: setConfig,
          StartCyberdeckCollector: startCollector,
          StopCyberdeckCollector: stopCollector,
          ListCyberdeckSdFiles: listFiles,
          ImportCyberdeckSdCapture: importCapture,
          DeleteCyberdeckSdPath: deletePath,
        },
      },
    };
  });

  it('loads status, toggles collector, saves profile, browses SD and imports .sub to Analyze', async () => {
    const onImported = vi.fn();
    render(<CollectorView deckStatus={mockDeck} onImportedCaptures={onImported} />);

    await waitFor(() => {
      expect(screen.getByText(/SD READY · 14280 \/ 15120 MB FREE/i)).toBeTruthy();
    });

    // Start Collector
    fireEvent.click(screen.getByRole('button', { name: /START COLLECTOR/i }));
    await waitFor(() => {
      expect(startCollector).toHaveBeenCalledTimes(1);
      expect(screen.getByText('COLLECTOR ACTIVE')).toBeTruthy();
    });

    // Save custom profile
    fireEvent.change(screen.getByLabelText(/Collector Sub-GHz Frequencies/i), {
      target: { value: '433.92, 868.35, 315.0' },
    });
    fireEvent.click(screen.getByRole('button', { name: /SAVE PROFILE TO SD/i }));
    await waitFor(() => {
      expect(setConfig).toHaveBeenCalledTimes(1);
    });

    // Open session folder and import .sub file
    fireEvent.click(screen.getByRole('button', { name: /^OPEN$/i }));
    await waitFor(() => {
      expect(screen.getByText('0001_OOK_433920000_r-61.sub')).toBeTruthy();
    });

    fireEvent.click(screen.getByRole('button', { name: /IMPORT -> ANALYZE/i }));
    await waitFor(() => {
      expect(importCapture).toHaveBeenCalledWith(mockSubEntries[0].path);
      expect(onImported).toHaveBeenCalledTimes(1);
    });

    // Delete requires inline confirmation
    fireEvent.click(screen.getByLabelText(/Delete 0001_OOK_433920000_r-61.sub/i));
    fireEvent.click(screen.getByRole('button', { name: /CONFIRM DELETE/i }));
    await waitFor(() => {
      expect(deletePath).toHaveBeenCalledWith(mockSubEntries[0].path);
    });
  });
});
