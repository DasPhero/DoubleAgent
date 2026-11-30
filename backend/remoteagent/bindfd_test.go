//go:build !windows

package remoteagent

import (
	"context"
	"io"
	"net"
	"testing"
	"time"
)

func TestSCM_RightsElevatedListenerBind_F46(t *testing.T) {
	sockPath, acceptFn, cleanup, err := PrepareBindFDSocket()
	if err != nil {
		t.Fatalf("PrepareBindFDSocket failed: %v", err)
	}
	defer cleanup()

	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()

	lnCh := make(chan net.Listener, 1)
	errCh := make(chan error, 1)
	go func() {
		ln, aErr := acceptFn(ctx)
		if aErr != nil {
			errCh <- aErr
			return
		}
		lnCh <- ln
	}()

	// Helper binds an ephemeral local TCP port and hands the FD over SCM_RIGHTS.
	if err := SendBoundTCPListener(sockPath, "127.0.0.1:0"); err != nil {
		t.Fatalf("SendBoundTCPListener failed: %v", err)
	}

	var ln net.Listener
	select {
	case aErr := <-errCh:
		t.Fatalf("acceptFn failed: %v", aErr)
	case ln = <-lnCh:
	case <-time.After(5 * time.Second):
		t.Fatal("timed out waiting for SCM_RIGHTS listener")
	}
	defer func() { _ = ln.Close() }()

	// Verify the received listener actually accepts live TCP connections!
	go func() {
		c, cErr := ln.Accept()
		if cErr == nil {
			_, _ = io.WriteString(c, "elevated-ok")
			_ = c.Close()
		}
	}()

	conn, err := net.DialTimeout("tcp", ln.Addr().String(), 3*time.Second)
	if err != nil {
		t.Fatalf("dial received listener failed: %v", err)
	}
	defer func() { _ = conn.Close() }()
	got, _ := io.ReadAll(conn)
	if string(got) != "elevated-ok" {
		t.Fatalf("expected elevated-ok, got %q", string(got))
	}
}
