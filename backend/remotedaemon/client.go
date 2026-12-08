package remotedaemon

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"os"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"doubleagent/backend/core"
)

type activeDaemonTunnel struct {
	mu          sync.Mutex
	info        core.DaemonTunnelInfo
	listener    net.Listener
	activeConns atomic.Int64
	bytesIn     atomic.Int64
	bytesOut    atomic.Int64
}

func (t *activeDaemonTunnel) snapshot() core.DaemonTunnelInfo {
	t.mu.Lock()
	cp := t.info
	t.mu.Unlock()
	cp.ActiveConns = int(t.activeConns.Load())
	cp.BytesIn = t.bytesIn.Load()
	cp.BytesOut = t.bytesOut.Load()
	return cp
}

// Client manages the multiplexed connection from the local DoubleAgent thin-client GUI
// to a persistent remote headless DoubleAgent daemon, including RPC, events, file transfer,
// and built-in forward, reverse, and SOCKS5 session tunnels (F-49).
type Client struct {
	mux          *MuxSession
	onEvent      func(name string, data []json.RawMessage)
	onDisconnect func(reason string)
	onTunnels    func()

	eventCh   chan EventEnvelope
	stopOnce  sync.Once
	stopEvCh  chan struct{}

	mu         sync.Mutex
	pending    map[uint64]chan RPCResponse
	authCh     chan AuthResponse
	tunnels    map[string]*activeDaemonTunnel
	closed     bool
	nextReqID  atomic.Uint64
	nextTunID  atomic.Uint64
}

// ConnectViaConn wraps an already-established transport (TLS 1.3 net.Conn or SSH stdio stream),
// performs the daemon auth handshake, and fetches daemon metadata.
func ConnectViaConn(
	ctx context.Context,
	rwc io.ReadWriteCloser,
	token string,
	onEvent func(name string, data []json.RawMessage),
	onDisconnect func(reason string),
	onTunnels func(),
) (*Client, core.RemoteDaemonInfo, error) {
	if ctx == nil {
		ctx = context.Background()
	}

	c := &Client{
		onEvent:      onEvent,
		onDisconnect: onDisconnect,
		onTunnels:    onTunnels,
		eventCh:      make(chan EventEnvelope, 4096),
		stopEvCh:     make(chan struct{}),
		pending:      make(map[uint64]chan RPCResponse),
		authCh:       make(chan AuthResponse, 1),
		tunnels:      make(map[string]*activeDaemonTunnel),
	}
	go c.eventLoop()

	c.mux = NewMuxSession(
		rwc,
		true,
		c.handleControlFrame,
		c.handleIncomingStreamOpen,
		c.handleMuxClose,
	)
	c.mux.Start()

	// Handshake authentication
	authPayload, _ := json.Marshal(AuthRequest{Token: token})
	if err := c.mux.SendControl(frameAuthReq, authPayload); err != nil {
		_ = c.Close()
		return nil, core.RemoteDaemonInfo{}, fmt.Errorf("send daemon auth handshake: %w", err)
	}

	authCtx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()

	select {
	case <-authCtx.Done():
		_ = c.Close()
		return nil, core.RemoteDaemonInfo{}, fmt.Errorf("daemon auth handshake timed out: %w", authCtx.Err())
	case <-c.mux.Done():
		_ = c.Close()
		return nil, core.RemoteDaemonInfo{}, errors.New("daemon closed connection during authentication")
	case resp := <-c.authCh:
		if !resp.OK {
			_ = c.Close()
			msg := resp.Error
			if msg == "" {
				msg = "daemon authentication rejected"
			}
			return nil, core.RemoteDaemonInfo{}, errors.New(msg)
		}
	}

	infoRaw, err := c.CallRaw(authCtx, "__daemon_info", nil)
	if err != nil {
		_ = c.Close()
		return nil, core.RemoteDaemonInfo{}, fmt.Errorf("fetch remote daemon info: %w", err)
	}
	var info core.RemoteDaemonInfo
	if err := json.Unmarshal(infoRaw, &info); err != nil {
		_ = c.Close()
		return nil, core.RemoteDaemonInfo{}, fmt.Errorf("decode remote daemon info: %w", err)
	}
	info.ConnectedAt = time.Now().UTC().Format(time.RFC3339)

	// Periodic lightweight keepalive ping
	go c.keepaliveLoop()

	return c, info, nil
}

