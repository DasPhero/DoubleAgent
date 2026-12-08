package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"sort"
	"strings"
	"time"

	"doubleagent/backend/core"
	"doubleagent/backend/remotedaemon"
)

func (a *App) buildRemoteDaemonStatusLocked() core.RemoteDaemonStatus {
	if a.remoteDaemonClient == nil || a.remoteDaemonInfo == nil {
		return core.RemoteDaemonStatus{
			Attached: false,
			Mode:     "local",
			Tunnels:  []core.DaemonTunnelInfo{},
		}
	}
	infoCopy := *a.remoteDaemonInfo
	tunnels := a.remoteDaemonClient.ListTunnels()
	sort.Slice(tunnels, func(i, j int) bool {
		return tunnels[i].StartedAt < tunnels[j].StartedAt
	})
	return core.RemoteDaemonStatus{
		Attached: true,
		Mode:     infoCopy.Mode,
		Info:     &infoCopy,
		Tunnels:  tunnels,
	}
}

func (a *App) emitRemoteDaemonUpdate() {
	a.remoteDaemonMu.Lock()
	status := a.buildRemoteDaemonStatusLocked()
	a.remoteDaemonMu.Unlock()
	a.emit(a.ctx, "remote-daemon:updated", status)
}

func (a *App) forwardRemoteDaemonEvent(name string, rawData []json.RawMessage) {
	args := make([]interface{}, 0, len(rawData))
	for _, raw := range rawData {
		var val interface{}
		if err := json.Unmarshal(raw, &val); err != nil {
			continue
		}
		args = append(args, val)
	}
	a.emit(a.ctx, name, args...)
}

func (a *App) handleRemoteDaemonDisconnect(client *remotedaemon.Client, reason string) {
	a.remoteDaemonMu.Lock()
	if a.remoteDaemonClient != client {
		a.remoteDaemonMu.Unlock()
		return
	}
	var host string
	if a.remoteDaemonInfo != nil {
		host = a.remoteDaemonInfo.Hostname
	}
	ownedSSH := a.remoteDaemonOwnedSSH
	a.remoteDaemonClient = nil
	a.remoteDaemonInfo = nil
	a.remoteDaemonOwnedSSH = ""
	a.remoteDaemonMu.Unlock()

	if ownedSSH != "" && a.transport != nil {
		_ = a.transport.Disconnect(context.Background(), ownedSSH)
	}
	a.emit(a.ctx, "remote-daemon:disconnected", map[string]string{
		"hostname": host,
		"reason":   reason,
	})
	a.emitRemoteDaemonUpdate()
}

func (a *App) detachRemoteDaemonOnShutdown() {
	a.remoteDaemonMu.Lock()
	client := a.remoteDaemonClient
	ownedSSH := a.remoteDaemonOwnedSSH
	a.remoteDaemonClient = nil
	a.remoteDaemonInfo = nil
	a.remoteDaemonOwnedSSH = ""
	a.remoteDaemonMu.Unlock()

	if client != nil {
		_ = client.Close()
	}
	if ownedSSH != "" && a.transport != nil {
		_ = a.transport.Disconnect(context.Background(), ownedSSH)
	}
}

// GetRemoteDaemonStatus returns whether the thin-client GUI is attached to a remote headless daemon (F-49).
func (a *App) GetRemoteDaemonStatus() core.RemoteDaemonStatus {
	a.remoteDaemonMu.Lock()
	defer a.remoteDaemonMu.Unlock()
	return a.buildRemoteDaemonStatusLocked()
}

