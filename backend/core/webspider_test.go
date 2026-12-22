package core

import (
	"net/url"
	"slices"
	"testing"
)

func TestWebSpiderConfigAndScope_F52(t *testing.T) {
	if _, err := NormalizeWebSpiderConfig(WebSpiderConfig{StartURL: "ftp://example.com"}); err == nil {
		t.Fatal("expected non-http(s) start URL to fail validation")
	}

	cfg, err := NormalizeWebSpiderConfig(WebSpiderConfig{
		StartURL:    "10.10.10.5:8080",
		MaxDepth:    99,
		MaxPages:    99999,
		Concurrency: 999,
		MinWordLen:  1,
		MaxWordLen:  200,
	})
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if cfg.StartURL != "http://10.10.10.5:8080" || cfg.Scope != WebSpiderScopeSameHost {
		t.Fatalf("unexpected normalized target/scope: %#v", cfg)
	}
	if cfg.MaxDepth != WebSpiderMaxDepthLimit || cfg.MaxPages != WebSpiderMaxPagesLimit || cfg.Concurrency != WebSpiderMaxConcurrency {
		t.Fatalf("expected bounds clamped, got %#v", cfg)
	}
	if cfg.MinWordLen != 2 || cfg.MaxWordLen != 64 {
		t.Fatalf("expected word length bounds clamped, got min=%d max=%d", cfg.MinWordLen, cfg.MaxWordLen)
	}

	seed, _ := url.Parse("https://portal.corp.local/")
	sameHost, _ := url.Parse("https://portal.corp.local/admin")
	siblingSub, _ := url.Parse("https://api.corp.local/v1")
	external, _ := url.Parse("https://evil.example.com/phish")
	imgAsset, _ := url.Parse("https://portal.corp.local/img/logo.png")

	if !IsURLInSpiderScope(seed, sameHost, WebSpiderScopeSameHost) {
		t.Fatal("expected same-host URL in scope")
	}
	if IsURLInSpiderScope(seed, siblingSub, WebSpiderScopeSameHost) {
		t.Fatal("expected sibling subdomain out of same-host scope")
	}
	if !IsURLInSpiderScope(seed, siblingSub, WebSpiderScopeSameDomain) {
		t.Fatal("expected sibling subdomain in same-domain scope")
	}
	if IsURLInSpiderScope(seed, external, WebSpiderScopeSameDomain) {
		t.Fatal("expected external domain out of scope")
	}
	if IsCrawlablePageURL(imgAsset) {
		t.Fatal("expected .png asset to be skipped")
	}
}

func TestWebSpiderHTMLJSAndRobotsExtraction_F52(t *testing.T) {
	base, _ := url.Parse("https://portal.corp.local/app/")
	rawHTML := `
		<html>
		<head><title>Corp Portal — Login</title><script src="/static/app.js"></script></head>
		<body>
			<!-- secret internal comment hiddenword -->
			<p>Welcome to DoubleAgent Enterprise Security Platform! Contact john.doe@corp.local or icon@2x.png.</p>
			<a href="/team?tab=staff&amp;dept=sec">Team</a>
			<a href="mailto:alice_smith@corp.local?subject=hi">Alice</a>
			<form action="/login" method="POST">
				<input name="username" type="text">
				<select name="tenant_id"></select>
			</form>
			<script>const secretVar = "ignoredScriptWord";</script>
		</body>
		</html>`

	res := ExtractHTMLArtifacts(base, rawHTML, 4, 32)
	if res.Title != "Corp Portal — Login" {
		t.Fatalf("unexpected title: %q", res.Title)
	}
	if !slices.Contains(res.ScriptURLs, "https://portal.corp.local/static/app.js") {
		t.Fatalf("expected script URL extracted, got %#v", res.ScriptURLs)
	}
	if !slices.Contains(res.Params, "username") || !slices.Contains(res.Params, "tenant_id") || !slices.Contains(res.Params, "dept") {
		t.Fatalf("expected form/query params extracted, got %#v", res.Params)
	}
	if !slices.Contains(res.Emails, "john.doe@corp.local") || !slices.Contains(res.Emails, "alice_smith@corp.local") {
		t.Fatalf("expected emails extracted, got %#v", res.Emails)
	}
	if slices.Contains(res.Emails, "icon@2x.png") {
		t.Fatalf("image filename should not be treated as email: %#v", res.Emails)
	}
	if res.Words["enterprise"] != 1 || res.Words["ignoredscriptword"] != 0 || res.Words["hiddenword"] != 0 {
		t.Fatalf("unexpected word tokenization: %#v", res.Words)
	}

	jsRes := ExtractJSArtifacts(base, `fetch("/api/v2/users?role=admin"); const mail = "ops-bot@corp.local";`)
	if !slices.Contains(jsRes.Endpoints, "/api/v2/users") {
		t.Fatalf("expected JS endpoint extracted, got %#v", jsRes.Endpoints)
	}
	if !slices.Contains(jsRes.Params, "role") {
		t.Fatalf("expected JS query param extracted, got %#v", jsRes.Params)
	}
	if !slices.Contains(jsRes.Emails, "ops-bot@corp.local") {
		t.Fatalf("expected JS email extracted, got %#v", jsRes.Emails)
	}

	paths, sitemaps := ParseRobotsTxt(base, "User-agent: *\nDisallow: /internal/\nDisallow: /secret/*\nSitemap: /sitemap.xml\n")
	if !slices.Contains(paths, "/internal/") || !slices.Contains(paths, "/secret/") {
		t.Fatalf("unexpected robots paths: %#v", paths)
	}
	if !slices.Contains(sitemaps, "https://portal.corp.local/sitemap.xml") {
		t.Fatalf("unexpected robots sitemaps: %#v", sitemaps)
	}

	locs := ParseSitemapXML(`<urlset><url><loc>https://portal.corp.local/docs</loc></url></urlset>`)
	if len(locs) != 1 || locs[0] != "https://portal.corp.local/docs" {
		t.Fatalf("unexpected sitemap locs: %#v", locs)
	}
}

func TestWebSpiderEmailToUsernameDerivationAndBuckets_F52(t *testing.T) {
	users := DeriveUsernamesFromEmails([]string{"John.Doe@corp.local", "admin@corp.local"})
	for _, want := range []string{"john.doe", "jdoe", "j.doe", "johndoe", "john", "doe", "admin"} {
		if !slices.Contains(users, want) {
			t.Fatalf("expected derived username %q in %#v", want, users)
		}
	}

	harvest := WebSpiderHarvest{
		Paths:     []string{"/admin", "/team/profile"},
		Words:     []WebSpiderWordStat{{Word: "portal", Count: 5}, {Word: "billing", Count: 2}},
		Usernames: users,
		Params:    []string{"user_id"},
	}

	pWords, pCat, err := BuildSpiderWordlistEntries(harvest, "paths", 1)
	if err != nil || pCat != "subdir" || len(pWords) != 1 || pWords[0] != "admin" {
		t.Fatalf("unexpected paths bucket export: words=%#v cat=%q err=%v", pWords, pCat, err)
	}
	uWords, uCat, err := BuildSpiderWordlistEntries(harvest, "usernames", 0)
	if err != nil || uCat != "usernames" || !slices.Contains(uWords, "jdoe") {
		t.Fatalf("unexpected usernames bucket export: words=%#v cat=%q err=%v", uWords, uCat, err)
	}
}