func (c *Client) eventLoop() {
	for {
		select {
		case <-c.stopEvCh:
			return
		case env := <-c.eventCh:
			if c.onEvent != nil {
				c.onEvent(env.Name, env.Data)
			}
		}
	}
}

func (c *Client) stopEventLoop() {
	c.stopOnce.Do(func() {
		close(c.stopEvCh)
	})
}

func (c *Client) keepaliveLoop() {
	ticker := time.NewTicker(20 * time.Second)
	defer ticker.Stop()
	for {
		select {
		case <-c.mux.Done():
			return
		case <-ticker.C:
			_ = c.mux.SendControl(framePing, nil)
		}
	}
}

func (c *Client) handleControlFrame(f muxFrame) {
	switch f.Type {
	case frameAuthResp:
		var resp AuthResponse
		_ = json.Unmarshal(f.Payload, &resp)
		select {
		case c.authCh <- resp:
		default:
		}
	case frameRPCResp:
		var resp RPCResponse
		if err := json.Unmarshal(f.Payload, &resp); err != nil {
			return
		}
		c.mu.Lock()
		ch, ok := c.pending[resp.ID]
		delete(c.pending, resp.ID)
		c.mu.Unlock()
		if ok {
			ch <- resp
			close(ch)
		}
	case frameEvent:
		if c.onEvent == nil {
			return
		}
		var env EventEnvelope
		if err := json.Unmarshal(f.Payload, &env); err != nil || env.Name == "" {
			return
		}
		// Enqueue onto single FIFO worker so terminal:data chunks never reorder.
		select {
		case c.eventCh <- env:
		case <-c.stopEvCh:
		}
	}
}

func (c *Client) handleIncomingStreamOpen(stream *MuxStream, meta StreamOpenMeta) error {
	if meta.Kind != "reverse" {
		return fmt.Errorf("unsupported client-side stream kind: %s", meta.Kind)
	}
	c.mu.Lock()
	tun := c.tunnels[meta.TunnelID]
	c.mu.Unlock()
	if tun == nil {
		return fmt.Errorf("no active reverse tunnel %s", meta.TunnelID)
	}
	snap := tun.snapshot()
	localTarget := net.JoinHostPort(snap.LocalAddr, strconv.Itoa(int(snap.LocalPort)))
	localConn, err := net.DialTimeout("tcp", localTarget, 10*time.Second)
	if err != nil {
		return err
	}
	tun.activeConns.Add(1)
	go func() {
		defer tun.activeConns.Add(-1)
		pipeBidirectional(localConn, stream, func(inBytes, outBytes int64) {
			tun.bytesIn.Add(inBytes)
			tun.bytesOut.Add(outBytes)
		})
	}()
	return nil
}

func (c *Client) handleMuxClose(reason string) {
	c.stopEventLoop()
	c.mu.Lock()
	wasClosed := c.closed
	c.closed = true
	for id, ch := range c.pending {
		ch <- RPCResponse{ID: id, Error: reason}
		close(ch)
		delete(c.pending, id)
	}
	tunnels := make([]*activeDaemonTunnel, 0, len(c.tunnels))
	for id, t := range c.tunnels {
		tunnels = append(tunnels, t)
		delete(c.tunnels, id)
	}
	c.mu.Unlock()

	for _, t := range tunnels {
		if t.listener != nil {
			_ = t.listener.Close()
		}
	}
	if !wasClosed && c.onDisconnect != nil {
		c.onDisconnect(reason)
	}
}

