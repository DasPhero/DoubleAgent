package remotedaemon

import (
	"context"
	"crypto/subtle"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"doubleagent/backend/core"
)

const maxFileTransferBytes = 64 * 1024 * 1024 // 64 MiB per client<->daemon file transfer

// DaemonFileReadResult is returned by __daemon_file_read.
type DaemonFileReadResult struct {
	Path    string `json:"path"`
	Name    string `json:"name"`
	Size    int64  `json:"size"`
	DataB64 string `json:"dataB64"`
}

// DaemonFileWriteParams configures __daemon_file_write.
type DaemonFileWriteParams struct {
	DestPath string `json:"destPath"`
	DataB64  string `json:"dataB64"`
}

// ReverseListenParams configures __daemon_reverse_listen on the daemon host.
type ReverseListenParams struct {
	TunnelID   string `json:"tunnelId"`
	RemoteAddr string `json:"remoteAddr"`
	RemotePort uint16 `json:"remotePort"`
}

// ReverseListenResult returns the actually bound address on the daemon host.
type ReverseListenResult struct {
	BoundAddr string `json:"boundAddr"`
	BoundPort uint16 `json:"boundPort"`
}

// ServerOptions configures a persistent headless DaemonServer (F-49).
type ServerOptions struct {
	Target      interface{}
	Blocklist   map[string]bool
	AuthToken   string
	SocketPath  string
	ListenAddr  string
	Fingerprint string
	Version     string
	OnShutdown  func()
}

// DaemonServer hosts the full DoubleAgent App backend headlessly, serving multiple
// attach/detach cycles over Unix socket (Mode A) and/or Direct TLS 1.3 (Mode B) (F-49).
type DaemonServer struct {
	dispatcher  *RPCDispatcher
	authToken   string
	socketPath  string
	listenAddr  string
	fingerprint string
	version     string
	startedAt   time.Time
	onShutdown  func()

	mu      sync.RWMutex
	clients map[uint64]*daemonClientConn
	nextID  atomic.Uint64
}

// orderedServerRPCMethods must execute in strict FIFO wire order per attached client
// so rapid terminal keystrokes and resizes are never reordered across goroutines.
var orderedServerRPCMethods = map[string]bool{
	"WriteTerminal":  true,
	"ResizeTerminal": true,
	"BroadcastInput": true,
	"SendPivotInput": true,
	"SendRawTcpData": true,
	"SendRawTcpHex":  true,
}

type daemonClientConn struct {
	id            uint64
	server        *DaemonServer
	mux           *MuxSession
	requireToken  bool
	authenticated atomic.Bool

	orderedRPCCh chan RPCRequest
	stopOnce     sync.Once
	stopCh       chan struct{}

	revMu            sync.Mutex
	reverseListeners map[string]net.Listener
}

// NewDaemonServer constructs a persistent headless DaemonServer wrapping Target (typically *App).
func NewDaemonServer(opts ServerOptions) *DaemonServer {
	ver := strings.TrimSpace(opts.Version)
	if ver == "" {
		ver = "0.1.0"
	}
	return &DaemonServer{
		dispatcher:  NewRPCDispatcher(opts.Target, opts.Blocklist),
		authToken:   opts.AuthToken,
		socketPath:  opts.SocketPath,
		listenAddr:  opts.ListenAddr,
		fingerprint: opts.Fingerprint,
		version:     ver,
		startedAt:   time.Now().UTC(),
		onShutdown:  opts.OnShutdown,
		clients:     make(map[uint64]*daemonClientConn),
	}
}

// Info returns metadata about this running daemon instance.
func (s *DaemonServer) Info(mode string) core.RemoteDaemonInfo {
	host, _ := os.Hostname()
	home, _ := os.UserHomeDir()
	return core.RemoteDaemonInfo{
		Hostname:    host,
		OS:          runtime.GOOS,
		Arch:        runtime.GOARCH,
		PID:         os.Getpid(),
		HomeDir:     home,
		StartedAt:   s.startedAt.Format(time.RFC3339),
		Mode:        mode,
		SocketPath:  s.socketPath,
		ListenAddr:  s.listenAddr,
		Fingerprint: s.fingerprint,
		Version:     s.version,
	}
}

