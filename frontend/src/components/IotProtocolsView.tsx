import React, { useEffect, useState } from 'react';
import { CyberIcon } from './CyberIcon';
import type {
  DeckDeviceInfo,
  LoRaAirtimeResult,
  LoRaConfig,
  LoRaPacket,
  LoRaTxRequest,
  Nrf24Packet,
  Nrf24ScanResult,
  Nrf24TxRequest,
  PassiveIotDiscoveryResult,
  SmartMeterReading,
} from '../types/cyberdeck';

interface IotProtocolsWailsApi {
  RunCyberdeckPassiveIotDiscovery?: (timeoutSec: number, simulate: boolean) => Promise<PassiveIotDiscoveryResult>;
  ParseCyberdeckWMBusFrame?: (hexStr: string) => Promise<SmartMeterReading>;
  ListCyberdeckSampleSmartMeters?: () => Promise<SmartMeterReading[]>;
  ComputeCyberdeckLoRaAirtime?: (cfg: LoRaConfig, payloadBytes: number) => Promise<LoRaAirtimeResult>;
  ParseCyberdeckLoRaFrame?: (
    hexStr: string,
    freqMHz: number,
    rssi: number,
    snr: number,
    syncWordHex: string
  ) => Promise<LoRaPacket>;
  RunCyberdeckLoRaScan?: (cfg: LoRaConfig) => Promise<LoRaPacket[]>;
  SendCyberdeckLoRaPacket?: (req: LoRaTxRequest) => Promise<LoRaPacket>;
  RunCyberdeckNrf24Scan?: () => Promise<Nrf24ScanResult>;
  ParseCyberdeckNrf24Packet?: (
    addrHex: string,
    payloadHex: string,
    channel: number,
    dataRate: string
  ) => Promise<Nrf24Packet>;
  SendCyberdeckNrf24Packet?: (req: Nrf24TxRequest) => Promise<Nrf24Packet>;
}

function getIotApi(): IotProtocolsWailsApi | undefined {
  const win = window as unknown as { go?: { main?: { App?: IotProtocolsWailsApi } } };
  return win.go?.main?.App;
}

export interface IotProtocolsViewProps {
  mode: 'iot-discovery' | 'lora-nrf24';
  deckStatus: DeckDeviceInfo;
  onSaveToEvidence?: (title: string, category: string, content: string) => void;
}

