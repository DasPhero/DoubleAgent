package main

import (
	"context"
	"errors"
	"fmt"
	"net"
	"os"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"

	"doubleagent/backend/core"
	"doubleagent/backend/remoteagent"
)

func (a *App) listLocalManagedListenersLocked() []core.ManagedListenerInfo {
	list := make([]core.ManagedListenerInfo, 0, len(a.managedListeners))
	for _, inst := range a.managedListeners {
		if inst == nil {
			continue
		}
		var activeSessions []core.RawTcpSessionStats
		for _, sess := range inst.sessions {
			if sess != nil {
				activeSessions = append(activeSessions, sess.Stats())
			}
		}
		state := "listening"
		if len(activeSessions) > 0 {
			state = "active"
		}
		list = append(list, core.ManagedListenerInfo{
			ID:             inst.id,
			ProfileID:      inst.profileID,
			Name:           inst.name,
			Kind:           inst.kind,
			Tool:           inst.tool,
			BindAddress:    inst.bindAddress,
			BindPort:       inst.port,
			Status:         state,
			StartedAt:      inst.startedAt.UTC().Format(time.RFC3339),
			CatchCount:     inst.catchCount,
			ActiveSessions: activeSessions,
			CommandPreview: inst.commandPreview,
			OpsecWarnings:  core.AnalyzeListenerOpsec(inst.kind, inst.bindAddress, inst.port),
		})
	}
	sort.Slice(list, func(i, j int) bool {
		return list[i].BindPort < list[j].BindPort
	})
	return list
}

func (a *App) listLocalFileServersLocked() []core.FileTransferServerInfo {
	list := make([]core.FileTransferServerInfo, 0, len(a.fileServers))
	for _, srv := range a.fileServers {
		if srv != nil {
			list = append(list, srv.Info())
		}
	}
	sort.Slice(list, func(i, j int) bool {
		return list[i].Port < list[j].Port
	})
	return list
}

// GetGlobalOpsOverview aggregates ALL running listeners, file servers, and pivots across BOTH the
// Local Workstation and EVERY attached Remote Companion Agent (F-37, F-46).
func (a *App) GetGlobalOpsOverview() core.GlobalOpsOverview {
	a.mu.Lock()
	activeMode := "local"
	activeSID := a.activeExecAgentID
	if activeSID != "" && a.remoteAgents[activeSID] != nil {
		activeMode = "agent"
	}

	localListeners := a.listLocalManagedListenersLocked()
	localServers := a.listLocalFileServersLocked()
	var localPivots []core.PivotInstanceInfo
	if a.pivotMgr != nil {
		for _, p := range a.pivotMgr.List() {
			if p.Status == "running" {
				localPivots = append(localPivots, p)
			}
		}
	}
	if localPivots == nil {
		localPivots = []core.PivotInstanceInfo{}
	}

	type agentRef struct {
		sid    string
		client *remoteagent.Client
		info   core.RemoteAgentInfo
	}
	agents := make([]agentRef, 0, len(a.remoteAgents))
	for sid, client := range a.remoteAgents {
		if client == nil {
			continue
		}
		info := a.remoteAgentInfos[sid]
		info.Active = sid == activeSID
		agents = append(agents, agentRef{sid: sid, client: client, info: info})
	}
	a.mu.Unlock()

	sort.Slice(agents, func(i, j int) bool {
		return agents[i].info.ConnectedAt < agents[j].info.ConnectedAt
	})

	agentSnapshots := make([]core.OpsHostSnapshot, len(agents))
	var wg sync.WaitGroup
	for idx, ref := range agents {
		wg.Add(1)
		go func(i int, r agentRef) {
			defer wg.Done()
			ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
			defer cancel()

			label := r.info.Hostname
			if label == "" {
				label = r.info.Label
			}
			if label == "" {
				label = r.sid
			}

			snap := core.OpsHostSnapshot{
				Origin:      "agent",
				SessionID:   r.sid,
				Label:       label,
				Hostname:    r.info.Hostname,
				IP:          r.info.PrimaryIP,
				Active:      r.info.Active,
				Listeners:   []core.ManagedListenerInfo{},
				FileServers: []core.FileTransferServerInfo{},
				Pivots:      []core.PivotInstanceInfo{},
			}

			if list, err := r.client.ListListeners(ctx); err == nil && list != nil {
				snap.Listeners = list
			}
			if list, err := r.client.ListFileServers(ctx); err == nil && list != nil {
				snap.FileServers = list
			}
			if list, err := r.client.ListPivots(ctx); err == nil {
				for _, p := range list {
					if p.Status == "running" {
						snap.Pivots = append(snap.Pivots, p)
					}
				}
			}
			agentSnapshots[i] = snap
		}(idx, ref)
	}
	wg.Wait()

	localHostname := "Local Workstation"
	if hn, err := os.Hostname(); err == nil && strings.TrimSpace(hn) != "" {
		localHostname = strings.TrimSpace(hn)
	}
	localPrimaryIP := "127.0.0.1"
	if ifaces := core.ListLocalIPv4Interfaces(); len(ifaces) > 0 {
		chosen := ifaces[0].IP
		for _, iface := range ifaces {
			if iface.IsVPN && iface.IP != "" {
				chosen = iface.IP
				break
			}
			if chosen == "127.0.0.1" && iface.IP != "" && iface.IP != "127.0.0.1" {
				chosen = iface.IP
			}
		}
		if chosen != "" {
			localPrimaryIP = chosen
		}
	}

	return core.GlobalOpsOverview{
		ActiveMode:      activeMode,
		ActiveSessionID: activeSID,
		Local: core.OpsHostSnapshot{
			Origin:      "local",
			Label:       "Local Workstation",
			Hostname:    localHostname,
			IP:          localPrimaryIP,
			Active:      activeMode == "local",
			Listeners:   localListeners,
			FileServers: localServers,
			Pivots:      localPivots,
		},
		Agents: agentSnapshots,
	}
}

