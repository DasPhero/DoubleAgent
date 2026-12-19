import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CyberIcon, type CyberIconName } from './CyberIcon';
import { SignalAnalyzerView } from './SignalAnalyzerView';
import { SdrSpectrumView } from './SdrSpectrumView';
import { LogicAndBusView, type BusFramePreset } from './LogicAndBusView';
import { RfidNfcView } from './RfidNfcView';
import { WirelessAuditView } from './WirelessAuditView';
import { SignalForgeView } from './SignalForgeView';
import { IotProtocolsView } from './IotProtocolsView';
import { CollectorView } from './CollectorView';
import { CyberdeckFlashModal } from './CyberdeckFlashModal';
import {
  DISCOVER_SCENARIOS,
  getDiscoverScenario,
  type DiscoverScenarioId,
} from './cyberdeckFieldGuides';
import type {
  BoardPinoutProfile,
  BoardSpec,
  DeckDeviceInfo,
  ForgeProtocolRequest,
  MultiSignalBitMatrix,
  PinValidationIssue,
  PulseDiffResult,
  QuickhackCodeBundle,
  QuickhackItem,
  SignalBitDiffResult,
  SignalCapture,
  SignalDecodedData,
  SignalImportOptions,
  SignalImportResult,
  SignalKind,
  SignalStructureAnalysis,
  SignalTimingStats,
} from '../types/cyberdeck';

interface SerialPortOption {
  port: string;
  description: string;
  deviceType: string;
  isUsb: boolean;
}

interface CyberdeckWailsApi {
  ListSerialPorts?: () => Promise<SerialPortOption[]>;
  ListCyberdeckBoards?: () => Promise<BoardSpec[]>;
  GetCyberdeckStatus?: () => Promise<DeckDeviceInfo>;
  ConnectCyberdeck?: (port: string, baudRate: number) => Promise<DeckDeviceInfo>;
  ConnectCyberdeckSimulator?: (boardId: string) => Promise<DeckDeviceInfo>;
  DisconnectCyberdeck?: () => Promise<void>;
  ValidateCyberdeckPinout?: (
    boardId: string,
    pins: Record<string, number>
  ) => Promise<PinValidationIssue[]>;
  ApplyCyberdeckPinout?: (pins: Record<string, number>) => Promise<DeckDeviceInfo>;
  StartCyberdeckCapture?: (kind: string, params: Record<string, string>) => Promise<void>;
  StopCyberdeckCapture?: () => Promise<void>;
  ReplayCyberdeckCapture?: (capture: SignalCapture, repeats: number) => Promise<void>;
  UploadCyberdeckSlot?: (slot: number, qh: QuickhackItem) => Promise<DeckDeviceInfo>;
  DeleteCyberdeckSlot?: (slot: number) => Promise<DeckDeviceInfo>;
  TriggerCyberdeckSlot?: (slot: number) => Promise<void>;
  ListCyberdeckRecentCaptures?: () => Promise<SignalCapture[]>;
  DiffCyberdeckCaptures?: (a: SignalCapture, b: SignalCapture) => Promise<PulseDiffResult>;
  GenerateCyberdeckCode?: (
    qh: QuickhackItem,
    boardId: string,
    pins: Record<string, number>
  ) => Promise<QuickhackCodeBundle>;
  SimulateCyberdeckIRCapture?: (addrHex: string, cmdHex: string) => Promise<SignalCapture>;
  ListQuickhacks?: () => Promise<QuickhackItem[]>;
  SaveQuickhack?: (qh: QuickhackItem) => Promise<QuickhackItem>;
  DeleteQuickhack?: (id: string) => Promise<void>;
  ListDeckPinoutProfiles?: () => Promise<BoardPinoutProfile[]>;
  SaveDeckPinoutProfile?: (profile: BoardPinoutProfile) => Promise<BoardPinoutProfile>;
  DeleteDeckPinoutProfile?: (id: string) => Promise<void>;
  ExportQuickhackCodeToFile?: (defaultName: string, content: string) => Promise<string>;
  ImportFlipperSubFile?: (raw: string) => Promise<SignalCapture>;
  TrimCyberdeckCapture?: (cap: SignalCapture, startIdx: number, endIdx: number) => Promise<SignalCapture>;
  AutoTrimCyberdeckCapture?: (cap: SignalCapture) => Promise<SignalCapture>;
  ForgeCyberdeckProtocolSignal?: (req: ForgeProtocolRequest) => Promise<SignalCapture>;
  AnalyzeCyberdeckSignalStats?: (cap: SignalCapture) => Promise<SignalTimingStats>;
  DecodeCyberdeckSignalData?: (
    cap: SignalCapture,
    lsbFirst: boolean,
    invertBits: boolean
  ) => Promise<SignalDecodedData>;
  TransformCyberdeckSignal?: (
    cap: SignalCapture,
    action: string,
    targetKind: string,
    freqMHz: number,
    modulation: string
  ) => Promise<SignalCapture>;
  AnalyzeCyberdeckSignalStructure?: (
    cap: SignalCapture,
    lsbFirst: boolean,
    invertBits: boolean
  ) => Promise<SignalStructureAnalysis>;
  IsolateCyberdeckSignalFrame?: (
    cap: SignalCapture,
    frameIdx: number,
    lsbFirst: boolean,
    invertBits: boolean
  ) => Promise<SignalCapture>;
  ExtractCyberdeckUniqueFrames?: (
    cap: SignalCapture,
    lsbFirst: boolean,
    invertBits: boolean
  ) => Promise<SignalCapture[]>;
  DiffCyberdeckSignalBits?: (
    capA: SignalCapture,
    capB: SignalCapture,
    lsbFirst: boolean,
    invertBits: boolean
  ) => Promise<SignalBitDiffResult>;
  BuildCyberdeckBitMatrix?: (
    captures: SignalCapture[],
    lsbFirst: boolean,
    invertBits: boolean
  ) => Promise<MultiSignalBitMatrix>;
  ImportCyberdeckSignalFile?: (
    raw: string,
    opts: SignalImportOptions
  ) => Promise<SignalImportResult>;
  LoadCyberdeckDemoSignal?: (preset: string) => Promise<SignalImportResult>;
}

interface WailsRuntimeEvents {
  EventsOn?: (eventName: string, callback: (...data: unknown[]) => void) => () => void;
}

function getCyberdeckApi(): CyberdeckWailsApi | undefined {
  const win = window as unknown as { go?: { main?: { App?: CyberdeckWailsApi } } };
  return win.go?.main?.App;
}

function getWailsRuntime(): WailsRuntimeEvents | undefined {
  const win = window as unknown as { runtime?: WailsRuntimeEvents };
  return win.runtime;
}

export interface CyberdeckViewProps {
  onSaveToEvidence?: (title: string, category: string, content: string) => void;
  onClose?: () => void;
}

type MainMode = 'quickhacks' | 'discover' | 'analyze' | 'forge';

const SIGNAL_KIND_FILTERS: Array<{ id: 'all' | SignalKind; label: string }> = [
  { id: 'all', label: 'ALL' },
  { id: 'ir', label: 'IR' },
  { id: 'subghz', label: 'SUB-GHZ' },
  { id: 'logic', label: 'LOGIC' },
  { id: 'bus', label: 'BUS' },
  { id: 'rfid', label: 'RFID' },
  { id: 'nfc', label: 'NFC' },
  { id: 'ble', label: 'BLE' },
  { id: 'wifi', label: 'WI-FI' },
  { id: 'zigbee', label: '802.15.4' },
];

const SUBGHZ_FREQ_PRESETS = [
  { label: '315 MHz', mhz: 315.0 },
  { label: '433.92 MHz', mhz: 433.92 },
  { label: '868.35 MHz', mhz: 868.35 },
  { label: '915 MHz', mhz: 915.0 },
];

function kindToIcon(kind: SignalKind): CyberIconName {
  switch (kind) {
    case 'ir':
      return 'bolt';
    case 'subghz':
      return 'wave';
    case 'logic':
      return 'chart';
    case 'bus':
      return 'serial';
    case 'rfid':
    case 'nfc':
      return 'key';
    case 'ble':
      return 'broadcast';
    case 'wifi':
    case 'zigbee':
      return 'radar';
    case 'hid':
      return 'keyboard';
    default:
      return 'target';
  }
}

function kindToDiscoverScenario(kind: SignalKind): DiscoverScenarioId {
  switch (kind) {
    case 'ir':
      return 'ir-optical';
    case 'subghz':
      return 'subghz-rx';
    case 'logic':
      return 'blind-probe';
    case 'bus':
    case 'hid':
      return 'bus-tools';
    case 'rfid':
    case 'nfc':
      return 'rfid-nfc';
    case 'wifi':
    case 'ble':
    case 'zigbee':
      return 'wireless-ble';
    default:
      return 'blind-probe';
  }
}

interface QuickhackDraftForm {
  id: string;
  name: string;
  kind: SignalKind;
  direction: 'tx' | 'rx';
  freqMHz: string;
  modulation: string;
  description: string;
  howItWorks: string;
  setupNotes: string;
  requiredPinsCsv: string;
  attachActiveCapture: boolean;
}

function emptyDraftForm(kind: SignalKind = 'ir', attachCapture = false): QuickhackDraftForm {
  return {
    id: '',
    name: '',
    kind,
    direction: attachCapture ? 'tx' : 'tx',
    freqMHz: kind === 'subghz' ? '433.92' : '',
    modulation: kind === 'subghz' ? 'OOK' : '',
    description: '',
    howItWorks: '',
    setupNotes: '',
    requiredPinsCsv: kind === 'ir' ? 'ir_tx' : kind === 'subghz' ? 'cc1101_cs, cc1101_gdo0' : '',
    attachActiveCapture: attachCapture,
  };
}

