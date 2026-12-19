// CyberdeckCopilotDrawer: extracted from CyberdeckView (F-50). Props mirror the parent's state 1:1.
import React from 'react';
import { CyberIcon } from './CyberIcon';
import { type MainMode } from './cyberdeckModel';
import type { DiscoverScenarioDef } from './cyberdeckFieldGuides';
import type { DeckDeviceInfo, SignalCapture } from '../types/cyberdeck';

export interface CyberdeckCopilotDrawerProps {
  activeScenarioDef: DiscoverScenarioDef;
  analyzeTxPins: string[];
  copilotTab: 'guide' | 'wire' | 'pins';
  deckStatus: DeckDeviceInfo;
  displayedCapture: SignalCapture | null;
  mainMode: MainMode;
  pinBoardId: string;
  pinDraft: Record<string, number>;
  renderPinsPanel: () => React.ReactNode;
  setCopilotTab: React.Dispatch<React.SetStateAction<'guide' | 'wire' | 'pins'>>;
  subGhzFreqMHz: number;
  subGhzModulation: 'OOK' | '2-FSK';
}

export function CyberdeckCopilotDrawer({
  activeScenarioDef,
  analyzeTxPins,
  copilotTab,
  deckStatus,
  displayedCapture,
  mainMode,
  pinBoardId,
  pinDraft,
  renderPinsPanel,
  setCopilotTab,
  subGhzFreqMHz,
  subGhzModulation,
}: CyberdeckCopilotDrawerProps): React.JSX.Element {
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
}
