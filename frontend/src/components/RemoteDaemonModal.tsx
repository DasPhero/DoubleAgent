import React, { useEffect, useState } from 'react';
import { CyberIcon } from './CyberIcon';
import {
  DAEMON_TLS_FINGERPRINT_REQUIRED_PREFIX,
  type ActiveTerminalSessionSummary,
  type DaemonSshTargetSummary,
  type DaemonTunnelInfo,
  type DaemonTunnelKind,
  type DaemonTunnelSpec,
  type RemoteDaemonProgressEvent,
  type RemoteDaemonSSHRequest,
  type RemoteDaemonStatus,
  type RemoteDaemonTLSRequest,
} from '../types/remoteDaemon';

export type RemoteDaemonModalTab = 'ssh' | 'tls' | 'tunnels';

interface RemoteDaemonModalProps {
  open: boolean;
  initialTab?: RemoteDaemonModalTab;
  status: RemoteDaemonStatus;
  attachProgress?: RemoteDaemonProgressEvent | null;
  sshTargets: DaemonSshTargetSummary[];
  daemonSessions?: ActiveTerminalSessionSummary[];
  openSessionIds?: string[];
  onClose: () => void;
  onRefreshTargets: () => void;
  onRefreshDaemonSessions?: () => void;
  onAttachSSH: (req: RemoteDaemonSSHRequest) => Promise<void>;
  onAttachTLS: (req: RemoteDaemonTLSRequest) => Promise<void>;
  onDetach: () => Promise<void>;
  onStopDaemon: () => Promise<void>;
  onStartTunnel: (spec: DaemonTunnelSpec) => Promise<DaemonTunnelInfo>;
  onStopTunnel: (tunnelId: string) => Promise<void>;
  onReattachDaemonSession?: (sess: ActiveTerminalSessionSummary) => Promise<void>;
  onReattachAllDaemonSessions?: () => Promise<void>;
  onKillDaemonSession?: (sessionId: string) => Promise<void>;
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
  attachProgress,
  sshTargets,
  daemonSessions = [],
  openSessionIds = [],
  onClose,
  onRefreshTargets,
  onRefreshDaemonSessions,
  onAttachSSH,
  onAttachTLS,
  onDetach,
  onStopDaemon,
  onStartTunnel,
  onStopTunnel,
  onReattachDaemonSession,
  onReattachAllDaemonSessions,
  onKillDaemonSession,
}) => {
  const [activeTab, setActiveTab] = useState<RemoteDaemonModalTab>(
    initialTab || (status.attached ? 'tunnels' : 'ssh')
  );
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Mode A (SSH Attach) state
  const [sshTargetChoice, setSshTargetChoice] = useState<string>('manual');
  const [sshAddress, setSshAddress] = useState('');
  const [sshPort, setSshPort] = useState('22');
  const [sshUser, setSshUser] = useState('');
  const [sshPassword, setSshPassword] = useState('');
  const [showSshPassword, setShowSshPassword] = useState(false);
  const [sshPrivateKey, setSshPrivateKey] = useState('');
  const [sshSocketPath, setSshSocketPath] = useState('~/.doubleagent/daemon.sock');
  const [sshAutoDeploy, setSshAutoDeploy] = useState(true);
  const [sshLabel, setSshLabel] = useState('');

  // Mode B (Direct TLS 1.3) state
  const [tlsAddress, setTlsAddress] = useState('');
  const [tlsToken, setTlsToken] = useState('');
  const [showTlsToken, setShowTlsToken] = useState(false);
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
    if (status.attached) {
      onRefreshDaemonSessions?.();
    }
  }, [open, initialTab, status.attached, onRefreshTargets, onRefreshDaemonSessions]);

  useEffect(() => {
    if (sshTargets.length > 0 && sshTargetChoice === 'manual' && !sshAddress) {
      const first = sshTargets[0];
      setSshTargetChoice(`${first.kind}:${first.id}`);
    }
  }, [sshTargets, sshTargetChoice, sshAddress]);

  if (!open) return null;

  const copyText = (key: string, text: string, label: string) => {
    if (navigator?.clipboard?.writeText) {
      void navigator.clipboard.writeText(text);
    }
    setCopiedKey(key);
    setInfoMsg(`Copied ${label} to clipboard.`);
    window.setTimeout(() => {
      setCopiedKey((prev) => (prev === key ? null : prev));
    }, 1800);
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

  const tunnelCount = status.tunnels?.length || 0;
  const openSessionIdSet = new Set(openSessionIds);
  const detachedDaemonSessions = daemonSessions.filter((s) => !openSessionIdSet.has(s.sessionId));

  const handleReattachSession = async (sess: ActiveTerminalSessionSummary) => {
    if (!onReattachDaemonSession) return;
    setErrorMsg(null);
    setInfoMsg(null);
    setBusy(true);
    try {
      await onReattachDaemonSession(sess);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleReattachAllSessions = async () => {
    if (!onReattachAllDaemonSessions) return;
    setErrorMsg(null);
    setInfoMsg(null);
    setBusy(true);
    try {
      await onReattachAllDaemonSessions();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleKillSession = async (sess: ActiveTerminalSessionSummary) => {
    if (!onKillDaemonSession) return;
    setErrorMsg(null);
    setInfoMsg(null);
    setBusy(true);
    try {
      await onKillDaemonSession(sess.sessionId);
      setInfoMsg(`Terminated remote session "${sess.title}".`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="modal-backdrop cyber-modal-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="cyber-totp-container is-modal-view"
        style={{ width: '96%', maxWidth: '920px', maxHeight: '88vh' }}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="Remote Daemon Connection"
      >
        {/* Tactical Reticle Corner Overlays */}
        <div className="cyber-corner-reticle cyber-corner-tl" />
        <div className="cyber-corner-reticle cyber-corner-tr" />
        <div className="cyber-corner-reticle cyber-corner-bl" />
        <div className="cyber-corner-reticle cyber-corner-br" />

        {/* Cyberpunk HUD Header Bar */}
        <div className="cyber-totp-hud-header">
          <div className="cyber-hud-title-block">
            <div className="cyber-hud-tag-line">
              <span className="cyber-hazard-stripes">///</span>
              <span className="cyber-hud-tag">DAEMON-LINK</span>
              <span className="cyber-hud-delim">//</span>
              <span className="cyber-hud-subtag">THIN-CLIENT HUD</span>
            </div>
            <h2 className="cyber-hud-title" style={{ display: 'flex', alignItems: 'center', gap: '0.55rem' }}>
              <CyberIcon name="desktop" size={18} />
              <span>REMOTE DAEMON // HEADLESS BACKEND</span>
            </h2>
            <div className="cyber-telemetry-strip">
              {status.attached && status.info ? (
                <>
                  <span className="cyber-telemetry-chip chip-green">
                    <span className="chip-dot" /> ATTACHED: <strong>{status.info.hostname}</strong>
                  </span>
                  <span className="cyber-telemetry-chip chip-cyan">
                    <span className="chip-dot" /> MODE: <strong>{status.info.mode.toUpperCase()}</strong> ({status.info.os}/{status.info.arch} · PID {status.info.pid})
                  </span>
                </>
              ) : (
                <span className="cyber-telemetry-chip chip-cyan">
                  <span className="chip-dot" /> MODE: <strong>LOCAL WORKSTATION</strong>
                </span>
              )}
              <span className="cyber-telemetry-chip chip-amber">
                <span className="chip-dot" /> TUNNELS: <strong>{tunnelCount}</strong>
              </span>
            </div>
          </div>

          <div className="cyber-hud-actions-block">
            {status.attached && (
              <>
                {!confirmStopDaemon ? (
                  <button
                    type="button"
                    className="cyber-btn cyber-btn-danger cyber-btn-sm"
                    disabled={busy}
                    onClick={() => setConfirmStopDaemon(true)}
                    title="Stop the remote daemon process and all its sessions"
                  >
                    <CyberIcon name="stop" size={12} />
                    <span>STOP DAEMON</span>
                  </button>
                ) : (
                  <div style={{ display: 'inline-flex', gap: '0.35rem', alignItems: 'center' }}>
                    <button
                      type="button"
                      className="cyber-btn cyber-btn-danger cyber-btn-sm"
                      disabled={busy}
                      onClick={() => {
                        setConfirmStopDaemon(false);
                        void onStopDaemon();
                      }}
                    >
                      CONFIRM STOP
                    </button>
                    <button
                      type="button"
                      className="cyber-btn cyber-btn-secondary cyber-btn-sm"
                      onClick={() => setConfirmStopDaemon(false)}
                    >
                      CANCEL
                    </button>
                  </div>
                )}
                <button
                  type="button"
                  className="cyber-btn cyber-btn-secondary cyber-btn-sm"
                  disabled={busy}
                  onClick={() => void onDetach()}
                  title="Disconnect GUI while keeping the remote daemon and all sessions running"
                >
                  <CyberIcon name="arrow-left" size={12} />
                  <span>DETACH GUI</span>
                </button>
              </>
            )}
            <button
              type="button"
              className="cyber-btn-close"
              onClick={onClose}
              aria-label="Close Remote Daemon Modal"
              title="Close Remote Daemon Modal"
            >
              <CyberIcon name="close" size={14} />
            </button>
          </div>
        </div>

        {/* Live Attachment / Deployment Progress Strip */}
        {(busy || attachProgress) && (
          <div className="remote-daemon-progress-strip" role="status" aria-live="polite" aria-label="Remote Daemon Attach Progress">
            <div className="remote-daemon-progress-row">
              <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.5rem', minWidth: 0 }}>
                <span className="status-led led-sm led-active led-pulse" aria-hidden="true" />
                <span className="remote-daemon-stage-badge">
                  {(attachProgress?.stage || 'working').replace(/_/g, ' ').toUpperCase()}
                </span>
                <span className="remote-daemon-progress-msg">
                  {attachProgress?.message || 'Working...'}
                </span>
              </div>
              {attachProgress && attachProgress.percent >= 0 && (
                <span className="remote-daemon-progress-pct">
                  {attachProgress.bytesTotal && attachProgress.bytesTotal > 0
                    ? `${formatBytes(attachProgress.bytesSent || 0)} / ${formatBytes(attachProgress.bytesTotal)} · ${attachProgress.percent}%`
                    : `${attachProgress.percent}%`}
                </span>
              )}
            </div>
            <div
              className={`cyber-segment-bar remote-daemon-progress-bar ${
                !attachProgress || attachProgress.percent < 0 ? 'is-indeterminate' : ''
              }`}
              aria-hidden="true"
            >
              {Array.from({ length: 20 }, (_, i) => {
                const filled =
                  attachProgress && attachProgress.percent >= 0
                    ? (i + 1) * 5 <= attachProgress.percent
                    : false;
                return <span key={i} className={`seg-cell ${filled ? 'seg-active' : ''}`} />;
              })}
            </div>
          </div>
        )}

        {/* Alert Notices */}
        {errorMsg && (
          <div className="cyber-banner cyber-banner-error" role="alert">
            <span className="banner-icon">
              <CyberIcon name="warning" size={14} />
            </span>
            <span className="banner-text">{errorMsg}</span>
            <button type="button" onClick={() => setErrorMsg(null)} className="banner-close-btn" aria-label="Dismiss error">
              <CyberIcon name="close" size={12} />
            </button>
          </div>
        )}

        {infoMsg && (
          <div className="cyber-banner cyber-banner-success" role="status">
            <span className="banner-icon">
              <CyberIcon name="check" size={14} />
            </span>
            <span className="banner-text">{infoMsg}</span>
            <button type="button" onClick={() => setInfoMsg(null)} className="banner-close-btn" aria-label="Dismiss notice">
              <CyberIcon name="close" size={12} />
            </button>
          </div>
        )}

        {/* Navigation Toolbar */}
        <div className="cyber-totp-toolbar" role="tablist" aria-label="Remote Daemon Mode Tabs">
          <div className="cyber-filter-pills">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'ssh'}
              className={`cyber-pill-btn ${activeTab === 'ssh' ? 'active' : ''}`}
              style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem' }}
              onClick={() => setActiveTab('ssh')}
            >
              <CyberIcon name="key" size={12} />
              <span>ATTACH VIA SSH (NO PORT)</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'tls'}
              className={`cyber-pill-btn ${activeTab === 'tls' ? 'active' : ''}`}
              style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem' }}
              onClick={() => setActiveTab('tls')}
            >
              <CyberIcon name="shield" size={12} />
              <span>DIRECT TLS 1.3</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'tunnels'}
              className={`cyber-pill-btn ${activeTab === 'tunnels' ? 'active' : ''}`}
              style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem' }}
              onClick={() => setActiveTab('tunnels')}
            >
              <CyberIcon name="tunnel" size={12} />
              <span>SESSIONS &amp; TUNNELS</span>
              <span className={`remote-daemon-count-badge ${tunnelCount > 0 || daemonSessions.length > 0 ? 'has-items' : ''}`}>
                {daemonSessions.length > 0 ? `${daemonSessions.length}S · ${tunnelCount}T` : tunnelCount}
              </span>
            </button>
          </div>
        </div>

        {/* Scrolling Body */}
        <div className="remote-daemon-scroll-body">
          {/* TAB 1: Mode A (SSH Attach) */}
          {activeTab === 'ssh' && (
            <form onSubmit={(e) => void handleAttachSSHSubmit(e)} className="remote-daemon-stack">
              <div className="cyber-hud-card remote-daemon-card">
                <div className="remote-daemon-card-header">
                  <span className="cyber-hazard-stripes">///</span>
                  <span>MODE A // SSH UNIX SOCKET BRIDGE (ZERO EXPOSED PORTS)</span>
                </div>

                <div className="cyber-field-group">
                  <label className="cyber-label" htmlFor="rd-ssh-target">
                    TARGET ATTACK BOX (SSH) <span className="req">*</span>
                  </label>
                  <div style={{ display: 'flex', gap: '0.45rem' }}>
                    <select
                      id="rd-ssh-target"
                      className="cyber-hud-select"
                      value={sshTargetChoice}
                      onChange={(e) => setSshTargetChoice(e.target.value)}
                      style={{ flex: 1, minWidth: 0 }}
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
                      title="Refresh local SSH targets"
                    >
                      <CyberIcon name="refresh" size={12} />
                      <span>REFRESH</span>
                    </button>
                  </div>
                </div>

                {sshTargetChoice === 'manual' && (
                  <div className="cyber-form-grid-2">
                    <div className="cyber-field-group">
                      <label className="cyber-label" htmlFor="rd-ssh-addr">
                        HOST / IP <span className="req">*</span>
                      </label>
                      <input
                        id="rd-ssh-addr"
                        className="cyber-hud-input"
                        placeholder="10.0.0.5 or daemon.internal"
                        value={sshAddress}
                        onChange={(e) => setSshAddress(e.target.value)}
                        required
                      />
                    </div>
                    <div className="cyber-field-group">
                      <label className="cyber-label" htmlFor="rd-ssh-port">PORT</label>
                      <input
                        id="rd-ssh-port"
                        className="cyber-hud-input"
                        type="number"
                        min={1}
                        max={65535}
                        value={sshPort}
                        onChange={(e) => setSshPort(e.target.value)}
                      />
                    </div>
                    <div className="cyber-field-group">
                      <label className="cyber-label" htmlFor="rd-ssh-user">
                        USERNAME <span className="req">*</span>
                      </label>
                      <input
                        id="rd-ssh-user"
                        className="cyber-hud-input"
                        placeholder="operator"
                        value={sshUser}
                        onChange={(e) => setSshUser(e.target.value)}
                        required
                      />
                    </div>
                    <div className="cyber-field-group">
                      <label className="cyber-label" htmlFor="rd-ssh-pass">PASSWORD (BLANK FOR AGENT / KEY)</label>
                      <div className="cyber-secret-wrapper">
                        <input
                          id="rd-ssh-pass"
                          className="cyber-hud-input"
                          type={showSshPassword ? 'text' : 'password'}
                          value={sshPassword}
                          onChange={(e) => setSshPassword(e.target.value)}
                          style={{ flex: 1 }}
                        />
                        <button
                          type="button"
                          className="cyber-btn-icon"
                          onClick={() => setShowSshPassword((v) => !v)}
                          aria-label={showSshPassword ? 'Hide password' : 'Show password'}
                        >
                          <CyberIcon name={showSshPassword ? 'eye-off' : 'eye'} size={13} />
                        </button>
                      </div>
                    </div>
                    <div className="cyber-field-group" style={{ gridColumn: '1 / -1' }}>
                      <label className="cyber-label" htmlFor="rd-ssh-key">PRIVATE KEY PEM (OPTIONAL)</label>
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

                <div className="cyber-form-grid-2">
                  <div className="cyber-field-group">
                    <label className="cyber-label" htmlFor="rd-ssh-sock">REMOTE UNIX SOCKET PATH</label>
                    <input
                      id="rd-ssh-sock"
                      className="cyber-hud-input"
                      value={sshSocketPath}
                      onChange={(e) => setSshSocketPath(e.target.value)}
                    />
                  </div>
                  <div className="cyber-field-group">
                    <label className="cyber-label" htmlFor="rd-ssh-label">DISPLAY LABEL (OPTIONAL)</label>
                    <input
                      id="rd-ssh-label"
                      className="cyber-hud-input"
                      placeholder="Remote Linux Host"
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
                  <span>
                    Auto-deploy &amp; start headless <code>doubleagent-daemon</code> via SFTP if not already running
                  </span>
                </label>
              </div>

              <div className="cyber-hud-card remote-daemon-card">
                <div className="remote-daemon-card-header" style={{ justifyContent: 'space-between' }}>
                  <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem' }}>
                    <span className="cyber-hazard-stripes">///</span>
                    <span>MANUAL REMOTE START COMMAND</span>
                  </div>
                  <button
                    type="button"
                    className={`cyber-btn-copy ${copiedKey === 'cli-ssh' ? 'is-copied' : ''}`}
                    onClick={() => copyText('cli-ssh', 'doubleagent-daemon -d', 'Mode A command')}
                  >
                    <CyberIcon name={copiedKey === 'cli-ssh' ? 'check' : 'copy'} size={12} />
                    <span>{copiedKey === 'cli-ssh' ? 'COPIED' : 'COPY'}</span>
                  </button>
                </div>
                <div className="card-code-terminal">doubleagent-daemon -d</div>
                <div className="cyber-form-hint">
                  Listens strictly on <code>~/.doubleagent/daemon.sock</code> (mode 0600). Detaching leaves all terminals, listeners, and pivots running persistently on the remote host.
                </div>
              </div>

              <div className="cyber-dialog-actions">
                <button type="button" className="cyber-btn cyber-btn-danger" onClick={onClose}>
                  CANCEL
                </button>
                <button type="submit" className="cyber-btn cyber-btn-primary" disabled={busy}>
                  <CyberIcon name="bolt" size={13} />
                  <span>{busy ? 'ATTACHING...' : 'ATTACH OVER SSH'}</span>
                </button>
              </div>
            </form>
          )}

          {/* TAB 2: Mode B (Direct TLS 1.3) */}
          {activeTab === 'tls' && (
            <form onSubmit={(e) => void handleAttachTLSSubmit(e)} className="remote-daemon-stack">
              <div className="cyber-hud-card remote-daemon-card">
                <div className="remote-daemon-card-header">
                  <span className="cyber-hazard-stripes">///</span>
                  <span>MODE B // DIRECT TLS 1.3 + SHA-256 FINGERPRINT PINNING (NO SSH)</span>
                </div>

                <div className="cyber-form-grid-2">
                  <div className="cyber-field-group">
                    <label className="cyber-label" htmlFor="rd-tls-addr">
                      DAEMON ADDRESS (HOST:PORT) <span className="req">*</span>
                    </label>
                    <input
                      id="rd-tls-addr"
                      className="cyber-hud-input"
                      placeholder="10.0.0.5:7443"
                      value={tlsAddress}
                      onChange={(e) => setTlsAddress(e.target.value)}
                      required
                    />
                  </div>
                  <div className="cyber-field-group">
                    <label className="cyber-label" htmlFor="rd-tls-label">DISPLAY LABEL (OPTIONAL)</label>
                    <input
                      id="rd-tls-label"
                      className="cyber-hud-input"
                      placeholder="Remote Direct TLS"
                      value={tlsLabel}
                      onChange={(e) => setTlsLabel(e.target.value)}
                    />
                  </div>
                </div>

                <div className="cyber-field-group">
                  <label className="cyber-label" htmlFor="rd-tls-token">
                    AUTHENTICATION TOKEN <span className="req">*</span>
                  </label>
                  <div className="cyber-secret-wrapper">
                    <input
                      id="rd-tls-token"
                      className="cyber-hud-input font-mono"
                      type={showTlsToken ? 'text' : 'password'}
                      placeholder="Paste 64-character token printed on daemon startup"
                      value={tlsToken}
                      onChange={(e) => setTlsToken(e.target.value)}
                      required
                      style={{ flex: 1 }}
                    />
                    <button
                      type="button"
                      className="cyber-btn-icon"
                      onClick={() => setShowTlsToken((v) => !v)}
                      aria-label={showTlsToken ? 'Hide token' : 'Show token'}
                    >
                      <CyberIcon name={showTlsToken ? 'eye-off' : 'eye'} size={13} />
                    </button>
                  </div>
                </div>

                <div className="cyber-field-group">
                  <label className="cyber-label" htmlFor="rd-tls-fp">
                    TLS SHA-256 CERTIFICATE FINGERPRINT (BLANK FOR FIRST-CONNECT TOFU)
                  </label>
                  <input
                    id="rd-tls-fp"
                    className="cyber-hud-input"
                    placeholder="AA:BB:CC:... (printed on daemon startup)"
                    value={tlsFingerprint}
                    onChange={(e) => setTlsFingerprint(e.target.value)}
                  />
                </div>

                {pendingTofuFingerprint && (
                  <div className="dialog-warning-banner remote-daemon-tofu-box" role="alert">
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', fontWeight: 700, fontFamily: 'var(--font-mono)', fontSize: '0.76rem' }}>
                      <CyberIcon name="shield" size={15} />
                      <span>VERIFY REMOTE DAEMON TLS CERTIFICATE FINGERPRINT</span>
                    </div>
                    <div style={{ fontSize: '0.76rem', color: 'var(--text-main)' }}>
                      Confirm this SHA-256 fingerprint matches the startup output on the remote host before sending your auth token:
                    </div>
                    <div className="card-code-terminal" style={{ wordBreak: 'break-all' }}>
                      {pendingTofuFingerprint}
                    </div>
                    <div style={{ display: 'flex', gap: '0.5rem', justifyContent: 'flex-end' }}>
                      <button
                        type="button"
                        className="cyber-btn cyber-btn-danger cyber-btn-sm"
                        onClick={() => setPendingTofuFingerprint(null)}
                      >
                        REJECT
                      </button>
                      <button
                        type="button"
                        className="cyber-btn cyber-btn-primary cyber-btn-sm"
                        disabled={busy}
                        onClick={() => void submitDirectTLS(pendingTofuFingerprint)}
                      >
                        <CyberIcon name="check" size={12} />
                        <span>TRUST FINGERPRINT &amp; CONNECT</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>

              <div className="cyber-hud-card remote-daemon-card">
                <div className="remote-daemon-card-header" style={{ justifyContent: 'space-between' }}>
                  <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem' }}>
                    <span className="cyber-hazard-stripes">///</span>
                    <span>REMOTE DIRECT TLS START COMMAND</span>
                  </div>
                  <button
                    type="button"
                    className={`cyber-btn-copy ${copiedKey === 'cli-tls' ? 'is-copied' : ''}`}
                    onClick={() => copyText('cli-tls', 'doubleagent-daemon -d --listen 0.0.0.0:7443', 'Mode B command')}
                  >
                    <CyberIcon name={copiedKey === 'cli-tls' ? 'check' : 'copy'} size={12} />
                    <span>{copiedKey === 'cli-tls' ? 'COPIED' : 'COPY'}</span>
                  </button>
                </div>
                <div className="card-code-terminal">doubleagent-daemon -d --listen 0.0.0.0:7443</div>
              </div>

              <div className="cyber-dialog-actions">
                <button type="button" className="cyber-btn cyber-btn-danger" onClick={onClose}>
                  CANCEL
                </button>
                <button type="submit" className="cyber-btn cyber-btn-primary" disabled={busy}>
                  <CyberIcon name="lock" size={13} />
                  <span>{busy ? 'CONNECTING...' : 'CONNECT OVER TLS 1.3'}</span>
                </button>
              </div>
            </form>
          )}

          {/* TAB 3: Built-in Session Tunnels & Workstation<->Daemon File Transfer */}
          {activeTab === 'tunnels' && (
            <div className="remote-daemon-stack">
              {!status.attached ? (
                <div className="cyber-empty-state">
                  <div className="cyber-empty-icon">
                    <CyberIcon name="tunnel" size={34} />
                  </div>
                  <div className="cyber-empty-title">NO REMOTE DAEMON ATTACHED</div>
                  <div className="cyber-empty-desc">
                    Attach to a headless DoubleAgent daemon over SSH or Direct TLS 1.3 first to open multiplexed Forward, Reverse, and SOCKS5 session tunnels.
                  </div>
                  <div className="cyber-empty-actions">
                    <button
                      type="button"
                      className="cyber-btn cyber-btn-primary cyber-btn-sm"
                      onClick={() => setActiveTab('ssh')}
                    >
                      <CyberIcon name="key" size={12} />
                      <span>ATTACH VIA SSH</span>
                    </button>
                    <button
                      type="button"
                      className="cyber-btn cyber-btn-secondary cyber-btn-sm"
                      onClick={() => setActiveTab('tls')}
                    >
                      <CyberIcon name="shield" size={12} />
                      <span>DIRECT TLS 1.3</span>
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  {/* Running Daemon Terminal Sessions (Re-attach or Terminate background tasks) */}
                  <div className="cyber-hud-card remote-daemon-card">
                    <div className="remote-daemon-card-header" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.45rem' }}>
                      <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem' }}>
                        <span className="cyber-hazard-stripes">///</span>
                        <CyberIcon name="terminal" size={13} />
                        <span>
                          RUNNING DAEMON TERMINALS ({daemonSessions.length})
                          {detachedDaemonSessions.length > 0 ? ` · ${detachedDaemonSessions.length} DETACHED` : ''}
                        </span>
                      </div>
                      <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem' }}>
                        {detachedDaemonSessions.length > 0 && onReattachAllDaemonSessions && (
                          <button
                            type="button"
                            className="cyber-btn cyber-btn-primary cyber-btn-sm"
                            disabled={busy}
                            onClick={() => void handleReattachAllSessions()}
                          >
                            <CyberIcon name="play" size={11} />
                            <span>RE-ATTACH ALL ({detachedDaemonSessions.length})</span>
                          </button>
                        )}
                        {onRefreshDaemonSessions && (
                          <button
                            type="button"
                            className="cyber-hud-btn btn-sm"
                            disabled={busy}
                            onClick={onRefreshDaemonSessions}
                            title="Refresh running remote daemon terminal sessions"
                          >
                            <CyberIcon name="refresh" size={11} />
                            <span>REFRESH</span>
                          </button>
                        )}
                      </div>
                    </div>

                    {daemonSessions.length === 0 ? (
                      <div className="cyber-form-hint">
                        No live terminal sessions are currently running on the remote daemon. Any shells or background tasks (e.g. VPN clients, package upgrades, SSH sessions) left open when detaching appear here so you can re-attach with buffered output or terminate them.
                      </div>
                    ) : (
                      <div className="remote-daemon-tunnel-list">
                        {daemonSessions.map((sess) => {
                          const isOpenInTab = openSessionIdSet.has(sess.sessionId);
                          const kindLabel =
                            sess.kind === 'local'
                              ? 'SHELL'
                              : sess.kind === 'ssh'
                                ? 'SSH'
                                : sess.kind === 'rawtcp'
                                  ? 'TCP'
                                  : sess.kind === 'serial'
                                    ? 'SERIAL'
                                    : sess.kind === 'winrm'
                                      ? 'WINRM'
                                      : sess.kind.toUpperCase();
                          return (
                            <div key={sess.sessionId} className="remote-daemon-tunnel-row">
                              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.2rem', minWidth: 0, flex: 1 }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
                                  <span className="status-led led-sm led-active" aria-hidden="true" />
                                  <span className="remote-daemon-kind-badge is-forward">{kindLabel}</span>
                                  <strong className="remote-daemon-tunnel-title">{sess.title}</strong>
                                  <span className={`remote-daemon-session-state ${isOpenInTab ? 'is-open' : 'is-detached'}`}>
                                    {isOpenInTab ? 'OPEN IN TAB' : 'DETACHED'}
                                  </span>
                                </div>
                                <div className="remote-daemon-tunnel-meta">
                                  <span>{formatBytes(sess.bufferedBytes)} buffered</span>
                                  {sess.startedAt && (
                                    <span style={{ color: 'var(--text-muted)' }}>
                                      · started {new Date(sess.startedAt).toLocaleTimeString()}
                                    </span>
                                  )}
                                </div>
                                {sess.lastLine && (
                                  <div className="remote-daemon-last-line" title={sess.lastLine}>
                                    {sess.lastLine}
                                  </div>
                                )}
                              </div>
                              <div style={{ display: 'flex', gap: '0.4rem', flexShrink: 0 }}>
                                {onReattachDaemonSession && (
                                  <button
                                    type="button"
                                    className={isOpenInTab ? 'cyber-hud-btn btn-sm' : 'cyber-btn cyber-btn-primary cyber-btn-sm'}
                                    disabled={busy}
                                    onClick={() => void handleReattachSession(sess)}
                                    aria-label={isOpenInTab ? `Focus session ${sess.title}` : `Re-attach session ${sess.title}`}
                                  >
                                    <CyberIcon name={isOpenInTab ? 'terminal' : 'play'} size={11} />
                                    <span>{isOpenInTab ? 'FOCUS' : 'RE-ATTACH'}</span>
                                  </button>
                                )}
                                {onKillDaemonSession && (
                                  <button
                                    type="button"
                                    className="cyber-hud-btn btn-danger btn-sm"
                                    disabled={busy}
                                    onClick={() => void handleKillSession(sess)}
                                    aria-label={`Kill session ${sess.title}`}
                                    title="Terminate this background terminal session and its process group"
                                  >
                                    <CyberIcon name="stop" size={11} />
                                    <span>KILL</span>
                                  </button>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* 1-Click SOCKS5 Proxy */}
                  <div className="cyber-hud-card remote-daemon-card">
                    <div className="remote-daemon-card-header">
                      <span className="cyber-hazard-stripes">///</span>
                      <CyberIcon name="globe" size={13} />
                      <span>LOCAL BROWSER EXIT // 1-CLICK SOCKS5 PROXY (REMOTE DNS)</span>
                    </div>
                    <div style={{ display: 'flex', gap: '0.55rem', alignItems: 'center', flexWrap: 'wrap' }}>
                      <span className="cyber-label" style={{ margin: 0 }}>127.0.0.1 :</span>
                      <input
                        aria-label="SOCKS5 Local Port"
                        className="cyber-hud-input"
                        type="number"
                        min={1}
                        max={65535}
                        style={{ width: '6.5rem' }}
                        value={socksPort}
                        onChange={(e) => setSocksPort(e.target.value)}
                      />
                      <button
                        type="button"
                        className="cyber-btn cyber-btn-primary cyber-btn-sm"
                        disabled={busy}
                        onClick={() => void handleQuickStartSocks5()}
                      >
                        <CyberIcon name="play" size={12} />
                        <span>START SOCKS5 PROXY</span>
                      </button>
                    </div>
                    <div className="cyber-form-hint">
                      Point a local browser profile (e.g. FoxyProxy) at <code>socks5h://127.0.0.1:{socksPort || '1080'}</code> to browse internal VPN/pivoted targets at native speed without RDP.
                    </div>
                  </div>

                  {/* Generic Port Forward / Reverse Tunnel Builder */}
                  <form onSubmit={(e) => void handleAddTunnelSubmit(e)} className="cyber-hud-card remote-daemon-card">
                    <div className="remote-daemon-card-header">
                      <span className="cyber-hazard-stripes">///</span>
                      <CyberIcon name="tunnel" size={13} />
                      <span>PORT FORWARDING (CLIENT PERSPECTIVE)</span>
                    </div>
                    <div className="remote-daemon-tunnel-top-row">
                      <div className="cyber-field-group">
                        <label className="cyber-label" htmlFor="rd-tun-kind">DIRECTION</label>
                        <select
                          id="rd-tun-kind"
                          className="cyber-hud-select"
                          value={tunnelKind}
                          onChange={(e) => setTunnelKind(e.target.value as DaemonTunnelKind)}
                        >
                          <option value="forward">Local Forward (-L): Open port on this PC -&gt; reach remote target</option>
                          <option value="reverse">Reverse Forward (-R): Open port on remote daemon -&gt; reach this PC</option>
                        </select>
                      </div>
                      <div className="cyber-field-group">
                        <label className="cyber-label" htmlFor="rd-tun-label">LABEL (OPTIONAL)</label>
                        <input
                          id="rd-tun-label"
                          className="cyber-hud-input"
                          placeholder="BloodHound / Web UI / Proxy"
                          value={tunnelLabel}
                          onChange={(e) => setTunnelLabel(e.target.value)}
                        />
                      </div>
                    </div>

                    {tunnelKind === 'forward' ? (
                      <div className="remote-daemon-grid-4">
                        <div className="cyber-field-group">
                          <label className="cyber-label" htmlFor="rd-tun-laddr">LISTEN ADDRESS (THIS PC)</label>
                          <input
                            id="rd-tun-laddr"
                            className="cyber-hud-input"
                            value={tunnelLocalAddr}
                            onChange={(e) => setTunnelLocalAddr(e.target.value)}
                          />
                        </div>
                        <div className="cyber-field-group">
                          <label className="cyber-label" htmlFor="rd-tun-lport">
                            LISTEN PORT (THIS PC) <span className="req">*</span>
                          </label>
                          <input
                            id="rd-tun-lport"
                            className="cyber-hud-input"
                            type="number"
                            min={1}
                            max={65535}
                            value={tunnelLocalPort}
                            onChange={(e) => setTunnelLocalPort(e.target.value)}
                            required
                          />
                        </div>
                        <div className="cyber-field-group">
                          <label className="cyber-label" htmlFor="rd-tun-raddr">TARGET HOST (VIA DAEMON)</label>
                          <input
                            id="rd-tun-raddr"
                            className="cyber-hud-input"
                            value={tunnelRemoteAddr}
                            onChange={(e) => setTunnelRemoteAddr(e.target.value)}
                          />
                        </div>
                        <div className="cyber-field-group">
                          <label className="cyber-label" htmlFor="rd-tun-rport">
                            TARGET PORT (REMOTE) <span className="req">*</span>
                          </label>
                          <input
                            id="rd-tun-rport"
                            className="cyber-hud-input"
                            type="number"
                            min={1}
                            max={65535}
                            value={tunnelRemotePort}
                            onChange={(e) => setTunnelRemotePort(e.target.value)}
                            required
                          />
                        </div>
                      </div>
                    ) : (
                      <div className="remote-daemon-grid-4">
                        <div className="cyber-field-group">
                          <label className="cyber-label" htmlFor="rd-tun-raddr">LISTEN ADDRESS (REMOTE DAEMON)</label>
                          <input
                            id="rd-tun-raddr"
                            className="cyber-hud-input"
                            value={tunnelRemoteAddr}
                            onChange={(e) => setTunnelRemoteAddr(e.target.value)}
                          />
                        </div>
                        <div className="cyber-field-group">
                          <label className="cyber-label" htmlFor="rd-tun-rport">
                            LISTEN PORT (REMOTE DAEMON) <span className="req">*</span>
                          </label>
                          <input
                            id="rd-tun-rport"
                            className="cyber-hud-input"
                            type="number"
                            min={1}
                            max={65535}
                            value={tunnelRemotePort}
                            onChange={(e) => setTunnelRemotePort(e.target.value)}
                            required
                          />
                        </div>
                        <div className="cyber-field-group">
                          <label className="cyber-label" htmlFor="rd-tun-laddr">TARGET HOST (ON THIS PC)</label>
                          <input
                            id="rd-tun-laddr"
                            className="cyber-hud-input"
                            value={tunnelLocalAddr}
                            onChange={(e) => setTunnelLocalAddr(e.target.value)}
                          />
                        </div>
                        <div className="cyber-field-group">
                          <label className="cyber-label" htmlFor="rd-tun-lport">
                            TARGET PORT (ON THIS PC) <span className="req">*</span>
                          </label>
                          <input
                            id="rd-tun-lport"
                            className="cyber-hud-input"
                            type="number"
                            min={1}
                            max={65535}
                            value={tunnelLocalPort}
                            onChange={(e) => setTunnelLocalPort(e.target.value)}
                            required
                          />
                        </div>
                      </div>
                    )}

                    <div className="remote-daemon-tunnel-action-row">
                      <div className="remote-daemon-route-preview">
                        {tunnelKind === 'forward' ? (
                          <span>
                            Opens <code>{tunnelLocalAddr || '127.0.0.1'}:{tunnelLocalPort || '?'}</code> on <strong>this PC</strong>{' '}
                            <CyberIcon name="arrow-right" size={11} /> forwards to{' '}
                            <code>{tunnelRemoteAddr || '127.0.0.1'}:{tunnelRemotePort || '?'}</code> on/via <strong>remote daemon</strong>.
                          </span>
                        ) : (
                          <span>
                            Opens <code>{tunnelRemoteAddr || '127.0.0.1'}:{tunnelRemotePort || '?'}</code> on <strong>remote daemon</strong>{' '}
                            <CyberIcon name="arrow-right" size={11} /> forwards back to{' '}
                            <code>{tunnelLocalAddr || '127.0.0.1'}:{tunnelLocalPort || '?'}</code> on <strong>this PC</strong>.
                          </span>
                        )}
                      </div>
                      <button type="submit" className="cyber-btn cyber-btn-secondary cyber-btn-sm" disabled={busy}>
                        <CyberIcon name="plus" size={12} />
                        <span>OPEN SESSION TUNNEL</span>
                      </button>
                    </div>
                  </form>

                  {/* Active Tunnels List */}
                  <div className="cyber-hud-card remote-daemon-card">
                    <div className="remote-daemon-card-header">
                      <span className="cyber-hazard-stripes">///</span>
                      <CyberIcon name="network" size={13} />
                      <span>ACTIVE SESSION TUNNELS ({tunnelCount})</span>
                    </div>
                    {!status.tunnels || status.tunnels.length === 0 ? (
                      <div className="cyber-form-hint">
                        No active session tunnels yet. Open a Local Forward (-L) above to reach a web UI or proxy running on the remote host from this PC.
                      </div>
                    ) : (
                      <div className="remote-daemon-tunnel-list">
                        {status.tunnels.map((t) => {
                          const localEndpoint = `${t.localAddr}:${t.localPort}`;
                          const copyTarget = t.kind === 'socks5' ? `socks5h://${localEndpoint}` : `http://${localEndpoint}`;
                          return (
                            <div key={t.id} className="remote-daemon-tunnel-row">
                              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.2rem', minWidth: 0 }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                                  <span className="status-led led-sm led-active" aria-hidden="true" />
                                  <span className={`remote-daemon-kind-badge is-${t.kind}`}>
                                    {t.kind === 'forward' ? 'FWD -L' : t.kind === 'reverse' ? 'REV -R' : 'SOCKS5'}
                                  </span>
                                  <strong className="remote-daemon-tunnel-title">{t.label}</strong>
                                </div>
                                <div className="remote-daemon-tunnel-meta">
                                  {t.kind === 'socks5' ? (
                                    <span>This PC {localEndpoint} <CyberIcon name="arrow-right" size={10} /> Remote Network Exit</span>
                                  ) : t.kind === 'forward' ? (
                                    <span>This PC {localEndpoint} <CyberIcon name="arrow-right" size={10} /> Remote {t.remoteAddr}:{t.remotePort}</span>
                                  ) : (
                                    <span>Remote {t.remoteAddr}:{t.remotePort} <CyberIcon name="arrow-right" size={10} /> This PC {localEndpoint}</span>
                                  )}
                                  <span style={{ color: 'var(--text-muted)' }}>
                                    · {t.activeConns} conn · {formatBytes(t.bytesIn)} in / {formatBytes(t.bytesOut)} out
                                  </span>
                                </div>
                              </div>
                              <div style={{ display: 'flex', gap: '0.4rem', flexShrink: 0 }}>
                                <button
                                  type="button"
                                  className={`cyber-btn-copy ${copiedKey === t.id ? 'is-copied' : ''}`}
                                  onClick={() => copyText(t.id, copyTarget, t.label)}
                                  title={`Copy ${copyTarget}`}
                                >
                                  <CyberIcon name={copiedKey === t.id ? 'check' : 'copy'} size={12} />
                                </button>
                                <button
                                  type="button"
                                  className="cyber-hud-btn btn-danger btn-sm"
                                  onClick={() => void onStopTunnel(t.id)}
                                  aria-label={`Stop tunnel ${t.label}`}
                                >
                                  <CyberIcon name="stop" size={11} />
                                  <span>STOP</span>
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* Session Lifecycle Controls */}
                  <div className="cyber-hud-card remote-daemon-card">
                    <div className="remote-daemon-card-header">
                      <span className="cyber-hazard-stripes">///</span>
                      <CyberIcon name="desktop" size={13} />
                      <span>DAEMON LIFECYCLE</span>
                    </div>
                    <div className="remote-daemon-lifecycle-hints">
                      <div>
                        <strong>Detach Client / Closing App:</strong> Disconnects only this desktop window and returns to local mode. The remote daemon stays alive in the background with all open shells, listeners, and pivots preserved for re-attach (local session tunnels close until you re-attach).
                      </div>
                      <div>
                        <strong>Stop Remote Daemon:</strong> Shuts down the remote daemon process on the host and terminates all remote sessions, listeners, and pivots.
                      </div>
                    </div>
                    <div className="cyber-dialog-actions" style={{ justifyContent: 'space-between', marginTop: '0.25rem' }}>
                      <div>
                        {!confirmStopDaemon ? (
                          <button
                            type="button"
                            className="cyber-btn cyber-btn-danger cyber-btn-sm"
                            disabled={busy}
                            onClick={() => setConfirmStopDaemon(true)}
                          >
                            <CyberIcon name="stop" size={12} />
                            <span>STOP REMOTE DAEMON</span>
                          </button>
                        ) : (
                          <div style={{ display: 'flex', gap: '0.45rem', alignItems: 'center', flexWrap: 'wrap' }}>
                            <span className="remote-daemon-confirm-text">Terminate remote daemon &amp; all sessions?</span>
                            <button
                              type="button"
                              className="cyber-btn cyber-btn-danger cyber-btn-sm"
                              disabled={busy}
                              onClick={() => {
                                setConfirmStopDaemon(false);
                                void onStopDaemon();
                              }}
                            >
                              CONFIRM STOP
                            </button>
                            <button
                              type="button"
                              className="cyber-btn cyber-btn-secondary cyber-btn-sm"
                              onClick={() => setConfirmStopDaemon(false)}
                            >
                              CANCEL
                            </button>
                          </div>
                        )}
                      </div>
                      <button
                        type="button"
                        className="cyber-btn cyber-btn-secondary cyber-btn-sm"
                        disabled={busy}
                        onClick={() => void onDetach()}
                      >
                        <CyberIcon name="arrow-left" size={12} />
                        <span>DETACH CLIENT (KEEP DAEMON ALIVE)</span>
                      </button>
                    </div>
                  </div>
                </>
              )}
            </div>
          )}
        </div>

        {/* Footer Info Strip */}
        <div className="cyber-totp-footer">
          <span className="footer-hazard">///</span>
          <span className="footer-text">
            FULL REMOTE BACKEND · MULTIPLEXED SSH / TLS 1.3 · FORWARD / REVERSE / SOCKS5 SESSION TUNNELS
          </span>
          <button type="button" className="cyber-btn cyber-btn-secondary cyber-btn-sm" onClick={onClose}>
            CLOSE
          </button>
        </div>
      </div>
    </div>
  );
};
