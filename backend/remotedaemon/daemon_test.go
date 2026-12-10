package remotedaemon

import (
	"bytes"
	"context"
	"crypto/tls"
	"encoding/binary"
	"encoding/json"
	"errors"
	"io"
	"net"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"

	"doubleagent/backend/core"
)

type mockBackend struct {
	mu             sync.Mutex
	counter        int
	writes         []string
	liveSessionIDs []string
	emit           func(context.Context, string, ...interface{})
}

func (m *mockBackend) GetLiveSessionIDs() []string {
	m.mu.Lock()
	defer m.mu.Unlock()
	out := make([]string, len(m.liveSessionIDs))
	copy(out, m.liveSessionIDs)
	return out
}

func (m *mockBackend) WriteTerminal(_ string, data string) error {
	m.mu.Lock()
	m.writes = append(m.writes, data)
	emit := m.emit
	m.mu.Unlock()
	if emit != nil {
		emit(context.Background(), "terminal:data", map[string]string{"sessionId": "s1", "data": data})
	}
	return nil
}

func (m *mockBackend) Increment(delta int) int {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.counter += delta
	if m.emit != nil {
		m.emit(context.Background(), "counter:changed", m.counter)
	}
	return m.counter
}

func (m *mockBackend) EchoPair(a string, b int) (map[string]interface{}, error) {
	if a == "fail" {
		return nil, errors.New("intentional error")
	}
	return map[string]interface{}{"a": a, "b": b}, nil
}

func (m *mockBackend) BlockedMethod() string {
	return "should-not-run"
}

func TestDaemonDetachReattachPersistence_F49(t *testing.T) {
	backend := &mockBackend{}
	srv := NewDaemonServer(ServerOptions{
		Target:    backend,
		Blocklist: map[string]bool{"BlockedMethod": true},
		Version:   "test-1.0",
	})
	backend.emit = srv.EmitEvent

	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()

	// Client 1 attaches over in-memory pipe
	c1Conn, s1Conn := net.Pipe()
	go srv.ServeConn(ctx, s1Conn, false)

	var evMu sync.Mutex
	var events1 []string
	client1, info1, err := ConnectViaConn(ctx, c1Conn, "", func(name string, _ []json.RawMessage) {
		evMu.Lock()
		events1 = append(events1, name)
		evMu.Unlock()
	}, nil, nil)
	if err != nil {
		t.Fatalf("client1 connect: %v", err)
	}
	if info1.Version != "test-1.0" || info1.Hostname == "" {
		t.Fatalf("unexpected daemon info: %+v", info1)
	}

	// Call Increment(5)
	arg5, _ := json.Marshal(5)
	resRaw, err := client1.CallRaw(ctx, "Increment", []json.RawMessage{arg5})
	if err != nil {
		t.Fatalf("Increment failed: %v", err)
	}
	var got int
	if err := json.Unmarshal(resRaw, &got); err != nil || got != 5 {
		t.Fatalf("expected 5, got %d (%v)", got, err)
	}

	// Verify blocklisted method is rejected
	if _, err := client1.CallRaw(ctx, "BlockedMethod", nil); err == nil {
		t.Fatalf("expected BlockedMethod to be rejected")
	}

	// Verify error propagation
	argFail, _ := json.Marshal("fail")
	argNum, _ := json.Marshal(42)
	if _, err := client1.CallRaw(ctx, "EchoPair", []json.RawMessage{argFail, argNum}); err == nil || !strings.Contains(err.Error(), "intentional error") {
		t.Fatalf("expected intentional error, got %v", err)
	}

	// Wait briefly for event delivery
	time.Sleep(50 * time.Millisecond)
	evMu.Lock()
	if len(events1) == 0 || events1[0] != "counter:changed" {
		t.Fatalf("expected counter:changed event, got %v", events1)
	}
	evMu.Unlock()

	// Detach Client 1 — backend state MUST persist!
	_ = client1.Close()
	time.Sleep(50 * time.Millisecond)

	// Re-attach Client 2
	c2Conn, s2Conn := net.Pipe()
	go srv.ServeConn(ctx, s2Conn, false)

	var events2 []string
	client2, _, err := ConnectViaConn(ctx, c2Conn, "", func(name string, _ []json.RawMessage) {
		evMu.Lock()
		events2 = append(events2, name)
		evMu.Unlock()
	}, nil, nil)
	if err != nil {
		t.Fatalf("client2 connect: %v", err)
	}
	defer client2.Close()

	arg3, _ := json.Marshal(3)
	resRaw2, err := client2.CallRaw(ctx, "Increment", []json.RawMessage{arg3})
	if err != nil {
		t.Fatalf("client2 Increment failed: %v", err)
	}
	var got2 int
	if err := json.Unmarshal(resRaw2, &got2); err != nil || got2 != 8 {
		t.Fatalf("expected persisted counter 8 after re-attach, got %d (%v)", got2, err)
	}
	time.Sleep(50 * time.Millisecond)
	evMu.Lock()
	if len(events2) == 0 || events2[0] != "counter:changed" {
		t.Fatalf("expected counter:changed event on re-attached client2, got %v", events2)
	}
	evMu.Unlock()
}

