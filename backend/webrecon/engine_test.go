package webrecon

import (
	"context"
	"fmt"
	"net"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"doubleagent/backend/core"
)

func TestWebReconEngine_SubdirAutoCalibrationAndRecursion_F51(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/admin":
			w.Header().Set("Location", "/admin/")
			w.WriteHeader(http.StatusMovedPermanently)
			_, _ = w.Write([]byte("Moved to /admin/"))
		case "/admin/secret.php":
			w.Header().Set("Content-Type", "text/html")
			w.WriteHeader(http.StatusOK)
			_, _ = w.Write([]byte("<html><body>SECRET ADMIN CONSOLE DATA 1234567890</body></html>"))
		case "/robots.txt":
			w.Header().Set("Content-Type", "text/plain")
			w.WriteHeader(http.StatusOK)
			_, _ = w.Write([]byte("User-agent: *\nDisallow: /admin\n"))
		default:
			// Reflected soft-404: returns 200 OK and echoes the requested path!
			w.Header().Set("Content-Type", "text/html")
			w.WriteHeader(http.StatusOK)
			_, _ = fmt.Fprintf(w, "<html>Soft 404 page not found for %s</html>", r.URL.Path)
		}
	}))
	defer srv.Close()

	eng := NewEngine()
	var liveMu sync.Mutex
	var liveFindings []core.WebReconFinding

	st, err := eng.StartScan(context.Background(), core.WebReconScanConfig{
		Mode:           core.WebReconModeSubdir,
		Target:         srv.URL,
		WordlistSource: core.WebReconWordlistCustom,
		CustomWords:    []string{"admin", "secret", "robots.txt", "missing-page"},
		Extensions:     []string{".php"},
		Recursion:      true,
		RecursionDepth: 1,
		AutoCalibrate:  true,
		Concurrency:    4,
	}, RunOptions{
		Callbacks: Callbacks{
			OnFinding: func(f core.WebReconFinding) {
				liveMu.Lock()
				liveFindings = append(liveFindings, f)
				liveMu.Unlock()
			},
		},
	})
	if err != nil {
		t.Fatalf("StartScan failed: %v", err)
	}

	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	snap, err := eng.WaitScan(ctx, st.ScanID)
	if err != nil {
		t.Fatalf("WaitScan failed: %v", err)
	}

	if snap.Status.State != core.WebReconStateCompleted {
		t.Fatalf("expected completed state, got %q (err=%q)", snap.Status.State, snap.Status.LastError)
	}
	if len(snap.Status.Calibration) == 0 {
		t.Fatal("expected reflected soft-404 auto-calibration rule to be detected")
	}

	foundInputs := map[string]core.WebReconFinding{}
	for _, f := range snap.Findings {
		foundInputs[f.Input] = f
	}
	if _, ok := foundInputs["admin"]; !ok {
		t.Fatalf("expected 'admin' hit, got findings: %#v", foundInputs)
	}
	if _, ok := foundInputs["robots.txt"]; !ok {
		t.Fatalf("expected 'robots.txt' hit, got findings: %#v", foundInputs)
	}
	sec, ok := foundInputs["admin/secret.php"]
	if !ok {
		t.Fatalf("expected recursive+extension hit 'admin/secret.php', got findings: %#v", foundInputs)
	}
	if sec.Depth != 1 {
		t.Fatalf("expected 'admin/secret.php' at depth 1, got %d", sec.Depth)
	}
	if _, bad := foundInputs["missing-page"]; bad {
		t.Fatal("reflected soft-404 'missing-page' should have been filtered by Auto-Calibration")
	}

	liveMu.Lock()
	liveCount := len(liveFindings)
	liveMu.Unlock()
	if liveCount != len(snap.Findings) {
		t.Fatalf("expected %d live finding callbacks, got %d", len(snap.Findings), liveCount)
	}
}

