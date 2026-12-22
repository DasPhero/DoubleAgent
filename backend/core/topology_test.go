package core_test

import (
	"strings"
	"testing"

	"doubleagent/backend/core"
)

func TestTopologyZoneEdgeAndHostNormalization_F37(t *testing.T) {
	h := core.NormalizeHostTopologyFields(core.HostRecord{
		ID:               "h-1",
		Label:            "  DC01  ",
		Address:          "172.16.20.10",
		FQDN:             "DC01.CORP.LOCAL",
		SecondaryIPs:     []string{"172.16.20.10", "10.10.10.2", " 10.10.10.2 ", ""},
		OS:               "WINDOWS",
		Role:             "DC",
		CompromiseStatus: "FOOTHOLD",
	})
	if h.Domain != "corp.local" {
		t.Errorf("expected derived domain corp.local, got %q", h.Domain)
	}
	if h.OS != "windows" || h.Role != "dc" || len(h.Roles) != 1 || h.Roles[0] != "dc" || h.CompromiseStatus != "foothold" {
		t.Errorf("unexpected normalized fields: os=%q role=%q roles=%v status=%q", h.OS, h.Role, h.Roles, h.CompromiseStatus)
	}
	if len(h.SecondaryIPs) != 1 || h.SecondaryIPs[0] != "10.10.10.2" {
		t.Errorf("expected deduplicated secondary IP 10.10.10.2, got %v", h.SecondaryIPs)
	}

	multi := core.NormalizeHostTopologyFields(core.HostRecord{
		ID:      "h-2",
		Label:   "DC02",
		Address: "172.16.20.11",
		Roles:   []string{"DC", "adcs", "dc", "invalid"},
	})
	if multi.Role != "dc" || len(multi.Roles) != 2 || multi.Roles[0] != "dc" || multi.Roles[1] != "adcs" {
		t.Errorf("expected deduplicated roles [dc adcs] and primary role dc, got role=%q roles=%v", multi.Role, multi.Roles)
	}

	summary := core.BuildVaultSummary(core.VaultPayload{Hosts: []core.HostRecord{h, multi}})
	if len(summary.Hosts) != 2 || len(summary.Hosts[0].Roles) != 1 || summary.Hosts[0].Roles[0] != "dc" || len(summary.Hosts[1].Roles) != 2 {
		t.Errorf("expected BuildVaultSummary to populate Roles, got %+v", summary.Hosts)
	}

	z, err := core.NormalizeTopologyZone(core.TopologyZone{
		Name:   "DMZ",
		Kind:   "dmz",
		CIDR:   "10.10.10.0/24",
		Width:  100,
		Height: 50,
	})
	if err != nil {
		t.Fatalf("unexpected zone error: %v", err)
	}
	if z.Width < 260 || z.Height < 180 {
		t.Errorf("expected clamped minimum dimensions, got %.0fx%.0f", z.Width, z.Height)
	}

	if _, err := core.NormalizeTopologyZone(core.TopologyZone{Name: "   "}); err == nil {
		t.Errorf("expected error for empty zone name")
	}

	if _, err := core.NormalizeTopologyEdge(core.TopologyEdge{SourceID: "a", TargetID: "a"}); err == nil {
		t.Errorf("expected error for self-loop edge")
	}

	e, err := core.NormalizeTopologyEdge(core.TopologyEdge{
		SourceID: "web-1",
		TargetID: "dc-1",
		Kind:     "reachable_via",
		Label:    "Ligolo",
	})
	if err != nil {
		t.Fatalf("unexpected edge error: %v", err)
	}
	if e.Source != "manual" {
		t.Errorf("expected default source 'manual', got %q", e.Source)
	}

	if _, err := core.NormalizePortFinding(core.PortFinding{HostID: "h-1", Port: 0}); err == nil {
		t.Errorf("expected error for port 0")
	}
	pf, err := core.NormalizePortFinding(core.PortFinding{HostID: "h-1", Port: 443, Service: "https"})
	if err != nil {
		t.Fatalf("unexpected port finding error: %v", err)
	}
	if pf.Protocol != "tcp" || pf.State != "open" || pf.Source != "manual" {
		t.Errorf("unexpected normalized port finding: %+v", pf)
	}
}

func TestTopologyCIDRMatchAndScopeZoneGeneration_F37(t *testing.T) {
	zones := []core.TopologyZone{
		{ID: "z-broad", Name: "Internal", CIDR: "10.0.0.0/8"},
		{ID: "z-dmz", Name: "DMZ", CIDR: "10.10.10.0/24"},
	}
	if got := core.MatchIPToZone("10.10.10.15", zones); got != "z-dmz" {
		t.Errorf("expected longest-prefix match z-dmz, got %q", got)
	}
	if got := core.MatchIPToZone("10.20.30.40", zones); got != "z-broad" {
		t.Errorf("expected fallback match z-broad, got %q", got)
	}
	if got := core.MatchIPToZone("192.168.1.5", zones); got != "" {
		t.Errorf("expected empty match for unmatched IP, got %q", got)
	}

	eng := core.Engagement{
		ID:            "eng-1",
		DefaultDomain: "CORP.LOCAL",
		ScopeRanges: []core.TargetRange{
			{ID: "r1", Label: "DMZ", CIDR: "10.10.10.0/24"},
			{ID: "r2", Label: "AD Internal", CIDR: "172.16.20.0/24"},
			{ID: "r3", Label: "Out of Scope", CIDR: "172.16.99.0/24", Excluded: true},
		},
	}
	created := core.GenerateZonesFromScopeRanges(eng, zones[1:]) // DMZ already exists
	if len(created) != 1 {
		t.Fatalf("expected 1 new zone (skipping existing DMZ and excluded range), got %d: %+v", len(created), created)
	}
	if created[0].Kind != core.TopologyZoneADDomain || created[0].Domain != "corp.local" {
		t.Errorf("unexpected generated AD zone: %+v", created[0])
	}
}