// StopOpsEndpoint stops a running listener, file server, pivot, or SSH tunnel on a specific host
// (originSessionID == "" for Local Workstation, or an attached remote agent sessionID),
// regardless of which execution context is currently selected in the top bar.
func (a *App) StopOpsEndpoint(originSessionID string, sourceType string, id string) error {
	originSessionID = strings.TrimSpace(originSessionID)
	sourceType = strings.ToLower(strings.TrimSpace(sourceType))

	if sourceType == "ssh-tunnel" {
		return a.StopForwardTunnel(id)
	}

	if originSessionID != "" {
		a.mu.Lock()
		client := a.remoteAgents[originSessionID]
		a.mu.Unlock()
		if client == nil {
			return fmt.Errorf("remote agent session %q is not attached", originSessionID)
		}
		ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()

		switch sourceType {
		case "shell-listener":
			err := client.StopListener(ctx, id)
			a.emit(a.ctx, "listeners:updated", true)
			a.emit(a.ctx, "ops:overview-updated", true)
			return err
		case "transfer-server":
			err := client.StopFileServer(ctx, id)
			a.emit(a.ctx, "transfer:servers-updated", true)
			a.emit(a.ctx, "ops:overview-updated", true)
			return err
		case "pivot":
			err := client.StopPivot(ctx, id)
			a.emit(a.ctx, "ops:overview-updated", true)
			return err
		default:
			return fmt.Errorf("unsupported ops endpoint type %q", sourceType)
		}
	}

	// Local Workstation stop path (never hijacked by activeExecAgentID)
	switch sourceType {
	case "shell-listener":
		a.mu.Lock()
		inst, ok := a.managedListeners[id]
		if ok {
			delete(a.managedListeners, id)
			if inst.rawListener != nil {
				delete(a.rawTcpListeners, inst.rawListener.ID())
				_ = inst.rawListener.Close()
			}
		}
		a.mu.Unlock()
		if !ok {
			return errors.New("local managed listener not found")
		}
		a.emit(a.ctx, "listeners:updated", true)
		a.emit(a.ctx, "ops:overview-updated", true)
		return nil

	case "transfer-server":
		a.mu.Lock()
		srv, ok := a.fileServers[id]
		delete(a.fileServers, id)
		a.mu.Unlock()
		if !ok || srv == nil {
			return errors.New("local file staging server not found")
		}
		ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		err := srv.Stop(ctx)
		a.emit(a.ctx, "transfer:servers-updated", true)
		a.emit(a.ctx, "ops:overview-updated", true)
		return err

	case "pivot":
		if a.pivotMgr == nil {
			return errors.New("local pivot manager unavailable")
		}
		err := a.pivotMgr.Stop(id)
		a.emit(a.ctx, "ops:overview-updated", true)
		return err

	default:
		return fmt.Errorf("unsupported ops endpoint type %q", sourceType)
	}
}

// --- Privileged Port (<1024) Elevation on Remote Companion Agent (F-46) ---

func isPermissionDeniedBindErr(err error) bool {
	if err == nil {
		return false
	}
	lower := strings.ToLower(err.Error())
	return strings.Contains(lower, "permission denied") || strings.Contains(lower, "eacces")
}