func TestDirectTLSAuthAndFingerprintPinning_F49(t *testing.T) {
	tmpDir := t.TempDir()
	tlsCfg, fp, err := LoadOrGenerateTLSConfig(tmpDir)
	if err != nil {
		t.Fatalf("LoadOrGenerateTLSConfig: %v", err)
	}
	if fp == "" {
		t.Fatalf("expected non-empty SHA-256 fingerprint")
	}

	// Reloading from same dir must yield identical fingerprint
	_, fp2, err := LoadOrGenerateTLSConfig(tmpDir)
	if err != nil || fp2 != fp {
		t.Fatalf("expected stable persisted cert fingerprint: %q vs %q (err=%v)", fp, fp2, err)
	}

	token, err := GenerateAuthToken()
	if err != nil || len(token) != 64 {
		t.Fatalf("GenerateAuthToken failed: len=%d err=%v", len(token), err)
	}

	ln, err := tls.Listen("tcp", "127.0.0.1:0", tlsCfg)
	if err != nil {
		t.Fatalf("tls.Listen: %v", err)
	}
	defer ln.Close()

	srv := NewDaemonServer(ServerOptions{
		Target:      &mockBackend{},
		AuthToken:   token,
		ListenAddr:  ln.Addr().String(),
		Fingerprint: fp,
	})
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	go func() { _ = srv.ServeListener(ctx, ln, true) }()

	addr := ln.Addr().String()

	// 1. Empty fingerprint must return TOFU prompt error with exact observed fingerprint
	_, observed, err := DialPinnedTLS(ctx, addr, "")
	if err == nil || !strings.HasPrefix(err.Error(), FingerprintRequiredPrefix) || observed != fp {
		t.Fatalf("expected FingerprintRequiredPrefix with %s, got err=%v observed=%s", fp, err, observed)
	}

	// 2. Wrong fingerprint must fail TLS handshake
	wrongFP := strings.Repeat("AA:", 31) + "AA"
	if wrongFP == fp {
		wrongFP = strings.Repeat("BB:", 31) + "BB"
	}
	if _, _, err := DialPinnedTLS(ctx, addr, wrongFP); err == nil {
		t.Fatalf("expected mismatched TLS fingerprint to be rejected")
	}

	// 3. Correct fingerprint + wrong token must be rejected
	connBad, _, err := DialPinnedTLS(ctx, addr, fp)
	if err != nil {
		t.Fatalf("DialPinnedTLS with valid fp failed: %v", err)
	}
	if _, _, err := ConnectViaConn(ctx, connBad, "wrong-token", nil, nil, nil); err == nil {
		t.Fatalf("expected wrong token to be rejected")
	}

	// 4. Correct fingerprint + correct token succeeds
	connOK, _, err := DialPinnedTLS(ctx, addr, fp)
	if err != nil {
		t.Fatalf("DialPinnedTLS valid failed: %v", err)
	}
	client, info, err := ConnectViaConn(ctx, connOK, token, nil, nil, nil)
	if err != nil {
		t.Fatalf("ConnectViaConn valid failed: %v", err)
	}
	defer client.Close()
	if info.Mode != "tls" || info.Fingerprint != fp {
		t.Fatalf("unexpected TLS daemon info: %+v", info)
	}
}