// ListLocalDaemonSshTargets lists active local SSH sessions and saved local Vault SSH hosts
// that can be used as Mode A (SSH-bridged) Remote Daemon targets (F-49).
func (a *App) ListLocalDaemonSshTargets() []core.DaemonSshTargetSummary {
	out := []core.DaemonSshTargetSummary{}

	a.mu.Lock()
	activeSess := make(map[string]string, len(a.activeStreams))
	for sid := range a.activeStreams {
		activeSess[sid] = a.sessionHostID[sid]
	}
	a.mu.Unlock()

	hostMap := map[string]core.HostRecord{}
	if a.vaultStore != nil && !a.vaultStore.IsLocked() {
		if payload, err := a.vaultStore.GetPayload(); err == nil {
			for _, h := range payload.Hosts {
				hostMap[h.ID] = h
			}
			for _, h := range payload.Hosts {
				if strings.TrimSpace(h.Address) == "" {
					continue
				}
				port := h.Port
				if port == 0 {
					port = 22
				}
				user := ""
				if resolved, rErr := core.ResolveEffectiveHost(h.ID, payload); rErr == nil {
					user = resolved.Username
					if resolved.Port != 0 {
						port = resolved.Port
					}
				}
				out = append(out, core.DaemonSshTargetSummary{
					Kind:     "host",
					ID:       h.ID,
					Label:    h.Label,
					Address:  h.Address,
					Port:     port,
					Username: user,
				})
			}
		}
	}

	for sid, hid := range activeSess {
		label := "Active SSH Session (" + sid + ")"
		addr := ""
		var port uint16 = 22
		if h, ok := hostMap[hid]; ok {
			label = h.Label + " (active session)"
			addr = h.Address
			if h.Port != 0 {
				port = h.Port
			}
		}
		out = append([]core.DaemonSshTargetSummary{{
			Kind:    "session",
			ID:      sid,
			Label:   label,
			Address: addr,
			Port:    port,
		}}, out...)
	}

	sort.SliceStable(out, func(i, j int) bool {
		if out[i].Kind != out[j].Kind {
			return out[i].Kind == "session"
		}
		return strings.ToLower(out[i].Label) < strings.ToLower(out[j].Label)
	})
	return out
}

func (a *App) emitRemoteDaemonProgress(evt core.RemoteDaemonProgressEvent) {
	a.emit(a.ctx, "remote-daemon:progress", evt)
}

// AttachRemoteDaemonSSH attaches the local GUI to a persistent headless daemon over SSH (Mode A, zero open ports) (F-49).
func (a *App) AttachRemoteDaemonSSH(req core.RemoteDaemonSSHRequest) (core.RemoteDaemonStatus, error) {
	baseCtx := a.ctx
	if baseCtx == nil {
		baseCtx = context.Background()
	}

	// Ensure any previous remote daemon link is cleanly detached first.
	a.DetachRemoteDaemon()

	sshSessionID := strings.TrimSpace(req.SessionID)
	ownedSSH := ""
	targetDesc := strings.TrimSpace(req.Label)

	if sshSessionID == "" {
		if hostID := strings.TrimSpace(req.HostID); hostID != "" {
			if a.vaultStore == nil || a.vaultStore.IsLocked() {
				return core.RemoteDaemonStatus{}, errors.New("local vault must be unlocked to attach via a saved SSH host")
			}
			payload, err := a.vaultStore.GetPayload()
			if err != nil {
				return core.RemoteDaemonStatus{}, err
			}
			resolved, err := core.ResolveEffectiveHost(hostID, payload)
			if err != nil {
				return core.RemoteDaemonStatus{}, err
			}
			sshCfg, err := a.buildSshConfigForHost(resolved, payload)
			if err != nil {
				return core.RemoteDaemonStatus{}, err
			}
			a.emitRemoteDaemonProgress(core.RemoteDaemonProgressEvent{
				Stage:   "connecting",
				Message: fmt.Sprintf("Connecting via SSH to %s (%s:%d)...", resolved.Label, resolved.Address, resolved.Port),
				Percent: -1,
			})
			sid, err := a.transport.Connect(baseCtx, sshCfg)
			if err != nil {
				return core.RemoteDaemonStatus{}, fmt.Errorf("ssh connect to %s: %w", resolved.Address, err)
			}
			sshSessionID = sid
			ownedSSH = sid
			if targetDesc == "" {
				targetDesc = resolved.Label
			}
		} else {
			addr := strings.TrimSpace(req.Address)
			user := strings.TrimSpace(req.Username)
			if addr == "" || user == "" {
				return core.RemoteDaemonStatus{}, errors.New("select a saved SSH host, an active session, or enter address and username")
			}
			port := req.Port
			if port == 0 {
				port = 22
			}
			var authCfg core.SshAuthConfig
			if strings.TrimSpace(req.PrivateKey) != "" {
				authCfg = core.SshAuthConfig{
					Method:     core.AuthPrivateKey,
					PrivateKey: []byte(req.PrivateKey),
					Passphrase: req.Passphrase,
				}
			} else if req.Password != "" {
				authCfg = core.SshAuthConfig{
					Method:   core.AuthPassword,
					Password: req.Password,
				}
			} else {
				authCfg = core.SshAuthConfig{
					Method: core.AuthAgent,
				}
			}
			sshCfg := core.SshSessionConfig{
				Address:  addr,
				Port:     port,
				Username: user,
				Auth:     authCfg,
				OnFirstSeenKey: func(info core.HostKeyInfo) (bool, error) {
					return a.promptHostKeyTOFU(info)
				},
			}
			a.emitRemoteDaemonProgress(core.RemoteDaemonProgressEvent{
				Stage:   "connecting",
				Message: fmt.Sprintf("Connecting via SSH to %s@%s:%d...", user, addr, port),
				Percent: -1,
			})
			sid, err := a.transport.Connect(baseCtx, sshCfg)
			if err != nil {
				return core.RemoteDaemonStatus{}, fmt.Errorf("ssh connect to %s:%d: %w", addr, port, err)
			}
			sshSessionID = sid
			ownedSSH = sid
			if targetDesc == "" {
				targetDesc = fmt.Sprintf("%s@%s", user, addr)
			}
		}
	}

	var clientRef *remotedaemon.Client
	client, info, err := remotedaemon.AttachOverSSH(
		baseCtx,
		a.transport,
		sshSessionID,
		req.SocketPath,
		req.AutoDeploy,
		a.emitRemoteDaemonProgress,
		a.forwardRemoteDaemonEvent,
		func(reason string) {
			a.handleRemoteDaemonDisconnect(clientRef, reason)
		},
		func() {
			a.emitRemoteDaemonUpdate()
		},
	)
	if err != nil {
		if ownedSSH != "" {
			_ = a.transport.Disconnect(context.Background(), ownedSSH)
		}
		return core.RemoteDaemonStatus{}, err
	}
	clientRef = client

	if targetDesc == "" {
		targetDesc = info.Hostname
	}
	info.Target = targetDesc
	if strings.TrimSpace(req.Label) != "" {
		info.Label = strings.TrimSpace(req.Label)
	} else {
		info.Label = info.Hostname
	}

	a.remoteDaemonMu.Lock()
	a.remoteDaemonClient = client
	a.remoteDaemonInfo = &info
	a.remoteDaemonOwnedSSH = ownedSSH
	status := a.buildRemoteDaemonStatusLocked()
	a.remoteDaemonMu.Unlock()

	a.emit(a.ctx, "remote-daemon:updated", status)
	a.emitRemoteDaemonProgress(core.RemoteDaemonProgressEvent{
		Stage:   "done",
		Message: fmt.Sprintf("Attached to %s via SSH.", info.Hostname),
		Percent: 100,
	})
	return status, nil
}