// resolveElevationPasswords collects candidate sudo passwords strictly inside Go memory (Golden Rule 2):
// explicit user input -> cached session password -> Vault Host Identity password -> matching Vault Credential.
func (a *App) resolveElevationPasswords(agentSessionID string, explicitSudoPassword string) []string {
	seen := make(map[string]struct{})
	out := make([]string, 0, 4)
	add := func(pw string) {
		if pw == "" {
			return
		}
		if _, dup := seen[pw]; dup {
			return
		}
		seen[pw] = struct{}{}
		out = append(out, pw)
	}

	add(explicitSudoPassword)

	a.mu.Lock()
	cachedPW := a.sessionPasswords[agentSessionID]
	req := a.sessionRequests[agentSessionID]
	hostID := a.sessionHostID[agentSessionID]
	a.mu.Unlock()

	add(cachedPW)
	add(req.Password)

	if a.vaultStore != nil && !a.vaultStore.IsLocked() {
		if payload, err := a.vaultStore.GetPayload(); err == nil {
			var targetIdentityID string
			if hostID != "" {
				for _, h := range payload.Hosts {
					if h.ID == hostID {
						targetIdentityID = h.IdentityID
						break
					}
				}
			}
			// 1. Saved host's linked identity password
			if targetIdentityID != "" {
				for _, id := range payload.Identities {
					if id.ID == targetIdentityID && id.Password != "" {
						add(id.Password)
					}
				}
			}
			// 2. Any Vault identity matching the SSH session username
			if req.Username != "" {
				for _, id := range payload.Identities {
					if strings.EqualFold(id.Username, req.Username) && id.Password != "" {
						add(id.Password)
					}
				}
			}
			// 3. Any Vault credential associated with the host (preferring matching username)
			if hostID != "" {
				for _, cred := range payload.Credentials {
					if cred.HostID == hostID && cred.Secret != "" {
						if req.Username == "" || strings.EqualFold(cred.Username, req.Username) {
							add(cred.Secret)
						}
					}
				}
				for _, cred := range payload.Credentials {
					if cred.HostID == hostID && cred.Secret != "" {
						add(cred.Secret)
					}
				}
			}
		}
	}

	return out
}

// elevateRemoteBind binds a privileged TCP port (<1024) on the remote Linux agent host via a short-lived
// sudo invocation of `doubleagent-agent --bind-fd` and hands the FD to the running non-root agent over SCM_RIGHTS.
// Tries passwordless `sudo -n` first, then cached/Vault passwords, and returns ELEVATION_PASSWORD_REQUIRED if none work.
func (a *App) elevateRemoteBind(
	ctx context.Context,
	agentSessionID string,
	agentInfo *core.RemoteAgentInfo,
	client *remoteagent.Client,
	bindAddr string,
	port uint16,
	explicitSudoPassword string,
) (string, error) {
	runner, ok := a.transport.(core.SshBinaryRunner)
	if !ok {
		return "", errors.New("ssh transport does not support non-PTY sudo elevation")
	}

	hostLabel := "remote host"
	if agentInfo != nil {
		if agentInfo.Hostname != "" {
			hostLabel = agentInfo.Hostname
		} else if agentInfo.Label != "" {
			hostLabel = agentInfo.Label
		}
	}

	if strings.TrimSpace(bindAddr) == "" {
		bindAddr = "0.0.0.0"
	}
	targetAddr := net.JoinHostPort(bindAddr, strconv.Itoa(int(port)))

	tryHelper := func(usePassword bool, pw string) (string, string, error) {
		prep, err := client.PrepareElevatedBind(ctx)
		if err != nil {
			return "", "", fmt.Errorf("prepare elevated bind socket: %w", err)
		}
		helperCmd := fmt.Sprintf(
			`"$HOME/.doubleagent/doubleagent-agent" --bind-fd %s --addr %s`,
			shellSingleQuote(prep.SockPath),
			shellSingleQuote(targetAddr),
		)

		var cmd string
		var stdinBytes []byte
		if !usePassword {
			cmd = "sudo -n -- sh -c " + shellSingleQuote(helperCmd)
		} else {
			cmd = "sudo -S -k -p '' -- sh -c " + shellSingleQuote(helperCmd)
			stdinBytes = []byte(pw + "\n")
		}

		execCtx, cancel := context.WithTimeout(ctx, 12*time.Second)
		defer cancel()
		_, errOut, exitCode, execErr := runner.ExecRaw(execCtx, agentSessionID, cmd, stdinBytes, 8192)
		stderrText := strings.TrimSpace(string(errOut))
		if execErr == nil && exitCode == 0 {
			return prep.BindToken, "", nil
		}
		return "", stderrText, fmt.Errorf("sudo exit %d: %s", exitCode, stderrText)
	}

	// Attempt 1: passwordless sudo (-n), works immediately with SSH-key-only auth + NOPASSWD.
	if explicitSudoPassword == "" {
		if token, _, err := tryHelper(false, ""); err == nil {
			return token, nil
		}
	}

	// Attempt 2: explicit password, cached session password, or Vault Host/Identity/Credential passwords.
	candidates := a.resolveElevationPasswords(agentSessionID, explicitSudoPassword)
	var lastStderr string
	for _, pw := range candidates {
		token, stderrText, err := tryHelper(true, pw)
		if err == nil {
			// Cache verified sudo password in Go RAM for this SSH session (never persisted to disk/frontend).
			a.mu.Lock()
			if a.sessionPasswords == nil {
				a.sessionPasswords = make(map[string]string)
			}
			a.sessionPasswords[agentSessionID] = pw
			a.mu.Unlock()
			return token, nil
		}
		lastStderr = stderrText
		// If the port itself is already in use (EADDRINUSE), don't prompt for another sudo password.
		if strings.Contains(strings.ToLower(stderrText), "address already in use") {
			return "", fmt.Errorf("port %d on %s is already in use (%s)", port, hostLabel, stderrText)
		}
	}

	// Neither NOPASSWD nor any Vault/session password worked.
	if explicitSudoPassword == "" {
		return "", fmt.Errorf(
			"%s Binding privileged port %d on %s requires root/sudo privileges (no working NOPASSWD or Vault password found). Enter sudo password to elevate.",
			core.ElevationPasswordRequiredPrefix,
			port,
			hostLabel,
		)
	}
	if lastStderr != "" {
		return "", fmt.Errorf("sudo elevation failed on %s: %s", hostLabel, lastStderr)
	}
	return "", fmt.Errorf("sudo elevation failed on %s for port %d", hostLabel, port)
}

