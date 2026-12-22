package main

import (
	"context"
	"crypto/tls"
	"encoding/json"
	"strings"
	"sync"
	"testing"
	"time"

	"doubleagent/backend/core"
	"doubleagent/backend/remotedaemon"
	"doubleagent/backend/vault"
)

func TestApp_TopologyModelingTwoStageNmapAndRemoteDaemonParity_F37_F39_F49(t *testing.T) {
	// 1. Headless remote daemon App with unlocked Vault
	remoteVault := vault.NewStore(vault.StoreOptions{FilePath: t.TempDir() + "/remote.vault"})
	if err := remoteVault.Initialize(context.Background(), "topo-daemon-pass"); err != nil {
		t.Fatalf("remoteVault.Initialize failed: %v", err)
	}
	var daemonSrv *remotedaemon.DaemonServer
	remoteApp := NewAppWithDependencies(nil, nil, remoteVault, func(ctx context.Context, name string, data ...interface{}) {
		if daemonSrv != nil {
			daemonSrv.EmitEvent(ctx, name, data...)
		}
	})
	remoteApp.uiHost = &headlessUIHost{emit: remoteApp.emit}
	remoteApp.startup(context.Background())
	defer remoteApp.shutdown(context.Background())

	if err := remoteApp.SaveEngagement(core.Engagement{
		ID:            "eng-topo-1",
		Name:          "Mixed AD + DMZ",
		DefaultDomain: "corp.local",
		ScopeRanges: []core.TargetRange{
			{ID: "r1", Label: "DMZ", CIDR: "10.10.10.0/24"},
		},
	}); err != nil {
		t.Fatalf("SaveEngagement failed: %v", err)
	}

	tlsCfg, fp, err := remotedaemon.LoadOrGenerateTLSConfig("")
	if err != nil {
		t.Fatalf("LoadOrGenerateTLSConfig: %v", err)
	}
	token, err := remotedaemon.GenerateAuthToken()
	if err != nil {
		t.Fatalf("GenerateAuthToken: %v", err)
	}
	ln, err := tls.Listen("tcp", "127.0.0.1:0", tlsCfg)
	if err != nil {
		t.Fatalf("tls.Listen: %v", err)
	}
	defer ln.Close()

	daemonSrv = remotedaemon.NewDaemonServer(remotedaemon.ServerOptions{
		Target:      remoteApp,
		Blocklist:   remoteDaemonRPCBlocklist,
		AuthToken:   token,
		ListenAddr:  ln.Addr().String(),
		Fingerprint: fp,
		Version:     "0.1.0-test",
	})
	srvCtx, srvCancel := context.WithCancel(context.Background())
	defer srvCancel()
	go func() { _ = daemonSrv.ServeListener(srvCtx, ln, true) }()

	// 2. Local thin-client App
	var evMu sync.Mutex
	topoEvents := 0
	localApp := NewAppWithDependencies(nil, nil, vault.NewStore(vault.StoreOptions{
		FilePath: t.TempDir() + "/local.vault",
	}), func(_ context.Context, name string, _ ...interface{}) {
		if name == "topology:updated" {
			evMu.Lock()
			topoEvents++
			evMu.Unlock()
		}
	})
	localApp.startup(context.Background())
	defer localApp.shutdown(context.Background())

	if _, err := localApp.AttachRemoteDaemonTLS(core.RemoteDaemonTLSRequest{
		Address:     ln.Addr().String(),
		Token:       token,
		Fingerprint: fp,
		Label:       "Remote Topo Box",
	}); err != nil {
		t.Fatalf("AttachRemoteDaemonTLS failed: %v", err)
	}

	// 3. Create pivot host & generate DMZ zone from scope over RPC
	pivotArgs, _ := json.Marshal([]interface{}{core.HostRecord{
		ID:           "pivot-dmz",
		Label:        "web01-pivot",
		Address:      "10.10.10.15",
		Port:         22,
		EngagementID: "eng-topo-1",
		Role:         "pivot",
		OS:           "linux",
	}})
	if _, err := localApp.InvokeRemoteDaemonRPC("SaveTopologyHost", string(pivotArgs)); err != nil {
		t.Fatalf("RPC SaveTopologyHost failed: %v", err)
	}

	genArgs, _ := json.Marshal([]interface{}{"eng-topo-1"})
	genRaw, err := localApp.InvokeRemoteDaemonRPC("GenerateTopologyZonesFromScope", string(genArgs))
	if err != nil {
		t.Fatalf("RPC GenerateTopologyZonesFromScope failed: %v", err)
	}
	var genZones []core.TopologyZone
	if err := json.Unmarshal([]byte(genRaw), &genZones); err != nil || len(genZones) != 1 {
		t.Fatalf("expected 1 generated DMZ zone, got %s (err=%v)", genRaw, err)
	}

	// 4. Two-stage Nmap import via remote daemon: Stage 1 discovery -> Stage 2 port scan
	stage1XML := `<nmaprun scanner="nmap" args="nmap -sn 172.16.20.0/24"><host><status state="up" reason="echo-reply"/><address addr="172.16.20.10" addrtype="ipv4"/><hostnames><hostname name="DC01.corp.local" type="PTR"/></hostnames></host></nmaprun>`
	s1Args, _ := json.Marshal([]interface{}{core.NmapImportRequest{
		XMLContent: stage1XML,
		Options: core.NmapImportOptions{
			EngagementID:      "eng-topo-1",
			CreateHostRecords: true,
			OnlyUpHosts:       true,
			AutoCreateZone:    true,
			NewZoneName:       "Internal AD",
			NewZoneKind:       "ad_domain",
			PivotHostID:       "pivot-dmz",
			PivotEdgeLabel:    "ligolo0",
			AutoDetectRoles:   true,
		},
	}})
	if _, err := localApp.InvokeRemoteDaemonRPC("ImportNmapXML", string(s1Args)); err != nil {
		t.Fatalf("RPC ImportNmapXML stage 1 failed: %v", err)
	}

	stage2XML := `<nmaprun scanner="nmap" args="nmap -sV 172.16.20.10"><host><status state="up" reason="syn-ack"/><address addr="172.16.20.10" addrtype="ipv4"/><hostnames><hostname name="DC01.corp.local" type="PTR"/></hostnames><ports><port protocol="tcp" portid="88"><state state="open"/><service name="kerberos-sec"/></port><port protocol="tcp" portid="389"><state state="open"/><service name="ldap" product="Active Directory LDAP"/></port></ports></host></nmaprun>`
	s2Args, _ := json.Marshal([]interface{}{core.NmapImportRequest{
		XMLContent: stage2XML,
		Options: core.NmapImportOptions{
			EngagementID:       "eng-topo-1",
			CreateHostRecords:  true,
			CreatePortFindings: true,
			OnlyUpHosts:        true,
			AutoDetectRoles:    true,
		},
	}})
	if _, err := localApp.InvokeRemoteDaemonRPC("ImportNmapXML", string(s2Args)); err != nil {
		t.Fatalf("RPC ImportNmapXML stage 2 failed: %v", err)
	}

	// 5. Inspect snapshot & Mermaid export via RPC
	snapArgs, _ := json.Marshal([]interface{}{"eng-topo-1"})
	snapRaw, err := localApp.InvokeRemoteDaemonRPC("GetTopologySnapshot", string(snapArgs))
	if err != nil {
		t.Fatalf("RPC GetTopologySnapshot failed: %v", err)
	}
	var snap core.TopologySnapshot
	if err := json.Unmarshal([]byte(snapRaw), &snap); err != nil {
		t.Fatalf("unmarshal snapshot failed: %v", err)
	}
	if len(snap.Zones) != 2 || len(snap.Edges) != 1 || len(snap.PortFindings) != 2 {
		t.Fatalf("unexpected remote topology snapshot: zones=%d edges=%d ports=%d", len(snap.Zones), len(snap.Edges), len(snap.PortFindings))
	}

	merArgs, _ := json.Marshal([]interface{}{"eng-topo-1"})
	merRaw, err := localApp.InvokeRemoteDaemonRPC("ExportTopologyMermaid", string(merArgs))
	if err != nil {
		t.Fatalf("RPC ExportTopologyMermaid failed: %v", err)
	}
	var mermaid string
	if err := json.Unmarshal([]byte(merRaw), &mermaid); err != nil || !strings.Contains(mermaid, "flowchart LR") || !strings.Contains(mermaid, "Internal AD") || !strings.Contains(mermaid, "DC01.corp.local") {
		t.Fatalf("unexpected Mermaid export: %s (err=%v)", merRaw, err)
	}

	// Wait briefly for forwarded topology:updated events
	deadline := time.Now().Add(2 * time.Second)
	for time.Now().Before(deadline) {
		evMu.Lock()
		c := topoEvents
		evMu.Unlock()
		if c >= 2 {
			break
		}
		time.Sleep(20 * time.Millisecond)
	}
	evMu.Lock()
	got := topoEvents
	evMu.Unlock()
	if got < 2 {
		t.Fatalf("expected >=2 forwarded topology:updated events, got %d", got)
	}
}
