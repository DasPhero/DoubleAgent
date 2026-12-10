//go:build windows

package remotedaemon

import (
	"context"
	"errors"
	"io"
	"net"
)

// ListenUnixSocket is supported on Unix/Linux daemon hosts.
func ListenUnixSocket(_ string) (net.Listener, error) {
	return nil, errors.New("unix socket daemon mode is only supported on Unix/Linux hosts; use --listen for TLS TCP")
}

// CheckUnixSocketAlive reports false on Windows.
func CheckUnixSocketAlive(_ string) bool {
	return false
}

// StopUnixSocket is only supported on Unix/Linux daemon hosts.
func StopUnixSocket(_ context.Context, _ string) error {
	return errors.New("unix socket daemon mode is only supported on Unix/Linux hosts")
}

// StopUnixSocketIfIdle is only supported on Unix/Linux daemon hosts.
func StopUnixSocketIfIdle(_ context.Context, _ string) (int, error) {
	return 0, errors.New("unix socket daemon mode is only supported on Unix/Linux hosts")
}

// BridgeUnixSocket is only supported on Unix/Linux daemon hosts.
func BridgeUnixSocket(_ context.Context, _ string, _ io.Reader, _ io.Writer) error {
	return errors.New("unix socket bridge is only supported on Unix/Linux hosts")
}
