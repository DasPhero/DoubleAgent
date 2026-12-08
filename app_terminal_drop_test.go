package main

import (
	"context"
	"encoding/base64"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"doubleagent/backend/core"
	"doubleagent/backend/vault"
)

type recordingSftpClient struct {
	fakeSftpClient
	uploads map[string][]byte
}

func (r *recordingSftpClient) Upload(_ context.Context, localPath, remotePath string, _ func(int64, int64)) error {
	data, err := os.ReadFile(localPath)
	if err != nil {
		return err
	}
	if r.uploads == nil {
		r.uploads = make(map[string][]byte)
	}
	r.uploads[remotePath] = data
	return nil
}

func TestTerminalDrop_LocalShellLivePwdMultiChunkAndTraversalProtection_F49(t *testing.T) {
	dir := t.TempDir()
	targetDir := filepath.Join(dir, "opt_test")
	if err := os.MkdirAll(targetDir, 0o755); err != nil {
		t.Fatalf("mkdir targetDir: %v", err)
	}

	store := vault.NewStore(vault.StoreOptions{FilePath: filepath.Join(dir, "vault.da")})
	app := NewAppWithDependencies(nil, nil, store, func(context.Context, string, ...interface{}) {})
	t.Cleanup(func() {
		app.shutdown(context.Background())
	})

	sid, err := app.OpenLocalTerminal("sh", core.TerminalSize{Cols: 80, Rows: 24})
	if err != nil {
		t.Fatalf("OpenLocalTerminal failed: %v", err)
	}
	if err := app.WriteTerminal(sid, "cd "+targetDir+"\n"); err != nil {
		t.Fatalf("WriteTerminal cd failed: %v", err)
	}

	deadline := time.Now().Add(4 * time.Second)
	var cwdInfo core.SessionWorkingDirInfo
	for time.Now().Before(deadline) {
		cwdInfo = app.GetSessionWorkingDir(sid, "")
		if cwdInfo.Path == targetDir {
			break
		}
		time.Sleep(30 * time.Millisecond)
	}
	if cwdInfo.Path != targetDir || !cwdInfo.CanDrop || !cwdInfo.Exact || cwdInfo.Source != "proc" {
		t.Fatalf("expected live /proc cwd %q, got %+v", targetDir, cwdInfo)
	}

	// 1. Multi-chunk upload of first file into live pwd
	part1 := []byte("{\"requests\":[")
	part2 := []byte("{\"id\":1,\"url\":\"https://example.internal\"}]}\n")
	res0, err := app.UploadDroppedFileChunkToSession(
		"up-1", sid, "caido-export.json", "",
		base64.StdEncoding.EncodeToString(part1), 0, false,
	)
	if err != nil || res0.Done {
		t.Fatalf("chunk 0 failed: res=%+v err=%v", res0, err)
	}
	res1, err := app.UploadDroppedFileChunkToSession(
		"up-1", sid, "caido-export.json", "",
		base64.StdEncoding.EncodeToString(part2), 1, true,
	)
	if err != nil || !res1.Done || res1.DestDir != targetDir {
		t.Fatalf("chunk 1 failed: res=%+v err=%v", res1, err)
	}

	got1, err := os.ReadFile(filepath.Join(targetDir, "caido-export.json"))
	if err != nil {
		t.Fatalf("read uploaded file 1: %v", err)
	}
	want1 := append(append([]byte{}, part1...), part2...)
	if string(got1) != string(want1) {
		t.Fatalf("file 1 content mismatch: got %q want %q", string(got1), string(want1))
	}

	// 2. Drop a second file sequentially into the same folder
	res2, err := app.UploadDroppedFileChunkToSession(
		"up-2", sid, "notes.txt", "",
		base64.StdEncoding.EncodeToString([]byte("second file\n")), 0, true,
	)
	if err != nil || !res2.Done || res2.DestPath != filepath.Join(targetDir, "notes.txt") {
		t.Fatalf("second drop failed: res=%+v err=%v", res2, err)
	}

	// 3. Path traversal filename is flattened to basename inside targetDir; ".." is rejected
	resTrav, err := app.UploadDroppedFileChunkToSession(
		"up-3", sid, "../../etc/evil.txt", "",
		base64.StdEncoding.EncodeToString([]byte("contained")), 0, true,
	)
	if err != nil || resTrav.DestPath != filepath.Join(targetDir, "evil.txt") {
		t.Fatalf("expected sanitized basename inside targetDir, got res=%+v err=%v", resTrav, err)
	}
	if _, err := app.UploadDroppedFileChunkToSession("up-bad", sid, "..", "", "", 0, true); err == nil {
		t.Fatalf("expected error for invalid filename '..'")
	}

	// Verify no leftover .da-drop-*.tmp staging files remain
	entries, err := os.ReadDir(targetDir)
	if err != nil {
		t.Fatalf("readdir targetDir: %v", err)
	}
	for _, e := range entries {
		if strings.HasPrefix(e.Name(), ".da-drop-") {
			t.Fatalf("leftover temp file found: %s", e.Name())
		}
	}
}