// StartManagedListenerWithSudo retries starting a remote privileged-port listener using a user-supplied sudo password (F-32, F-46).
func (a *App) StartManagedListenerWithSudo(profile core.ListenerProfile, sudoPassword string) (*core.ManagedListenerInfo, error) {
	client, info := a.getActiveRemoteAgent()
	if client == nil || info == nil {
		return a.StartManagedListener(profile)
	}
	baseCtx := a.ctx
	if baseCtx == nil {
		baseCtx = context.Background()
	}
	callCtx, cancel := context.WithTimeout(baseCtx, 25*time.Second)
	defer cancel()

	bindAddr := strings.TrimSpace(profile.BindAddress)
	if bindAddr == "" {
		bindAddr = "0.0.0.0"
	}
	token, err := a.elevateRemoteBind(callCtx, info.SessionID, info, client, bindAddr, profile.BindPort, sudoPassword)
	if err != nil {
		return nil, err
	}
	res, err := client.StartListenerWithBindToken(callCtx, profile, token)
	if err == nil {
		a.emit(a.ctx, "listeners:updated", true)
		a.emit(a.ctx, "ops:overview-updated", true)
	}
	return res, err
}

// StartFileTransferServerWithSudo retries starting a remote privileged-port HTTP staging server using a user-supplied sudo password (F-31, F-46).
func (a *App) StartFileTransferServerWithSudo(cfg core.FileTransferServerConfig, sudoPassword string) (*core.FileTransferServerInfo, error) {
	client, info := a.getActiveRemoteAgent()
	if client == nil || info == nil {
		return a.StartFileTransferServer(cfg)
	}
	baseCtx := a.ctx
	if baseCtx == nil {
		baseCtx = context.Background()
	}
	callCtx, cancel := context.WithTimeout(baseCtx, 25*time.Second)
	defer cancel()

	bindAddr := strings.TrimSpace(cfg.BindAddress)
	if bindAddr == "" {
		bindAddr = "0.0.0.0"
	}
	token, err := a.elevateRemoteBind(callCtx, info.SessionID, info, client, bindAddr, cfg.Port, sudoPassword)
	if err != nil {
		return nil, err
	}
	res, err := client.StartFileServerWithBindToken(callCtx, cfg, token)
	if err == nil {
		a.emit(a.ctx, "transfer:servers-updated", true)
		a.emit(a.ctx, "ops:overview-updated", true)
	}
	return res, err
}