func TestWebReconEngine_SubdomainDnsWildcardAndCustomServer_F51(t *testing.T) {
	eng := NewEngine()
	var seenDnsServer string
	var mu sync.Mutex

	eng.LookupDNS = func(ctx context.Context, fqdn string, dnsServer string) ([]string, error) {
		mu.Lock()
		seenDnsServer = dnsServer
		mu.Unlock()
		switch fqdn {
		case "api.corp.local":
			return []string{"A 10.0.0.10"}, nil
		case "vpn.corp.local":
			return []string{"A 10.0.0.20", "CNAME edge.corp.local"}, nil
		default:
			// Simulate wildcard DNS returning catch-all IP
			return []string{"A 10.0.0.99"}, nil
		}
	}

	st, err := eng.StartScan(context.Background(), core.WebReconScanConfig{
		Mode:           core.WebReconModeSubdomain,
		Target:         "corp.local",
		DnsServer:      "10.0.0.53",
		WordlistSource: core.WebReconWordlistCustom,
		CustomWords:    []string{"api", "vpn", "nonexistent", "wildcardtest"},
		AutoCalibrate:  true,
		Concurrency:    4,
	}, RunOptions{})
	if err != nil {
		t.Fatalf("StartScan failed: %v", err)
	}

	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	snap, err := eng.WaitScan(ctx, st.ScanID)
	if err != nil {
		t.Fatalf("WaitScan failed: %v", err)
	}

	mu.Lock()
	dnsSrv := seenDnsServer
	mu.Unlock()
	if dnsSrv != "10.0.0.53:53" {
		t.Fatalf("expected normalized DNS server '10.0.0.53:53', got %q", dnsSrv)
	}
	if len(snap.Status.Calibration) != 1 || snap.Status.Calibration[0].Kind != "dns" {
		t.Fatalf("expected wildcard DNS calibration rule, got %#v", snap.Status.Calibration)
	}
	if len(snap.Findings) != 2 {
		t.Fatalf("expected 2 genuine subdomains (api, vpn), got %d: %#v", len(snap.Findings), snap.Findings)
	}
}

func TestWebReconEngine_VHostFuzzingWithAutoCalibration_F51(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if strings.EqualFold(r.Host, "internal.corp.local") {
			w.WriteHeader(http.StatusOK)
			_, _ = w.Write([]byte("<h1>Internal Dev Portal — Authorized Personnel Only</h1>"))
			return
		}
		// Default virtual host catch-all response
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write([]byte("Default Nginx Welcome Page"))
	}))
	defer srv.Close()

	eng := NewEngine()
	st, err := eng.StartScan(context.Background(), core.WebReconScanConfig{
		Mode:           core.WebReconModeVHost,
		Target:         srv.URL,
		Domain:         "corp.local",
		WordlistSource: core.WebReconWordlistCustom,
		CustomWords:    []string{"www", "internal", "blog", "random"},
		AutoCalibrate:  true,
		Concurrency:    4,
	}, RunOptions{})
	if err != nil {
		t.Fatalf("StartScan failed: %v", err)
	}

	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	snap, err := eng.WaitScan(ctx, st.ScanID)
	if err != nil {
		t.Fatalf("WaitScan failed: %v", err)
	}

	if len(snap.Findings) != 1 {
		t.Fatalf("expected exactly 1 vhost finding (internal.corp.local), got %d: %#v", len(snap.Findings), snap.Findings)
	}
	if snap.Findings[0].HostHeader != "internal.corp.local" {
		t.Fatalf("expected HostHeader 'internal.corp.local', got %q", snap.Findings[0].HostHeader)
	}
}

