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

func TestWebSpiderSecretsCommentsAndHiddenInputs_F52(t *testing.T) {
	base, _ := url.Parse("https://portal.corp.local/")
	sampleJWT := "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c"
	rawHTML := `
		<html><body>
			<!-- TODO: remove staging backup /backup.tar.gz -->
			<!--[if IE 9]>skip me<![endif]-->
			<!-- x -->
			<form>
				<input type="hidden" name="is_admin" value="0">
				<input type="text" name="visible_field" value="abc">
			</form>
			<script>
				const awsKey = "AKIAIOSFODNN7EXAMPLE";
				const badPlaceholder = "changeme123";
				const api_key = "prod_9f8e7d6c5b4a3210";
				const password = "changeme_please";
				const jwt = "` + sampleJWT + `";
				const internalApi = "http://10.20.30.40:8080/internal/metrics";
				const selfRef = "https://portal.corp.local/self";
				const pem = "-----BEGIN RSA PRIVATE KEY-----";
			</script>
		</body></html>`

	res := ExtractHTMLArtifacts(base, rawHTML, 4, 32)
	hasFinding := func(kind, rule, needle string) bool {
		for _, f := range res.Secrets {
			if f.Kind == kind && f.Rule == rule && len(needle) > 0 && containsSub(f.Value, needle) {
				return true
			}
		}
		return false
	}

	if !hasFinding("comment", "HTML Comment", "TODO: remove staging backup") {
		t.Fatalf("expected HTML comment captured, got %#v", res.Secrets)
	}
	for _, f := range res.Secrets {
		if containsSub(f.Value, "skip me") {
			t.Fatalf("expected IE conditional comment filtered out, got %#v", f)
		}
		if containsSub(f.Value, "changeme_please") {
			t.Fatalf("expected placeholder secret filtered out, got %#v", f)
		}
		if containsSub(f.Value, "portal.corp.local/self") {
			t.Fatalf("expected self URL skipped, got %#v", f)
		}
	}
	if !hasFinding("hidden_input", "Hidden Input", "is_admin=0") {
		t.Fatalf("expected hidden input captured, got %#v", res.Secrets)
	}
	if !hasFinding("secret", "AWS Access Key", "AKIAIOSFODNN7EXAMPLE") {
		t.Fatalf("expected AWS key captured, got %#v", res.Secrets)
	}
	if !hasFinding("secret", "JWT Token", sampleJWT) {
		t.Fatalf("expected JWT captured, got %#v", res.Secrets)
	}
	if !hasFinding("secret", "Private Key Header", "BEGIN RSA PRIVATE KEY") {
		t.Fatalf("expected PEM header captured, got %#v", res.Secrets)
	}
	if !hasFinding("secret", "JS Secret Assignment", "api_key=prod_9f8e7d6c5b4a3210") {
		t.Fatalf("expected JS secret assignment captured, got %#v", res.Secrets)
	}
	if !hasFinding("internal_url", "Internal URL", "http://10.20.30.40:8080/internal/metrics") {
		t.Fatalf("expected internal URL captured, got %#v", res.Secrets)
	}

	// Self-host URL must be skipped even when baseURL itself is a local IP
	localBase, _ := url.Parse("http://127.0.0.1:8080/")
	jsRes := ExtractJSArtifacts(localBase, `const a="http://127.0.0.1:8080/self"; const b="http://10.9.8.7/secret";`)
	if len(jsRes.Secrets) != 1 || jsRes.Secrets[0].Value != "http://10.9.8.7/secret" {
		t.Fatalf("expected only non-self internal URL in JS, got %#v", jsRes.Secrets)
	}

	// Export bucket works
	vals, cat, err := BuildSpiderWordlistEntries(WebSpiderHarvest{Secrets: res.Secrets}, "secrets", 50)
	if err != nil || cat != "custom" || len(vals) == 0 {
		t.Fatalf("expected secrets bucket export, got len=%d cat=%q err=%v", len(vals), cat, err)
	}
}

func containsSub(s, sub string) bool {
	return len(s) >= len(sub) && (s == sub || indexSub(s, sub) >= 0)
}

func indexSub(s, sub string) int {
	for i := 0; i+len(sub) <= len(s); i++ {
		if s[i:i+len(sub)] == sub {
			return i
		}
	}
	return -1
}
