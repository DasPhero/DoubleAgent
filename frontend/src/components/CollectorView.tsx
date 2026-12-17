import React, { useCallback, useEffect, useState } from 'react';
import { CyberIcon } from './CyberIcon';
import type {
  CollectorConfig,
  CollectorImportResult,
  CollectorSdEntry,
  CollectorStatus,
  DeckDeviceInfo,
  SignalCapture,
} from '../types/cyberdeck';

interface CollectorWailsApi {
  GetCyberdeckCollectorStatus?: () => Promise<CollectorStatus>;
  SetCyberdeckCollectorConfig?: (cfg: CollectorConfig) => Promise<CollectorStatus>;
  StartCyberdeckCollector?: () => Promise<CollectorStatus>;
  StopCyberdeckCollector?: () => Promise<CollectorStatus>;
  ListCyberdeckSdFiles?: (dirPath: string) => Promise<CollectorSdEntry[]>;
  ImportCyberdeckSdCapture?: (filePath: string) => Promise<CollectorImportResult>;
  DeleteCyberdeckSdPath?: (targetPath: string) => Promise<void>;
}

function getCollectorApi(): CollectorWailsApi | undefined {
  const win = window as unknown as { go?: { main?: { App?: CollectorWailsApi } } };
  return win.go?.main?.App;
}

const DEFAULT_CFG: CollectorConfig = {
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
};

export interface CollectorViewProps {
  deckStatus: DeckDeviceInfo;
  onImportedCaptures: (captures: SignalCapture[], summary: string) => void;
  onSaveToEvidence?: (title: string, category: string, content: string) => void;
}

