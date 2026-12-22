package main

import (
	"context"
	"crypto/tls"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	"doubleagent/backend/core"
	"doubleagent/backend/remotedaemon"
	"doubleagent/backend/vault"
)

func TestApp_WebReconLocalScanAndExport_F51(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/login":
			w.WriteHeader(http.StatusOK)
			_, _ = w.Write([]byte("<h1>Operator Login</h1>"))
		case "/secret.bak":
			w.WriteHeader(http.StatusOK)
			_, _ = w.Write([]byte("DB_PASS=redacted"))
		default:
			w.WriteHeader(http.StatusNotFound)
			_, _ = w.Write([]byte("404 not found"))
		}
	}))
	defer srv.Close()

	var evMu sync.Mutex
	events := map[string]int{}
	app := NewAppWithDependencies(nil, nil, vault.NewStore(vault.StoreOptions{
		FilePath: t.TempDir() + "/test.vault",
	}), func(_ context.Context, name string, _ ...interface{}) {
		evMu.Lock()
		events[name]++
		evMu.Unlock()
	})
	app.startup(context.Background())
	defer app.shutdown(context.Background())

	wls := app.ListWebReconWordlists()
	if len(wls) < 4 {
		t.Fatalf("expected at least 4 built-in wordlists, got %d", len(wls))
	}

	cfg := core.WebReconScanConfig{
		Mode:           core.WebReconModeSubdir,
		Target:         srv.URL,
		WordlistSource: core.WebReconWordlistCustom,
		CustomWords:    []string{"login", "secret", "nope"},
		Extensions:     []string{".bak"},
		AutoCalibrate:  true,
		Concurrency:    4,
	}
	st, err := app.StartWebReconScan(cfg)
	if err != nil {
		t.Fatalf("StartWebReconScan failed: %v", err)
	}

	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	snap, err := app.ensureWebReconEngine().WaitScan(ctx, st.ScanID)
	if err != nil {
		t.Fatalf("WaitScan failed: %v", err)
	}
	if snap.Status.State != core.WebReconStateCompleted {
		t.Fatalf("expected completed state, got %q", snap.Status.State)
	}
	if len(snap.Findings) != 2 {
		t.Fatalf("expected 2 findings (login, secret.bak), got %d: %#v", len(snap.Findings), snap.Findings)
	}

	// Verify GetWebReconScan & ListWebReconScans
	got, err := app.GetWebReconScan(st.ScanID)
	if err != nil || len(got.Findings) != 2 {
		t.Fatalf("GetWebReconScan mismatch: err=%v findings=%d", err, len(got.Findings))
	}
	if len(app.ListWebReconScans()) != 1 {
		t.Fatalf("expected 1 scan in ListWebReconScans")
	}

	evMu.Lock()
	findingEvs := events["webrecon:finding"]
	statusEvs := events["webrecon:status"]
	evMu.Unlock()
	if findingEvs != 2 || statusEvs == 0 {
		t.Fatalf("expected 2 finding events and >=1 status events, got finding=%d status=%d", findingEvs, statusEvs)
	}

	cmd, err := app.ExportWebReconCommand(cfg, "ffuf")
	if err != nil || !strings.Contains(cmd, "ffuf") || !strings.Contains(cmd, "-e '.bak'") {
		t.Fatalf("unexpected ExportWebReconCommand output: %q (err=%v)", cmd, err)
	}

	if !app.DeleteWebReconScan(st.ScanID) {
		t.Fatal("expected DeleteWebReconScan to return true")
	}
}