func TestTopologyInferHostRoleOSAndDomain_ADLinuxMixed_F37_F39(t *testing.T) {
	dcRole, dcOS, dcFQDN, dcDomain := core.InferHostRoleAndOS(
		[]core.PortFinding{
			{Port: 88, Service: "kerberos-sec"},
			{Port: 389, Service: "ldap", Product: "Microsoft Windows Active Directory LDAP"},
			{Port: 445, Service: "microsoft-ds"},
		},
		"Microsoft Windows Server 2022",
		[]string{"DC01"},
		[]string{"defaultNamingContext: DC=corp,DC=local"},
	)
	if dcRole != "dc" || dcOS != "windows" || dcDomain != "corp.local" || dcFQDN != "" {
		t.Errorf("unexpected DC inference: role=%q os=%q fqdn=%q domain=%q", dcRole, dcOS, dcFQDN, dcDomain)
	}

	webRole, webOS, webFQDN, webDomain := core.InferHostRoleAndOS(
		[]core.PortFinding{
			{Port: 22, Service: "ssh", Product: "OpenSSH", Version: "8.9p1 Ubuntu"},
			{Port: 443, Service: "https", Product: "nginx"},
		},
		"Linux 5.15",
		[]string{"web01.dmz.corp.local"},
		nil,
	)
	if webRole != "web" || webOS != "linux" || webFQDN != "web01.dmz.corp.local" || webDomain != "dmz.corp.local" {
		t.Errorf("unexpected Linux web inference: role=%q os=%q fqdn=%q domain=%q", webRole, webOS, webFQDN, webDomain)
	}

	fwRole, fwOS, _, _ := core.InferHostRoleAndOS(
		[]core.PortFinding{{Port: 443, Service: "https", Product: "FortiGate"}},
		"",
		[]string{"fw-edge-01"},
		nil,
	)
	if fwRole != "firewall" || fwOS != "network" {
		t.Errorf("unexpected firewall inference: role=%q os=%q", fwRole, fwOS)
	}

	dcAdcsRoles, _, _, _ := core.InferHostRolesAndOS(
		[]core.PortFinding{
			{Port: 88, Service: "kerberos-sec"},
			{Port: 389, Service: "ldap"},
			{Port: 443, Service: "https", Product: "Microsoft IIS", Version: "certsrv"},
		},
		"Microsoft Windows Server 2022",
		[]string{"DC01-CA.corp.local"},
		nil,
	)
	if len(dcAdcsRoles) < 2 || dcAdcsRoles[0] != "dc" || dcAdcsRoles[1] != "adcs" {
		t.Errorf("expected multi-role dc+adcs inference, got %v", dcAdcsRoles)
	}

	webDbRoles, _, _, _ := core.InferHostRolesAndOS(
		[]core.PortFinding{
			{Port: 443, Service: "https", Product: "nginx"},
			{Port: 5432, Service: "postgresql"},
		},
		"Linux 5.15",
		[]string{"app01.internal"},
		nil,
	)
	if len(webDbRoles) != 2 || webDbRoles[0] != "db" || webDbRoles[1] != "web" {
		t.Errorf("expected multi-role db+web inference, got %v", webDbRoles)
	}
}

func TestTopologyExportMermaid_F37(t *testing.T) {
	zones := []core.TopologyZone{
		{ID: "z-dmz", Name: "DMZ [Web]", CIDR: "10.10.10.0/24", X: 100},
		{ID: "z-ad", Name: "AD \"Core\"", CIDR: "172.16.20.0/24", Domain: "corp.local", X: 600},
	}
	hosts := []core.HostSummary{
		{ID: "web-1", Label: "web01", Address: "10.10.10.15", Role: "web", OS: "linux", ZoneID: "z-dmz"},
		{ID: "dc-1", Label: "dc01", Address: "172.16.20.10", Role: "dc", OS: "windows", Domain: "corp.local", ZoneID: "z-ad"},
	}
	edges := []core.TopologyEdge{
		{ID: "e-1", SourceID: "web-1", TargetID: "z-ad", Kind: core.TopologyEdgePivot, Label: "ligolo | tun"},
	}
	ports := []core.PortFinding{
		{HostID: "dc-1", Port: 88, Service: "kerberos", State: "open"},
		{HostID: "dc-1", Port: 389, Service: "ldap", State: "open"},
	}
	out := core.ExportTopologyMermaid(hosts, zones, edges, ports)
	if !strings.Contains(out, "flowchart LR") {
		t.Fatalf("missing Mermaid header: %s", out)
	}
	if !strings.Contains(out, "subgraph Z_z_dmz") || !strings.Contains(out, "subgraph Z_z_ad") {
		t.Fatalf("expected zone subgraphs: %s", out)
	}
	if !strings.Contains(out, "88/kerberos, 389/ldap") {
		t.Errorf("expected port chips in Mermaid label: %s", out)
	}
	if strings.Contains(out, "ligolo | tun") {
		t.Errorf("expected pipe character sanitized in Mermaid edge label: %s", out)
	}
}
