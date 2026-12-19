import React, { useEffect, useState } from 'react';
import { CyberIcon } from './CyberIcon';
import type {
  BleDeviceEntry,
  BleGattCharacteristic,
  BleGattWriteRequest,
  DeckDeviceInfo,
  QuickhackItem,
  WifiAuditSummary,
  WifiDeauthRequest,
  WifiDeauthResult,
  WirelessHostStatus,
  ZigbeeScanResult,
} from '../types/cyberdeck';

interface WirelessWailsApi {
  DetectWirelessHostTools?: () => Promise<WirelessHostStatus>;
  RunCyberdeckWifiAudit?: (source: string, iface: string) => Promise<WifiAuditSummary>;
  FormatCyberdeckWifiReport?: (summary: WifiAuditSummary) => Promise<string>;
  RunCyberdeckWifiDeauth?: (req: WifiDeauthRequest) => Promise<WifiDeauthResult>;
  RunCyberdeckBleScan?: (source: string, durationS: number) => Promise<BleDeviceEntry[]>;
  InspectCyberdeckBleGatt?: (address: string) => Promise<BleGattCharacteristic[]>;
  WriteCyberdeckBleGatt?: (req: BleGattWriteRequest) => Promise<void>;
  RunCyberdeckZigbeeScan?: () => Promise<ZigbeeScanResult>;
  SaveQuickhack?: (qh: QuickhackItem) => Promise<QuickhackItem>;
}

function getWirelessApi(): WirelessWailsApi | undefined {
  const win = window as unknown as { go?: { main?: { App?: WirelessWailsApi } } };
  return win.go?.main?.App;
}

export interface WirelessAuditViewProps {
  deckStatus: DeckDeviceInfo;
  onSavedQuickhack?: (qh: QuickhackItem) => void;
  onSaveToEvidence?: (title: string, category: string, content: string) => void;
}

function riskToLedClass(risk: string): string {
  switch (risk) {
    case 'critical':
      return 'led-critical';
    case 'high':
      return 'led-high';
    case 'medium':
      return 'led-medium';
    case 'low':
      return 'led-active';
    default:
      return 'led-info';
  }
}

