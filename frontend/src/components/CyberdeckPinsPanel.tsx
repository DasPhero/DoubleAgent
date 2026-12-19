// CyberdeckPinsPanel: extracted from CyberdeckView (F-50). Props mirror the parent's state 1:1.
import React from 'react';
import { CyberIcon } from './CyberIcon';
import type { BoardPinoutProfile, BoardSpec, DeckDeviceInfo, PinValidationIssue } from '../types/cyberdeck';

export interface CyberdeckPinsPanelProps {
  activeBoardSpec: BoardSpec | undefined;
  boards: BoardSpec[];
  deckStatus: DeckDeviceInfo;
  handleApplyPinout: () => Promise<void>;
  handleSavePinProfile: () => Promise<void>;
  hasBlockingPinError: boolean;
  highlightedPins: Set<string>;
  newPinProfileName: string;
  pinAppliedMsg: string;
  pinBoardId: string;
  pinDraft: Record<string, number>;
  pinIssues: PinValidationIssue[];
  pinProfiles: BoardPinoutProfile[];
  pinsDirty: boolean;
  setNewPinProfileName: React.Dispatch<React.SetStateAction<string>>;
  setPinAppliedMsg: React.Dispatch<React.SetStateAction<string>>;
  setPinBoardId: React.Dispatch<React.SetStateAction<string>>;
  setPinDraft: React.Dispatch<React.SetStateAction<Record<string, number>>>;
}

export function CyberdeckPinsPanel({
  activeBoardSpec,
  boards,
  deckStatus,
  handleApplyPinout,
  handleSavePinProfile,
  hasBlockingPinError,
  highlightedPins,
  newPinProfileName,
  pinAppliedMsg,
  pinBoardId,
  pinDraft,
  pinIssues,
  pinProfiles,
  pinsDirty,
  setNewPinProfileName,
  setPinAppliedMsg,
  setPinBoardId,
  setPinDraft,
}: CyberdeckPinsPanelProps): React.JSX.Element {
  return (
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
}
