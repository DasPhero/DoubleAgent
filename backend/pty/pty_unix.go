//go:build !windows
// +build !windows

package pty

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"fmt"
	"io"
	"os"
	"os/exec"
	"strings"
	"sync"
	"syscall"
	"time"
	"unsafe"

	"golang.org/x/sys/unix"

	"doubleagent/backend/core"
)

type unixPtySession struct {
	id        string
	title     string
	shellType string
	cmd       *exec.Cmd
	ptmx      *os.File
	mu        sync.Mutex
	closed    bool
}

func (s *unixPtySession) ID() string        { return s.id }
func (s *unixPtySession) Title() string     { return s.title }
func (s *unixPtySession) ShellType() string { return s.shellType }
func (s *unixPtySession) Stdin() io.Writer  { return s.ptmx }
func (s *unixPtySession) Stdout() io.Reader { return s.ptmx }

func (s *unixPtySession) Resize(size core.TerminalSize) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.closed || s.ptmx == nil {
		return nil
	}
	cols := size.Cols
	rows := size.Rows
	if cols == 0 {
		cols = 80
	}
	if rows == 0 {
		rows = 24
	}
	return unix.IoctlSetWinsize(int(s.ptmx.Fd()), unix.TIOCSWINSZ, &unix.Winsize{
		Row: rows,
		Col: cols,
	})
}

func (s *unixPtySession) CurrentWorkingDir() (string, error) {
	s.mu.Lock()
	pid := 0
	if s.cmd != nil && s.cmd.Process != nil {
		pid = s.cmd.Process.Pid
	}
	s.mu.Unlock()
	if pid <= 0 {
		return "", fmt.Errorf("no process for session")
	}
	// The shell updates its own cwd on `cd`, so /proc/<pid>/cwd reflects the
	// directory the user is currently in.
	return os.Readlink(fmt.Sprintf("/proc/%d/cwd", pid))
}

func (s *unixPtySession) Close() error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.closed {
		return nil
	}
	s.closed = true

	// The shell is started with Setsid, so it leads its own session and process
	// group (pgid == shell pid). Signal the WHOLE group (negative pid) rather
	// than just the shell, so processes started inside the terminal (e.g.
	// `cmd &` background jobs) are torn down with it instead of being
	// re-parented to init and left running. SIGTERM first so well-behaved
	// programs can clean up (restore routes / tun devices, etc.).
	// Note: children running as another user (e.g. `sudo openvpn` as root)
	// cannot be signalled via kill() from this process; those are instead
	// reached by the kernel-delivered SIGHUP when the PTY master closes below,
	// as long as they are in the terminal's foreground group.
	var pid int
	if s.cmd != nil && s.cmd.Process != nil {
		pid = s.cmd.Process.Pid
		if pid > 0 {
			_ = syscall.Kill(-pid, syscall.SIGTERM)
		}
	}

	// Closing the master triggers a terminal hangup: the kernel sends SIGHUP to
	// the foreground process group regardless of its owning uid.
	if s.ptmx != nil {
		_ = s.ptmx.Close()
	}

	if pid > 0 {
		// Give the group a short grace period to exit cleanly, then force-kill
		// any survivors we are permitted to signal so nothing lingers.
		deadline := time.Now().Add(2 * time.Second)
		for time.Now().Before(deadline) {
			if err := syscall.Kill(-pid, 0); err != nil {
				break // ESRCH (gone) or EPERM (only unsignalable procs remain)
			}
			time.Sleep(50 * time.Millisecond)
		}
		_ = syscall.Kill(-pid, syscall.SIGKILL)
	}
	if s.cmd != nil && s.cmd.Process != nil {
		_, _ = s.cmd.Process.Wait()
	}
	return nil
}

