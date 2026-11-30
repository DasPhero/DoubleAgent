//go:build windows

package remoteagent

import (
	"context"
	"errors"
	"net"
)

// SendBoundTCPListener is only supported on Unix/Linux remote agents.
func SendBoundTCPListener(_, _ string) error {
	return errors.New("privileged SCM_RIGHTS bind helper is only supported on Linux/Unix")
}

// PrepareBindFDSocket is only supported on Unix/Linux remote agents.
func PrepareBindFDSocket() (string, func(ctx context.Context) (net.Listener, error), func(), error) {
	return "", nil, func() {}, errors.New("privileged SCM_RIGHTS bind helper is only supported on Linux/Unix")
}
