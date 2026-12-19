// Universal signal import (Saleae / PulseView CSV, Flipper .sub, raw timings), extracted from CyberdeckView (F-50).
import React, { useState } from 'react';
import { CyberIcon } from './CyberIcon';
import { getCyberdeckApi } from './cyberdeckModel';
import type { BannerMessage } from './cyberdeckHooks';
import type { SignalCapture, SignalImportResult } from '../types/cyberdeck';

export interface SignalImportPanelProps {
  /** Multi-capture import result (CSV / .sub via ImportCyberdeckSignalFile). */
  onImported: (res: SignalImportResult) => void;
  /** Legacy single-capture path (ImportFlipperSubFile). */
  onImportedCapture: (cap: SignalCapture) => void;
  onCancel: () => void;
  setBanner: (msg: BannerMessage | null) => void;
}

export function SignalImportPanel({
  onImported,
  onImportedCapture,
  onCancel,
  setBanner,
}: SignalImportPanelProps): React.JSX.Element {
  const [subImportText, setSubImportText] = useState<string>('');
  const [importFileName, setImportFileName] = useState<string>('');
  const [importKind, setImportKind] = useState<'subghz' | 'ir'>('subghz');
  const [importFreqMHz, setImportFreqMHz] = useState<number>(433.92);
  const [importMod, setImportMod] = useState<'OOK' | '2-FSK'>('OOK');
  const [importInvert, setImportInvert] = useState<boolean>(false);
  const [importAutoSplit, setImportAutoSplit] = useState<boolean>(true);
  const [importAutoCondition, setImportAutoCondition] = useState<boolean>(true);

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
        onImported(res);
        return;
      }
      if (!api?.ImportFlipperSubFile) return;
      const imported = await api.ImportFlipperSubFile(subImportText);
      onImportedCapture(imported);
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
        onImported(res);
      }
    } catch (err: unknown) {
      setBanner({ kind: 'error', text: err instanceof Error ? err.message : String(err) });
    } finally {
      e.target.value = '';
    }
  };

  return (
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
          onClick={onCancel}
        >
          CANCEL
        </button>
      </div>
    </form>
  );
}