// EmitEvent broadcasts an App backend event to all authenticated attached clients.
// Calling EmitEvent when zero clients are attached is a safe no-op (persistent daemon sessions stay alive).
func (s *DaemonServer) EmitEvent(_ context.Context, eventName string, optionalData ...interface{}) {
	rawData := make([]json.RawMessage, 0, len(optionalData))
	for _, item := range optionalData {
		b, err := json.Marshal(item)
		if err != nil {
			continue
		}
		rawData = append(rawData, b)
	}
	payload, err := json.Marshal(EventEnvelope{
		Name: eventName,
		Data: rawData,
	})
	if err != nil {
		return
	}

	s.mu.RLock()
	targets := make([]*daemonClientConn, 0, len(s.clients))
	for _, c := range s.clients {
		if c.authenticated.Load() {
			targets = append(targets, c)
		}
	}
	s.mu.RUnlock()

	for _, c := range targets {
		_ = c.mux.SendControl(frameEvent, payload)
	}
}

// AttachedClientCount returns the number of currently attached GUI clients.
func (s *DaemonServer) AttachedClientCount() int {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return len(s.clients)
}

// ServeListener accepts incoming connections from ln until ctx is canceled or ln closes.
func (s *DaemonServer) ServeListener(ctx context.Context, ln net.Listener, requireToken bool) error {
	go func() {
		<-ctx.Done()
		_ = ln.Close()
	}()
	for {
		conn, err := ln.Accept()
		if err != nil {
			if ctx.Err() != nil || errors.Is(err, net.ErrClosed) {
				return nil
			}
			return err
		}
		go s.ServeConn(ctx, conn, requireToken)
	}
}

// ServeConn serves a single attached GUI client connection until it detaches or disconnects.
// Detaching NEVER terminates the DaemonServer or its underlying App sessions.
func (s *DaemonServer) ServeConn(ctx context.Context, rwc io.ReadWriteCloser, requireToken bool) {
	id := s.nextID.Add(1)
	cc := &daemonClientConn{
		id:               id,
		server:           s,
		requireToken:     requireToken,
		orderedRPCCh:     make(chan RPCRequest, 1024),
		stopCh:           make(chan struct{}),
		reverseListeners: make(map[string]net.Listener),
	}
	go cc.orderedRPCLoop()

	mux := NewMuxSession(
		rwc,
		false,
		cc.handleControlFrame,
		cc.handleIncomingStreamOpen,
		func(_ string) {
			cc.cleanup()
		},
	)
	cc.mux = mux

	s.mu.Lock()
	s.clients[id] = cc
	s.mu.Unlock()

	mux.Start()

	select {
	case <-ctx.Done():
		_ = mux.Close()
	case <-mux.Done():
	}
	cc.cleanup()
}

func (cc *daemonClientConn) orderedRPCLoop() {
	for {
		select {
		case <-cc.stopCh:
			return
		case req := <-cc.orderedRPCCh:
			cc.executeRPC(req)
		}
	}
}

func (cc *daemonClientConn) cleanup() {
	cc.stopOnce.Do(func() {
		close(cc.stopCh)
	})
	cc.server.mu.Lock()
	delete(cc.server.clients, cc.id)
	cc.server.mu.Unlock()

	cc.revMu.Lock()
	listeners := make([]net.Listener, 0, len(cc.reverseListeners))
	for id, ln := range cc.reverseListeners {
		listeners = append(listeners, ln)
		delete(cc.reverseListeners, id)
	}
	cc.revMu.Unlock()

	for _, ln := range listeners {
		_ = ln.Close()
	}
}

