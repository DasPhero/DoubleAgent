package pty

import (
	"context"
	"io"
	"os"
	"strings"

	"doubleagent/backend/core"
)

// Session represents an active local pseudo-terminal session (PowerShell, CMD, WSL, or Unix shell).
type Session interface {
	ID() string
	Title() string
	ShellType() string
	Stdin() io.Writer
	Stdout() io.Reader
	Resize(size core.TerminalSize) error
	// CurrentWorkingDir reports the shell's current working directory, so a
	// "duplicate in current directory" terminal can be opened at the right
	// place. Best-effort: may return an error on platforms where it cannot be
	// determined, in which case callers fall back to the default directory.
	CurrentWorkingDir() (string, error)
	Close() error
}

// ShellOptions configures launch parameters for a local PTY shell or direct CLI command (F-10, F-23, F-32).
type ShellOptions struct {
	ShellType   string
	WorkingDir  string
	AsRoot      bool
	Size        core.TerminalSize
	Command     string
	CommandArgs []string
	Title       string
}

// Engine manages local interactive PTY sessions.
type Engine struct {
	// platform specific fields
}

// StartShell launches a local pseudo-terminal shell based on shellType ("powershell", "cmd", "wsl", "default").
func StartShell(ctx context.Context, shellType string, size core.TerminalSize) (Session, error) {
	return StartShellWithOptions(ctx, ShellOptions{ShellType: shellType, Size: size})
}

// StartShellWithOptions launches a local pseudo-terminal shell with specific working directory and root elevation (F-10).
func StartShellWithOptions(ctx context.Context, opts ShellOptions) (Session, error) {
	// Default to the user's home directory so a local shell does not inherit the
	// app process's launch directory (e.g. /opt/DoubleAgent/scripts on a Linux
	// install). WSL is left untouched: a Windows home path is not its cwd (F-10).
	if opts.WorkingDir == "" && strings.ToLower(strings.TrimSpace(opts.ShellType)) != "wsl" {
		if home, err := os.UserHomeDir(); err == nil && home != "" {
			opts.WorkingDir = home
		}
	}
	return startPlatformShellWithOptions(ctx, opts)
}

