package main

import (
	"context"
	"crypto/tls"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"slices"
	"sync"
	"testing"
	"time"

	"doubleagent/backend/core"
	"doubleagent/backend/remotedaemon"
	"doubleagent/backend/vault"
)

func TestApp_WebSpiderLocalAndRemoteDaemonParity_F52_F49(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/":
			w.Header().Set("Content-Type", "text/html")
			_, _ = w.Write([]byte(`<html><title>Corp Home</title><script src="/bundle.js"></script><body><a href="/staff">Staff</a></body></html>`))
		case "/staff":
			w.Header().Set("Content-Type", "text/html")
			_, _ = w.Write([]byte(`<html><title>Staff</title><body><p>max.mustermann@corp.local</p><form><input name="user_filter"></form></body></html>`))
		case "/bundle.js":
			w.Header().Set("Content-Type", "application/javascript")
			_, _ = w.Write([]byte(`fetch("/api/internal/report");`))
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	defer srv.Close()

	// 1. Headless remote daemon App with unlocked Vault
	remoteVault := vault.NewStore(vault.StoreOptions{FilePath: t.TempDir() + "/remote.vault"})
	if err := remoteVault.Initialize(context.Background(), "spider-daemon-pass"); err != nil {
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

	if err := remoteApp.SaveEngagement(core.Engagement{ID: "eng-spider-1", Name: "Spider Eng"}); err != nil {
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

	// 2. Local thin-client App
	var evMu sync.Mutex
	pageEvents := 0
	localApp := NewAppWithDependencies(nil, nil, vault.NewStore(vault.StoreOptions{
		FilePath: t.TempDir() + "/local.vault",
	}), func(_ context.Context, name string, _ ...interface{}) {
		if name == "webspider:page" {
			evMu.Lock()
			pageEvents++
			evMu.Unlock()
		}
	})
	localApp.startup(context.Background())
	defer localApp.shutdown(context.Background())

	if _, err := localApp.AttachRemoteDaemonTLS(core.RemoteDaemonTLSRequest{
		Address:     ln.Addr().String(),
		Token:       token,
		Fingerprint: fp,
		Label:       "Remote Spider Box",
	}); err != nil {
		t.Fatalf("AttachRemoteDaemonTLS failed: %v", err)
	}

	// 3. Start crawl over RPC
	cfg := core.WebSpiderConfig{
		EngagementID:      "eng-spider-1",
		StartURL:          srv.URL,
		Scope:             core.WebSpiderScopeSameHost,
		MaxDepth:          2,
		MaxPages:          20,
		Concurrency:       2,
		ParseJS:           true,
		SeedRobotsSitemap: false,
		DeriveUsernames:   true,
	}
	startArgs, _ := json.Marshal([]interface{}{cfg})
	startRaw, err := localApp.InvokeRemoteDaemonRPC("StartWebSpiderCrawl", string(startArgs))
	if err != nil {
		t.Fatalf("RPC StartWebSpiderCrawl failed: %v", err)
	}
	var started core.WebSpiderStatus
	if err := json.Unmarshal([]byte(startRaw), &started); err != nil || started.CrawlID == "" {
		t.Fatalf("unexpected crawl status: %s (err=%v)", startRaw, err)
	}

	waitCtx, waitCancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer waitCancel()
	if _, err := remoteApp.ensureWebSpiderEngine().WaitCrawl(waitCtx, started.CrawlID); err != nil {
		t.Fatalf("WaitCrawl failed: %v", err)
	}

	// Wait for forwarded webspider:page events
	deadline := time.Now().Add(2 * time.Second)
	for time.Now().Before(deadline) {
		evMu.Lock()
		c := pageEvents
		evMu.Unlock()
		if c >= 2 {
			break
		}
		time.Sleep(25 * time.Millisecond)
	}
	evMu.Lock()
	gotPages := pageEvents
	evMu.Unlock()
	if gotPages < 2 {
		t.Fatalf("expected >=2 forwarded webspider:page events, got %d", gotPages)
	}

	// 4. Save harvested usernames and paths into remote Vault via RPC
	saveUsersArgs, _ := json.Marshal([]interface{}{started.CrawlID, "usernames", "Corp Users", "eng-spider-1", 0})
	if _, err := localApp.InvokeRemoteDaemonRPC("SaveSpiderHarvestAsWordlist", string(saveUsersArgs)); err != nil {
		t.Fatalf("RPC SaveSpiderHarvestAsWordlist (usernames) failed: %v", err)
	}
	savePathsArgs, _ := json.Marshal([]interface{}{started.CrawlID, "paths", "Corp Paths", "eng-spider-1", 0})
	if _, err := localApp.InvokeRemoteDaemonRPC("SaveSpiderHarvestAsWordlist", string(savePathsArgs)); err != nil {
		t.Fatalf("RPC SaveSpiderHarvestAsWordlist (paths) failed: %v", err)
	}

	listArgs, _ := json.Marshal([]interface{}{"eng-spider-1"})
	listRaw, err := localApp.InvokeRemoteDaemonRPC("ListSavedWebReconWordlists", string(listArgs))
	if err != nil {
		t.Fatalf("RPC ListSavedWebReconWordlists failed: %v", err)
	}
	var savedLists []core.WebReconWordlistRecord
	if err := json.Unmarshal([]byte(listRaw), &savedLists); err != nil || len(savedLists) != 2 {
		t.Fatalf("expected 2 spider-saved wordlists in Vault, got: %s (err=%v)", listRaw, err)
	}
	for _, wl := range savedLists {
		if wl.Source != "spider" {
			t.Fatalf("expected Source=='spider', got %#v", wl)
		}
		if wl.Name == "Corp Users" && !slices.Contains(wl.Words, "mmustermann") {
			t.Fatalf("expected derived username 'mmustermann' in %#v", wl.Words)
		}
		if wl.Name == "Corp Paths" && !slices.Contains(wl.Words, "api/internal/report") {
			t.Fatalf("expected JS endpoint 'api/internal/report' in %#v", wl.Words)
		}
	}
}