func TestApp_WebReconRemoteDaemonParity_F51_F49(t *testing.T) {
	// Target HTTP server reachable from the remote daemon
	targetSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if strings.EqualFold(r.Host, "admin.internal.local") {
			w.WriteHeader(http.StatusOK)
			_, _ = w.Write([]byte("REMOTE DAEMON VHOST HIT"))
			return
		}
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write([]byte("default-page"))
	}))
	defer targetSrv.Close()

	// 1. Headless remote daemon App
	remoteVault := vault.NewStore(vault.StoreOptions{FilePath: t.TempDir() + "/remote.vault"})
	var daemonSrv *remotedaemon.DaemonServer
	remoteApp := NewAppWithDependencies(nil, nil, remoteVault, func(ctx context.Context, name string, data ...interface{}) {
		if daemonSrv != nil {
			daemonSrv.EmitEvent(ctx, name, data...)
		}
	})
	remoteApp.uiHost = &headlessUIHost{emit: remoteApp.emit}
	remoteApp.startup(context.Background())
	defer remoteApp.shutdown(context.Background())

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

	// 2. Local thin-client App attached to the remote daemon
	var localEvMu sync.Mutex
	localFindingEvents := 0
	localApp := NewAppWithDependencies(nil, nil, vault.NewStore(vault.StoreOptions{
		FilePath: t.TempDir() + "/local.vault",
	}), func(_ context.Context, name string, _ ...interface{}) {
		if name == "webrecon:finding" {
			localEvMu.Lock()
			localFindingEvents++
			localEvMu.Unlock()
		}
	})
	localApp.startup(context.Background())
	defer localApp.shutdown(context.Background())

	if _, err := localApp.AttachRemoteDaemonTLS(core.RemoteDaemonTLSRequest{
		Address:     ln.Addr().String(),
		Token:       token,
		Fingerprint: fp,
		Label:       "Remote Recon Box",
	}); err != nil {
		t.Fatalf("AttachRemoteDaemonTLS failed: %v", err)
	}

	// 3. Call ListWebReconWordlists via RPC
	wlRaw, err := localApp.InvokeRemoteDaemonRPC("ListWebReconWordlists", "[]")
	if err != nil {
		t.Fatalf("RPC ListWebReconWordlists failed: %v", err)
	}
	var wls []core.WebReconWordlistInfo
	if err := json.Unmarshal([]byte(wlRaw), &wls); err != nil || len(wls) < 4 {
		t.Fatalf("unexpected RPC wordlists: err=%v count=%d", err, len(wls))
	}

	// 4. Start VHost scan on the REMOTE daemon via RPC
	cfg := core.WebReconScanConfig{
		Mode:           core.WebReconModeVHost,
		Target:         targetSrv.URL,
		Domain:         "internal.local",
		WordlistSource: core.WebReconWordlistCustom,
		CustomWords:    []string{"www", "admin", "blog"},
		AutoCalibrate:  true,
		Concurrency:    2,
	}
	argsBytes, _ := json.Marshal([]interface{}{cfg})
	startRaw, err := localApp.InvokeRemoteDaemonRPC("StartWebReconScan", string(argsBytes))
	if err != nil {
		t.Fatalf("RPC StartWebReconScan failed: %v", err)
	}
	var started core.WebReconScanStatus
	if err := json.Unmarshal([]byte(startRaw), &started); err != nil || started.ScanID == "" {
		t.Fatalf("unexpected RPC StartWebReconScan result: %s (err=%v)", startRaw, err)
	}

	// Wait for completion via remote engine, then read snapshot via RPC
	waitCtx, waitCancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer waitCancel()
	if _, err := remoteApp.ensureWebReconEngine().WaitScan(waitCtx, started.ScanID); err != nil {
		t.Fatalf("remote WaitScan failed: %v", err)
	}

	getArgs, _ := json.Marshal([]interface{}{started.ScanID})
	snapRaw, err := localApp.InvokeRemoteDaemonRPC("GetWebReconScan", string(getArgs))
	if err != nil {
		t.Fatalf("RPC GetWebReconScan failed: %v", err)
	}
	var snap core.WebReconScanSnapshot
	if err := json.Unmarshal([]byte(snapRaw), &snap); err != nil {
		t.Fatalf("unmarshal snapshot failed: %v", err)
	}
	if len(snap.Findings) != 1 || snap.Findings[0].HostHeader != "admin.internal.local" {
		t.Fatalf("expected 1 remote vhost finding (admin.internal.local), got %#v", snap.Findings)
	}

	// Verify live event forwarded back over EventHub to localApp
	deadline := time.Now().Add(2 * time.Second)
	for time.Now().Before(deadline) {
		localEvMu.Lock()
		c := localFindingEvents
		localEvMu.Unlock()
		if c >= 1 {
			break
		}
		time.Sleep(25 * time.Millisecond)
	}
	localEvMu.Lock()
	gotEvents := localFindingEvents
	localEvMu.Unlock()
	if gotEvents < 1 {
		t.Fatalf("expected webrecon:finding event forwarded from Remote Daemon to local App, got %d", gotEvents)
	}

	// Verify headless BrowseWebReconWordlistFile returns clear daemon message over RPC
	if _, err := localApp.InvokeRemoteDaemonRPC("BrowseWebReconWordlistFile", "[]"); err == nil || !strings.Contains(err.Error(), "Remote Daemon") {
		t.Fatalf("expected helpful Remote Daemon error from BrowseWebReconWordlistFile, got: %v", err)
	}
}

