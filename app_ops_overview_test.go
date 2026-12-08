package main

import (
	"context"
	"io"
	"strings"
	"testing"

	"doubleagent/backend/core"
	"doubleagent/backend/remoteagent"
)

type mockExecRawTransport struct {
	core.SshTransport
	calls []struct {
		cmd   string
		stdin string
	}
	acceptPassword string
	allowNoPasswd  bool
}

func (m *mockExecRawTransport) ExecRaw(_ context.Context, _ string, command string, stdin []byte, _ int) ([]byte, []byte, int, error) {
	m.calls = append(m.calls, struct {
		cmd   string
		stdin string
	}{cmd: command, stdin: string(stdin)})

	if strings.HasPrefix(command, "sudo -n ") {
		if m.allowNoPasswd {
			return nil, nil, 0, nil
		}
		return nil, []byte("sudo: a password is required"), 1, nil
	}
	if strings.HasPrefix(command, "sudo -S ") {
		if m.acceptPassword != "" && strings.TrimSpace(string(stdin)) == m.acceptPassword {
			return nil, nil, 0, nil
		}
		return nil, []byte("sudo: 1 incorrect password attempt"), 1, nil
	}
	return nil, []byte("unexpected command"), 1, nil
}

func TestGlobalOpsOverview_AggregatesLocalAndRemoteSimultaneously_F46(t *testing.T) {
	app := NewAppWithDependencies(nil, nil, nil, nil)
	defer app.shutdown(context.Background())

	// Start 1 local listener.
	localInfo, err := app.StartManagedListener(core.ListenerProfile{
		Name:        "Local Catcher",
		Kind:        "reverse",
		Tool:        "builtin",
		BindAddress: "127.0.0.1",
		BindPort:    19441,
	})
	if err != nil {
		t.Fatalf("start local listener failed: %v", err)
	}

	// Attach an in-memory remote agent server over io.Pipe (keep activeExecAgentID = "" so Exec is Local!).
	c2sR, c2sW := io.Pipe()
	s2cR, s2cW := io.Pipe()
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()

	srv := remoteagent.NewServer(c2sR, s2cW)
	go func() { _ = srv.Serve(ctx) }()

	client := remoteagent.NewClientFromStreams(c2sW, s2cR, func() error {
		_ = c2sW.Close()
		_ = s2cW.Close()
		return nil
	}, nil, nil)
	defer func() { _ = client.Close() }()

	remoteInfo, err := client.StartListener(ctx, core.ListenerProfile{
		Name:        "Remote Catcher",
		Kind:        "reverse",
		Tool:        "builtin",
		BindAddress: "127.0.0.1",
		BindPort:    19442,
	})
	if err != nil {
		t.Fatalf("start remote listener failed: %v", err)
	}

	app.mu.Lock()
	app.remoteAgents["ssh-linux-1"] = client
	app.remoteAgentInfos["ssh-linux-1"] = core.RemoteAgentInfo{
		SessionID:   "ssh-linux-1",
		Label:       "linux-host",
		Hostname:    "linux-host",
		PrimaryIP:   "10.10.14.8",
		ConnectedAt: "2026-11-27T12:00:00Z",
	}
	app.activeExecAgentID = "" // Actively in LOCAL mode!
	app.mu.Unlock()

	overview := app.GetGlobalOpsOverview()
	if overview.ActiveMode != "local" {
		t.Fatalf("expected ActiveMode=local, got %q", overview.ActiveMode)
	}
	if len(overview.Local.Listeners) != 1 || overview.Local.Listeners[0].ID != localInfo.ID {
		t.Fatalf("expected 1 local listener, got %+v", overview.Local.Listeners)
	}
	if len(overview.Agents) != 1 || len(overview.Agents[0].Listeners) != 1 || overview.Agents[0].Listeners[0].ID != remoteInfo.ID {
		t.Fatalf("expected 1 remote agent with 1 listener even while in Local mode, got %+v", overview.Agents)
	}

	// Stop the remote agent listener directly while active context is still LOCAL!
	if err := app.StopOpsEndpoint("ssh-linux-1", "shell-listener", remoteInfo.ID); err != nil {
		t.Fatalf("StopOpsEndpoint(remote) failed: %v", err)
	}
	after := app.GetGlobalOpsOverview()
	if len(after.Agents[0].Listeners) != 0 {
		t.Fatalf("expected remote listener stopped, got %+v", after.Agents[0].Listeners)
	}
	if len(after.Local.Listeners) != 1 {
		t.Fatalf("expected local listener still running, got %+v", after.Local.Listeners)
	}
}

func TestPrivilegedPortElevation_TriesVaultPasswordAndPromptsWhenUnavailable_F46(t *testing.T) {
	mockTr := &mockExecRawTransport{}
	app := NewAppWithDependencies(mockTr, nil, nil, nil)
	defer app.shutdown(context.Background())

	c2sR, c2sW := io.Pipe()
	s2cR, s2cW := io.Pipe()
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()

	srv := remoteagent.NewServer(c2sR, s2cW)
	go func() { _ = srv.Serve(ctx) }()
	client := remoteagent.NewClientFromStreams(c2sW, s2cR, func() error {
		_ = c2sW.Close()
		_ = s2cW.Close()
		return nil
	}, nil, nil)
	defer func() { _ = client.Close() }()

	agentInfo := &core.RemoteAgentInfo{SessionID: "ssh-linux-2", Hostname: "linux-host"}

	// Case 1: No NOPASSWD and no Vault/session password -> must ask user via ELEVATION_PASSWORD_REQUIRED sentinel.
	_, err := app.elevateRemoteBind(ctx, "ssh-linux-2", agentInfo, client, "0.0.0.0", 443, "")
	if err == nil || !strings.HasPrefix(err.Error(), core.ElevationPasswordRequiredPrefix) {
		t.Fatalf("expected ELEVATION_PASSWORD_REQUIRED error, got: %v", err)
	}

	// Case 2: Cached session password matches sudo -> elevates cleanly without prompting!
	mockTr.acceptPassword = "operator-secret-pw"
	app.mu.Lock()
	app.sessionPasswords["ssh-linux-2"] = "operator-secret-pw"
	app.mu.Unlock()

	tok, err := app.elevateRemoteBind(ctx, "ssh-linux-2", agentInfo, client, "0.0.0.0", 443, "")
	if err != nil || tok == "" {
		t.Fatalf("expected elevation to succeed with cached/vault password, got token=%q err=%v", tok, err)
	}
}
