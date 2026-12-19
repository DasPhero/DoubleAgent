import React, { useCallback, useEffect, useRef, useState } from 'react';
import { CyberIcon } from './CyberIcon';
import type {
  FirmwareImageInfo,
  FlashProgressEvent,
  FlashRequest,
  FlashTargetInfo,
} from '../types/cyberdeck';

interface FlasherWailsApi {
  DetectFlashTargets?: () => Promise<FlashTargetInfo[]>;
  ListFirmwareImages?: () => Promise<FirmwareImageInfo[]>;
  BrowseFirmwareFile?: () => Promise<string>;
  FlashCyberdeckFirmware?: (req: FlashRequest) => Promise<void>;
}

interface WailsRuntimeEvents {
  EventsOn?: (eventName: string, callback: (...data: unknown[]) => void) => () => void;
}

function getFlasherApi(): FlasherWailsApi | undefined {
  const win = window as unknown as { go?: { main?: { App?: FlasherWailsApi } } };
  return win.go?.main?.App;
}

function getWailsRuntime(): WailsRuntimeEvents | undefined {
  const win = window as unknown as { runtime?: WailsRuntimeEvents };
  return win.runtime;
}

/** Parses a flash offset like "0x10000"; returns null unless it is plain hex, 4 KB aligned and below 16 MB. */
export function parseFlashOffset(input: string): number | null {
  const text = input.trim().replace(/^0x/i, '');
  if (!/^[0-9a-f]{1,7}$/i.test(text)) return null;
  const value = parseInt(text, 16);
  if (value % 0x1000 !== 0 || value >= 0x1000000) return null;
  return value;
}

export interface CyberdeckFlashModalProps {
  onClose: () => void;
}

