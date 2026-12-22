package vault

import (
	"errors"
	"fmt"
	"strings"
	"time"

	"doubleagent/backend/core"
)

func matchesEngScope(itemEngID, queryEngID string) bool {
	if queryEngID == "" {
		return true
	}
	return itemEngID == "" || itemEngID == queryEngID
}

// GetTopologySnapshot returns zones, modeled edges, persisted layout, port findings, and pivot routes
// scoped to engagementID (or all records when engagementID is empty) (F-37).
func (s *Store) GetTopologySnapshot(engagementID string) (core.TopologySnapshot, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.locked {
		return core.TopologySnapshot{}, core.ErrVaultLocked
	}
	engID := strings.TrimSpace(engagementID)

	zones := make([]core.TopologyZone, 0, len(s.payload.TopologyZones))
	for _, z := range s.payload.TopologyZones {
		if matchesEngScope(z.EngagementID, engID) {
			zones = append(zones, z)
		}
	}

	edges := make([]core.TopologyEdge, 0, len(s.payload.TopologyEdges))
	for _, e := range s.payload.TopologyEdges {
		if matchesEngScope(e.EngagementID, engID) {
			edges = append(edges, e)
		}
	}

	ports := make([]core.PortFinding, 0, len(s.payload.PortFindings))
	for _, pf := range s.payload.PortFindings {
		if matchesEngScope(pf.EngagementID, engID) {
			cp := pf
			if len(pf.ScriptResults) > 0 {
				cp.ScriptResults = make([]core.ScriptResult, len(pf.ScriptResults))
				copy(cp.ScriptResults, pf.ScriptResults)
			}
			ports = append(ports, cp)
		}
	}

	routes := make([]core.NetworkRoute, 0, len(s.payload.NetworkRoutes))
	for _, r := range s.payload.NetworkRoutes {
		if matchesEngScope(r.EngagementID, engID) {
			routes = append(routes, r)
		}
	}

	layout := core.TopologyLayout{
		ID:           topologyLayoutID(engID),
		EngagementID: engID,
		Positions:    map[string]core.TopologyNodePosition{},
	}
	for _, l := range s.payload.TopologyLayouts {
		if l.EngagementID == engID || (engID == "" && l.ID == layout.ID) {
			posCopy := make(map[string]core.TopologyNodePosition, len(l.Positions))
			for k, v := range l.Positions {
				posCopy[k] = v
			}
			layout = core.TopologyLayout{
				ID:           l.ID,
				EngagementID: l.EngagementID,
				Positions:    posCopy,
				UpdatedAt:    l.UpdatedAt,
			}
			break
		}
	}

	return core.TopologySnapshot{
		EngagementID: engID,
		Zones:        zones,
		Edges:        edges,
		Layout:       layout,
		PortFindings: ports,
		Routes:       routes,
	}, nil
}

func topologyLayoutID(engID string) string {
	if engID == "" {
		return "layout-global"
	}
	return "layout-" + engID
}

// SaveTopologyZone creates or updates a TopologyZone in the encrypted vault (F-37).
func (s *Store) SaveTopologyZone(zone core.TopologyZone) (core.TopologyZone, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.locked {
		return core.TopologyZone{}, core.ErrVaultLocked
	}
	norm, err := core.NormalizeTopologyZone(zone)
	if err != nil {
		return core.TopologyZone{}, err
	}
	if norm.ID == "" {
		norm.ID = fmt.Sprintf("zone-%d", time.Now().UnixNano())
	}

	idx := -1
	for i, existing := range s.payload.TopologyZones {
		if existing.ID == norm.ID {
			idx = i
			break
		}
	}
	if idx >= 0 {
		s.payload.TopologyZones[idx] = norm
	} else {
		s.payload.TopologyZones = append(s.payload.TopologyZones, norm)
	}
	if err := s.writeEncryptedLocked(s.masterKey, s.salt, s.kdf, s.payload); err != nil {
		return core.TopologyZone{}, err
	}
	return norm, nil
}

// DeleteTopologyZone removes a zone, clears ZoneID on member hosts, and deletes edges referencing the zone (F-37).
func (s *Store) DeleteTopologyZone(id string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.locked {
		return core.ErrVaultLocked
	}
	targetID := strings.TrimSpace(id)
	filtered := make([]core.TopologyZone, 0, len(s.payload.TopologyZones))
	for _, z := range s.payload.TopologyZones {
		if z.ID != targetID {
			filtered = append(filtered, z)
		}
	}
	s.payload.TopologyZones = filtered

	for i := range s.payload.Hosts {
		if s.payload.Hosts[i].ZoneID == targetID {
			s.payload.Hosts[i].ZoneID = ""
		}
	}

	filteredEdges := make([]core.TopologyEdge, 0, len(s.payload.TopologyEdges))
	for _, e := range s.payload.TopologyEdges {
		if e.SourceID != targetID && e.TargetID != targetID {
			filteredEdges = append(filteredEdges, e)
		}
	}
	s.payload.TopologyEdges = filteredEdges

	return s.writeEncryptedLocked(s.masterKey, s.salt, s.kdf, s.payload)
}