func openLinuxPTY() (ptmx *os.File, pts *os.File, err error) {
	ptmx, err = os.OpenFile("/dev/ptmx", os.O_RDWR|syscall.O_CLOEXEC, 0)
	if err != nil {
		return nil, nil, fmt.Errorf("open /dev/ptmx: %w", err)
	}

	// Unlock slave PTY (TIOCSPTLCK with int(0)).
	var unlock int32
	if _, _, errno := syscall.Syscall(
		syscall.SYS_IOCTL,
		ptmx.Fd(),
		uintptr(unix.TIOCSPTLCK),
		uintptr(unsafe.Pointer(&unlock)),
	); errno != 0 {
		_ = ptmx.Close()
		return nil, nil, fmt.Errorf("unlock pty (TIOCSPTLCK): %w", errno)
	}

	// Query slave PTY number (TIOCGPTN).
	var ptyNum uint32
	if _, _, errno := syscall.Syscall(
		syscall.SYS_IOCTL,
		ptmx.Fd(),
		uintptr(unix.TIOCGPTN),
		uintptr(unsafe.Pointer(&ptyNum)),
	); errno != 0 {
		_ = ptmx.Close()
		return nil, nil, fmt.Errorf("get pty number (TIOCGPTN): %w", errno)
	}

	slavePath := fmt.Sprintf("/dev/pts/%d", ptyNum)
	pts, err = os.OpenFile(slavePath, os.O_RDWR|syscall.O_NOCTTY|syscall.O_CLOEXEC, 0)
	if err != nil {
		_ = ptmx.Close()
		return nil, nil, fmt.Errorf("open %s: %w", slavePath, err)
	}
	return ptmx, pts, nil
}

func startPlatformShell(ctx context.Context, shellType string, size core.TerminalSize) (Session, error) {
	return startPlatformShellWithOptions(ctx, ShellOptions{ShellType: shellType, Size: size})
}

func startPlatformShellWithOptions(ctx context.Context, opts ShellOptions) (Session, error) {
	normType := strings.ToLower(strings.TrimSpace(opts.ShellType))
	var binary string
	var args []string
	var title string
	if strings.TrimSpace(opts.Command) != "" {
		binary = strings.TrimSpace(opts.Command)
		args = append([]string(nil), opts.CommandArgs...)
		title = strings.TrimSpace(opts.Title)
		if title == "" {
			title = fmt.Sprintf("Local (%s)", binary)
		}
		if normType == "" {
			normType = "command"
		}
	} else {
		switch normType {
		case "bash", "bash.exe":
			binary = "bash"
			title = "Local (Bash)"
		case "sh", "sh.exe":
			binary = "sh"
			title = "Local (sh)"
		default:
			if envShell := os.Getenv("SHELL"); envShell != "" {
				binary = envShell
				title = fmt.Sprintf("Local (%s)", binary)
			} else {
				binary = "/bin/bash"
				if _, err := os.Stat(binary); err != nil {
					binary = "/bin/sh"
				}
				title = "Local Shell"
			}
		}

		if opts.AsRoot {
			title += " (Root)"
			args = []string{"-i"}
			binary = "sudo"
		}
	}

	ptmx, pts, err := openLinuxPTY()
	if err != nil {
		return nil, err
	}

	cols := opts.Size.Cols
	rows := opts.Size.Rows
	if cols == 0 {
		cols = 120
	}
	if rows == 0 {
		rows = 30
	}
	_ = unix.IoctlSetWinsize(int(ptmx.Fd()), unix.TIOCSWINSZ, &unix.Winsize{
		Row: rows,
		Col: cols,
	})

	cmd := exec.CommandContext(ctx, binary, args...)
	if opts.WorkingDir != "" {
		cmd.Dir = opts.WorkingDir
	}

	// Ensure TERM, COLORTERM, and a UTF-8 locale are set for interactive shells
	// (zsh/bash/vim/htop). Headless daemons launched over non-interactive SSH often
	// inherit no LANG/LC_CTYPE, causing zsh to treat multi-byte UTF-8 prompt glyphs
	// (e.g. multi-byte UTF-8 prompts like "└─$") as 3 columns each and miscalculate cursor redraw positions.
	cmd.Env = ensureInteractiveShellEnv(os.Environ())

	cmd.Stdin = pts
	cmd.Stdout = pts
	cmd.Stderr = pts
	cmd.SysProcAttr = &syscall.SysProcAttr{
		Setsid:  true,
		Setctty: true,
		Ctty:    0,
	}

	if err := cmd.Start(); err != nil {
		_ = pts.Close()
		_ = ptmx.Close()
		return nil, fmt.Errorf("start shell %q: %w", binary, err)
	}
	// Parent closes slave fd so EOF propagates cleanly when child shell exits.
	_ = pts.Close()

	randBytes := make([]byte, 8)
	_, _ = rand.Read(randBytes)
	sessionID := "local-" + hex.EncodeToString(randBytes)

	return &unixPtySession{
		id:        sessionID,
		title:     title,
		shellType: normType,
		cmd:       cmd,
		ptmx:      ptmx,
	}, nil
}

