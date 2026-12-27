package core

import (
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestSessionLogManager_TimestampsAndPasswordRedaction_F21(t *testing.T) {
	tmpDir := t.TempDir()
	mgr := NewSessionLogManager(tmpDir)

	status, err := mgr.StartSession("sess-1", "host-1", "Prod Bastion")
	if err != nil {
		t.Fatalf("StartSession failed: %v", err)
	}
	if !status.Active || status.LogID == "" {
		t.Fatalf("expected active status, got %+v", status)
	}

	// Register a known secret value as well
	mgr.RegisterSensitiveValue("sess-1", "SuperSecretVaultPass!")

	// 1. Write normal ANSI-colored terminal output
	mgr.WriteOutput("sess-1", "\x1b[32mops@bastion\x1b[0m:~$ uname -a\r\nLinux bastion 6.8.0 x86_64\r\n")

	// 2. Trigger a sudo password prompt; verify echoed characters on the prompt line are NEVER recorded
	mgr.WriteOutput("sess-1", "[sudo] password for ops: ")
	mgr.WriteOutput("sess-1", "MyTypedSudoPassword123") // even if echoed by a broken PTY, must be suppressed!
	mgr.NotifyInput("sess-1", "MyTypedSudoPassword123\r")
	mgr.WriteOutput("sess-1", "\r\nroot@bastion:/home/ops# id\r\nuid=0(root)\r\n")

	// 3. Verify registered sensitive value is redacted if it ever appears in output
	mgr.WriteOutput("sess-1", "echo SuperSecretVaultPass!\r\n")

	stopped, err := mgr.StopSession("sess-1")
	if err != nil {
		t.Fatalf("StopSession failed: %v", err)
	}
	if stopped.Active {
		t.Fatalf("expected inactive after StopSession")
	}

	content, err := mgr.ReadLog(status.LogID)
	if err != nil {
		t.Fatalf("ReadLog failed: %v", err)
	}

	if !strings.Contains(content, "Linux bastion 6.8.0 x86_64") {
		t.Fatalf("expected normal output in log, got:\n%s", content)
	}
	if !strings.Contains(content, "[PASSWORD ECHO SUPPRESSED]") {
		t.Fatalf("expected password prompt suppression marker in log, got:\n%s", content)
	}
	if strings.Contains(content, "MyTypedSudoPassword123") {
		t.Fatalf("SECURITY VIOLATION: password echo was recorded in session log:\n%s", content)
	}
	if strings.Contains(content, "SuperSecretVaultPass!") {
		t.Fatalf("SECURITY VIOLATION: registered secret was recorded in session log:\n%s", content)
	}
	if !strings.Contains(content, "[REDACTED]") {
		t.Fatalf("expected [REDACTED] placeholder in log, got:\n%s", content)
	}

	// Verify ExportLog and DeleteLog (export outside the managed logDir so ListRecords does not re-discover the copy).
	exportFile := filepath.Join(t.TempDir(), "exported.log")
	if err := mgr.ExportLog(status.LogID, exportFile); err != nil {
		t.Fatalf("ExportLog failed: %v", err)
	}
	if err := mgr.DeleteLog(status.LogID); err != nil {
		t.Fatalf("DeleteLog failed: %v", err)
	}
	if len(mgr.ListRecords()) != 0 {
		t.Fatalf("expected 0 records after DeleteLog, got %d", len(mgr.ListRecords()))
	}
}

func TestSessionLogManager_CarriageReturnAndLineEditing(t *testing.T) {
	tmpDir := t.TempDir()
	mgr := NewSessionLogManager(tmpDir)

	status, err := mgr.StartSession("sess-apt", "host-apt", "Ares")
	if err != nil {
		t.Fatalf("StartSession failed: %v", err)
	}

	// 1. Simulate typing a command with backspaces/erases: "sudo systemctl start nginx" -> erased to "sudo apt update"
	mgr.WriteOutput("sess-apt", "ares@ares:~$ sudo systemctl start nginx\x1b[2K\rares@ares:~$ sudo apt update\r\n")

	// 2. Simulate apt update progress overwriting the line with \r
	mgr.WriteOutput("sess-apt", "0% [Working]\r")
	mgr.WriteOutput("sess-apt", "0% [1 InRelease 8,192 B/46.6 kB 18%]\r")
	mgr.WriteOutput("sess-apt", "0% [Waiting for headers]\r")
	mgr.WriteOutput("sess-apt", "Get:1 https://download.docker.com/linux/debian bookworm InRelease [46.6 kB]\r\n")

	mgr.WriteOutput("sess-apt", "0% [Working]\r")
	mgr.WriteOutput("sess-apt", "Get:2 https://packages.microsoft.com/repos/code stable InRelease [3,590 B]\r\n")

	_, _ = mgr.StopSession("sess-apt")

	content, err := mgr.ReadLog(status.LogID)
	if err != nil {
		t.Fatalf("ReadLog failed: %v", err)
	}

	// Verify that the command was recorded cleanly without leftover erased fragments
	if strings.Contains(content, "start nginx") {
		t.Fatalf("expected erased command to be overwritten, got:\n%s", content)
	}
	if !strings.Contains(content, "sudo apt update") {
		t.Fatalf("expected final command in log, got:\n%s", content)
	}

	// Verify progress bar lines were overwritten and Get:1 and Get:2 are clean single lines
	if !strings.Contains(content, "Get:1 https://download.docker.com/linux/debian bookworm InRelease [46.6 kB]") {
		t.Fatalf("expected clean Get:1 line, got:\n%s", content)
	}
	if !strings.Contains(content, "Get:2 https://packages.microsoft.com/repos/code stable InRelease [3,590 B]") {
		t.Fatalf("expected clean Get:2 line, got:\n%s", content)
	}

	// Verify there is no concatenated mess like "0% [Working]0% [Waiting for headers]"
	if strings.Contains(content, "0% [Working]0%") {
		t.Fatalf("expected progress bar overwrites to avoid concatenation, got:\n%s", content)
	}
}

func TestSessionLogManager_LargeDumpPerformanceAndPasswordRedaction_F21(t *testing.T) {
	tmpDir := t.TempDir()
	mgr := NewSessionLogManager(tmpDir)

	status, err := mgr.StartSession("sess-dump", "host-dump", "Serial Dump")
	if err != nil {
		t.Fatalf("StartSession failed: %v", err)
	}

	var b strings.Builder
	b.Grow(1300000)
	for i := 0; i < 12300; i++ {
		if i == 2500 {
			// Embedded sudo prompt with echoed secret
			b.WriteString("[sudo] password for ops: ")
			b.WriteString("LeakMeNot!\r\n")
		} else if i == 6000 {
			// Cursor-overwritten prompt ending in colon
			b.WriteString("passw_rd: \rpassword: ")
			b.WriteString("EditedPromptSecret!\r\n")
		} else if i == 9000 {
			// >600-char line ending with password prompt
			b.WriteString(strings.Repeat("x", 600))
			b.WriteString(" Enter password: ")
			b.WriteString("LongLineSecret!\r\n")
		} else if i == 4000 {
			// >1 KB single line with colons (must not trigger false positive or quadratic slowdown)
			b.WriteString(strings.Repeat("01234567:89abcdef:", 64))
			b.WriteString("\r\n")
		} else {
			fmt.Fprintf(&b, "\x1b[36m%08x:\x1b[0m 41 42 43 44 45 46 47 48 49 4a 4b 4c 4d 4e 4f 50  |ABCDEFGHIJKLMNOP| line=%05d\r\n", i*16, i)
		}
	}

	payload := b.String()
	const chunkSize = 1024
	for offset := 0; offset < len(payload); offset += chunkSize {
		end := offset + chunkSize
		if end > len(payload) {
			end = len(payload)
		}
		mgr.WriteOutput("sess-dump", payload[offset:end])
	}

	// ReadLog before StopSession must already see flushed lines.
	liveContent, err := mgr.ReadLog(status.LogID)
	if err != nil {
		t.Fatalf("live ReadLog failed: %v", err)
	}
	if !strings.Contains(liveContent, "line=00000") || !strings.Contains(liveContent, "line=12299") {
		t.Fatalf("expected flushed dump lines in live ReadLog (got %d bytes)", len(liveContent))
	}

	if _, err := mgr.StopSession("sess-dump"); err != nil {
		t.Fatalf("StopSession failed: %v", err)
	}

	content, err := mgr.ReadLog(status.LogID)
	if err != nil {
		t.Fatalf("ReadLog failed: %v", err)
	}

	if !strings.Contains(content, "line=00000") || !strings.Contains(content, "line=12299") {
		t.Fatalf("expected start and end dump lines in log")
	}
	if got := strings.Count(content, "[PASSWORD ECHO SUPPRESSED]"); got != 3 {
		t.Fatalf("expected 3 password prompt suppression markers, got %d", got)
	}
	for _, secret := range []string{"LeakMeNot!", "EditedPromptSecret!", "LongLineSecret!"} {
		if strings.Contains(content, secret) {
			t.Fatalf("SECURITY VIOLATION: secret %q leaked into session log", secret)
		}
	}
}

func TestSessionLogManager_DiskPersistenceAcrossRestarts_F21(t *testing.T) {
	tmpDir := t.TempDir()
	baseTime := time.Date(2026, 12, 27, 20, 0, 0, 0, time.UTC)

	mgr1 := NewSessionLogManager(tmpDir)
	mgr1.nowFunc = func() time.Time { return baseTime }

	// 1. Record and cleanly stop a serial log whose label contains parentheses.
	st1, err := mgr1.StartSession("serial-1", "", "Serial (COM4 @ 115200)")
	if err != nil {
		t.Fatalf("StartSession #1 failed: %v", err)
	}
	mgr1.WriteOutput("serial-1", "BOOT OK\r\nREADY\r\n")
	if _, err := mgr1.StopSession("serial-1"); err != nil {
		t.Fatalf("StopSession #1 failed: %v", err)
	}

	// 2. Start a second log and leave it unstopped (simulating an app crash/restart).
	mgr1.nowFunc = func() time.Time { return baseTime.Add(2 * time.Minute) }
	st2, err := mgr1.StartSession("serial-2", "", "Serial COM5")
	if err != nil {
		t.Fatalf("StartSession #2 failed: %v", err)
	}
	mgr1.WriteOutput("serial-2", "SENSOR=42\r\n")
	t.Cleanup(func() {
		mgr1.mu.Lock()
		if logger, ok := mgr1.activeBySID["serial-2"]; ok && logger.file != nil {
			_ = logger.file.Close()
			logger.file = nil
		}
		mgr1.mu.Unlock()
	})

	// 3. Drop a plain manual .log file without header/footer and a symlink that must be ignored.
	manualPath := filepath.Join(tmpDir, "manual-capture.log")
	manualContent := "line-a\nline-b"
	if err := os.WriteFile(manualPath, []byte(manualContent), 0o600); err != nil {
		t.Fatalf("write manual log failed: %v", err)
	}
	manualTime := baseTime.Add(-5 * time.Minute)
	if err := os.Chtimes(manualPath, manualTime, manualTime); err != nil {
		t.Fatalf("chtimes manual log failed: %v", err)
	}
	outsideFile := filepath.Join(t.TempDir(), "outside.log")
	if err := os.WriteFile(outsideFile, []byte("should not be listed\n"), 0o600); err != nil {
		t.Fatalf("write outside file failed: %v", err)
	}
	if err := os.Symlink(outsideFile, filepath.Join(tmpDir, "linked.log")); err != nil {
		t.Fatalf("symlink creation failed: %v", err)
	}

	// 4. Simulate restart with a brand-new manager pointing at tmpDir.
	mgr2 := NewSessionLogManager(tmpDir)
	recs := mgr2.ListRecords()
	if len(recs) != 3 {
		t.Fatalf("expected 3 regular log records (symlink excluded), got %d: %+v", len(recs), recs)
	}

	// Newest-first ordering by StartedAt: serial-2 (20:02), serial-1 (20:00), manual-capture (19:55).
	if recs[0].ID != st2.LogID || recs[1].ID != st1.LogID || recs[2].ID != "file-manual-capture" {
		t.Fatalf("unexpected ordering: %+v", recs)
	}

	rec1 := recs[1]
	if rec1.HostLabel != "Serial (COM4 @ 115200)" || rec1.SessionID != "serial-1" {
		t.Fatalf("unexpected header metadata on rec1: %+v", rec1)
	}
	if rec1.StartedAt != "2026-12-27 20:00:00 UTC" || rec1.EndedAt != "2026-12-27 20:00:00 UTC" {
		t.Fatalf("unexpected timestamps on rec1: %+v", rec1)
	}
	if rec1.Active || rec1.LineCount != 4 || rec1.ByteCount <= 0 {
		t.Fatalf("unexpected counts/state on rec1: %+v", rec1)
	}

	rec2 := recs[0]
	if rec2.HostLabel != "Serial COM5" || rec2.SessionID != "serial-2" || rec2.EndedAt != "" || rec2.Active {
		t.Fatalf("unexpected metadata on unstopped rec2: %+v", rec2)
	}

	rec3 := recs[2]
	if rec3.HostLabel != "manual-capture" || rec3.LineCount != 2 || rec3.ByteCount != int64(len(manualContent)) {
		t.Fatalf("unexpected metadata on manual rec3: %+v", rec3)
	}

	if content, err := mgr2.ReadLog(st1.LogID); err != nil || !strings.Contains(content, "BOOT OK") {
		t.Fatalf("ReadLog rec1 failed: err=%v content=%q", err, content)
	}
	if content, err := mgr2.ReadLog(st2.LogID); err != nil || !strings.Contains(content, "SENSOR=42") {
		t.Fatalf("ReadLog rec2 failed: err=%v content=%q", err, content)
	}

	// 5. External removal must prune on next ListRecords().
	if err := os.Remove(manualPath); err != nil {
		t.Fatalf("remove manual log failed: %v", err)
	}
	if got := mgr2.ListRecords(); len(got) != 2 {
		t.Fatalf("expected 2 records after external removal, got %d", len(got))
	}

	// 6. DeleteLog removes from both disk and ListRecords().
	if err := mgr2.DeleteLog(st1.LogID); err != nil {
		t.Fatalf("DeleteLog failed: %v", err)
	}
	if _, err := os.Stat(st1.FilePath); !os.IsNotExist(err) {
		t.Fatalf("expected deleted log file to be removed from disk, stat err=%v", err)
	}
	if got := mgr2.ListRecords(); len(got) != 1 || got[0].ID != st2.LogID {
		t.Fatalf("expected only rec2 after DeleteLog, got %+v", got)
	}
}

