//go:build !windows

package remotedaemon

import (
	"context"
	"fmt"
	"io"
	"net"
	"os"
	"path/filepath"
	"sync"
	"time"
)

// ListenUnixSocket creates a mode-0600 Unix domain socket inside a mode-0700 parent directory (F-49).
func ListenUnixSocket(socketPath string) (net.Listener, error) {
	dir := filepath.Dir(socketPath)
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return nil, fmt.Errorf("create socket directory: %w", err)
	}
	_ = os.Chmod(dir, 0o700)
	// Remove stale socket file if present.
	_ = os.Remove(socketPath)

	ln, err := net.Listen("unix", socketPath)
	if err != nil {
		return nil, fmt.Errorf("listen unix %s: %w", socketPath, err)
	}
	if err := os.Chmod(socketPath, 0o600); err != nil {
		_ = ln.Close()
		_ = os.Remove(socketPath)
		return nil, fmt.Errorf("chmod unix socket: %w", err)
	}
	return ln, nil
}

// CheckUnixSocketAlive tests whether a running DoubleAgent daemon is accepting connections on socketPath.
func CheckUnixSocketAlive(socketPath string) bool {
	conn, err := net.Dial("unix", socketPath)
	if err != nil {
		return false
	}
	_ = conn.Close()
	return true
}

// StopUnixSocket connects to a running Unix-socket DoubleAgent daemon, sends a graceful
// __daemon_shutdown RPC, and waits up to 5 seconds for the socket to stop accepting connections (F-49).
func StopUnixSocket(ctx context.Context, socketPath string) error {
	if !CheckUnixSocketAlive(socketPath) {
		return nil
	}
	conn, err := net.DialTimeout("unix", socketPath, 3*time.Second)
	if err != nil {
		return nil
	}
	client, _, err := ConnectViaConn(ctx, conn, "", nil, nil, nil)
	if err != nil {
		_ = conn.Close()
		return err
	}
	shutdownCtx, cancel := context.WithTimeout(ctx, 4*time.Second)
	sErr := client.ShutdownRemoteDaemon(shutdownCtx)
	cancel()
	_ = client.Close()

	deadline := time.Now().Add(5 * time.Second)
	for time.Now().Before(deadline) {
		if !CheckUnixSocketAlive(socketPath) {
			return nil
		}
		time.Sleep(100 * time.Millisecond)
	}
	if sErr != nil {
		return sErr
	}
	return fmt.Errorf("daemon on %s did not exit within timeout", socketPath)
}

// BridgeUnixSocket pipes raw framed bytes between stdin/stdout (typically an SSH ExecStream)
// and a persistent local Unix socket daemon, exiting cleanly on EOF without terminating the daemon (F-49).
func BridgeUnixSocket(ctx context.Context, socketPath string, in io.Reader, out io.Writer) error {
	conn, err := net.Dial("unix", socketPath)
	if err != nil {
		return fmt.Errorf("connect to daemon socket %s: %w", socketPath, err)
	}
	defer conn.Close()

	go func() {
		<-ctx.Done()
		_ = conn.Close()
	}()

	var wg sync.WaitGroup
	wg.Add(2)

	go func() {
		defer wg.Done()
		_, _ = io.Copy(conn, in)
		if uc, ok := conn.(*net.UnixConn); ok {
			_ = uc.CloseWrite()
		} else {
			_ = conn.Close()
		}
	}()
	go func() {
		defer wg.Done()
		_, _ = io.Copy(out, conn)
		_ = conn.Close()
	}()

	wg.Wait()
	return nil
}
