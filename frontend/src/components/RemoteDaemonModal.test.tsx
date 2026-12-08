import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { RemoteDaemonModal } from './RemoteDaemonModal';
import {
  DAEMON_TLS_FINGERPRINT_REQUIRED_PREFIX,
  type RemoteDaemonStatus,
} from '../types/remoteDaemon';

const DETACHED_STATUS: RemoteDaemonStatus = {
  attached: false,
  mode: 'local',
  tunnels: [],
};

const ATTACHED_STATUS: RemoteDaemonStatus = {
  attached: true,
  mode: 'ssh',
  info: {
    hostname: 'remote-host',
    os: 'linux',
    arch: 'amd64',
    pid: 4242,
    homeDir: '/home/operator',
    startedAt: '2026-12-08T00:00:00Z',
    connectedAt: '2026-12-08T00:10:00Z',
    mode: 'ssh',
    target: 'operator@10.0.0.5',
    label: 'Remote Host',
    socketPath: '/home/operator/.doubleagent/daemon.sock',
    version: '0.1.0',
  },
  tunnels: [
    {
      id: 'dtun-1',
      label: 'Web Proxy',
      kind: 'forward',
      localAddr: '127.0.0.1',
      localPort: 8080,
      remoteAddr: '127.0.0.1',
      remotePort: 8080,
      status: 'active',
      activeConns: 2,
      bytesIn: 2048,
      bytesOut: 1024,
      startedAt: '2026-12-08T00:11:00Z',
    },
  ],
};