func TestWebReconEngine_UrlHeaderBodyFuzzWithVaultSecretRedaction_F51(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Authorization") != "Bearer top-secret-vault-tok" {
			w.WriteHeader(http.StatusUnauthorized)
			_, _ = w.Write([]byte("unauthorized"))
			return
		}
		role := r.Header.Get("X-Role")
		if role == "superadmin" {
			w.WriteHeader(http.StatusOK)
			_, _ = w.Write([]byte(`{"access":"granted","role":"superadmin","flag":"ok"}`))
			return
		}
		w.WriteHeader(http.StatusForbidden)
		_, _ = w.Write([]byte(`{"access":"denied"}`))
	}))
	defer srv.Close()

	eng := NewEngine()
	st, err := eng.StartScan(context.Background(), core.WebReconScanConfig{
		Mode:   core.WebReconModeFuzz,
		Target: srv.URL + "/api/check?r=FUZZ",
		Method: "POST",
		Headers: []core.ApiKeyValue{
			{Key: "X-Role", Value: "FUZZ", Enabled: true},
			{Key: "Content-Type", Value: "application/json", Enabled: true},
		},
		Body: `{"role":"FUZZ"}`,
		Auth: core.ApiAuthConfig{
			Type:  "bearer",
			Token: "{{SECRET:api-tok}}",
		},
		WordlistSource: core.WebReconWordlistCustom,
		CustomWords:    []string{"guest", "user", "superadmin", "nobody"},
		AutoCalibrate:  true,
		Concurrency:    2,
	}, RunOptions{
		LockoutMaxAttempts: 3,
		ResolveSecret: func(ref string) (string, error) {
			if ref == "api-tok" {
				return "top-secret-vault-tok", nil
			}
			return "", fmt.Errorf("unknown secret %q", ref)
		},
	})
	if err != nil {
		t.Fatalf("StartScan failed: %v", err)
	}

	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	snap, err := eng.WaitScan(ctx, st.ScanID)
	if err != nil {
		t.Fatalf("WaitScan failed: %v", err)
	}

	if snap.Status.LockoutWarning == "" {
		t.Fatal("expected OPSEC lockout warning when planned requests exceed LockoutMaxAttempts")
	}
	if strings.Contains(snap.Config.Auth.Token, "top-secret-vault-tok") {
		t.Fatal("resolved Vault secret must never appear in stored config snapshot")
	}
	if len(snap.Findings) != 1 || snap.Findings[0].Input != "superadmin" {
		t.Fatalf("expected 1 finding for 'superadmin', got %#v", snap.Findings)
	}
}

func TestWebReconEngine_PauseResumeStopAndWordlistDiscovery_F51(t *testing.T) {
	// Wordlist auto-discovery & file loading
	tmpDir := t.TempDir()
	dnsDir := filepath.Join(tmpDir, "Discovery", "DNS")
	if err := os.MkdirAll(dnsDir, 0o755); err != nil {
		t.Fatalf("mkdir failed: %v", err)
	}
	wlPath := filepath.Join(dnsDir, "subdomains-test.txt")
	if err := os.WriteFile(wlPath, []byte("# comment\nalpha\nbeta\nalpha\n\ngamma\n"), 0o600); err != nil {
		t.Fatalf("write wordlist failed: %v", err)
	}

	discovered := DiscoverSystemWordlists(tmpDir)
	foundCustom := false
	for _, wl := range discovered {
		if wl.Path == wlPath {
			foundCustom = true
			if wl.Category != "subdomain" {
				t.Fatalf("expected subdomain category for DNS path, got %q", wl.Category)
			}
		}
	}
	if !foundCustom {
		t.Fatalf("expected %s to be discovered in %#v", wlPath, discovered)
	}

	entries, label, err := LoadWordlistEntries(core.WebReconScanConfig{
		WordlistSource: core.WebReconWordlistFile,
		WordlistPath:   wlPath,
	})
	if err != nil {
		t.Fatalf("LoadWordlistEntries failed: %v", err)
	}
	if label != "subdomains-test.txt" || len(entries) != 3 {
		t.Fatalf("unexpected loaded entries (%q): %#v", label, entries)
	}

	// Pause / Resume / Stop lifecycle
	eng := NewEngine()
	eng.LookupDNS = func(ctx context.Context, fqdn string, dnsServer string) ([]string, error) {
		select {
		case <-time.After(40 * time.Millisecond):
			return nil, &net.DNSError{IsNotFound: true}
		case <-ctx.Done():
			return nil, ctx.Err()
		}
	}

	words := make([]string, 30)
	for i := range words {
		words[i] = fmt.Sprintf("sub%d", i)
	}
	st, err := eng.StartScan(context.Background(), core.WebReconScanConfig{
		Mode:           core.WebReconModeSubdomain,
		Target:         "example.local",
		WordlistSource: core.WebReconWordlistCustom,
		CustomWords:    words,
		AutoCalibrate:  false,
		Concurrency:    2,
	}, RunOptions{})
	if err != nil {
		t.Fatalf("StartScan failed: %v", err)
	}

	time.Sleep(30 * time.Millisecond)
	pausedSt, err := eng.PauseScan(st.ScanID)
	if err != nil {
		t.Fatalf("PauseScan failed: %v", err)
	}
	if pausedSt.State != core.WebReconStatePaused {
		t.Fatalf("expected paused state, got %q", pausedSt.State)
	}

	resumedSt, err := eng.ResumeScan(st.ScanID)
	if err != nil {
		t.Fatalf("ResumeScan failed: %v", err)
	}
	if resumedSt.State != core.WebReconStateRunning {
		t.Fatalf("expected running state after resume, got %q", resumedSt.State)
	}

	if _, err := eng.StopScan(st.ScanID); err != nil {
		t.Fatalf("StopScan failed: %v", err)
	}
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	snap, err := eng.WaitScan(ctx, st.ScanID)
	if err != nil {
		t.Fatalf("WaitScan failed: %v", err)
	}
	if snap.Status.State != core.WebReconStateStopped {
		t.Fatalf("expected stopped state, got %q", snap.Status.State)
	}
}

