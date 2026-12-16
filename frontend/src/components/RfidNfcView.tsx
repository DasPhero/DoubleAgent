import React, { useState } from 'react';
import { CyberIcon } from './CyberIcon';
import type {
  DeckDeviceInfo,
  NfcWriteNdefRequest,
  QuickhackItem,
  RfidNfcTag,
  RfidWriteRequest,
} from '../types/cyberdeck';

interface RfidNfcWailsApi {
  ReadCyberdeckRfid125k?: () => Promise<RfidNfcTag>;
  WriteCyberdeckRfid125k?: (req: RfidWriteRequest) => Promise<RfidNfcTag>;
  ReadCyberdeckNfcTag?: () => Promise<RfidNfcTag>;
  WriteCyberdeckNfcNdef?: (req: NfcWriteNdefRequest) => Promise<RfidNfcTag>;
  SaveQuickhack?: (qh: QuickhackItem) => Promise<QuickhackItem>;
}

function getRfidNfcApi(): RfidNfcWailsApi | undefined {
  const win = window as unknown as { go?: { main?: { App?: RfidNfcWailsApi } } };
  return win.go?.main?.App;
}

export interface RfidNfcViewProps {
  deckStatus: DeckDeviceInfo;
  onSavedTagQuickhack?: (qh: QuickhackItem) => void;
  onSaveToEvidence?: (title: string, category: string, content: string) => void;
}