export function WirelessAuditView({
  deckStatus,
  onSavedQuickhack,
  onSaveToEvidence,
}: WirelessAuditViewProps): React.JSX.Element {
  const [hostStatus, setHostStatus] = useState<WirelessHostStatus | null>(null);
  const [wifiSource, setWifiSource] = useState<'deck' | 'host' | 'sim'>('deck');
  const [wifiIface, setWifiIface] = useState<string>('');
  const [wifiSummary, setWifiSummary] = useState<WifiAuditSummary | null>(null);

  const [bleSource, setBleSource] = useState<'deck' | 'host'>('deck');
  const [bleDevices, setBleDevices] = useState<BleDeviceEntry[]>([]);
  const [selectedBleAddr, setSelectedBleAddr] = useState<string>('');
  const [gattChars, setGattChars] = useState<BleGattCharacteristic[]>([]);
  const [writeCharUuid, setWriteCharUuid] = useState<string>('FFE1');
  const [writeServiceUuid, setWriteServiceUuid] = useState<string>('FFE0');
  const [writeHex, setWriteHex] = useState<string>('01 00');
  const [confirmBleWrite, setConfirmBleWrite] = useState<boolean>(false);

  const [zigbeeRes, setZigbeeRes] = useState<ZigbeeScanResult | null>(null);

  // Phase 6: active Wi-Fi deauthentication
  const [deauthBssid, setDeauthBssid] = useState<string>('');
  const [deauthClient, setDeauthClient] = useState<string>('');
  const [deauthChannel, setDeauthChannel] = useState<number>(6);
  const [deauthCount, setDeauthCount] = useState<number>(32);
  const [confirmDeauth, setConfirmDeauth] = useState<boolean>(false);
  const [deauthResult, setDeauthResult] = useState<WifiDeauthResult | null>(null);

  const [msg, setMsg] = useState<{ kind: 'error' | 'success'; text: string } | null>(null);
  const [busy, setBusy] = useState<boolean>(false);

  useEffect(() => {
    if (!msg || msg.kind !== 'success') return;
    const timer = window.setTimeout(() => setMsg(null), 4500);
    return () => window.clearTimeout(timer);
  }, [msg]);

  useEffect(() => {
    const api = getWirelessApi();
    if (!api?.DetectWirelessHostTools) return;
    void api.DetectWirelessHostTools().then((st) => {
      setHostStatus(st);
      if (st.wirelessInterfaces && st.wirelessInterfaces.length > 0) {
        setWifiIface(st.wirelessInterfaces[0]);
      }
    });
  }, []);

  const handleRunWifiAudit = async () => {
    const api = getWirelessApi();
    if (!api?.RunCyberdeckWifiAudit) return;
    setBusy(true);
    setMsg(null);
    try {
      const res = await api.RunCyberdeckWifiAudit(wifiSource, wifiIface);
      setWifiSummary(res);
      setMsg({
        kind: 'success',
        text: `Surveyed ${res.totalAps} AP(s) (2.4 GHz: ${res.band24Count}, 5 GHz: ${res.band5Count}, PMF: ${res.pmfProtectedCount}).`,
      });
    } catch (err: unknown) {
      setMsg({ kind: 'error', text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(false);
    }
  };

  const handleExportWifiEvidence = async () => {
    const api = getWirelessApi();
    if (!wifiSummary || !onSaveToEvidence) return;
    const md = api?.FormatCyberdeckWifiReport
      ? await api.FormatCyberdeckWifiReport(wifiSummary)
      : JSON.stringify(wifiSummary, null, 2);
    onSaveToEvidence(
      `Wi-Fi Security Posture Audit (${wifiSummary.source})`,
      'Wireless',
      md
    );
    setMsg({ kind: 'success', text: 'Saved Wi-Fi security posture report to Evidence Vault.' });
  };

  const targetDeauthFromAp = (bssid: string, channel: number) => {
    setConfirmDeauth(false); // a new target always needs a fresh authorization
    setDeauthBssid(bssid);
    if (channel >= 1 && channel <= 14) {
      setDeauthChannel(channel);
    }
    setMsg({ kind: 'success', text: `Loaded ${bssid} (Ch ${channel}) as deauth target. Confirm authorization to transmit.` });
  };

  const handleDeauth = async (e: React.FormEvent) => {
    e.preventDefault();
    const api = getWirelessApi();
    if (!api?.RunCyberdeckWifiDeauth || !deauthBssid) return;
    setBusy(true);
    setMsg(null);
    try {
      const res = await api.RunCyberdeckWifiDeauth({
        bssid: deauthBssid,
        clientMac: deauthClient,
        channel: deauthChannel,
        count: deauthCount,
        confirmDeauth,
      });
      setDeauthResult(res);
      setMsg({
        kind: 'success',
        text: `Transmitted ${res.framesSent} deauth frame(s) on channel ${res.channel} against ${res.bssid}${
          res.broadcast ? ' (all clients)' : ` (client ${res.clientMac})`
        }.`,
      });
    } catch (err: unknown) {
      setMsg({ kind: 'error', text: err instanceof Error ? err.message : String(err) });
    } finally {
      setConfirmDeauth(false); // one confirmation = one burst
      setBusy(false);
    }
  };

  const handleSaveDeauthQuickhack = async () => {
    const api = getWirelessApi();
    if (!api?.SaveQuickhack || !deauthBssid) return;
    const broadcast = deauthClient.trim() === '';
    try {
      const saved = await api.SaveQuickhack({
        id: '',
        name: `Wi-Fi Deauth: ${deauthBssid} (Ch ${deauthChannel})`,
        kind: 'wifi',
        category: 'Wi-Fi Deauth',
        description: `Deauthenticate ${broadcast ? 'all clients' : deauthClient} of AP ${deauthBssid} on channel ${deauthChannel}.`,
        howItWorks: `Transmits ${deauthCount} raw 802.11 deauthentication frames via the ESP32/ESP8266 radio against ${deauthBssid}. Ineffective where the AP enforces 802.11w PMF.`,
        setupNotes: 'Authorized engagements only. Requires an ESP32, ESP32-C6, or ESP8266 board in range of the target AP.',
        requiredModules: ['wifi'],
        action: 'replay',
        activeTx: true,
        parameters: {
          bssid: deauthBssid,
          client_mac: broadcast ? 'FF:FF:FF:FF:FF:FF' : deauthClient,
          channel: String(deauthChannel),
          count: String(deauthCount),
        },
        tags: ['wifi', 'deauth', 'custom'],
      });
      onSavedQuickhack?.(saved);
      setMsg({ kind: 'success', text: `Saved Wi-Fi deauth command "${saved.name}" to Quickhacks.` });
    } catch (err: unknown) {
      setMsg({ kind: 'error', text: err instanceof Error ? err.message : String(err) });
    }
  };

  const handleBleScan = async () => {
    const api = getWirelessApi();
    if (!api?.RunCyberdeckBleScan) return;
    setBusy(true);
    setMsg(null);
    try {
      const devs = await api.RunCyberdeckBleScan(bleSource, 5);
      setBleDevices(devs || []);
      if (devs && devs.length > 0) {
        setSelectedBleAddr(devs[0].address);
      }
      setMsg({ kind: 'success', text: `Discovered ${(devs || []).length} BLE peripheral(s).` });
    } catch (err: unknown) {
      setMsg({ kind: 'error', text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(false);
    }
  };

  const handleInspectGatt = async (addr: string) => {
    const api = getWirelessApi();
    if (!api?.InspectCyberdeckBleGatt || !addr) return;
    setBusy(true);
    setMsg(null);
    try {
      const chars = await api.InspectCyberdeckBleGatt(addr);
      setGattChars(chars || []);
      const writable = (chars || []).find((c) => c.properties.includes('write'));
      if (writable) {
        setWriteServiceUuid(writable.serviceUuid);
        setWriteCharUuid(writable.charUuid);
      }
      setMsg({ kind: 'success', text: `Enumerated ${(chars || []).length} GATT characteristic(s) on ${addr}.` });
    } catch (err: unknown) {
      setMsg({ kind: 'error', text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(false);
    }
  };

  const handleWriteGatt = async (e: React.FormEvent) => {
    e.preventDefault();
    const api = getWirelessApi();
    if (!api?.WriteCyberdeckBleGatt || !selectedBleAddr) return;
    setBusy(true);
    setMsg(null);
    try {
      await api.WriteCyberdeckBleGatt({
        address: selectedBleAddr,
        serviceUuid: writeServiceUuid,
        charUuid: writeCharUuid,
        valueHex: writeHex,
        confirmWrite: confirmBleWrite,
      });
      setMsg({ kind: 'success', text: `Wrote ${writeHex} to ${selectedBleAddr} characteristic ${writeCharUuid}.` });
    } catch (err: unknown) {
      setMsg({ kind: 'error', text: err instanceof Error ? err.message : String(err) });
    } finally {
      setConfirmBleWrite(false);
      setBusy(false);
    }
  };

  const handleSaveBleQuickhack = async () => {
    const api = getWirelessApi();
    if (!api?.SaveQuickhack || !selectedBleAddr) return;
    try {
      const saved = await api.SaveQuickhack({
        id: '',
        name: `BLE GATT: ${selectedBleAddr} (${writeCharUuid})`,
        kind: 'ble',
        category: 'BLE GATT',
        description: `Write ${writeHex} to BLE device ${selectedBleAddr} (Service ${writeServiceUuid} / Char ${writeCharUuid}).`,
        howItWorks: `Connects via ESP32/ESP32-C6 BLE central and writes verified hex payload [${writeHex}] to characteristic ${writeCharUuid}.`,
        setupNotes: 'Requires ESP32 or ESP32-C6 board within BLE range of the authorized target peripheral.',
        requiredModules: ['ble'],
        action: 'replay',
        activeTx: true,
        parameters: {
          address: selectedBleAddr,
          service_uuid: writeServiceUuid,
          char_uuid: writeCharUuid,
          value_hex: writeHex,
        },
        tags: ['ble', 'gatt', 'custom'],
      });
      onSavedQuickhack?.(saved);
      setMsg({ kind: 'success', text: `Saved BLE GATT command "${saved.name}" to Quickhacks.` });
    } catch (err: unknown) {
      setMsg({ kind: 'error', text: err instanceof Error ? err.message : String(err) });
    }
  };

  const handleZigbeeScan = async () => {
    const api = getWirelessApi();
    if (!api?.RunCyberdeckZigbeeScan) return;
    setBusy(true);
    setMsg(null);
    try {
      const res = await api.RunCyberdeckZigbeeScan();
      setZigbeeRes(res);
      setMsg({
        kind: 'success',
        text: `Scanned IEEE 802.15.4 channels 11..26 (${res.totalBeacons} beacon(s) detected).`,
      });
    } catch (err: unknown) {
      setMsg({ kind: 'error', text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(false);
    }
  };

  const hasZigbee = (deckStatus.modules || []).includes('zigbee');

  return (
    <div className="cyberdeck-wireless-wrap" role="region" aria-label="Wireless Security Audit, BLE GATT and 802.15.4 Recon">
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

      {/* 1. Wi-Fi Security Posture Audit */}
      <div className="cyber-hud-card cyberdeck-subcard">
        <div className="cyberdeck-wireless-card-head">
          <div className="cyberdeck-subcard-title">
            <CyberIcon name="radar" size={12} /> WI-FI SECURITY POSTURE AUDIT (2.4 / 5 GHZ)
          </div>
          <div className="cyberdeck-sdr-inputs">
            <select
              className="cyber-hud-select"
              aria-label="Wi-Fi Audit Source"
              value={wifiSource}
              onChange={(e) => setWifiSource(e.target.value as 'deck' | 'host' | 'sim')}
            >
              <option value="deck">Connected ESP32 / C6 (2.4 GHz)</option>
              <option value="host">Host / Remote Daemon Linux Adapter (2.4 + 5 GHz)</option>
              <option value="sim">SIM (Dual-Band Preview)</option>
            </select>
            {wifiSource === 'host' && (
              <select
                className="cyber-hud-select"
                aria-label="Linux Wireless Interface"
                value={wifiIface}
                onChange={(e) => setWifiIface(e.target.value)}
              >
                <option value="">Auto interface</option>
                {(hostStatus?.wirelessInterfaces || []).map((ifName) => (
                  <option key={ifName} value={ifName}>
                    {ifName}
                  </option>
                ))}
              </select>
            )}
            <button
              type="button"
              className="cyber-hud-btn btn-sm btn-primary"
              disabled={busy || (wifiSource === 'deck' && !deckStatus.connected)}
              onClick={() => void handleRunWifiAudit()}
            >
              <CyberIcon name="search" size={12} /> RUN WI-FI AUDIT
            </button>
            {wifiSummary && onSaveToEvidence && (
              <button
                type="button"
                className="cyber-hud-btn btn-sm"
                onClick={() => void handleExportWifiEvidence()}
              >
                <CyberIcon name="shield" size={12} /> EVIDENCE
              </button>
            )}
          </div>
        </div>

        {hostStatus && !hostStatus.linuxHost && wifiSource === 'host' && (
          <div className="cyberdeck-muted-note">{hostStatus.setupHint}</div>
        )}

        {wifiSummary && (
          <>
            <div className="cyber-telemetry-strip">
              <span className="cyber-telemetry-chip chip-cyan">APs: <strong>{wifiSummary.totalAps}</strong></span>
              <span className="cyber-telemetry-chip chip-cyan">2.4G: <strong>{wifiSummary.band24Count}</strong></span>
              <span className="cyber-telemetry-chip chip-cyan">5G: <strong>{wifiSummary.band5Count}</strong></span>
              <span className="cyber-telemetry-chip chip-green">PMF: <strong>{wifiSummary.pmfProtectedCount}</strong></span>
              <span className="cyber-telemetry-chip chip-amber">WEAK: <strong>{wifiSummary.weakSecurityCount}</strong></span>
            </div>

            <div className="cyberdeck-wifi-table">
              {wifiSummary.accessPoints.map((ap) => (
                <div key={`${ap.bssid}-${ap.channel}`} className="cyberdeck-wifi-row">
                  <div className="wifi-ssid">
                    <span className={`status-led led-sm ${riskToLedClass(ap.riskLevel)}`} />
                    <strong>{ap.ssid}</strong>
                    <span className="wifi-bssid">{ap.bssid}</span>
                  </div>
                  <span className="wifi-meta">{ap.band} Ch {ap.channel} · {ap.rssi} dBm</span>
                  <span className="wifi-sec">
                    {ap.security} · PMF:{ap.pmf}
                    {ap.wpsEnabled ? ' · WPS' : ''}
                  </span>
                  <span className="wifi-note">{(ap.auditNotes || [])[0] || ''}</span>
                </div>
              ))}
            </div>
          </>
        )}
      </div>

      {/* 1b. Active Wi-Fi Deauthentication (F-50 Phase 6) */}
      <div className="cyber-hud-card cyberdeck-subcard">
        <div className="cyberdeck-subcard-title">
          <CyberIcon name="broadcast" size={12} /> ACTIVE WI-FI DEAUTHENTICATION (2.4 GHZ)
        </div>
        <div className="cyberdeck-muted-note">
          Transmits raw 802.11 deauth frames via the ESP32 / ESP8266 radio to disconnect clients
          from an AP. Authorized engagements only. Ineffective against APs that enforce 802.11w PMF.
          The audit above flags which APs enforce it.
        </div>

        <form className="cyberdeck-rfid-write-form" onSubmit={(e) => void handleDeauth(e)}>
          {wifiSummary && wifiSummary.accessPoints.length > 0 && (
            <select
              className="cyber-hud-select"
              aria-label="Deauth Target From Scan"
              value={deauthBssid}
              onChange={(e) => {
                const ap = wifiSummary.accessPoints.find((a) => a.bssid === e.target.value);
                if (ap) targetDeauthFromAp(ap.bssid, ap.channel);
              }}
            >
              <option value="">Select a surveyed AP as target...</option>
              {wifiSummary.accessPoints
                .filter((ap) => ap.band === '2.4 GHz')
                .map((ap) => (
                  <option key={`${ap.bssid}-${ap.channel}`} value={ap.bssid}>
                    {ap.ssid} · {ap.bssid} · Ch {ap.channel}
                  </option>
                ))}
            </select>
          )}

          <div className="cyberdeck-slot-upload-row">
            <input
              type="text"
              className="cyber-hud-input"
              aria-label="Target BSSID"
              placeholder="Target BSSID (AA:BB:CC:DD:EE:FF)"
              value={deauthBssid}
              onChange={(e) => {
                  setConfirmDeauth(false);
                  setDeauthBssid(e.target.value);
                }}
            />
            <input
              type="text"
              className="cyber-hud-input"
              aria-label="Client MAC"
              placeholder="Client MAC (blank = all)"
              value={deauthClient}
              onChange={(e) => {
                setConfirmDeauth(false);
                setDeauthClient(e.target.value);
              }}
            />
          </div>
          <div className="cyberdeck-slot-upload-row">
            <label className="cyberdeck-labeled-field">
              <span>Channel (1-14)</span>
              <input
                type="number"
                className="cyber-hud-input pin-input"
                aria-label="Channel"
                min={1}
                max={14}
                value={deauthChannel}
                onChange={(e) => {
                  setConfirmDeauth(false);
                  setDeauthChannel(Number(e.target.value));
                }}
              />
            </label>
            <label className="cyberdeck-labeled-field">
              <span>Frames (1-1024)</span>
              <input
                type="number"
                className="cyber-hud-input pin-input"
                aria-label="Frame Count"
                min={1}
                max={1024}
                value={deauthCount}
                onChange={(e) => setDeauthCount(Number(e.target.value))}
              />
            </label>
          </div>

          <label className="cyberdeck-flash-checkbox">
            <input
              type="checkbox"
              checked={confirmDeauth}
              onChange={(e) => setConfirmDeauth(e.target.checked)}
            />
            <span>I am authorized to deauthenticate clients of this AP</span>
          </label>

          <div className="cyberdeck-slot-upload-row">
            <button
              type="submit"
              className="cyber-hud-btn btn-sm btn-danger"
              disabled={busy || !confirmDeauth || !deauthBssid || !deckStatus.connected}
            >
              <CyberIcon name="broadcast" size={12} /> RUN DEAUTH
            </button>
            <button
              type="button"
              className="cyber-hud-btn btn-sm"
              disabled={busy || !deauthBssid}
              onClick={() => void handleSaveDeauthQuickhack()}
            >
              <CyberIcon name="save" size={12} /> SAVE AS QUICKHACK
            </button>
          </div>
        </form>

        {deauthResult && (
          <div className="cyber-telemetry-strip">
            <span className="cyber-telemetry-chip chip-amber">
              FRAMES: <strong>{deauthResult.framesSent}</strong>
            </span>
            <span className="cyber-telemetry-chip chip-cyan">
              CH: <strong>{deauthResult.channel}</strong>
            </span>
            <span className="cyber-telemetry-chip chip-cyan">
              TARGET: <strong>{deauthResult.broadcast ? 'ALL CLIENTS' : deauthResult.clientMac}</strong>
            </span>
          </div>
        )}
      </div>

      {/* 2. BLE Explorer & GATT Inspector + 3. ESP32-C6 802.15.4 Recon */}
      <div className="cyberdeck-rfid-grid">
        <div className="cyber-hud-card cyberdeck-subcard">
          <div className="cyberdeck-subcard-title">
            <CyberIcon name="broadcast" size={12} /> BLUETOOTH / BLE GATT EXPLORER
          </div>
          <div className="cyberdeck-slot-upload-row">
            <select
              className="cyber-hud-select"
              aria-label="BLE Scan Source"
              value={bleSource}
              onChange={(e) => setBleSource(e.target.value as 'deck' | 'host')}
            >
              <option value="deck">ESP32 / ESP32-C6 Deck</option>
              <option value="host">Linux Host / Remote Daemon HCI</option>
            </select>
            <button
              type="button"
              className="cyber-hud-btn btn-sm btn-primary"
              disabled={busy || (bleSource === 'deck' && !deckStatus.connected)}
              onClick={() => void handleBleScan()}
            >
              SCAN BLE
            </button>
            <button
              type="button"
              className="cyber-hud-btn btn-sm"
              disabled={busy || !selectedBleAddr || !deckStatus.connected}
              onClick={() => void handleInspectGatt(selectedBleAddr)}
            >
              INSPECT GATT
            </button>
          </div>

          <div className="cyberdeck-recent-list">
            {bleDevices.length === 0 ? (
              <span className="cyberdeck-muted-note">Scan nearby BLE peripherals to inspect GATT services.</span>
            ) : (
              bleDevices.map((d) => (
                <button
                  key={d.address}
                  type="button"
                  className={`cyberdeck-recent-pill ${selectedBleAddr === d.address ? 'active' : ''}`}
                  onClick={() => {
                    setConfirmBleWrite(false);
                    setSelectedBleAddr(d.address);
                  }}
                >
                  <span>{d.name} ({d.address})</span>
                  <span>{d.rssi} dBm</span>
                </button>
              ))
            )}
          </div>

          {gattChars.length > 0 && (
            <>
              <div className="cyberdeck-recent-list">
                {gattChars.map((c) => (
                  <div key={`${c.serviceUuid}-${c.charUuid}`} className="cyberdeck-slot-chip occupied">
                    <span className="slot-idx">{c.charUuid}</span>
                    <span className="slot-name">
                      {c.knownName} ({c.properties.join('/')}) = {c.valueHex || '-'}
                    </span>
                  </div>
                ))}
              </div>
              <form className="cyberdeck-rfid-write-form" onSubmit={(e) => void handleWriteGatt(e)}>
                <div className="cyberdeck-slot-upload-row">
                  <input
                    type="text"
                    className="cyber-hud-input pin-input"
                    aria-label="GATT Characteristic UUID"
                    value={writeCharUuid}
                    onChange={(e) => setWriteCharUuid(e.target.value)}
                  />
                  <input
                    type="text"
                    className="cyber-hud-input"
                    aria-label="GATT Write Hex"
                    value={writeHex}
                    onChange={(e) => setWriteHex(e.target.value)}
                  />
                </div>
                <label className="cyberdeck-flash-checkbox">
                  <input
                    type="checkbox"
                    checked={confirmBleWrite}
                    onChange={(e) => setConfirmBleWrite(e.target.checked)}
                  />
                  <span>Confirm GATT write on authorized BLE device</span>
                </label>
                <div className="cyberdeck-slot-upload-row">
                  <button
                    type="submit"
                    className="cyber-hud-btn btn-sm btn-danger"
                    disabled={busy || !confirmBleWrite || !selectedBleAddr}
                  >
                    WRITE GATT
                  </button>
                  <button
                    type="button"
                    className="cyber-hud-btn btn-sm"
                    disabled={busy || !selectedBleAddr}
                    onClick={() => void handleSaveBleQuickhack()}
                  >
                    <CyberIcon name="save" size={12} /> SAVE AS QUICKHACK
                  </button>
                </div>
              </form>
            </>
          )}
        </div>

        <div className="cyber-hud-card cyberdeck-subcard">
          <div className="cyberdeck-subcard-title">
            <CyberIcon name="network" size={12} /> IEEE 802.15.4 / ZIGBEE / THREAD (ESP32-C6)
          </div>
          <button
            type="button"
            className="cyber-hud-btn btn-sm btn-primary"
            disabled={busy || !deckStatus.connected || !hasZigbee}
            onClick={() => void handleZigbeeScan()}
          >
            SCAN CHANNELS 11..26
          </button>
          {!hasZigbee && (
            <span className="cyberdeck-muted-note">
              Connect an ESP32-C6 board (native 802.15.4 radio) or simulate ESP32-C6 to scan Zigbee/Thread channels.
            </span>
          )}
          {zigbeeRes && (
            <div className="cyberdeck-zigbee-grid">
              {zigbeeRes.channels.map((c) => {
                const pct = Math.max(8, Math.min(100, (c.energyDbm + 100) * 2));
                return (
                  <div
                    key={c.channel}
                    className={`cyberdeck-zb-bar ${c.beaconCount > 0 ? 'active' : ''}`}
                    title={`CH ${c.channel} (${c.freqMHz} MHz): ${c.energyDbm} dBm · ${c.protocolHint}${
                      c.panIds && c.panIds.length > 0 ? ' · PAN ' + c.panIds.join(',') : ''
                    }`}
                  >
                    <div className="zb-fill" style={{ height: `${pct}%` }} />
                    <span className="zb-ch">{c.channel}</span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
