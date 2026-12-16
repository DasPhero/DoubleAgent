import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { CyberIcon, type CyberIconName } from './CyberIcon';
import { SignalAnalyzerView } from './SignalAnalyzerView';
import { SdrSpectrumView } from './SdrSpectrumView';
import { LogicAndBusView } from './LogicAndBusView';
import { RfidNfcView } from './RfidNfcView';
import { WirelessAuditView } from './WirelessAuditView';
import { CyberdeckFlashModal } from './CyberdeckFlashModal';
import type {
  BoardPinoutProfile,
  BoardSpec,
  DeckDeviceInfo,
  PinValidationIssue,
  PulseDiffResult,
  QuickhackCodeBundle,
  QuickhackItem,
  SignalCapture,
  SignalKind,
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

function kindToViewportMode(kind: SignalKind): 'pulse' | 'sdr' | 'logic' | 'rfid' | 'wireless' {
  switch (kind) {
    case 'logic':
    case 'bus':
    case 'hid':
      return 'logic';
    case 'rfid':
    case 'nfc':
      return 'rfid';
    case 'wifi':
    case 'ble':
    case 'zigbee':
      return 'wireless';
    default:
      return 'pulse';
  }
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

  const [quickhacks, setQuickhacks] = useState<QuickhackItem[]>([]);
  const [selectedId, setSelectedId] = useState<string>('');
  const [kindFilter, setKindFilter] = useState<'all' | SignalKind>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');

  const [recentCaptures, setRecentCaptures] = useState<SignalCapture[]>([]);
  const [activeCapture, setActiveCapture] = useState<SignalCapture | null>(null);
  const [compareCaptureId, setCompareCaptureId] = useState<string>('');
  const [diffResult, setDiffResult] = useState<PulseDiffResult | null>(null);

  const [rightTab, setRightTab] = useState<'briefing' | 'code' | 'pins'>('briefing');
  const [viewportMode, setViewportMode] = useState<'pulse' | 'sdr' | 'logic' | 'rfid' | 'wireless'>('pulse');
  const [showFlashModal, setShowFlashModal] = useState<boolean>(false);
  const [showSubImport, setShowSubImport] = useState<boolean>(false);
  const [subImportText, setSubImportText] = useState<string>('');
  const [codeFormat, setCodeFormat] = useState<'bridge' | 'arduino' | 'flipper' | 'raw'>('bridge');
  const [codeBundle, setCodeBundle] = useState<QuickhackCodeBundle | null>(null);

  const [pinBoardId, setPinBoardId] = useState<string>('esp32');
  const [pinDraft, setPinDraft] = useState<Record<string, number>>({});
  const [pinIssues, setPinIssues] = useState<PinValidationIssue[]>([]);
  const [pinProfiles, setPinProfiles] = useState<BoardPinoutProfile[]>([]);
  const [newPinProfileName, setNewPinProfileName] = useState<string>('');

  const [uploadSlotNum, setUploadSlotNum] = useState<number>(1);
  const [uploadTriggerMode, setUploadTriggerMode] = useState<string>('button');
  const [uploadIntervalSec, setUploadIntervalSec] = useState<number>(30);
  const [subGhzModulation, setSubGhzModulation] = useState<'OOK' | '2-FSK'>('OOK');
  const [trimStartIdx, setTrimStartIdx] = useState<number>(0);
  const [trimEndIdx, setTrimEndIdx] = useState<number>(0);
  const [isDraftMode, setIsDraftMode] = useState<boolean>(false);
  const [showNewQhComposer, setShowNewQhComposer] = useState<boolean>(false);
  const [newQhName, setNewQhName] = useState<string>('');
  const [newQhKind, setNewQhKind] = useState<SignalKind>('ir');
  const [newQhDirection, setNewQhDirection] = useState<'rx' | 'tx'>('tx');
  const [newQhDesc, setNewQhDesc] = useState<string>('');
  const [pinAppliedMsg, setPinAppliedMsg] = useState<string>('');
  const [saveNameDraft, setSaveNameDraft] = useState<string>('');
  const [showSaveForm, setShowSaveForm] = useState<boolean>(false);
  const [copiedCode, setCopiedCode] = useState<boolean>(false);
  const [banner, setBanner] = useState<{ kind: 'error' | 'success'; text: string } | null>(null);
  const [busy, setBusy] = useState<boolean>(false);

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

      if (ports && ports.length > 0 && !selectedPort) {
        setSelectedPort(ports[0].port);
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
  }, [selectedPort]);

  useEffect(() => {
    void loadInitialState();
  }, [loadInitialState]);

  // Subscribe to live backend Wails events (works identically locally and over F-49)
  useEffect(() => {
    const rt = getWailsRuntime();
    if (!rt?.EventsOn) return;
    const offStatus = rt.EventsOn('cyberdeck:status', (payload: unknown) => {
      if (payload && typeof payload === 'object') {
        const next = payload as DeckDeviceInfo;
        setDeckStatus(next);
        if (next.boardId) {
          setPinBoardId(next.boardId);
        }
        if (next.pins && Object.keys(next.pins).length > 0) {
          setPinDraft(next.pins);
        }
      }
    });
    const offSignal = rt.EventsOn('cyberdeck:signal', (payload: unknown) => {
      if (payload && typeof payload === 'object') {
        const cap = payload as SignalCapture;
        setRecentCaptures((prev) => [cap, ...prev.filter((c) => c.id !== cap.id)].slice(0, 64));
        setActiveCapture(cap);
        setIsDraftMode(true);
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
      if (kindFilter !== 'all' && item.kind !== kindFilter) return false;
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q) ||
        (item.tags || []).some((t) => t.toLowerCase().includes(q))
      );
    });
  }, [quickhacks, kindFilter, searchQuery]);

  const selectedQuickhack = useMemo(() => {
    return (
      filteredQuickhacks.find((q) => q.id === selectedId) ||
      quickhacks.find((q) => q.id === selectedId) ||
      filteredQuickhacks[0] ||
      null
    );
  }, [filteredQuickhacks, quickhacks, selectedId]);

  const displayedCapture = useMemo(() => {
    if (activeCapture) return activeCapture;
    if (isDraftMode) return null;
    return selectedQuickhack?.capture || null;
  }, [activeCapture, isDraftMode, selectedQuickhack]);

  // Keep trim end index synced with the currently displayed pulse capture
  useEffect(() => {
    const count = displayedCapture?.rawTimingsUs?.length || 0;
    setTrimStartIdx(0);
    setTrimEndIdx(count > 0 ? count - 1 : 0);
  }, [displayedCapture]);

  const compareCapture = useMemo(() => {
    if (!compareCaptureId) return null;
    return recentCaptures.find((c) => c.id === compareCaptureId) || null;
  }, [compareCaptureId, recentCaptures]);

  // Recompute diff when primary + compare captures are present
  useEffect(() => {
    const api = getCyberdeckApi();
    if (!api?.DiffCyberdeckCaptures || !displayedCapture || !compareCapture) {
      setDiffResult(null);
      return;
    }
    void api.DiffCyberdeckCaptures(displayedCapture, compareCapture).then(setDiffResult).catch(() => {
      setDiffResult(null);
    });
  }, [displayedCapture, compareCapture]);

  // Regenerate deterministic code bundle whenever selected quickhack, capture, board, or pins change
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

  // Live pinout validation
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

  const handleToggleCapture = async () => {
    const api = getCyberdeckApi();
    if (!api) return;
    setBanner(null);
    try {
      if (deckStatus.captureActive) {
        await api.StopCyberdeckCapture?.();
        setBanner({ kind: 'success', text: 'Signal capture stopped.' });
      } else {
        const kind = selectedQuickhack?.kind === 'subghz' ? 'subghz' : 'ir';
        const params: Record<string, string> = { ...(selectedQuickhack?.parameters || {}) };
        if (kind === 'subghz') {
          params.modulation = subGhzModulation;
        }
        await api.StartCyberdeckCapture?.(kind, params);
        setIsDraftMode(true);
        setBanner({
          kind: 'success',
          text: `Armed ${kind.toUpperCase()}${kind === 'subghz' ? ` (${subGhzModulation})` : ''} capture on ${deckStatus.boardId}.`,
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
      setIsDraftMode(true);
      setBanner({ kind: 'success', text: `Captured simulated ${cap.protocol} ${cap.address}/${cap.command}.` });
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
        setIsDraftMode(true);
        setBanner({
          kind: 'success',
          text: `Trimmed capture to ${next.pulseCount ?? 0} pulses (${next.protocol || 'RAW'}).`,
        });
      }
    } catch (err: unknown) {
      setBanner({ kind: 'error', text: err instanceof Error ? err.message : String(err) });
    }
  };

  const handleCreateCustomQuickhack = async (e: React.FormEvent) => {
    e.preventDefault();
    const api = getCyberdeckApi();
    if (!api?.SaveQuickhack || !newQhName.trim()) return;
    const isTx = newQhDirection === 'tx';
    try {
      const saved = await api.SaveQuickhack({
        id: '',
        name: newQhName.trim().toUpperCase(),
        kind: newQhKind,
        category: newQhKind.toUpperCase(),
        description: newQhDesc.trim() || `Custom ${newQhDirection.toUpperCase()} ${newQhKind.toUpperCase()} quickhack.`,
        howItWorks: isTx
          ? `Transmits or replays the configured ${newQhKind.toUpperCase()} payload via DA-Deck.`
          : `Captures or inspects incoming ${newQhKind.toUpperCase()} signals on the connected hardware.`,
        requiredModules: [newQhKind],
        action: isTx ? 'replay' : 'capture',
        activeTx: isTx,
        capture: isTx && displayedCapture && displayedCapture.kind === newQhKind ? displayedCapture : undefined,
        tags: [newQhKind, newQhDirection, 'custom'],
      });
      setQuickhacks((prev) => [...prev.filter((q) => q.id !== saved.id), saved]);
      setSelectedId(saved.id);
      setIsDraftMode(false);
      setViewportMode(kindToViewportMode(saved.kind));
      setShowNewQhComposer(false);
      setNewQhName('');
      setNewQhDesc('');
      setBanner({ kind: 'success', text: `Created quickhack "${saved.name}" (${newQhDirection.toUpperCase()}).` });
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

  const handleExecuteQuickhack = async () => {
    const api = getCyberdeckApi();
    if (!api) return;
    setBanner(null);
    try {
      if (displayedCapture) {
        await api.ReplayCyberdeckCapture?.(displayedCapture, 1);
        setBanner({
          kind: 'success',
          text: `Transmitted ${displayedCapture.protocol || displayedCapture.kind.toUpperCase()} frame (${displayedCapture.pulseCount ?? 0} pulses).`,
        });
        return;
      }
      setBanner({ kind: 'error', text: 'No signal capture loaded to replay. Arm capture or load a TX quickhack first.' });
    } catch (err: unknown) {
      setBanner({ kind: 'error', text: err instanceof Error ? err.message : String(err) });
    }
  };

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

  const handleSaveCaptureAsQuickhack = async (e: React.FormEvent) => {
    e.preventDefault();
    const api = getCyberdeckApi();
    if (!api?.SaveQuickhack || !displayedCapture) return;
    const cleanName = saveNameDraft.trim();
    if (!cleanName) return;
    try {
      const saved = await api.SaveQuickhack({
        id: '',
        name: cleanName.toUpperCase(),
        kind: displayedCapture.kind,
        category: displayedCapture.kind.toUpperCase(),
        description: `${displayedCapture.protocol || 'RAW'} signal (${displayedCapture.pulseCount ?? 0} pulses, ${displayedCapture.durationMs ?? 0} ms).`,
        howItWorks: `Replays captured ${displayedCapture.protocol || 'RAW'} signal timings via the active DA-Deck microcontroller or an onboard flash slot.`,
        setupNotes:
          displayedCapture.kind === 'ir'
            ? 'Connect a 940 nm IR LED emitter to the configured IR_TX GPIO.'
            : 'Attach the configured RF transceiver module before transmitting.',
        requiredModules: [displayedCapture.kind],
        requiredPins: displayedCapture.kind === 'ir' ? ['ir_tx'] : [],
        action: 'replay',
        activeTx: true,
        triggerMode: uploadTriggerMode,
        capture: displayedCapture,
        tags: [displayedCapture.kind, (displayedCapture.protocol || 'raw').toLowerCase(), 'custom'],
      });
      setQuickhacks((prev) => [...prev.filter((q) => q.id !== saved.id), saved]);
      setSelectedId(saved.id);
      setShowSaveForm(false);
      setSaveNameDraft('');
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
      setBanner({ kind: 'success', text: 'Quickhack removed.' });
    } catch (err: unknown) {
      setBanner({ kind: 'error', text: err instanceof Error ? err.message : String(err) });
    }
  };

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
      if (written) {
        setBanner({ kind: 'success', text: `Exported code to ${written}.` });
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
      const next = filteredQuickhacks[(idx + 1) % filteredQuickhacks.length];
      setSelectedId(next.id);
      setActiveCapture(null);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      const prev = filteredQuickhacks[(idx - 1 + filteredQuickhacks.length) % filteredQuickhacks.length];
      setSelectedId(prev.id);
      setActiveCapture(null);
    }
  };

  const occupiedSlots = (deckStatus.slots || []).filter((s) => s.occupied).length;
  const activeBoardSpec = boards.find((b) => b.id === pinBoardId);
  const hasBlockingPinError = pinIssues.some((i) => i.severity === 'error');
  const pinsDirty = useMemo(() => {
    if (!deckStatus.connected || !deckStatus.pins) return false;
    return Object.keys(pinDraft).some((role) => pinDraft[role] !== deckStatus.pins?.[role]);
  }, [deckStatus.connected, deckStatus.pins, pinDraft]);

  return (
    <div
      className="cyberdeck-workspace"
      role="region"
      aria-label="Cyberdeck Signal and Hardware Ops"
    >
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
              CAPTURES: <strong>{recentCaptures.length}</strong>
            </span>
            {deckStatus.captureActive && (
              <span className="cyber-telemetry-chip chip-amber">
                <span className="status-led led-sm led-warn led-pulse" />
                ARMED: {(deckStatus.captureKind || 'IR').toUpperCase()}
              </span>
            )}
          </div>
        </div>

        {/* Deck Connection Controls */}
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
                  title="Switch simulated hardware board (e.g. ESP32-C6 for Zigbee, Pico for Logic/HID)"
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
        </div>
      </div>

      {banner && (
        <div
          className={`cyber-banner ${banner.kind === 'error' ? 'cyber-banner-error' : 'cyber-banner-success'}`}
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

      {/* Main 3-Column Cyberpunk Quickhack HUD */}
      <div className="cyberdeck-grid">
        {/* LEFT COLUMN: AVAILABLE QUICKHACKS LIBRARY */}
        <section
          className="cyberdeck-panel cyberdeck-library"
          aria-label="Available Quickhacks"
          onKeyDown={handleListKeyDown}
        >
          <div className="cyberdeck-panel-header">
            <span className="cyberdeck-panel-title">
              <CyberIcon name="bolt" size={13} /> AVAILABLE QUICKHACKS ({filteredQuickhacks.length})
            </span>
            <button
              type="button"
              className="cyber-hud-btn btn-sm"
              onClick={() => {
                setShowNewQhComposer((prev) => !prev);
                setIsDraftMode(true);
              }}
              title="Create a new custom RX or TX quickhack"
            >
              <CyberIcon name="plus" size={11} /> NEW
            </button>
          </div>

          {showNewQhComposer && (
            <form className="cyberdeck-new-qh-form" onSubmit={(e) => void handleCreateCustomQuickhack(e)}>
              <div className="cyberdeck-new-qh-row">
                <input
                  type="text"
                  className="cyber-hud-input"
                  aria-label="New Quickhack Name"
                  placeholder="Quickhack Name..."
                  value={newQhName}
                  onChange={(e) => setNewQhName(e.target.value)}
                  required
                />
              </div>
              <div className="cyberdeck-new-qh-row">
                <select
                  className="cyber-hud-select"
                  aria-label="New Quickhack Kind"
                  value={newQhKind}
                  onChange={(e) => setNewQhKind(e.target.value as SignalKind)}
                >
                  <option value="ir">IR</option>
                  <option value="subghz">SUB-GHZ</option>
                  <option value="rfid">RFID</option>
                  <option value="nfc">NFC</option>
                  <option value="ble">BLE</option>
                  <option value="wifi">WI-FI</option>
                  <option value="logic">LOGIC</option>
                  <option value="bus">BUS</option>
                  <option value="hid">HID</option>
                  <option value="zigbee">802.15.4</option>
                </select>
                <select
                  className="cyber-hud-select"
                  aria-label="New Quickhack Direction"
                  value={newQhDirection}
                  onChange={(e) => setNewQhDirection(e.target.value as 'rx' | 'tx')}
                >
                  <option value="tx">TX (Replay / Send)</option>
                  <option value="rx">RX (Capture / Scan)</option>
                </select>
              </div>
              <div className="cyberdeck-new-qh-row">
                <input
                  type="text"
                  className="cyber-hud-input"
                  aria-label="New Quickhack Description"
                  placeholder="Short notes (optional)..."
                  value={newQhDesc}
                  onChange={(e) => setNewQhDesc(e.target.value)}
                />
              </div>
              <div className="cyberdeck-new-qh-row">
                <button type="submit" className="cyber-hud-btn btn-sm btn-primary">
                  <CyberIcon name="check" size={11} /> CREATE
                </button>
                <button
                  type="button"
                  className="cyber-hud-btn btn-sm btn-cancel"
                  onClick={() => setShowNewQhComposer(false)}
                >
                  CANCEL
                </button>
              </div>
            </form>
          )}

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
                <div className="cyber-empty-desc">Adjust the signal filter or capture a new signal.</div>
              </div>
            ) : (
              filteredQuickhacks.map((qh) => {
                const isSelected = selectedQuickhack?.id === qh.id;
                const st = getQuickhackStatus(qh);
                return (
                  <button
                    key={qh.id}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    className={`cyberdeck-qh-card ${isSelected ? 'is-selected' : ''}`}
                    onClick={() => {
                      setSelectedId(qh.id);
                      setActiveCapture(null);
                      setIsDraftMode(false);
                      setViewportMode(kindToViewportMode(qh.kind));
                    }}
                  >
                    <div className="cyberdeck-qh-card-main">
                      <div className="cyberdeck-qh-name">{qh.name}</div>
                      <div className="cyberdeck-qh-meta-row">
                        <span className="cyberdeck-qh-status">
                          <span className={`status-led led-sm ${st.led}`} />
                          {st.label}
                        </span>
                        <span className="cyberdeck-qh-cat">{qh.category}</span>
                      </div>
                    </div>
                    <div className="cyberdeck-qh-card-right">
                      <span className="cyberdeck-qh-slot-tag">
                        {qh.deckSlot ? `S${qh.deckSlot}` : qh.activeTx ? 'TX' : 'RX'}
                      </span>
                      <span className="cyberdeck-qh-icon-box">
                        <CyberIcon name={kindToIcon(qh.kind)} size={16} />
                      </span>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </section>

        {/* CENTER COLUMN: LIVE VIEWPORT & SIGNAL ANALYZER / SDR SPECTRUM */}
        <section className="cyberdeck-panel cyberdeck-viewport" aria-label="Signal Viewport">
          <div className="cyberdeck-panel-header">
            <div className="cyberdeck-viewport-tabs" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={viewportMode === 'sdr'}
                className={`cyber-tab-btn ${viewportMode === 'sdr' ? 'active' : ''}`}
                onClick={() => setViewportMode('sdr')}
              >
                <CyberIcon name="radar" size={12} /> RF SPECTRUM / SDR
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={viewportMode === 'pulse'}
                className={`cyber-tab-btn ${viewportMode === 'pulse' ? 'active' : ''}`}
                onClick={() => setViewportMode('pulse')}
              >
                <CyberIcon name="wave" size={12} /> IR / SUB-GHZ
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={viewportMode === 'logic'}
                className={`cyber-tab-btn ${viewportMode === 'logic' ? 'active' : ''}`}
                onClick={() => setViewportMode('logic')}
              >
                <CyberIcon name="chart" size={12} /> LOGIC &amp; BUS
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={viewportMode === 'rfid'}
                className={`cyber-tab-btn ${viewportMode === 'rfid' ? 'active' : ''}`}
                onClick={() => setViewportMode('rfid')}
              >
                <CyberIcon name="key" size={12} /> RFID / NFC
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={viewportMode === 'wireless'}
                className={`cyber-tab-btn ${viewportMode === 'wireless' ? 'active' : ''}`}
                onClick={() => setViewportMode('wireless')}
              >
                <CyberIcon name="broadcast" size={12} /> WIRELESS / BLE
              </button>
            </div>
            <div className="cyberdeck-viewport-meta">
              {viewportMode === 'pulse' ? (
                displayedCapture ? (
                  <>
                    <span className="file-backed-badge">{displayedCapture.protocol || 'RAW'}</span>
                    {displayedCapture.address && (
                      <span className="cyberdeck-kv-badge">ADDR {displayedCapture.address}</span>
                    )}
                    {displayedCapture.command && (
                      <span className="cyberdeck-kv-badge">CMD {displayedCapture.command}</span>
                    )}
                  </>
                ) : (
                  <span className="cyberdeck-kv-badge">IDLE</span>
                )
              ) : (
                <span className="cyberdeck-kv-badge">
                  {viewportMode === 'sdr'
                    ? 'SDR DISCOVERY'
                    : viewportMode === 'logic'
                      ? 'LOGIC & BUS'
                      : viewportMode === 'rfid'
                        ? 'RFID / NFC'
                        : 'WIRELESS / BLE'}
                </span>
              )}
            </div>
          </div>

          {/* Clear View vs. Draft Mode Indicator Strip */}
          <div className={`cyberdeck-mode-strip ${isDraftMode ? 'is-draft' : ''}`}>
            <div className="cyberdeck-mode-strip-left">
              <span className={`status-led led-sm ${isDraftMode ? 'led-warn' : 'led-active'}`} />
              {isDraftMode ? (
                <span>
                  <strong>LIVE DRAFT (UNSAVED)</strong>
                  {displayedCapture ? ` · ${displayedCapture.name} (${displayedCapture.pulseCount ?? 0}p)` : ' · Capture or configure a signal to save'}
                </span>
              ) : (
                <span>
                  <strong>LOADED:</strong> {selectedQuickhack?.name || 'None'}{' '}
                  {selectedQuickhack ? `[${selectedQuickhack.activeTx ? 'TX' : 'RX'}]` : ''}
                </span>
              )}
            </div>
            <div className="cyberdeck-mode-strip-right">
              {!isDraftMode ? (
                <button
                  type="button"
                  className="cyber-hud-btn btn-sm"
                  onClick={() => {
                    setIsDraftMode(true);
                    setActiveCapture(null);
                  }}
                >
                  <CyberIcon name="plus" size={11} /> NEW DRAFT
                </button>
              ) : (
                <button
                  type="button"
                  className="cyber-hud-btn btn-sm"
                  onClick={() => {
                    setIsDraftMode(false);
                    setActiveCapture(null);
                  }}
                >
                  BACK TO LOADED
                </button>
              )}
            </div>
          </div>

          {viewportMode === 'sdr' ? (
            <SdrSpectrumView
              onExtractedCapture={(cap) => {
                setRecentCaptures((prev) => [cap, ...prev.filter((c) => c.id !== cap.id)].slice(0, 64));
                setActiveCapture(cap);
                setIsDraftMode(true);
                setViewportMode('pulse');
                setBanner({
                  kind: 'success',
                  text: `Loaded ${cap.name} (${cap.pulseCount ?? 0} pulses) into Pulse Analyzer.`,
                });
              }}
            />
          ) : viewportMode === 'logic' ? (
            <LogicAndBusView deckStatus={deckStatus} />
          ) : viewportMode === 'rfid' ? (
            <RfidNfcView
              deckStatus={deckStatus}
              onSavedTagQuickhack={(qh) => {
                setQuickhacks((prev) => [...prev.filter((x) => x.id !== qh.id), qh]);
              }}
              onSaveToEvidence={onSaveToEvidence}
            />
          ) : viewportMode === 'wireless' ? (
            <WirelessAuditView
              deckStatus={deckStatus}
              onSavedQuickhack={(qh) => {
                setQuickhacks((prev) => [...prev.filter((x) => x.id !== qh.id), qh]);
              }}
              onSaveToEvidence={onSaveToEvidence}
            />
          ) : (
            <>
              <div className="cyberdeck-analyzer-wrap">
                <SignalAnalyzerView
                  mode="pulse"
                  pulseCapture={displayedCapture}
                  compareCapture={compareCapture}
                />
              </div>

              {/* Primary Tactical Actions */}
              <div className="cyberdeck-action-bar">
                <button
                  type="button"
                  className={`cyber-btn cyber-btn-sm ${deckStatus.captureActive ? 'cyber-btn-danger' : 'cyber-btn-secondary'}`}
                  disabled={!deckStatus.connected}
                  onClick={() => void handleToggleCapture()}
                >
                  <CyberIcon name={deckStatus.captureActive ? 'stop' : 'record'} size={13} />
                  {deckStatus.captureActive ? 'STOP CAPTURE' : 'ARM CAPTURE'}
                </button>

                <select
                  className="cyber-hud-select"
                  aria-label="Sub-GHz Modulation"
                  value={subGhzModulation}
                  onChange={(e) => setSubGhzModulation(e.target.value as 'OOK' | '2-FSK')}
                  title="CC1101 modulation mode for Sub-GHz capture & replay"
                >
                  <option value="OOK">CC1101: OOK / ASK</option>
                  <option value="2-FSK">CC1101: 2-FSK</option>
                </select>

                {deckStatus.connected && deckStatus.simulated && (
                  <button
                    type="button"
                    className="cyber-btn cyber-btn-sm cyber-btn-accent"
                    onClick={() => void handleSimulateIRCapture()}
                  >
                    <CyberIcon name="bolt" size={13} /> SIMULATE IR PULSE
                  </button>
                )}

                <button
                  type="button"
                  className="cyber-btn cyber-btn-sm cyber-btn-primary"
                  disabled={!deckStatus.connected || !displayedCapture}
                  onClick={() => void handleExecuteQuickhack()}
                  title="Transmit the currently displayed signal capture over IR or CC1101"
                >
                  <CyberIcon name="play" size={13} /> EXECUTE / REPLAY
                </button>

                <button
                  type="button"
                  className="cyber-btn cyber-btn-sm cyber-btn-secondary"
                  disabled={!displayedCapture}
                  onClick={() => {
                    setSaveNameDraft(
                      displayedCapture?.name
                        ? `${displayedCapture.kind.toUpperCase()}: ${displayedCapture.name}`
                        : 'CUSTOM SIGNAL'
                    );
                    setShowSaveForm((prev) => !prev);
                  }}
                >
                  <CyberIcon name="save" size={13} /> SAVE QUICKHACK
                </button>

                <button
                  type="button"
                  className="cyber-btn cyber-btn-sm cyber-btn-secondary"
                  onClick={() => setShowSubImport((prev) => !prev)}
                >
                  <CyberIcon name="download" size={13} /> IMPORT .SUB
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

              {/* Pulse Crop / Auto-Trim Bar */}
              {displayedCapture && (displayedCapture.rawTimingsUs?.length || 0) >= 4 && (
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
                    title="Strip leading/trailing idle noise gaps and micro-glitches automatically"
                  >
                    AUTO-TRIM NOISE
                  </button>
                </div>
              )}

              {showSubImport && (
                <form
                  className="cyberdeck-inline-form"
                  onSubmit={async (e) => {
                    e.preventDefault();
                    const api = getCyberdeckApi();
                    if (!api?.ImportFlipperSubFile || !subImportText.trim()) return;
                    try {
                      const imported = await api.ImportFlipperSubFile(subImportText);
                      setRecentCaptures((prev) => [imported, ...prev].slice(0, 64));
                      setActiveCapture(imported);
                      setShowSubImport(false);
                      setSubImportText('');
                      setBanner({
                        kind: 'success',
                        text: `Imported ${imported.name} (${imported.pulseCount ?? 0} pulses).`,
                      });
                    } catch (err: unknown) {
                      setBanner({ kind: 'error', text: err instanceof Error ? err.message : String(err) });
                    }
                  }}
                >
                  <textarea
                    className="cyber-textarea"
                    rows={3}
                    placeholder="Paste Flipper SubGhz RAW (.sub) content here..."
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
                </form>
              )}

          {showSaveForm && displayedCapture && (
            <form className="cyberdeck-inline-form" onSubmit={(e) => void handleSaveCaptureAsQuickhack(e)}>
              <input
                type="text"
                className="cyber-hud-input"
                placeholder="Quickhack Name (e.g., IR: RECEIVER POWER)"
                value={saveNameDraft}
                onChange={(e) => setSaveNameDraft(e.target.value)}
                required
              />
              <button type="submit" className="cyber-hud-btn btn-sm btn-primary">
                <CyberIcon name="check" size={12} /> SAVE TO VAULT
              </button>
              <button
                type="button"
                className="cyber-hud-btn btn-sm btn-cancel"
                onClick={() => setShowSaveForm(false)}
              >
                CANCEL
              </button>
            </form>
          )}

          {/* Diff + Deck Flash Slot Management */}
          <div className="cyberdeck-subgrid">
            <div className="cyber-hud-card cyberdeck-subcard">
              <div className="cyberdeck-subcard-title">
                <CyberIcon name="swap" size={12} /> CAPTURE HISTORY &amp; PULSE DIFF
              </div>
              <div className="cyberdeck-diff-controls">
                <select
                  className="cyber-hud-select"
                  aria-label="Compare Capture"
                  value={compareCaptureId}
                  onChange={(e) => setCompareCaptureId(e.target.value)}
                >
                  <option value="">Compare with capture...</option>
                  {recentCaptures.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.pulseCount ?? 0}p)
                    </option>
                  ))}
                </select>
              </div>
              {diffResult ? (
                <div className="cyberdeck-diff-summary">{diffResult.summary}</div>
              ) : (
                <div className="cyberdeck-recent-list">
                  {recentCaptures.length === 0 ? (
                    <span className="cyberdeck-muted-note">
                      No live captures yet. Arm capture on a connected deck or simulate an IR pulse.
                    </span>
                  ) : (
                    recentCaptures.slice(0, 5).map((cap) => (
                      <button
                        key={cap.id}
                        type="button"
                        className={`cyberdeck-recent-pill ${activeCapture?.id === cap.id ? 'active' : ''}`}
                        onClick={() => setActiveCapture(cap)}
                      >
                        <span>{cap.name}</span>
                        <span>{cap.pulseCount ?? 0}p</span>
                      </button>
                    ))
                  )}
                </div>
              )}
            </div>

            <div className="cyber-hud-card cyberdeck-subcard">
              <div className="cyberdeck-subcard-title">
                <CyberIcon name="upload" size={12} /> ONBOARD FLASH SLOTS (STANDALONE)
              </div>
              <div className="cyberdeck-slot-upload-row">
                <select
                  className="cyber-hud-select"
                  aria-label="Target Flash Slot"
                  value={uploadSlotNum}
                  onChange={(e) => setUploadSlotNum(Number(e.target.value))}
                  disabled={!deckStatus.connected}
                >
                  {Array.from({ length: Math.max(1, deckStatus.slotCapacity || 4) }, (_, idx) => idx + 1).map(
                    (s) => (
                      <option key={s} value={s}>
                        Slot #{s}
                      </option>
                    )
                  )}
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
                Standalone BOOT button: single-click fires active slot, double-click cycles occupied slots 1–8.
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
          </div>
          </>
          )}
        </section>

        {/* RIGHT COLUMN: KIROSHI-STYLE BRIEFING / CODE / PINS INSPECTOR */}
        <section className="cyberdeck-panel cyberdeck-inspector" aria-label="Quickhack Inspector">
          <div className="cyberdeck-inspector-tabs" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={rightTab === 'briefing'}
              className={`cyber-tab-btn ${rightTab === 'briefing' ? 'active' : ''}`}
              onClick={() => setRightTab('briefing')}
            >
              BRIEFING
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={rightTab === 'code'}
              className={`cyber-tab-btn ${rightTab === 'code' ? 'active' : ''}`}
              onClick={() => setRightTab('code')}
            >
              CODE
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={rightTab === 'pins'}
              className={`cyber-tab-btn ${rightTab === 'pins' ? 'active' : ''}`}
              onClick={() => setRightTab('pins')}
            >
              PINS
            </button>
          </div>

          <div className="cyberdeck-inspector-body">
            {rightTab === 'briefing' && selectedQuickhack && (
              <div className="cyberdeck-briefing">
                <div className="cyberdeck-briefing-head">
                  <h3 className="cyberdeck-briefing-title">{selectedQuickhack.name}</h3>
                  <span className="cyberdeck-type-badge">
                    QUICKHACK TYPE: {selectedQuickhack.category}
                  </span>
                </div>

                <div className="cyberdeck-spec-table">
                  <div className="spec-row">
                    <span className="spec-key">Action</span>
                    <span className="spec-val">{selectedQuickhack.action.toUpperCase()}</span>
                  </div>
                  <div className="spec-row">
                    <span className="spec-key">Protocol</span>
                    <span className="spec-val">
                      {displayedCapture?.protocol || selectedQuickhack.kind.toUpperCase()}
                      {displayedCapture?.carrierHz ? ` (${displayedCapture.carrierHz / 1000} kHz)` : ''}
                    </span>
                  </div>
                  <div className="spec-row">
                    <span className="spec-key">Modules</span>
                    <span className="spec-val">
                      {(selectedQuickhack.requiredModules || [selectedQuickhack.kind]).join(', ').toUpperCase()}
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
                  {displayedCapture && (
                    <div className="spec-row">
                      <span className="spec-key">Signal Footprint</span>
                      <span className="spec-val">
                        {displayedCapture.pulseCount ?? 0} pulses · {displayedCapture.durationMs ?? 0} ms
                      </span>
                    </div>
                  )}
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

                <div className="cyberdeck-briefing-footer">
                  <button
                    type="button"
                    className="cyber-hud-btn btn-sm"
                    onClick={() => setRightTab('code')}
                  >
                    <CyberIcon name="terminal" size={12} /> VIEW CODE / EXPORT
                  </button>
                  {!selectedQuickhack.builtIn && (
                    <button
                      type="button"
                      className="cyber-hud-btn btn-sm btn-danger"
                      onClick={() => void handleDeleteQuickhack(selectedQuickhack.id)}
                    >
                      <CyberIcon name="trash" size={12} /> DELETE
                    </button>
                  )}
                </div>
              </div>
            )}

            {rightTab === 'code' && (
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

                <pre className="cyberdeck-code-block">{activeCodeText || '// Select a quickhack to inspect generated code.'}</pre>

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

            {rightTab === 'pins' && (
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
                      <label key={role} className="cyberdeck-pin-row">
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
                      <div
                        key={`${iss.role}-${iss.pin}-${idx}`}
                        className={`cyberdeck-pin-issue sev-${iss.severity}`}
                      >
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
            )}
          </div>

          <div className="cyber-totp-footer">
            <span className="footer-hazard">///</span>
            <span className="footer-text">
              {deckStatus.protocolVersion || 'DA-BRIDGE/1'} · VAULT-SYNCED QUICKHACKS · REMOTE DAEMON READY
            </span>
          </div>
        </section>
      </div>

      {showFlashModal && <CyberdeckFlashModal onClose={() => setShowFlashModal(false)} />}
    </div>
  );
}