export function RfidNfcView({
  deckStatus,
  onSavedTagQuickhack,
  onSaveToEvidence,
}: RfidNfcViewProps): React.JSX.Element {
  const [rfidTag, setRfidTag] = useState<RfidNfcTag | null>(null);
  const [rfidWriteUid, setRfidWriteUid] = useState<string>('0A 1B 2C 3D 4E');
  const [rfidConfirmWrite, setRfidConfirmWrite] = useState<boolean>(false);

  const [nfcTag, setNfcTag] = useState<RfidNfcTag | null>(null);
  const [ndefType, setNdefType] = useState<'uri' | 'text' | 'raw_hex'>('uri');
  const [ndefContent, setNdefContent] = useState<string>('https://doubleagent.local/lab');
  const [ndefLang, setNdefLang] = useState<string>('en');
  const [nfcConfirmWrite, setNfcConfirmWrite] = useState<boolean>(false);

  const [msg, setMsg] = useState<{ kind: 'error' | 'success'; text: string } | null>(null);
  const [busy, setBusy] = useState<boolean>(false);

  const handleReadRfid = async () => {
    const api = getRfidNfcApi();
    if (!api?.ReadCyberdeckRfid125k) return;
    setBusy(true);
    setMsg(null);
    try {
      const tag = await api.ReadCyberdeckRfid125k();
      setRfidTag(tag);
      setRfidWriteUid(tag.uidHex);
      setMsg({
        kind: 'success',
        text: `Read 125 kHz ${tag.standard} tag UID ${tag.uidHex} (XOR checksum valid).`,
      });
    } catch (err: unknown) {
      setMsg({ kind: 'error', text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(false);
    }
  };

  const handleWriteRfid = async (e: React.FormEvent) => {
    e.preventDefault();
    const api = getRfidNfcApi();
    if (!api?.WriteCyberdeckRfid125k) return;
    setBusy(true);
    setMsg(null);
    try {
      const tag = await api.WriteCyberdeckRfid125k({
        standard: 'T5577',
        uidHex: rfidWriteUid,
        confirmWrite: rfidConfirmWrite,
      });
      setRfidTag(tag);
      setMsg({ kind: 'success', text: `Wrote 125 kHz T5577 UID ${tag.uidHex}.` });
    } catch (err: unknown) {
      setMsg({ kind: 'error', text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(false);
    }
  };

  const handleReadNfc = async () => {
    const api = getRfidNfcApi();
    if (!api?.ReadCyberdeckNfcTag) return;
    setBusy(true);
    setMsg(null);
    try {
      const tag = await api.ReadCyberdeckNfcTag();
      setNfcTag(tag);
      setMsg({
        kind: 'success',
        text: `Read 13.56 MHz ${tag.standard} tag UID ${tag.uidHex}.`,
      });
    } catch (err: unknown) {
      setMsg({ kind: 'error', text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(false);
    }
  };

  const handleWriteNfc = async (e: React.FormEvent) => {
    e.preventDefault();
    const api = getRfidNfcApi();
    if (!api?.WriteCyberdeckNfcNdef) return;
    setBusy(true);
    setMsg(null);
    try {
      const tag = await api.WriteCyberdeckNfcNdef({
        recordType: ndefType,
        content: ndefContent,
        language: ndefLang,
        confirmWrite: nfcConfirmWrite,
      });
      setNfcTag(tag);
      setMsg({ kind: 'success', text: `Wrote NDEF ${ndefType.toUpperCase()} record to NFC tag.` });
    } catch (err: unknown) {
      setMsg({ kind: 'error', text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(false);
    }
  };

  const handleBackupTagToVault = async (tag: RfidNfcTag) => {
    const api = getRfidNfcApi();
    if (!api?.SaveQuickhack) return;
    const isLF = tag.band === 'lf_125k';
    try {
      const saved = await api.SaveQuickhack({
        id: '',
        name: `${isLF ? 'RFID' : 'NFC'}: ${tag.standard} (${tag.uidHex})`,
        kind: isLF ? 'rfid' : 'nfc',
        category: isLF ? 'LF-RFID 125 KHZ' : 'HF-NFC 13.56 MHZ',
        description: `${tag.standard} UID ${tag.uidHex}${tag.ndefSummary ? ' · ' + tag.ndefSummary : ''}`,
        howItWorks: isLF
          ? `Stored 125 kHz EM4100 tag backup (Facility ${tag.facilityCode ?? 0}, Card ${tag.cardNumber ?? 0}).`
          : `Stored 13.56 MHz ${tag.standard} tag dump (ATQA ${tag.atqaHex || '-'}, SAK ${tag.sakHex || '-'}).`,
        setupNotes: isLF
          ? 'RDM6300 (read-only) or 125 kHz T5577 R/W module on configured RFID UART pins.'
          : 'PN532 transceiver in I2C mode (0x24) on configured SDA/SCL pins.',
        requiredModules: [isLF ? 'rfid' : 'nfc'],
        action: 'inspect',
        capture: {
          id: tag.id,
          kind: isLF ? 'rfid' : 'nfc',
          name: `${tag.standard} ${tag.uidHex}`,
          capturedAt: tag.readAt || new Date().toISOString(),
          protocol: tag.standard,
          address: tag.uidHex,
          rawHex: tag.rawHex || tag.uidHex,
        },
        tags: [isLF ? 'rfid' : 'nfc', 'backup'],
      });
      onSavedTagQuickhack?.(saved);
      setMsg({ kind: 'success', text: `Backed up tag "${saved.name}" to Vault.` });
    } catch (err: unknown) {
      setMsg({ kind: 'error', text: err instanceof Error ? err.message : String(err) });
    }
  };

  return (
    <div className="cyberdeck-rfid-wrap" role="region" aria-label="RFID and NFC Card Inspector">
      {msg && (
        <div className={`cyber-banner ${msg.kind === 'error' ? 'cyber-banner-error' : 'cyber-banner-success'}`}>
          <span>{msg.text}</span>
        </div>
      )}

      <div className="cyberdeck-rfid-grid">
        {/* LEFT CARD: 125 kHz LF-RFID (RDM6300 / T5577) */}
        <div className="cyber-hud-card cyberdeck-subcard">
          <div className="cyberdeck-subcard-title">
            <CyberIcon name="key" size={12} /> 125 KHZ LF-RFID (RDM6300 / T5577)
          </div>
          <div className="cyberdeck-slot-upload-row">
            <button
              type="button"
              className="cyber-btn cyber-btn-sm cyber-btn-primary"
              disabled={!deckStatus.connected || busy}
              onClick={() => void handleReadRfid()}
            >
              <CyberIcon name="radar" size={12} /> READ 125 KHZ TAG
            </button>
            {rfidTag && (
              <button
                type="button"
                className="cyber-hud-btn btn-sm"
                onClick={() => void handleBackupTagToVault(rfidTag)}
              >
                <CyberIcon name="save" size={12} /> BACKUP VAULT
              </button>
            )}
          </div>

          {rfidTag ? (
            <div className="cyberdeck-spec-table">
              <div className="spec-row">
                <span className="spec-key">Standard</span>
                <span className="spec-val">{rfidTag.standard}</span>
              </div>
              <div className="spec-row">
                <span className="spec-key">UID (5 Bytes)</span>
                <span className="spec-val">{rfidTag.uidHex}</span>
              </div>
              <div className="spec-row">
                <span className="spec-key">Facility / Card</span>
                <span className="spec-val">
                  FC {rfidTag.facilityCode ?? 0} · #{rfidTag.cardNumber ?? 0}
                </span>
              </div>
              <div className="spec-row">
                <span className="spec-key">XOR Checksum</span>
                <span className="spec-val">{rfidTag.checksumValid ? 'VALID' : 'INVALID'}</span>
              </div>
            </div>
          ) : (
            <span className="cyberdeck-muted-note">
              Present a 125 kHz EM4100 tag to the RDM6300 antenna and click READ.
            </span>
          )}

          <form className="cyberdeck-rfid-write-form" onSubmit={(e) => void handleWriteRfid(e)}>
            <div className="cyberdeck-section-kicker">WRITE TO T5577 BLANK TAG</div>
            <input
              type="text"
              className="cyber-hud-input"
              aria-label="T5577 UID Hex"
              placeholder="5-byte UID hex (e.g. 0A 1B 2C 3D 4E)"
              value={rfidWriteUid}
              onChange={(e) => setRfidWriteUid(e.target.value)}
            />
            <label className="cyberdeck-flash-checkbox">
              <input
                type="checkbox"
                checked={rfidConfirmWrite}
                onChange={(e) => setRfidConfirmWrite(e.target.checked)}
              />
              <span>Confirm write to writable T5577 blank tag</span>
            </label>
            <button
              type="submit"
              className="cyber-hud-btn btn-sm btn-danger"
              disabled={!deckStatus.connected || busy || !rfidConfirmWrite}
            >
              <CyberIcon name="upload" size={12} /> WRITE T5577
            </button>
          </form>
        </div>

        {/* RIGHT CARD: 13.56 MHz HF-NFC (PN532) */}
        <div className="cyber-hud-card cyberdeck-subcard">
          <div className="cyberdeck-subcard-title">
            <CyberIcon name="broadcast" size={12} /> 13.56 MHZ HF-NFC (PN532)
          </div>
          <div className="cyberdeck-slot-upload-row">
            <button
              type="button"
              className="cyber-btn cyber-btn-sm cyber-btn-primary"
              disabled={!deckStatus.connected || busy}
              onClick={() => void handleReadNfc()}
            >
              <CyberIcon name="radar" size={12} /> READ NFC TAG
            </button>
            {nfcTag && (
              <>
                <button
                  type="button"
                  className="cyber-hud-btn btn-sm"
                  onClick={() => void handleBackupTagToVault(nfcTag)}
                >
                  <CyberIcon name="save" size={12} /> BACKUP VAULT
                </button>
                {onSaveToEvidence && (
                  <button
                    type="button"
                    className="cyber-hud-btn btn-sm"
                    onClick={() =>
                      onSaveToEvidence(
                        `NFC Tag Dump: ${nfcTag.uidHex}`,
                        'Hardware & Signals',
                        `Standard: ${nfcTag.standard}\nUID: ${nfcTag.uidHex}\nATQA: ${nfcTag.atqaHex || '-'}\nSAK: ${nfcTag.sakHex || '-'}\nNDEF: ${nfcTag.ndefSummary || '-'}\n\nPages:\n${(nfcTag.pagesHex || []).join('\n')}`
                      )
                    }
                  >
                    <CyberIcon name="shield" size={12} /> EVIDENCE
                  </button>
                )}
              </>
            )}
          </div>

          {nfcTag ? (
            <>
              <div className="cyberdeck-spec-table">
                <div className="spec-row">
                  <span className="spec-key">Standard</span>
                  <span className="spec-val">{nfcTag.standard}</span>
                </div>
                <div className="spec-row">
                  <span className="spec-key">UID</span>
                  <span className="spec-val">{nfcTag.uidHex}</span>
                </div>
                <div className="spec-row">
                  <span className="spec-key">ATQA / SAK</span>
                  <span className="spec-val">
                    {nfcTag.atqaHex || '-'} / {nfcTag.sakHex || '-'}
                  </span>
                </div>
                {nfcTag.ndefSummary && (
                  <div className="spec-row">
                    <span className="spec-key">NDEF</span>
                    <span className="spec-val">{nfcTag.ndefSummary}</span>
                  </div>
                )}
              </div>
              {nfcTag.pagesHex && nfcTag.pagesHex.length > 0 && (
                <pre className="cyberdeck-tag-dump">{nfcTag.pagesHex.join('\n')}</pre>
              )}
            </>
          ) : (
            <span className="cyberdeck-muted-note">
              Place an NTAG21x or MIFARE Classic tag on the PN532 coil (I2C 0x24) and click READ.
            </span>
          )}

          <form className="cyberdeck-rfid-write-form" onSubmit={(e) => void handleWriteNfc(e)}>
            <div className="cyberdeck-section-kicker">WRITE NDEF RECORD (NTAG21x)</div>
            <div className="cyberdeck-slot-upload-row">
              <select
                className="cyber-hud-select"
                aria-label="NDEF Record Type"
                value={ndefType}
                onChange={(e) => setNdefType(e.target.value as 'uri' | 'text' | 'raw_hex')}
              >
                <option value="uri">URI / URL</option>
                <option value="text">Text</option>
                <option value="raw_hex">Raw Hex</option>
              </select>
              {ndefType === 'text' && (
                <input
                  type="text"
                  className="cyber-hud-input pin-input"
                  aria-label="NDEF Language"
                  value={ndefLang}
                  onChange={(e) => setNdefLang(e.target.value)}
                />
              )}
            </div>
            <input
              type="text"
              className="cyber-hud-input"
              aria-label="NDEF Record Content"
              placeholder="https://... or text payload"
              value={ndefContent}
              onChange={(e) => setNdefContent(e.target.value)}
            />
            <label className="cyberdeck-flash-checkbox">
              <input
                type="checkbox"
                checked={nfcConfirmWrite}
                onChange={(e) => setNfcConfirmWrite(e.target.checked)}
              />
              <span>Confirm write to writable NFC tag</span>
            </label>
            <button
              type="submit"
              className="cyber-hud-btn btn-sm btn-danger"
              disabled={!deckStatus.connected || busy || !nfcConfirmWrite}
            >
              <CyberIcon name="upload" size={12} /> WRITE NDEF
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
