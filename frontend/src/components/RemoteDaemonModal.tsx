import React, { useEffect, useState } from 'react';
import { CyberIcon } from './CyberIcon';
import {
  DAEMON_TLS_FINGERPRINT_REQUIRED_PREFIX,
  type DaemonSshTargetSummary,
  type DaemonTunnelInfo,
  type DaemonTunnelKind,
  type DaemonTunnelSpec,
  type RemoteDaemonSSHRequest,
  type RemoteDaemonStatus,
  type RemoteDaemonTLSRequest,
} from '../types/remoteDaemon';

export type RemoteDaemonModalTab = 'ssh' | 'tls' | 'tunnels';

interface RemoteDaemonModalProps {
  open: boolean;
  initialTab?: RemoteDaemonModalTab;
  status: RemoteDaemonStatus;
  sshTargets: DaemonSshTargetSummary[];
  onClose: () => void;
  onRefreshTargets: () => void;
  onAttachSSH: (req: RemoteDaemonSSHRequest) => Promise<void>;
  onAttachTLS: (req: RemoteDaemonTLSRequest) => Promise<void>;
  onDetach: () => Promise<void>;
  onStopDaemon: () => Promise<void>;
  onStartTunnel: (spec: DaemonTunnelSpec) => Promise<DaemonTunnelInfo>;
  onStopTunnel: (tunnelId: string) => Promise<void>;
  onUploadFile: (remoteDestDir: string) => Promise<string>;
  onDownloadFile: (remotePath: string) => Promise<string>;
}

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KiB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MiB`;
}

export const RemoteDaemonModal: React.FC<RemoteDaemonModalProps> = ({
  open,
  initialTab,
  status,
  sshTargets,
  onClose,
  onRefreshTargets,
  onAttachSSH,
  onAttachTLS,
  onDetach,
  onStopDaemon,
  onStartTunnel,
  onStopTunnel,
  onUploadFile,
  onDownloadFile,
}) => {
  const [activeTab, setActiveTab] = useState<RemoteDaemonModalTab>(
    initialTab || (status.attached ? 'tunnels' : 'ssh')
  );
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);

  // Mode A (SSH Attach) state
  const [sshTargetChoice, setSshTargetChoice] = useState<string>('manual');
  const [sshAddress, setSshAddress] = useState('');
  const [sshPort, setSshPort] = useState('22');
  const [sshUser, setSshUser] = useState('kali');
  const [sshPassword, setSshPassword] = useState('');
  const [sshPrivateKey, setSshPrivateKey] = useState('');
  const [sshSocketPath, setSshSocketPath] = useState('~/.doubleagent/daemon.sock');
  const [sshAutoDeploy, setSshAutoDeploy] = useState(true);
  const [sshLabel, setSshLabel] = useState('');

  // Mode B (Direct TLS 1.3) state
  const [tlsAddress, setTlsAddress] = useState('');
  const [tlsToken, setTlsToken] = useState('');
  const [tlsFingerprint, setTlsFingerprint] = useState('');
  const [tlsLabel, setTlsLabel] = useState('');
  const [pendingTofuFingerprint, setPendingTofuFingerprint] = useState<string | null>(null);

  // Session Tunnels state
  const [tunnelKind, setTunnelKind] = useState<DaemonTunnelKind>('forward');
  const [tunnelLabel, setTunnelLabel] = useState('');
  const [tunnelLocalAddr, setTunnelLocalAddr] = useState('127.0.0.1');
  const [tunnelLocalPort, setTunnelLocalPort] = useState('8080');
  const [tunnelRemoteAddr, setTunnelRemoteAddr] = useState('127.0.0.1');
  const [tunnelRemotePort, setTunnelRemotePort] = useState('8080');
  const [socksPort, setSocksPort] = useState('1080');

  // File Transfer state
  const [uploadDestDir, setUploadDestDir] = useState('~/.doubleagent/staging');
  const [downloadRemotePath, setDownloadRemotePath] = useState('');

  // Two-click confirmation for Stop Remote Daemon
  const [confirmStopDaemon, setConfirmStopDaemon] = useState(false);

  useEffect(() => {
    if (!open) return;
    setErrorMsg(null);
    setInfoMsg(null);
    setPendingTofuFingerprint(null);
    setConfirmStopDaemon(false);
    if (initialTab) {
      setActiveTab(initialTab);
    } else if (status.attached) {
      setActiveTab('tunnels');
    } else {
      setActiveTab('ssh');
    }
    onRefreshTargets();
  }, [open, initialTab, status.attached, onRefreshTargets]);

  useEffect(() => {
    if (sshTargets.length > 0 && sshTargetChoice === 'manual' && !sshAddress) {
      const first = sshTargets[0];
      setSshTargetChoice(`${first.kind}:${first.id}`);
    }
  }, [sshTargets, sshTargetChoice, sshAddress]);

  if (!open) return null;

  const copyText = (text: string, label: string) => {
    if (navigator?.clipboard?.writeText) {
      void navigator.clipboard.writeText(text);
    }
    setInfoMsg(`Copied ${label} to clipboard.`);
  };

  const handleAttachSSHSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setInfoMsg(null);
    setBusy(true);
    try {
      const req: RemoteDaemonSSHRequest = {
        socketPath: sshSocketPath.trim() || undefined,
        autoDeploy: sshAutoDeploy,
        label: sshLabel.trim() || undefined,
      };
      if (sshTargetChoice.startsWith('session:')) {
        req.sessionId = sshTargetChoice.slice('session:'.length);
      } else if (sshTargetChoice.startsWith('host:')) {
        req.hostId = sshTargetChoice.slice('host:'.length);
      } else {
        req.address = sshAddress.trim();
        req.port = parseInt(sshPort, 10) || 22;
        req.username = sshUser.trim();
        req.password = sshPassword || undefined;
        req.privateKey = sshPrivateKey.trim() || undefined;
      }
      await onAttachSSH(req);
      setActiveTab('tunnels');
      setInfoMsg('Attached to remote daemon over SSH. All backend operations now run on the remote host.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const submitDirectTLS = async (fingerprintOverride?: string) => {
    setErrorMsg(null);
    setInfoMsg(null);
    setBusy(true);
    try {
      const fp = (fingerprintOverride ?? tlsFingerprint).trim();
      await onAttachTLS({
        address: tlsAddress.trim(),
        token: tlsToken.trim(),
        fingerprint: fp,
        label: tlsLabel.trim() || undefined,
      });
      setPendingTofuFingerprint(null);
      if (fp) {
        setTlsFingerprint(fp);
      }
      setActiveTab('tunnels');
      setInfoMsg('Attached to remote daemon over TLS 1.3.');
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const idx = msg.indexOf(DAEMON_TLS_FINGERPRINT_REQUIRED_PREFIX);
      if (idx !== -1) {
        const observed = msg.slice(idx + DAEMON_TLS_FINGERPRINT_REQUIRED_PREFIX.length).trim();
        setPendingTofuFingerprint(observed);
      } else {
        setErrorMsg(msg);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleAttachTLSSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await submitDirectTLS();
  };

  const handleQuickStartSocks5 = async () => {
    setErrorMsg(null);
    setInfoMsg(null);
    const port = parseInt(socksPort, 10);
    if (!port || port < 1 || port > 65535) {
      setErrorMsg('Enter a valid local SOCKS5 port (1-65535).');
      return;
    }
    setBusy(true);
    try {
      const info = await onStartTunnel({
        kind: 'socks5',
        label: `SOCKS5 Proxy (:${port})`,
        localAddr: '127.0.0.1',
        localPort: port,
      });
      setInfoMsg(`SOCKS5 proxy active on ${info.localAddr}:${info.localPort} (exiting via remote daemon).`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleAddTunnelSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setInfoMsg(null);
    const lPort = parseInt(tunnelLocalPort, 10) || 0;
    const rPort = parseInt(tunnelRemotePort, 10) || 0;
    setBusy(true);
    try {
      const created = await onStartTunnel({
        kind: tunnelKind,
        label: tunnelLabel.trim() || undefined,
        localAddr: tunnelLocalAddr.trim() || '127.0.0.1',
        localPort: lPort,
        remoteAddr: tunnelRemoteAddr.trim() || '127.0.0.1',
        remotePort: rPort,
      });
      setTunnelLabel('');
      setInfoMsg(`Tunnel "${created.label}" started.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleUpload = async () => {
    setErrorMsg(null);
    setInfoMsg(null);
    setBusy(true);
    try {
      const dest = await onUploadFile(uploadDestDir.trim());
      if (dest) {
        setInfoMsg(`Uploaded file to remote daemon: ${dest}`);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleDownload = async () => {
    if (!downloadRemotePath.trim()) {
      setErrorMsg('Enter a remote file path on the daemon host to download.');
      return;
    }
    setErrorMsg(null);
    setInfoMsg(null);
    setBusy(true);
    try {
      const saved = await onDownloadFile(downloadRemotePath.trim());
      if (saved) {
        setInfoMsg(`Downloaded remote file to local workstation: ${saved}`);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="cyber-modal-overlay"
      role="dialog"
      aria-modal="true"
      aria-label="Remote Daemon Connection"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="cyber-dialog remote-daemon-modal" style={{ maxWidth: 760, width: '94vw' }}>
        <div className="cyber-dialog-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <CyberIcon name="desktop" size={16} />
            <div>
              <div style={{ fontWeight: 700, letterSpacing: '0.06em', textTransform: 'uppercase', fontSize: '0.88rem' }}>
                Remote Daemon Mode
              </div>
              <div style={{ fontSize: '0.72rem', opacity: 0.72 }}>
                Thin-Client GUI attached to a full headless DoubleAgent backend on your attack box
              </div>
            </div>
          </div>
          <button type="button" className="cyber-btn-close" onClick={onClose} aria-label="Close Remote Daemon Modal">
            <CyberIcon name="close" size={14} />
          </button>
        </div>

        {/* Status Summary Strip */}
        <div className="remote-daemon-status-card">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span
              className={`status-led led-sm ${status.attached ? 'led-active led-pulse' : ''}`}
              aria-hidden="true"
            />
            {status.attached && status.info ? (
              <div style={{ fontSize: '0.78rem' }}>
                <strong>ATTACHED:</strong> {status.info.hostname} ({status.info.os}/{status.info.arch}, PID {status.info.pid})
                {' · '}
                <span style={{ opacity: 0.8 }}>
                  Mode: {status.info.mode.toUpperCase()} · {status.info.target}
                </span>
              </div>
            ) : (
              <div style={{ fontSize: '0.78rem', opacity: 0.85 }}>
                <strong>LOCAL WORKSTATION MODE</strong> — Attach to a remote daemon to run the entire backend, Vault, Notes, and tools on your attack box.
              </div>
            )}
          </div>
          {status.attached && (
            <button
              type="button"
              className="cyber-hud-btn btn-sm"
              disabled={busy}
              onClick={() => void onDetach()}
            >
              <CyberIcon name="arrow-left" size={11} />
              <span>Detach GUI</span>
            </button>
          )}
        </div>

        {/* Mode Tabs */}
        <div className="remote-daemon-tabs" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'ssh'}
            className={`remote-daemon-tab ${activeTab === 'ssh' ? 'active' : ''}`}
            onClick={() => setActiveTab('ssh')}
          >
            <CyberIcon name="key" size={12} />
            <span>Attach via SSH (No Open Port)</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'tls'}
            className={`remote-daemon-tab ${activeTab === 'tls' ? 'active' : ''}`}
            onClick={() => setActiveTab('tls')}
          >
            <CyberIcon name="shield" size={12} />
            <span>Direct TLS 1.3</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'tunnels'}
            className={`remote-daemon-tab ${activeTab === 'tunnels' ? 'active' : ''}`}
            onClick={() => setActiveTab('tunnels')}
          >
            <CyberIcon name="tunnel" size={12} />
            <span>Session Tunnels ({status.tunnels?.length || 0})</span>
          </button>
        </div>

        {errorMsg && (
          <div className="remote-daemon-alert is-error" role="alert">
            <CyberIcon name="warning" size={14} />
            <span>{errorMsg}</span>
          </div>
        )}
        {infoMsg && (
          <div className="remote-daemon-alert is-info" role="status">
            <CyberIcon name="check" size={14} />
            <span>{infoMsg}</span>
          </div>
        )}

        {/* TAB 1: Mode A (SSH Attach) */}
        {activeTab === 'ssh' && (
          <form onSubmit={(e) => void handleAttachSSHSubmit(e)} className="remote-daemon-body">
            <div className="remote-daemon-field">
              <label htmlFor="rd-ssh-target">Target Attack Box (SSH)</label>
              <div style={{ display: 'flex', gap: 6 }}>
                <select
                  id="rd-ssh-target"
                  className="cyber-input"
                  value={sshTargetChoice}
                  onChange={(e) => setSshTargetChoice(e.target.value)}
                  style={{ flex: 1 }}
                >
                  {sshTargets.map((t) => (
                    <option key={`${t.kind}:${t.id}`} value={`${t.kind}:${t.id}`}>
                      {t.kind === 'session' ? '[Active Session] ' : '[Saved Host] '}
                      {t.label}
                      {t.address ? ` (${t.username ? `${t.username}@` : ''}${t.address}:${t.port})` : ''}
                    </option>
                  ))}
                  <option value="manual">Manual SSH Connection...</option>
                </select>
                <button
                  type="button"
                  className="cyber-hud-btn btn-sm"
                  onClick={onRefreshTargets}
                  title="Refresh SSH targets"
                >
                  <CyberIcon name="refresh" size={12} />
                </button>
              </div>
            </div>

            {sshTargetChoice === 'manual' && (
              <div className="remote-daemon-grid-2">
                <div className="remote-daemon-field">
                  <label htmlFor="rd-ssh-addr">Host / IP</label>
                  <input
                    id="rd-ssh-addr"
                    className="cyber-input"
                    placeholder="10.10.14.5 or kali.local"
                    value={sshAddress}
                    onChange={(e) => setSshAddress(e.target.value)}
                    required
                  />
                </div>
                <div className="remote-daemon-field">
                  <label htmlFor="rd-ssh-port">Port</label>
                  <input
                    id="rd-ssh-port"
                    className="cyber-input"
                    type="number"
                    min={1}
                    max={65535}
                    value={sshPort}
                    onChange={(e) => setSshPort(e.target.value)}
                  />
                </div>
                <div className="remote-daemon-field">
                  <label htmlFor="rd-ssh-user">Username</label>
                  <input
                    id="rd-ssh-user"
                    className="cyber-input"
                    value={sshUser}
                    onChange={(e) => setSshUser(e.target.value)}
                    required
                  />
                </div>
                <div className="remote-daemon-field">
                  <label htmlFor="rd-ssh-pass">Password (or leave blank for SSH Agent/Key)</label>
                  <input
                    id="rd-ssh-pass"
                    className="cyber-input"
                    type="password"
                    value={sshPassword}
                    onChange={(e) => setSshPassword(e.target.value)}
                  />
                </div>
                <div className="remote-daemon-field" style={{ gridColumn: '1 / -1' }}>
                  <label htmlFor="rd-ssh-key">Private Key PEM (optional)</label>
                  <textarea
                    id="rd-ssh-key"
                    className="cyber-textarea"
                    rows={2}
                    placeholder="-----BEGIN OPENSSH PRIVATE KEY-----"
                    value={sshPrivateKey}
                    onChange={(e) => setSshPrivateKey(e.target.value)}
                  />
                </div>
              </div>
            )}

            <div className="remote-daemon-grid-2">
              <div className="remote-daemon-field">
                <label htmlFor="rd-ssh-sock">Remote Unix Socket Path</label>
                <input
                  id="rd-ssh-sock"
                  className="cyber-input"
                  value={sshSocketPath}
                  onChange={(e) => setSshSocketPath(e.target.value)}
                />
              </div>
              <div className="remote-daemon-field">
                <label htmlFor="rd-ssh-label">Display Label (optional)</label>
                <input
                  id="rd-ssh-label"
                  className="cyber-input"
                  placeholder="Kali Attack Box"
                  value={sshLabel}
                  onChange={(e) => setSshLabel(e.target.value)}
                />
              </div>
            </div>

            <label className="remote-daemon-checkbox">
              <input
                type="checkbox"
                checked={sshAutoDeploy}
                onChange={(e) => setSshAutoDeploy(e.target.checked)}
              />
              <span>Auto-deploy &amp; start headless <code>doubleagent-daemon</code> if not already running on the remote host</span>
            </label>

            <div className="remote-daemon-hint">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                <strong>Manual Start on Remote Host:</strong>
                <button
                  type="button"
                  className="cyber-hud-btn btn-sm"
                  onClick={() => copyText('doubleagent-daemon -d', 'Mode A command')}
                >
                  <CyberIcon name="copy" size={11} />
                  <span>Copy</span>
                </button>
              </div>
              <code>doubleagent-daemon -d</code>
              <span style={{ opacity: 0.72, fontSize: '0.72rem', display: 'block', marginTop: 4 }}>
                Listens strictly on <code>~/.doubleagent/daemon.sock</code> (mode 0600). Detaching leaves all terminals, listeners, and pivots alive.
              </span>
            </div>

            <div className="cyber-dialog-actions">
              <button type="button" className="cyber-hud-btn btn-cancel" onClick={onClose}>
                Cancel
              </button>
              <button type="submit" className="cyber-hud-btn btn-primary" disabled={busy}>
                <CyberIcon name="bolt" size={12} />
                <span>{busy ? 'Attaching...' : 'Attach over SSH'}</span>
              </button>
            </div>
          </form>
        )}

        {/* TAB 2: Mode B (Direct TLS 1.3) */}
        {activeTab === 'tls' && (
          <form onSubmit={(e) => void handleAttachTLSSubmit(e)} className="remote-daemon-body">
            <div className="remote-daemon-grid-2">
              <div className="remote-daemon-field">
                <label htmlFor="rd-tls-addr">Daemon Address (host:port)</label>
                <input
                  id="rd-tls-addr"
                  className="cyber-input"
                  placeholder="10.10.14.5:7443"
                  value={tlsAddress}
                  onChange={(e) => setTlsAddress(e.target.value)}
                  required
                />
              </div>
              <div className="remote-daemon-field">
                <label htmlFor="rd-tls-label">Display Label (optional)</label>
                <input
                  id="rd-tls-label"
                  className="cyber-input"
                  placeholder="Kali Direct TLS"
                  value={tlsLabel}
                  onChange={(e) => setTlsLabel(e.target.value)}
                />
              </div>
            </div>

            <div className="remote-daemon-field">
              <label htmlFor="rd-tls-token">Authentication Token</label>
              <input
                id="rd-tls-token"
                className="cyber-input"
                type="password"
                placeholder="Paste 64-character token printed by doubleagent-daemon -d --listen ..."
                value={tlsToken}
                onChange={(e) => setTlsToken(e.target.value)}
                required
              />
            </div>

            <div className="remote-daemon-field">
              <label htmlFor="rd-tls-fp">TLS SHA-256 Certificate Fingerprint (leave blank for first-connect verification)</label>
              <input
                id="rd-tls-fp"
                className="cyber-input"
                placeholder="AA:BB:CC:... (printed on daemon startup)"
                value={tlsFingerprint}
                onChange={(e) => setTlsFingerprint(e.target.value)}
              />
            </div>

            {pendingTofuFingerprint && (
              <div className="remote-daemon-tofu" role="alert">
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
                  <CyberIcon name="shield" size={15} />
                  <strong>Verify Remote Daemon TLS Certificate Fingerprint</strong>
                </div>
                <div style={{ fontSize: '0.75rem', opacity: 0.85, marginBottom: 6 }}>
                  Confirm this SHA-256 fingerprint matches the output on your attack box before sending your auth token:
                </div>
                <code className="remote-daemon-fp-code">{pendingTofuFingerprint}</code>
                <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
                  <button
                    type="button"
                    className="cyber-hud-btn btn-primary btn-sm"
                    disabled={busy}
                    onClick={() => void submitDirectTLS(pendingTofuFingerprint)}
                  >
                    <CyberIcon name="check" size={11} />
                    <span>Trust Fingerprint &amp; Connect</span>
                  </button>
                  <button
                    type="button"
                    className="cyber-hud-btn btn-cancel btn-sm"
                    onClick={() => setPendingTofuFingerprint(null)}
                  >
                    Reject
                  </button>
                </div>
              </div>
            )}

            <div className="remote-daemon-hint">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                <strong>Start Daemon with Direct TLS 1.3 on Remote Host:</strong>
                <button
                  type="button"
                  className="cyber-hud-btn btn-sm"
                  onClick={() => copyText('doubleagent-daemon -d --listen 0.0.0.0:7443', 'Mode B command')}
                >
                  <CyberIcon name="copy" size={11} />
                  <span>Copy</span>
                </button>
              </div>
              <code>doubleagent-daemon -d --listen 0.0.0.0:7443</code>
            </div>

            <div className="cyber-dialog-actions">
              <button type="button" className="cyber-hud-btn btn-cancel" onClick={onClose}>
                Cancel
              </button>
              <button type="submit" className="cyber-hud-btn btn-primary" disabled={busy}>
                <CyberIcon name="lock" size={12} />
                <span>{busy ? 'Connecting...' : 'Connect over TLS 1.3'}</span>
              </button>
            </div>
          </form>
        )}

        {/* TAB 3: Built-in Session Tunnels & Workstation<->Daemon File Transfer */}
        {activeTab === 'tunnels' && (
          <div className="remote-daemon-body">
            {!status.attached ? (
              <div className="remote-daemon-empty">
                <CyberIcon name="tunnel" size={20} />
                <div>Attach to a Remote Daemon first to open multiplexed Forward, Reverse, and SOCKS5 tunnels.</div>
              </div>
            ) : (
              <>
                {/* 1-Click SOCKS5 Proxy */}
                <div className="remote-daemon-section">
                  <div className="remote-daemon-section-title">
                    <CyberIcon name="globe" size={13} />
                    <span>Local Browser Exit — 1-Click SOCKS5 Proxy (Remote DNS on Attack Box)</span>
                  </div>
                  <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                    <span style={{ fontSize: '0.76rem', opacity: 0.8 }}>127.0.0.1 :</span>
                    <input
                      aria-label="SOCKS5 Local Port"
                      className="cyber-input"
                      type="number"
                      min={1}
                      max={65535}
                      style={{ width: 100 }}
                      value={socksPort}
                      onChange={(e) => setSocksPort(e.target.value)}
                    />
                    <button
                      type="button"
                      className="cyber-hud-btn btn-primary btn-sm"
                      disabled={busy}
                      onClick={() => void handleQuickStartSocks5()}
                    >
                      <CyberIcon name="play" size={11} />
                      <span>Start SOCKS5 Proxy</span>
                    </button>
                    <span style={{ fontSize: '0.72rem', opacity: 0.72 }}>
                      Point a local browser profile (e.g. FoxyProxy) at <code>socks5h://127.0.0.1:{socksPort || '1080'}</code> to browse directly through the remote host&apos;s VPN/network.
                    </span>
                  </div>
                </div>

                {/* Generic Port Forward / Reverse Tunnel Builder */}
                <form onSubmit={(e) => void handleAddTunnelSubmit(e)} className="remote-daemon-section">
                  <div className="remote-daemon-section-title">
                    <CyberIcon name="tunnel" size={13} />
                    <span>Expose Remote or Local Service Port</span>
                  </div>
                  <div className="remote-daemon-grid-4">
                    <div className="remote-daemon-field">
                      <label htmlFor="rd-tun-kind">Direction</label>
                      <select
                        id="rd-tun-kind"
                        className="cyber-input"
                        value={tunnelKind}
                        onChange={(e) => setTunnelKind(e.target.value as DaemonTunnelKind)}
                      >
                        <option value="forward">Forward (Remote -&gt; Local)</option>
                        <option value="reverse">Reverse (Local -&gt; Remote)</option>
                      </select>
                    </div>
                    <div className="remote-daemon-field">
                      <label htmlFor="rd-tun-label">Label (optional)</label>
                      <input
                        id="rd-tun-label"
                        className="cyber-input"
                        placeholder="Web proxy / BloodHound / Tool UI"
                        value={tunnelLabel}
                        onChange={(e) => setTunnelLabel(e.target.value)}
                      />
                    </div>
                    <div className="remote-daemon-field">
                      <label htmlFor="rd-tun-lport">Local Port</label>
                      <input
                        id="rd-tun-lport"
                        className="cyber-input"
                        type="number"
                        min={1}
                        max={65535}
                        value={tunnelLocalPort}
                        onChange={(e) => setTunnelLocalPort(e.target.value)}
                        required
                      />
                    </div>
                    <div className="remote-daemon-field">
                      <label htmlFor="rd-tun-rport">Remote Port</label>
                      <input
                        id="rd-tun-rport"
                        className="cyber-input"
                        type="number"
                        min={1}
                        max={65535}
                        value={tunnelRemotePort}
                        onChange={(e) => setTunnelRemotePort(e.target.value)}
                        required
                      />
                    </div>
                    <div className="remote-daemon-field">
                      <label htmlFor="rd-tun-laddr">Local Bind/Target</label>
                      <input
                        id="rd-tun-laddr"
                        className="cyber-input"
                        value={tunnelLocalAddr}
                        onChange={(e) => setTunnelLocalAddr(e.target.value)}
                      />
                    </div>
                    <div className="remote-daemon-field">
                      <label htmlFor="rd-tun-raddr">Remote Target/Bind</label>
                      <input
                        id="rd-tun-raddr"
                        className="cyber-input"
                        value={tunnelRemoteAddr}
                        onChange={(e) => setTunnelRemoteAddr(e.target.value)}
                      />
                    </div>
                    <div className="remote-daemon-field" style={{ gridColumn: 'span 2', justifyContent: 'flex-end' }}>
                      <button type="submit" className="cyber-hud-btn btn-primary btn-sm" disabled={busy}>
                        <CyberIcon name="plus" size={11} />
                        <span>Open Session Tunnel</span>
                      </button>
                    </div>
                  </div>
                </form>

                {/* Active Tunnels List */}
                <div className="remote-daemon-section">
                  <div className="remote-daemon-section-title">
                    <CyberIcon name="network" size={13} />
                    <span>Active Session Tunnels ({status.tunnels?.length || 0})</span>
                  </div>
                  {!status.tunnels || status.tunnels.length === 0 ? (
                    <div style={{ fontSize: '0.76rem', opacity: 0.7 }}>
                      No active session tunnels yet. Add a Forward tunnel above to reach any web UI or proxy running on your attack box locally.
                    </div>
                  ) : (
                    <div className="remote-daemon-tunnel-list">
                      {status.tunnels.map((t) => {
                        const localEndpoint = `${t.localAddr}:${t.localPort}`;
                        const copyTarget = t.kind === 'socks5' ? `socks5h://${localEndpoint}` : `http://${localEndpoint}`;
                        return (
                          <div key={t.id} className="remote-daemon-tunnel-row">
                            <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                                <span className={`remote-daemon-kind-badge is-${t.kind}`}>
                                  {t.kind === 'forward' ? 'FWD' : t.kind === 'reverse' ? 'REV' : 'SOCKS5'}
                                </span>
                                <strong style={{ fontSize: '0.8rem' }}>{t.label}</strong>
                              </div>
                              <div style={{ fontSize: '0.73rem', opacity: 0.82, display: 'flex', alignItems: 'center', gap: 6 }}>
                                {t.kind === 'socks5' ? (
                                  <span>{localEndpoint} <CyberIcon name="arrow-right" size={10} /> Remote Network Exit</span>
                                ) : t.kind === 'forward' ? (
                                  <span>Local {localEndpoint} <CyberIcon name="arrow-right" size={10} /> Remote {t.remoteAddr}:{t.remotePort}</span>
                                ) : (
                                  <span>Remote {t.remoteAddr}:{t.remotePort} <CyberIcon name="arrow-right" size={10} /> Local {localEndpoint}</span>
                                )}
                                <span style={{ opacity: 0.65 }}>
                                  · {t.activeConns} conn · {formatBytes(t.bytesIn)} in / {formatBytes(t.bytesOut)} out
                                </span>
                              </div>
                            </div>
                            <div style={{ display: 'flex', gap: 6 }}>
                              <button
                                type="button"
                                className="cyber-hud-btn btn-sm"
                                onClick={() => copyText(copyTarget, t.label)}
                                title={`Copy ${copyTarget}`}
                              >
                                <CyberIcon name="copy" size={11} />
                              </button>
                              <button
                                type="button"
                                className="cyber-hud-btn btn-danger btn-sm"
                                onClick={() => void onStopTunnel(t.id)}
                                aria-label={`Stop tunnel ${t.label}`}
                              >
                                <CyberIcon name="stop" size={11} />
                                <span>Stop</span>
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Workstation <-> Daemon File Transfer */}
                <div className="remote-daemon-section">
                  <div className="remote-daemon-section-title">
                    <CyberIcon name="arrow-left-right" size={13} />
                    <span>Workstation &lt;-&gt; Daemon File Transfer</span>
                  </div>
                  <div className="remote-daemon-grid-2">
                    <div className="remote-daemon-field">
                      <label htmlFor="rd-upload-dir">Upload Local File to Remote Directory</label>
                      <div style={{ display: 'flex', gap: 6 }}>
                        <input
                          id="rd-upload-dir"
                          className="cyber-input"
                          value={uploadDestDir}
                          onChange={(e) => setUploadDestDir(e.target.value)}
                          style={{ flex: 1 }}
                        />
                        <button
                          type="button"
                          className="cyber-hud-btn btn-sm"
                          disabled={busy}
                          onClick={() => void handleUpload()}
                        >
                          <CyberIcon name="upload" size={11} />
                          <span>Upload</span>
                        </button>
                      </div>
                    </div>
                    <div className="remote-daemon-field">
                      <label htmlFor="rd-download-path">Download Remote File to Workstation</label>
                      <div style={{ display: 'flex', gap: 6 }}>
                        <input
                          id="rd-download-path"
                          className="cyber-input"
                          placeholder="/home/kali/report.docx"
                          value={downloadRemotePath}
                          onChange={(e) => setDownloadRemotePath(e.target.value)}
                          style={{ flex: 1 }}
                        />
                        <button
                          type="button"
                          className="cyber-hud-btn btn-sm"
                          disabled={busy}
                          onClick={() => void handleDownload()}
                        >
                          <CyberIcon name="download" size={11} />
                          <span>Download</span>
                        </button>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Footer Lifecycle Controls */}
                <div className="cyber-dialog-actions" style={{ justifyContent: 'space-between' }}>
                  <div>
                    {!confirmStopDaemon ? (
                      <button
                        type="button"
                        className="cyber-hud-btn btn-danger btn-sm"
                        disabled={busy}
                        onClick={() => setConfirmStopDaemon(true)}
                      >
                        <CyberIcon name="stop" size={11} />
                        <span>Stop Remote Daemon</span>
                      </button>
                    ) : (
                      <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                        <span style={{ fontSize: '0.73rem', color: '#ff4d6d' }}>Terminate remote daemon &amp; all sessions?</span>
                        <button
                          type="button"
                          className="cyber-hud-btn btn-danger btn-sm"
                          disabled={busy}
                          onClick={() => {
                            setConfirmStopDaemon(false);
                            void onStopDaemon();
                          }}
                        >
                          Confirm Stop
                        </button>
                        <button
                          type="button"
                          className="cyber-hud-btn btn-sm"
                          onClick={() => setConfirmStopDaemon(false)}
                        >
                          Cancel
                        </button>
                      </div>
                    )}
                  </div>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <button
                      type="button"
                      className="cyber-hud-btn"
                      disabled={busy}
                      onClick={() => void onDetach()}
                    >
                      <CyberIcon name="arrow-left" size={12} />
                      <span>Detach (Keep Running)</span>
                    </button>
                    <button type="button" className="cyber-hud-btn btn-primary" onClick={onClose}>
                      Done
                    </button>
                  </div>
                </div>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