export function CyberdeckFlashModal({ onClose }: CyberdeckFlashModalProps): React.JSX.Element {
  const [targets, setTargets] = useState<FlashTargetInfo[]>([]);
  const [images, setImages] = useState<FirmwareImageInfo[]>([]);
  const [selectedTarget, setSelectedTarget] = useState<string>('');
  const [boardId, setBoardId] = useState<string>('esp32');
  const [method, setMethod] = useState<'slip' | 'uf2'>('slip');
  const [firmwarePath, setFirmwarePath] = useState<string>('');
  const [offsetHex, setOffsetHex] = useState<string>('0x10000');
  const [useEsptoolFallback, setUseEsptoolFallback] = useState<boolean>(false);
  const [progress, setProgress] = useState<FlashProgressEvent | null>(null);
  const [flashing, setFlashing] = useState<boolean>(false);
  const selectedTargetRef = useRef(selectedTarget);
  const firmwarePathRef = useRef(firmwarePath);
  useEffect(() => {
    selectedTargetRef.current = selectedTarget;
    firmwarePathRef.current = firmwarePath;
  }, [selectedTarget, firmwarePath]);

  const refreshAll = useCallback(async () => {
    const api = getFlasherApi();
    if (!api) return;
    const [tgts, imgs] = await Promise.all([
      api.DetectFlashTargets ? api.DetectFlashTargets() : Promise.resolve([]),
      api.ListFirmwareImages ? api.ListFirmwareImages() : Promise.resolve([]),
    ]);
    setTargets(tgts || []);
    setImages(imgs || []);
    if (tgts && tgts.length > 0 && !selectedTargetRef.current) {
      setSelectedTarget(tgts[0].portOrMount);
      setBoardId(tgts[0].boardId);
      setMethod(tgts[0].method === 'uf2' ? 'uf2' : 'slip');
    }
    if (imgs && imgs.length > 0 && !firmwarePathRef.current) {
      setFirmwarePath(imgs[0].filePath);
      if (imgs[0].offsetHex) setOffsetHex(imgs[0].offsetHex);
    }
    // Stable identity: typing a firmware path must not re-run target detection.
  }, []);

  useEffect(() => {
    void refreshAll();
  }, [refreshAll]);

  useEffect(() => {
    const rt = getWailsRuntime();
    if (!rt?.EventsOn) return;
    const off = rt.EventsOn('cyberdeck:flash-progress', (payload: unknown) => {
      if (payload && typeof payload === 'object') {
        setProgress(payload as FlashProgressEvent);
      }
    });
    return () => off?.();
  }, []);

  const handleBrowseFirmware = async () => {
    const api = getFlasherApi();
    if (!api?.BrowseFirmwareFile) return;
    const picked = await api.BrowseFirmwareFile();
    if (picked) {
      setFirmwarePath(picked);
      if (picked.toLowerCase().endsWith('.uf2')) {
        setMethod('uf2');
        setBoardId('pico');
      }
    }
  };

  const handleFlash = async (e: React.FormEvent) => {
    e.preventDefault();
    const api = getFlasherApi();
    if (!api?.FlashCyberdeckFirmware) return;
    const parsedOffset = method === 'slip' ? parseFlashOffset(offsetHex) : 0;
    if (parsedOffset === null) {
      setProgress({
        stage: 'error',
        percent: 0,
        message: `Invalid flash offset "${offsetHex}". Use a 4 KB aligned hex value such as 0x10000 or 0x0.`,
        done: true,
        error: 'invalid offset',
      });
      return;
    }
    setFlashing(true);
    setProgress({ stage: 'detect', percent: 2, message: 'Preparing firmware flash...', done: false });
    try {
      await api.FlashCyberdeckFirmware({
        boardId,
        method,
        portOrMount: selectedTarget,
        firmwarePath,
        baudRate: 115200,
        offset: parsedOffset,
        useEsptoolFallback: method === 'slip' && useEsptoolFallback,
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      setProgress({ stage: 'error', percent: 0, message: msg, done: true, error: msg });
    } finally {
      setFlashing(false);
    }
  };

  const activeTargetObj = targets.find((t) => t.portOrMount === selectedTarget);
  // Never close while a flash is running: progress would be lost while the write continues.
  const handleClose = () => {
    if (!flashing) onClose();
  };

  return (
    <div className="cyber-modal-backdrop" onClick={handleClose}>
      <div
        className="cyber-totp-container is-modal-view cyberdeck-flash-modal"
        role="dialog"
        aria-modal="true"
        aria-label="Cyberdeck Firmware Flasher"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="cyber-corner-reticle cyber-corner-tl" />
        <div className="cyber-corner-reticle cyber-corner-tr" />
        <div className="cyber-corner-reticle cyber-corner-bl" />
        <div className="cyber-corner-reticle cyber-corner-br" />

        <div className="cyber-totp-hud-header">
          <div className="cyber-hud-title-block">
            <div className="cyber-hud-tag-line">
              <span className="cyber-hazard-stripes">///</span>
              <span className="cyber-hud-tag">DECK-FLASH</span>
              <span className="cyber-hud-delim">//</span>
              <span className="cyber-hud-subtag">PURE-GO SLIP &amp; UF2 LOADER</span>
            </div>
            <h2 className="cyber-hud-title">FIRMWARE FLASHER</h2>
          </div>
          <div className="cyber-hud-actions-block">
            <button
              type="button"
              className="cyber-hud-btn btn-sm"
              onClick={() => void refreshAll()}
              disabled={flashing}
            >
              <CyberIcon name="refresh" size={12} /> RESCAN
            </button>
            <button
              type="button"
              className="cyber-btn-close"
              onClick={handleClose}
              disabled={flashing}
              aria-label="Close Firmware Flasher"
            >
              <CyberIcon name="close" size={14} />
            </button>
          </div>
        </div>

        <form className="cyberdeck-flash-body" onSubmit={(e) => void handleFlash(e)}>
          <div className="cyber-form-grid-2">
            <div className="cyber-field-group">
              <label className="cyber-label" htmlFor="flash-target-select">
                TARGET PORT OR UF2 DRIVE <span className="req">*</span>
              </label>
              <select
                id="flash-target-select"
                className="cyber-hud-select"
                value={selectedTarget}
                onChange={(e) => {
                  const val = e.target.value;
                  setSelectedTarget(val);
                  const found = targets.find((t) => t.portOrMount === val);
                  if (found) {
                    setBoardId(found.boardId);
                    setMethod(found.method === 'uf2' ? 'uf2' : 'slip');
                  }
                }}
              >
                <option value="">Select detected target...</option>
                {targets.map((t) => (
                  <option key={t.portOrMount} value={t.portOrMount}>
                    [{t.method.toUpperCase()}] {t.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="cyber-field-group">
              <label className="cyber-label" htmlFor="flash-board-select">
                BOARD &amp; METHOD
              </label>
              <select
                id="flash-board-select"
                className="cyber-hud-select"
                value={`${boardId}:${method}`}
                onChange={(e) => {
                  const [b, m] = e.target.value.split(':');
                  setBoardId(b);
                  setMethod(m === 'uf2' ? 'uf2' : 'slip');
                  if (b === 'esp8266') setOffsetHex('0x0');
                  else if (m === 'slip') setOffsetHex('0x10000');
                }}
              >
                <option value="esp32:slip">ESP32 (Pure-Go SLIP)</option>
                <option value="esp32c6:slip">ESP32-C6 (Pure-Go SLIP)</option>
                <option value="esp8266:slip">ESP8266 (Pure-Go SLIP)</option>
                <option value="pico:uf2">Raspberry Pi Pico (RP2040 UF2)</option>
              </select>
            </div>
          </div>

          <div className="dialog-warning-banner cyberdeck-setup-box">
            <div className="cyberdeck-section-kicker">
              <CyberIcon name="warning" size={12} /> BOOTLOADER PROCEDURE
            </div>
            <p>
              {activeTargetObj?.hint ||
                (method === 'uf2'
                  ? 'Hold BOOTSEL while plugging in the Raspberry Pi Pico until the RPI-RP2 drive mounts, then click RESCAN and FLASH.'
                  : 'ESP DevKits usually auto-enter bootloader via DTR/RTS. If sync times out, hold BOOT, tap RESET, then click FLASH.')}
            </p>
          </div>

          <div className="cyber-field-group">
            <label className="cyber-label" htmlFor="flash-firmware-path">
              FIRMWARE IMAGE (.BIN / .UF2) <span className="req">*</span>
            </label>
            <div className="cyberdeck-flash-file-row">
              <input
                id="flash-firmware-path"
                type="text"
                className="cyber-hud-input"
                placeholder="/path/to/da-deck-esp32.bin or da-deck-pico.uf2"
                value={firmwarePath}
                onChange={(e) => setFirmwarePath(e.target.value)}
                required
              />
              <button
                type="button"
                className="cyber-hud-btn btn-sm"
                onClick={() => void handleBrowseFirmware()}
              >
                <CyberIcon name="folder" size={12} /> BROWSE
              </button>
            </div>
          </div>

          {images.length > 0 && (
            <div className="cyberdeck-saved-profiles">
              {images.map((img) => (
                <button
                  key={img.id}
                  type="button"
                  className={`cyber-pill-btn ${firmwarePath === img.filePath ? 'active' : ''}`}
                  onClick={() => {
                    setFirmwarePath(img.filePath);
                    if (img.format === 'uf2') {
                      setMethod('uf2');
                      setBoardId('pico');
                    } else if (img.offsetHex) {
                      setOffsetHex(img.offsetHex);
                    }
                  }}
                >
                  {img.name} ({Math.max(1, Math.round(img.sizeBytes / 1024))} KB)
                </button>
              ))}
            </div>
          )}

          {method === 'slip' && (
            <div className="cyber-form-grid-2">
              <div className="cyber-field-group">
                <label className="cyber-label" htmlFor="flash-offset-input">
                  FLASH OFFSET (HEX)
                </label>
                <input
                  id="flash-offset-input"
                  type="text"
                  className="cyber-hud-input"
                  value={offsetHex}
                  onChange={(e) => setOffsetHex(e.target.value)}
                />
              </div>
              <label className="cyberdeck-flash-checkbox">
                <input
                  type="checkbox"
                  checked={useEsptoolFallback}
                  onChange={(e) => setUseEsptoolFallback(e.target.checked)}
                />
                <span>Use local esptool fallback (optional)</span>
              </label>
            </div>
          )}

          {progress && (
            <div
              className={`cyber-banner ${
                progress.error ? 'cyber-banner-error' : progress.done ? 'cyber-banner-success' : ''
              }`}
            >
              <span>
                [{progress.stage.toUpperCase()} {progress.percent}%] {progress.message}
              </span>
            </div>
          )}

          <div className="cyber-dialog-actions">
            <button
              type="button"
              className="cyber-btn cyber-btn-danger"
              onClick={onClose}
              disabled={flashing}
            >
              CLOSE
            </button>
            <button
              type="submit"
              className="cyber-btn cyber-btn-primary"
              disabled={flashing || !selectedTarget || !firmwarePath}
            >
              <CyberIcon name="upload" size={14} />
              {flashing ? 'FLASHING...' : 'FLASH FIRMWARE'}
            </button>
          </div>
        </form>

        <div className="cyber-totp-footer">
          <span className="footer-hazard">///</span>
          <span className="footer-text">BUILT-IN PURE-GO ESP SLIP &amp; RP2040 UF2 FLASHER</span>
        </div>
      </div>
    </div>
  );
}
