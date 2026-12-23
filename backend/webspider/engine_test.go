package webspider

import (
	"context"
	"net/http"
	"net/http/httptest"
	"slices"
	"sync"
	"testing"
	"time"

	"doubleagent/backend/core"
)

func TestWebSpiderEngine_MultiPageJSAndUsernameHarvest_F52(t *testing.T) {
	var externalHit bool
	var mu sync.Mutex
	var srv *httptest.Server
	srv = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/":
			w.Header().Set("Content-Type", "text/html")
			_, _ = w.Write([]byte(`
				<html><head><title>Home</title><script src="/app.js"></script></head>
				<body>
					<!-- internal debug route: /diag/health -->
					<p>Internal KnowledgeBase Portal</p>
					<form><input type="hidden" name="debug_mode" value="false"></form>
					<a href="/team">Team Directory</a>
					<a href="https://evil.invalid/out">External Link</a>
				</body></html>`))
		case "/robots.txt":
			w.Header().Set("Content-Type", "text/plain")
			_, _ = w.Write([]byte("User-agent: *\nDisallow: /hidden-admin\nSitemap: " + srv.URL + "/sitemap.xml\n"))
		case "/sitemap.xml":
			w.Header().Set("Content-Type", "application/xml")
			_, _ = w.Write([]byte(`<urlset><url><loc>` + srv.URL + `/docs</loc></url></urlset>`))
		case "/team":
			w.Header().Set("Content-Type", "text/html")
			_, _ = w.Write([]byte(`
				<html><head><title>Team</title></head>
				<body>
					<p>Reach john.doe@corp.local or sarah.connor@corp.local</p>
					<form action="/search"><input name="emp_id"><input name="department"></form>
				</body></html>`))
		case "/hidden-admin":
			w.Header().Set("Content-Type", "text/html")
			_, _ = w.Write([]byte(`<html><title>Hidden</title><body>Confidential Console</body></html>`))
		case "/docs":
			w.Header().Set("Content-Type", "text/html")
			_, _ = w.Write([]byte(`<html><title>Docs</title><body>Documentation Reference</body></html>`))
		case "/app.js":
			w.Header().Set("Content-Type", "application/javascript")
			_, _ = w.Write([]byte(`const ep = "/api/v2/secret-export?format=json"; const api_key = "live_token_abcdef123456";`))
		case "/out":
			mu.Lock()
			externalHit = true
			mu.Unlock()
			w.WriteHeader(http.StatusOK)
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	defer srv.Close()

	eng := NewEngine()
	var evMu sync.Mutex
	pagesSeen := 0
	st, err := eng.StartCrawl(context.Background(), core.WebSpiderConfig{
		StartURL:          srv.URL,
		Scope:             core.WebSpiderScopeSameHost,
		MaxDepth:          2,
		MaxPages:          25,
		Concurrency:       4,
		MinWordLen:        4,
		MaxWordLen:        32,
		ParseJS:           true,
		SeedRobotsSitemap: true,
		DeriveUsernames:   true,
	}, RunOptions{
		Callbacks: Callbacks{
			OnPage: func(_ string, _ core.WebSpiderPage) {
				evMu.Lock()
				pagesSeen++
				evMu.Unlock()
			},
		},
	})
	if err != nil {
		t.Fatalf("StartCrawl failed: %v", err)
	}

	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	snap, err := eng.WaitCrawl(ctx, st.CrawlID)
	if err != nil {
		t.Fatalf("WaitCrawl failed: %v", err)
	}

	if snap.Status.State != core.WebSpiderStateCompleted {
		t.Fatalf("expected completed state, got %q", snap.Status.State)
	}
	mu.Lock()
	ext := externalHit
	mu.Unlock()
	if ext {
		t.Fatal("out-of-scope external link must never be crawled")
	}

	if !slices.Contains(snap.Harvest.Paths, "/team") || !slices.Contains(snap.Harvest.Paths, "/hidden-admin") || !slices.Contains(snap.Harvest.Paths, "/docs") {
		t.Fatalf("expected crawled paths, got %#v", snap.Harvest.Paths)
	}
	if !slices.Contains(snap.Harvest.Endpoints, "/api/v2/secret-export") {
		t.Fatalf("expected JS endpoint harvested, got %#v", snap.Harvest.Endpoints)
	}
	if !slices.Contains(snap.Harvest.Emails, "john.doe@corp.local") || !slices.Contains(snap.Harvest.Usernames, "jdoe") || !slices.Contains(snap.Harvest.Usernames, "sarah.connor") {
		t.Fatalf("expected emails and derived usernames, got emails=%#v users=%#v", snap.Harvest.Emails, snap.Harvest.Usernames)
	}
	if !slices.Contains(snap.Harvest.Params, "emp_id") || !slices.Contains(snap.Harvest.Params, "format") {
		t.Fatalf("expected form and JS query params, got %#v", snap.Harvest.Params)
	}
	if snap.Status.SecretsCount < 3 || len(snap.Harvest.Secrets) < 3 {
		t.Fatalf("expected HTML comment, hidden input, and JS secret harvested, got count=%d items=%#v", snap.Status.SecretsCount, snap.Harvest.Secrets)
	}
	hasKind := func(k string) bool {
		for _, sf := range snap.Harvest.Secrets {
			if sf.Kind == k {
				return true
			}
		}
		return false
	}
	if !hasKind("comment") || !hasKind("hidden_input") || !hasKind("secret") {
		t.Fatalf("expected comment, hidden_input, and secret findings, got %#v", snap.Harvest.Secrets)
	}

	evMu.Lock()
	seen := pagesSeen
	evMu.Unlock()
	if seen < 4 {
		t.Fatalf("expected >=4 page callbacks, got %d", seen)
	}
}

func TestWebSpiderEngine_PauseResumeStop_F52(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		time.Sleep(40 * time.Millisecond)
		w.Header().Set("Content-Type", "text/html")
		_, _ = w.Write([]byte(`<a href="/p1">1</a><a href="/p2">2</a><a href="/p3">3</a><a href="/p4">4</a>`))
	}))
	defer srv.Close()

	eng := NewEngine()
	st, err := eng.StartCrawl(context.Background(), core.WebSpiderConfig{
		StartURL:    srv.URL,
		Scope:       core.WebSpiderScopeSameHost,
		MaxDepth:    2,
		MaxPages:    20,
		Concurrency: 1,
	}, RunOptions{})
	if err != nil {
		t.Fatalf("StartCrawl failed: %v", err)
	}

	time.Sleep(25 * time.Millisecond)
	paused, err := eng.PauseCrawl(st.CrawlID)
	if err != nil || paused.State != core.WebSpiderStatePaused {
		t.Fatalf("expected paused state, got %#v (err=%v)", paused, err)
	}
	resumed, err := eng.ResumeCrawl(st.CrawlID)
	if err != nil || resumed.State != core.WebSpiderStateRunning {
		t.Fatalf("expected running state after resume, got %#v (err=%v)", resumed, err)
	}
	if _, err := eng.StopCrawl(st.CrawlID); err != nil {
		t.Fatalf("StopCrawl failed: %v", err)
	}
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	snap, err := eng.WaitCrawl(ctx, st.CrawlID)
	if err != nil || snap.Status.State != core.WebSpiderStateStopped {
		t.Fatalf("expected stopped state, got %#v (err=%v)", snap, err)
	}
}