export const IotProtocolsView: React.FC<IotProtocolsViewProps> = ({
  mode,
  deckStatus,
  onSaveToEvidence,
}) => {
  // --- Passive LAN / IoT Discovery state ---
  const [iotTimeoutSec, setIotTimeoutSec] = useState<number>(3);
  const [iotResult, setIotResult] = useState<PassiveIotDiscoveryResult | null>(null);
  const [iotFilter, setIotFilter] = useState<string>('all');
  const [copiedEndpoint, setCopiedEndpoint] = useState<string>('');

  // --- LoRa / nRF24 / Smart Meter sub-tab ---
  const [rfTab, setRfTab] = useState<'smartmeter' | 'lora' | 'nrf24'>('smartmeter');

  // Smart Meter (wM-Bus)
  const [wmbusHex, setWmbusHex] = useState<string>(
    '19 44 2D 2C 78 56 34 12 01 16 7A 12 00 00 00 04 13 6E A5 00 00 02 5B 18 00'
  );
  const [meterList, setMeterList] = useState<SmartMeterReading[]>([]);

  // LoRa / LoRaWAN / Meshtastic
  const [loraFreqMHz, setLoraFreqMHz] = useState<number>(868.1);
  const [loraSF, setLoraSF] = useState<number>(7);
  const [loraBW, setLoraBW] = useState<number>(125);
  const [loraCR, setLoraCR] = useState<number>(5);
  const [loraSyncWord, setLoraSyncWord] = useState<string>('0x34');
  const [loraAirtime, setLoraAirtime] = useState<LoRaAirtimeResult | null>(null);
  const [loraPackets, setLoraPackets] = useState<LoRaPacket[]>([]);
  const [loraHexInput, setLoraHexInput] = useState<string>(
    '40 4B 1A 01 26 80 2A 00 01 7A 9C 3E 11 55 88 99 AA BB'
  );
  const [loraTxText, setLoraTxText] = useState<string>('');

  // nRF24L01+ Enhanced ShockBurst
  const [nrfScan, setNrfScan] = useState<Nrf24ScanResult | null>(null);
  const [nrfChannel, setNrfChannel] = useState<number>(76);
  const [nrfAddress, setNrfAddress] = useState<string>('E7:E7:E7:E7:E7');
  const [nrfRate, setNrfRate] = useState<string>('2M');
  const [nrfPayloadHex, setNrfPayloadHex] = useState<string>('00 C1 00 04 00 00 00 00 00 3B');
  const [nrfParsed, setNrfParsed] = useState<Nrf24Packet | null>(null);

  const [busy, setBusy] = useState<boolean>(false);
  const [statusMsg, setStatusMsg] = useState<{ kind: 'error' | 'success'; text: string } | null>(null);

  useEffect(() => {
    if (mode !== 'lora-nrf24' || rfTab !== 'lora') return;
    const api = getIotApi();
    if (!api?.ComputeCyberdeckLoRaAirtime) return;
    const hexBytes = Math.max(1, Math.floor(loraHexInput.replace(/\s+/g, '').length / 2));
    void api
      .ComputeCyberdeckLoRaAirtime(
        {
          frequencyMHz: loraFreqMHz,
          spreadingFactor: loraSF,
          bandwidthKHz: loraBW,
          codingRate: loraCR,
          syncWordHex: loraSyncWord,
        },
        hexBytes
      )
      .then(setLoraAirtime)
      .catch(() => setLoraAirtime(null));
  }, [mode, rfTab, loraFreqMHz, loraSF, loraBW, loraCR, loraSyncWord, loraHexInput]);

  // --- Handlers ---
  const handleRunIotDiscovery = async (simulate: boolean) => {
    const api = getIotApi();
    if (!api?.RunCyberdeckPassiveIotDiscovery) return;
    setBusy(true);
    setStatusMsg(null);
    try {
      const res = await api.RunCyberdeckPassiveIotDiscovery(iotTimeoutSec, simulate);
      setIotResult(res);
      setStatusMsg({ kind: 'success', text: res.summary });
    } catch (err: unknown) {
      setStatusMsg({ kind: 'error', text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(false);
    }
  };

  const handleParseWMBus = async () => {
    const api = getIotApi();
    if (!api?.ParseCyberdeckWMBusFrame) return;
    setStatusMsg(null);
    try {
      const r = await api.ParseCyberdeckWMBusFrame(wmbusHex);
      setMeterList((prev) => [r, ...prev.slice(0, 19)]);
      setStatusMsg({ kind: 'success', text: r.summary });
    } catch (err: unknown) {
      setStatusMsg({ kind: 'error', text: err instanceof Error ? err.message : String(err) });
    }
  };

  const handleLoadSampleMeters = async () => {
    const api = getIotApi();
    if (!api?.ListCyberdeckSampleSmartMeters) return;
    const list = await api.ListCyberdeckSampleSmartMeters();
    setMeterList(list || []);
    setStatusMsg({ kind: 'success', text: `Loaded ${(list || []).length} sample Wireless M-Bus 868 MHz meter frames.` });
  };

  const handleLoRaScan = async () => {
    const api = getIotApi();
    if (!api?.RunCyberdeckLoRaScan) return;
    setBusy(true);
    setStatusMsg(null);
    try {
      const pkts = await api.RunCyberdeckLoRaScan({
        frequencyMHz: loraFreqMHz,
        spreadingFactor: loraSF,
        bandwidthKHz: loraBW,
        codingRate: loraCR,
        syncWordHex: loraSyncWord,
      });
      setLoraPackets(pkts || []);
      setStatusMsg({ kind: 'success', text: `Captured ${(pkts || []).length} LoRa frame(s) on ${loraFreqMHz} MHz.` });
    } catch (err: unknown) {
      setStatusMsg({ kind: 'error', text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(false);
    }
  };

  const handleDissectLoRaHex = async () => {
    const api = getIotApi();
    if (!api?.ParseCyberdeckLoRaFrame) return;
    setStatusMsg(null);
    try {
      const pkt = await api.ParseCyberdeckLoRaFrame(loraHexInput, loraFreqMHz, -75, 8.0, loraSyncWord);
      setLoraPackets((prev) => [pkt, ...prev.slice(0, 19)]);
      setStatusMsg({ kind: 'success', text: pkt.summary });
    } catch (err: unknown) {
      setStatusMsg({ kind: 'error', text: err instanceof Error ? err.message : String(err) });
    }
  };

  const handleLoRaTx = async () => {
    const api = getIotApi();
    if (!api?.SendCyberdeckLoRaPacket) return;
    setBusy(true);
    setStatusMsg(null);
    try {
      const pkt = await api.SendCyberdeckLoRaPacket({
        config: {
          frequencyMHz: loraFreqMHz,
          spreadingFactor: loraSF,
          bandwidthKHz: loraBW,
          codingRate: loraCR,
          syncWordHex: loraSyncWord,
          txPowerDbm: 14,
        },
        payloadHex: loraTxText.trim() ? '' : loraHexInput,
        payloadText: loraTxText.trim(),
      });
      setStatusMsg({ kind: 'success', text: `Transmitted LoRa frame: ${pkt.summary}` });
    } catch (err: unknown) {
      setStatusMsg({ kind: 'error', text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(false);
    }
  };

  const handleNrfScan = async () => {
    const api = getIotApi();
    if (!api?.RunCyberdeckNrf24Scan) return;
    setBusy(true);
    setStatusMsg(null);
    try {
      const res = await api.RunCyberdeckNrf24Scan();
      setNrfScan(res);
      setStatusMsg({ kind: 'success', text: res.summary });
    } catch (err: unknown) {
      setStatusMsg({ kind: 'error', text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(false);
    }
  };

  const handleNrfDissect = async () => {
    const api = getIotApi();
    if (!api?.ParseCyberdeckNrf24Packet) return;
    setStatusMsg(null);
    try {
      const pkt = await api.ParseCyberdeckNrf24Packet(nrfAddress, nrfPayloadHex, nrfChannel, nrfRate);
      setNrfParsed(pkt);
      setStatusMsg({ kind: 'success', text: pkt.summary });
    } catch (err: unknown) {
      setStatusMsg({ kind: 'error', text: err instanceof Error ? err.message : String(err) });
    }
  };

  const handleNrfTx = async () => {
    const api = getIotApi();
    if (!api?.SendCyberdeckNrf24Packet) return;
    setBusy(true);
    setStatusMsg(null);
    try {
      const pkt = await api.SendCyberdeckNrf24Packet({
        channel: nrfChannel,
        addressHex: nrfAddress,
        dataRate: nrfRate,
        payloadHex: nrfPayloadHex,
      });
      setNrfParsed(pkt);
      setStatusMsg({ kind: 'success', text: `Transmitted nRF24 ESB frame: ${pkt.summary}` });
    } catch (err: unknown) {
      setStatusMsg({ kind: 'error', text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(false);
    }
  };

  if (mode === 'iot-discovery') {
    const devices = (iotResult?.devices || []).filter((d) => {
      if (iotFilter === 'all') return true;
      if (iotFilter === 'camera') return d.category === 'IP Camera';
      if (iotFilter === 'smart') return d.category === 'Smart Home / Hub' || d.category === 'MQTT Broker';
      if (iotFilter === 'beacon') return d.category === 'BLE Tracker / Sensor';
      return true;
    });

    return (
      <div className="cyberdeck-forge-panel">
        <div className="cyber-hud-card cyberdeck-subcard">
          <div className="cyberdeck-subcard-title">
            <CyberIcon name="globe" size={12} /> PASSIVE LAN / IOT DISCOVERY (ONVIF · RTSP · MDNS · SSDP · MQTT)
          </div>
          <div className="cyberdeck-muted-note">
            Multicast L2 discovery on your local interface (or remotely when attached to a Remote Daemon). Finds IP cameras, RTSP streams, ONVIF endpoints, MQTT brokers, and UPnP/Smart-Home hubs without port-scanning.
          </div>
          <div className="cyberdeck-sdr-inputs">
            <label className="cyberdeck-labeled-field">
              <span>Window (s)</span>
              <input
                type="number"
                min={1}
                max={10}
                className="cyber-hud-input pin-input"
                aria-label="Discovery Window Seconds"
                value={iotTimeoutSec}
                onChange={(e) => setIotTimeoutSec(Number(e.target.value))}
              />
            </label>
            <button
              type="button"
              className="cyber-btn cyber-btn-sm cyber-btn-primary"
              disabled={busy}
              onClick={() => void handleRunIotDiscovery(false)}
            >
              <CyberIcon name="radar" size={12} /> {busy ? 'SWEEPING...' : 'RUN LIVE LAN SWEEP'}
            </button>
            <button
              type="button"
              className="cyber-btn cyber-btn-sm cyber-btn-accent"
              disabled={busy}
              onClick={() => void handleRunIotDiscovery(true)}
            >
              <CyberIcon name="bolt" size={12} /> RUN SIM DEMO
            </button>
            {onSaveToEvidence && iotResult && iotResult.devices.length > 0 && (
              <button
                type="button"
                className="cyber-hud-btn btn-sm"
                onClick={() =>
                  onSaveToEvidence(
                    `Passive IoT Discovery (${iotResult.devices.length} devices)`,
                    'Hardware & Signals',
                    JSON.stringify(iotResult, null, 2)
                  )
                }
              >
                <CyberIcon name="shield" size={11} /> EXPORT EVIDENCE
              </button>
            )}
          </div>

          {statusMsg && (
            <div className={`cyberdeck-diff-summary ${statusMsg.kind === 'error' ? 'cyberdeck-error-inline' : ''}`}>
              {statusMsg.text}
            </div>
          )}

          {iotResult && (
            <div className="cyberdeck-chip-row" style={{ marginTop: '0.2rem' }}>
              {[
                { id: 'all', label: `ALL (${iotResult.devices.length})` },
                { id: 'camera', label: `IP CAMERAS (${iotResult.cameraCount})` },
                { id: 'smart', label: `SMART / MQTT (${iotResult.smartIotCount})` },
                { id: 'beacon', label: `BEACONS (${iotResult.beaconCount})` },
              ].map((f) => (
                <button
                  key={f.id}
                  type="button"
                  className={`cyber-hud-btn btn-sm ${iotFilter === f.id ? 'btn-primary' : ''}`}
                  onClick={() => setIotFilter(f.id)}
                >
                  {f.label}
                </button>
              ))}
            </div>
          )}

          <div className="cyberdeck-frame-table">
            {devices.length === 0 ? (
              <div className="cyberdeck-muted-note">
                Click RUN LIVE LAN SWEEP to listen for mDNS, SSDP, and ONVIF cameras on this LAN, or RUN SIM DEMO to inspect sample endpoints.
              </div>
            ) : (
              devices.map((dev) => (
                <div key={dev.id} className="cyberdeck-iot-card">
                  <div className="cyberdeck-frame-row best">
                    <span className="file-backed-badge">{dev.protocol}</span>
                    <span className="cyberdeck-kv-badge">{dev.category}</span>
                    <strong className="cyberdeck-frame-hex">{dev.name}</strong>
                    {dev.ip && (
                      <span className="cyberdeck-kv-badge" style={{ marginLeft: 'auto' }}>
                        {dev.ip}
                        {dev.port ? `:${dev.port}` : ''}
                      </span>
                    )}
                  </div>
                  {dev.endpoints && dev.endpoints.length > 0 && (
                    <div className="cyberdeck-bitrange-list">
                      {dev.endpoints.map((ep) => (
                        <button
                          key={ep}
                          type="button"
                          className="cyber-hud-btn btn-sm"
                          onClick={() => {
                            void navigator.clipboard.writeText(ep).then(() => {
                              setCopiedEndpoint(ep);
                              setTimeout(() => setCopiedEndpoint(''), 1400);
                            });
                          }}
                          title="Copy endpoint URL"
                        >
                          <CyberIcon name={copiedEndpoint === ep ? 'check' : 'copy'} size={10} /> {ep}
                        </button>
                      ))}
                    </div>
                  )}
                  {dev.securityHints && dev.securityHints.length > 0 && (
                    <div className="cyberdeck-muted-note">{dev.securityHints.join(' · ')}</div>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    );
  }

  // --- mode === 'lora-nrf24': Smart Meter (wM-Bus) | LoRa / LoRaWAN | nRF24L01+ ShockBurst ---
  return (
    <div className="cyberdeck-forge-panel">
      <div className="cyberdeck-chip-row">
        <button
          type="button"
          className={`cyber-hud-btn btn-sm ${rfTab === 'smartmeter' ? 'btn-primary' : ''}`}
          onClick={() => setRfTab('smartmeter')}
        >
          <CyberIcon name="chart" size={11} /> SMART METER (wM-BUS 868)
        </button>
        <button
          type="button"
          className={`cyber-hud-btn btn-sm ${rfTab === 'lora' ? 'btn-primary' : ''}`}
          onClick={() => setRfTab('lora')}
        >
          <CyberIcon name="broadcast" size={11} /> LORA / LORAWAN / MESH
        </button>
        <button
          type="button"
          className={`cyber-hud-btn btn-sm ${rfTab === 'nrf24' ? 'btn-primary' : ''}`}
          onClick={() => setRfTab('nrf24')}
        >
          <CyberIcon name="broadcast" size={11} /> NRF24 SHOCKBURST (2.4 GHZ)
        </button>
      </div>

      {statusMsg && (
        <div className={`cyberdeck-diff-summary ${statusMsg.kind === 'error' ? 'cyberdeck-error-inline' : ''}`}>
          {statusMsg.text}
        </div>
      )}

      {rfTab === 'smartmeter' && (
        <div className="cyber-hud-card cyberdeck-subcard">
          <div className="cyberdeck-subcard-title">
            <CyberIcon name="chart" size={12} /> WIRELESS M-BUS (EN 13757-4) SMART-METER DISSECTOR
          </div>
          <div className="cyberdeck-muted-note">
            Decode 868.95 MHz T1/C1 &amp; 868.3 MHz S1 water, heat, gas, and electricity meter telegrams (Kamstrup, Techem, Diehl/Izar, Landis+Gyr). Identifies encryption mode (Cleartext Mode 0 vs AES-128-CBC Mode 5/7) and extracts plaintext readings.
          </div>
          <div className="cyberdeck-inline-form">
            <input
              type="text"
              className="cyber-hud-input"
              aria-label="Wireless M-Bus Frame Hex"
              value={wmbusHex}
              onChange={(e) => setWmbusHex(e.target.value)}
              placeholder="Paste Wireless M-Bus hex frame (e.g. 19 44 2D 2C 78 56 34 12 ...)"
            />
            <button type="button" className="cyber-btn cyber-btn-sm cyber-btn-primary" onClick={() => void handleParseWMBus()}>
              DECODE wM-BUS
            </button>
            <button type="button" className="cyber-hud-btn btn-sm" onClick={() => void handleLoadSampleMeters()}>
              LOAD DEMO METERS
            </button>
          </div>
          <div className="cyberdeck-frame-table">
            {meterList.map((m, idx) => (
              <div key={`wm-${idx}`} className="cyberdeck-iot-card">
                <div className="cyberdeck-frame-row best">
                  <span className="file-backed-badge">{m.encrypted ? 'ENCRYPTED' : 'CLEARTEXT'}</span>
                  <span className="cyberdeck-kv-badge">{m.deviceType}</span>
                  <strong className="cyberdeck-frame-hex">{m.manufacturer}</strong>
                  <span className="cyberdeck-kv-badge">S/N {m.serialNumber}</span>
                  <span className="cyberdeck-frame-pre">{m.encryptionMode}</span>
                </div>
                {m.readings && m.readings.length > 0 && (
                  <div className="cyberdeck-bitrange-list">
                    {m.readings.map((r, rIdx) => (
                      <span key={`rd-${rIdx}`} className="cyberdeck-bitrange-chip changed">
                        {r}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {rfTab === 'lora' && (
        <div className="cyber-hud-card cyberdeck-subcard">
          <div className="cyberdeck-subcard-title">
            <CyberIcon name="broadcast" size={12} /> LORA / LORAWAN / MESHTASTIC (SX1276 / SX1262)
          </div>
          <div className="cyberdeck-sdr-inputs">
            <label className="cyberdeck-labeled-field">
              <span>Freq MHz</span>
              <input
                type="number"
                step="0.025"
                className="cyber-hud-input sdr-freq-input"
                aria-label="LoRa Frequency MHz"
                value={loraFreqMHz}
                onChange={(e) => setLoraFreqMHz(Number(e.target.value))}
              />
            </label>
            <label className="cyberdeck-labeled-field">
              <span>SF</span>
              <select className="cyber-hud-select" value={loraSF} onChange={(e) => setLoraSF(Number(e.target.value))}>
                {[7, 8, 9, 10, 11, 12].map((sf) => (
                  <option key={sf} value={sf}>
                    SF{sf}
                  </option>
                ))}
              </select>
            </label>
            <label className="cyberdeck-labeled-field">
              <span>BW kHz</span>
              <select className="cyber-hud-select" value={loraBW} onChange={(e) => setLoraBW(Number(e.target.value))}>
                <option value={125}>125 kHz</option>
                <option value={250}>250 kHz</option>
                <option value={500}>500 kHz</option>
              </select>
            </label>
            <label className="cyberdeck-labeled-field">
              <span>CR</span>
              <select className="cyber-hud-select" value={loraCR} onChange={(e) => setLoraCR(Number(e.target.value))}>
                <option value={5}>4/5</option>
                <option value={6}>4/6</option>
                <option value={7}>4/7</option>
                <option value={8}>4/8</option>
              </select>
            </label>
            <label className="cyberdeck-labeled-field">
              <span>SyncWord</span>
              <select className="cyber-hud-select" value={loraSyncWord} onChange={(e) => setLoraSyncWord(e.target.value)}>
                <option value="0x34">0x34 (LoRaWAN)</option>
                <option value="0x2B">0x2B (Meshtastic)</option>
                <option value="0x12">0x12 (Private)</option>
              </select>
            </label>
            <button
              type="button"
              className="cyber-btn cyber-btn-sm cyber-btn-primary"
              disabled={!deckStatus.connected || busy}
              onClick={() => void handleLoRaScan()}
            >
              <CyberIcon name="radar" size={12} /> SCAN / RX LORA
            </button>
          </div>
          {loraAirtime && <div className="cyberdeck-muted-note">{loraAirtime.summary}</div>}
          <div className="cyberdeck-inline-form">
            <input
              type="text"
              className="cyber-hud-input"
              aria-label="LoRa PHYPayload Hex"
              value={loraHexInput}
              onChange={(e) => setLoraHexInput(e.target.value)}
              placeholder="LoRaWAN / Meshtastic hex frame..."
            />
            <input
              type="text"
              className="cyber-hud-input"
              style={{ maxWidth: '180px' }}
              value={loraTxText}
              onChange={(e) => setLoraTxText(e.target.value)}
              placeholder="or ASCII TX text..."
            />
            <button type="button" className="cyber-hud-btn btn-sm" onClick={() => void handleDissectLoRaHex()}>
              DISSECT HEX
            </button>
            <button
              type="button"
              className="cyber-hud-btn btn-sm btn-primary"
              disabled={!deckStatus.connected || busy}
              onClick={() => void handleLoRaTx()}
            >
              TX LORA
            </button>
          </div>
          <div className="cyberdeck-frame-table">
            {loraPackets.map((p, idx) => (
              <div key={`lr-${idx}`} className="cyberdeck-iot-card">
                <div className="cyberdeck-frame-row best">
                  <span className="file-backed-badge">{p.protocol}</span>
                  <span className="cyberdeck-kv-badge">{p.mtype}</span>
                  {p.devAddr && <strong className="cyberdeck-frame-hex">{p.devAddr}</strong>}
                  <span className="cyberdeck-kv-badge">
                    {p.frequencyMHz} MHz · {p.rssi} dBm · SNR {p.snr} dB
                  </span>
                </div>
                <div className="cyberdeck-muted-note">
                  {p.securityNote} {p.mic ? `· MIC ${p.mic}` : ''}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {rfTab === 'nrf24' && (
        <div className="cyber-hud-card cyberdeck-subcard">
          <div className="cyberdeck-subcard-title">
            <CyberIcon name="broadcast" size={12} /> NRF24L01+ ENHANCED SHOCKBURST (2.400 - 2.525 GHZ)
          </div>
          <div className="cyberdeck-sdr-inputs">
            <button
              type="button"
              className="cyber-btn cyber-btn-sm cyber-btn-primary"
              disabled={!deckStatus.connected || busy}
              onClick={() => void handleNrfScan()}
            >
              <CyberIcon name="radar" size={12} /> SCAN 126 CHANNELS
            </button>
            <label className="cyberdeck-labeled-field">
              <span>CH (0..125)</span>
              <input
                type="number"
                min={0}
                max={125}
                className="cyber-hud-input pin-input"
                value={nrfChannel}
                onChange={(e) => setNrfChannel(Number(e.target.value))}
              />
            </label>
            <label className="cyberdeck-labeled-field">
              <span>Address</span>
              <input
                type="text"
                className="cyber-hud-input"
                style={{ width: '132px' }}
                value={nrfAddress}
                onChange={(e) => setNrfAddress(e.target.value)}
              />
            </label>
            <select className="cyber-hud-select" value={nrfRate} onChange={(e) => setNrfRate(e.target.value)}>
              <option value="2M">2 Mbps</option>
              <option value="1M">1 Mbps</option>
              <option value="250K">250 kbps</option>
            </select>
          </div>
          <div className="cyberdeck-inline-form">
            <input
              type="text"
              className="cyber-hud-input"
              aria-label="nRF24 Payload Hex"
              value={nrfPayloadHex}
              onChange={(e) => setNrfPayloadHex(e.target.value)}
              placeholder="1..32 bytes ESB payload hex..."
            />
            <button type="button" className="cyber-hud-btn btn-sm" onClick={() => void handleNrfDissect()}>
              DISSECT &amp; CRC-16
            </button>
            <button
              type="button"
              className="cyber-hud-btn btn-sm btn-primary"
              disabled={!deckStatus.connected || busy}
              onClick={() => void handleNrfTx()}
            >
              TX SHOCKBURST
            </button>
          </div>
          {nrfParsed && (
            <div className="cyberdeck-iot-card">
              <div className="cyberdeck-frame-row best">
                <span className="file-backed-badge">CH{nrfParsed.channel} ({nrfParsed.freqMHz} MHz)</span>
                <strong className="cyberdeck-frame-hex">{nrfParsed.addressHex}</strong>
                <span className="cyberdeck-kv-badge">CRC16 {nrfParsed.crc16Hex}</span>
                <span className="cyberdeck-frame-pre">{nrfParsed.deviceHint}</span>
              </div>
              <div className="cyberdeck-raw-box">
                HEX: {nrfParsed.payloadHex} · ASCII: {nrfParsed.payloadAscii}
              </div>
            </div>
          )}
          {nrfScan && (
            <div className="cyberdeck-frame-table">
              <div className="cyberdeck-bitrange-list">
                {nrfScan.activeChannels.map((ch) => (
                  <span key={`nc-${ch.channel}`} className="cyberdeck-bitrange-chip changed">
                    CH{ch.channel} ({ch.freqMHz} MHz) · {ch.energyHits} hits
                  </span>
                ))}
              </div>
              {nrfScan.detectedDevices.map((dev, idx) => (
                <div key={`nd-${idx}`} className="cyberdeck-iot-card">
                  <div className="cyberdeck-frame-row best">
                    <span className="file-backed-badge">CH{dev.channel} · {dev.dataRate}</span>
                    <strong className="cyberdeck-frame-hex">{dev.addressHex}</strong>
                    <span className="cyberdeck-kv-badge">CRC {dev.crc16Hex}</span>
                    <span className="cyberdeck-frame-pre">{dev.deviceHint}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