// CallRaw invokes an RPC method on the remote daemon with pre-encoded JSON arguments
// and returns the raw JSON response payload.
func (c *Client) CallRaw(ctx context.Context, method string, rawArgs []json.RawMessage) (json.RawMessage, error) {
	if ctx == nil {
		ctx = context.Background()
	}
	id := c.nextReqID.Add(1)
	ch := make(chan RPCResponse, 1)

	c.mu.Lock()
	if c.closed {
		c.mu.Unlock()
		return nil, errors.New("remote daemon connection is closed")
	}
	c.pending[id] = ch
	c.mu.Unlock()

	payload, err := json.Marshal(RPCRequest{
		ID:     id,
		Method: method,
		Args:   rawArgs,
	})
	if err != nil {
		c.mu.Lock()
		delete(c.pending, id)
		c.mu.Unlock()
		return nil, err
	}
	if err := c.mux.SendControl(frameRPCReq, payload); err != nil {
		c.mu.Lock()
		delete(c.pending, id)
		c.mu.Unlock()
		return nil, err
	}

	select {
	case <-ctx.Done():
		c.mu.Lock()
		delete(c.pending, id)
		c.mu.Unlock()
		return nil, ctx.Err()
	case resp := <-ch:
		if resp.Error != "" {
			return nil, errors.New(resp.Error)
		}
		if len(resp.Result) == 0 {
			return json.RawMessage("null"), nil
		}
		return resp.Result, nil
	}
}

// ShutdownRemoteDaemon asks the remote daemon process to exit gracefully.
func (c *Client) ShutdownRemoteDaemon(ctx context.Context) error {
	_, err := c.CallRaw(ctx, "__daemon_shutdown", nil)
	return err
}

// DownloadFile fetches a remote file from the daemon host and writes it atomically to localDestPath.
func (c *Client) DownloadFile(ctx context.Context, remotePath string, localDestPath string) (int64, error) {
	arg, _ := json.Marshal(strings.TrimSpace(remotePath))
	rawRes, err := c.CallRaw(ctx, "__daemon_file_read", []json.RawMessage{arg})
	if err != nil {
		return 0, err
	}
	var res DaemonFileReadResult
	if err := json.Unmarshal(rawRes, &res); err != nil {
		return 0, err
	}
	data, err := base64.StdEncoding.DecodeString(res.DataB64)
	if err != nil {
		return 0, fmt.Errorf("decode downloaded file: %w", err)
	}
	tmp := localDestPath + ".tmp"
	if err := os.WriteFile(tmp, data, 0o600); err != nil {
		return 0, err
	}
	if err := os.Rename(tmp, localDestPath); err != nil {
		_ = os.Remove(tmp)
		return 0, err
	}
	return int64(len(data)), nil
}

// UploadFile reads a local file and writes it atomically to remoteDestPath on the daemon host.
func (c *Client) UploadFile(ctx context.Context, localSrcPath string, remoteDestPath string) (string, error) {
	info, err := os.Stat(localSrcPath)
	if err != nil {
		return "", err
	}
	if info.IsDir() {
		return "", errors.New("cannot upload a directory")
	}
	if info.Size() > maxFileTransferBytes {
		return "", fmt.Errorf("file exceeds %d MiB transfer limit", maxFileTransferBytes/(1024*1024))
	}
	raw, err := os.ReadFile(localSrcPath)
	if err != nil {
		return "", err
	}
	arg, _ := json.Marshal(DaemonFileWriteParams{
		DestPath: strings.TrimSpace(remoteDestPath),
		DataB64:  base64.StdEncoding.EncodeToString(raw),
	})
	resRaw, err := c.CallRaw(ctx, "__daemon_file_write", []json.RawMessage{arg})
	if err != nil {
		return "", err
	}
	var writtenPath string
	_ = json.Unmarshal(resRaw, &writtenPath)
	if writtenPath == "" {
		writtenPath = remoteDestPath
	}
	return writtenPath, nil
}

// StartTunnel starts a built-in Forward (Remote->Local), Reverse (Local->Remote),
// or SOCKS5 (Local SOCKS5 -> Remote Exit) tunnel over the active multiplexed daemon link (F-49).
func (c *Client) StartTunnel(ctx context.Context, rawSpec core.DaemonTunnelSpec) (core.DaemonTunnelInfo, error) {
	spec, err := core.ValidateDaemonTunnelSpec(rawSpec)
	if err != nil {
		return core.DaemonTunnelInfo{}, err
	}
	id := strings.TrimSpace(spec.ID)
	if id == "" {
		id = fmt.Sprintf("dtun-%d-%d", time.Now().Unix(), c.nextTunID.Add(1))
	}

	switch spec.Kind {
	case core.DaemonTunnelForward:
		return c.startForwardTunnel(id, spec)
	case core.DaemonTunnelReverse:
		return c.startReverseTunnel(ctx, id, spec)
	case core.DaemonTunnelSocks5:
		return c.startSocks5Tunnel(id, spec)
	default:
		return core.DaemonTunnelInfo{}, fmt.Errorf("unsupported tunnel kind: %s", spec.Kind)
	}
}

