package main

import (
	"context"
	"errors"
	"fmt"
	"os"
	"sort"
	"strings"
	"time"

	"doubleagent/backend/core"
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

// GetGlobalOpsOverview aggregates all running listeners, file servers, and pivots on the active backend
// (Local Workstation or attached Remote Daemon) (F-37, F-49).
func (a *App) GetGlobalOpsOverview() core.GlobalOpsOverview {
	a.mu.Lock()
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
	a.mu.Unlock()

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
		ActiveMode: "local",
		Local: core.OpsHostSnapshot{
			Origin:      "local",
			Label:       "Local Workstation",
			Hostname:    localHostname,
			IP:          localPrimaryIP,
			Active:      true,
			Listeners:   localListeners,
			FileServers: localServers,
			Pivots:      localPivots,
		},
		Agents: []core.OpsHostSnapshot{},
	}
}

// StopOpsEndpoint stops a running listener, file server, pivot, or SSH tunnel on the active backend (F-37).
func (a *App) StopOpsEndpoint(_ string, sourceType string, id string) error {
	sourceType = strings.ToLower(strings.TrimSpace(sourceType))

	if sourceType == "ssh-tunnel" {
		return a.StopForwardTunnel(id)
	}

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
			return errors.New("managed listener not found")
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
			return errors.New("file staging server not found")
		}
		ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		err := srv.Stop(ctx)
		a.emit(a.ctx, "transfer:servers-updated", true)
		a.emit(a.ctx, "ops:overview-updated", true)
		return err

	case "pivot":
		if a.pivotMgr == nil {
			return errors.New("pivot manager unavailable")
		}
		err := a.pivotMgr.Stop(id)
		a.emit(a.ctx, "ops:overview-updated", true)
		return err

	default:
		return fmt.Errorf("unsupported ops endpoint type %q", sourceType)
	}
}
