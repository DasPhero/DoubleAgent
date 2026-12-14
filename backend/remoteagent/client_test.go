package remoteagent

import (
	"context"
	"encoding/json"
	"io"
	"net"
	"os"
	"path/filepath"
	"testing"
	"time"

	"doubleagent/backend/core"
)

func TestClientServerRPCLifecycle_F46(t *testing.T) {
	// Two full-duplex pipes simulate an SSH stdin/stdout channel completely offline.
	c2sReader, c2sWriter := io.Pipe()
	s2cReader, s2cWriter := io.Pipe()

	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()

	srv := NewServer(c2sReader, s2cWriter)
	srvDone := make(chan error, 1)
	go func() {
		srvDone <- srv.Serve(ctx)
		_ = s2cWriter.Close()
	}()

	disconnected := make(chan string, 1)
	client := NewClientFromStreams(
		c2sWriter,
		s2cReader,
		func() error {
			_ = c2sWriter.Close()
			_ = s2cReader.Close()
			return nil
		},
		func(_ string, _ json.RawMessage) {},
		func(reason string) {
			select {
			case disconnected <- reason:
			default:
			}
		},
	)

	// 1. Ping handshake
	ping, err := client.Ping(ctx)
	if err != nil {
		t.Fatalf("Ping failed: %v", err)
	}
	if !ping.OK || ping.OS == "" || ping.Arch == "" {
		t.Fatalf("unexpected ping response: %+v", ping)
	}

	// 2. Network interfaces
	ips, err := client.ListNetworkIPs(ctx)
	if err != nil {
		t.Fatalf("ListNetworkIPs failed: %v", err)
	}
	_ = ips // may be empty in isolated sandbox, just verify RPC succeeded

	// 3. Filesystem listing, mkdir, and hashing
	tmpRoot := t.TempDir()
	subDir := filepath.Join(tmpRoot, "nested")
	if err := client.Mkdir(ctx, subDir); err != nil {
		t.Fatalf("Mkdir failed: %v", err)
	}
	sampleFile := filepath.Join(tmpRoot, "hello.txt")
	if err := os.WriteFile(sampleFile, []byte("doubleagent-f46"), 0600); err != nil {
		t.Fatalf("write sample file: %v", err)
	}

	listing, err := client.ListDir(ctx, tmpRoot)
	if err != nil {
		t.Fatalf("ListDir failed: %v", err)
	}
	if len(listing.Entries) != 2 {
		t.Fatalf("expected 2 entries in %s, got %d", tmpRoot, len(listing.Entries))
	}
	if !listing.Entries[0].IsDir || listing.Entries[0].Name != "nested" {
		t.Fatalf("expected directory 'nested' sorted first, got %+v", listing.Entries[0])
	}

	hashed, err := client.HashFile(ctx, tmpRoot, "hello.txt")
	if err != nil {
		t.Fatalf("HashFile failed: %v", err)
	}
	if hashed.SHA256 == "" || hashed.MD5 == "" || hashed.Size != int64(len("doubleagent-f46")) {
		t.Fatalf("unexpected hash result: %+v", hashed)
	}

	// 4. Closing client sends EOF to server stdin and terminates server cleanly.
	if err := client.Close(); err != nil {
		t.Fatalf("client Close failed: %v", err)
	}
	select {
	case sErr := <-srvDone:
		if sErr != nil {
			t.Fatalf("server returned error on EOF: %v", sErr)
		}
	case <-time.After(3 * time.Second):
		t.Fatal("timed out waiting for server to exit on stdin EOF")
	}
}

func TestPhase2ListenersFileServerAndPivotRPC_F46(t *testing.T) {
	c2sReader, c2sWriter := io.Pipe()
	s2cReader, s2cWriter := io.Pipe()

	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()

	srv := NewServer(c2sReader, s2cWriter)
	srvDone := make(chan error, 1)
	go func() {
		srvDone <- srv.Serve(ctx)
		_ = s2cWriter.Close()
	}()

	client := NewClientFromStreams(
		c2sWriter,
		s2cReader,
		func() error {
			_ = c2sWriter.Close()
			_ = s2cReader.Close()
			return nil
		},
		func(_ string, _ json.RawMessage) {},
		nil,
	)

	// 1a. External CLI tools must return an explicit error on remoteagent (never fake "listening")
	if _, err := client.StartListener(ctx, core.ListenerProfile{
		ID:          "lp-nc",
		Name:        "Unsupported CLI Listener",
		Kind:        "reverse",
		Tool:        "nc",
		BindAddress: "127.0.0.1",
		BindPort:    4449,
	}); err == nil {
		t.Fatalf("expected explicit error for unsupported external tool on remoteagent")
	}

	// 1b. Remote built-in Listener start/list/stop binds a real loopback port
	probeLn, pErr := net.Listen("tcp", "127.0.0.1:0")
	if pErr != nil {
		t.Fatalf("allocate ephemeral port: %v", pErr)
	}
	freePort := uint16(probeLn.Addr().(*net.TCPAddr).Port)
	_ = probeLn.Close()

	lst, err := client.StartListener(ctx, core.ListenerProfile{
		ID:          "lp-1",
		Name:        "Remote Test Listener",
		Kind:        "reverse",
		Tool:        "builtin",
		BindAddress: "127.0.0.1",
		BindPort:    freePort,
	})
	if err != nil {
		t.Fatalf("StartListener failed: %v", err)
	}
	if lst.ID == "" || lst.BindPort != freePort {
		t.Fatalf("unexpected listener info: %+v", lst)
	}
	listeners, err := client.ListListeners(ctx)
	if err != nil || len(listeners) != 1 {
		t.Fatalf("ListListeners expected 1, got %d (err=%v)", len(listeners), err)
	}
	if err := client.StopListener(ctx, lst.ID); err != nil {
		t.Fatalf("StopListener failed: %v", err)
	}
	listeners, _ = client.ListListeners(ctx)
	if len(listeners) != 0 {
		t.Fatalf("expected 0 listeners after stop, got %d", len(listeners))
	}

	// 2. Pivot binary detection & empty list
	bins, err := client.DetectPivotBinaries(ctx)
	if err != nil || len(bins) == 0 {
		t.Fatalf("DetectPivotBinaries failed: len=%d err=%v", len(bins), err)
	}
	pivots, err := client.ListPivots(ctx)
	if err != nil || len(pivots) != 0 {
		t.Fatalf("ListPivots expected 0, got %d (err=%v)", len(pivots), err)
	}

	// 3. File server list
	servers, err := client.ListFileServers(ctx)
	if err != nil || len(servers) != 0 {
		t.Fatalf("ListFileServers expected 0, got %d (err=%v)", len(servers), err)
	}

	_ = client.Close()
	select {
	case sErr := <-srvDone:
		if sErr != nil {
			t.Fatalf("server returned error on EOF: %v", sErr)
		}
	case <-time.After(3 * time.Second):
		t.Fatal("timed out waiting for server exit")
	}
}