func (cc *daemonClientConn) handleControlFrame(f muxFrame) {
	switch f.Type {
	case frameAuthReq:
		var req AuthRequest
		_ = json.Unmarshal(f.Payload, &req)
		if cc.requireToken {
			want := cc.server.authToken
			if want == "" || subtle.ConstantTimeCompare([]byte(req.Token), []byte(want)) != 1 {
				resp, _ := json.Marshal(AuthResponse{OK: false, Error: "invalid daemon authentication token"})
				_ = cc.mux.SendControl(frameAuthResp, resp)
				_ = cc.mux.Close()
				return
			}
		}
		cc.authenticated.Store(true)
		resp, _ := json.Marshal(AuthResponse{OK: true})
		_ = cc.mux.SendControl(frameAuthResp, resp)

	case frameRPCReq:
		if !cc.authenticated.Load() {
			var req RPCRequest
			_ = json.Unmarshal(f.Payload, &req)
			go cc.sendRPCError(req.ID, "unauthenticated daemon connection")
			return
		}
		var req RPCRequest
		if err := json.Unmarshal(f.Payload, &req); err != nil {
			go cc.sendRPCError(0, "invalid RPC request JSON")
			return
		}
		if orderedServerRPCMethods[req.Method] {
			select {
			case cc.orderedRPCCh <- req:
			case <-cc.stopCh:
			}
			return
		}
		go cc.executeRPC(req)
	}
}

func (cc *daemonClientConn) executeRPC(req RPCRequest) {
	res, err := cc.dispatchRPC(req.Method, req.Args)
	if err != nil {
		cc.sendRPCError(req.ID, err.Error())
		return
	}
	respBytes, _ := json.Marshal(RPCResponse{
		ID:     req.ID,
		Result: res,
	})
	_ = cc.mux.SendControl(frameRPCResp, respBytes)
}

func (cc *daemonClientConn) sendRPCError(id uint64, msg string) {
	respBytes, _ := json.Marshal(RPCResponse{
		ID:    id,
		Error: msg,
	})
	_ = cc.mux.SendControl(frameRPCResp, respBytes)
}

func (cc *daemonClientConn) dispatchRPC(method string, args []json.RawMessage) (json.RawMessage, error) {
	switch method {
	case "__daemon_info":
		mode := "ssh"
		if cc.requireToken {
			mode = "tls"
		}
		info := cc.server.Info(mode)
		return json.Marshal(info)

	case "__daemon_shutdown":
		if cc.server.onShutdown != nil {
			go func() {
				time.Sleep(100 * time.Millisecond)
				cc.server.onShutdown()
			}()
		}
		return json.RawMessage(`true`), nil

	case "__daemon_file_read":
		if len(args) < 1 {
			return nil, errors.New("file path is required")
		}
		var filePath string
		if err := json.Unmarshal(args[0], &filePath); err != nil {
			return nil, err
		}
		filePath = strings.TrimSpace(filePath)
		if filePath == "" {
			return nil, errors.New("file path is empty")
		}
		if strings.HasPrefix(filePath, "~/") {
			if home, err := os.UserHomeDir(); err == nil && home != "" {
				filePath = filepath.Join(home, filePath[2:])
			}
		}
		info, err := os.Stat(filePath)
		if err != nil {
			return nil, err
		}
		if info.IsDir() {
			return nil, errors.New("cannot download a directory")
		}
		if info.Size() > maxFileTransferBytes {
			return nil, fmt.Errorf("file exceeds %d MiB transfer limit", maxFileTransferBytes/(1024*1024))
		}
		raw, err := os.ReadFile(filePath)
		if err != nil {
			return nil, err
		}
		return json.Marshal(DaemonFileReadResult{
			Path:    filePath,
			Name:    filepath.Base(filePath),
			Size:    int64(len(raw)),
			DataB64: base64.StdEncoding.EncodeToString(raw),
		})

	case "__daemon_file_write":
		if len(args) < 1 {
			return nil, errors.New("file write params are required")
		}
		var p DaemonFileWriteParams
		if err := json.Unmarshal(args[0], &p); err != nil {
			return nil, err
		}
		dest := strings.TrimSpace(p.DestPath)
		if dest == "" {
			return nil, errors.New("destination path is required")
		}
		if strings.HasPrefix(dest, "~/") {
			if home, err := os.UserHomeDir(); err == nil && home != "" {
				dest = filepath.Join(home, dest[2:])
			}
		}
		raw, err := base64.StdEncoding.DecodeString(p.DataB64)
		if err != nil {
			return nil, fmt.Errorf("decode upload payload: %w", err)
		}
		if len(raw) > maxFileTransferBytes {
			return nil, fmt.Errorf("upload exceeds %d MiB transfer limit", maxFileTransferBytes/(1024*1024))
		}
		if err := os.MkdirAll(filepath.Dir(dest), 0o700); err != nil {
			return nil, fmt.Errorf("create destination directory: %w", err)
		}
		tmp := dest + ".tmp"
		if err := os.WriteFile(tmp, raw, 0o600); err != nil {
			return nil, err
		}
		if err := os.Rename(tmp, dest); err != nil {
			_ = os.Remove(tmp)
			return nil, err
		}
		return json.Marshal(dest)

	case "__daemon_reverse_listen":
		if len(args) < 1 {
			return nil, errors.New("reverse listen params are required")
		}
		var p ReverseListenParams
		if err := json.Unmarshal(args[0], &p); err != nil {
			return nil, err
		}
		return cc.startReverseListener(p)

	case "__daemon_reverse_stop":
		if len(args) < 1 {
			return nil, errors.New("tunnel ID is required")
		}
		var tid string
		if err := json.Unmarshal(args[0], &tid); err != nil {
			return nil, err
		}
		cc.stopReverseListener(tid)
		return json.RawMessage(`true`), nil
	}

	return cc.server.dispatcher.Dispatch(method, args)
}

