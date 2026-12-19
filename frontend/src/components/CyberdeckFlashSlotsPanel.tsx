// Onboard flash slot manager (upload / trigger / clear), extracted from CyberdeckView (F-50).
import React, { useState } from 'react';
import { CyberIcon } from './CyberIcon';
import { getCyberdeckApi } from './cyberdeckModel';
import type { BannerMessage } from './cyberdeckHooks';
import type { DeckDeviceInfo, QuickhackItem, SignalCapture } from '../types/cyberdeck';

export interface CyberdeckFlashSlotsPanelProps {
  deckStatus: DeckDeviceInfo;
  selectedQuickhack: QuickhackItem | null;
  displayedCapture: SignalCapture | null;
  setDeckStatus: (status: DeckDeviceInfo) => void;
  setBanner: (msg: BannerMessage | null) => void;
}

export function CyberdeckFlashSlotsPanel({
  deckStatus,
  selectedQuickhack,
  displayedCapture,
  setDeckStatus,
  setBanner,
}: CyberdeckFlashSlotsPanelProps): React.JSX.Element {
  const [uploadSlotNum, setUploadSlotNum] = useState<number>(1);
  const [uploadTriggerMode, setUploadTriggerMode] = useState<string>('button');
  const [uploadIntervalSec, setUploadIntervalSec] = useState<number>(30);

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

  return (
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
}
