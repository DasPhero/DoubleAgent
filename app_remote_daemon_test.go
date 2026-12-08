package main

import (
	"bytes"
	"context"
	"crypto/tls"
	"encoding/json"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"doubleagent/backend/core"
	"doubleagent/backend/remotedaemon"
	"doubleagent/backend/vault"
)

func TestApp_RemoteDaemonTLSAttachRPCAndTunnels_F49(t *testing.T) {
	// 1. Spin up a real headless remote App instance (simulating the remote Linux daemon host)
	remoteVault := vault.NewStore(vault.StoreOptions{
		FilePath: t.TempDir() + "/remote.vault",
	})
	var srv *remotedaemon.DaemonServer
	remoteApp := NewAppWithDependencies(nil, nil, remoteVault, func(ctx context.Context, name string, data ...interface{}) {
		if srv != nil {
			srv.EmitEvent(ctx, name, data...)
		}
	})
	remoteApp.startup(context.Background())
	defer remoteApp.shutdown(context.Background())

	// Seed a host inside the REMOTE daemon's vault so we can prove RPC reads from remote, NOT local!
	if err := remoteApp.SaveHost(core.HostRecord{
		ID:      "remote-target-1",
		Label:   "Internal DC01 (Remote)",
		Address: "10.10.20.10",
		Port:    22,
	}); err != nil {
		t.Fatalf("remote SaveHost failed: %v", err)
	}

	tlsCfg, fp, err := remotedaemon.LoadOrGenerateTLSConfig("")
	if err != nil {
		t.Fatalf("LoadOrGenerateTLSConfig: %v", err)
	}
	token, err := remotedaemon.GenerateAuthToken()
	if err != nil {
		t.Fatalf("GenerateAuthToken: %v", err)
	}
	ln, err := tls.Listen("tcp", "127.0.0.1:0", tlsCfg)
	if err != nil {
		t.Fatalf("tls.Listen: %v", err)
	}
	defer ln.Close()

	srv = remotedaemon.NewDaemonServer(remotedaemon.ServerOptions{
		Target:      remoteApp,
		Blocklist:   remoteDaemonRPCBlocklist,
		AuthToken:   token,
		ListenAddr:  ln.Addr().String(),
		Fingerprint: fp,
		Version:     "0.1.0-test",
	})
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	go func() { _ = srv.ServeListener(ctx, ln, true) }()

	// 2. Spin up a completely separate local thin-client App (empty local vault!)
	localVault := vault.NewStore(vault.StoreOptions{
		FilePath: t.TempDir() + "/local.vault",
	})
	localApp := NewAppWithDependencies(nil, nil, localVault, func(_ context.Context, _ string, _ ...interface{}) {})
	localApp.startup(context.Background())
	defer localApp.shutdown(context.Background())

	// Attach local GUI App to remote daemon over Direct TLS 1.3 + pinned fingerprint + token
	status, err := localApp.AttachRemoteDaemonTLS(core.RemoteDaemonTLSRequest{
		Address:     ln.Addr().String(),
		Token:       token,
		Fingerprint: fp,
		Label:       "Remote Linux Host",
	})
	if err != nil {
		t.Fatalf("AttachRemoteDaemonTLS failed: %v", err)
	}
	if !status.Attached || status.Mode != "tls" || status.Info == nil || status.Info.Label != "Remote Linux Host" {
		t.Fatalf("unexpected attached status: %+v", status)
	}

	// 3. Call GetVaultSummary through InvokeRemoteDaemonRPC — must return the REMOTE daemon's host!
	rawJSON, err := localApp.InvokeRemoteDaemonRPC("GetVaultSummary", "[]")
	if err != nil {
		t.Fatalf("InvokeRemoteDaemonRPC(GetVaultSummary) failed: %v", err)
	}
	var summary core.VaultSummary
	if err := json.Unmarshal([]byte(rawJSON), &summary); err != nil {
		t.Fatalf("unmarshal remote VaultSummary: %v", err)
	}
	found := false
	for _, h := range summary.Hosts {
		if h.ID == "remote-target-1" && h.Address == "10.10.20.10" {
			found = true
		}
	}
	if !found {
		t.Fatalf("expected remote host remote-target-1 in proxied VaultSummary, got %+v", summary.Hosts)
	}

	// 4. Verify local-only methods cannot be recursively proxied
	if _, err := localApp.InvokeRemoteDaemonRPC("AttachRemoteDaemonTLS", "[]"); err == nil {
		t.Fatalf("expected local-only method to be blocked from remote RPC proxy")
	}

	// 5. Start and stop a built-in SOCKS5 tunnel on the attached daemon link
	tun, err := localApp.StartRemoteDaemonTunnel(core.DaemonTunnelSpec{
		Kind:      core.DaemonTunnelSocks5,
		LocalAddr: "127.0.0.1",
		LocalPort: 0, // Validate defaults 0 -> 1080; use ephemeral-safe high port below if needed
	})
	if err != nil {
		tun, err = localApp.StartRemoteDaemonTunnel(core.DaemonTunnelSpec{
			Kind:      core.DaemonTunnelSocks5,
			LocalAddr: "127.0.0.1",
			LocalPort: 19081,
		})
		if err != nil {
			t.Fatalf("StartRemoteDaemonTunnel failed: %v", err)
		}
	}
	if tun.Kind != core.DaemonTunnelSocks5 || tun.Status != "active" {
		t.Fatalf("unexpected tunnel info: %+v", tun)
	}
	if err := localApp.StopRemoteDaemonTunnel(tun.ID); err != nil {
		t.Fatalf("StopRemoteDaemonTunnel failed: %v", err)
	}

	// 6. Detach cleanly — remote daemon must keep running and retain its vault state!
	detached := localApp.DetachRemoteDaemon()
	if detached.Attached || detached.Mode != "local" {
		t.Fatalf("expected detached local status, got %+v", detached)
	}
	time.Sleep(30 * time.Millisecond)

	// Re-attach to verify persistence
	reStatus, err := localApp.AttachRemoteDaemonTLS(core.RemoteDaemonTLSRequest{
		Address:     ln.Addr().String(),
		Token:       token,
		Fingerprint: fp,
	})
	if err != nil || !reStatus.Attached {
		t.Fatalf("re-attach failed: status=%+v err=%v", reStatus, err)
	}
	_ = localApp.DetachRemoteDaemon()
}