func TestDaemonSessionTunnelsForwardReverseSocks5_F49(t *testing.T) {
	// Start an echo TCP service simulating a service on the remote host (e.g. local proxy/web UI)
	echoLn, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatalf("listen echo: %v", err)
	}
	defer echoLn.Close()
	echoPort := uint16(echoLn.Addr().(*net.TCPAddr).Port)
	go func() {
		for {
			c, err := echoLn.Accept()
			if err != nil {
				return
			}
			go func(conn net.Conn) {
				defer conn.Close()
				_, _ = io.Copy(conn, conn)
			}(c)
		}
	}()

	// Start a local echo service simulating a service on the operator's laptop (for Reverse tunnel)
	localSvcLn, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatalf("listen local svc: %v", err)
	}
	defer localSvcLn.Close()
	localSvcPort := uint16(localSvcLn.Addr().(*net.TCPAddr).Port)
	go func() {
		for {
			c, err := localSvcLn.Accept()
			if err != nil {
				return
			}
			go func(conn net.Conn) {
				defer conn.Close()
				_, _ = conn.Write([]byte("LOCAL-OK:"))
				_, _ = io.Copy(conn, conn)
			}(c)
		}
	}()

	// Wire daemon server <-> client over net.Pipe
	srv := NewDaemonServer(ServerOptions{Target: &mockBackend{}})
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	cConn, sConn := net.Pipe()
	go srv.ServeConn(ctx, sConn, false)

	client, _, err := ConnectViaConn(ctx, cConn, "", nil, nil, nil)
	if err != nil {
		t.Fatalf("ConnectViaConn: %v", err)
	}
	defer client.Close()

	// --- 1. Forward Tunnel (Remote -> Local) + Large payload (>512 KiB to verify credit flow control) ---
	fwdInfo, err := client.StartTunnel(ctx, core.DaemonTunnelSpec{
		Label:      "Remote Web Tool",
		Kind:       core.DaemonTunnelForward,
		LocalAddr:  "127.0.0.1",
		LocalPort:  0, // wait: Validate defaults 0 to RemotePort; pick free port explicitly
		RemoteAddr: "127.0.0.1",
		RemotePort: echoPort,
	})
	// Note: since LocalPort==0 defaulted to echoPort (already in use), allocate a free local port cleanly:
	if err != nil {
		freeLn, _ := net.Listen("tcp", "127.0.0.1:0")
		freePort := uint16(freeLn.Addr().(*net.TCPAddr).Port)
		_ = freeLn.Close()
		fwdInfo, err = client.StartTunnel(ctx, core.DaemonTunnelSpec{
			Label:      "Remote Web Tool",
			Kind:       core.DaemonTunnelForward,
			LocalAddr:  "127.0.0.1",
			LocalPort:  freePort,
			RemoteAddr: "127.0.0.1",
			RemotePort: echoPort,
		})
		if err != nil {
			t.Fatalf("StartTunnel forward: %v", err)
		}
	}

	fwdConn, err := net.DialTimeout("tcp", net.JoinHostPort("127.0.0.1", strconv.Itoa(int(fwdInfo.LocalPort))), 5*time.Second)
	if err != nil {
		t.Fatalf("dial forward: %v", err)
	}
	payload := bytes.Repeat([]byte("DOUBLEAGENT-MUX-TEST-"), 30000) // ~630 KiB > 256 KiB window!
	go func() {
		_, _ = fwdConn.Write(payload)
		if tc, ok := fwdConn.(*net.TCPConn); ok {
			_ = tc.CloseWrite()
		}
	}()
	echoed, err := io.ReadAll(fwdConn)
	_ = fwdConn.Close()
	if err != nil {
		t.Fatalf("read echoed forward payload: %v", err)
	}
	if !bytes.Equal(echoed, payload) {
		t.Fatalf("forward tunnel payload mismatch: got %d bytes, want %d bytes", len(echoed), len(payload))
	}

	// --- 2. Reverse Tunnel (Local -> Remote) ---
	freeRevLn, _ := net.Listen("tcp", "127.0.0.1:0")
	freeRevPort := uint16(freeRevLn.Addr().(*net.TCPAddr).Port)
	_ = freeRevLn.Close()
	revInfo, err := client.StartTunnel(ctx, core.DaemonTunnelSpec{
		Label:      "Local Listener Exposed",
		Kind:       core.DaemonTunnelReverse,
		LocalAddr:  "127.0.0.1",
		LocalPort:  localSvcPort,
		RemoteAddr: "127.0.0.1",
		RemotePort: freeRevPort,
	})
	if err != nil {
		t.Fatalf("StartTunnel reverse: %v", err)
	}
	revConn, err := net.DialTimeout("tcp", net.JoinHostPort("127.0.0.1", strconv.Itoa(int(revInfo.RemotePort))), 5*time.Second)
	if err != nil {
		t.Fatalf("dial reverse listener: %v", err)
	}
	_, _ = revConn.Write([]byte("ping"))
	if tc, ok := revConn.(*net.TCPConn); ok {
		_ = tc.CloseWrite()
	}
	revOut, err := io.ReadAll(revConn)
	_ = revConn.Close()
	if err != nil || string(revOut) != "LOCAL-OK:ping" {
		t.Fatalf("reverse tunnel unexpected output: %q (err=%v)", string(revOut), err)
	}

	// --- 3. Built-in SOCKS5 Proxy (Domain ATYP=0x03 remote DNS resolution) ---
	freeSocksLn, _ := net.Listen("tcp", "127.0.0.1:0")
	freeSocksPort := uint16(freeSocksLn.Addr().(*net.TCPAddr).Port)
	_ = freeSocksLn.Close()
	socksInfo, err := client.StartTunnel(ctx, core.DaemonTunnelSpec{
		Label:     "Remote SOCKS5",
		Kind:      core.DaemonTunnelSocks5,
		LocalAddr: "127.0.0.1",
		LocalPort: freeSocksPort,
	})
	if err != nil {
		t.Fatalf("StartTunnel socks5: %v", err)
	}

	sConn5, err := net.DialTimeout("tcp", net.JoinHostPort("127.0.0.1", strconv.Itoa(int(socksInfo.LocalPort))), 5*time.Second)
	if err != nil {
		t.Fatalf("dial socks5: %v", err)
	}
	// Greeting: VER=5, NMETHODS=1, NOAUTH=0
	_, _ = sConn5.Write([]byte{0x05, 0x01, 0x00})
	var gResp [2]byte
	if _, err := io.ReadFull(sConn5, gResp[:]); err != nil || gResp != [2]byte{0x05, 0x00} {
		t.Fatalf("socks5 greeting failed: %v %x", err, gResp)
	}
	// CONNECT to domain "localhost":echoPort (ATYP=0x03)
	domain := "localhost"
	req := make([]byte, 0, 7+len(domain))
	req = append(req, 0x05, 0x01, 0x00, 0x03, byte(len(domain)))
	req = append(req, []byte(domain)...)
	var pBytes [2]byte
	binary.BigEndian.PutUint16(pBytes[:], echoPort)
	req = append(req, pBytes[:]...)
	_, _ = sConn5.Write(req)

	var cResp [10]byte
	if _, err := io.ReadFull(sConn5, cResp[:]); err != nil || cResp[1] != 0x00 {
		t.Fatalf("socks5 connect failed: %v %x", err, cResp)
	}
	_, _ = sConn5.Write([]byte("hello-socks5"))
	if tc, ok := sConn5.(*net.TCPConn); ok {
		_ = tc.CloseWrite()
	}
	socksOut, err := io.ReadAll(sConn5)
	_ = sConn5.Close()
	if err != nil || string(socksOut) != "hello-socks5" {
		t.Fatalf("socks5 echo mismatch: %q (err=%v)", string(socksOut), err)
	}

	// Verify ListTunnels reports all 3 active tunnels and StopTunnel cleans them up
	if list := client.ListTunnels(); len(list) != 3 {
		t.Fatalf("expected 3 active tunnels, got %d", len(list))
	}
	for _, id := range []string{fwdInfo.ID, revInfo.ID, socksInfo.ID} {
		if err := client.StopTunnel(ctx, id); err != nil {
			t.Fatalf("StopTunnel %s: %v", id, err)
		}
	}
	if list := client.ListTunnels(); len(list) != 0 {
		t.Fatalf("expected 0 active tunnels after stop, got %d", len(list))
	}
}