// SaveTopologyEdge creates or updates a modeled TopologyEdge in the encrypted vault (F-37).
func (s *Store) SaveTopologyEdge(edge core.TopologyEdge) (core.TopologyEdge, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.locked {
		return core.TopologyEdge{}, core.ErrVaultLocked
	}
	norm, err := core.NormalizeTopologyEdge(edge)
	if err != nil {
		return core.TopologyEdge{}, err
	}
	if norm.ID == "" {
		norm.ID = fmt.Sprintf("edge-%d", time.Now().UnixNano())
	}

	idx := -1
	for i, existing := range s.payload.TopologyEdges {
		if existing.ID == norm.ID {
			idx = i
			break
		}
	}
	if idx >= 0 {
		s.payload.TopologyEdges[idx] = norm
	} else {
		s.payload.TopologyEdges = append(s.payload.TopologyEdges, norm)
	}
	if err := s.writeEncryptedLocked(s.masterKey, s.salt, s.kdf, s.payload); err != nil {
		return core.TopologyEdge{}, err
	}
	return norm, nil
}

// DeleteTopologyEdge removes a modeled TopologyEdge by ID (F-37).
func (s *Store) DeleteTopologyEdge(id string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.locked {
		return core.ErrVaultLocked
	}
	targetID := strings.TrimSpace(id)
	filtered := make([]core.TopologyEdge, 0, len(s.payload.TopologyEdges))
	for _, e := range s.payload.TopologyEdges {
		if e.ID != targetID {
			filtered = append(filtered, e)
		}
	}
	s.payload.TopologyEdges = filtered
	return s.writeEncryptedLocked(s.masterKey, s.salt, s.kdf, s.payload)
}

// SaveTopologyLayout persists node/zone positions for an engagement (F-37).
func (s *Store) SaveTopologyLayout(layout core.TopologyLayout) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.locked {
		return core.ErrVaultLocked
	}
	engID := strings.TrimSpace(layout.EngagementID)
	layout.EngagementID = engID
	if strings.TrimSpace(layout.ID) == "" {
		layout.ID = topologyLayoutID(engID)
	}
	if layout.Positions == nil {
		layout.Positions = map[string]core.TopologyNodePosition{}
	}
	layout.UpdatedAt = time.Now().UTC().Format(time.RFC3339)

	idx := -1
	for i, existing := range s.payload.TopologyLayouts {
		if existing.ID == layout.ID || existing.EngagementID == engID {
			idx = i
			break
		}
	}
	if idx >= 0 {
		s.payload.TopologyLayouts[idx] = layout
	} else {
		s.payload.TopologyLayouts = append(s.payload.TopologyLayouts, layout)
	}
	return s.writeEncryptedLocked(s.masterKey, s.salt, s.kdf, s.payload)
}

// GenerateTopologyZonesFromScope creates missing TopologyZones from an engagement's ScopeRanges
// and assigns matching unzoned hosts to them by longest-prefix CIDR match (F-37).
func (s *Store) GenerateTopologyZonesFromScope(engagementID string) ([]core.TopologyZone, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.locked {
		return nil, core.ErrVaultLocked
	}
	engID := strings.TrimSpace(engagementID)
	if engID == "" {
		return nil, errors.New("engagementId is required to generate zones from scope")
	}

	var targetEng *core.Engagement
	for i := range s.payload.Engagements {
		if s.payload.Engagements[i].ID == engID {
			targetEng = &s.payload.Engagements[i]
			break
		}
	}
	if targetEng == nil {
		return nil, fmt.Errorf("engagement %q not found", engID)
	}

	var existing []core.TopologyZone
	for _, z := range s.payload.TopologyZones {
		if z.EngagementID == engID || z.EngagementID == "" {
			existing = append(existing, z)
		}
	}

	created := core.GenerateZonesFromScopeRanges(*targetEng, existing)
	if len(created) > 0 {
		s.payload.TopologyZones = append(s.payload.TopologyZones, created...)
	}

	allZones := append(existing, created...)
	for i := range s.payload.Hosts {
		h := &s.payload.Hosts[i]
		if h.EngagementID != engID && h.EngagementID != "" {
			continue
		}
		if h.ZoneID != "" {
			continue
		}
		if matched := core.MatchIPToZone(h.Address, allZones); matched != "" {
			h.ZoneID = matched
		}
	}

	if err := s.writeEncryptedLocked(s.masterKey, s.salt, s.kdf, s.payload); err != nil {
		return nil, err
	}
	return created, nil
}