func TestRemoteDaemonTerminalSessionsListScrollbackAndKill_F49(t *testing.T) {
	dir := t.TempDir()
	store := vault.NewStore(vault.StoreOptions{FilePath: filepath.Join(dir, "vault.da")})
	app := NewAppWithDependencies(nil, nil, store, func(context.Context, string, ...interface{}) {})
	t.Cleanup(func() {
		app.shutdown(context.Background())
	})

	sid, err := app.OpenLocalTerminal("sh", core.TerminalSize{Cols: 80, Rows: 24})
	if err != nil {
		t.Fatalf("OpenLocalTerminal failed: %v", err)
	}
	if err := app.WriteTerminal(sid, "echo DAEMON_PERSIST_MARKER_49\n"); err != nil {
		t.Fatalf("WriteTerminal failed: %v", err)
	}

	deadline := time.Now().Add(4 * time.Second)
	var scrollback string
	for time.Now().Before(deadline) {
		scrollback = app.GetTerminalScrollback(sid)
		if strings.Contains(scrollback, "DAEMON_PERSIST_MARKER_49") {
			break
		}
		time.Sleep(30 * time.Millisecond)
	}
	if !strings.Contains(scrollback, "DAEMON_PERSIST_MARKER_49") {
		t.Fatalf("expected scrollback to contain marker, got %q", scrollback)
	}

	sessions := app.ListActiveTerminalSessions()
	if len(sessions) != 1 || sessions[0].SessionID != sid || sessions[0].Kind != "local" {
		t.Fatalf("unexpected active terminal sessions: %+v", sessions)
	}
	if sessions[0].BufferedBytes == 0 || sessions[0].StartedAt == "" {
		t.Fatalf("expected non-zero buffered bytes and startedAt, got %+v", sessions[0])
	}

	// Verify ANSI stripping in LastLine helper
	if got := extractLastOutputLine([]byte("\x1b[32mStarting VPN\x1b[0m\r\n\x1b]0;title\x07\x1b[1;36mInitialization Sequence Completed\x1b[0m\r\n")); got != "Initialization Sequence Completed" {
		t.Fatalf("unexpected LastLine extraction: %q", got)
	}

	// Verify scrollback ring buffer cap (256 KiB)
	bigChunk := bytes.Repeat([]byte("A"), maxTerminalScrollbackBytes+1024)
	app.appendTerminalScrollback(sid, bigChunk)
	if got := len(app.GetTerminalScrollback(sid)); got != maxTerminalScrollbackBytes {
		t.Fatalf("expected scrollback capped at %d bytes, got %d", maxTerminalScrollbackBytes, got)
	}

	// Kill session via DisconnectSession and ensure metadata + scrollback are cleaned up
	if err := app.DisconnectSession(sid); err != nil {
		t.Fatalf("DisconnectSession failed: %v", err)
	}
	if remaining := app.ListActiveTerminalSessions(); len(remaining) != 0 {
		t.Fatalf("expected 0 active sessions after kill, got %+v", remaining)
	}
	if sb := app.GetTerminalScrollback(sid); sb != "" {
		t.Fatalf("expected empty scrollback after kill, got %d bytes", len(sb))
	}
}