func TestWebReconEngine_VaultCredsSourceMasksSecretsAndWarnsLockout_F51_F36(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var bodyBuf [256]byte
		n, _ := r.Body.Read(bodyBuf[:])
		body := string(bodyBuf[:n])
		if strings.Contains(body, `"pass":"SuperSecret!"`) {
			w.Header().Set("X-Echo", "SuperSecret!")
			w.WriteHeader(http.StatusOK)
			_, _ = w.Write([]byte(`{"ok":true,"echo":"SuperSecret!"}`))
			return
		}
		w.WriteHeader(http.StatusUnauthorized)
		_, _ = w.Write([]byte(`{"ok":false}`))
	}))
	defer srv.Close()

	eng := NewEngine()
	st, err := eng.StartScan(context.Background(), core.WebReconScanConfig{
		Mode:           core.WebReconModeFuzz,
		EngagementID:   "eng-1",
		Target:         srv.URL + "/auth?pw=FUZZ",
		Method:         "POST",
		Body:           `{"pass":"FUZZ"}`,
		WordlistSource: core.WebReconWordlistVaultCreds,
		CredListMode:   core.WebReconCredModePasswords,
		AutoCalibrate:  true,
		Concurrency:    2,
	}, RunOptions{
		LockoutMaxAttempts: 2,
		ResolveVaultCreds: func(engagementID string, mode core.WebReconCredListMode) ([]core.WebReconCredCandidate, string, error) {
			if engagementID != "eng-1" || mode != core.WebReconCredModePasswords {
				return nil, "", fmt.Errorf("unexpected resolver args: %q %q", engagementID, mode)
			}
			return []core.WebReconCredCandidate{
				{Payload: "WrongPass1", DisplayLabel: "[Vault: Decoy]", IsSecret: true},
				{Payload: "SuperSecret!", DisplayLabel: "[Vault: Web Admin]", IsSecret: true},
			}, "Engagement Creds: Passwords (2, masked)", nil
		},
	})
	if err != nil {
		t.Fatalf("StartScan failed: %v", err)
	}

	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	snap, err := eng.WaitScan(ctx, st.ScanID)
	if err != nil {
		t.Fatalf("WaitScan failed: %v", err)
	}

	if snap.Status.LockoutWarning == "" || !strings.Contains(snap.Status.LockoutWarning, "Engagement Credential Pool") {
		t.Fatalf("expected Engagement Credential Pool lockout warning, got %q", snap.Status.LockoutWarning)
	}
	if len(snap.Findings) != 1 {
		t.Fatalf("expected 1 finding, got %d: %#v", len(snap.Findings), snap.Findings)
	}
	hit := snap.Findings[0]
	if hit.Input != "[Vault: Web Admin]" {
		t.Fatalf("expected masked input label, got %q", hit.Input)
	}
	if strings.Contains(hit.Input, "SuperSecret!") ||
		strings.Contains(hit.Target, "SuperSecret!") ||
		strings.Contains(hit.RawHeaders, "SuperSecret!") ||
		strings.Contains(hit.BodyPreview, "SuperSecret!") {
		t.Fatalf("secret leaked in finding snapshot: %#v", hit)
	}
	if hit.Headers != nil {
		for _, vals := range hit.Headers {
			for _, v := range vals {
				if strings.Contains(v, "SuperSecret!") {
					t.Fatalf("secret leaked in Headers map: %#v", hit.Headers)
				}
			}
		}
	}
}
