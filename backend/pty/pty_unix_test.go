//go:build !windows

package pty

import (
	"strings"
	"testing"
)

func envToMap(env []string) map[string]string {
	m := make(map[string]string, len(env))
	for _, kv := range env {
		if idx := strings.IndexByte(kv, '='); idx != -1 {
			m[kv[:idx]] = kv[idx+1:]
		}
	}
	return m
}

func TestEnsureInteractiveShellEnv_UTF8LocaleFallback_F49(t *testing.T) {
	// 1. Minimal headless SSH environment (no LANG / LC_CTYPE / TERM) -> sets UTF-8 + xterm-256color
	m1 := envToMap(ensureInteractiveShellEnv([]string{"HOME=/home/operator", "PATH=/usr/bin"}))
	if m1["TERM"] != "xterm-256color" {
		t.Fatalf("expected TERM=xterm-256color, got %q", m1["TERM"])
	}
	if m1["COLORTERM"] != "truecolor" {
		t.Fatalf("expected COLORTERM=truecolor, got %q", m1["COLORTERM"])
	}
	if m1["LANG"] != "C.UTF-8" {
		t.Fatalf("expected LANG=C.UTF-8 when unset, got %q", m1["LANG"])
	}

	// 2. Existing UTF-8 locale is preserved
	m2 := envToMap(ensureInteractiveShellEnv([]string{"LANG=en_US.UTF-8", "TERM=dumb"}))
	if m2["LANG"] != "en_US.UTF-8" {
		t.Fatalf("expected existing UTF-8 LANG preserved, got %q", m2["LANG"])
	}
	if m2["TERM"] != "xterm-256color" {
		t.Fatalf("expected TERM normalized to xterm-256color, got %q", m2["TERM"])
	}

	// 3. Non-UTF-8 POSIX/C locale overrides (LC_ALL=C, LC_CTYPE=POSIX) are upgraded to C.UTF-8
	m3 := envToMap(ensureInteractiveShellEnv([]string{"LANG=C", "LC_ALL=POSIX", "LC_CTYPE=C"}))
	if m3["LANG"] != "C.UTF-8" || m3["LC_ALL"] != "C.UTF-8" || m3["LC_CTYPE"] != "C.UTF-8" {
		t.Fatalf("expected C/POSIX locale vars upgraded to C.UTF-8, got %+v", m3)
	}
}