func (cc *daemonClientConn) handleIncomingStreamOpen(stream *MuxStream, meta StreamOpenMeta) error {
	if !cc.authenticated.Load() {
		return errors.New("unauthenticated daemon connection")
	}
	if meta.Kind != "tcp" {
		return fmt.Errorf("unsupported daemon stream kind: %s", meta.Kind)
	}
	target := strings.TrimSpace(meta.Target)
	if target == "" {
		return errors.New("stream target address is required")
	}
	targetConn, err := net.DialTimeout("tcp", target, 15*time.Second)
	if err != nil {
		return err
	}
	go pipeBidirectional(targetConn, stream, nil)
	return nil
}

func (cc *daemonClientConn) startReverseListener(p ReverseListenParams) (json.RawMessage, error) {
	if strings.TrimSpace(p.TunnelID) == "" {
		return nil, errors.New("tunnelId is required")
	}
	bindAddr := strings.TrimSpace(p.RemoteAddr)
	if bindAddr == "" {
		bindAddr = "127.0.0.1"
	}
	listenAddr := net.JoinHostPort(bindAddr, fmt.Sprintf("%d", p.RemotePort))
	ln, err := net.Listen("tcp", listenAddr)
	if err != nil {
		return nil, fmt.Errorf("remote reverse listen %s: %w", listenAddr, err)
	}

	cc.revMu.Lock()
	if old, ok := cc.reverseListeners[p.TunnelID]; ok {
		_ = old.Close()
	}
	cc.reverseListeners[p.TunnelID] = ln
	cc.revMu.Unlock()

	actualPort := p.RemotePort
	if tcpAddr, ok := ln.Addr().(*net.TCPAddr); ok {
		actualPort = uint16(tcpAddr.Port)
	}

	go func(tunnelID string, listener net.Listener) {
		for {
			remoteConn, err := listener.Accept()
			if err != nil {
				return
			}
			go func(rc net.Conn) {
				defer rc.Close()
				dialCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
				stream, sErr := cc.mux.OpenStream(dialCtx, StreamOpenMeta{
					Kind:     "reverse",
					TunnelID: tunnelID,
				})
				cancel()
				if sErr != nil {
					return
				}
				pipeBidirectional(rc, stream, nil)
			}(remoteConn)
		}
	}(p.TunnelID, ln)

	return json.Marshal(ReverseListenResult{
		BoundAddr: bindAddr,
		BoundPort: actualPort,
	})
}

func (cc *daemonClientConn) stopReverseListener(tunnelID string) {
	cc.revMu.Lock()
	ln, ok := cc.reverseListeners[tunnelID]
	delete(cc.reverseListeners, tunnelID)
	cc.revMu.Unlock()
	if ok && ln != nil {
		_ = ln.Close()
	}
}