func TestTerminalDrop_OSC7ParsingAndSSHUploadViaSFTP_F49(t *testing.T) {
	if got := extractLastOSC7Path([]byte("prompt\x1b]7;file://host/opt/test\x07$ ")); got != "/opt/test" {
		t.Fatalf("OSC-7 BEL decode failed: got %q", got)
	}
	if got := extractLastOSC7Path([]byte("\x1b]7;file://host/opt/my%20dir\x1b\\")); got != "/opt/my dir" {
		t.Fatalf("OSC-7 ST + percent decode failed: got %q", got)
	}

	dir := t.TempDir()
	store := vault.NewStore(vault.StoreOptions{FilePath: filepath.Join(dir, "vault.da")})
	app := NewAppWithDependencies(nil, nil, store, func(context.Context, string, ...interface{}) {})
	sftpRec := &recordingSftpClient{}

	// Simulate two active SSH sessions: one with OSC-7 cwd and one without
	app.mu.Lock()
	app.activeStreams["ssh-osc7"] = &core.SshShellStreams{}
	app.sftpClients["ssh-osc7"] = sftpRec
	app.activeStreams["ssh-plain"] = &core.SshShellStreams{}
	app.sftpClients["ssh-plain"] = sftpRec
	app.mu.Unlock()

	app.recordSessionOSC7("ssh-osc7", []byte("\x1b]7;file://target/opt/test\x07"))

	infoOsc := app.GetSessionWorkingDir("ssh-osc7", "")
	if infoOsc.Path != "/opt/test" || !infoOsc.Exact || infoOsc.Source != "osc7" || !infoOsc.CanDrop {
		t.Fatalf("unexpected OSC-7 cwd info: %+v", infoOsc)
	}

	resOsc, err := app.UploadDroppedFileChunkToSession(
		"ssh-up-1", "ssh-osc7", "capture.har", "",
		base64.StdEncoding.EncodeToString([]byte("HAR-DATA")), 0, true,
	)
	if err != nil || !resOsc.Done || resOsc.DestPath != "/opt/test/capture.har" {
		t.Fatalf("SSH OSC-7 drop failed: res=%+v err=%v", resOsc, err)
	}
	if string(sftpRec.uploads["/opt/test/capture.har"]) != "HAR-DATA" {
		t.Fatalf("expected SFTP upload to /opt/test/capture.har, got %+v", sftpRec.uploads)
	}

	// Plain SSH session without OSC-7 falls back cleanly to SFTP home ("~")
	infoPlain := app.GetSessionWorkingDir("ssh-plain", "")
	if infoPlain.Path != "~" || infoPlain.Exact || infoPlain.Source != "sftp-home" || !infoPlain.CanDrop {
		t.Fatalf("unexpected plain SSH cwd info: %+v", infoPlain)
	}
	resPlain, err := app.UploadDroppedFileChunkToSession(
		"ssh-up-2", "ssh-plain", "script.sh", "",
		base64.StdEncoding.EncodeToString([]byte("#!/bin/sh\n")), 0, true,
	)
	if err != nil || !resPlain.Done || resPlain.DestPath != "~/script.sh" {
		t.Fatalf("plain SSH drop failed: res=%+v err=%v", resPlain, err)
	}
	if string(sftpRec.uploads["script.sh"]) != "#!/bin/sh\n" {
		t.Fatalf("expected SFTP upload to relative home script.sh, got %+v", sftpRec.uploads)
	}
}
