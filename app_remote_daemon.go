package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"path"
	"path/filepath"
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

// StartRemoteDaemonTunnel opens a built-in Forward (Remote->Local), Reverse (Local->Remote),
// or SOCKS5 (Local->Remote Exit) tunnel over the active Remote Daemon link (F-49).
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

// DownloadRemoteDaemonFile pulls a file from the attached remote daemon host and saves it
// locally via the native workstation Save File dialog (F-49).
func (a *App) DownloadRemoteDaemonFile(remotePath string) (string, error) {
	remotePath = strings.TrimSpace(remotePath)
	if remotePath == "" {
		return "", errors.New("remote file path is required")
	}
	a.remoteDaemonMu.Lock()
	client := a.remoteDaemonClient
	a.remoteDaemonMu.Unlock()
	if client == nil {
		return "", errors.New("not attached to a remote daemon")
	}
	if a.ctx == nil {
		return "", errors.New("application context not initialized")
	}
	defaultName := path.Base(strings.ReplaceAll(remotePath, "\\", "/"))
	localDest, err := a.getUIHost().SaveFileDialog(a.ctx, "Download File from Remote Daemon", defaultName, []UIFileFilter{
		{DisplayName: "All Files (*.*)", Pattern: "*.*"},
	})
	if err != nil {
		return "", err
	}
	localDest = strings.TrimSpace(localDest)
	if localDest == "" {
		return "", nil
	}
	ctx, cancel := context.WithTimeout(a.ctx, 2*time.Minute)
	defer cancel()
	if _, err := client.DownloadFile(ctx, remotePath, localDest); err != nil {
		return "", err
	}
	return localDest, nil
}

// UploadLocalFileToRemoteDaemon opens a native local file picker on the workstation and
// streams the chosen file directly onto the attached remote daemon host (F-49).
func (a *App) UploadLocalFileToRemoteDaemon(remoteDestDir string) (string, error) {
	a.remoteDaemonMu.Lock()
	client := a.remoteDaemonClient
	info := a.remoteDaemonInfo
	a.remoteDaemonMu.Unlock()
	if client == nil || info == nil {
		return "", errors.New("not attached to a remote daemon")
	}
	if a.ctx == nil {
		return "", errors.New("application context not initialized")
	}
	localSrc, err := a.getUIHost().OpenFileDialog(a.ctx, "Upload Local File to Remote Daemon", nil)
	if err != nil {
		return "", err
	}
	localSrc = strings.TrimSpace(localSrc)
	if localSrc == "" {
		return "", nil
	}
	destDir := strings.TrimSpace(remoteDestDir)
	if destDir == "" {
		destDir = path.Join(info.HomeDir, ".doubleagent", "staging")
	}
	remoteDest := path.Join(destDir, filepath.Base(localSrc))

	ctx, cancel := context.WithTimeout(a.ctx, 2*time.Minute)
	defer cancel()
	return client.UploadFile(ctx, localSrc, remoteDest)
}
