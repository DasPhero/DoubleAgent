package main

import (
	"errors"

	"doubleagent/backend/core"
)

type topologyStore interface {
	GetTopologySnapshot(engagementID string) (core.TopologySnapshot, error)
	SaveTopologyZone(zone core.TopologyZone) (core.TopologyZone, error)
	DeleteTopologyZone(id string) error
	SaveTopologyEdge(edge core.TopologyEdge) (core.TopologyEdge, error)
	DeleteTopologyEdge(id string) error
	SaveTopologyLayout(layout core.TopologyLayout) error
	GenerateTopologyZonesFromScope(engagementID string) ([]core.TopologyZone, error)
	SavePortFinding(pf core.PortFinding) (core.PortFinding, error)
	DeletePortFinding(id string) error
	SaveTopologyHost(host core.HostRecord) (core.HostSummary, error)
}

func (a *App) getTopologyStore() (topologyStore, error) {
	if a.vaultStore == nil {
		return nil, errors.New("vault store unavailable")
	}
	if a.vaultStore.IsLocked() {
		return nil, core.ErrVaultLocked
	}
	a.vaultStore.Touch()
	st, ok := a.vaultStore.(topologyStore)
	if !ok {
		return nil, errors.New("vault store does not support topology modeling")
	}
	return st, nil
}

func (a *App) emitTopologyUpdated(action string, engagementID string) {
	if a.vaultStore != nil {
		if payload, err := a.vaultStore.GetPayload(); err == nil {
			a.emit(a.ctx, "vault:updated", core.BuildVaultSummary(payload))
		}
	}
	a.emit(a.ctx, "topology:updated", map[string]any{
		"action":       action,
		"engagementId": engagementID,
	})
}

// GetTopologySnapshot returns zones, modeled edges, layout, port findings, and pivot routes (F-37, F-49).
func (a *App) GetTopologySnapshot(engagementID string) (core.TopologySnapshot, error) {
	st, err := a.getTopologyStore()
	if err != nil {
		return core.TopologySnapshot{}, err
	}
	return st.GetTopologySnapshot(engagementID)
}

// SaveTopologyZone creates or updates a TopologyZone in the encrypted vault (F-37, F-49).
func (a *App) SaveTopologyZone(zone core.TopologyZone) (core.TopologyZone, error) {
	st, err := a.getTopologyStore()
	if err != nil {
		return core.TopologyZone{}, err
	}
	saved, err := st.SaveTopologyZone(zone)
	if err != nil {
		return core.TopologyZone{}, err
	}
	a.emitTopologyUpdated("zone:saved", saved.EngagementID)
	return saved, nil
}

// DeleteTopologyZone removes a TopologyZone and cleans up host ZoneID and referencing edges (F-37, F-49).
func (a *App) DeleteTopologyZone(id string) error {
	st, err := a.getTopologyStore()
	if err != nil {
		return err
	}
	if err := st.DeleteTopologyZone(id); err != nil {
		return err
	}
	a.emitTopologyUpdated("zone:deleted", "")
	return nil
}

// SaveTopologyEdge creates or updates a modeled TopologyEdge in the encrypted vault (F-37, F-49).
func (a *App) SaveTopologyEdge(edge core.TopologyEdge) (core.TopologyEdge, error) {
	st, err := a.getTopologyStore()
	if err != nil {
		return core.TopologyEdge{}, err
	}
	saved, err := st.SaveTopologyEdge(edge)
	if err != nil {
		return core.TopologyEdge{}, err
	}
	a.emitTopologyUpdated("edge:saved", saved.EngagementID)
	return saved, nil
}

// DeleteTopologyEdge removes a modeled TopologyEdge from the encrypted vault (F-37, F-49).
func (a *App) DeleteTopologyEdge(id string) error {
	st, err := a.getTopologyStore()
	if err != nil {
		return err
	}
	if err := st.DeleteTopologyEdge(id); err != nil {
		return err
	}
	a.emitTopologyUpdated("edge:deleted", "")
	return nil
}

// SaveTopologyLayout persists node/zone positions for an engagement (F-37, F-49).
func (a *App) SaveTopologyLayout(layout core.TopologyLayout) error {
	st, err := a.getTopologyStore()
	if err != nil {
		return err
	}
	if err := st.SaveTopologyLayout(layout); err != nil {
		return err
	}
	a.emit(a.ctx, "topology:updated", map[string]any{
		"action":       "layout:saved",
		"engagementId": layout.EngagementID,
	})
	return nil
}

// GenerateTopologyZonesFromScope generates missing zones from Engagement.ScopeRanges and assigns matching hosts (F-37, F-49).
func (a *App) GenerateTopologyZonesFromScope(engagementID string) ([]core.TopologyZone, error) {
	st, err := a.getTopologyStore()
	if err != nil {
		return nil, err
	}
	created, err := st.GenerateTopologyZonesFromScope(engagementID)
	if err != nil {
		return nil, err
	}
	a.emitTopologyUpdated("zones:generated", engagementID)
	return created, nil
}

// SavePortFinding creates or updates a structured PortFinding record (F-37, F-39, F-49).
func (a *App) SavePortFinding(pf core.PortFinding) (core.PortFinding, error) {
	st, err := a.getTopologyStore()
	if err != nil {
		return core.PortFinding{}, err
	}
	saved, err := st.SavePortFinding(pf)
	if err != nil {
		return core.PortFinding{}, err
	}
	a.emitTopologyUpdated("port:saved", saved.EngagementID)
	return saved, nil
}

// DeletePortFinding removes a structured PortFinding record by ID (F-37, F-49).
func (a *App) DeletePortFinding(id string) error {
	st, err := a.getTopologyStore()
	if err != nil {
		return err
	}
	if err := st.DeletePortFinding(id); err != nil {
		return err
	}
	a.emitTopologyUpdated("port:deleted", "")
	return nil
}

// SaveTopologyHost normalizes F-37 topology fields, saves the host, and returns its non-secret HostSummary (F-37, F-49).
func (a *App) SaveTopologyHost(host core.HostRecord) (core.HostSummary, error) {
	st, err := a.getTopologyStore()
	if err != nil {
		return core.HostSummary{}, err
	}
	hs, err := st.SaveTopologyHost(host)
	if err != nil {
		return core.HostSummary{}, err
	}
	a.emitTopologyUpdated("host:saved", hs.EngagementID)
	return hs, nil
}

// ExportTopologyMermaid exports the current engagement's topology as a sanitized Mermaid flowchart LR diagram (F-37, F-49).
func (a *App) ExportTopologyMermaid(engagementID string) (string, error) {
	st, err := a.getTopologyStore()
	if err != nil {
		return "", err
	}
	snap, err := st.GetTopologySnapshot(engagementID)
	if err != nil {
		return "", err
	}
	payload, err := a.vaultStore.GetPayload()
	if err != nil {
		return "", err
	}
	summary := core.BuildVaultSummary(payload)
	hosts := make([]core.HostSummary, 0, len(summary.Hosts))
	for _, h := range summary.Hosts {
		if engagementID == "" || h.EngagementID == "" || h.EngagementID == engagementID {
			hosts = append(hosts, h)
		}
	}
	return core.ExportTopologyMermaid(hosts, snap.Zones, snap.Edges, snap.PortFindings), nil
}