func TestDaemonFileTransfer_F49(t *testing.T) {
	srv := NewDaemonServer(ServerOptions{Target: &mockBackend{}})
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	cConn, sConn := net.Pipe()
	go srv.ServeConn(ctx, sConn, false)

	client, _, err := ConnectViaConn(ctx, cConn, "", nil, nil, nil)
	if err != nil {
		t.Fatalf("ConnectViaConn: %v", err)
	}
	defer client.Close()

	dir := t.TempDir()
	localSrc := filepath.Join(dir, "upload.txt")
	remoteDest := filepath.Join(dir, "remote", "uploaded.txt")
	localDownload := filepath.Join(dir, "downloaded.txt")

	want := []byte("Pentest report artifact 0xDEADBEEF\n")
	if err := os.WriteFile(localSrc, want, 0o600); err != nil {
		t.Fatalf("write local src: %v", err)
	}
	writtenPath, err := client.UploadFile(ctx, localSrc, remoteDest)
	if err != nil || writtenPath != remoteDest {
		t.Fatalf("UploadFile failed: path=%q err=%v", writtenPath, err)
	}
	n, err := client.DownloadFile(ctx, remoteDest, localDownload)
	if err != nil || int(n) != len(want) {
		t.Fatalf("DownloadFile failed: n=%d err=%v", n, err)
	}
	got, err := os.ReadFile(localDownload)
	if err != nil || !bytes.Equal(got, want) {
		t.Fatalf("downloaded content mismatch: %q vs %q (err=%v)", got, want, err)
	}
}