func (c *Client) startForwardTunnel(id string, spec core.DaemonTunnelSpec) (core.DaemonTunnelInfo, error) {
	listenAddr := net.JoinHostPort(spec.LocalAddr, strconv.Itoa(int(spec.LocalPort)))
	ln, err := net.Listen("tcp", listenAddr)
	if err != nil {
		return core.DaemonTunnelInfo{}, fmt.Errorf("bind local forward %s: %w", listenAddr, err)
	}
	actualPort := spec.LocalPort
	if tcpAddr, ok := ln.Addr().(*net.TCPAddr); ok {
		actualPort = uint16(tcpAddr.Port)
	}
	remoteTarget := net.JoinHostPort(spec.RemoteAddr, strconv.Itoa(int(spec.RemotePort)))

	tun := &activeDaemonTunnel{
		listener: ln,
		info: core.DaemonTunnelInfo{
			ID:         id,
			Label:      spec.Label,
			Kind:       core.DaemonTunnelForward,
			LocalAddr:  spec.LocalAddr,
			LocalPort:  actualPort,
			RemoteAddr: spec.RemoteAddr,
			RemotePort: spec.RemotePort,
			Status:     "active",
			StartedAt:  time.Now().UTC().Format(time.RFC3339),
		},
	}

	c.mu.Lock()
	if c.closed {
		c.mu.Unlock()
		_ = ln.Close()
		return core.DaemonTunnelInfo{}, errors.New("remote daemon connection is closed")
	}
	c.tunnels[id] = tun
	c.mu.Unlock()

	go func() {
		for {
			localConn, err := ln.Accept()
			if err != nil {
				return
			}
			go func(lc net.Conn) {
				defer lc.Close()
				dialCtx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
				stream, sErr := c.mux.OpenStream(dialCtx, StreamOpenMeta{
					Kind:     "tcp",
					Target:   remoteTarget,
					TunnelID: id,
				})
				cancel()
				if sErr != nil {
					return
				}
				tun.activeConns.Add(1)
				defer tun.activeConns.Add(-1)
				pipeBidirectional(lc, stream, func(inBytes, outBytes int64) {
					tun.bytesIn.Add(inBytes)
					tun.bytesOut.Add(outBytes)
				})
			}(localConn)
		}
	}()

	if c.onTunnels != nil {
		c.onTunnels()
	}
	return tun.snapshot(), nil
}

func (c *Client) startReverseTunnel(ctx context.Context, id string, spec core.DaemonTunnelSpec) (core.DaemonTunnelInfo, error) {
	tun := &activeDaemonTunnel{
		info: core.DaemonTunnelInfo{
			ID:         id,
			Label:      spec.Label,
			Kind:       core.DaemonTunnelReverse,
			LocalAddr:  spec.LocalAddr,
			LocalPort:  spec.LocalPort,
			RemoteAddr: spec.RemoteAddr,
			RemotePort: spec.RemotePort,
			Status:     "active",
			StartedAt:  time.Now().UTC().Format(time.RFC3339),
		},
	}

	c.mu.Lock()
	if c.closed {
		c.mu.Unlock()
		return core.DaemonTunnelInfo{}, errors.New("remote daemon connection is closed")
	}
	c.tunnels[id] = tun
	c.mu.Unlock()

	arg, _ := json.Marshal(ReverseListenParams{
		TunnelID:   id,
		RemoteAddr: spec.RemoteAddr,
		RemotePort: spec.RemotePort,
	})
	rawRes, err := c.CallRaw(ctx, "__daemon_reverse_listen", []json.RawMessage{arg})
	if err != nil {
		c.mu.Lock()
		delete(c.tunnels, id)
		c.mu.Unlock()
		return core.DaemonTunnelInfo{}, err
	}
	var res ReverseListenResult
	if err := json.Unmarshal(rawRes, &res); err == nil && res.BoundPort != 0 {
		tun.mu.Lock()
		tun.info.RemotePort = res.BoundPort
		tun.mu.Unlock()
	}

	if c.onTunnels != nil {
		c.onTunnels()
	}
	return tun.snapshot(), nil
}