export const CollectorView: React.FC<CollectorViewProps> = ({
  deckStatus,
  onImportedCaptures,
  onSaveToEvidence,
}) => {
  const [status, setStatus] = useState<CollectorStatus | null>(null);
  const [cfg, setCfg] = useState<CollectorConfig>(DEFAULT_CFG);
  const [freqsText, setFreqsText] = useState<string>('433.92, 868.35');
  const [currentDir, setCurrentDir] = useState<string>('/captures');
  const [entries, setEntries] = useState<CollectorSdEntry[]>([]);
  const [preview, setPreview] = useState<CollectorImportResult | null>(null);
  const [confirmDeletePath, setConfirmDeletePath] = useState<string>('');
  const [busy, setBusy] = useState<boolean>(false);
  const [msg, setMsg] = useState<{ kind: 'error' | 'success'; text: string } | null>(null);

  const loadDir = useCallback(async (dirPath: string) => {
    const api = getCollectorApi();
    if (!api?.ListCyberdeckSdFiles) return;
    try {
      const list = await api.ListCyberdeckSdFiles(dirPath);
      setEntries(list || []);
      setCurrentDir(dirPath);
    } catch (err: unknown) {
      setEntries([]);
      setMsg({ kind: 'error', text: err instanceof Error ? err.message : String(err) });
    }
  }, []);

  const refreshStatus = useCallback(async () => {
    const api = getCollectorApi();
    if (!api?.GetCyberdeckCollectorStatus || !deckStatus.connected) {
      setStatus(null);
      setEntries([]);
      return;
    }
    setBusy(true);
    try {
      const st = await api.GetCyberdeckCollectorStatus();
      setStatus(st);
      if (st.config) {
        setCfg(st.config);
        setFreqsText((st.config.subGhzFreqsMHz || [433.92, 868.35]).join(', '));
      }
      if (st.sdMounted) {
        await loadDir('/captures');
      } else {
        setEntries([]);
      }
    } catch (err: unknown) {
      setMsg({ kind: 'error', text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(false);
    }
  }, [deckStatus.connected, loadDir]);

  useEffect(() => {
    void refreshStatus();
  }, [refreshStatus, deckStatus.boardId]);

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    const api = getCollectorApi();
    if (!api?.SetCyberdeckCollectorConfig) return;
    const parsedFreqs = freqsText
      .split(/[,\s]+/)
      .map((s) => Number(s.trim()))
      .filter((n) => !Number.isNaN(n) && n >= 300 && n <= 928);
    const nextCfg: CollectorConfig = {
      ...cfg,
      subGhzFreqsMHz: parsedFreqs.length > 0 ? parsedFreqs : [433.92],
    };
    setBusy(true);
    setMsg(null);
    try {
      const st = await api.SetCyberdeckCollectorConfig(nextCfg);
      setStatus(st);
      setCfg(st.config);
      setFreqsText((st.config.subGhzFreqsMHz || []).join(', '));
      setMsg({ kind: 'success', text: 'Saved /collector.json profile to deck MicroSD.' });
    } catch (err: unknown) {
      setMsg({ kind: 'error', text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(false);
    }
  };

  const handleToggleCollector = async () => {
    const api = getCollectorApi();
    if (!api) return;
    setBusy(true);
    setMsg(null);
    try {
      const st = status?.active
        ? await api.StopCyberdeckCollector?.()
        : await api.StartCyberdeckCollector?.();
      if (st) {
        setStatus(st);
        setMsg({
          kind: 'success',
          text: st.active
            ? `Collector active -> logging to ${st.activeSession || '/captures'}.`
            : 'Collector stopped -> returned to BRIDGE mode.',
        });
        if (st.sdMounted) {
          await loadDir(currentDir);
        }
      }
    } catch (err: unknown) {
      setMsg({ kind: 'error', text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(false);
    }
  };

  const handleImportFile = async (entry: CollectorSdEntry) => {
    const api = getCollectorApi();
    if (!api?.ImportCyberdeckSdCapture) return;
    setBusy(true);
    setMsg(null);
    try {
      const res = await api.ImportCyberdeckSdCapture(entry.path);
      setPreview(res);
      if (res.kind === 'signal' && res.captures && res.captures.length > 0) {
        onImportedCaptures(res.captures, res.summary);
        setMsg({ kind: 'success', text: res.summary });
      } else {
        setMsg({ kind: 'success', text: res.summary });
      }
    } catch (err: unknown) {
      setMsg({ kind: 'error', text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (targetPath: string) => {
    const api = getCollectorApi();
    if (!api?.DeleteCyberdeckSdPath) return;
    setBusy(true);
    setMsg(null);
    try {
      await api.DeleteCyberdeckSdPath(targetPath);
      setConfirmDeletePath('');
      if (preview?.path === targetPath) {
        setPreview(null);
      }
      setMsg({ kind: 'success', text: `Deleted ${targetPath} from MicroSD.` });
      await loadDir(currentDir);
      await refreshStatus();
    } catch (err: unknown) {
      setMsg({ kind: 'error', text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(false);
    }
  };

  const handleNavigateUp = () => {
    if (currentDir === '/captures' || currentDir === '/') return;
    const parts = currentDir.split('/').filter(Boolean);
    parts.pop();
    const parent = parts.length === 0 ? '/captures' : '/' + parts.join('/');
    void loadDir(parent);
  };

  if (!deckStatus.connected) {
    return (
      <div className="cyberdeck-empty-card">
        <CyberIcon name="record" size={20} />
        <div>
          <strong>CONNECT ESP32-C6 / ESP32 (OR SIMULATOR) TO MANAGE SD COLLECTOR</strong>
          <p className="cyberdeck-muted-copy">
            Connect your Cyberbox ESP32-C6 over USB-C (or pick <code>SIM: ESP32C6</code> in the header) to configure{' '}
            <code>/collector.json</code>, toggle autonomous field recording, and import captured <code>.sub</code> and{' '}
            <code>.jsonl</code> sessions directly into 2 ANALYZE.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="cyberdeck-subview-stack">
      {/* Status & Control Strip */}
      <div className="cyberdeck-card">
        <div className="cyberdeck-card-head">
          <div className="cyberdeck-card-title">
            <CyberIcon name="record" size={14} />
            <span>AUTONOMOUS MICROSD COLLECTOR</span>
            <span className={`cyber-badge ${status?.active ? 'badge-success' : 'badge-muted'}`}>
              {status?.active ? 'COLLECTOR ACTIVE' : 'BRIDGE MODE'}
            </span>
            <span className={`cyber-badge ${status?.sdMounted ? 'badge-accent' : 'badge-warning'}`}>
              {status?.sdMounted ? `SD READY · ${status.freeMB} / ${status.totalMB} MB FREE` : 'NO SD MOUNTED'}
            </span>
          </div>
          <div className="cyberdeck-btn-group">
            <button
              type="button"
              className="cyber-hud-btn btn-sm"
              disabled={busy}
              onClick={() => void refreshStatus()}
            >
              <CyberIcon name="stabilize" size={12} /> REFRESH
            </button>
            <button
              type="button"
              className={`cyber-hud-btn btn-sm ${status?.active ? 'btn-danger' : 'btn-primary'}`}
              disabled={busy || !status?.supported || !status?.sdMounted}
              onClick={() => void handleToggleCollector()}
            >
              <CyberIcon name={status?.active ? 'stop' : 'play'} size={12} />
              {status?.active ? 'STOP COLLECTOR' : 'START COLLECTOR'}
            </button>
          </div>
        </div>

        {status && !status.supported && (
          <div className="cyberdeck-warning-box">
            <CyberIcon name="warning" size={13} />
            <span>
              Current board ({deckStatus.boardId}) does not host the MicroSD Collector module. Switch to ESP32-C6 or
              ESP32 (or <code>SIM: ESP32C6</code>).
            </span>
          </div>
        )}

        {status?.lastError && (
          <div className="cyberdeck-warning-box">
            <CyberIcon name="warning" size={13} />
            <span>{status.lastError}</span>
          </div>
        )}

        {status?.supported && (
          <div className="cyberdeck-kv-strip">
            <span>SD_CS: GPIO {status.sdCsPin}</span>
            <span>SESSION: {status.activeSession || 'none'}</span>
            <span>SUB-GHZ: {status.counts.subghz}</span>
            <span>IR: {status.counts.ir}</span>
            <span>LORA: {status.counts.lora}</span>
            <span>RFID/NFC: {status.counts.rfid}</span>
            <span>WI-FI: {status.counts.wifi}</span>
          </div>
        )}

        {msg && (
          <div className={`cyberdeck-inline-status ${msg.kind === 'error' ? 'is-error' : 'is-success'}`}>
            <CyberIcon name={msg.kind === 'error' ? 'warning' : 'check'} size={12} />
            <span>{msg.text}</span>
          </div>
        )}
      </div>

      {/* MicroSD Session & Capture Browser */}
      <div className="cyberdeck-card">
        <div className="cyberdeck-card-head">
          <div className="cyberdeck-card-title">
            <CyberIcon name="folder" size={14} />
            <span>MICROSD CAPTURES · {currentDir}</span>
          </div>
          <div className="cyberdeck-btn-group">
            <button
              type="button"
              className="cyber-hud-btn btn-sm"
              disabled={busy || currentDir === '/captures'}
              onClick={() => void loadDir('/captures')}
            >
              ROOT
            </button>
            <button
              type="button"
              className="cyber-hud-btn btn-sm"
              disabled={busy || currentDir === '/captures'}
              onClick={handleNavigateUp}
            >
              UP
            </button>
          </div>
        </div>

        {entries.length === 0 ? (
          <div className="cyberdeck-muted-copy">No capture sessions or files found in {currentDir}.</div>
        ) : (
          <div className="cyberdeck-sd-list">
            {entries.map((entry) => (
              <div key={entry.path} className="cyberdeck-sd-row">
                <button
                  type="button"
                  className="cyberdeck-sd-name"
                  onClick={() => {
                    if (entry.isDir) {
                      void loadDir(entry.path);
                    } else {
                      void handleImportFile(entry);
                    }
                  }}
                >
                  <CyberIcon name={entry.isDir ? 'folder' : 'file'} size={13} />
                  <span>{entry.name}</span>
                  {entry.category && <span className="cyber-badge badge-muted">{entry.category.toUpperCase()}</span>}
                  {!entry.isDir && <span className="cyberdeck-sd-size">{entry.size} B</span>}
                </button>
                <div className="cyberdeck-btn-group">
                  {entry.isDir ? (
                    <button
                      type="button"
                      className="cyber-hud-btn btn-sm"
                      disabled={busy}
                      onClick={() => void loadDir(entry.path)}
                    >
                      OPEN
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="cyber-hud-btn btn-sm btn-primary"
                      disabled={busy}
                      onClick={() => void handleImportFile(entry)}
                    >
                      <CyberIcon name="download" size={12} />
                      {entry.name.toLowerCase().endsWith('.sub') ? 'IMPORT -> ANALYZE' : 'INSPECT'}
                    </button>
                  )}
                  {confirmDeletePath === entry.path ? (
                    <>
                      <button
                        type="button"
                        className="cyber-hud-btn btn-sm btn-danger"
                        disabled={busy}
                        onClick={() => void handleDelete(entry.path)}
                      >
                        CONFIRM DELETE
                      </button>
                      <button
                        type="button"
                        className="cyber-hud-btn btn-sm"
                        onClick={() => setConfirmDeletePath('')}
                      >
                        CANCEL
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      className="cyber-hud-btn btn-sm"
                      aria-label={`Delete ${entry.name}`}
                      disabled={busy}
                      onClick={() => setConfirmDeletePath(entry.path)}
                    >
                      <CyberIcon name="trash" size={12} />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Preview Panel for JSONL / Manifest / Imported File */}
      {preview && preview.rawText && (
        <div className="cyberdeck-card">
          <div className="cyberdeck-card-head">
            <div className="cyberdeck-card-title">
              <CyberIcon name="file" size={14} />
              <span>PREVIEW · {preview.path}</span>
              <span className="cyber-badge badge-accent">{preview.records} REC</span>
            </div>
            <div className="cyberdeck-btn-group">
              {onSaveToEvidence && (
                <button
                  type="button"
                  className="cyber-hud-btn btn-sm btn-primary"
                  onClick={() =>
                    onSaveToEvidence(
                      `SD Collector: ${preview.path}`,
                      'cyberdeck-collector',
                      `# SD Collector Export (${preview.path})\n\n${preview.summary}\n\n\`\`\`\n${preview.rawText}\n\`\`\`\n`
                    )
                  }
                >
                  <CyberIcon name="save" size={12} /> SAVE TO EVIDENCE
                </button>
              )}
              <button type="button" className="cyber-hud-btn btn-sm" onClick={() => setPreview(null)}>
                CLOSE
              </button>
            </div>
          </div>
          <pre className="cyberdeck-code-block">{preview.rawText}</pre>
        </div>
      )}

      {/* Autonomous Profile Configuration (/collector.json) */}
      <form className="cyberdeck-card" onSubmit={(e) => void handleSaveConfig(e)}>
        <div className="cyberdeck-card-head">
          <div className="cyberdeck-card-title">
            <CyberIcon name="gear" size={14} />
            <span>FIELD COLLECTOR PROFILE (/collector.json)</span>
          </div>
          <button type="submit" className="cyber-hud-btn btn-sm btn-primary" disabled={busy || !status?.supported}>
            <CyberIcon name="save" size={12} /> SAVE PROFILE TO SD
          </button>
        </div>

        <div className="cyberdeck-form-grid">
          <label className="cyber-field-group">
            <span className="cyber-label">SUB-GHZ FREQUENCIES (MHZ CSV)</span>
            <input
              type="text"
              className="cyber-hud-input"
              aria-label="Collector Sub-GHz Frequencies"
              value={freqsText}
              onChange={(e) => setFreqsText(e.target.value)}
            />
          </label>
          <label className="cyber-field-group">
            <span className="cyber-label">RSSI SQUELCH (DBM)</span>
            <input
              type="number"
              min={-105}
              max={-30}
              className="cyber-hud-input"
              aria-label="Collector RSSI Squelch"
              value={cfg.subGhzRssiSquelch}
              onChange={(e) => setCfg({ ...cfg, subGhzRssiSquelch: Number(e.target.value) })}
            />
          </label>
          <label className="cyber-field-group">
            <span className="cyber-label">HOP DWELL (MS)</span>
            <input
              type="number"
              min={150}
              max={5000}
              className="cyber-hud-input"
              aria-label="Collector Dwell ms"
              value={cfg.subGhzDwellMs}
              onChange={(e) => setCfg({ ...cfg, subGhzDwellMs: Number(e.target.value) })}
            />
          </label>
          <label className="cyber-field-group">
            <span className="cyber-label">SILENCE BURST CUTOFF (MS)</span>
            <input
              type="number"
              min={50}
              max={2000}
              className="cyber-hud-input"
              aria-label="Collector Silence Cutoff ms"
              value={cfg.subGhzSilenceMs}
              onChange={(e) => setCfg({ ...cfg, subGhzSilenceMs: Number(e.target.value) })}
            />
          </label>
          <label className="cyber-field-group">
            <span className="cyber-label">SUB-GHZ MODULATION</span>
            <select
              className="cyber-hud-select"
              aria-label="Collector Modulation"
              value={cfg.subGhzModulation}
              onChange={(e) => setCfg({ ...cfg, subGhzModulation: e.target.value })}
            >
              <option value="OOK">OOK / ASK</option>
              <option value="2-FSK">2-FSK</option>
            </select>
          </label>
          <label className="cyber-field-group">
            <span className="cyber-label">AUTO-START WITHOUT USB (MS, 0=OFF)</span>
            <input
              type="number"
              min={0}
              max={60000}
              step={500}
              className="cyber-hud-input"
              aria-label="Collector Auto-Start Delay"
              value={cfg.autoStartNoUsbMs}
              onChange={(e) => setCfg({ ...cfg, autoStartNoUsbMs: Number(e.target.value) })}
            />
          </label>
          <label className="cyber-field-group">
            <span className="cyber-label">WI-FI SCAN INTERVAL (S, 0=OFF)</span>
            <input
              type="number"
              min={0}
              max={600}
              className="cyber-hud-input"
              aria-label="Collector Wi-Fi Interval"
              value={cfg.wifiIntervalSec}
              onChange={(e) => setCfg({ ...cfg, wifiIntervalSec: Number(e.target.value) })}
            />
          </label>
          <label className="cyber-field-group">
            <span className="cyber-label">LORA FREQ / SF</span>
            <div className="cyberdeck-btn-group">
              <input
                type="number"
                step="0.1"
                min={410}
                max={930}
                className="cyber-hud-input"
                aria-label="Collector LoRa Frequency"
                value={cfg.loRaFreqMHz}
                onChange={(e) => setCfg({ ...cfg, loRaFreqMHz: Number(e.target.value) })}
              />
              <input
                type="number"
                min={7}
                max={12}
                className="cyber-hud-input"
                style={{ maxWidth: 68 }}
                aria-label="Collector LoRa SF"
                value={cfg.loRaSF}
                onChange={(e) => setCfg({ ...cfg, loRaSF: Number(e.target.value) })}
              />
            </div>
          </label>
        </div>

        <div className="cyberdeck-checkbox-row">
          <label className="cyberdeck-flash-checkbox">
            <input
              type="checkbox"
              checked={cfg.subGhzEnabled}
              onChange={(e) => setCfg({ ...cfg, subGhzEnabled: e.target.checked })}
            />
            <span>Sub-GHz (CC1101)</span>
          </label>
          <label className="cyberdeck-flash-checkbox">
            <input
              type="checkbox"
              checked={cfg.irEnabled}
              onChange={(e) => setCfg({ ...cfg, irEnabled: e.target.checked })}
            />
            <span>IR (38 kHz)</span>
          </label>
          <label className="cyberdeck-flash-checkbox">
            <input
              type="checkbox"
              checked={cfg.loRaEnabled}
              onChange={(e) => setCfg({ ...cfg, loRaEnabled: e.target.checked })}
            />
            <span>LoRa (SX1276)</span>
          </label>
          <label className="cyberdeck-flash-checkbox">
            <input
              type="checkbox"
              checked={cfg.rfidNfcEnabled}
              onChange={(e) => setCfg({ ...cfg, rfidNfcEnabled: e.target.checked })}
            />
            <span>RFID / NFC</span>
          </label>
        </div>
      </form>
    </div>
  );
};