func TestDaemonStrictEventAndInputOrdering_F49(t *testing.T) {
	backend := &mockBackend{}
	srv := NewDaemonServer(ServerOptions{Target: backend})
	backend.emit = srv.EmitEvent

	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	cConn, sConn := net.Pipe()
	go srv.ServeConn(ctx, sConn, false)

	const count = 200
	var evMu sync.Mutex
	received := make([]string, 0, count)
	doneCh := make(chan struct{})

	client, _, err := ConnectViaConn(ctx, cConn, "", func(name string, data []json.RawMessage) {
		if name != "terminal:data" || len(data) == 0 {
			return
		}
		var evt struct {
			Data string `json:"data"`
		}
		if err := json.Unmarshal(data[0], &evt); err != nil {
			return
		}
		evMu.Lock()
		received = append(received, evt.Data)
		if len(received) == count {
			close(doneCh)
		}
		evMu.Unlock()
	}, nil, nil)
	if err != nil {
		t.Fatalf("ConnectViaConn: %v", err)
	}
	defer client.Close()

	sidArg, _ := json.Marshal("s1")
	for i := 0; i < count; i++ {
		chunkArg, _ := json.Marshal(strconv.Itoa(i))
		if _, err := client.CallRaw(ctx, "WriteTerminal", []json.RawMessage{sidArg, chunkArg}); err != nil {
			t.Fatalf("WriteTerminal(%d) failed: %v", i, err)
		}
	}

	select {
	case <-doneCh:
	case <-time.After(5 * time.Second):
		evMu.Lock()
		gotLen := len(received)
		evMu.Unlock()
		t.Fatalf("timed out waiting for %d ordered terminal:data events (got %d)", count, gotLen)
	}

	backend.mu.Lock()
	defer backend.mu.Unlock()
	if len(backend.writes) != count {
		t.Fatalf("expected %d writes on server, got %d", count, len(backend.writes))
	}
	evMu.Lock()
	defer evMu.Unlock()
	for i := 0; i < count; i++ {
		want := strconv.Itoa(i)
		if backend.writes[i] != want {
			t.Fatalf("server WriteTerminal out of order at %d: got %q, want %q", i, backend.writes[i], want)
		}
		if received[i] != want {
			t.Fatalf("client terminal:data event out of order at %d: got %q, want %q", i, received[i], want)
		}
	}
}