func TestApp_WebReconSavedWordlistsAndDaemonParity_F51_F49(t *testing.T) {
	targetSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/crawled-secret" {
			w.WriteHeader(http.StatusOK)
			_, _ = w.Write([]byte("found via saved custom wordlist"))
			return
		}
		w.WriteHeader(http.StatusNotFound)
		_, _ = w.Write([]byte("nope"))
	}))
	defer targetSrv.Close()

	// 1. Headless remote daemon App with unlocked Vault
	remoteVault := vault.NewStore(vault.StoreOptions{FilePath: t.TempDir() + "/remote.vault"})
	if err := remoteVault.Initialize(context.Background(), "remote-vault-pass"); err != nil {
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

	if err := remoteApp.SaveEngagement(core.Engagement{ID: "eng-wl-1", Name: "Wordlist Engagement"}); err != nil {
		t.Fatalf("remote SaveEngagement failed: %v", err)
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

	// 2. Local thin-client App attached to the remote daemon
	localApp := NewAppWithDependencies(nil, nil, vault.NewStore(vault.StoreOptions{
		FilePath: t.TempDir() + "/local.vault",
	}), func(_ context.Context, _ string, _ ...interface{}) {})
	localApp.startup(context.Background())
	defer localApp.shutdown(context.Background())

	if _, err := localApp.AttachRemoteDaemonTLS(core.RemoteDaemonTLSRequest{
		Address:     ln.Addr().String(),
		Token:       token,
		Fingerprint: fp,
		Label:       "Remote WL Box",
	}); err != nil {
		t.Fatalf("AttachRemoteDaemonTLS failed: %v", err)
	}

	// 3. Save custom engagement wordlist over RPC
	rec := core.WebReconWordlistRecord{
		EngagementID: "eng-wl-1",
		Name:         "Spidered Admin Paths",
		Category:     "subdir",
		Source:       "spider",
		Words:        []string{"crawled-secret", "missing-path", "crawled-secret"},
	}
	saveArgs, _ := json.Marshal([]interface{}{rec})
	saveRaw, err := localApp.InvokeRemoteDaemonRPC("SaveWebReconWordlist", string(saveArgs))
	if err != nil {
		t.Fatalf("RPC SaveWebReconWordlist failed: %v", err)
	}
	var saved core.WebReconWordlistRecord
	if err := json.Unmarshal([]byte(saveRaw), &saved); err != nil || saved.ID == "" || len(saved.Words) != 2 {
		t.Fatalf("unexpected saved wordlist: %s (err=%v)", saveRaw, err)
	}

	// 4. List saved wordlists over RPC
	listArgs, _ := json.Marshal([]interface{}{"eng-wl-1"})
	listRaw, err := localApp.InvokeRemoteDaemonRPC("ListSavedWebReconWordlists", string(listArgs))
	if err != nil {
		t.Fatalf("RPC ListSavedWebReconWordlists failed: %v", err)
	}
	var listed []core.WebReconWordlistRecord
	if err := json.Unmarshal([]byte(listRaw), &listed); err != nil || len(listed) != 1 || listed[0].Name != "Spidered Admin Paths" {
		t.Fatalf("unexpected listed wordlists: %s (err=%v)", listRaw, err)
	}

	// 5. Run scan using the saved words over RPC
	cfg := core.WebReconScanConfig{
		Mode:           core.WebReconModeSubdir,
		EngagementID:   "eng-wl-1",
		Target:         targetSrv.URL,
		WordlistSource: core.WebReconWordlistCustom,
		CustomWords:    listed[0].Words,
		AutoCalibrate:  true,
		Concurrency:    2,
	}
	startArgs, _ := json.Marshal([]interface{}{cfg})
	startRaw, err := localApp.InvokeRemoteDaemonRPC("StartWebReconScan", string(startArgs))
	if err != nil {
		t.Fatalf("RPC StartWebReconScan failed: %v", err)
	}
	var started core.WebReconScanStatus
	if err := json.Unmarshal([]byte(startRaw), &started); err != nil || started.ScanID == "" {
		t.Fatalf("unexpected start result: %s (err=%v)", startRaw, err)
	}
	waitCtx, waitCancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer waitCancel()
	snap, err := remoteApp.ensureWebReconEngine().WaitScan(waitCtx, started.ScanID)
	if err != nil {
		t.Fatalf("remote WaitScan failed: %v", err)
	}
	if len(snap.Findings) != 1 || snap.Findings[0].Input != "crawled-secret" {
		t.Fatalf("expected 1 finding for crawled-secret, got %#v", snap.Findings)
	}

	// 6. Delete saved wordlist over RPC
	delArgs, _ := json.Marshal([]interface{}{saved.ID})
	if _, err := localApp.InvokeRemoteDaemonRPC("DeleteWebReconWordlist", string(delArgs)); err != nil {
		t.Fatalf("RPC DeleteWebReconWordlist failed: %v", err)
	}
	listRaw2, err := localApp.InvokeRemoteDaemonRPC("ListSavedWebReconWordlists", string(listArgs))
	if err != nil {
		t.Fatalf("RPC ListSavedWebReconWordlists (after delete) failed: %v", err)
	}
	var listed2 []core.WebReconWordlistRecord
	if err := json.Unmarshal([]byte(listRaw2), &listed2); err != nil || len(listed2) != 0 {
		t.Fatalf("expected 0 wordlists after delete, got: %s (err=%v)", listRaw2, err)
	}
}
