package core

import (
	"strings"
	"testing"
)

func TestWebReconConfigValidationAndNormalization_F51(t *testing.T) {
	// Subdir valid + defaults & clamping
	cfg, err := NormalizeWebReconConfig(WebReconScanConfig{
		Mode:           WebReconModeSubdir,
		Target:         "10.10.10.5:8080/app",
		WordlistSource: WebReconWordlistBuiltin,
		Extensions:     []string{"php, .bak", "JSON", "invalid/ext"},
		Recursion:      true,
		RecursionDepth: 99,
		Concurrency:    999,
		TimeoutSec:     999,
		AutoCalibrate:  true,
	})
	if err != nil {
		t.Fatalf("expected valid subdir config, got error: %v", err)
	}
	if cfg.Target != "http://10.10.10.5:8080/app" {
		t.Fatalf("expected http scheme auto-prefix, got %q", cfg.Target)
	}
	if cfg.Concurrency != WebReconMaxConcurrency {
		t.Fatalf("expected concurrency clamped to %d, got %d", WebReconMaxConcurrency, cfg.Concurrency)
	}
	if cfg.RecursionDepth != WebReconMaxRecursionDepth {
		t.Fatalf("expected recursionDepth clamped to %d, got %d", WebReconMaxRecursionDepth, cfg.RecursionDepth)
	}
	if len(cfg.Extensions) != 3 || cfg.Extensions[0] != ".php" || cfg.Extensions[1] != ".bak" || cfg.Extensions[2] != ".JSON" {
		t.Fatalf("unexpected normalized extensions: %#v", cfg.Extensions)
	}

	// Subdomain mode normalizes domain and DNS server
	subCfg, err := NormalizeWebReconConfig(WebReconScanConfig{
		Mode:           WebReconModeSubdomain,
		Target:         "https://CORP.LOCAL/path",
		DnsServer:      "10.10.10.2",
		WordlistSource: WebReconWordlistCustom,
		CustomWords:    []string{"# comment", "admin", "  api  "},
	})
	if err != nil {
		t.Fatalf("expected valid subdomain config, got error: %v", err)
	}
	if subCfg.Domain != "corp.local" || subCfg.DnsServer != "10.10.10.2:53" {
		t.Fatalf("unexpected subdomain normalization: domain=%q dns=%q", subCfg.Domain, subCfg.DnsServer)
	}
	if len(subCfg.CustomWords) != 2 {
		t.Fatalf("expected 2 cleaned custom words, got %#v", subCfg.CustomWords)
	}

	// Fuzz mode requires FUZZ marker
	if _, err := NormalizeWebReconConfig(WebReconScanConfig{
		Mode:           WebReconModeFuzz,
		Target:         "https://example.com/api?id=1",
		WordlistSource: WebReconWordlistBuiltin,
	}); err == nil {
		t.Fatal("expected fuzz mode without FUZZ marker to fail validation")
	}

	// Fuzz mode with FUZZ in header is valid
	if _, err := NormalizeWebReconConfig(WebReconScanConfig{
		Mode:           WebReconModeFuzz,
		Target:         "https://example.com/api",
		Headers:        []ApiKeyValue{{Key: "X-Role", Value: "FUZZ", Enabled: true}},
		WordlistSource: WebReconWordlistBuiltin,
	}); err != nil {
		t.Fatalf("expected fuzz mode with FUZZ in header to pass, got: %v", err)
	}

	// VHost mode requires root domain
	if _, err := NormalizeWebReconConfig(WebReconScanConfig{
		Mode:           WebReconModeVHost,
		Target:         "http://10.10.10.5",
		WordlistSource: WebReconWordlistBuiltin,
	}); err == nil {
		t.Fatal("expected vhost mode with IP target and empty domain to fail validation")
	}
}