// ListPortFindings returns structured PortFindings filtered by engagementID and/or hostID (F-37, F-39).
func (s *Store) ListPortFindings(engagementID, hostID string) ([]core.PortFinding, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.locked {
		return nil, core.ErrVaultLocked
	}
	engID := strings.TrimSpace(engagementID)
	hID := strings.TrimSpace(hostID)
	res := make([]core.PortFinding, 0)
	for _, pf := range s.payload.PortFindings {
		if !matchesEngScope(pf.EngagementID, engID) {
			continue
		}
		if hID != "" && pf.HostID != hID {
			continue
		}
		res = append(res, pf)
	}
	return res, nil
}

// SavePortFinding creates or updates a structured PortFinding in the encrypted vault (F-37, F-39).
func (s *Store) SavePortFinding(pf core.PortFinding) (core.PortFinding, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.locked {
		return core.PortFinding{}, core.ErrVaultLocked
	}
	norm, err := core.NormalizePortFinding(pf)
	if err != nil {
		return core.PortFinding{}, err
	}

	idx := -1
	for i, existing := range s.payload.PortFindings {
		if existing.ID == norm.ID || (existing.HostID == norm.HostID && existing.Port == norm.Port && existing.Protocol == norm.Protocol) {
			idx = i
			break
		}
	}
	if idx >= 0 {
		norm.ID = s.payload.PortFindings[idx].ID
		if len(norm.ScriptResults) == 0 && len(s.payload.PortFindings[idx].ScriptResults) > 0 {
			norm.ScriptResults = s.payload.PortFindings[idx].ScriptResults
		}
		s.payload.PortFindings[idx] = norm
	} else {
		s.payload.PortFindings = append(s.payload.PortFindings, norm)
	}
	if err := s.writeEncryptedLocked(s.masterKey, s.salt, s.kdf, s.payload); err != nil {
		return core.PortFinding{}, err
	}
	return norm, nil
}

// DeletePortFinding removes a PortFinding by ID from the encrypted vault (F-37).
func (s *Store) DeletePortFinding(id string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.locked {
		return core.ErrVaultLocked
	}
	targetID := strings.TrimSpace(id)
	filtered := make([]core.PortFinding, 0, len(s.payload.PortFindings))
	for _, pf := range s.payload.PortFindings {
		if pf.ID != targetID {
			filtered = append(filtered, pf)
		}
	}
	s.payload.PortFindings = filtered
	return s.writeEncryptedLocked(s.masterKey, s.salt, s.kdf, s.payload)
}

// SaveTopologyHost normalizes F-37 topology fields, upserts the host in the vault, and returns its HostSummary.
func (s *Store) SaveTopologyHost(host core.HostRecord) (core.HostSummary, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.locked {
		return core.HostSummary{}, core.ErrVaultLocked
	}
	norm := core.NormalizeHostTopologyFields(host)
	if norm.Label == "" || norm.Address == "" {
		return core.HostSummary{}, errors.New("host label and address are required")
	}
	if norm.ID == "" {
		norm.ID = fmt.Sprintf("host-topo-%d", time.Now().UnixNano())
	}

	idx := -1
	for i, existing := range s.payload.Hosts {
		if existing.ID == norm.ID {
			idx = i
			break
		}
	}
	if idx >= 0 {
		// Preserve secret/connection fields not supplied by topology editor
		prev := s.payload.Hosts[idx]
		if norm.IdentityID == "" {
			norm.IdentityID = prev.IdentityID
		}
		if norm.GroupID == "" {
			norm.GroupID = prev.GroupID
		}
		if norm.ProxyProfileID == "" {
			norm.ProxyProfileID = prev.ProxyProfileID
		}
		if norm.ProxyCommand == "" {
			norm.ProxyCommand = prev.ProxyCommand
		}
		if len(norm.JumpChain) == 0 && len(prev.JumpChain) > 0 {
			norm.JumpChain = prev.JumpChain
		}
		if len(norm.ForwardRuleIDs) == 0 && len(prev.ForwardRuleIDs) > 0 {
			norm.ForwardRuleIDs = prev.ForwardRuleIDs
		}
		if norm.SessionLogging == nil {
			norm.SessionLogging = prev.SessionLogging
		}
		if norm.InitialDir == "" {
			norm.InitialDir = prev.InitialDir
		}
		if norm.Color == "" {
			norm.Color = prev.Color
		}
		if norm.EngagementID == "" {
			norm.EngagementID = prev.EngagementID
		}
		if !norm.Favorite && prev.Favorite {
			norm.Favorite = true
		}
		s.payload.Hosts[idx] = norm
	} else {
		s.payload.Hosts = append(s.payload.Hosts, norm)
	}

	if err := s.writeEncryptedLocked(s.masterKey, s.salt, s.kdf, s.payload); err != nil {
		return core.HostSummary{}, err
	}

	summary := core.BuildVaultSummary(s.payload)
	for _, hs := range summary.Hosts {
		if hs.ID == norm.ID {
			return hs, nil
		}
	}
	return core.HostSummary{}, errors.New("saved host not found in summary")
}