export function CyberdeckView({ onSaveToEvidence }: CyberdeckViewProps): React.JSX.Element {
  const [boards, setBoards] = useState<BoardSpec[]>([]);
  const [serialPorts, setSerialPorts] = useState<SerialPortOption[]>([]);
  const [selectedPort, setSelectedPort] = useState<string>('');
  const [selectedSimBoard, setSelectedSimBoard] = useState<string>('esp32');
  const [deckStatus, setDeckStatus] = useState<DeckDeviceInfo>({
    connected: false,
    slotCapacity: 0,
    captureActive: false,
  });

  // Top-level 2-Zone Adaptive Navigation
  const [mainMode, setMainMode] = useState<MainMode>('quickhacks');
  const [discoverScenario, setDiscoverScenario] = useState<DiscoverScenarioId>('ir-optical');
  const [showCopilot, setShowCopilot] = useState<boolean>(true);
  const [copilotTab, setCopilotTab] = useState<'guide' | 'wire' | 'pins'>('guide');

  // Quickhacks & Signal Library state
  const [leftTab, setLeftTab] = useState<'quickhacks' | 'signals'>('quickhacks');
  const [sourceFilter, setSourceFilter] = useState<'all' | 'custom' | 'builtin'>('all');
  const [quickhacks, setQuickhacks] = useState<QuickhackItem[]>([]);
  const [selectedId, setSelectedId] = useState<string>('');
  const [kindFilter, setKindFilter] = useState<'all' | SignalKind>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [qhInspectorTab, setQhInspectorTab] = useState<'briefing' | 'code' | 'slots'>('briefing');
  const [editingDraft, setEditingDraft] = useState<QuickhackDraftForm | null>(null);
  const [confirmDeleteQhId, setConfirmDeleteQhId] = useState<string>('');

  // Signal Captures, Analysis & Trim
  const [recentCaptures, setRecentCaptures] = useState<SignalCapture[]>([]);
  const [activeCapture, setActiveCapture] = useState<SignalCapture | null>(null);
  const [compareCaptureId, setCompareCaptureId] = useState<string>('');
  const [diffResult, setDiffResult] = useState<PulseDiffResult | null>(null);
  const [trimStartIdx, setTrimStartIdx] = useState<number>(0);
  const [trimEndIdx, setTrimEndIdx] = useState<number>(0);
  const [signalStats, setSignalStats] = useState<SignalTimingStats | null>(null);
  const [decodedData, setDecodedData] = useState<SignalDecodedData | null>(null);
  const [decodeLsbFirst, setDecodeLsbFirst] = useState<boolean>(false);
  const [decodeInvertBits, setDecodeInvertBits] = useState<boolean>(false);
  const [copiedDecoded, setCopiedDecoded] = useState<string>('');
  const [busPreset, setBusPreset] = useState<BusFramePreset | null>(null);
  const [retargetKind, setRetargetKind] = useState<'ir' | 'subghz'>('ir');
  const [retargetFreqMHz, setRetargetFreqMHz] = useState<number>(433.92);
  const [retargetMod, setRetargetMod] = useState<'OOK' | '2-FSK'>('OOK');
  const [copiedRawUs, setCopiedRawUs] = useState<boolean>(false);

  // Sub-GHz tuning
  const [subGhzFreqMHz, setSubGhzFreqMHz] = useState<number>(433.92);
  const [subGhzModulation, setSubGhzModulation] = useState<'OOK' | '2-FSK'>('OOK');

  // Flash modal, universal CSV/.sub import, demo loader, codegen
  const [showFlashModal, setShowFlashModal] = useState<boolean>(false);
  const [showSubImport, setShowSubImport] = useState<boolean>(false);
  const [subImportText, setSubImportText] = useState<string>('');
  const [importFileName, setImportFileName] = useState<string>('');
  const [importKind, setImportKind] = useState<'subghz' | 'ir'>('subghz');
  const [importFreqMHz, setImportFreqMHz] = useState<number>(433.92);
  const [importMod, setImportMod] = useState<'OOK' | '2-FSK'>('OOK');
  const [importInvert, setImportInvert] = useState<boolean>(false);
  const [importAutoSplit, setImportAutoSplit] = useState<boolean>(true);
  const [importAutoCondition, setImportAutoCondition] = useState<boolean>(true);
  const [demoPreset, setDemoPreset] = useState<string>('433-multibutton');
  const [signalStructure, setSignalStructure] = useState<SignalStructureAnalysis | null>(null);
  const [bitDiffResult, setBitDiffResult] = useState<SignalBitDiffResult | null>(null);
  const [bitMatrix, setBitMatrix] = useState<MultiSignalBitMatrix | null>(null);
  const [codeFormat, setCodeFormat] = useState<'bridge' | 'arduino' | 'flipper' | 'raw'>('bridge');
  const [codeBundle, setCodeBundle] = useState<QuickhackCodeBundle | null>(null);
  const [copiedCode, setCopiedCode] = useState<boolean>(false);

  // Pins configurator
  const [pinBoardId, setPinBoardId] = useState<string>('esp32');
  const [pinDraft, setPinDraft] = useState<Record<string, number>>({});
  const [pinIssues, setPinIssues] = useState<PinValidationIssue[]>([]);
  const [pinProfiles, setPinProfiles] = useState<BoardPinoutProfile[]>([]);
  const [newPinProfileName, setNewPinProfileName] = useState<string>('');
  const [pinAppliedMsg, setPinAppliedMsg] = useState<string>('');

  // Flash slots
  const [uploadSlotNum, setUploadSlotNum] = useState<number>(1);
  const [uploadTriggerMode, setUploadTriggerMode] = useState<string>('button');
  const [uploadIntervalSec, setUploadIntervalSec] = useState<number>(30);

  const [banner, setBanner] = useState<{ kind: 'error' | 'success'; text: string } | null>(null);
  const [busy, setBusy] = useState<boolean>(false);
  const replayBusyRef = useRef<boolean>(false);

  // Auto-dismiss green success banners after 4.5s; keep error banners visible until dismissed
  useEffect(() => {
    if (!banner || banner.kind !== 'success') return;
    const timer = window.setTimeout(() => setBanner(null), 4500);
    return () => window.clearTimeout(timer);
  }, [banner]);

  const loadInitialState = useCallback(async () => {
    const api = getCyberdeckApi();
    if (!api) return;
    try {
      const [bList, qList, st, ports, caps, profiles] = await Promise.all([
        api.ListCyberdeckBoards ? api.ListCyberdeckBoards() : Promise.resolve([]),
        api.ListQuickhacks ? api.ListQuickhacks() : Promise.resolve([]),
        api.GetCyberdeckStatus
          ? api.GetCyberdeckStatus()
          : Promise.resolve<DeckDeviceInfo>({ connected: false, slotCapacity: 0, captureActive: false }),
        api.ListSerialPorts ? api.ListSerialPorts() : Promise.resolve([]),
        api.ListCyberdeckRecentCaptures ? api.ListCyberdeckRecentCaptures() : Promise.resolve([]),
        api.ListDeckPinoutProfiles ? api.ListDeckPinoutProfiles() : Promise.resolve([]),
      ]);

      setBoards(bList || []);
      setQuickhacks(qList || []);
      setDeckStatus(st);
      setSerialPorts(ports || []);
      setRecentCaptures(caps || []);
      setPinProfiles(profiles || []);

      if (ports && ports.length > 0) {
        setSelectedPort((prev) => prev || ports[0].port);
      }
      if (qList && qList.length > 0) {
        setSelectedId((prev) => prev || qList[0].id);
      }
      const activeBoardId = st.boardId || (bList && bList[0]?.id) || 'esp32';
      setPinBoardId(activeBoardId);
      const spec = (bList || []).find((b) => b.id === activeBoardId);
      setPinDraft(st.pins && Object.keys(st.pins).length > 0 ? st.pins : spec?.defaultPins || {});
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      setBanner({ kind: 'error', text: `Failed to initialize Cyberdeck: ${msg}` });
    }
    // Load once: picking another serial port must not wipe unsaved pin edits.
  }, []);

  useEffect(() => {
    void loadInitialState();
  }, [loadInitialState]);

  // Live backend Wails events (works identically locally and over Remote Daemon)
  useEffect(() => {
    const rt = getWailsRuntime();
    if (!rt?.EventsOn) return;
    const offStatus = rt.EventsOn('cyberdeck:status', (payload: unknown) => {
      if (payload && typeof payload === 'object') {
        const next = payload as DeckDeviceInfo;
        setDeckStatus(next);
        if (next.boardId) setPinBoardId(next.boardId);
        if (next.pins && Object.keys(next.pins).length > 0) setPinDraft(next.pins);
      }
    });
    const offSignal = rt.EventsOn('cyberdeck:signal', (payload: unknown) => {
      if (payload && typeof payload === 'object') {
        const cap = payload as SignalCapture;
        setRecentCaptures((prev) => [cap, ...prev.filter((c) => c.id !== cap.id)].slice(0, 64));
        setActiveCapture(cap);
        setBanner({
          kind: 'success',
          text: `Captured ${cap.protocol || cap.kind.toUpperCase()} signal (${cap.pulseCount ?? 0} pulses).`,
        });
      }
    });
    const offQuickhacks = rt.EventsOn('cyberdeck:quickhacks-updated', () => {
      const api = getCyberdeckApi();
      if (api?.ListQuickhacks) {
        void api.ListQuickhacks().then((list) => setQuickhacks(list || []));
      }
    });
    return () => {
      offStatus?.();
      offSignal?.();
      offQuickhacks?.();
    };
  }, []);

  const filteredQuickhacks = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return quickhacks.filter((item) => {
      if (sourceFilter === 'custom' && item.builtIn) return false;
      if (sourceFilter === 'builtin' && !item.builtIn) return false;
      if (kindFilter !== 'all' && item.kind !== kindFilter) return false;
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q) ||
        (item.tags || []).some((t) => t.toLowerCase().includes(q))
      );
    });
  }, [quickhacks, sourceFilter, kindFilter, searchQuery]);

  const selectedQuickhack = useMemo(() => {
    return (
      filteredQuickhacks.find((q) => q.id === selectedId) ||
      quickhacks.find((q) => q.id === selectedId) ||
      filteredQuickhacks[0] ||
      null
    );
  }, [filteredQuickhacks, quickhacks, selectedId]);

  const displayedCapture = useMemo(() => {
    if (mainMode === 'quickhacks') {
      return selectedQuickhack?.capture || activeCapture || null;
    }
    return activeCapture || selectedQuickhack?.capture || null;
  }, [mainMode, activeCapture, selectedQuickhack]);

  useEffect(() => {
    const count = displayedCapture?.rawTimingsUs?.length || 0;
    setTrimStartIdx(0);
    setTrimEndIdx(count > 0 ? count - 1 : 0);
    if (!displayedCapture) {
      setSignalStats(null);
      return;
    }
    setRetargetKind(displayedCapture.kind === 'subghz' ? 'subghz' : 'ir');
    setRetargetFreqMHz(displayedCapture.frequencyMHz || 433.92);
    setRetargetMod(displayedCapture.modulation === '2-FSK' ? '2-FSK' : 'OOK');
    const api = getCyberdeckApi();
    if (api?.AnalyzeCyberdeckSignalStats && count > 0) {
      void api
        .AnalyzeCyberdeckSignalStats(displayedCapture)
        .then((st) => setSignalStats(st))
        .catch(() => setSignalStats(null));
    } else {
      setSignalStats(null);
    }
  }, [displayedCapture]);

  useEffect(() => {
    const api = getCyberdeckApi();
    if (!displayedCapture || !api?.DecodeCyberdeckSignalData || (displayedCapture.rawTimingsUs?.length || 0) === 0) {
      setDecodedData(null);
      return;
    }
    void api
      .DecodeCyberdeckSignalData(displayedCapture, decodeLsbFirst, decodeInvertBits)
      .then((res) => setDecodedData(res))
      .catch(() => setDecodedData(null));
  }, [displayedCapture, decodeLsbFirst, decodeInvertBits]);

  useEffect(() => {
    const api = getCyberdeckApi();
    if (
      !displayedCapture ||
      !api?.AnalyzeCyberdeckSignalStructure ||
      (displayedCapture.rawTimingsUs?.length || 0) < 4
    ) {
      setSignalStructure(null);
      return;
    }
    void api
      .AnalyzeCyberdeckSignalStructure(displayedCapture, decodeLsbFirst, decodeInvertBits)
      .then((res) => setSignalStructure(res))
      .catch(() => setSignalStructure(null));
  }, [displayedCapture, decodeLsbFirst, decodeInvertBits]);

  const compareCapture = useMemo(() => {
    if (!compareCaptureId) return null;
    return recentCaptures.find((c) => c.id === compareCaptureId) || null;
  }, [compareCaptureId, recentCaptures]);

  useEffect(() => {
    const api = getCyberdeckApi();
    if (!displayedCapture || !compareCapture) {
      setDiffResult(null);
      setBitDiffResult(null);
      return;
    }
    if (api?.DiffCyberdeckCaptures) {
      void api.DiffCyberdeckCaptures(displayedCapture, compareCapture).then(setDiffResult).catch(() => {
        setDiffResult(null);
      });
    } else {
      setDiffResult(null);
    }
    if (api?.DiffCyberdeckSignalBits) {
      void api
        .DiffCyberdeckSignalBits(displayedCapture, compareCapture, decodeLsbFirst, decodeInvertBits)
        .then(setBitDiffResult)
        .catch(() => setBitDiffResult(null));
    } else {
      setBitDiffResult(null);
    }
  }, [displayedCapture, compareCapture, decodeLsbFirst, decodeInvertBits]);

  useEffect(() => {
    const api = getCyberdeckApi();
    if (!api?.BuildCyberdeckBitMatrix || recentCaptures.length < 2) {
      setBitMatrix(null);
      return;
    }
    const ordered = displayedCapture
      ? [displayedCapture, ...recentCaptures.filter((c) => c.id !== displayedCapture.id)]
      : recentCaptures;
    void api
      .BuildCyberdeckBitMatrix(ordered.slice(0, 12), decodeLsbFirst, decodeInvertBits)
      .then((mat) => setBitMatrix(mat && mat.rows && mat.rows.length >= 2 ? mat : null))
      .catch(() => setBitMatrix(null));
  }, [recentCaptures, displayedCapture, decodeLsbFirst, decodeInvertBits]);

  useEffect(() => {
    const api = getCyberdeckApi();
    if (!api?.GenerateCyberdeckCode || !selectedQuickhack) {
      setCodeBundle(null);
      return;
    }
    const effectiveQH: QuickhackItem = displayedCapture
      ? { ...selectedQuickhack, capture: displayedCapture }
      : selectedQuickhack;
    void api
      .GenerateCyberdeckCode(effectiveQH, pinBoardId, pinDraft)
      .then(setCodeBundle)
      .catch(() => setCodeBundle(null));
  }, [selectedQuickhack, displayedCapture, pinBoardId, pinDraft]);

  useEffect(() => {
    const api = getCyberdeckApi();
    if (!api?.ValidateCyberdeckPinout || !pinBoardId) return;
    void api
      .ValidateCyberdeckPinout(pinBoardId, pinDraft)
      .then((issues) => setPinIssues(issues || []))
      .catch(() => setPinIssues([]));
  }, [pinBoardId, pinDraft]);

  const getQuickhackStatus = useCallback(
    (qh: QuickhackItem): { label: string; led: string; ready: boolean } => {
      if (qh.deckSlot && qh.deckSlot > 0) {
        return { label: `ON DECK S${qh.deckSlot}`, led: 'led-info', ready: true };
      }
      if (!deckStatus.connected) {
        return { label: 'OFFLINE', led: 'led-offline', ready: false };
      }
      const mods = new Set(deckStatus.modules || []);
      const missing = (qh.requiredModules || []).filter((m) => !mods.has(m));
      if (missing.length > 0) {
        return { label: `NEEDS ${missing[0].toUpperCase()}`, led: 'led-warn', ready: false };
      }
      return { label: 'READY', led: 'led-active', ready: true };
    },
    [deckStatus]
  );

  // --- Connection Handlers ---
  const handleRefreshPorts = async () => {
    const api = getCyberdeckApi();
    if (!api?.ListSerialPorts) return;
    const ports = await api.ListSerialPorts();
    setSerialPorts(ports || []);
    if (ports && ports.length > 0 && !selectedPort) {
      setSelectedPort(ports[0].port);
    }
  };

  const handleConnectSerial = async () => {
    const api = getCyberdeckApi();
    if (!api?.ConnectCyberdeck) return;
    if (!selectedPort) {
      setBanner({ kind: 'error', text: 'Select a serial port or use Simulator mode.' });
      return;
    }
    setBusy(true);
    setBanner(null);
    try {
      const info = await api.ConnectCyberdeck(selectedPort, 115200);
      setDeckStatus(info);
      if (info.boardId) setPinBoardId(info.boardId);
      if (info.pins) setPinDraft(info.pins);
      setBanner({ kind: 'success', text: `Connected to ${info.boardName || info.boardId} on ${info.port}.` });
    } catch (err: unknown) {
      setBanner({ kind: 'error', text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(false);
    }
  };

  const handleConnectSimulator = async (boardOverride?: string) => {
    const api = getCyberdeckApi();
    if (!api?.ConnectCyberdeckSimulator) return;
    const targetBoard = boardOverride || selectedSimBoard;
    setBusy(true);
    setBanner(null);
    try {
      const info = await api.ConnectCyberdeckSimulator(targetBoard);
      setDeckStatus(info);
      setSelectedSimBoard(targetBoard);
      if (info.boardId) setPinBoardId(info.boardId);
      if (info.pins) setPinDraft(info.pins);
      setPinAppliedMsg('');
      setBanner({ kind: 'success', text: `Simulator deck online (${info.boardName}).` });
    } catch (err: unknown) {
      setBanner({ kind: 'error', text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(false);
    }
  };

  const handleDisconnect = async () => {
    const api = getCyberdeckApi();
    if (!api?.DisconnectCyberdeck) return;
    setBusy(true);
    try {
      await api.DisconnectCyberdeck();
      setDeckStatus({ connected: false, slotCapacity: 0, captureActive: false });
      setBanner({ kind: 'success', text: 'Cyberdeck disconnected.' });
    } finally {
      setBusy(false);
    }
  };

  // --- Capture, Trim & Replay Handlers ---
  const handleToggleDirectCapture = async (kind: 'ir' | 'subghz') => {
    const api = getCyberdeckApi();
    if (!api) return;
    setBanner(null);
    try {
      if (deckStatus.captureActive) {
        await api.StopCyberdeckCapture?.();
        setBanner({ kind: 'success', text: 'Signal capture stopped.' });
      } else {
        const params: Record<string, string> =
          kind === 'subghz'
            ? { freq_mhz: String(subGhzFreqMHz), modulation: subGhzModulation }
            : { carrier_hz: '38000' };
        await api.StartCyberdeckCapture?.(kind, params);
        setBanner({
          kind: 'success',
          text:
            kind === 'subghz'
              ? `Armed Sub-GHz capture on ${subGhzFreqMHz} MHz (${subGhzModulation}).`
              : `Armed 38 kHz IR capture on ${deckStatus.boardId}.`,
        });
      }
    } catch (err: unknown) {
      setBanner({ kind: 'error', text: err instanceof Error ? err.message : String(err) });
    }
  };

  const handleSimulateIRCapture = async () => {
    const api = getCyberdeckApi();
    if (!api?.SimulateCyberdeckIRCapture) return;
    try {
      const cmds = ['0x45', '0x46', '0x47', '0x44', '0x40'];
      const nextCmd = cmds[recentCaptures.length % cmds.length];
      const cap = await api.SimulateCyberdeckIRCapture('0x00', nextCmd);
      setRecentCaptures((prev) => [cap, ...prev.filter((c) => c.id !== cap.id)].slice(0, 64));
      setActiveCapture(cap);
      setBanner({ kind: 'success', text: `Captured simulated ${cap.protocol} ${cap.address}/${cap.command}.` });
    } catch (err: unknown) {
      setBanner({ kind: 'error', text: err instanceof Error ? err.message : String(err) });
    }
  };

  const handleSimulateSubGhzCapture = async () => {
    const api = getCyberdeckApi();
    if (!api?.ForgeCyberdeckProtocolSignal) return;
    try {
      const codes = ['0xA1B2C3', '0xA1B2C4', '0xD4E5F1', '0x55AA0F'];
      const nextCode = codes[recentCaptures.length % codes.length];
      const cap = await api.ForgeCyberdeckProtocolSignal({
        protocol: 'EV1527',
        codeHex: nextCode,
        frequencyMHz: subGhzFreqMHz,
        teUs: 350,
        name: `Sim Sub-GHz EV1527 ${nextCode} (${subGhzFreqMHz} MHz)`,
      });
      setRecentCaptures((prev) => [cap, ...prev.filter((c) => c.id !== cap.id)].slice(0, 64));
      setActiveCapture(cap);
      setBanner({
        kind: 'success',
        text: `Captured simulated ${cap.protocol || 'EV1527'} on ${subGhzFreqMHz} MHz (${cap.pulseCount ?? 0} pulses).`,
      });
    } catch (err: unknown) {
      setBanner({ kind: 'error', text: err instanceof Error ? err.message : String(err) });
    }
  };

  const handleTrimCapture = async (auto: boolean) => {
    const api = getCyberdeckApi();
    if (!api || !displayedCapture) return;
    setBanner(null);
    try {
      const next = auto
        ? await api.AutoTrimCyberdeckCapture?.(displayedCapture)
        : await api.TrimCyberdeckCapture?.(displayedCapture, trimStartIdx, trimEndIdx);
      if (next) {
        setRecentCaptures((prev) => [next, ...prev.filter((c) => c.id !== next.id)].slice(0, 64));
        setActiveCapture(next);
        setBanner({
          kind: 'success',
          text: `Trimmed capture to ${next.pulseCount ?? 0} pulses (${next.protocol || 'RAW'}).`,
        });
      }
    } catch (err: unknown) {
      setBanner({ kind: 'error', text: err instanceof Error ? err.message : String(err) });
    }
  };

  const handleTransformSignal = async (action: 'invert' | 'demod38k' | 'retarget' | 'redecode') => {
    const api = getCyberdeckApi();
    if (!api?.TransformCyberdeckSignal || !displayedCapture) return;
    setBanner(null);
    try {
      const updated = await api.TransformCyberdeckSignal(
        displayedCapture,
        action,
        retargetKind,
        retargetFreqMHz,
        retargetMod
      );
      setRecentCaptures((prev) => [updated, ...prev.filter((c) => c.id !== updated.id)].slice(0, 64));
      setActiveCapture(updated);
      const label =
        action === 'invert'
          ? 'Inverted polarity'
          : action === 'demod38k'
            ? 'Demodulated 38 kHz carrier'
            : action === 'retarget'
              ? `Retargeted to ${updated.kind === 'subghz' ? `Sub-GHz ${updated.frequencyMHz} MHz ${updated.modulation}` : 'IR 38 kHz'}`
              : 'Re-decoded signal';
      setBanner({
        kind: 'success',
        text: `${label} -> ${updated.protocol || 'RAW'} (${updated.pulseCount ?? 0} pulses).`,
      });
    } catch (err: unknown) {
      setBanner({ kind: 'error', text: err instanceof Error ? err.message : String(err) });
    }
  };

  const handleReplayCapture = async (cap?: SignalCapture | null) => {
    const api = getCyberdeckApi();
    const target = cap || displayedCapture;
    if (!api || !target) {
      setBanner({ kind: 'error', text: 'No signal capture available to transmit.' });
      return;
    }
    if (!api.ReplayCyberdeckCapture) {
      setBanner({ kind: 'error', text: 'Replay is not available in this build.' });
      return;
    }
    if (replayBusyRef.current) return;
    replayBusyRef.current = true;
    setBanner(null);
    try {
      await api.ReplayCyberdeckCapture(target, 1);
      setBanner({
        kind: 'success',
        text: `Transmitted ${target.protocol || target.kind.toUpperCase()} frame (${target.pulseCount ?? 0} pulses).`,
      });
    } catch (err: unknown) {
      setBanner({ kind: 'error', text: err instanceof Error ? err.message : String(err) });
    } finally {
      replayBusyRef.current = false;
    }
  };

  // --- Quickhack Full CRUD (Create / Edit / Delete) ---
  const openEditQuickhack = (qh: QuickhackItem) => {
    setEditingDraft({
      id: qh.builtIn ? '' : qh.id,
      name: qh.builtIn ? `${qh.name} (CUSTOM)` : qh.name,
      kind: qh.kind,
      direction: qh.activeTx || qh.action === 'replay' ? 'tx' : 'rx',
      freqMHz: qh.parameters?.freq_mhz || (qh.capture?.frequencyMHz ? String(qh.capture.frequencyMHz) : ''),
      modulation: qh.parameters?.modulation || qh.capture?.modulation || '',
      description: qh.description || '',
      howItWorks: qh.howItWorks || '',
      setupNotes: qh.setupNotes || '',
      requiredPinsCsv: (qh.requiredPins || []).join(', '),
      attachActiveCapture: Boolean(qh.capture),
    });
    setMainMode('quickhacks');
  };

  const openSaveCaptureAsQuickhack = (cap: SignalCapture) => {
    setActiveCapture(cap);
    setEditingDraft({
      id: '',
      name: `${cap.kind.toUpperCase()}: ${cap.name}`.toUpperCase(),
      kind: cap.kind,
      direction: 'tx',
      freqMHz: cap.frequencyMHz ? String(cap.frequencyMHz) : cap.kind === 'subghz' ? String(subGhzFreqMHz) : '',
      modulation: cap.modulation || (cap.kind === 'subghz' ? subGhzModulation : ''),
      description: `${cap.protocol || 'RAW'} signal (${cap.pulseCount ?? 0} pulses, ${cap.durationMs ?? 0} ms).`,
      howItWorks: `Replays captured ${cap.protocol || 'RAW'} pulse timings via DA-Deck or standalone flash slot.`,
      setupNotes:
        cap.kind === 'ir'
          ? 'Connect a 940 nm IR LED emitter to configured IR_TX GPIO.'
          : cap.kind === 'subghz'
            ? 'Connect CC1101 on 3.3V ONLY with matching antenna before TX.'
            : 'Attach the required hardware module per PINS tab.',
      requiredPinsCsv: cap.kind === 'ir' ? 'ir_tx' : cap.kind === 'subghz' ? 'cc1101_cs, cc1101_gdo0' : '',
      attachActiveCapture: true,
    });
    setMainMode('quickhacks');
  };

  const handleSaveDraftQuickhack = async (e: React.FormEvent) => {
    e.preventDefault();
    const api = getCyberdeckApi();
    if (!api?.SaveQuickhack || !editingDraft || !editingDraft.name.trim()) return;
    const isTx = editingDraft.direction === 'tx';
    const params: Record<string, string> = {};
    if (editingDraft.freqMHz.trim()) params.freq_mhz = editingDraft.freqMHz.trim();
    if (editingDraft.modulation.trim()) params.modulation = editingDraft.modulation.trim();

    const pinsList = editingDraft.requiredPinsCsv
      .split(/[,;\s]+/)
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);

    let attachedCap: SignalCapture | undefined = undefined;
    if (editingDraft.attachActiveCapture) {
      const base = displayedCapture || selectedQuickhack?.capture;
      if (base) {
        attachedCap = {
          ...base,
          frequencyMHz: editingDraft.freqMHz ? Number(editingDraft.freqMHz) || base.frequencyMHz : base.frequencyMHz,
          modulation: editingDraft.modulation || base.modulation,
        };
      }
    }

    try {
      const saved = await api.SaveQuickhack({
        id: editingDraft.id,
        name: editingDraft.name.trim().toUpperCase(),
        kind: editingDraft.kind,
        category: editingDraft.kind.toUpperCase(),
        description:
          editingDraft.description.trim() ||
          `Custom ${editingDraft.direction.toUpperCase()} ${editingDraft.kind.toUpperCase()} quickhack.`,
        howItWorks:
          editingDraft.howItWorks.trim() ||
          (isTx
            ? `Transmits the configured ${editingDraft.kind.toUpperCase()} payload via DA-Deck.`
            : `Captures incoming ${editingDraft.kind.toUpperCase()} signals on connected hardware.`),
        setupNotes: editingDraft.setupNotes.trim(),
        requiredModules: [editingDraft.kind],
        requiredPins: pinsList,
        action: isTx ? 'replay' : 'capture',
        activeTx: isTx,
        parameters: Object.keys(params).length > 0 ? params : undefined,
        capture: attachedCap,
        tags: [editingDraft.kind, editingDraft.direction, 'custom'],
      });
      setQuickhacks((prev) => [...prev.filter((q) => q.id !== saved.id), saved]);
      setSelectedId(saved.id);
      setEditingDraft(null);
      setBanner({ kind: 'success', text: `Saved quickhack "${saved.name}" to Vault.` });
    } catch (err: unknown) {
      setBanner({ kind: 'error', text: err instanceof Error ? err.message : String(err) });
    }
  };

  const handleDeleteQuickhack = async (id: string) => {
    const api = getCyberdeckApi();
    if (!api?.DeleteQuickhack) return;
    try {
      await api.DeleteQuickhack(id);
      setQuickhacks((prev) => prev.filter((q) => q.id !== id));
      setConfirmDeleteQhId('');
      setBanner({ kind: 'success', text: 'Quickhack deleted from Vault.' });
    } catch (err: unknown) {
      setBanner({ kind: 'error', text: err instanceof Error ? err.message : String(err) });
    }
  };

  // --- Flash Slots ---
  const handleUploadToSlot = async () => {
    const api = getCyberdeckApi();
    if (!api?.UploadCyberdeckSlot || !selectedQuickhack) return;
    setBanner(null);
    try {
      const payload: QuickhackItem = {
        ...selectedQuickhack,
        triggerMode: uploadTriggerMode,
        intervalSec: uploadTriggerMode === 'interval' ? Math.max(1, uploadIntervalSec) : 0,
        capture: displayedCapture || selectedQuickhack.capture || undefined,
      };
      const updated = await api.UploadCyberdeckSlot(uploadSlotNum, payload);
      setDeckStatus(updated);
      const modeDesc =
        uploadTriggerMode === 'interval'
          ? `interval every ${Math.max(1, uploadIntervalSec)}s`
          : uploadTriggerMode;
      setBanner({
        kind: 'success',
        text: `Loaded "${payload.name}" into Deck Flash Slot #${uploadSlotNum} (${modeDesc}) — active immediately without reflashing.`,
      });
    } catch (err: unknown) {
      setBanner({ kind: 'error', text: err instanceof Error ? err.message : String(err) });
    }
  };

  const handleTriggerSlot = async (slotNum: number, slotName?: string) => {
    const api = getCyberdeckApi();
    if (!api?.TriggerCyberdeckSlot) return;
    setBanner(null);
    try {
      await api.TriggerCyberdeckSlot(slotNum);
      setBanner({
        kind: 'success',
        text: `Triggered Deck Flash Slot #${slotNum}${slotName ? ` ("${slotName}")` : ''}.`,
      });
    } catch (err: unknown) {
      setBanner({ kind: 'error', text: err instanceof Error ? err.message : String(err) });
    }
  };

  const handleDeleteSlot = async (slotNum: number) => {
    const api = getCyberdeckApi();
    if (!api?.DeleteCyberdeckSlot) return;
    setBanner(null);
    try {
      const updated = await api.DeleteCyberdeckSlot(slotNum);
      setDeckStatus(updated);
      setBanner({ kind: 'success', text: `Cleared Deck Flash Slot #${slotNum}.` });
    } catch (err: unknown) {
      setBanner({ kind: 'error', text: err instanceof Error ? err.message : String(err) });
    }
  };

  // --- Pins & Code Export ---
  const handleApplyPinout = async () => {
    const api = getCyberdeckApi();
    if (!api?.ApplyCyberdeckPinout) return;
    setBanner(null);
    setPinAppliedMsg('');
    try {
      const updated = await api.ApplyCyberdeckPinout(pinDraft);
      setDeckStatus(updated);
      const ts = new Date().toLocaleTimeString();
      const msg = `Applied live to ${updated.boardId} flash at ${ts} — active immediately, no reflash needed.`;
      setPinAppliedMsg(msg);
      setBanner({ kind: 'success', text: msg });
    } catch (err: unknown) {
      setBanner({ kind: 'error', text: err instanceof Error ? err.message : String(err) });
    }
  };

  const handleSavePinProfile = async () => {
    const api = getCyberdeckApi();
    if (!api?.SaveDeckPinoutProfile || !newPinProfileName.trim()) return;
    try {
      const saved = await api.SaveDeckPinoutProfile({
        id: '',
        name: newPinProfileName.trim(),
        boardId: pinBoardId,
        pins: pinDraft,
      });
      setPinProfiles((prev) => [...prev.filter((p) => p.id !== saved.id), saved]);
      setNewPinProfileName('');
      setBanner({ kind: 'success', text: `Saved pinout profile "${saved.name}" to Vault.` });
    } catch (err: unknown) {
      setBanner({ kind: 'error', text: err instanceof Error ? err.message : String(err) });
    }
  };

  const activeCodeText = useMemo(() => {
    if (!codeBundle) return '';
    switch (codeFormat) {
      case 'arduino':
        return codeBundle.arduinoIno;
      case 'flipper':
        return codeBundle.flipperExport;
      case 'raw':
        return codeBundle.rawSummary;
      default:
        return codeBundle.bridgeJson;
    }
  }, [codeBundle, codeFormat]);

  const handleCopyCode = async () => {
    if (!activeCodeText) return;
    try {
      await navigator.clipboard.writeText(activeCodeText);
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 1500);
    } catch {
      setBanner({ kind: 'error', text: 'Clipboard write unavailable.' });
    }
  };

  const handleExportCodeFile = async () => {
    const api = getCyberdeckApi();
    if (!api?.ExportQuickhackCodeToFile || !activeCodeText) return;
    const baseName = (selectedQuickhack?.name || 'quickhack')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_|_$/g, '');
    const ext =
      codeFormat === 'arduino'
        ? '.ino'
        : codeFormat === 'flipper'
          ? codeBundle?.flipperExt || '.ir'
          : codeFormat === 'raw'
            ? '.txt'
            : '.json';
    try {
      const written = await api.ExportQuickhackCodeToFile(`${baseName}${ext}`, activeCodeText);
      if (written) setBanner({ kind: 'success', text: `Exported code to ${written}.` });
    } catch (err: unknown) {
      setBanner({ kind: 'error', text: err instanceof Error ? err.message : String(err) });
    }
  };

  const applyImportedResult = (res: SignalImportResult) => {
    const list = res.captures && res.captures.length > 0 ? res.captures : [res.primaryCapture];
    const ids = new Set(list.map((c) => c.id));
    setRecentCaptures((prev) => [...list, ...prev.filter((c) => !ids.has(c.id))].slice(0, 64));
    setActiveCapture(list[0]);
    if (list.length >= 2) {
      setCompareCaptureId(list[1].id);
    }
    setShowSubImport(false);
    setSubImportText('');
    setImportFileName('');
    setMainMode('analyze');
    setBanner({ kind: 'success', text: res.summary });
  };

  const handleImportSubSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const api = getCyberdeckApi();
    if (!subImportText.trim()) return;
    try {
      if (api?.ImportCyberdeckSignalFile) {
        const res = await api.ImportCyberdeckSignalFile(subImportText, {
          name: importFileName ? importFileName.replace(/\.[^.]+$/, '') : '',
          kind: importKind,
          frequencyMHz: importFreqMHz,
          modulation: importMod,
          channelIndex: -1,
          invert: importInvert,
          autoSplit: importAutoSplit,
          skipAutoCondition: !importAutoCondition,
        });
        applyImportedResult(res);
        return;
      }
      if (!api?.ImportFlipperSubFile) return;
      const imported = await api.ImportFlipperSubFile(subImportText);
      setRecentCaptures((prev) => [imported, ...prev.filter((c) => c.id !== imported.id)].slice(0, 64));
      setActiveCapture(imported);
      setShowSubImport(false);
      setSubImportText('');
      setMainMode('analyze');
      setBanner({ kind: 'success', text: `Imported ${imported.name} (${imported.pulseCount ?? 0} pulses).` });
    } catch (err: unknown) {
      setBanner({ kind: 'error', text: err instanceof Error ? err.message : String(err) });
    }
  };

  const handleSignalFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      setImportFileName(file.name);
      setSubImportText(text);
      const api = getCyberdeckApi();
      if (api?.ImportCyberdeckSignalFile) {
        const res = await api.ImportCyberdeckSignalFile(text, {
          name: file.name.replace(/\.[^.]+$/, ''),
          kind: importKind,
          frequencyMHz: importFreqMHz,
          modulation: importMod,
          channelIndex: -1,
          invert: importInvert,
          autoSplit: importAutoSplit,
          skipAutoCondition: !importAutoCondition,
        });
        applyImportedResult(res);
      }
    } catch (err: unknown) {
      setBanner({ kind: 'error', text: err instanceof Error ? err.message : String(err) });
    } finally {
      e.target.value = '';
    }
  };

  const handleLoadDemoSignal = async (preset: string) => {
    const api = getCyberdeckApi();
    if (!api?.LoadCyberdeckDemoSignal) return;
    try {
      const res = await api.LoadCyberdeckDemoSignal(preset);
      applyImportedResult(res);
    } catch (err: unknown) {
      setBanner({ kind: 'error', text: err instanceof Error ? err.message : String(err) });
    }
  };

  const handleIsolateFrame = async (frameIdx: number) => {
    const api = getCyberdeckApi();
    if (!api?.IsolateCyberdeckSignalFrame || !displayedCapture) return;
    try {
      const iso = await api.IsolateCyberdeckSignalFrame(
        displayedCapture,
        frameIdx,
        decodeLsbFirst,
        decodeInvertBits
      );
      setRecentCaptures((prev) => [iso, ...prev.filter((c) => c.id !== iso.id)].slice(0, 64));
      setActiveCapture(iso);
      setBanner({
        kind: 'success',
        text: `Isolated ${iso.name} (${iso.pulseCount ?? 0} pulses · ${iso.protocol || 'RAW'}).`,
      });
    } catch (err: unknown) {
      setBanner({ kind: 'error', text: err instanceof Error ? err.message : String(err) });
    }
  };

  const handleExtractAllUniqueFrames = async () => {
    const api = getCyberdeckApi();
    if (!api?.ExtractCyberdeckUniqueFrames || !displayedCapture) return;
    try {
      const extracted = await api.ExtractCyberdeckUniqueFrames(
        displayedCapture,
        decodeLsbFirst,
        decodeInvertBits
      );
      if (extracted && extracted.length > 0) {
        const ids = new Set(extracted.map((c) => c.id));
        setRecentCaptures((prev) => [...extracted, ...prev.filter((c) => !ids.has(c.id))].slice(0, 64));
        setActiveCapture(extracted[0]);
        if (extracted.length >= 2) {
          setCompareCaptureId(extracted[1].id);
        }
        setBanner({
          kind: 'success',
          text: `Extracted ${extracted.length} unique frame(s) into Recent Signals for Bit Diff & replay.`,
        });
      }
    } catch (err: unknown) {
      setBanner({ kind: 'error', text: err instanceof Error ? err.message : String(err) });
    }
  };

  const handleListKeyDown = (e: React.KeyboardEvent) => {
    if (filteredQuickhacks.length === 0) return;
    const idx = filteredQuickhacks.findIndex((q) => q.id === selectedQuickhack?.id);
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedId(filteredQuickhacks[(idx + 1) % filteredQuickhacks.length].id);
      setEditingDraft(null);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedId(filteredQuickhacks[(idx - 1 + filteredQuickhacks.length) % filteredQuickhacks.length].id);
      setEditingDraft(null);
    }
  };

  const occupiedSlots = (deckStatus.slots || []).filter((s) => s.occupied).length;
  const activeBoardSpec = boards.find((b) => b.id === pinBoardId);
  const hasBlockingPinError = pinIssues.some((i) => i.severity === 'error');
  const pinsDirty = useMemo(() => {
    if (!deckStatus.connected || !deckStatus.pins) return false;
    return Object.keys(pinDraft).some((role) => pinDraft[role] !== deckStatus.pins?.[role]);
  }, [deckStatus.connected, deckStatus.pins, pinDraft]);

  const activeScenarioDef = getDiscoverScenario(discoverScenario);
  const analyzeTxPins = useMemo(() => {
    if (!displayedCapture) return [];
    return displayedCapture.kind === 'subghz'
      ? ['cc1101_cs', 'cc1101_gdo0', 'spi_sck', 'spi_mosi', 'spi_miso']
      : ['ir_tx'];
  }, [displayedCapture]);

  const highlightedPins = new Set(
    mainMode === 'quickhacks'
      ? selectedQuickhack?.requiredPins || []
      : mainMode === 'analyze' && displayedCapture
        ? analyzeTxPins
        : activeScenarioDef.requiredPins
  );

  const txButtonLabel = useMemo(() => {
    if (!displayedCapture) return 'EXECUTE / REPLAY';
    if (displayedCapture.kind === 'subghz') {
      const f = displayedCapture.frequencyMHz || 433.92;
      const m = displayedCapture.modulation || 'OOK';
      return `TX VIA CC1101 (${f} MHZ ${m})`;
    }
    const pin = pinDraft.ir_tx ?? deckStatus.pins?.ir_tx ?? 4;
    const khz = Math.round((displayedCapture.carrierHz || 38000) / 1000);
    return `TX VIA IR_TX (GPIO ${pin} · ${khz} KHZ)`;
  }, [displayedCapture, pinDraft.ir_tx, deckStatus.pins?.ir_tx]);

  const renderColoredBitStrip = (bits: string, mask: string) => {
    const elements: React.ReactNode[] = [];
    for (let i = 0; i < bits.length; i++) {
      if (i > 0 && i % 4 === 0) {
        elements.push(
          <span key={`sp-${i}`} className="cyberdeck-bit-gap">
            {i % 8 === 0 ? '  ' : ' '}
          </span>
        );
      }
      const changed = i < mask.length && mask[i] === '^';
      elements.push(
        <span
          key={`b-${i}`}
          className={changed ? 'cyberdeck-bit-changed' : 'cyberdeck-bit-static'}
          title={`Bit ${i}${changed ? ' (CHANGED)' : ' (STATIC)'}`}
        >
          {bits[i]}
        </span>
      );
    }
    return <span className="cyberdeck-bit-strip">{elements}</span>;
  };

  const renderUniversalImportPanel = () => (
    <form className="cyberdeck-import-card" onSubmit={(e) => void handleImportSubSubmit(e)}>
      <div className="cyberdeck-import-row">
        <label className="cyber-hud-btn btn-sm btn-primary cyberdeck-file-label">
          <CyberIcon name="upload" size={12} /> CHOOSE FILE (.CSV / .SUB)
          <input
            type="file"
            accept=".csv,.sub,.txt"
            style={{ display: 'none' }}
            onChange={(e) => void handleSignalFileUpload(e)}
          />
        </label>
        <select
          className="cyber-hud-select"
          aria-label="Import Signal Carrier"
          value={importKind}
          onChange={(e) => setImportKind(e.target.value as 'subghz' | 'ir')}
        >
          <option value="subghz">Sub-GHz (CC1101)</option>
          <option value="ir">IR (38 kHz)</option>
        </select>
        {importKind === 'subghz' && (
          <>
            <input
              type="number"
              step="0.01"
              min="300"
              max="928"
              className="cyber-hud-input sdr-freq-input"
              aria-label="Import Frequency MHz"
              value={importFreqMHz}
              onChange={(e) => setImportFreqMHz(Number(e.target.value))}
            />
            <select
              className="cyber-hud-select"
              aria-label="Import Modulation"
              value={importMod}
              onChange={(e) => setImportMod(e.target.value as 'OOK' | '2-FSK')}
            >
              <option value="OOK">OOK</option>
              <option value="2-FSK">2-FSK</option>
            </select>
          </>
        )}
        <label className="cyberdeck-flash-checkbox" style={{ paddingBottom: 0 }}>
          <input
            type="checkbox"
            checked={importAutoSplit}
            onChange={(e) => setImportAutoSplit(e.target.checked)}
          />
          <span>Auto-split bursts</span>
        </label>
        <label className="cyberdeck-flash-checkbox" style={{ paddingBottom: 0 }}>
          <input
            type="checkbox"
            checked={importAutoCondition}
            onChange={(e) => setImportAutoCondition(e.target.checked)}
          />
          <span>Auto-detect polarity &amp; IR carrier</span>
        </label>
        <label className="cyberdeck-flash-checkbox" style={{ paddingBottom: 0 }}>
          <input
            type="checkbox"
            checked={importInvert}
            onChange={(e) => setImportInvert(e.target.checked)}
          />
          <span>Force Invert</span>
        </label>
      </div>
      <div className="cyberdeck-inline-form">
        <textarea
          className="cyber-textarea"
          rows={3}
          placeholder="Paste Saleae CSV (Time [s],Channel 0), PulseView CSV, Flipper .sub, or signed us timings (+400 -1200 ...)"
          value={subImportText}
          onChange={(e) => setSubImportText(e.target.value)}
        />
        <button type="submit" className="cyber-hud-btn btn-sm btn-primary">
          IMPORT
        </button>
        <button
          type="button"
          className="cyber-hud-btn btn-sm btn-cancel"
          onClick={() => setShowSubImport(false)}
        >
          CANCEL
        </button>
      </div>
    </form>
  );

  // Reusable Flash Slots Section (used in Quickhacks -> Slots tab and Forge)
  const renderFlashSlotsPanel = () => (
    <div className="cyber-hud-card cyberdeck-subcard">
      <div className="cyberdeck-subcard-title">
        <CyberIcon name="upload" size={12} /> ONBOARD FLASH SLOTS (STANDALONE DECK MEMORY)
      </div>
      <div className="cyberdeck-slot-upload-row">
        <select
          className="cyber-hud-select"
          aria-label="Target Flash Slot"
          value={uploadSlotNum}
          onChange={(e) => setUploadSlotNum(Number(e.target.value))}
          disabled={!deckStatus.connected}
        >
          {Array.from({ length: Math.max(1, deckStatus.slotCapacity || 8) }, (_, idx) => idx + 1).map((s) => (
            <option key={s} value={s}>
              Slot #{s}
            </option>
          ))}
        </select>
        <select
          className="cyber-hud-select"
          aria-label="Trigger Mode"
          value={uploadTriggerMode}
          onChange={(e) => setUploadTriggerMode(e.target.value)}
        >
          <option value="button">Trigger: Button</option>
          <option value="boot">Trigger: On Boot</option>
          <option value="interval">Trigger: Interval (Timer)</option>
          <option value="manual">Trigger: Manual Only</option>
        </select>
        {uploadTriggerMode === 'interval' && (
          <label className="cyberdeck-labeled-field">
            <span>Every (s)</span>
            <input
              type="number"
              min={1}
              max={86400}
              className="cyber-hud-input pin-input"
              aria-label="Interval Seconds"
              value={uploadIntervalSec}
              onChange={(e) => setUploadIntervalSec(Number(e.target.value))}
            />
          </label>
        )}
        <button
          type="button"
          className="cyber-hud-btn btn-sm btn-primary"
          disabled={!deckStatus.connected || !selectedQuickhack}
          onClick={() => void handleUploadToSlot()}
        >
          <CyberIcon name="upload" size={12} /> LOAD
        </button>
      </div>
      <div className="cyberdeck-muted-note">
        Standalone BOOT button: single-click fires active slot, double-click cycles occupied slots 1-8. Changes persist immediately in board flash without reflashing.
      </div>
      <div className="cyberdeck-slot-strip">
        {(deckStatus.slots || []).slice(0, 8).map((slot) => (
          <div
            key={slot.slot}
            className={`cyberdeck-slot-chip ${slot.occupied ? 'occupied' : ''}`}
            title={
              slot.occupied
                ? `${slot.name} (${slot.triggerMode}${slot.intervalSec ? ` ${slot.intervalSec}s` : ''})`
                : `Slot #${slot.slot} empty`
            }
          >
            <span className="slot-idx">S{slot.slot}</span>
            <span className="slot-name">
              {slot.occupied
                ? `${slot.name} [${slot.triggerMode === 'interval' ? `${slot.intervalSec || 30}s` : slot.triggerMode || 'btn'}]`
                : 'EMPTY'}
            </span>
            {slot.occupied && (
              <span className="cyberdeck-slot-actions">
                <button
                  type="button"
                  className="cyber-hud-btn btn-sm"
                  onClick={() => void handleTriggerSlot(slot.slot, slot.name)}
                  title={`Trigger Slot #${slot.slot}`}
                  aria-label={`Trigger Slot ${slot.slot}`}
                >
                  <CyberIcon name="play" size={10} />
                </button>
                <button
                  type="button"
                  className="cyber-hud-btn btn-sm btn-danger"
                  onClick={() => void handleDeleteSlot(slot.slot)}
                  title={`Clear Slot #${slot.slot}`}
                  aria-label={`Delete Slot ${slot.slot}`}
                >
                  <CyberIcon name="trash" size={10} />
                </button>
              </span>
            )}
          </div>
        ))}
      </div>
    </div>
  );

  // Reusable Pins Configurator (used in Co-Pilot Drawer)
  const renderPinsPanel = () => (
    <div className="cyberdeck-pins-panel">
      <div className="cyber-field-group">
        <label className="cyber-label" htmlFor="cyberdeck-board-select">
          TARGET BOARD
        </label>
        <select
          id="cyberdeck-board-select"
          className="cyber-hud-select"
          value={pinBoardId}
          onChange={(e) => {
            const nextId = e.target.value;
            setPinBoardId(nextId);
            const spec = boards.find((b) => b.id === nextId);
            if (spec) {
              setPinDraft({ ...spec.defaultPins });
              setPinAppliedMsg('');
            }
          }}
        >
          {boards.map((b) => (
            <option key={b.id} value={b.id}>
              {b.name} ({b.logicVoltage})
            </option>
          ))}
        </select>
      </div>

      {activeBoardSpec && (
        <div className="cyberdeck-board-specs-note">
          <span>{activeBoardSpec.architecture}</span>
          <span>{activeBoardSpec.flashSummary}</span>
          <span>Flash: {activeBoardSpec.flashNotes}</span>
        </div>
      )}

      <div className="cyberdeck-pin-grid">
        {Object.keys(pinDraft)
          .sort()
          .map((role) => (
            <label
              key={role}
              className={`cyberdeck-pin-row ${highlightedPins.has(role) ? 'pin-highlighted' : ''}`}
            >
              <span className="pin-role">{role.toUpperCase()}</span>
              <input
                type="number"
                className="cyber-hud-input pin-input"
                value={pinDraft[role]}
                onChange={(e) =>
                  setPinDraft((prev) => ({
                    ...prev,
                    [role]: Number(e.target.value),
                  }))
                }
              />
            </label>
          ))}
      </div>

      {pinIssues.length > 0 && (
        <div className="cyberdeck-pin-issues">
          {pinIssues.map((iss, idx) => (
            <div key={`${iss.role}-${iss.pin}-${idx}`} className={`cyberdeck-pin-issue sev-${iss.severity}`}>
              <CyberIcon name="warning" size={12} />
              <span>{iss.message}</span>
            </div>
          ))}
        </div>
      )}

      <div className="cyberdeck-pin-actions">
        <button
          type="button"
          className="cyber-hud-btn btn-sm"
          onClick={() => {
            if (activeBoardSpec) {
              setPinDraft({ ...activeBoardSpec.defaultPins });
              setPinAppliedMsg('');
            }
          }}
        >
          RESET DEFAULTS
        </button>
        {pinsDirty && <span className="cyberdeck-pin-dirty-badge">UNAPPLIED CHANGES</span>}
        <button
          type="button"
          className="cyber-hud-btn btn-sm btn-primary"
          disabled={!deckStatus.connected || hasBlockingPinError}
          onClick={() => void handleApplyPinout()}
        >
          <CyberIcon name="check" size={12} /> APPLY TO DECK
        </button>
      </div>

      {pinAppliedMsg && (
        <div className="cyberdeck-pin-applied-note" role="status">
          <CyberIcon name="check" size={12} />
          <span>{pinAppliedMsg}</span>
        </div>
      )}

      <div className="cyberdeck-pin-profile-save">
        <input
          type="text"
          className="cyber-hud-input"
          placeholder="Save preset name..."
          value={newPinProfileName}
          onChange={(e) => setNewPinProfileName(e.target.value)}
        />
        <button
          type="button"
          className="cyber-hud-btn btn-sm"
          disabled={!newPinProfileName.trim() || hasBlockingPinError}
          onClick={() => void handleSavePinProfile()}
        >
          <CyberIcon name="save" size={12} /> SAVE
        </button>
      </div>

      {pinProfiles.length > 0 && (
        <div className="cyberdeck-saved-profiles">
          {pinProfiles.map((prof) => (
            <button
              key={prof.id}
              type="button"
              className="cyber-pill-btn"
              onClick={() => {
                setPinBoardId(prof.boardId);
                setPinDraft({ ...prof.pins });
              }}
            >
              {prof.name} ({prof.boardId})
            </button>
          ))}
        </div>
      )}
    </div>
  );

  // Collapsible Context-Sensitive Right Co-Pilot Drawer (Discover / Analyze / Forge)
  const renderCopilotDrawer = () => {
    const isAnalyzeSignalMode = mainMode === 'analyze' && Boolean(displayedCapture);
    const sigIsSubGhz = displayedCapture?.kind === 'subghz';
    const copilotTitle = isAnalyzeSignalMode
      ? sigIsSubGhz
        ? 'ANALYZE & SUB-GHZ TX TARGET'
        : 'ANALYZE & IR TX TARGET'
      : activeScenarioDef.label;
    const copilotBadge = isAnalyzeSignalMode
      ? `${(displayedCapture?.protocol || 'RAW').toUpperCase()} · ${(displayedCapture?.kind || 'ir').toUpperCase()}`
      : activeScenarioDef.badge;
    const copilotHardware = isAnalyzeSignalMode
      ? sigIsSubGhz
        ? 'ESP32 / ESP8266 + CC1101 SPI'
        : 'ESP32 / ESP32-C6 / ESP8266 + 940 nm IR LED'
      : activeScenarioDef.recommendedBoards;
    const copilotWiring = isAnalyzeSignalMode
      ? sigIsSubGhz
        ? [
            `CC1101 GDO0 (TX Data) -> GPIO ${pinDraft.cc1101_gdo0 ?? 2}`,
            `CC1101 CSN -> GPIO ${pinDraft.cc1101_cs ?? 5} · SCK ${pinDraft.spi_sck ?? 18} · MOSI ${pinDraft.spi_mosi ?? 23}`,
            `Target Carrier: ${displayedCapture?.frequencyMHz || 433.92} MHz (${displayedCapture?.modulation || 'OOK'})`,
          ]
        : [
            `940 nm IR LED (+ 100-220 ohm / NPN transistor) -> IR_TX GPIO ${pinDraft.ir_tx ?? 4}`,
            `Carrier Modulation: ${Math.round((displayedCapture?.carrierHz || 38000) / 1000)} kHz`,
            'Pressing TX sends this exact signal via ir.tx — switch carrier in 2 ANALYZE to send via CC1101 instead',
          ]
      : activeScenarioDef.buildWiring(pinDraft, pinBoardId, subGhzFreqMHz);
    const copilotCmdJson = isAnalyzeSignalMode && displayedCapture
      ? JSON.stringify(
          sigIsSubGhz
            ? {
                id: 1,
                cmd: 'subghz.tx',
                freq_mhz: displayedCapture.frequencyMHz || 433.92,
                modulation: displayedCapture.modulation || 'OOK',
                raw_us: (displayedCapture.rawTimingsUs || []).slice(0, 16),
              }
            : {
                id: 1,
                cmd: 'ir.tx',
                carrier_hz: displayedCapture.carrierHz || 38000,
                protocol: displayedCapture.protocol || 'RAW',
                raw_us: (displayedCapture.rawTimingsUs || []).slice(0, 16),
              },
          null,
          2
        )
      : activeScenarioDef.buildWireJson(pinDraft, subGhzFreqMHz, subGhzModulation);
    const copilotPinCount = isAnalyzeSignalMode ? analyzeTxPins.length : activeScenarioDef.requiredPins.length;

    return (
    <aside className="cyberdeck-panel cyberdeck-copilot" aria-label="Context Field Guide and Pins">
      <div className="cyberdeck-inspector-tabs" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={copilotTab === 'guide'}
          className={`cyber-tab-btn ${copilotTab === 'guide' ? 'active' : ''}`}
          onClick={() => setCopilotTab('guide')}
        >
          FIELD GUIDE
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={copilotTab === 'wire'}
          className={`cyber-tab-btn ${copilotTab === 'wire' ? 'active' : ''}`}
          onClick={() => setCopilotTab('wire')}
        >
          CMD JSON
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={copilotTab === 'pins'}
          className={`cyber-tab-btn ${copilotTab === 'pins' ? 'active' : ''}`}
          onClick={() => setCopilotTab('pins')}
        >
          PINS
        </button>
      </div>

      <div className="cyberdeck-inspector-body">
        {copilotTab === 'guide' && (
          <div className="cyberdeck-briefing">
            <div className="cyberdeck-briefing-head">
              <h3 className="cyberdeck-briefing-title">{copilotTitle}</h3>
              <span className="cyberdeck-type-badge">{copilotBadge}</span>
            </div>

            <div className="cyberdeck-spec-table">
              <div className="spec-row">
                <span className="spec-key">Hardware</span>
                <span className="spec-val">{copilotHardware}</span>
              </div>
              <div className="spec-row">
                <span className="spec-key">Active Board</span>
                <span className="spec-val">
                  {deckStatus.connected ? (deckStatus.boardId || 'DECK').toUpperCase() : 'NOT CONNECTED'}
                </span>
              </div>
            </div>

            <div className="cyberdeck-explain-box">
              <div className="cyberdeck-section-kicker">
                {isAnalyzeSignalMode ? 'TX OUTPUT WIRING (ACTIVE SIGNAL)' : 'WIRING (YOUR ACTIVE PINS)'}
              </div>
              <ul className="cyberdeck-guide-list">
                {copilotWiring.map((line, i) => (
                  <li key={i}>{line}</li>
                ))}
              </ul>
            </div>

            {!isAnalyzeSignalMode && (
              <>
                <div className="dialog-warning-banner cyberdeck-setup-box">
                  <div className="cyberdeck-section-kicker">
                    <CyberIcon name="warning" size={12} /> SAFETY &amp; HARDWARE NOTE
                  </div>
                  <p>{activeScenarioDef.safetyWarning}</p>
                </div>

                <div className="cyberdeck-explain-box">
                  <div className="cyberdeck-section-kicker">WHAT TO EXPECT</div>
                  <ul className="cyberdeck-guide-list">
                    {activeScenarioDef.whatToExpect.map((line, i) => (
                      <li key={i}>{line}</li>
                    ))}
                  </ul>
                </div>

                <div className="cyberdeck-explain-box">
                  <div className="cyberdeck-section-kicker">NEXT STEP</div>
                  <p>{activeScenarioDef.nextStep}</p>
                </div>
              </>
            )}

            {isAnalyzeSignalMode && (
              <div className="cyberdeck-explain-box">
                <div className="cyberdeck-section-kicker">ANALYSIS WORKFLOW</div>
                <ul className="cyberdeck-guide-list">
                  <li>Drag across the pulse wave to select T1..T2 and press CROP RANGE to isolate one burst.</li>
                  <li>Use INVERT POLARITY if captured from an active-low sensor, or DEMOD 38 KHZ for raw IR LED taps.</li>
                  <li>Use APPLY CARRIER to retarget the pulses between IR 38 kHz and CC1101 Sub-GHz before transmitting.</li>
                </ul>
              </div>
            )}

            {copilotPinCount > 0 && (
              <button
                type="button"
                className="cyber-hud-btn btn-sm"
                onClick={() => setCopilotTab('pins')}
              >
                <CyberIcon name="gear" size={12} /> CONFIGURE PINS ({copilotPinCount})
              </button>
            )}
          </div>
        )}

        {copilotTab === 'wire' && (
          <div className="cyberdeck-code-panel">
            <div className="cyberdeck-section-kicker">DA-BRIDGE COMMAND JSON</div>
            <pre className="cyberdeck-code-block">{copilotCmdJson}</pre>
            <div className="cyberdeck-muted-note">
              Sent over USB-Serial (115200 8N1 NDJSON) to the connected board or Remote Daemon.
            </div>
          </div>
        )}

        {copilotTab === 'pins' && renderPinsPanel()}
      </div>
    </aside>
    );
  };

  return (
    <div className="cyberdeck-workspace" role="region" aria-label="Cyberdeck Signal and Hardware Ops">
      {/* Top Tactical HUD Header */}
      <div className="cyber-totp-hud-header cyberdeck-header">
        <div className="cyber-hud-title-block">
          <div className="cyber-hud-tag-line">
            <span className="cyber-hazard-stripes">///</span>
            <span className="cyber-hud-tag">DECK-SIG</span>
            <span className="cyber-hud-delim">//</span>
            <span className="cyber-hud-subtag">HARDWARE &amp; SIGNAL OPS</span>
          </div>
          <h2 className="cyber-hud-title">CYBERDECK</h2>
          <div className="cyber-telemetry-strip">
            <span className={`cyber-telemetry-chip ${deckStatus.connected ? 'chip-green' : 'chip-amber'}`}>
              <span className={`status-led led-sm ${deckStatus.connected ? 'led-active' : 'led-offline'}`} />
              {deckStatus.connected
                ? `${(deckStatus.boardId || 'DECK').toUpperCase()} · ${deckStatus.port}`
                : 'NO DECK CONNECTED'}
            </span>
            <span className="cyber-telemetry-chip chip-cyan">
              SLOTS: <strong>{occupiedSlots}/{deckStatus.slotCapacity || 0}</strong>
            </span>
            <span className="cyber-telemetry-chip chip-cyan">
              SIGNALS: <strong>{recentCaptures.length}</strong>
            </span>
            {deckStatus.captureActive && (
              <span className="cyber-telemetry-chip chip-amber">
                <span className="status-led led-sm led-warn led-pulse" />
                ARMED: {(deckStatus.captureKind || 'IR').toUpperCase()}
              </span>
            )}
          </div>
        </div>

        <div className="cyberdeck-connect-bar">
          {!deckStatus.connected ? (
            <>
              <select
                className="cyber-hud-select cyberdeck-port-select"
                aria-label="Hardware Serial Port"
                value={selectedPort}
                onChange={(e) => setSelectedPort(e.target.value)}
              >
                <option value="">Select Serial Port...</option>
                {serialPorts.map((p) => (
                  <option key={p.port} value={p.port}>
                    {p.port} — {p.description || p.deviceType}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="cyber-hud-btn btn-sm"
                onClick={() => void handleRefreshPorts()}
                title="Refresh serial ports"
              >
                <CyberIcon name="refresh" size={12} />
              </button>
              <button
                type="button"
                className="cyber-hud-btn btn-sm btn-primary"
                disabled={busy || !selectedPort}
                onClick={() => void handleConnectSerial()}
              >
                <CyberIcon name="serial" size={12} /> CONNECT
              </button>
              <select
                className="cyber-hud-select cyberdeck-sim-select"
                aria-label="Simulator Board"
                value={selectedSimBoard}
                onChange={(e) => setSelectedSimBoard(e.target.value)}
              >
                {boards.map((b) => (
                  <option key={b.id} value={b.id}>
                    SIM: {b.id.toUpperCase()}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="cyber-hud-btn btn-sm"
                disabled={busy}
                onClick={() => void handleConnectSimulator()}
                title="Connect simulated DA-Deck board for offline workflow testing"
              >
                <CyberIcon name="radar" size={12} /> SIMULATE
              </button>
            </>
          ) : (
            <>
              {deckStatus.simulated && (
                <select
                  className="cyber-hud-select cyberdeck-sim-select"
                  aria-label="Switch Simulator Board"
                  value={deckStatus.boardId || selectedSimBoard}
                  onChange={(e) => void handleConnectSimulator(e.target.value)}
                  title="Switch simulated hardware board (ESP32, ESP32-C6 for Zigbee, Pico for Logic/HID)"
                >
                  {boards.map((b) => (
                    <option key={b.id} value={b.id}>
                      SIM: {b.id.toUpperCase()}
                    </option>
                  ))}
                </select>
              )}
              <button
                type="button"
                className="cyber-hud-btn btn-sm btn-danger"
                disabled={busy}
                onClick={() => void handleDisconnect()}
              >
                <CyberIcon name="stop" size={12} /> DISCONNECT DECK
              </button>
            </>
          )}
          <button
            type="button"
            className="cyber-hud-btn btn-sm"
            onClick={() => setShowFlashModal(true)}
            title="Flash DA-Deck or custom firmware (.bin / .uf2)"
          >
            <CyberIcon name="upload" size={12} /> FLASH
          </button>
          {mainMode !== 'quickhacks' && (
            <button
              type="button"
              className={`cyber-hud-btn btn-sm ${showCopilot ? 'btn-primary' : ''}`}
              onClick={() => setShowCopilot((prev) => !prev)}
              title="Toggle Field Guide, Wire Preview & Pinout drawer"
            >
              <CyberIcon name="note" size={12} /> {showCopilot ? 'HIDE GUIDE' : 'GUIDE / PINS'}
            </button>
          )}
        </div>
      </div>

      {/* Primary 4-Stage Pipeline Bar */}
      <div className="cyberdeck-stage-bar" role="tablist" aria-label="Cyberdeck Primary Workflow">
        <button
          type="button"
          role="tab"
          aria-selected={mainMode === 'quickhacks'}
          className={`cyber-tab-btn ${mainMode === 'quickhacks' ? 'active' : ''}`}
          onClick={() => setMainMode('quickhacks')}
        >
          <CyberIcon name="bolt" size={12} /> QUICKHACKS &amp; SLOTS
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mainMode === 'discover'}
          className={`cyber-tab-btn ${mainMode === 'discover' ? 'active' : ''}`}
          onClick={() => setMainMode('discover')}
        >
          <CyberIcon name="radar" size={12} /> 1 · DISCOVER
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mainMode === 'analyze'}
          className={`cyber-tab-btn ${mainMode === 'analyze' ? 'active' : ''}`}
          onClick={() => setMainMode('analyze')}
        >
          <CyberIcon name="wave" size={12} /> 2 · ANALYZE
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mainMode === 'forge'}
          className={`cyber-tab-btn ${mainMode === 'forge' ? 'active' : ''}`}
          onClick={() => setMainMode('forge')}
        >
          <CyberIcon name="terminal" size={12} /> 3 · FORGE
        </button>
      </div>

      {banner && (
        <div
          className={`cyberdeck-toast-overlay cyber-banner ${banner.kind === 'error' ? 'cyber-banner-error' : 'cyber-banner-success'}`}
          role="status"
        >
          <span>{banner.text}</span>
          <button
            type="button"
            className="cyber-hud-btn btn-sm"
            onClick={() => setBanner(null)}
            aria-label="Dismiss notification"
          >
            <CyberIcon name="close" size={12} />
          </button>
        </div>
      )}

      {/* ==================== MODE A: QUICKHACKS & SLOTS (2-COLUMN DECK) ==================== */}
      {mainMode === 'quickhacks' && (
        <div className="cyberdeck-2col-deck">
          {/* LEFT: QUICKHACKS & SIGNAL LIBRARY */}
          <section
            className="cyberdeck-panel cyberdeck-library"
            aria-label="Quickhacks and Signal Library"
            onKeyDown={handleListKeyDown}
          >
            <div className="cyberdeck-panel-header">
              <div className="cyberdeck-subtab-row">
                <button
                  type="button"
                  className={`cyber-pill-btn ${leftTab === 'quickhacks' ? 'active' : ''}`}
                  onClick={() => setLeftTab('quickhacks')}
                >
                  QUICKHACKS ({quickhacks.length})
                </button>
                <button
                  type="button"
                  className={`cyber-pill-btn ${leftTab === 'signals' ? 'active' : ''}`}
                  onClick={() => setLeftTab('signals')}
                >
                  SIGNALS ({recentCaptures.length})
                </button>
              </div>
              <button
                type="button"
                className="cyber-hud-btn btn-sm btn-primary"
                onClick={() => setEditingDraft(emptyDraftForm('ir', false))}
                title="Create a new custom Quickhack with full description, wiring & parameters"
              >
                <CyberIcon name="plus" size={11} /> NEW
              </button>
            </div>

            {leftTab === 'quickhacks' ? (
              <>
                <div className="cyberdeck-library-controls">
                  <div className="cyber-search-reticle">
                    <span className="search-prefix">&gt;</span>
                    <input
                      type="text"
                      className="cyber-search-input"
                      placeholder="Filter quickhacks..."
                      aria-label="Filter quickhacks"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                    />
                  </div>
                  <div className="cyberdeck-filter-pills">
                    {(
                      [
                        { id: 'all', label: 'ALL' },
                        { id: 'custom', label: 'MY VAULT' },
                        { id: 'builtin', label: 'STARTERS' },
                      ] as const
                    ).map((src) => (
                      <button
                        key={src.id}
                        type="button"
                        className={`cyber-pill-btn ${sourceFilter === src.id ? 'active' : ''}`}
                        onClick={() => setSourceFilter(src.id)}
                      >
                        {src.label}
                      </button>
                    ))}
                  </div>
                  <div className="cyberdeck-filter-pills">
                    {SIGNAL_KIND_FILTERS.map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        className={`cyber-pill-btn ${kindFilter === f.id ? 'active' : ''}`}
                        onClick={() => setKindFilter(f.id)}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="cyberdeck-qh-list" role="listbox" aria-label="Quickhack List">
                  {filteredQuickhacks.length === 0 ? (
                    <div className="cyber-empty-state">
                      <div className="cyber-empty-icon">
                        <CyberIcon name="radar" size={28} />
                      </div>
                      <div className="cyber-empty-title">NO MATCHING QUICKHACKS</div>
                      <div className="cyber-empty-desc">
                        Adjust filters, click + NEW, or capture a signal in 1 · DISCOVER.
                      </div>
                    </div>
                  ) : (
                    filteredQuickhacks.map((qh) => {
                      const isSelected = selectedQuickhack?.id === qh.id;
                      const st = getQuickhackStatus(qh);
                      return (
                        <div
                          key={qh.id}
                          role="option"
                          aria-selected={isSelected}
                          tabIndex={0}
                          className={`cyberdeck-qh-card ${isSelected ? 'is-selected' : ''}`}
                          onClick={() => {
                            setSelectedId(qh.id);
                            setEditingDraft(null);
                            setConfirmDeleteQhId('');
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              setSelectedId(qh.id);
                              setEditingDraft(null);
                            }
                          }}
                        >
                          <div className="cyberdeck-qh-card-main">
                            <div className="cyberdeck-qh-name">{qh.name}</div>
                            <div className="cyberdeck-qh-meta-row">
                              <span className="cyberdeck-qh-status">
                                <span className={`status-led led-sm ${st.led}`} />
                                {st.label}
                              </span>
                              <span className="cyberdeck-qh-cat">
                                {qh.builtIn ? 'STARTER' : 'CUSTOM'} · {qh.category}
                              </span>
                            </div>
                          </div>
                          <div className="cyberdeck-qh-card-right">
                            <span className="cyberdeck-qh-slot-tag">
                              {qh.deckSlot ? `S${qh.deckSlot}` : qh.activeTx ? 'TX' : 'RX'}
                            </span>
                            {!qh.builtIn && (
                              <button
                                type="button"
                                className="cyber-hud-btn btn-sm btn-danger"
                                title="Delete quickhack"
                                aria-label={`Delete ${qh.name}`}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  if (confirmDeleteQhId === qh.id) {
                                    void handleDeleteQuickhack(qh.id);
                                  } else {
                                    setConfirmDeleteQhId(qh.id);
                                  }
                                }}
                              >
                                <CyberIcon name={confirmDeleteQhId === qh.id ? 'check' : 'trash'} size={10} />
                              </button>
                            )}
                            <span className="cyberdeck-qh-icon-box">
                              <CyberIcon name={kindToIcon(qh.kind)} size={15} />
                            </span>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </>
            ) : (
              <div className="cyberdeck-qh-list" aria-label="Signal Library">
                {recentCaptures.length === 0 ? (
                  <div className="cyber-empty-state">
                    <div className="cyber-empty-title">SIGNAL LIBRARY EMPTY</div>
                    <div className="cyber-empty-desc">
                      Capture IR, Sub-GHz, SDR OOK, or import a .sub file in 1 · DISCOVER.
                    </div>
                  </div>
                ) : (
                  recentCaptures.map((cap) => (
                    <div
                      key={cap.id}
                      className={`cyberdeck-qh-card ${activeCapture?.id === cap.id ? 'is-selected' : ''}`}
                      onClick={() => setActiveCapture(cap)}
                    >
                      <div className="cyberdeck-qh-card-main">
                        <div className="cyberdeck-qh-name">{cap.name}</div>
                        <div className="cyberdeck-qh-meta-row">
                          <span className="cyberdeck-qh-cat">
                            {cap.protocol || 'RAW'} · {cap.pulseCount ?? 0}p · {cap.durationMs ?? 0} ms
                          </span>
                        </div>
                      </div>
                      <div className="cyberdeck-qh-card-right">
                        <button
                          type="button"
                          className="cyber-hud-btn btn-sm"
                          title="Inspect in 2 · ANALYZE"
                          onClick={(e) => {
                            e.stopPropagation();
                            setActiveCapture(cap);
                            setMainMode('analyze');
                          }}
                        >
                          ANALYZE
                        </button>
                        <button
                          type="button"
                          className="cyber-hud-btn btn-sm btn-primary"
                          title="Save as Quickhack"
                          onClick={(e) => {
                            e.stopPropagation();
                            openSaveCaptureAsQuickhack(cap);
                          }}
                        >
                          <CyberIcon name="save" size={10} />
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            )}
          </section>

          {/* RIGHT: WIDE KIROSHI INSPECTOR / EDITOR / FLASH SLOTS */}
          <section className="cyberdeck-panel cyberdeck-deck-detail" aria-label="Quickhack Inspector">
            {editingDraft ? (
              <form className="cyberdeck-editor-form" onSubmit={(e) => void handleSaveDraftQuickhack(e)}>
                <div className="cyberdeck-panel-header">
                  <span className="cyberdeck-panel-title">
                    <CyberIcon name="edit" size={13} />{' '}
                    {editingDraft.id ? 'EDIT QUICKHACK' : 'NEW CUSTOM QUICKHACK'}
                  </span>
                  <button
                    type="button"
                    className="cyber-hud-btn btn-sm btn-cancel"
                    onClick={() => setEditingDraft(null)}
                  >
                    CANCEL
                  </button>
                </div>

                <div className="cyberdeck-editor-body">
                  <div className="cyberdeck-editor-grid">
                    <label className="cyber-field-group">
                      <span className="cyber-label">NAME *</span>
                      <input
                        type="text"
                        className="cyber-hud-input"
                        aria-label="Quickhack Name"
                        placeholder="e.g. SUB-GHZ: GATE 868 CH1"
                        value={editingDraft.name}
                        onChange={(e) => setEditingDraft({ ...editingDraft, name: e.target.value })}
                        required
                      />
                    </label>
                    <label className="cyber-field-group">
                      <span className="cyber-label">SIGNAL KIND</span>
                      <select
                        className="cyber-hud-select"
                        aria-label="Quickhack Kind"
                        value={editingDraft.kind}
                        onChange={(e) => setEditingDraft({ ...editingDraft, kind: e.target.value as SignalKind })}
                      >
                        <option value="ir">IR (38 kHz)</option>
                        <option value="subghz">SUB-GHZ (CC1101)</option>
                        <option value="rfid">RFID (125 kHz)</option>
                        <option value="nfc">NFC (13.56 MHz)</option>
                        <option value="ble">BLE GATT</option>
                        <option value="wifi">WI-FI</option>
                        <option value="logic">LOGIC</option>
                        <option value="bus">BUS (I2C/SPI)</option>
                        <option value="hid">USB-HID (DuckyScript)</option>
                        <option value="zigbee">802.15.4 / ZIGBEE</option>
                      </select>
                    </label>
                    <label className="cyber-field-group">
                      <span className="cyber-label">DIRECTION</span>
                      <select
                        className="cyber-hud-select"
                        aria-label="Quickhack Direction"
                        value={editingDraft.direction}
                        onChange={(e) =>
                          setEditingDraft({ ...editingDraft, direction: e.target.value as 'tx' | 'rx' })
                        }
                      >
                        <option value="tx">TX (Replay / Transmit)</option>
                        <option value="rx">RX (Capture / Scan)</option>
                      </select>
                    </label>
                    {editingDraft.kind === 'subghz' && (
                      <>
                        <label className="cyber-field-group">
                          <span className="cyber-label">FREQUENCY (MHZ)</span>
                          <input
                            type="text"
                            className="cyber-hud-input"
                            aria-label="Quickhack Frequency MHz"
                            placeholder="433.92 or 868.35"
                            value={editingDraft.freqMHz}
                            onChange={(e) => setEditingDraft({ ...editingDraft, freqMHz: e.target.value })}
                          />
                        </label>
                        <label className="cyber-field-group">
                          <span className="cyber-label">MODULATION</span>
                          <select
                            className="cyber-hud-select"
                            aria-label="Quickhack Modulation"
                            value={editingDraft.modulation || 'OOK'}
                            onChange={(e) => setEditingDraft({ ...editingDraft, modulation: e.target.value })}
                          >
                            <option value="OOK">OOK / ASK</option>
                            <option value="2-FSK">2-FSK</option>
                          </select>
                        </label>
                      </>
                    )}
                    <label className="cyber-field-group">
                      <span className="cyber-label">REQUIRED PINS (CSV)</span>
                      <input
                        type="text"
                        className="cyber-hud-input"
                        aria-label="Required Pins"
                        placeholder="e.g. ir_tx or cc1101_cs, cc1101_gdo0"
                        value={editingDraft.requiredPinsCsv}
                        onChange={(e) => setEditingDraft({ ...editingDraft, requiredPinsCsv: e.target.value })}
                      />
                    </label>
                  </div>

                  <label className="cyber-field-group">
                    <span className="cyber-label">DESCRIPTION</span>
                    <input
                      type="text"
                      className="cyber-hud-input"
                      aria-label="Quickhack Description"
                      placeholder="Short summary of what this quickhack does..."
                      value={editingDraft.description}
                      onChange={(e) => setEditingDraft({ ...editingDraft, description: e.target.value })}
                    />
                  </label>

                  <label className="cyber-field-group">
                    <span className="cyber-label">HOW IT WORKS</span>
                    <textarea
                      className="cyber-textarea"
                      rows={2}
                      aria-label="How It Works"
                      placeholder="Technical behavior, protocol details, timing notes..."
                      value={editingDraft.howItWorks}
                      onChange={(e) => setEditingDraft({ ...editingDraft, howItWorks: e.target.value })}
                    />
                  </label>

                  <label className="cyber-field-group">
                    <span className="cyber-label">SETUP &amp; WIRING NOTES</span>
                    <textarea
                      className="cyber-textarea"
                      rows={2}
                      aria-label="Setup and Wiring"
                      placeholder="Sensor wiring, voltage warnings (3.3V), antenna length..."
                      value={editingDraft.setupNotes}
                      onChange={(e) => setEditingDraft({ ...editingDraft, setupNotes: e.target.value })}
                    />
                  </label>

                  {(displayedCapture || selectedQuickhack?.capture) && (
                    <label className="cyberdeck-flash-checkbox">
                      <input
                        type="checkbox"
                        checked={editingDraft.attachActiveCapture}
                        onChange={(e) =>
                          setEditingDraft({ ...editingDraft, attachActiveCapture: e.target.checked })
                        }
                      />
                      <span>
                        Attach active capture ({(displayedCapture || selectedQuickhack?.capture)?.name} ·{' '}
                        {(displayedCapture || selectedQuickhack?.capture)?.pulseCount ?? 0} pulses)
                      </span>
                    </label>
                  )}

                  <div className="cyberdeck-action-bar">
                    <button type="submit" className="cyber-btn cyber-btn-sm cyber-btn-primary">
                      <CyberIcon name="check" size={12} /> SAVE TO VAULT
                    </button>
                    <button
                      type="button"
                      className="cyber-hud-btn btn-sm btn-cancel"
                      onClick={() => setEditingDraft(null)}
                    >
                      CANCEL
                    </button>
                  </div>
                </div>
              </form>
            ) : (
              <>
                <div className="cyberdeck-inspector-tabs" role="tablist">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={qhInspectorTab === 'briefing'}
                    className={`cyber-tab-btn ${qhInspectorTab === 'briefing' ? 'active' : ''}`}
                    onClick={() => setQhInspectorTab('briefing')}
                  >
                    BRIEFING &amp; RUN
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={qhInspectorTab === 'code'}
                    className={`cyber-tab-btn ${qhInspectorTab === 'code' ? 'active' : ''}`}
                    onClick={() => setQhInspectorTab('code')}
                  >
                    CODE
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={qhInspectorTab === 'slots'}
                    className={`cyber-tab-btn ${qhInspectorTab === 'slots' ? 'active' : ''}`}
                    onClick={() => setQhInspectorTab('slots')}
                  >
                    FLASH SLOTS ({occupiedSlots}/{deckStatus.slotCapacity || 8})
                  </button>
                </div>

                <div className="cyberdeck-inspector-body">
                  {qhInspectorTab === 'briefing' && selectedQuickhack && (
                    <div className="cyberdeck-briefing">
                      <div className="cyberdeck-briefing-head">
                        <h3 className="cyberdeck-briefing-title">{selectedQuickhack.name}</h3>
                        <span className="cyberdeck-type-badge">
                          {selectedQuickhack.builtIn ? 'STARTER BLUEPRINT' : 'VAULT QUICKHACK'} ·{' '}
                          {selectedQuickhack.category}
                        </span>
                      </div>

                      <div className="cyberdeck-action-bar">
                        {selectedQuickhack.capture ? (
                          <button
                            type="button"
                            className="cyber-btn cyber-btn-sm cyber-btn-primary"
                            disabled={!deckStatus.connected}
                            onClick={() => void handleReplayCapture(selectedQuickhack.capture)}
                          >
                            <CyberIcon name="play" size={12} /> EXECUTE / REPLAY
                          </button>
                        ) : (
                          <button
                            type="button"
                            className="cyber-btn cyber-btn-sm cyber-btn-primary"
                            onClick={() => {
                              setDiscoverScenario(kindToDiscoverScenario(selectedQuickhack.kind));
                              if (selectedQuickhack.parameters?.freq_mhz) {
                                const parsed = Number(selectedQuickhack.parameters.freq_mhz);
                                if (!Number.isNaN(parsed) && parsed > 0) setSubGhzFreqMHz(parsed);
                              }
                              if (selectedQuickhack.parameters?.modulation === '2-FSK') {
                                setSubGhzModulation('2-FSK');
                              } else if (selectedQuickhack.parameters?.modulation === 'OOK') {
                                setSubGhzModulation('OOK');
                              }
                              setMainMode('discover');
                              setShowCopilot(true);
                              setCopilotTab('guide');
                            }}
                          >
                            <CyberIcon name="radar" size={12} /> OPEN IN 1 · DISCOVER
                          </button>
                        )}
                        {selectedQuickhack.capture && (
                          <button
                            type="button"
                            className="cyber-hud-btn btn-sm"
                            onClick={() => {
                              setActiveCapture(selectedQuickhack.capture || null);
                              setMainMode('analyze');
                            }}
                          >
                            <CyberIcon name="wave" size={12} /> OPEN IN 2 · ANALYZE
                          </button>
                        )}
                        <button
                          type="button"
                          className="cyber-hud-btn btn-sm"
                          onClick={() => openEditQuickhack(selectedQuickhack)}
                        >
                          <CyberIcon name="edit" size={12} />{' '}
                          {selectedQuickhack.builtIn ? 'CLONE & EDIT' : 'EDIT'}
                        </button>
                        <button
                          type="button"
                          className="cyber-hud-btn btn-sm"
                          onClick={() => setQhInspectorTab('slots')}
                        >
                          <CyberIcon name="upload" size={12} /> FLASH SLOT
                        </button>
                        {!selectedQuickhack.builtIn && (
                          <button
                            type="button"
                            className="cyber-hud-btn btn-sm btn-danger"
                            onClick={() => {
                              if (confirmDeleteQhId === selectedQuickhack.id) {
                                void handleDeleteQuickhack(selectedQuickhack.id);
                              } else {
                                setConfirmDeleteQhId(selectedQuickhack.id);
                              }
                            }}
                          >
                            <CyberIcon name="trash" size={12} />{' '}
                            {confirmDeleteQhId === selectedQuickhack.id ? 'CONFIRM DELETE' : 'DELETE'}
                          </button>
                        )}
                      </div>

                      {selectedQuickhack.capture && (
                        <div className="cyberdeck-analyzer-wrap">
                          <SignalAnalyzerView mode="pulse" pulseCapture={selectedQuickhack.capture} />
                        </div>
                      )}

                      <div className="cyberdeck-spec-table">
                        <div className="spec-row">
                          <span className="spec-key">Action</span>
                          <span className="spec-val">{selectedQuickhack.action.toUpperCase()}</span>
                        </div>
                        <div className="spec-row">
                          <span className="spec-key">Protocol</span>
                          <span className="spec-val">
                            {selectedQuickhack.capture?.protocol || selectedQuickhack.kind.toUpperCase()}
                            {selectedQuickhack.parameters?.freq_mhz
                              ? ` · ${selectedQuickhack.parameters.freq_mhz} MHz`
                              : ''}
                            {selectedQuickhack.parameters?.modulation
                              ? ` (${selectedQuickhack.parameters.modulation})`
                              : ''}
                          </span>
                        </div>
                        <div className="spec-row">
                          <span className="spec-key">Required Pins</span>
                          <span className="spec-val">
                            {(selectedQuickhack.requiredPins || []).length > 0
                              ? (selectedQuickhack.requiredPins || [])
                                  .map((r) => `${r.toUpperCase()}:${pinDraft[r] ?? '-'}`)
                                  .join(' · ')
                              : 'NONE (ON-CHIP)'}
                          </span>
                        </div>
                      </div>

                      <div className="cyberdeck-explain-box">
                        <div className="cyberdeck-section-kicker">HOW IT WORKS</div>
                        <p>{selectedQuickhack.howItWorks}</p>
                      </div>

                      {selectedQuickhack.setupNotes && (
                        <div className="dialog-warning-banner cyberdeck-setup-box">
                          <div className="cyberdeck-section-kicker">
                            <CyberIcon name="warning" size={12} /> SETUP &amp; WIRING
                          </div>
                          <p>{selectedQuickhack.setupNotes}</p>
                        </div>
                      )}

                      <div className="cyber-hud-card cyberdeck-subcard">
                        <div className="cyberdeck-subcard-title">
                          <CyberIcon name="gear" size={12} /> BOARD PINOUT &amp; LIVE GPIO MAPPING
                        </div>
                        {renderPinsPanel()}
                      </div>
                    </div>
                  )}

                  {qhInspectorTab === 'code' && (
                    <div className="cyberdeck-code-panel">
                      <div className="cyberdeck-code-format-row">
                        {(
                          [
                            { id: 'bridge', label: 'DA-BRIDGE JSON' },
                            { id: 'arduino', label: 'ARDUINO .INO' },
                            { id: 'flipper', label: `FLIPPER ${codeBundle?.flipperExt || '.IR'}`.toUpperCase() },
                            { id: 'raw', label: 'RAW US' },
                          ] as const
                        ).map((fmt) => (
                          <button
                            key={fmt.id}
                            type="button"
                            className={`cyber-pill-btn ${codeFormat === fmt.id ? 'active' : ''}`}
                            onClick={() => setCodeFormat(fmt.id)}
                          >
                            {fmt.label}
                          </button>
                        ))}
                      </div>
                      <pre className="cyberdeck-code-block">
                        {activeCodeText || '// Select a quickhack to inspect generated code.'}
                      </pre>
                      <div className="cyberdeck-code-actions">
                        <button
                          type="button"
                          className={`cyber-btn cyber-btn-sm cyber-btn-copy ${copiedCode ? 'is-copied' : ''}`}
                          onClick={() => void handleCopyCode()}
                          disabled={!activeCodeText}
                        >
                          <CyberIcon name={copiedCode ? 'check' : 'copy'} size={12} />
                          {copiedCode ? 'COPIED' : 'COPY CODE'}
                        </button>
                        <button
                          type="button"
                          className="cyber-btn cyber-btn-sm cyber-btn-secondary"
                          onClick={() => void handleExportCodeFile()}
                          disabled={!activeCodeText}
                        >
                          <CyberIcon name="download" size={12} /> EXPORT FILE
                        </button>
                      </div>
                    </div>
                  )}

                  {qhInspectorTab === 'slots' && renderFlashSlotsPanel()}
                </div>
              </>
            )}
          </section>
        </div>
      )}

      {/* ==================== MODE B: 1 · DISCOVER (FULL WIDTH + CO-PILOT) ==================== */}
      {mainMode === 'discover' && (
        <div className={`cyberdeck-workbench-split ${showCopilot ? 'with-copilot' : ''}`}>
          <section className="cyberdeck-panel cyberdeck-workbench-main" aria-label="Discover and Capture Workbench">
            <div className="cyberdeck-scenario-bar" role="tablist" aria-label="Discovery Scenarios">
              {DISCOVER_SCENARIOS.map((sc) => (
                <button
                  key={sc.id}
                  type="button"
                  role="tab"
                  aria-selected={discoverScenario === sc.id}
                  className={`cyber-pill-btn ${discoverScenario === sc.id ? 'active' : ''}`}
                  onClick={() => setDiscoverScenario(sc.id)}
                >
                  <CyberIcon name={sc.icon} size={11} /> {sc.shortLabel}
                </button>
              ))}
            </div>

            <div className="cyberdeck-workbench-scroll">
              {discoverScenario === 'sdr-spectrum' ? (
                <SdrSpectrumView
                  onExtractedCapture={(cap) => {
                    setRecentCaptures((prev) => [cap, ...prev.filter((c) => c.id !== cap.id)].slice(0, 64));
                    setActiveCapture(cap);
                    setMainMode('analyze');
                    setBanner({
                      kind: 'success',
                      text: `Loaded ${cap.name} (${cap.pulseCount ?? 0} pulses) into 2 · ANALYZE.`,
                    });
                  }}
                />
              ) : discoverScenario === 'blind-probe' || discoverScenario === 'bus-tools' ? (
                <LogicAndBusView
                  deckStatus={deckStatus}
                  section={discoverScenario === 'bus-tools' ? 'bus' : 'probe'}
                  initialBusPreset={busPreset}
                  onExtractedSignal={(cap) => {
                    setRecentCaptures((prev) => [cap, ...prev.filter((c) => c.id !== cap.id)].slice(0, 64));
                    setActiveCapture(cap);
                    setMainMode('analyze');
                    setBanner({
                      kind: 'success',
                      text: `Extracted "${cap.name}" (${cap.protocol || 'RAW'} · ${cap.pulseCount ?? 0} pulses) into 2 · ANALYZE.`,
                    });
                  }}
                  onSendBusPreset={(preset) => {
                    setBusPreset({ ...preset });
                    setDiscoverScenario('bus-tools');
                    setBanner({
                      kind: 'success',
                      text: `Loaded decoded ${preset.protocol} bytes (${preset.addressHex ? `${preset.addressHex} -> ` : ''}${preset.hexBytes}) into BUS TOOLS.`,
                    });
                  }}
                  onSaveBusQuickhack={(preset) => {
                    setEditingDraft({
                      id: '',
                      name: `${preset.protocol}: ${preset.addressHex ? `${preset.addressHex} ` : ''}${preset.hexBytes || 'CMD'}`.slice(0, 48),
                      kind: 'bus',
                      direction: 'tx',
                      freqMHz: '',
                      modulation: '',
                      description: `Captured ${preset.protocol} command (${preset.hexBytes}${preset.asciiText ? ` / "${preset.asciiText}"` : ''}).`,
                      howItWorks: `Replays decoded ${preset.protocol} payload (${preset.addressHex ? `addr ${preset.addressHex}, ` : ''}hex: ${preset.hexBytes}${preset.baudRate ? ` @ ${preset.baudRate} baud` : ''}) over the connected deck hardware bus.`,
                      setupNotes:
                        preset.protocol === 'I2C'
                          ? 'Wire SDA/SCL with 4.7k pull-ups and common GND (3.3V only).'
                          : preset.protocol === 'SPI'
                            ? 'Wire SCK, MOSI, MISO, CS and common GND (3.3V only).'
                            : 'Wire Deck TX -> Target RX, Deck RX -> Target TX, and common GND (3.3V only).',
                      requiredPinsCsv:
                        preset.protocol === 'I2C'
                          ? 'i2c_sda, i2c_scl'
                          : preset.protocol === 'SPI'
                            ? 'spi_sck, spi_miso, spi_mosi'
                            : '',
                      attachActiveCapture: false,
                    });
                    setMainMode('quickhacks');
                  }}
                />
              ) : discoverScenario === 'rfid-nfc' ? (
                <RfidNfcView
                  deckStatus={deckStatus}
                  onSavedTagQuickhack={(qh) => {
                    setQuickhacks((prev) => [...prev.filter((x) => x.id !== qh.id), qh]);
                  }}
                  onSaveToEvidence={onSaveToEvidence}
                />
              ) : discoverScenario === 'wireless-ble' ? (
                <WirelessAuditView
                  deckStatus={deckStatus}
                  onSavedQuickhack={(qh) => {
                    setQuickhacks((prev) => [...prev.filter((x) => x.id !== qh.id), qh]);
                  }}
                  onSaveToEvidence={onSaveToEvidence}
                />
              ) : discoverScenario === 'iot-discovery' || discoverScenario === 'lora-nrf24' ? (
                <IotProtocolsView
                  mode={discoverScenario}
                  deckStatus={deckStatus}
                  onSaveToEvidence={onSaveToEvidence}
                />
              ) : discoverScenario === 'sd-collector' ? (
                <CollectorView
                  deckStatus={deckStatus}
                  onImportedCaptures={(captures, summary) => {
                    if (captures.length > 0) {
                      setRecentCaptures((prev) => {
                        const ids = new Set(captures.map((c) => c.id));
                        return [...captures, ...prev.filter((c) => !ids.has(c.id))].slice(0, 64);
                      });
                      setActiveCapture(captures[0]);
                      setMainMode('analyze');
                      setBanner({ kind: 'success', text: summary });
                    }
                  }}
                  onSaveToEvidence={onSaveToEvidence}
                />
              ) : (
                <div className="cyberdeck-direct-capture">
                  {discoverScenario === 'subghz-rx' && (
                    <div className="cyberdeck-sdr-toolbar">
                      <div className="cyberdeck-sdr-presets">
                        {SUBGHZ_FREQ_PRESETS.map((p) => (
                          <button
                            key={p.label}
                            type="button"
                            className={`cyber-pill-btn ${Math.abs(subGhzFreqMHz - p.mhz) < 0.05 ? 'active' : ''}`}
                            onClick={() => setSubGhzFreqMHz(p.mhz)}
                          >
                            {p.label}
                          </button>
                        ))}
                      </div>
                      <div className="cyberdeck-sdr-inputs">
                        <label className="cyberdeck-labeled-field">
                          <span>Freq MHz</span>
                          <input
                            type="number"
                            step="0.01"
                            min="300"
                            max="928"
                            className="cyber-hud-input sdr-freq-input"
                            aria-label="Sub-GHz Frequency MHz"
                            value={subGhzFreqMHz}
                            onChange={(e) => setSubGhzFreqMHz(Number(e.target.value))}
                          />
                        </label>
                        <select
                          className="cyber-hud-select"
                          aria-label="Sub-GHz Modulation"
                          value={subGhzModulation}
                          onChange={(e) => setSubGhzModulation(e.target.value as 'OOK' | '2-FSK')}
                        >
                          <option value="OOK">CC1101: OOK / ASK</option>
                          <option value="2-FSK">CC1101: 2-FSK</option>
                        </select>
                      </div>
                    </div>
                  )}

                  <div className="cyberdeck-action-bar">
                    <button
                      type="button"
                      className={`cyber-btn cyber-btn-sm ${deckStatus.captureActive ? 'cyber-btn-danger' : 'cyber-btn-primary'}`}
                      disabled={!deckStatus.connected}
                      onClick={() =>
                        void handleToggleDirectCapture(discoverScenario === 'subghz-rx' ? 'subghz' : 'ir')
                      }
                    >
                      <CyberIcon name={deckStatus.captureActive ? 'stop' : 'record'} size={13} />
                      {deckStatus.captureActive
                        ? 'STOP CAPTURE'
                        : discoverScenario === 'subghz-rx'
                          ? `ARM SUB-GHZ RX (${subGhzFreqMHz} MHZ)`
                          : 'ARM IR CAPTURE'}
                    </button>

                    {deckStatus.connected && deckStatus.simulated && (
                      <button
                        type="button"
                        className="cyber-btn cyber-btn-sm cyber-btn-accent"
                        onClick={() =>
                          void (discoverScenario === 'subghz-rx'
                            ? handleSimulateSubGhzCapture()
                            : handleSimulateIRCapture())
                        }
                      >
                        <CyberIcon name="bolt" size={13} />{' '}
                        {discoverScenario === 'subghz-rx'
                          ? `SIMULATE SUB-GHZ (${subGhzFreqMHz} MHZ)`
                          : 'SIMULATE IR PULSE'}
                      </button>
                    )}

                    <button
                      type="button"
                      className="cyber-btn cyber-btn-sm cyber-btn-secondary"
                      onClick={() => setShowSubImport((prev) => !prev)}
                    >
                      <CyberIcon name="download" size={13} /> IMPORT CSV / .SUB
                    </button>

                    {displayedCapture && (
                      <>
                        <button
                          type="button"
                          className="cyber-hud-btn btn-sm"
                          onClick={() => setMainMode('analyze')}
                        >
                          <CyberIcon name="wave" size={12} /> INSPECT IN 2 · ANALYZE
                        </button>
                        <button
                          type="button"
                          className="cyber-hud-btn btn-sm btn-primary"
                          onClick={() => openSaveCaptureAsQuickhack(displayedCapture)}
                        >
                          <CyberIcon name="save" size={12} /> SAVE QUICKHACK
                        </button>
                      </>
                    )}
                  </div>

                  {showSubImport && renderUniversalImportPanel()}

                  <div className="cyberdeck-analyzer-wrap">
                    <SignalAnalyzerView
                      mode="pulse"
                      pulseCapture={displayedCapture}
                      onPulseRangeSelect={(s, e) => {
                        setTrimStartIdx(s);
                        setTrimEndIdx(e);
                      }}
                    />
                  </div>

                  {displayedCapture && (displayedCapture.rawTimingsUs?.length || 0) >= 4 && (
                    <div className="cyberdeck-trim-row">
                      <span className="cyberdeck-labeled-field">
                        <CyberIcon name="wave" size={11} /> CROP WINDOW:
                      </span>
                      <label className="cyberdeck-labeled-field">
                        <span>Start</span>
                        <input
                          type="number"
                          min={0}
                          max={Math.max(0, (displayedCapture.rawTimingsUs?.length || 1) - 2)}
                          className="cyber-hud-input pin-input"
                          aria-label="Discover Crop Start Pulse"
                          value={trimStartIdx}
                          onChange={(e) => setTrimStartIdx(Number(e.target.value))}
                        />
                      </label>
                      <label className="cyberdeck-labeled-field">
                        <span>End</span>
                        <input
                          type="number"
                          min={1}
                          max={Math.max(1, (displayedCapture.rawTimingsUs?.length || 1) - 1)}
                          className="cyber-hud-input pin-input"
                          aria-label="Discover Crop End Pulse"
                          value={trimEndIdx}
                          onChange={(e) => setTrimEndIdx(Number(e.target.value))}
                        />
                      </label>
                      <button
                        type="button"
                        className="cyber-hud-btn btn-sm"
                        onClick={() => void handleTrimCapture(false)}
                      >
                        CROP RANGE
                      </button>
                      <button
                        type="button"
                        className="cyber-hud-btn btn-sm"
                        onClick={() => void handleTrimCapture(true)}
                      >
                        AUTO-TRIM NOISE
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          </section>

          {showCopilot && renderCopilotDrawer()}
        </div>
      )}

      {/* ==================== MODE C: 2 · ANALYZE (FULL WIDTH + CO-PILOT) ==================== */}
      {mainMode === 'analyze' && (
        <div className={`cyberdeck-workbench-split ${showCopilot ? 'with-copilot' : ''}`}>
          <section className="cyberdeck-panel cyberdeck-workbench-main" aria-label="Signal Analysis and Decoding">
            <div className="cyberdeck-workbench-scroll">
              <div className="cyberdeck-sdr-toolbar">
                <div className="cyberdeck-sdr-inputs">
                  <label className="cyberdeck-labeled-field">
                    <span>Signal</span>
                    <select
                      className="cyber-hud-select"
                      aria-label="Active Signal Capture"
                      value={activeCapture?.id || ''}
                      onChange={(e) => {
                        const found = recentCaptures.find((c) => c.id === e.target.value) || null;
                        setActiveCapture(found);
                      }}
                    >
                      <option value="">
                        {selectedQuickhack?.capture
                          ? `Quickhack: ${selectedQuickhack.capture.name}`
                          : 'Select captured signal...'}
                      </option>
                      {recentCaptures.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name} ({c.protocol || 'RAW'} · {c.pulseCount ?? 0}p)
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="cyberdeck-labeled-field">
                    <span>Compare Diff</span>
                    <select
                      className="cyber-hud-select"
                      aria-label="Compare Capture"
                      value={compareCaptureId}
                      onChange={(e) => setCompareCaptureId(e.target.value)}
                    >
                      <option value="">None</option>
                      {recentCaptures.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name} ({c.pulseCount ?? 0}p)
                        </option>
                      ))}
                    </select>
                  </label>
                  <button
                    type="button"
                    className="cyber-hud-btn btn-sm"
                    onClick={() => setShowSubImport((prev) => !prev)}
                    title="Import Saleae CSV, PulseView CSV, Flipper .sub, or raw microsecond pulse list"
                  >
                    <CyberIcon name="download" size={12} /> IMPORT CSV / .SUB
                  </button>
                  <select
                    className="cyber-hud-select"
                    aria-label="Demo Signal Preset"
                    value={demoPreset}
                    onChange={(e) => setDemoPreset(e.target.value)}
                  >
                    <option value="433-multibutton">Demo: 433 MHz 4-Button OOK</option>
                    <option value="ir-nec-multikey">Demo: 38 kHz NEC IR 3-Key</option>
                    <option value="rf-manchester">Demo: 433 MHz Manchester Sensor</option>
                    <option value="ir-raw-38k-tap">Demo: Raw 38 kHz IR LED Tap (Active-Low)</option>
                    <option value="keeloq-rolling">Demo: KeeLoq 66-bit Rolling Code (3 Presses)</option>
                  </select>
                  <button
                    type="button"
                    className="cyber-hud-btn btn-sm btn-primary"
                    onClick={() => void handleLoadDemoSignal(demoPreset)}
                    title="Load a synthetic multi-button Saleae CSV bundle to test Auto-Isolate, Decoding, and Bit Diff"
                  >
                    <CyberIcon name="bolt" size={12} /> LOAD DEMO
                  </button>
                  {displayedCapture && (
                    <>
                      <span className="file-backed-badge">{displayedCapture.protocol || 'RAW'}</span>
                      {displayedCapture.address && (
                        <span className="cyberdeck-kv-badge">ADDR {displayedCapture.address}</span>
                      )}
                      {displayedCapture.command && (
                        <span className="cyberdeck-kv-badge">CMD {displayedCapture.command}</span>
                      )}
                    </>
                  )}
                </div>
              </div>

              {showSubImport && <div style={{ padding: '0 0.65rem 0.5rem' }}>{renderUniversalImportPanel()}</div>}

              <div className="cyberdeck-analyzer-wrap">
                <SignalAnalyzerView
                  mode="pulse"
                  pulseCapture={displayedCapture}
                  compareCapture={compareCapture}
                  onPulseRangeSelect={(s, e) => {
                    setTrimStartIdx(s);
                    setTrimEndIdx(e);
                  }}
                />
              </div>

              {displayedCapture && (displayedCapture.rawTimingsUs?.length || 0) >= 4 && (
                <>
                  <div className="cyberdeck-trim-row">
                    <span className="cyberdeck-labeled-field">
                      <CyberIcon name="wave" size={11} /> TRIM PULSES:
                    </span>
                    <label className="cyberdeck-labeled-field">
                      <span>Start</span>
                      <input
                        type="number"
                        min={0}
                        max={Math.max(0, (displayedCapture.rawTimingsUs?.length || 1) - 2)}
                        className="cyber-hud-input pin-input"
                        aria-label="Trim Start Pulse"
                        value={trimStartIdx}
                        onChange={(e) => setTrimStartIdx(Number(e.target.value))}
                      />
                    </label>
                    <label className="cyberdeck-labeled-field">
                      <span>End</span>
                      <input
                        type="number"
                        min={1}
                        max={Math.max(1, (displayedCapture.rawTimingsUs?.length || 1) - 1)}
                        className="cyber-hud-input pin-input"
                        aria-label="Trim End Pulse"
                        value={trimEndIdx}
                        onChange={(e) => setTrimEndIdx(Number(e.target.value))}
                      />
                    </label>
                    <button
                      type="button"
                      className="cyber-hud-btn btn-sm"
                      onClick={() => void handleTrimCapture(false)}
                    >
                      CROP RANGE
                    </button>
                    <button
                      type="button"
                      className="cyber-hud-btn btn-sm"
                      onClick={() => void handleTrimCapture(true)}
                    >
                      AUTO-TRIM NOISE
                    </button>
                    {signalStructure && signalStructure.frames.length > 0 && (
                      <button
                        type="button"
                        className="cyber-hud-btn btn-sm btn-primary"
                        onClick={() => void handleIsolateFrame(-1)}
                        title="Automatically detect preamble, sync gap, and repeating bursts to crop 1 clean frame"
                      >
                        <CyberIcon name="target" size={11} /> AUTO-ISOLATE FRAME
                      </button>
                    )}
                  </div>

                  {/* Signal Post-Processors & Carrier Retargeting */}
                  <div className="cyberdeck-trim-row">
                    <span className="cyberdeck-labeled-field">
                      <CyberIcon name="bolt" size={11} /> POST-PROCESS:
                    </span>
                    <button
                      type="button"
                      className="cyber-hud-btn btn-sm"
                      onClick={() => void handleTransformSignal('invert')}
                      title="Swap positive marks and negative spaces (useful for active-low sensors)"
                    >
                      INVERT POLARITY
                    </button>
                    <button
                      type="button"
                      className={`cyber-hud-btn btn-sm ${signalStats?.has38kHzCarrier ? 'btn-primary' : ''}`}
                      onClick={() => void handleTransformSignal('demod38k')}
                      title="Merge <= 45 us carrier gaps from a raw 38 kHz IR LED tap into baseband marks"
                    >
                      DEMOD 38 KHZ
                    </button>
                    <button
                      type="button"
                      className="cyber-hud-btn btn-sm"
                      onClick={() => void handleTransformSignal('redecode')}
                      title="Re-run NEC / Samsung32 / Sony SIRC / RC5 / EV1527 protocol decoders"
                    >
                      RE-DECODE
                    </button>
                    <select
                      className="cyber-hud-select"
                      aria-label="Analyze Target Carrier"
                      value={retargetKind}
                      onChange={(e) => setRetargetKind(e.target.value as 'ir' | 'subghz')}
                    >
                      <option value="ir">Carrier: IR (38 kHz)</option>
                      <option value="subghz">Carrier: Sub-GHz (CC1101)</option>
                    </select>
                    {retargetKind === 'subghz' && (
                      <>
                        <input
                          type="number"
                          step="0.01"
                          min="300"
                          max="928"
                          className="cyber-hud-input sdr-freq-input"
                          aria-label="Analyze Target Frequency MHz"
                          value={retargetFreqMHz}
                          onChange={(e) => setRetargetFreqMHz(Number(e.target.value))}
                        />
                        <select
                          className="cyber-hud-select"
                          aria-label="Analyze Target Modulation"
                          value={retargetMod}
                          onChange={(e) => setRetargetMod(e.target.value as 'OOK' | '2-FSK')}
                        >
                          <option value="OOK">OOK</option>
                          <option value="2-FSK">2-FSK</option>
                        </select>
                      </>
                    )}
                    <button
                      type="button"
                      className="cyber-hud-btn btn-sm"
                      onClick={() => void handleTransformSignal('retarget')}
                    >
                      APPLY CARRIER
                    </button>
                  </div>
                </>
              )}

              <div className="cyberdeck-action-bar">
                <button
                  type="button"
                  className="cyber-btn cyber-btn-sm cyber-btn-primary"
                  disabled={!deckStatus.connected || !displayedCapture}
                  onClick={() => void handleReplayCapture(displayedCapture)}
                >
                  <CyberIcon name="play" size={13} /> {txButtonLabel}
                </button>
                <button
                  type="button"
                  className="cyber-btn cyber-btn-sm cyber-btn-secondary"
                  disabled={!displayedCapture}
                  onClick={() => displayedCapture && openSaveCaptureAsQuickhack(displayedCapture)}
                >
                  <CyberIcon name="save" size={13} /> SAVE AS QUICKHACK
                </button>
                {onSaveToEvidence && displayedCapture && (
                  <button
                    type="button"
                    className="cyber-btn cyber-btn-sm cyber-btn-secondary"
                    onClick={() =>
                      onSaveToEvidence(
                        `Signal Capture: ${displayedCapture.name}`,
                        'Hardware & Signals',
                        codeBundle?.rawSummary || JSON.stringify(displayedCapture, null, 2)
                      )
                    }
                  >
                    <CyberIcon name="shield" size={13} /> EVIDENCE
                  </button>
                )}
              </div>

              {diffResult && <div className="cyberdeck-diff-summary">{diffResult.summary}</div>}

              {/* Bit-Level Diff (A vs B) */}
              {bitDiffResult && bitDiffResult.comparedBits > 0 && (
                <div className="cyber-hud-card cyberdeck-subcard" style={{ margin: '0 0.65rem 0.65rem' }}>
                  <div className="cyberdeck-subcard-title">
                    <CyberIcon name="radar" size={12} /> BIT-LEVEL DIFF ({bitDiffResult.comparedBits} BITS ·{' '}
                    {bitDiffResult.changedBitCount} CHANGED)
                    <span className="cyberdeck-kv-badge" style={{ marginLeft: 'auto' }}>
                      XOR {bitDiffResult.xorHex}
                    </span>
                  </div>
                  <div className="cyberdeck-muted-note">{bitDiffResult.summary}</div>
                  <div className="cyberdeck-bitdiff-rows">
                    <div className="cyberdeck-bitdiff-row">
                      <span className="cyberdeck-bitdiff-label" title={bitDiffResult.labelA}>
                        A · {bitDiffResult.hexA}
                      </span>
                      {renderColoredBitStrip(bitDiffResult.bitsA, bitDiffResult.diffMask)}
                    </div>
                    <div className="cyberdeck-bitdiff-row">
                      <span className="cyberdeck-bitdiff-label" title={bitDiffResult.labelB}>
                        B · {bitDiffResult.hexB}
                      </span>
                      {renderColoredBitStrip(bitDiffResult.bitsB, bitDiffResult.diffMask)}
                    </div>
                  </div>
                  {bitDiffResult.ranges && bitDiffResult.ranges.length > 0 && (
                    <div className="cyberdeck-bitrange-list">
                      {bitDiffResult.ranges.map((r, idx) => (
                        <span
                          key={`rg-${idx}`}
                          className={`cyberdeck-bitrange-chip ${r.changed ? 'changed' : 'static'}`}
                          title={r.hint}
                        >
                          Bits {r.startBit}..{r.endBit} {r.changed ? 'CHANGED' : 'STATIC'}:{' '}
                          {r.changed ? `${r.hexA || r.bitsA} -> ${r.hexB || r.bitsB}` : r.hexA || r.bitsA}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* Multi-Signal Aligned Bit Matrix (2+ equal-width captures) */}
              {bitMatrix && bitMatrix.rows.length >= 2 && (
                <div className="cyber-hud-card cyberdeck-subcard" style={{ margin: '0 0.65rem 0.65rem' }}>
                  <div className="cyberdeck-subcard-title">
                    <CyberIcon name="chart" size={12} /> MULTI-SIGNAL BIT MATRIX ({bitMatrix.rows.length} CAPTURES ·{' '}
                    {bitMatrix.bitCount} BITS)
                    <span className="cyberdeck-kv-badge" style={{ marginLeft: 'auto' }}>
                      {bitMatrix.staticCount} STATIC · {bitMatrix.dynamicCount} DYNAMIC
                    </span>
                  </div>
                  <div className="cyberdeck-muted-note">
                    {bitMatrix.summary} · Highlighted bits vary across captures (Button / Key / Counter); muted bits are constant (Device ID / Header).
                  </div>
                  {bitMatrix.rollingNote && (
                    <div
                      className={`cyberdeck-rolling-verdict ${
                        bitMatrix.rollingVerdict === 'ROLLING_CODE' || bitMatrix.rollingVerdict === 'ENCRYPTED_OR_ROLLING'
                          ? 'rolling'
                          : 'fixed'
                      }`}
                    >
                      <CyberIcon name="shield" size={12} /> {bitMatrix.rollingNote}
                    </div>
                  )}
                  <div className="cyberdeck-bitmatrix-table">
                    {bitMatrix.rows.map((row) => {
                      const isActive = displayedCapture?.id === row.captureId;
                      const isComp = compareCaptureId === row.captureId;
                      return (
                        <div
                          key={row.captureId}
                          className={`cyberdeck-bitmatrix-row ${isActive ? 'active' : ''}`}
                        >
                          <button
                            type="button"
                            className="cyberdeck-bitmatrix-name"
                            onClick={() => {
                              const found = recentCaptures.find((c) => c.id === row.captureId);
                              if (found) setActiveCapture(found);
                            }}
                            title={`Select ${row.name}`}
                          >
                            {row.name}
                          </button>
                          <span className="cyberdeck-bitmatrix-hex">{row.hexBytes}</span>
                          {renderColoredBitStrip(row.bits, bitMatrix.changedColumns)}
                          <button
                            type="button"
                            className={`cyber-hud-btn btn-sm ${isComp ? 'btn-primary' : ''}`}
                            onClick={() => setCompareCaptureId(isComp ? '' : row.captureId)}
                            title="Use this capture in Compare Diff"
                          >
                            {isComp ? 'DIFFING' : 'DIFF'}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                  {bitMatrix.ranges && bitMatrix.ranges.length > 0 && (
                    <div className="cyberdeck-bitrange-list">
                      {bitMatrix.ranges.map((r, idx) => (
                        <span
                          key={`mrg-${idx}`}
                          className={`cyberdeck-bitrange-chip ${r.changed ? 'changed' : 'static'}`}
                          title={r.hint}
                        >
                          Bits {r.startBit}..{r.endBit} {r.changed ? 'DYNAMIC' : 'STATIC'}:{' '}
                          {r.changed ? r.hint : r.hexA || r.bitsA}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* Decoded Data: Bits / Hex / Decimal / ASCII + Exact Bit 0 / Bit 1 Symbol Timings */}
              {decodedData && displayedCapture && (
                <div className="cyber-hud-card cyberdeck-subcard" style={{ margin: '0 0.65rem 0.65rem' }}>
                  <div className="cyberdeck-subcard-title">
                    <CyberIcon name="terminal" size={12} /> DECODED DATA ({decodedData.bitCount} BITS · {decodedData.protocol})
                    <label className="cyberdeck-flash-checkbox" style={{ paddingBottom: 0 }}>
                      <input
                        type="checkbox"
                        checked={decodeLsbFirst}
                        onChange={(e) => setDecodeLsbFirst(e.target.checked)}
                      />
                      <span>LSB-first</span>
                    </label>
                    <label className="cyberdeck-flash-checkbox" style={{ paddingBottom: 0 }}>
                      <input
                        type="checkbox"
                        checked={decodeInvertBits}
                        onChange={(e) => setDecodeInvertBits(e.target.checked)}
                      />
                      <span>Invert (0/1)</span>
                    </label>
                    {decodedData.hexBytes && (
                      <button
                        type="button"
                        className="cyber-hud-btn btn-sm"
                        style={{ marginLeft: 'auto' }}
                        onClick={() => {
                          void navigator.clipboard.writeText(decodedData.hexBytes).then(() => {
                            setCopiedDecoded('hex');
                            setTimeout(() => setCopiedDecoded(''), 1400);
                          });
                        }}
                      >
                        <CyberIcon name={copiedDecoded === 'hex' ? 'check' : 'copy'} size={11} />{' '}
                        {copiedDecoded === 'hex' ? 'COPIED' : 'COPY HEX'}
                      </button>
                    )}
                    {decodedData.asciiText && (
                      <button
                        type="button"
                        className="cyber-hud-btn btn-sm"
                        onClick={() => {
                          void navigator.clipboard.writeText(decodedData.asciiText).then(() => {
                            setCopiedDecoded('ascii');
                            setTimeout(() => setCopiedDecoded(''), 1400);
                          });
                        }}
                      >
                        <CyberIcon name={copiedDecoded === 'ascii' ? 'check' : 'copy'} size={11} />{' '}
                        {copiedDecoded === 'ascii' ? 'COPIED' : 'COPY ASCII'}
                      </button>
                    )}
                  </div>
                  <div className="cyberdeck-muted-note">
                    {decodedData.encoding}
                    {decodedData.note ? ` · ${decodedData.note}` : ''}
                  </div>
                  {(decodedData.bit0Timing || decodedData.bit1Timing || decodedData.headerTiming) && (
                    <div className="cyberdeck-telemetry-grid">
                      {decodedData.bit0Timing && (
                        <div className="cyberdeck-telem-cell">
                          <span>BIT 0 (+HIGH / -LOW)</span>
                          <strong>{decodedData.bit0Timing}</strong>
                        </div>
                      )}
                      {decodedData.bit1Timing && (
                        <div className="cyberdeck-telem-cell">
                          <span>BIT 1 (+HIGH / -LOW)</span>
                          <strong>{decodedData.bit1Timing}</strong>
                        </div>
                      )}
                      {decodedData.bitPeriodUs ? (
                        <div className="cyberdeck-telem-cell">
                          <span>BIT PERIOD</span>
                          <strong>~{decodedData.bitPeriodUs} us</strong>
                        </div>
                      ) : null}
                      {decodedData.headerTiming && (
                        <div className="cyberdeck-telem-cell">
                          <span>PREAMBLE / HEADER</span>
                          <strong>{decodedData.headerTiming}</strong>
                        </div>
                      )}
                    </div>
                  )}
                  <div className="cyberdeck-telemetry-grid">
                    {decodedData.addressSummary && (
                      <div className="cyberdeck-telem-cell">
                        <span>ADDRESS</span>
                        <strong>{decodedData.addressSummary}</strong>
                      </div>
                    )}
                    {decodedData.commandSummary && (
                      <div className="cyberdeck-telem-cell">
                        <span>COMMAND / KEY</span>
                        <strong>{decodedData.commandSummary}</strong>
                      </div>
                    )}
                    <div className="cyberdeck-telem-cell">
                      <span>HEX BYTES</span>
                      <strong>{decodedData.hexBytes || '-'}</strong>
                    </div>
                    <div className="cyberdeck-telem-cell">
                      <span>DECIMAL</span>
                      <strong>{decodedData.decimalValues || '-'}</strong>
                    </div>
                    <div className="cyberdeck-telem-cell">
                      <span>ASCII TEXT</span>
                      <strong>{decodedData.asciiText || '-'}</strong>
                    </div>
                  </div>
                  {decodedData.bits && (
                    <div className="cyberdeck-raw-box">BITS: {decodedData.bits}</div>
                  )}
                </div>
              )}

              {/* Frame Structure, Preamble & Repeat Auto-Splitter (stacked directly above Timing Telemetry) */}
              {signalStructure && displayedCapture && signalStructure.frames.length > 0 && (
                <div className="cyber-hud-card cyberdeck-subcard" style={{ margin: '0 0.65rem 0.65rem' }}>
                  <div className="cyberdeck-subcard-title">
                    <CyberIcon name="wave" size={12} /> FRAME STRUCTURE &amp; PREAMBLE ({signalStructure.totalFrames}{' '}
                    FRAMES · {signalStructure.uniqueFrameCount} UNIQUE)
                    <div style={{ marginLeft: 'auto', display: 'flex', gap: '0.35rem' }}>
                      <button
                        type="button"
                        className="cyber-hud-btn btn-sm btn-primary"
                        onClick={() => void handleIsolateFrame(-1)}
                      >
                        <CyberIcon name="target" size={11} /> AUTO-ISOLATE BEST
                      </button>
                      {signalStructure.uniqueFrameCount > 1 && (
                        <button
                          type="button"
                          className="cyber-hud-btn btn-sm"
                          onClick={() => void handleExtractAllUniqueFrames()}
                        >
                          <CyberIcon name="download" size={11} /> EXTRACT ALL UNIQUE ({signalStructure.uniqueFrameCount})
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="cyberdeck-telemetry-grid">
                    <div className="cyberdeck-telem-cell">
                      <span>UNIT TIME (Te)</span>
                      <strong>{signalStructure.unitTimeUs > 0 ? `~${signalStructure.unitTimeUs} us` : '-'}</strong>
                    </div>
                    <div className="cyberdeck-telem-cell">
                      <span>PREAMBLE / HEADER</span>
                      <strong>{signalStructure.preambleSummary || 'None'}</strong>
                    </div>
                    <div className="cyberdeck-telem-cell">
                      <span>SYNC / FRAME GAP</span>
                      <strong>{signalStructure.syncGapUs > 0 ? `${signalStructure.syncGapUs} us` : 'None'}</strong>
                    </div>
                    <div className="cyberdeck-telem-cell">
                      <span>BURSTS / ENCODING</span>
                      <strong>
                        {signalStructure.totalBursts} burst(s) · {signalStructure.encodingHint}
                      </strong>
                    </div>
                  </div>
                  <div className="cyberdeck-frame-table">
                    {signalStructure.frames.slice(0, 8).map((fr) => (
                      <div
                        key={`fr-${fr.index}`}
                        className={`cyberdeck-frame-row ${fr.index === signalStructure.bestFrameIndex ? 'best' : ''}`}
                      >
                        <span className="cyberdeck-kv-badge">#{fr.index + 1}</span>
                        <span className="cyberdeck-kv-badge">x{fr.repeatCount}</span>
                        <span className="file-backed-badge">
                          {fr.isRepeatStub ? 'REPEAT STUB' : fr.protocol || 'RAW'}
                        </span>
                        <span className="cyberdeck-frame-hex">
                          {fr.hexBytes || `${fr.pulseCount} pulses`} ({fr.bitCount}b · {fr.pulseCount}p)
                        </span>
                        <span className="cyberdeck-frame-pre">{fr.preambleInfo}</span>
                        <button
                          type="button"
                          className="cyber-hud-btn btn-sm"
                          onClick={() => void handleIsolateFrame(fr.index)}
                        >
                          ISOLATE
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Timing Telemetry & Raw Pulse Inspector */}
              {signalStats && displayedCapture && (
                <div className="cyber-hud-card cyberdeck-subcard" style={{ margin: '0 0.65rem 0.65rem' }}>
                  <div className="cyberdeck-subcard-title">
                    <CyberIcon name="chart" size={12} /> TIMING TELEMETRY &amp; RAW PULSES
                    {signalStats.has38kHzCarrier && (
                      <span className="file-backed-badge">38 KHZ CARRIER DETECTED</span>
                    )}
                    <button
                      type="button"
                      className="cyber-hud-btn btn-sm"
                      style={{ marginLeft: 'auto' }}
                      onClick={() => {
                        const rawText = (displayedCapture.rawTimingsUs || []).join(' ');
                        void navigator.clipboard.writeText(rawText).then(() => {
                          setCopiedRawUs(true);
                          setTimeout(() => setCopiedRawUs(false), 1400);
                        });
                      }}
                    >
                      <CyberIcon name={copiedRawUs ? 'check' : 'copy'} size={11} />{' '}
                      {copiedRawUs ? 'COPIED' : 'COPY RAW US'}
                    </button>
                  </div>
                  <div className="cyberdeck-telemetry-grid">
                    <div className="cyberdeck-telem-cell">
                      <span>PULSES / DUR</span>
                      <strong>
                        {signalStats.pulseCount}p · {signalStats.durationMs} ms
                      </strong>
                    </div>
                    <div className="cyberdeck-telem-cell">
                      <span>MARK (+HIGH) MIN / AVG / MAX</span>
                      <strong>
                        {signalStats.markMinUs} / {signalStats.markAvgUs} / {signalStats.markMaxUs} us
                      </strong>
                    </div>
                    <div className="cyberdeck-telem-cell">
                      <span>SPACE (-LOW) MIN / AVG / MAX</span>
                      <strong>
                        {signalStats.spaceMinUs} / {signalStats.spaceAvgUs} / {signalStats.spaceMaxUs} us
                      </strong>
                    </div>
                    <div className="cyberdeck-telem-cell">
                      <span>DUTY / EST RATE</span>
                      <strong>
                        {signalStats.dutyPercent}% ·{' '}
                        {signalStats.estBitrateBps >= 1000
                          ? `${(signalStats.estBitrateBps / 1000).toFixed(1)} kbps`
                          : `${signalStats.estBitrateBps} bps`}
                      </strong>
                    </div>
                  </div>
                  <div className="cyberdeck-raw-box">{signalStats.rawPreview}</div>
                </div>
              )}
            </div>
          </section>

          {showCopilot && renderCopilotDrawer()}
        </div>
      )}

      {/* ==================== MODE D: 3 · FORGE (SIGNAL FORGE + ENCODER + FLASH SLOTS) ==================== */}
      {mainMode === 'forge' && (
        <div className={`cyberdeck-workbench-split ${showCopilot ? 'with-copilot' : ''}`}>
          <section className="cyberdeck-panel cyberdeck-workbench-main" aria-label="Signal Forge and Encoder">
            <div className="cyberdeck-workbench-scroll cyberdeck-forge-scroll">
              <SignalForgeView
                deckStatus={deckStatus}
                onSignalForged={(cap, openAnalyze) => {
                  setRecentCaptures((prev) => [cap, ...prev.filter((c) => c.id !== cap.id)].slice(0, 64));
                  setActiveCapture(cap);
                  if (openAnalyze) setMainMode('analyze');
                }}
                onReplayCapture={(cap) => void handleReplayCapture(cap)}
                onSaveAsQuickhack={(cap) => openSaveCaptureAsQuickhack(cap)}
                onOpenRfidMagic={() => {
                  setDiscoverScenario('rfid-nfc');
                  setMainMode('discover');
                }}
              />

              <div className="cyber-hud-card cyberdeck-subcard">
                <div className="cyberdeck-subcard-title">
                  <CyberIcon name="terminal" size={12} /> QUICK PAYLOAD FORGE &amp; IMPORT
                </div>
                <div className="cyberdeck-muted-note">
                  Build a custom Quickhack from scratch (with custom frequency, modulation, pins, and wiring notes), import a Flipper .sub file, or deploy captured payloads to standalone Flash Slots below.
                </div>
                <div className="cyberdeck-action-bar">
                  <button
                    type="button"
                    className="cyber-btn cyber-btn-sm cyber-btn-primary"
                    onClick={() => {
                      setEditingDraft(emptyDraftForm('subghz', Boolean(displayedCapture)));
                      setMainMode('quickhacks');
                    }}
                  >
                    <CyberIcon name="plus" size={12} /> FORGE CUSTOM QUICKHACK
                  </button>
                  <button
                    type="button"
                    className="cyber-btn cyber-btn-sm cyber-btn-secondary"
                    onClick={() => setShowSubImport((prev) => !prev)}
                  >
                    <CyberIcon name="download" size={12} /> IMPORT CSV / .SUB
                  </button>
                  <button
                    type="button"
                    className="cyber-hud-btn btn-sm"
                    onClick={() => {
                      setDiscoverScenario('bus-tools');
                      setMainMode('discover');
                    }}
                  >
                    <CyberIcon name="serial" size={12} /> BUS TOOLS (I2C/SPI/UART)
                  </button>
                  <button
                    type="button"
                    className="cyber-hud-btn btn-sm"
                    onClick={() => {
                      setDiscoverScenario('rfid-nfc');
                      setMainMode('discover');
                    }}
                  >
                    <CyberIcon name="key" size={12} /> RFID / NFC / MAGIC
                  </button>
                </div>

                {showSubImport && renderUniversalImportPanel()}
              </div>

              {renderFlashSlotsPanel()}
            </div>
          </section>

          {showCopilot && renderCopilotDrawer()}
        </div>
      )}

      {showFlashModal && <CyberdeckFlashModal onClose={() => setShowFlashModal(false)} />}
    </div>
  );
}