func TestWebReconSubdirExpansionAndFilters_F51(t *testing.T) {
	cands := ExpandSubdirCandidates("admin/", []string{"login", "config.php", "images/", "#comment", "login"}, []string{".php", "bak"})
	want := []string{
		"admin/login",
		"admin/login.php",
		"admin/login.bak",
		"admin/config.php",
		"admin/images/",
	}
	if len(cands) != len(want) {
		t.Fatalf("expected %d candidates %v, got %d: %v", len(want), want, len(cands), cands)
	}
	for i := range want {
		if cands[i] != want[i] {
			t.Fatalf("candidate[%d]: want %q, got %q", i, want[i], cands[i])
		}
	}

	size, words, lines := CountResponseMetrics([]byte("hello world\nsecond line\n"))
	if size != 24 || words != 4 || lines != 2 {
		t.Fatalf("unexpected metrics: size=%d words=%d lines=%d", size, words, lines)
	}

	cf, err := CompileWebReconFilter(WebReconFilter{
		MatchStatus:  []int{200, 301},
		FilterSizes:  []int64{404},
		FilterRegex:  `Page\s+Not\s+Found`,
		MatchRegex:   `Dashboard|Admin`,
	})
	if err != nil {
		t.Fatalf("filter compile failed: %v", err)
	}
	if !cf.Matches(200, 1200, 100, 20, "<h1>Admin Panel</h1>") {
		t.Fatal("expected Admin Panel 200 to match")
	}
	if cf.Matches(200, 404, 100, 20, "<h1>Admin Panel</h1>") {
		t.Fatal("expected filtered size 404 to be excluded")
	}
	if cf.Matches(200, 1200, 100, 20, "Admin Page Not Found") {
		t.Fatal("expected filter regex to exclude soft 404")
	}
	if cf.Matches(403, 1200, 100, 20, "Admin") {
		t.Fatal("expected non-matched status 403 to be excluded")
	}
}

func TestWebReconAutoCalibrationHttpAndDns_F51(t *testing.T) {
	// Static soft-404 calibration
	staticRules := BuildHttpCalibrationRules([]WebReconProbeSample{
		{InputLen: 12, StatusCode: 200, SizeBytes: 1450, Words: 120, Lines: 30},
		{InputLen: 18, StatusCode: 200, SizeBytes: 1450, Words: 120, Lines: 30},
	})
	if len(staticRules) != 1 {
		t.Fatalf("expected 1 static calibration rule, got %d", len(staticRules))
	}
	if !MatchesHttpCalibration(staticRules, 200, 1450, 5, 120, 30) {
		t.Fatal("expected static soft-404 to match calibration")
	}
	if MatchesHttpCalibration(staticRules, 200, 2500, 5, 220, 45) {
		t.Fatal("expected genuine hit to bypass static calibration")
	}

	// Reflected-path soft-404 calibration (size varies by len(input))
	reflectedRules := BuildHttpCalibrationRules([]WebReconProbeSample{
		{InputLen: 10, StatusCode: 200, SizeBytes: 110, Words: 14, Lines: 4},
		{InputLen: 22, StatusCode: 200, SizeBytes: 122, Words: 14, Lines: 4},
	})
	if len(reflectedRules) != 1 || !reflectedRules[0].MatchAdjustedSize {
		t.Fatalf("expected reflected adjusted-size calibration rule, got %#v", reflectedRules)
	}
	if !MatchesHttpCalibration(reflectedRules, 200, 105, 5, 14, 4) {
		t.Fatal("expected reflected soft-404 with input len 5 (size 105) to match calibration")
	}
	if MatchesHttpCalibration(reflectedRules, 200, 340, 5, 40, 10) {
		t.Fatal("expected real endpoint to bypass reflected calibration")
	}

	// Wildcard DNS calibration
	dnsRules := BuildDnsWildcardRules([][]string{
		{"A 10.10.10.99", "CNAME catchall.corp.local"},
		{"A 10.10.10.99"},
	})
	if !MatchesDnsWildcard(dnsRules, []string{"A 10.10.10.99"}) {
		t.Fatal("expected wildcard IP to be filtered")
	}
	if MatchesDnsWildcard(dnsRules, []string{"A 10.10.10.42"}) {
		t.Fatal("expected unique subdomain IP to pass wildcard filter")
	}
}

