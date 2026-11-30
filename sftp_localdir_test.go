package main

import (
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
)

func TestSftpDefaultLocalDir_F12(t *testing.T) {
	app := NewAppWithDependencies(nil, nil, nil, nil)
	got := app.GetDefaultSftpLocalDir()
	if strings.TrimSpace(got) == "" || got == "." {
		t.Fatalf("expected resolved default SFTP local dir, got %q", got)
	}
	if runtime.GOOS != "windows" {
		home, err := os.UserHomeDir()
		if err == nil && home != "" {
			want := filepath.ToSlash(home)
			if got != want {
				t.Fatalf("expected Linux/Unix default SFTP local dir %q, got %q", want, got)
			}
		}
	}
	// Verify ListLocalDir(".") uses the resolved default directory without error.
	if _, err := app.ListLocalDir("."); err != nil {
		t.Fatalf("ListLocalDir(\".\") failed: %v", err)
	}
}