func isUTF8Locale(val string) bool {
	low := strings.ToLower(strings.TrimSpace(val))
	return strings.Contains(low, "utf-8") || strings.Contains(low, "utf8")
}

// ensureInteractiveShellEnv normalizes TERM, COLORTERM, and UTF-8 locale variables
// so shells spawned by headless daemons over non-interactive SSH compute Unicode
// prompt widths accurately (preventing cursor-column drift on zsh tab completion).
func ensureInteractiveShellEnv(base []string) []string {
	env := make([]string, 0, len(base)+4)
	hasTerm := false
	hasColorTerm := false
	hasUTF8Lang := false
	hasNonUTF8LCAll := false
	hasNonUTF8LCCtype := false

	for _, kv := range base {
		switch {
		case strings.HasPrefix(kv, "TERM="):
			env = append(env, "TERM=xterm-256color")
			hasTerm = true
		case strings.HasPrefix(kv, "COLORTERM="):
			env = append(env, "COLORTERM=truecolor")
			hasColorTerm = true
		case strings.HasPrefix(kv, "LANG="):
			val := strings.TrimPrefix(kv, "LANG=")
			if isUTF8Locale(val) {
				env = append(env, kv)
				hasUTF8Lang = true
			} else {
				env = append(env, "LANG=C.UTF-8")
				hasUTF8Lang = true
			}
		case strings.HasPrefix(kv, "LC_ALL="):
			val := strings.TrimPrefix(kv, "LC_ALL=")
			if val == "" || isUTF8Locale(val) {
				env = append(env, kv)
				if isUTF8Locale(val) {
					hasUTF8Lang = true
				}
			} else {
				// Replace non-UTF-8 LC_ALL (e.g. C/POSIX) which would override LANG.
				env = append(env, "LC_ALL=C.UTF-8")
				hasNonUTF8LCAll = true
				hasUTF8Lang = true
			}
		case strings.HasPrefix(kv, "LC_CTYPE="):
			val := strings.TrimPrefix(kv, "LC_CTYPE=")
			if val == "" || isUTF8Locale(val) {
				env = append(env, kv)
				if isUTF8Locale(val) {
					hasUTF8Lang = true
				}
			} else {
				env = append(env, "LC_CTYPE=C.UTF-8")
				hasNonUTF8LCCtype = true
				hasUTF8Lang = true
			}
		default:
			env = append(env, kv)
		}
	}
	_ = hasNonUTF8LCAll
	_ = hasNonUTF8LCCtype

	if !hasTerm {
		env = append(env, "TERM=xterm-256color")
	}
	if !hasColorTerm {
		env = append(env, "COLORTERM=truecolor")
	}
	if !hasUTF8Lang {
		env = append(env, "LANG=C.UTF-8")
	}
	return env
}