func TestWebReconCommandExportRedactsSecrets_F51(t *testing.T) {
	cfg := WebReconScanConfig{
		Mode:           WebReconModeVHost,
		Target:         "https://10.10.10.15",
		Domain:         "corp.local",
		WordlistSource: WebReconWordlistFile,
		WordlistPath:   "/usr/share/seclists/Discovery/DNS/subdomains-top1million-5000.txt",
		Headers: []ApiKeyValue{
			{Key: "Authorization", Value: "Bearer super-secret-token", Enabled: true},
			{Key: "X-Custom", Value: "value", Enabled: true},
		},
		AutoCalibrate: true,
		Concurrency:   25,
		Filter: WebReconFilter{
			FilterStatus: []int{404},
			FilterSizes:  []int64{1234},
		},
	}

	ffufCmd, err := BuildWebReconCommandExport(cfg, "ffuf")
	if err != nil {
		t.Fatalf("ffuf export failed: %v", err)
	}
	if strings.Contains(ffufCmd, "super-secret-token") {
		t.Fatalf("ffuf export leaked secret token: %s", ffufCmd)
	}
	if !strings.Contains(ffufCmd, "Host: FUZZ.corp.local") || !strings.Contains(ffufCmd, "-ac") || !strings.Contains(ffufCmd, "-fs 1234") {
		t.Fatalf("unexpected ffuf command: %s", ffufCmd)
	}

	curlCmd, err := BuildWebReconCommandExport(cfg, "curl")
	if err != nil {
		t.Fatalf("curl export failed: %v", err)
	}
	if strings.Contains(curlCmd, "super-secret-token") {
		t.Fatalf("curl export leaked secret token: %s", curlCmd)
	}
	if !strings.Contains(curlCmd, "Host: FUZZ.corp.local") {
		t.Fatalf("unexpected curl command: %s", curlCmd)
	}
}

func TestWebReconCustomWordlistNormalization_F51(t *testing.T) {
	// Reject empty name
	if _, err := NormalizeWebReconWordlistRecord(WebReconWordlistRecord{
		Name:  "   ",
		Words: []string{"admin"},
	}); err == nil {
		t.Fatal("expected empty wordlist name to fail validation")
	}

	// Reject empty/comment-only words
	if _, err := NormalizeWebReconWordlistRecord(WebReconWordlistRecord{
		Name:  "Empty",
		Words: []string{"", "   ", "# comment"},
	}); err == nil {
		t.Fatal("expected comment-only wordlist to fail validation")
	}

	// Default category/source + dedupe + comment stripping
	norm, err := NormalizeWebReconWordlistRecord(WebReconWordlistRecord{
		ID:           "  wl-1 ",
		EngagementID: " eng-1 ",
		Name:         "  Portal Paths ",
		Words:        []string{"# header", "admin", " api ", "admin", "", "login"},
	})
	if err != nil {
		t.Fatalf("expected valid wordlist normalization, got: %v", err)
	}
	if norm.ID != "wl-1" || norm.EngagementID != "eng-1" || norm.Name != "Portal Paths" {
		t.Fatalf("unexpected trimmed metadata: %#v", norm)
	}
	if norm.Category != "custom" || norm.Source != "manual" {
		t.Fatalf("expected defaults custom/manual, got %q/%q", norm.Category, norm.Source)
	}
	if len(norm.Words) != 3 || norm.Words[0] != "admin" || norm.Words[1] != "api" || norm.Words[2] != "login" {
		t.Fatalf("unexpected deduplicated words: %#v", norm.Words)
	}

	// Preserve spider provenance & usernames category
	spider, err := NormalizeWebReconWordlistRecord(WebReconWordlistRecord{
		Name:     "Crawled Staff Usernames",
		Category: "USERNAMES",
		Source:   "SPIDER",
		Words:    []string{"j.doe", "a.smith", "j.doe"},
	})
	if err != nil {
		t.Fatalf("expected spider wordlist to normalize cleanly, got: %v", err)
	}
	if spider.Category != "usernames" || spider.Source != "spider" || len(spider.Words) != 2 {
		t.Fatalf("unexpected spider record: %#v", spider)
	}
}