// AttachRemoteDaemonTLS attaches directly to a remote headless daemon over TLS 1.3 + pinned SHA-256 fingerprint + Auth Token (Mode B) (F-49).
func (a *App) AttachRemoteDaemonTLS(req core.RemoteDaemonTLSRequest) (core.RemoteDaemonStatus, error) {
	baseCtx := a.ctx
	if baseCtx == nil {
		baseCtx = context.Background()
	}
	addr := strings.TrimSpace(req.Address)
	token := strings.TrimSpace(req.Token)
	if addr == "" {
		return core.RemoteDaemonStatus{}, errors.New("remote daemon address (host:port) is required")
	}
	if token == "" {
		return core.RemoteDaemonStatus{}, errors.New("daemon authentication token is required")
	}

	a.emitRemoteDaemonProgress(core.RemoteDaemonProgressEvent{
		Stage:   "tls_dial",
		Message: fmt.Sprintf("Dialing TLS 1.3 to %s and verifying certificate fingerprint...", addr),
		Percent: -1,
	})
	tlsConn, observedFP, err := remotedaemon.DialPinnedTLS(baseCtx, addr, req.Fingerprint)
	if err != nil {
		return core.RemoteDaemonStatus{}, err
	}

	// Detach any existing remote daemon session only after the new TLS handshake succeeds.
	a.DetachRemoteDaemon()

	a.emitRemoteDaemonProgress(core.RemoteDaemonProgressEvent{
		Stage:   "authenticating",
		Message: "Authenticating token & fetching remote daemon info...",
		Percent: -1,
	})

	var clientRef *remotedaemon.Client
	client, info, err := remotedaemon.ConnectViaConn(
		baseCtx,
		tlsConn,
		token,
		a.forwardRemoteDaemonEvent,
		func(reason string) {
			a.handleRemoteDaemonDisconnect(clientRef, reason)
		},
		func() {
			a.emitRemoteDaemonUpdate()
		},
	)
	if err != nil {
		_ = tlsConn.Close()
		return core.RemoteDaemonStatus{}, err
	}
	clientRef = client

	info.Mode = "tls"
	info.Target = addr
	info.Fingerprint = observedFP
	if strings.TrimSpace(req.Label) != "" {
		info.Label = strings.TrimSpace(req.Label)
	} else {
		info.Label = info.Hostname
	}

	a.remoteDaemonMu.Lock()
	a.remoteDaemonClient = client
	a.remoteDaemonInfo = &info
	a.remoteDaemonOwnedSSH = ""
	status := a.buildRemoteDaemonStatusLocked()
	a.remoteDaemonMu.Unlock()

	a.emit(a.ctx, "remote-daemon:updated", status)
	a.emitRemoteDaemonProgress(core.RemoteDaemonProgressEvent{
		Stage:   "done",
		Message: fmt.Sprintf("Attached to %s via TLS 1.3.", info.Hostname),
		Percent: 100,
	})
	return status, nil
}

