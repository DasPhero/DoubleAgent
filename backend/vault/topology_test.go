package vault

import (
	"context"
	"path/filepath"
	"testing"

	"doubleagent/backend/core"
)

func TestVault_TopologyCRUDScopeExportImportAndMerge_F37(t *testing.T) {
	store := NewStore(StoreOptions{
		FilePath: filepath.Join(t.TempDir(), "test.vault"),
	})
	if err := store.Initialize(context.Background(), "strong-test-passphrase"); err != nil {
		t.Fatalf("Initialize failed: %v", err)
	}

	eng := core.Engagement{
		ID:            "eng-topo",
		Name:          "Corp AD + DMZ",
		DefaultDomain: "corp.local",
		ScopeRanges: []core.TargetRange{
			{ID: "r-dmz", Label: "DMZ", CIDR: "10.10.10.0/24"},
			{ID: "r-ad", Label: "Internal AD", CIDR: "172.16.20.0/24"},
			{ID: "r-oos", Label: "Excluded", CIDR: "172.16.99.0/24", Excluded: true},
		},
	}
	if err := store.SaveEngagement(eng); err != nil {
		t.Fatalf("SaveEngagement failed: %v", err)
	}

	// Add hosts (one SSH pivot, one Windows DC asset-only)
	pivot, err := store.SaveTopologyHost(core.HostRecord{
		ID:           "h-pivot",
		Label:        "web01-dmz",
		Address:      "10.10.10.15",
		Port:         22,
		EngagementID: "eng-topo",
		Role:         "pivot",
		OS:           "linux",
		SecondaryIPs: []string{"172.16.20.2"},
	})
	if err != nil {
		t.Fatalf("SaveTopologyHost pivot failed: %v", err)
	}
	dc, err := store.SaveTopologyHost(core.HostRecord{
		ID:           "h-dc",
		Label:        "DC01",
		Address:      "172.16.20.10",
		EngagementID: "eng-topo",
		Role:         "dc",
		OS:           "windows",
		FQDN:         "DC01.corp.local",
		AssetOnly:    true,
	})
	if err != nil {
		t.Fatalf("SaveTopologyHost dc failed: %v", err)
	}
	if dc.Domain != "corp.local" || !dc.AssetOnly || len(pivot.SecondaryIPs) != 1 {
		t.Fatalf("unexpected saved host summaries: pivot=%+v dc=%+v", pivot, dc)
	}

	// Generate zones from ScopeRanges (auto-assigns hosts)
	genZones, err := store.GenerateTopologyZonesFromScope("eng-topo")
	if err != nil {
		t.Fatalf("GenerateTopologyZonesFromScope failed: %v", err)
	}
	if len(genZones) != 2 {
		t.Fatalf("expected 2 generated zones, got %d", len(genZones))
	}

	// Save manual edge + port finding + layout
	edge, err := store.SaveTopologyEdge(core.TopologyEdge{
		ID:           "edge-1",
		EngagementID: "eng-topo",
		SourceID:     "h-pivot",
		TargetID:     genZones[1].ID,
		Kind:         core.TopologyEdgePivot,
		Label:        "ligolo0",
	})
	if err != nil {
		t.Fatalf("SaveTopologyEdge failed: %v", err)
	}
	pf, err := store.SavePortFinding(core.PortFinding{
		HostID:       "h-dc",
		EngagementID: "eng-topo",
		Port:         88,
		Protocol:     "tcp",
		Service:      "kerberos-sec",
	})
	if err != nil {
		t.Fatalf("SavePortFinding failed: %v", err)
	}
	if err := store.SaveTopologyLayout(core.TopologyLayout{
		EngagementID: "eng-topo",
		Positions: map[string]core.TopologyNodePosition{
			"h-dc": {X: 900, Y: 140},
		},
	}); err != nil {
		t.Fatalf("SaveTopologyLayout failed: %v", err)
	}

	snap, err := store.GetTopologySnapshot("eng-topo")
	if err != nil {
		t.Fatalf("GetTopologySnapshot failed: %v", err)
	}
	if len(snap.Zones) != 2 || len(snap.Edges) != 1 || len(snap.PortFindings) != 1 || snap.Layout.Positions["h-dc"].X != 900 {
		t.Fatalf("unexpected topology snapshot: %+v", snap)
	}

	// .daeng export + import round-trip
	pkgBytes, err := store.ExportEngagementPackage("eng-topo", "daeng-secret")
	if err != nil {
		t.Fatalf("ExportEngagementPackage failed: %v", err)
	}
	store2 := NewStore(StoreOptions{FilePath: filepath.Join(t.TempDir(), "imported.vault")})
	if err := store2.Initialize(context.Background(), "other-passphrase"); err != nil {
		t.Fatalf("Initialize store2 failed: %v", err)
	}
	if _, err := store2.ImportEngagementPackage(pkgBytes, "daeng-secret"); err != nil {
		t.Fatalf("ImportEngagementPackage failed: %v", err)
	}
	snap2, err := store2.GetTopologySnapshot("eng-topo")
	if err != nil {
		t.Fatalf("GetTopologySnapshot store2 failed: %v", err)
	}
	if len(snap2.Zones) != 2 || len(snap2.Edges) != 1 || len(snap2.PortFindings) != 1 {
		t.Fatalf("expected full topology round-trip via .daeng, got %+v", snap2)
	}

	// 3-way merge conflict test
	localPayload, _ := store.GetPayload()
	remotePayload := clonePayload(localPayload)
	remotePayload.TopologyZones[0].Name = "DMZ External"
	remotePayload.TopologyZones = append(remotePayload.TopologyZones, core.TopologyZone{
		ID: "zone-remote-new", EngagementID: "eng-topo", Name: "Cloud VPC", Kind: core.TopologyZoneCloud,
	})
	merged, report := MergeVaultPayloads(localPayload, remotePayload)
	if !report.HasConflicts || len(merged.TopologyZones) != 3 {
		t.Fatalf("expected 1 conflict and 3 merged zones, got conflicts=%v zones=%d", report.HasConflicts, len(merged.TopologyZones))
	}
	if report.Conflicts[0].Type != "topology_zone" {
		t.Errorf("expected conflict type topology_zone, got %q", report.Conflicts[0].Type)
	}

	// Delete zone cascades edge cleanup & clears host ZoneID
	if err := store.DeleteTopologyZone(genZones[1].ID); err != nil {
		t.Fatalf("DeleteTopologyZone failed: %v", err)
	}
	afterDel, _ := store.GetTopologySnapshot("eng-topo")
	if len(afterDel.Edges) != 0 {
		t.Errorf("expected edge referencing deleted zone removed, got %+v", afterDel.Edges)
	}
	if err := store.DeletePortFinding(pf.ID); err != nil {
		t.Fatalf("DeletePortFinding failed: %v", err)
	}
	_ = edge

	// Delete engagement cascades remaining topology entities
	if err := store.DeleteEngagement("eng-topo"); err != nil {
		t.Fatalf("DeleteEngagement failed: %v", err)
	}
	emptyPayload, _ := store.GetPayload()
	if len(emptyPayload.TopologyZones) != 0 || len(emptyPayload.TopologyLayouts) != 0 {
		t.Errorf("expected engagement cascade delete for topology records, got zones=%d layouts=%d", len(emptyPayload.TopologyZones), len(emptyPayload.TopologyLayouts))
	}
}