func (c *Client) startSocks5Tunnel(id string, spec core.DaemonTunnelSpec) (core.DaemonTunnelInfo, error) {
	listenAddr := net.JoinHostPort(spec.LocalAddr, strconv.Itoa(int(spec.LocalPort)))
	ln, err := net.Listen("tcp", listenAddr)
	if err != nil {
		return core.DaemonTunnelInfo{}, fmt.Errorf("bind local SOCKS5 %s: %w", listenAddr, err)
	}
	actualPort := spec.LocalPort
	if tcpAddr, ok := ln.Addr().(*net.TCPAddr); ok {
		actualPort = uint16(tcpAddr.Port)
	}

	tun := &activeDaemonTunnel{
		listener: ln,
		info: core.DaemonTunnelInfo{
			ID:        id,
			Label:     spec.Label,
			Kind:      core.DaemonTunnelSocks5,
			LocalAddr: spec.LocalAddr,
			LocalPort: actualPort,
			Status:    "active",
			StartedAt: time.Now().UTC().Format(time.RFC3339),
		},
	}

	c.mu.Lock()
	if c.closed {
		c.mu.Unlock()
		_ = ln.Close()
		return core.DaemonTunnelInfo{}, errors.New("remote daemon connection is closed")
	}
	c.tunnels[id] = tun
	c.mu.Unlock()

	go func() {
		for {
			localConn, err := ln.Accept()
			if err != nil {
				return
			}
			go func(lc net.Conn) {
				tun.activeConns.Add(1)
				defer tun.activeConns.Add(-1)
				serveSocks5Conn(
					lc,
					func(dialCtx context.Context, addr string) (net.Conn, error) {
						return c.mux.OpenStream(dialCtx, StreamOpenMeta{
							Kind:     "tcp",
							Target:   addr,
							TunnelID: id,
						})
					},
					func(inBytes, outBytes int64) {
						tun.bytesIn.Add(inBytes)
						tun.bytesOut.Add(outBytes)
					},
				)
			}(localConn)
		}
	}()

	if c.onTunnels != nil {
		c.onTunnels()
	}
	return tun.snapshot(), nil
}

// StopTunnel terminates a built-in Forward, Reverse, or SOCKS5 tunnel.
func (c *Client) StopTunnel(ctx context.Context, tunnelID string) error {
	c.mu.Lock()
	tun, ok := c.tunnels[tunnelID]
	delete(c.tunnels, tunnelID)
	c.mu.Unlock()
	if !ok {
		return fmt.Errorf("tunnel %s not found", tunnelID)
	}
	if tun.listener != nil {
		_ = tun.listener.Close()
	}
	if tun.info.Kind == core.DaemonTunnelReverse && !c.mux.IsClosed() {
		arg, _ := json.Marshal(tunnelID)
		stopCtx, cancel := context.WithTimeout(ctx, 5*time.Second)
		_, _ = c.CallRaw(stopCtx, "__daemon_reverse_stop", []json.RawMessage{arg})
		cancel()
	}
	if c.onTunnels != nil {
		c.onTunnels()
	}
	return nil
}

// ListTunnels returns live telemetry snapshots for all active session tunnels.
func (c *Client) ListTunnels() []core.DaemonTunnelInfo {
	c.mu.Lock()
	out := make([]core.DaemonTunnelInfo, 0, len(c.tunnels))
	for _, t := range c.tunnels {
		out = append(out, t.snapshot())
	}
	c.mu.Unlock()
	return out
}

// Close detaches cleanly from the remote daemon and closes client-side tunnels.
// The remote daemon process and all its sessions remain running persistently.
func (c *Client) Close() error {
	c.stopEventLoop()
	c.mu.Lock()
	c.closed = true
	tunnels := make([]*activeDaemonTunnel, 0, len(c.tunnels))
	for id, t := range c.tunnels {
		tunnels = append(tunnels, t)
		delete(c.tunnels, id)
	}
	for id, ch := range c.pending {
		ch <- RPCResponse{ID: id, Error: "detached from remote daemon"}
		close(ch)
		delete(c.pending, id)
	}
	c.mu.Unlock()

	for _, t := range tunnels {
		if t.listener != nil {
			_ = t.listener.Close()
		}
	}
	return c.mux.Close()
}