describe('RemoteDaemonModal (F-49)', () => {
  it('supports Mode A SSH attach with saved host target', async () => {
    const onAttachSSH = vi.fn().mockResolvedValue(undefined);
    render(
      <RemoteDaemonModal
        open={true}
        status={DETACHED_STATUS}
        sshTargets={[
          { kind: 'host', id: 'h-remote', label: 'Remote Host', address: '10.0.0.5', port: 22, username: 'operator' },
        ]}
        onClose={vi.fn()}
        onRefreshTargets={vi.fn()}
        onAttachSSH={onAttachSSH}
        onAttachTLS={vi.fn()}
        onDetach={vi.fn()}
        onStopDaemon={vi.fn()}
        onStartTunnel={vi.fn()}
        onStopTunnel={vi.fn()}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: /Attach over SSH/i }));
    await waitFor(() => {
      expect(onAttachSSH).toHaveBeenCalledWith(
        expect.objectContaining({
          hostId: 'h-remote',
          autoDeploy: true,
        })
      );
    });
  });

  it('handles Mode B Direct TLS TOFU fingerprint prompt and trust retry', async () => {
    const fakeFP = 'AA:BB:CC:DD:EE:FF:00:11:22:33:44:55:66:77:88:99:AA:BB:CC:DD:EE:FF:00:11:22:33:44:55:66:77:88:99';
    const onAttachTLS = vi
      .fn()
      .mockRejectedValueOnce(new Error(`${DAEMON_TLS_FINGERPRINT_REQUIRED_PREFIX}${fakeFP}`))
      .mockResolvedValueOnce(undefined);

    render(
      <RemoteDaemonModal
        open={true}
        initialTab="tls"
        status={DETACHED_STATUS}
        sshTargets={[]}
        onClose={vi.fn()}
        onRefreshTargets={vi.fn()}
        onAttachSSH={vi.fn()}
        onAttachTLS={onAttachTLS}
        onDetach={vi.fn()}
        onStopDaemon={vi.fn()}
        onStartTunnel={vi.fn()}
        onStopTunnel={vi.fn()}
      />
    );

    fireEvent.change(screen.getByLabelText(/Daemon Address/i), { target: { value: '10.10.14.5:7443' } });
    fireEvent.change(screen.getByLabelText(/Authentication Token/i), { target: { value: 'secret-token' } });
    fireEvent.click(screen.getByRole('button', { name: /Connect over TLS 1\.3/i }));

    await waitFor(() => {
      expect(screen.getByText(fakeFP)).toBeTruthy();
    });

    fireEvent.click(screen.getByRole('button', { name: /Trust Fingerprint & Connect/i }));
    await waitFor(() => {
      expect(onAttachTLS).toHaveBeenLastCalledWith(
        expect.objectContaining({
          address: '10.10.14.5:7443',
          token: 'secret-token',
          fingerprint: fakeFP,
        })
      );
    });
  });

  it('manages built-in Forward and SOCKS5 session tunnels when attached', async () => {
    const onStartTunnel = vi.fn().mockResolvedValue({
      id: 'dtun-socks',
      label: 'SOCKS5 Proxy (:1080)',
      kind: 'socks5',
      localAddr: '127.0.0.1',
      localPort: 1080,
      status: 'active',
      activeConns: 0,
      bytesIn: 0,
      bytesOut: 0,
      startedAt: '2026-12-08T00:12:00Z',
    });
    const onStopTunnel = vi.fn().mockResolvedValue(undefined);

    render(
      <RemoteDaemonModal
        open={true}
        status={ATTACHED_STATUS}
        sshTargets={[]}
        onClose={vi.fn()}
        onRefreshTargets={vi.fn()}
        onAttachSSH={vi.fn()}
        onAttachTLS={vi.fn()}
        onDetach={vi.fn()}
        onStopDaemon={vi.fn()}
        onStartTunnel={onStartTunnel}
        onStopTunnel={onStopTunnel}
      />
    );

    expect(screen.getByText(/Web Proxy/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Start SOCKS5 Proxy/i }));
    await waitFor(() => {
      expect(onStartTunnel).toHaveBeenCalledWith(
        expect.objectContaining({
          kind: 'socks5',
          localAddr: '127.0.0.1',
          localPort: 1080,
        })
      );
    });

    fireEvent.click(screen.getByRole('button', { name: /Stop tunnel Web Proxy/i }));
    await waitFor(() => {
      expect(onStopTunnel).toHaveBeenCalledWith('dtun-1');
    });

    // Verify client-perspective labels, live route preview, lifecycle guidance, and removal of file transfer card
    expect(screen.getByLabelText(/LISTEN PORT \(THIS PC\)/i)).toBeTruthy();
    expect(screen.getByLabelText(/TARGET PORT \(REMOTE\)/i)).toBeTruthy();
    expect(screen.queryByText(/WORKSTATION <-> DAEMON FILE TRANSFER/i)).toBeNull();
    expect(screen.getByText(/Detach Client \/ Closing App:/i)).toBeTruthy();

    fireEvent.change(screen.getByLabelText(/DIRECTION/i), { target: { value: 'reverse' } });
    expect(screen.getByLabelText(/LISTEN PORT \(REMOTE DAEMON\)/i)).toBeTruthy();
    expect(screen.getByLabelText(/TARGET PORT \(ON THIS PC\)/i)).toBeTruthy();
  });

  it('displays live attach stage and byte-level SFTP upload progress', () => {
    render(
      <RemoteDaemonModal
        open={true}
        status={DETACHED_STATUS}
        attachProgress={{
          stage: 'uploading',
          message: 'Uploading doubleagent-daemon-linux-amd64 (7.0 / 14.0 MiB · 50%)...',
          bytesSent: 7 * 1024 * 1024,
          bytesTotal: 14 * 1024 * 1024,
          percent: 50,
        }}
        sshTargets={[]}
        onClose={vi.fn()}
        onRefreshTargets={vi.fn()}
        onAttachSSH={vi.fn()}
        onAttachTLS={vi.fn()}
        onDetach={vi.fn()}
        onStopDaemon={vi.fn()}
        onStartTunnel={vi.fn()}
        onStopTunnel={vi.fn()}
      />
    );

    expect(screen.getByText('UPLOADING')).toBeTruthy();
    expect(screen.getByText(/Uploading doubleagent-daemon-linux-amd64/i)).toBeTruthy();
    expect(screen.getByText(/7\.00 MiB \/ 14\.00 MiB · 50%/i)).toBeTruthy();
  });

  it('lists running daemon terminal sessions with re-attach and kill controls', async () => {
    const onReattach = vi.fn().mockResolvedValue(undefined);
    const onReattachAll = vi.fn().mockResolvedValue(undefined);
    const onKill = vi.fn().mockResolvedValue(undefined);

    render(
      <RemoteDaemonModal
        open={true}
        status={ATTACHED_STATUS}
        sshTargets={[]}
        daemonSessions={[
          {
            sessionId: 'pty-vpn',
            kind: 'local',
            title: 'Local (zsh)',
            startedAt: '2026-12-08T10:00:00Z',
            bufferedBytes: 4096,
            lastLine: 'Initialization Sequence Completed',
          },
          {
            sessionId: 'ssh-web',
            kind: 'ssh',
            title: 'root@10.0.0.10:22',
            startedAt: '2026-12-08T10:05:00Z',
            bufferedBytes: 1024,
            lastLine: 'Setting up openssl...',
          },
        ]}
        openSessionIds={['ssh-web']}
        onClose={vi.fn()}
        onRefreshTargets={vi.fn()}
        onRefreshDaemonSessions={vi.fn()}
        onAttachSSH={vi.fn()}
        onAttachTLS={vi.fn()}
        onDetach={vi.fn()}
        onStopDaemon={vi.fn()}
        onStartTunnel={vi.fn()}
        onStopTunnel={vi.fn()}
        onReattachDaemonSession={onReattach}
        onReattachAllDaemonSessions={onReattachAll}
        onKillDaemonSession={onKill}
      />
    );

    expect(screen.getByText(/RUNNING DAEMON TERMINALS \(2\) · 1 DETACHED/i)).toBeTruthy();
    expect(screen.getByText('Initialization Sequence Completed')).toBeTruthy();
    expect(screen.getByText('DETACHED')).toBeTruthy();
    expect(screen.getByText('OPEN IN TAB')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /Re-attach session Local \(zsh\)/i }));
    await waitFor(() => {
      expect(onReattach).toHaveBeenCalledWith(expect.objectContaining({ sessionId: 'pty-vpn' }));
    });

    fireEvent.click(screen.getByRole('button', { name: /RE-ATTACH ALL \(1\)/i }));
    await waitFor(() => {
      expect(onReattachAll).toHaveBeenCalledTimes(1);
    });

    fireEvent.click(screen.getByRole('button', { name: /Kill session Local \(zsh\)/i }));
    await waitFor(() => {
      expect(onKill).toHaveBeenCalledWith('pty-vpn');
    });
  });
});