func TestStopUnixSocketDaemon_F49(t *testing.T) {
	sock := filepath.Join(t.TempDir(), "daemon.sock")
	ln, err := ListenUnixSocket(sock)
	if err != nil {
		t.Skipf("unix sockets unavailable in this environment: %v", err)
	}
	defer ln.Close()

	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	srv := NewDaemonServer(ServerOptions{
		Target:     &mockBackend{},
		SocketPath: sock,
		OnShutdown: func() {
			cancel()
			_ = ln.Close()
		},
	})
	go func() { _ = srv.ServeListener(ctx, ln, false) }()

	if !CheckUnixSocketAlive(sock) {
		t.Fatalf("expected unix socket daemon to be alive")
	}
	if err := StopUnixSocket(context.Background(), sock); err != nil {
		t.Fatalf("StopUnixSocket failed: %v", err)
	}
	if CheckUnixSocketAlive(sock) {
		t.Fatalf("expected unix socket daemon to be stopped after StopUnixSocket")
	}
}

func TestStopUnixSocketIfIdlePreservesActiveSessions_F49(t *testing.T) {
	sock := filepath.Join(t.TempDir(), "daemon-idle.sock")
	ln, err := ListenUnixSocket(sock)
	if err != nil {
		t.Skipf("unix sockets unavailable in this environment: %v", err)
	}
	defer ln.Close()

	backend := &mockBackend{liveSessionIDs: []string{"local-1", "ssh-2"}}
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	srv := NewDaemonServer(ServerOptions{
		Target:     backend,
		SocketPath: sock,
		OnShutdown: func() {
			cancel()
			_ = ln.Close()
		},
	})
	go func() { _ = srv.ServeListener(ctx, ln, false) }()

	// 1. When live terminal sessions exist, StopUnixSocketIfIdle MUST preserve the daemon
	activeCount, err := StopUnixSocketIfIdle(context.Background(), sock)
	if err != nil {
		t.Fatalf("StopUnixSocketIfIdle (busy) returned error: %v", err)
	}
	if activeCount != 2 {
		t.Fatalf("expected activeCount=2, got %d", activeCount)
	}
	if !CheckUnixSocketAlive(sock) {
		t.Fatalf("daemon socket should remain alive while sessions are active")
	}

	// 2. Once sessions end, StopUnixSocketIfIdle cleanly stops the old daemon for upgrade
	backend.mu.Lock()
	backend.liveSessionIDs = nil
	backend.mu.Unlock()

	activeCount, err = StopUnixSocketIfIdle(context.Background(), sock)
	if err != nil {
		t.Fatalf("StopUnixSocketIfIdle (idle) failed: %v", err)
	}
	if activeCount != 0 {
		t.Fatalf("expected activeCount=0 when idle, got %d", activeCount)
	}
	if CheckUnixSocketAlive(sock) {
		t.Fatalf("expected idle daemon socket to be stopped")
	}
}
