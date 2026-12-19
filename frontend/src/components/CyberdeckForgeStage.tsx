// CyberdeckForgeStage: extracted from CyberdeckView (F-50). Props mirror the parent's state 1:1.
import React from 'react';
import { CyberIcon } from './CyberIcon';
import { SignalForgeView } from './SignalForgeView';
import { emptyDraftForm, type QuickhackDraftForm } from './cyberdeckModel';
import type { DiscoverScenarioId } from './cyberdeckFieldGuides';
import type { DeckDeviceInfo, SignalCapture } from '../types/cyberdeck';

export interface CyberdeckForgeStageProps {
  copilotDrawer: React.ReactNode;
  deckStatus: DeckDeviceInfo;
  displayedCapture: SignalCapture | null;
  flashSlotsPanel: React.ReactNode;
  goToScenario: (id: DiscoverScenarioId) => void;
  handleReplayCapture: (cap?: SignalCapture | null) => Promise<void>;
  importPanel: React.ReactNode;
  ingestCaptures: (caps: SignalCapture[], opts?: { analyze?: boolean; banner?: string }) => void;
  openQuickhackDraft: (draft: QuickhackDraftForm) => void;
  openSaveCaptureAsQuickhack: (cap: SignalCapture) => void;
  toggleImport: () => void;
}

export function CyberdeckForgeStage({
  copilotDrawer,
  deckStatus,
  displayedCapture,
  flashSlotsPanel,
  goToScenario,
  handleReplayCapture,
  importPanel,
  ingestCaptures,
  openQuickhackDraft,
  openSaveCaptureAsQuickhack,
  toggleImport,
}: CyberdeckForgeStageProps): React.JSX.Element {
  return (
    <div className={`cyberdeck-workbench-split ${copilotDrawer ? 'with-copilot' : ''}`}>
      <section className="cyberdeck-panel cyberdeck-workbench-main" aria-label="Signal Forge and Encoder">
        <div className="cyberdeck-workbench-scroll cyberdeck-forge-scroll">
          <SignalForgeView
            deckStatus={deckStatus}
            onSignalForged={(cap, openAnalyze) => {
              ingestCaptures([cap], { analyze: openAnalyze });
            }}
            onReplayCapture={(cap) => void handleReplayCapture(cap)}
            onSaveAsQuickhack={(cap) => openSaveCaptureAsQuickhack(cap)}
            onOpenRfidMagic={() => goToScenario('rfid-nfc')}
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
                onClick={() => openQuickhackDraft(emptyDraftForm('subghz', Boolean(displayedCapture)))}
              >
                <CyberIcon name="plus" size={12} /> FORGE CUSTOM QUICKHACK
              </button>
              <button
                type="button"
                className="cyber-btn cyber-btn-sm cyber-btn-secondary"
                onClick={() => toggleImport()}
              >
                <CyberIcon name="download" size={12} /> IMPORT CSV / .SUB
              </button>
              <button
                type="button"
                className="cyber-hud-btn btn-sm"
                onClick={() => goToScenario('bus-tools')}
              >
                <CyberIcon name="serial" size={12} /> BUS TOOLS (I2C/SPI/UART)
              </button>
              <button
                type="button"
                className="cyber-hud-btn btn-sm"
                onClick={() => goToScenario('rfid-nfc')}
              >
                <CyberIcon name="key" size={12} /> RFID / NFC / MAGIC
              </button>
            </div>

            {importPanel}
          </div>

          {flashSlotsPanel}
        </div>
      </section>

      {copilotDrawer}
    </div>
  );
}
