// CyberdeckForgeStage: extracted from CyberdeckView (F-50). Props mirror the parent's state 1:1.
import React from 'react';
import { CyberIcon } from './CyberIcon';
import { SignalForgeView } from './SignalForgeView';
import { emptyDraftForm, type MainMode, type QuickhackDraftForm } from './cyberdeckModel';
import type { DiscoverScenarioId } from './cyberdeckFieldGuides';
import type { DeckDeviceInfo, SignalCapture } from '../types/cyberdeck';

export interface CyberdeckForgeStageProps {
  deckStatus: DeckDeviceInfo;
  displayedCapture: SignalCapture | null;
  handleReplayCapture: (cap?: SignalCapture | null) => Promise<void>;
  openSaveCaptureAsQuickhack: (cap: SignalCapture) => void;
  renderCopilotDrawer: () => React.ReactNode;
  renderFlashSlotsPanel: () => React.ReactNode;
  renderUniversalImportPanel: () => React.ReactNode;
  setActiveCapture: React.Dispatch<React.SetStateAction<SignalCapture | null>>;
  setDiscoverScenario: React.Dispatch<React.SetStateAction<DiscoverScenarioId>>;
  setEditingDraft: React.Dispatch<React.SetStateAction<QuickhackDraftForm | null>>;
  setMainMode: React.Dispatch<React.SetStateAction<MainMode>>;
  setRecentCaptures: React.Dispatch<React.SetStateAction<SignalCapture[]>>;
  setShowSubImport: React.Dispatch<React.SetStateAction<boolean>>;
  showCopilot: boolean;
  showSubImport: boolean;
}

export function CyberdeckForgeStage({
  deckStatus,
  displayedCapture,
  handleReplayCapture,
  openSaveCaptureAsQuickhack,
  renderCopilotDrawer,
  renderFlashSlotsPanel,
  renderUniversalImportPanel,
  setActiveCapture,
  setDiscoverScenario,
  setEditingDraft,
  setMainMode,
  setRecentCaptures,
  setShowSubImport,
  showCopilot,
  showSubImport,
}: CyberdeckForgeStageProps): React.JSX.Element {
  return (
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
  );
}
