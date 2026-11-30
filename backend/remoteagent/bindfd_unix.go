//go:build !windows

package remoteagent

import (
	"context"
	"errors"
	"fmt"
	"net"
	"os"
	"path/filepath"
	"time"

	"golang.org/x/sys/unix"
)

// SendBoundTCPListener binds a TCP socket on addr (typically run briefly under sudo for ports <1024)
// and hands the bound socket file descriptor to the running non-root agent over SCM_RIGHTS (F-46).
func SendBoundTCPListener(sockPath, addr string) error {
	ln, err := net.Listen("tcp", addr)
	if err != nil {
		return fmt.Errorf("bind %s: %w", addr, err)
	}
	defer func() { _ = ln.Close() }()

	tcpLn, ok := ln.(*net.TCPListener)
	if !ok {
		return errors.New("listener is not *net.TCPListener")
	}
	f, err := tcpLn.File()
	if err != nil {
		return fmt.Errorf("extract listener fd: %w", err)
	}
	defer func() { _ = f.Close() }()

	conn, err := net.DialUnix("unix", nil, &net.UnixAddr{Name: sockPath, Net: "unix"})
	if err != nil {
		return fmt.Errorf("connect bind-fd socket %s: %w", sockPath, err)
	}
	defer func() { _ = conn.Close() }()

	rights := unix.UnixRights(int(f.Fd()))
	if _, _, err := conn.WriteMsgUnix([]byte{1}, rights, nil); err != nil {
		return fmt.Errorf("send listener fd via SCM_RIGHTS: %w", err)
	}
	return nil
}

// PrepareBindFDSocket opens a temporary 0700 Unix domain socket directory to receive one bound
// TCP listener FD via SCM_RIGHTS from a short-lived sudo helper process (F-46).
func PrepareBindFDSocket() (sockPath string, acceptFn func(ctx context.Context) (net.Listener, error), cleanup func(), err error) {
	dir, err := os.MkdirTemp("", "da-bind-*")
	if err != nil {
		return "", nil, nil, fmt.Errorf("create bind-fd temp dir: %w", err)
	}
	// Restrict to owner (root can still connect when invoked via sudo).
	_ = os.Chmod(dir, 0o700)
	sockPath = filepath.Join(dir, "fd.sock")

	unixLn, err := net.ListenUnix("unix", &net.UnixAddr{Name: sockPath, Net: "unix"})
	if err != nil {
		_ = os.RemoveAll(dir)
		return "", nil, nil, fmt.Errorf("listen unix socket: %w", err)
	}
	_ = os.Chmod(sockPath, 0o600)

	cleanup = func() {
		_ = unixLn.Close()
		_ = os.RemoveAll(dir)
	}

	acceptFn = func(ctx context.Context) (net.Listener, error) {
		defer cleanup()
		deadline := time.Now().Add(20 * time.Second)
		if d, ok := ctx.Deadline(); ok && d.Before(deadline) {
			deadline = d
		}
		_ = unixLn.SetDeadline(deadline)

		done := make(chan struct{})
		go func() {
			select {
			case <-ctx.Done():
				_ = unixLn.Close()
			case <-done:
			}
		}()
		conn, aErr := unixLn.AcceptUnix()
		close(done)
		if aErr != nil {
			return nil, fmt.Errorf("accept bind-fd helper: %w", aErr)
		}
		defer func() { _ = conn.Close() }()
		_ = conn.SetReadDeadline(deadline)

		buf := make([]byte, 16)
		oob := make([]byte, unix.CmsgSpace(4))
		_, oobn, _, _, rErr := conn.ReadMsgUnix(buf, oob)
		if rErr != nil {
			return nil, fmt.Errorf("read SCM_RIGHTS fd: %w", rErr)
		}
		msgs, pErr := unix.ParseSocketControlMessage(oob[:oobn])
		if pErr != nil {
			return nil, fmt.Errorf("parse socket control message: %w", pErr)
		}
		for _, m := range msgs {
			fds, fdErr := unix.ParseUnixRights(&m)
			if fdErr != nil || len(fds) == 0 {
				continue
			}
			f := os.NewFile(uintptr(fds[0]), "elevated-tcp-listener")
			if f == nil {
				_ = unix.Close(fds[0])
				return nil, errors.New("invalid received file descriptor")
			}
			ln, flErr := net.FileListener(f)
			_ = f.Close() // net.FileListener dups the fd
			if flErr != nil {
				return nil, fmt.Errorf("wrap received listener fd: %w", flErr)
			}
			return ln, nil
		}
		return nil, errors.New("no file descriptor received over SCM_RIGHTS")
	}

	return sockPath, acceptFn, cleanup, nil
}
