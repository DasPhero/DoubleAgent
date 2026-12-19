import React, { useEffect, useState } from 'react';
import { CyberIcon } from './CyberIcon';
import type {
  DeckDeviceInfo,
  MifareDumpResult,
  MifareWriteMagicRequest,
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
  ReadCyberdeckMifareClassic?: (customKeys: string[]) => Promise<MifareDumpResult>;
  WriteCyberdeckMifareMagic?: (req: MifareWriteMagicRequest) => Promise<void>;
  FormatCyberdeckMifareDump?: (dump: MifareDumpResult) => Promise<string>;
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

  const [mifareCustomKeys, setMifareCustomKeys] = useState<string>('');
  const [mifareDump, setMifareDump] = useState<MifareDumpResult | null>(null);
  const [magicType, setMagicType] = useState<'gen2_cuid' | 'gen1a_backdoor'>('gen2_cuid');
  const [magicBlock0, setMagicBlock0] = useState<string>('04A23F11880804006263646566676869');
  const [magicConfirmWrite, setMagicConfirmWrite] = useState<boolean>(false);

  const [msg, setMsg] = useState<{ kind: 'error' | 'success'; text: string } | null>(null);
  const [busy, setBusy] = useState<boolean>(false);

  useEffect(() => {
    if (!msg || msg.kind !== 'success') return;
    const timer = window.setTimeout(() => setMsg(null), 4500);
    return () => window.clearTimeout(timer);
  }, [msg]);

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
      setRfidConfirmWrite(false); // one confirmation = one write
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
      setNfcConfirmWrite(false); // one confirmation = one write
      setBusy(false);
    }
  };

  const handleDumpMifare = async () => {
    const api = getRfidNfcApi();
    if (!api?.ReadCyberdeckMifareClassic) return;
    setBusy(true);
    setMsg(null);
    try {
      const keys = mifareCustomKeys
        .split(/[\s,;]+/)
        .map((s) => s.trim())
        .filter((s) => s.length === 12);
      const res = await api.ReadCyberdeckMifareClassic(keys);
      setMifareDump(res);
      if (res.sectors?.[0]?.blocks?.[0]) {
        setMagicBlock0(res.sectors[0].blocks[0]);
      }
      setMsg({ kind: 'success', text: res.summary });
    } catch (err: unknown) {
      setMsg({ kind: 'error', text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(false);
    }
  };

  const handleWriteMagic = async (e: React.FormEvent) => {
    e.preventDefault();
    const api = getRfidNfcApi();
    if (!api?.WriteCyberdeckMifareMagic) return;
    setBusy(true);
    setMsg(null);
    try {
      await api.WriteCyberdeckMifareMagic({
        magicType,
        block0Hex: magicBlock0,
        confirmWrite: magicConfirmWrite,
      });
      setMsg({
        kind: 'success',
        text: `Wrote BCC-verified Block 0 (${magicBlock0.slice(0, 8)}...) to ${magicType.toUpperCase()} Magic Card.`,
      });
    } catch (err: unknown) {
      setMsg({ kind: 'error', text: err instanceof Error ? err.message : String(err) });
    } finally {
      setMagicConfirmWrite(false); // one confirmation = one write
      setBusy(false);
    }
  };

  const handleBackupMifareToVault = async () => {
    const api = getRfidNfcApi();
    if (!api?.SaveQuickhack || !mifareDump) return;
    try {
      const saved = await api.SaveQuickhack({
        id: '',
        name: `MIFARE: ${mifareDump.cardType} (${mifareDump.uid})`,
        kind: 'nfc',
        category: 'MIFARE CLASSIC',
        description: `${mifareDump.cardType} UID ${mifareDump.uid} (${mifareDump.unlockedSectors}/${mifareDump.totalSectors} sectors unlocked)`,
        howItWorks: `PN532 MIFARE Classic sector dump stored in encrypted Vault. Block 0 ready for Gen2 CUID Magic Card clone.`,
        setupNotes: 'Requires PN532 in I2C mode (0x24). Writing UID requires a Gen2 CUID or Gen1A Magic Card.',
        requiredModules: ['nfc'],
        action: 'inspect',
        capture: {
          id: `mf-${Date.now()}`,
          kind: 'nfc',
          name: `${mifareDump.cardType} ${mifareDump.uid}`,
          capturedAt: new Date().toISOString(),
          protocol: mifareDump.cardType,
          address: mifareDump.uid,
          rawHex: mifareDump.mfdHex,
        },
        tags: ['nfc', 'mifare', 'dump'],
      });
      onSavedTagQuickhack?.(saved);
      setMsg({ kind: 'success', text: `Saved MIFARE dump "${saved.name}" to Vault.` });
    } catch (err: unknown) {
      setMsg({ kind: 'error', text: err instanceof Error ? err.message : String(err) });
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
        <div className={`cyberdeck-subview-toast cyber-banner ${msg.kind === 'error' ? 'cyber-banner-error' : 'cyber-banner-success'}`}>
          <span>{msg.text}</span>
          <button
            type="button"
            className="cyber-hud-btn btn-sm"
            onClick={() => setMsg(null)}
            aria-label="Dismiss message"
          >
            <CyberIcon name="close" size={11} />
          </button>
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

      {/* MIFARE CLASSIC 1K/4K SECTOR DUMP & MAGIC CARD CLONE (PN532) */}
      <div className="cyber-hud-card cyberdeck-subcard">
        <div className="cyberdeck-subcard-title">
          <CyberIcon name="shield" size={12} /> MIFARE CLASSIC 1K / 4K DUMP &amp; MAGIC CARD CLONE (PN532)
        </div>
        <div className="cyberdeck-slot-upload-row">
          <input
            type="text"
            className="cyber-hud-input"
            style={{ flex: 1, minWidth: '180px' }}
            aria-label="Custom MIFARE Keys"
            placeholder="Extra 6-byte keys hex (optional, space-separated)..."
            value={mifareCustomKeys}
            onChange={(e) => setMifareCustomKeys(e.target.value)}
          />
          <button
            type="button"
            className="cyber-btn cyber-btn-sm cyber-btn-primary"
            disabled={!deckStatus.connected || busy}
            onClick={() => void handleDumpMifare()}
          >
            <CyberIcon name="key" size={12} /> DUMP MIFARE 1K/4K
          </button>
          {mifareDump && (
            <>
              <button
                type="button"
                className="cyber-hud-btn btn-sm"
                onClick={() => void handleBackupMifareToVault()}
              >
                <CyberIcon name="save" size={12} /> BACKUP DUMP
              </button>
              {onSaveToEvidence && (
                <button
                  type="button"
                  className="cyber-hud-btn btn-sm"
                  onClick={async () => {
                    const api = getRfidNfcApi();
                    const formatted = api?.FormatCyberdeckMifareDump
                      ? await api.FormatCyberdeckMifareDump(mifareDump)
                      : mifareDump.mfdHex;
                    onSaveToEvidence(
                      `MIFARE Classic Dump: ${mifareDump.uid}`,
                      'Hardware & Signals',
                      formatted
                    );
                  }}
                >
                  <CyberIcon name="shield" size={12} /> EVIDENCE
                </button>
              )}
            </>
          )}
        </div>

        {mifareDump ? (
          <>
            <div className="cyber-telemetry-strip">
              <span className="cyber-telemetry-chip chip-cyan">{mifareDump.cardType}</span>
              <span className="cyber-telemetry-chip chip-cyan">UID: <strong>{mifareDump.uid}</strong></span>
              <span className="cyber-telemetry-chip chip-green">
                UNLOCKED: <strong>{mifareDump.unlockedSectors}/{mifareDump.totalSectors}</strong>
              </span>
              <span className="cyber-telemetry-chip chip-cyan">KEYS TESTED: {mifareDump.keysTested}</span>
            </div>
            <pre className="cyberdeck-tag-dump">
              {mifareDump.sectors
                .slice(0, 8)
                .map(
                  (s) =>
                    `S${String(s.sector).padStart(2, '0')} [${s.locked ? 'LOCKED' : `KeyA:${s.keyA}`}] B0:${s.blocks?.[0] || '-'}`
                )
                .join('\n')}
              {mifareDump.sectors.length > 8 ? `\n... (${mifareDump.sectors.length} total sectors in dump)` : ''}
            </pre>
          </>
        ) : (
          <span className="cyberdeck-muted-note">
            Probes MIFARE Classic 1K/4K sectors using public default keys (FFFFFFFFFFFF, A0A1A2A3A4A5, D3F7D3F7D3F7...) + any custom keys above.
          </span>
        )}

        <form className="cyberdeck-rfid-write-form" onSubmit={(e) => void handleWriteMagic(e)}>
          <div className="cyberdeck-section-kicker">CLONE BLOCK 0 TO MAGIC CARD (STRICT BCC CHECK)</div>
          <div className="cyberdeck-slot-upload-row">
            <select
              className="cyber-hud-select"
              aria-label="Magic Card Type"
              value={magicType}
              onChange={(e) => setMagicType(e.target.value as 'gen2_cuid' | 'gen1a_backdoor')}
            >
              <option value="gen2_cuid">Gen2 CUID (Direct Block 0)</option>
              <option value="gen1a_backdoor">Gen1A (Backdoor Magic)</option>
            </select>
            <input
              type="text"
              className="cyber-hud-input"
              style={{ flex: 1, minWidth: '220px' }}
              aria-label="Magic Block 0 Hex"
              placeholder="16-byte Block 0 hex (UID + BCC + SAK + ATQA + Manuf)"
              value={magicBlock0}
              onChange={(e) => setMagicBlock0(e.target.value)}
            />
          </div>
          <label className="cyberdeck-flash-checkbox">
            <input
              type="checkbox"
              checked={magicConfirmWrite}
              onChange={(e) => setMagicConfirmWrite(e.target.checked)}
            />
            <span>Confirm Magic Card Block 0 write (BCC checksum is strictly verified before transmit)</span>
          </label>
          <button
            type="submit"
            className="cyber-hud-btn btn-sm btn-danger"
            disabled={!deckStatus.connected || busy || !magicConfirmWrite}
          >
            <CyberIcon name="upload" size={12} /> WRITE MAGIC CARD BLOCK 0
          </button>
        </form>
      </div>
    </div>
  );
}