// DetachRemoteDaemon disconnects the local thin-client GUI from the remote daemon while
// leaving the remote daemon and all its active sessions, listeners, and pivots running (F-49).
func (a *App) DetachRemoteDaemon() core.RemoteDaemonStatus {
	a.remoteDaemonMu.Lock()
	client := a.remoteDaemonClient
	ownedSSH := a.remoteDaemonOwnedSSH
	a.remoteDaemonClient = nil
	a.remoteDaemonInfo = nil
	a.remoteDaemonOwnedSSH = ""
	status := a.buildRemoteDaemonStatusLocked()
	a.remoteDaemonMu.Unlock()

	if client != nil {
		_ = client.Close()
	}
	if ownedSSH != "" && a.transport != nil {
		_ = a.transport.Disconnect(context.Background(), ownedSSH)
	}
	a.emit(a.ctx, "remote-daemon:updated", status)
	return status
}

// StopRemoteDaemon gracefully stops the remote headless daemon process and detaches the GUI (F-49).
func (a *App) StopRemoteDaemon() (core.RemoteDaemonStatus, error) {
	a.remoteDaemonMu.Lock()
	client := a.remoteDaemonClient
	a.remoteDaemonMu.Unlock()
	if client == nil {
		return a.GetRemoteDaemonStatus(), errors.New("not attached to a remote daemon")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	err := client.ShutdownRemoteDaemon(ctx)
	status := a.DetachRemoteDaemon()
	return status, err
}

// InvokeRemoteDaemonRPC forwards a frontend App method call to the attached remote daemon
// and returns the raw JSON response string (F-49).
func (a *App) InvokeRemoteDaemonRPC(method string, argsJSON string) (string, error) {
	method = strings.TrimSpace(method)
	if method == "" {
		return "", errors.New("RPC method name is required")
	}
	if remoteDaemonRPCBlocklist[method] {
		return "", fmt.Errorf("method %s is local-only and cannot be proxied to remote daemon", method)
	}
	a.remoteDaemonMu.Lock()
	client := a.remoteDaemonClient
	a.remoteDaemonMu.Unlock()
	if client == nil {
		return "", errors.New("not attached to a remote daemon")
	}

	var rawArgs []json.RawMessage
	trimmed := strings.TrimSpace(argsJSON)
	if trimmed != "" && trimmed != "null" {
		if err := json.Unmarshal([]byte(trimmed), &rawArgs); err != nil {
			return "", fmt.Errorf("decode RPC arguments for %s: %w", method, err)
		}
	}

	baseCtx := a.ctx
	if baseCtx == nil {
		baseCtx = context.Background()
	}
	// Long-running calls (e.g., report export, SFTP transfer, HTTP replay) get a generous timeout.
	callCtx, cancel := context.WithTimeout(baseCtx, 5*time.Minute)
	defer cancel()

	res, err := client.CallRaw(callCtx, method, rawArgs)
	if err != nil {
		return "", err
	}
	return string(res), nil
}

// StartRemoteDaemonTunnel opens a built-in Local Forward (-L: This PC -> Remote),
// Reverse Forward (-R: Remote -> This PC), or SOCKS5 tunnel over the active Remote Daemon link (F-49).
func (a *App) StartRemoteDaemonTunnel(spec core.DaemonTunnelSpec) (core.DaemonTunnelInfo, error) {
	a.remoteDaemonMu.Lock()
	client := a.remoteDaemonClient
	a.remoteDaemonMu.Unlock()
	if client == nil {
		return core.DaemonTunnelInfo{}, errors.New("not attached to a remote daemon")
	}
	baseCtx := a.ctx
	if baseCtx == nil {
		baseCtx = context.Background()
	}
	ctx, cancel := context.WithTimeout(baseCtx, 15*time.Second)
	defer cancel()
	return client.StartTunnel(ctx, spec)
}

// StopRemoteDaemonTunnel closes a built-in Remote Daemon session tunnel by ID (F-49).
func (a *App) StopRemoteDaemonTunnel(tunnelID string) error {
	a.remoteDaemonMu.Lock()
	client := a.remoteDaemonClient
	a.remoteDaemonMu.Unlock()
	if client == nil {
		return errors.New("not attached to a remote daemon")
	}
	return client.StopTunnel(context.Background(), strings.TrimSpace(tunnelID))
}

// ListRemoteDaemonTunnels returns live status & telemetry for all active Remote Daemon tunnels (F-49).
func (a *App) ListRemoteDaemonTunnels() []core.DaemonTunnelInfo {
	a.remoteDaemonMu.Lock()
	client := a.remoteDaemonClient
	a.remoteDaemonMu.Unlock()
	if client == nil {
		return []core.DaemonTunnelInfo{}
	}
	list := client.ListTunnels()
	sort.Slice(list, func(i, j int) bool {
		return list[i].StartedAt < list[j].StartedAt
	})
	return list
}

const maxTerminalScrollbackBytes = 256 * 1024

type terminalSessionMeta struct {
	Kind      string
	Title     string
	HostID    string
	StartedAt time.Time
}

func formatLocalShellTitle(shellType string) string {
	st := strings.TrimSpace(shellType)
	if st == "" || strings.EqualFold(st, "default") {
		return "Local Shell"
	}
	return fmt.Sprintf("Local (%s)", st)
}

func (a *App) registerTerminalSessionMetaLocked(sessionID, kind, title, hostID string) {
	if sessionID == "" {
		return
	}
	if a.sessionMeta == nil {
		a.sessionMeta = make(map[string]terminalSessionMeta)
	}
	title = strings.TrimSpace(title)
	if title == "" {
		switch kind {
		case "local":
			title = "Local Shell"
		case "ssh":
			title = "SSH Session"
		case "rawtcp":
			title = "Raw TCP Session"
		case "serial":
			title = "Serial Console"
		case "winrm":
			title = "WinRM Session"
		default:
			title = "Terminal Session"
		}
	}
	a.sessionMeta[sessionID] = terminalSessionMeta{
		Kind:      kind,
		Title:     title,
		HostID:    hostID,
		StartedAt: time.Now().UTC(),
	}
}

func (a *App) appendTerminalScrollback(sessionID string, chunk []byte) {
	if sessionID == "" || len(chunk) == 0 {
		return
	}
	a.mu.Lock()
	defer a.mu.Unlock()
	if a.sessionScrollback == nil {
		a.sessionScrollback = make(map[string][]byte)
	}
	buf := a.sessionScrollback[sessionID]
	if len(chunk) >= maxTerminalScrollbackBytes {
		tail := make([]byte, maxTerminalScrollbackBytes)
		copy(tail, chunk[len(chunk)-maxTerminalScrollbackBytes:])
		a.sessionScrollback[sessionID] = tail
		return
	}
	buf = append(buf, chunk...)
	if len(buf) > maxTerminalScrollbackBytes {
		excess := len(buf) - maxTerminalScrollbackBytes
		copy(buf, buf[excess:])
		buf = buf[:maxTerminalScrollbackBytes]
	}
	a.sessionScrollback[sessionID] = buf
}

// extractLastOutputLine strips ANSI escape sequences and returns a compact single-line
// preview of the most recent non-empty output line so operators can tell background tasks apart.
func extractLastOutputLine(raw []byte) string {
	if len(raw) == 0 {
		return ""
	}
	// Only inspect the tail window for speed.
	if len(raw) > 4096 {
		raw = raw[len(raw)-4096:]
	}
	var clean strings.Builder
	clean.Grow(len(raw))
	for i := 0; i < len(raw); i++ {
		b := raw[i]
		if b == 0x1b && i+1 < len(raw) {
			next := raw[i+1]
			switch next {
			case '[': // CSI sequence: ESC [ ... final byte 0x40..0x7E
				i += 2
				for i < len(raw) && (raw[i] < 0x40 || raw[i] > 0x7e) {
					i++
				}
				continue
			case ']': // OSC sequence: ESC ] ... BEL or ST (ESC \)
				i += 2
				for i < len(raw) {
					if raw[i] == 0x07 {
						break
					}
					if raw[i] == 0x1b && i+1 < len(raw) && raw[i+1] == '\\' {
						i++
						break
					}
					i++
				}
				continue
			default:
				i++
				continue
			}
		}
		if b == '\r' || b == '\n' {
			clean.WriteByte('\n')
			continue
		}
		if b < 0x20 || b == 0x7f {
			continue
		}
		clean.WriteByte(b)
	}
	lines := strings.Split(clean.String(), "\n")
	for i := len(lines) - 1; i >= 0; i-- {
		line := strings.TrimSpace(lines[i])
		if line == "" {
			continue
		}
		if len(line) > 100 {
			return line[:100] + "..."
		}
		return line
	}
	return ""
}

// ListActiveTerminalSessions returns live metadata and latest output preview for all currently
// running backend terminal sessions so thin clients can inspect, re-attach, or kill persistent
// background sessions running on a Remote Daemon (F-49).
func (a *App) ListActiveTerminalSessions() []core.ActiveTerminalSessionSummary {
	a.mu.Lock()
	defer a.mu.Unlock()

	liveKinds := make(map[string]string, len(a.localSessions)+len(a.activeStreams)+len(a.rawTcpSessions)+len(a.serialSessions)+len(a.winrmSessions))
	for id := range a.localSessions {
		liveKinds[id] = "local"
	}
	for id := range a.activeStreams {
		liveKinds[id] = "ssh"
	}
	for id := range a.rawTcpSessions {
		liveKinds[id] = "rawtcp"
	}
	for id := range a.serialSessions {
		liveKinds[id] = "serial"
	}
	for id := range a.winrmSessions {
		liveKinds[id] = "winrm"
	}

	out := make([]core.ActiveTerminalSessionSummary, 0, len(liveKinds))
	for id, kind := range liveKinds {
		meta, hasMeta := a.sessionMeta[id]
		title := meta.Title
		hostID := meta.HostID
		if hostID == "" {
			hostID = a.sessionHostID[id]
		}
		startedAt := ""
		if hasMeta && !meta.StartedAt.IsZero() {
			startedAt = meta.StartedAt.Format(time.RFC3339)
		}
		if title == "" {
			switch kind {
			case "local":
				if loc, ok := a.localSessions[id]; ok && loc != nil {
					title = formatLocalShellTitle(loc.ShellType())
				} else {
					title = "Local Shell"
				}
			case "ssh":
				if req, ok := a.sessionRequests[id]; ok && req.Address != "" {
					title = fmt.Sprintf("%s@%s:%d", req.Username, req.Address, req.Port)
				} else {
					title = "SSH Session"
				}
			case "rawtcp":
				title = "Raw TCP Session"
			case "serial":
				title = "Serial Console"
			case "winrm":
				title = "WinRM Session"
			default:
				title = "Terminal Session"
			}
		}
		buf := a.sessionScrollback[id]
		out = append(out, core.ActiveTerminalSessionSummary{
			SessionID:     id,
			Kind:          kind,
			Title:         title,
			HostID:        hostID,
			StartedAt:     startedAt,
			BufferedBytes: len(buf),
			LastLine:      extractLastOutputLine(buf),
		})
	}

	sort.Slice(out, func(i, j int) bool {
		if out[i].StartedAt != out[j].StartedAt {
			return out[i].StartedAt < out[j].StartedAt
		}
		return out[i].SessionID < out[j].SessionID
	})
	return out
}

// GetTerminalScrollback returns the bounded recent output buffer (up to 256 KiB) for a live
// terminal session so a re-attaching thin client can replay output into xterm.js (F-49).
func (a *App) GetTerminalScrollback(sessionID string) string {
	a.mu.Lock()
	defer a.mu.Unlock()
	buf := a.sessionScrollback[strings.TrimSpace(sessionID)]
	if len(buf) == 0 {
		return ""
	}
	return string(buf)
}
