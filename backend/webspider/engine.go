package webspider

import (
	"bytes"
	"context"
	"crypto/tls"
	"encoding/base64"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"sort"
	"strings"
	"sync"
	"sync/atomic"
	"time"
	"unicode/utf8"

	"doubleagent/backend/apiclient"
	"doubleagent/backend/core"
	"golang.org/x/net/proxy"
)

const (
	maxResponseBytes     = 1024 * 1024 // 1 MiB cap per page or JS file
	maxStoredCrawls      = 15
	progressEmitInterval = 250 * time.Millisecond
)

// Callbacks receives live crawl events from the spider engine (wired to Wails/RemoteDaemon EventHub).
type Callbacks struct {
	OnPage     func(crawlID string, page core.WebSpiderPage)
	OnProgress func(status core.WebSpiderStatus)
	OnStatus   func(status core.WebSpiderStatus)
}

// RunOptions supplies runtime route and secret resolvers to Engine.StartCrawl (F-52).
type RunOptions struct {
	ResolveSecret apiclient.SecretResolver
	LookupAuth    apiclient.AuthLookup
	ResolveRoute  apiclient.RouteResolver
	Callbacks     Callbacks
}

// Engine manages concurrent pure-Go BFS web crawls and wordlist harvesting (F-52).
type Engine struct {
	DialContext func(ctx context.Context, network, addr string) (net.Conn, error)

	mu       sync.Mutex
	crawls   map[string]*activeCrawl
	order    []string
	crawlSeq uint64
}

type crawlQueueItem struct {
	url   string
	depth int
}

type activeCrawl struct {
	mu           sync.Mutex
	id           string
	config       core.WebSpiderConfig // redacted snapshot
	status       core.WebSpiderStatus
	pages        []core.WebSpiderPage
	wordCounts   map[string]int
	pathsSet     map[string]struct{}
	emailsSet    map[string]struct{}
	usernamesSet map[string]struct{}
	paramsSet    map[string]struct{}
	subdomsSet   map[string]struct{}
	endpointsSet map[string]struct{}
	secretsSet   map[string]core.WebSpiderSecretFinding
	startedAt    time.Time
	cancel       context.CancelFunc
	pauseMu      sync.Mutex
	pauseCond    *sync.Cond
	paused       bool
	stoppedByUsr bool
	doneCh       chan struct{}
}

// NewEngine initializes a Web Spider & Wordlist Harvester engine (F-52).
func NewEngine() *Engine {
	return &Engine{
		crawls: make(map[string]*activeCrawl),
	}
}

// StartCrawl validates config, registers the crawl, and begins BFS harvesting asynchronously (F-52).
func (e *Engine) StartCrawl(parentCtx context.Context, rawCfg core.WebSpiderConfig, opts RunOptions) (*core.WebSpiderStatus, error) {
	cfg, err := core.NormalizeWebSpiderConfig(rawCfg)
	if err != nil {
		return nil, err
	}

	varsMap := buildVarsMap(cfg.Variables)
	resolvedStart, err := apiclient.ResolveTemplateString(cfg.StartURL, varsMap, opts.ResolveSecret)
	if err != nil {
		return nil, fmt.Errorf("resolve start URL template: %w", err)
	}
	cfg.StartURL = resolvedStart
	seedURL, err := url.Parse(cfg.StartURL)
	if err != nil {
		return nil, err
	}

	routeTarget := apiclient.ProxyTarget{Label: "Direct", Kind: "direct"}
	if opts.ResolveRoute != nil && strings.TrimSpace(cfg.RouteID) != "" {
		rt, rErr := opts.ResolveRoute(cfg.RouteID)
		if rErr != nil {
			return nil, fmt.Errorf("resolve route: %w", rErr)
		}
		routeTarget = rt
	} else if strings.HasPrefix(strings.ToLower(strings.TrimSpace(cfg.RouteID)), "socks5://") {
		addr := strings.TrimPrefix(strings.TrimSpace(cfg.RouteID), "socks5://")
		routeTarget = apiclient.ProxyTarget{Label: "socks5://" + addr, Kind: "socks5", Address: addr}
	}

	resolvedHeaders, err := resolveStaticHeaders(cfg.Headers, varsMap, opts.ResolveSecret)
	if err != nil {
		return nil, fmt.Errorf("resolve headers: %w", err)
	}
	authKey, authVal, err := resolveAuthHeader(cfg.Auth, varsMap, opts.ResolveSecret, opts.LookupAuth)
	if err != nil {
		return nil, fmt.Errorf("resolve auth: %w", err)
	}

	crawlID := strings.TrimSpace(cfg.CrawlID)
	if crawlID == "" {
		seq := atomic.AddUint64(&e.crawlSeq, 1)
		crawlID = fmt.Sprintf("ws-%d-%d", time.Now().UnixMilli(), seq)
	}
	cfg.CrawlID = crawlID

	if parentCtx == nil {
		parentCtx = context.Background()
	}
	runCtx, cancel := context.WithCancel(parentCtx)
	now := time.Now().UTC()

	crawl := &activeCrawl{
		id:           crawlID,
		config:       core.RedactWebSpiderConfig(cfg),
		startedAt:    now,
		cancel:       cancel,
		doneCh:       make(chan struct{}),
		pages:        make([]core.WebSpiderPage, 0, 32),
		wordCounts:   make(map[string]int),
		pathsSet:     make(map[string]struct{}),
		emailsSet:    make(map[string]struct{}),
		usernamesSet: make(map[string]struct{}),
		paramsSet:    make(map[string]struct{}),
		subdomsSet:   make(map[string]struct{}),
		endpointsSet: make(map[string]struct{}),
		secretsSet:   make(map[string]core.WebSpiderSecretFinding),
		status: core.WebSpiderStatus{
			CrawlID:   crawlID,
			StartURL:  cfg.StartURL,
			Scope:     cfg.Scope,
			State:     core.WebSpiderStatePending,
			RouteUsed: routeTarget.Label,
			MaxPages:  cfg.MaxPages,
			StartedAt: now.Format(time.RFC3339),
			UpdatedAt: now.Format(time.RFC3339),
		},
	}
	crawl.pauseCond = sync.NewCond(&crawl.pauseMu)

	e.mu.Lock()
	if old, exists := e.crawls[crawlID]; exists {
		old.stop()
	}
	e.crawls[crawlID] = crawl
	e.order = append(e.order, crawlID)
	e.pruneOldCrawlsLocked()
	e.mu.Unlock()

	initial := crawl.snapshotStatus()
	go e.runCrawl(runCtx, crawl, cfg, seedURL, routeTarget, resolvedHeaders, authKey, authVal, opts)
	return &initial, nil
}

// PauseCrawl pauses worker dispatch for an active crawl (F-52).
func (e *Engine) PauseCrawl(crawlID string) (*core.WebSpiderStatus, error) {
	c, err := e.getCrawl(crawlID)
	if err != nil {
		return nil, err
	}
	c.pauseMu.Lock()
	c.paused = true
	c.pauseMu.Unlock()

	c.mu.Lock()
	if c.status.State == core.WebSpiderStateRunning {
		c.status.State = core.WebSpiderStatePaused
		c.status.UpdatedAt = time.Now().UTC().Format(time.RFC3339)
	}
	st := c.status
	c.mu.Unlock()
	return &st, nil
}

// ResumeCrawl resumes a paused crawl (F-52).
func (e *Engine) ResumeCrawl(crawlID string) (*core.WebSpiderStatus, error) {
	c, err := e.getCrawl(crawlID)
	if err != nil {
		return nil, err
	}
	c.pauseMu.Lock()
	c.paused = false
	c.pauseCond.Broadcast()
	c.pauseMu.Unlock()

	c.mu.Lock()
	if c.status.State == core.WebSpiderStatePaused {
		c.status.State = core.WebSpiderStateRunning
		c.status.UpdatedAt = time.Now().UTC().Format(time.RFC3339)
	}
	st := c.status
	c.mu.Unlock()
	return &st, nil
}

// StopCrawl cancels an active crawl cleanly (F-52).
func (e *Engine) StopCrawl(crawlID string) (*core.WebSpiderStatus, error) {
	c, err := e.getCrawl(crawlID)
	if err != nil {
		return nil, err
	}
	c.stop()
	st := c.snapshotStatus()
	return &st, nil
}

// StopAll stops all active crawls during application shutdown (F-52).
func (e *Engine) StopAll() {
	e.mu.Lock()
	list := make([]*activeCrawl, 0, len(e.crawls))
	for _, c := range e.crawls {
		list = append(list, c)
	}
	e.mu.Unlock()
	for _, c := range list {
		c.stop()
	}
}

// WaitCrawl blocks until the crawl finishes or ctx expires (used in tests).
func (e *Engine) WaitCrawl(ctx context.Context, crawlID string) (*core.WebSpiderSnapshot, error) {
	c, err := e.getCrawl(crawlID)
	if err != nil {
		return nil, err
	}
	select {
	case <-c.doneCh:
		return c.snapshot(), nil
	case <-ctx.Done():
		return nil, ctx.Err()
	}
}

// GetCrawl returns a full snapshot (status, redacted config, pages, harvest buckets) for crawlID (F-52).
func (e *Engine) GetCrawl(crawlID string) (*core.WebSpiderSnapshot, error) {
	c, err := e.getCrawl(crawlID)
	if err != nil {
		return nil, err
	}
	return c.snapshot(), nil
}

// ListCrawls returns status summaries in newest-first order (F-52).
func (e *Engine) ListCrawls() []core.WebSpiderStatus {
	e.mu.Lock()
	defer e.mu.Unlock()
	out := make([]core.WebSpiderStatus, 0, len(e.order))
	for i := len(e.order) - 1; i >= 0; i-- {
		if c, ok := e.crawls[e.order[i]]; ok {
			out = append(out, c.snapshotStatus())
		}
	}
	return out
}

// DeleteCrawl stops (if active) and removes crawlID from memory (F-52).
func (e *Engine) DeleteCrawl(crawlID string) bool {
	e.mu.Lock()
	c, ok := e.crawls[crawlID]
	if !ok {
		e.mu.Unlock()
		return false
	}
	delete(e.crawls, crawlID)
	nextOrder := make([]string, 0, len(e.order))
	for _, id := range e.order {
		if id != crawlID {
			nextOrder = append(nextOrder, id)
		}
	}
	e.order = nextOrder
	e.mu.Unlock()
	c.stop()
	return true
}

func (e *Engine) getCrawl(id string) (*activeCrawl, error) {
	e.mu.Lock()
	c, ok := e.crawls[strings.TrimSpace(id)]
	e.mu.Unlock()
	if !ok {
		return nil, fmt.Errorf("web spider crawl %q not found", id)
	}
	return c, nil
}

func (e *Engine) pruneOldCrawlsLocked() {
	for len(e.order) > maxStoredCrawls {
		evictIdx := -1
		for i, id := range e.order {
			if c, ok := e.crawls[id]; ok {
				st := c.snapshotStatus().State
				if st == core.WebSpiderStateCompleted || st == core.WebSpiderStateStopped || st == core.WebSpiderStateError {
					evictIdx = i
					break
				}
			}
		}
		if evictIdx < 0 {
			break
		}
		id := e.order[evictIdx]
		delete(e.crawls, id)
		e.order = append(e.order[:evictIdx], e.order[evictIdx+1:]...)
	}
}

func (c *activeCrawl) stop() {
	c.mu.Lock()
	c.stoppedByUsr = true
	c.mu.Unlock()
	c.cancel()
	c.pauseMu.Lock()
	c.paused = false
	c.pauseCond.Broadcast()
	c.pauseMu.Unlock()
}

func (c *activeCrawl) waitIfPaused(ctx context.Context) bool {
	c.pauseMu.Lock()
	defer c.pauseMu.Unlock()
	for c.paused {
		if ctx.Err() != nil {
			return false
		}
		doneWait := make(chan struct{})
		go func() {
			select {
			case <-ctx.Done():
				c.pauseMu.Lock()
				c.pauseCond.Broadcast()
				c.pauseMu.Unlock()
			case <-doneWait:
			}
		}()
		c.pauseCond.Wait()
		close(doneWait)
	}
	return ctx.Err() == nil
}

func (c *activeCrawl) snapshotStatus() core.WebSpiderStatus {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.syncCountsLocked()
	return c.status
}

func (c *activeCrawl) snapshot() *core.WebSpiderSnapshot {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.syncCountsLocked()

	pages := make([]core.WebSpiderPage, len(c.pages))
	copy(pages, c.pages)

	words := make([]core.WebSpiderWordStat, 0, len(c.wordCounts))
	for w, cnt := range c.wordCounts {
		words = append(words, core.WebSpiderWordStat{Word: w, Count: cnt})
	}
	sort.Slice(words, func(i, j int) bool {
		if words[i].Count != words[j].Count {
			return words[i].Count > words[j].Count
		}
		return words[i].Word < words[j].Word
	})

	secretKindRank := func(kind string) int {
		switch kind {
		case "secret":
			return 0
		case "internal_url":
			return 1
		case "hidden_input":
			return 2
		default:
			return 3
		}
	}
	secrets := make([]core.WebSpiderSecretFinding, 0, len(c.secretsSet))
	for _, s := range c.secretsSet {
		secrets = append(secrets, s)
	}
	sort.Slice(secrets, func(i, j int) bool {
		ri, rj := secretKindRank(secrets[i].Kind), secretKindRank(secrets[j].Kind)
		if ri != rj {
			return ri < rj
		}
		if secrets[i].Rule != secrets[j].Rule {
			return secrets[i].Rule < secrets[j].Rule
		}
		if secrets[i].SourceURL != secrets[j].SourceURL {
			return secrets[i].SourceURL < secrets[j].SourceURL
		}
		return secrets[i].Value < secrets[j].Value
	})

	return &core.WebSpiderSnapshot{
		Status: c.status,
		Config: c.config,
		Pages:  pages,
		Harvest: core.WebSpiderHarvest{
			Paths:      sortedSetKeys(c.pathsSet),
			Words:      words,
			Emails:     sortedSetKeys(c.emailsSet),
			Usernames:  sortedSetKeys(c.usernamesSet),
			Params:     sortedSetKeys(c.paramsSet),
			Subdomains: sortedSetKeys(c.subdomsSet),
			Endpoints:  sortedSetKeys(c.endpointsSet),
			Secrets:    secrets,
		},
	}
}

func (c *activeCrawl) addSecretsLocked(items []core.WebSpiderSecretFinding) {
	for _, item := range items {
		if len(c.secretsSet) >= core.WebSpiderMaxSecretFindings {
			return
		}
		key := item.Kind + "|" + item.Rule + "|" + item.Value + "|" + item.SourceURL
		if _, exists := c.secretsSet[key]; !exists {
			c.secretsSet[key] = item
		}
	}
}

func (c *activeCrawl) syncCountsLocked() {
	c.status.PathsCount = len(c.pathsSet)
	c.status.WordsCount = len(c.wordCounts)
	c.status.EmailsCount = len(c.emailsSet)
	c.status.UsernamesCount = len(c.usernamesSet)
	c.status.ParamsCount = len(c.paramsSet)
	c.status.SubdomainsCount = len(c.subdomsSet)
	c.status.EndpointsCount = len(c.endpointsSet)
	c.status.SecretsCount = len(c.secretsSet)
}

func sortedSetKeys(m map[string]struct{}) []string {
	out := make([]string, 0, len(m))
	for k := range m {
		out = append(out, k)
	}
	sort.Strings(out)
	return out
}

func (e *Engine) runCrawl(
	ctx context.Context,
	crawl *activeCrawl,
	cfg core.WebSpiderConfig,
	seedURL *url.URL,
	routeTarget apiclient.ProxyTarget,
	resolvedHeaders []resolvedHeader,
	authKey string,
	authVal string,
	opts RunOptions,
) {
	defer close(crawl.doneCh)

	emitStatus := func() {
		if opts.Callbacks.OnStatus != nil {
			opts.Callbacks.OnStatus(crawl.snapshotStatus())
		}
	}
	emitProgress := func() {
		if opts.Callbacks.OnProgress != nil {
			opts.Callbacks.OnProgress(crawl.snapshotStatus())
		}
	}

	tr, cleanupTransport := e.buildHTTPTransport(routeTarget, cfg.TlsSkipVerify, cfg.Concurrency)
	defer cleanupTransport()
	httpClient := &http.Client{
		Transport: tr,
		Timeout:   time.Duration(cfg.TimeoutSec) * time.Second,
	}

	crawl.mu.Lock()
	crawl.status.State = core.WebSpiderStateRunning
	crawl.status.UpdatedAt = time.Now().UTC().Format(time.RFC3339)
	crawl.mu.Unlock()
	emitStatus()

	progressStop := make(chan struct{})
	go func() {
		tk := time.NewTicker(progressEmitInterval)
		defer tk.Stop()
		for {
			select {
			case <-tk.C:
				emitProgress()
			case <-progressStop:
				return
			case <-ctx.Done():
				return
			}
		}
	}()

	seedCanonical := core.CanonicalizeSpiderURL(seedURL)
	baseDomain := core.SpiderBaseDomain(seedURL.Hostname())
	visitedPages := map[string]struct{}{seedCanonical: {}}
	visitedJS := map[string]struct{}{}
	currentLayer := []crawlQueueItem{{url: seedCanonical, depth: 0}}
	nextLayerMu := sync.Mutex{}
	var nextLayer []crawlQueueItem
	jsQueueMu := sync.Mutex{}
	var jsQueue []string

	recordSubdomainIfMatching := func(u *url.URL) {
		if u == nil {
			return
		}
		h := strings.ToLower(u.Hostname())
		if h == "" || baseDomain == "" || net.ParseIP(h) != nil {
			return
		}
		if h == baseDomain || strings.HasSuffix(h, "."+baseDomain) {
			crawl.mu.Lock()
			crawl.subdomsSet[h] = struct{}{}
			crawl.mu.Unlock()
		}
	}

	enqueueURL := func(raw string, nextDepth int) bool {
		if nextDepth > cfg.MaxDepth {
			return false
		}
		parsed, err := url.Parse(raw)
		if err != nil {
			return false
		}
		recordSubdomainIfMatching(parsed)
		if !core.IsURLInSpiderScope(seedURL, parsed, cfg.Scope) {
			return false
		}
		if !core.IsCrawlablePageURL(parsed) {
			return false
		}
		canon := core.CanonicalizeSpiderURL(parsed)
		crawl.mu.Lock()
		if parsed.Path != "" {
			crawl.pathsSet[parsed.Path] = struct{}{}
		}
		crawl.mu.Unlock()

		nextLayerMu.Lock()
		defer nextLayerMu.Unlock()
		if _, seen := visitedPages[canon]; seen {
			return false
		}
		if len(visitedPages) >= cfg.MaxPages {
			return false
		}
		visitedPages[canon] = struct{}{}
		nextLayer = append(nextLayer, crawlQueueItem{url: canon, depth: nextDepth})
		return true
	}

	enqueueJS := func(raw string) {
		if !cfg.ParseJS {
			return
		}
		parsed, err := url.Parse(raw)
		if err != nil {
			return
		}
		recordSubdomainIfMatching(parsed)
		if !core.IsURLInSpiderScope(seedURL, parsed, cfg.Scope) {
			return
		}
		canon := core.CanonicalizeSpiderURL(parsed)
		jsQueueMu.Lock()
		defer jsQueueMu.Unlock()
		if _, seen := visitedJS[canon]; seen || len(visitedJS) >= core.WebSpiderMaxJSFilesPerCrawl {
			return
		}
		visitedJS[canon] = struct{}{}
		jsQueue = append(jsQueue, canon)
	}

	// Optional robots.txt + sitemap.xml seeding
	if cfg.SeedRobotsSitemap && ctx.Err() == nil {
		origin := fmt.Sprintf("%s://%s", strings.ToLower(seedURL.Scheme), strings.ToLower(seedURL.Host))
		if body, status, _, _, err := e.fetchURL(ctx, httpClient, origin+"/robots.txt", cfg.UserAgent, resolvedHeaders, authKey, authVal); err == nil && status >= 200 && status < 300 {
			paths, sitemaps := core.ParseRobotsTxt(seedURL, string(body))
			crawl.mu.Lock()
			for _, p := range paths {
				crawl.pathsSet[p] = struct{}{}
			}
			crawl.mu.Unlock()
			for _, p := range paths {
				enqueueURL(origin+p, 1)
			}
			for _, smURL := range sitemaps {
				if smBody, smStatus, _, _, smErr := e.fetchURL(ctx, httpClient, smURL, cfg.UserAgent, resolvedHeaders, authKey, authVal); smErr == nil && smStatus >= 200 && smStatus < 300 {
					for _, loc := range core.ParseSitemapXML(string(smBody)) {
						enqueueURL(loc, 1)
					}
				}
			}
		}
		if smBody, smStatus, _, _, smErr := e.fetchURL(ctx, httpClient, origin+"/sitemap.xml", cfg.UserAgent, resolvedHeaders, authKey, authVal); smErr == nil && smStatus >= 200 && smStatus < 300 {
			for _, loc := range core.ParseSitemapXML(string(smBody)) {
				enqueueURL(loc, 1)
			}
		}
		// Promote seeded URLs into layer 1 after processing layer 0
	}

	for depth := 0; depth <= cfg.MaxDepth && len(currentLayer) > 0; depth++ {
		if ctx.Err() != nil {
			break
		}
		crawl.mu.Lock()
		crawl.status.CurrentDepth = depth
		crawl.status.PagesQueued = len(currentLayer) + len(nextLayer)
		crawl.mu.Unlock()

		workers := cfg.Concurrency
		if workers > len(currentLayer) {
			workers = len(currentLayer)
		}
		if workers < 1 {
			workers = 1
		}

		ch := make(chan crawlQueueItem, len(currentLayer))
		for _, item := range currentLayer {
			ch <- item
		}
		close(ch)

		var wg sync.WaitGroup
		for i := 0; i < workers; i++ {
			wg.Add(1)
			go func() {
				defer wg.Done()
				for item := range ch {
					if !crawl.waitIfPaused(ctx) {
						return
					}
					if cfg.DelayMs > 0 {
						tm := time.NewTimer(time.Duration(cfg.DelayMs) * time.Millisecond)
						select {
						case <-tm.C:
						case <-ctx.Done():
							tm.Stop()
							return
						}
					}

					body, status, ctype, durMs, err := e.fetchURL(ctx, httpClient, item.url, cfg.UserAgent, resolvedHeaders, authKey, authVal)
					if err != nil {
						if ctx.Err() == nil {
							crawl.mu.Lock()
							crawl.status.ErrorCount++
							crawl.status.UpdatedAt = time.Now().UTC().Format(time.RFC3339)
							crawl.mu.Unlock()
						}
						continue
					}

					parsedPageURL, _ := url.Parse(item.url)
					recordSubdomainIfMatching(parsedPageURL)
					isText := utf8.Valid(body) && bytes.IndexByte(body, 0) < 0
					lowerCT := strings.ToLower(ctype)
					isHTML := isText && (strings.Contains(lowerCT, "html") || strings.Contains(lowerCT, "xhtml") || lowerCT == "" || bytes.Contains(bytes.ToLower(body), []byte("<html")))
					isJS := isText && (strings.Contains(lowerCT, "javascript") || strings.HasSuffix(strings.ToLower(item.url), ".js"))

					linksFound := 0
					title := ""
					if isHTML && parsedPageURL != nil {
						res := core.ExtractHTMLArtifacts(parsedPageURL, string(body), cfg.MinWordLen, cfg.MaxWordLen)
						title = res.Title
						linksFound = len(res.Links)

						crawl.mu.Lock()
						if parsedPageURL.Path != "" {
							crawl.pathsSet[parsedPageURL.Path] = struct{}{}
						}
						for _, p := range res.Params {
							crawl.paramsSet[p] = struct{}{}
						}
						for _, em := range res.Emails {
							crawl.emailsSet[em] = struct{}{}
						}
						if cfg.DeriveUsernames && len(res.Emails) > 0 {
							for _, u := range core.DeriveUsernamesFromEmails(res.Emails) {
								crawl.usernamesSet[u] = struct{}{}
							}
						}
						for w, cnt := range res.Words {
							if _, exists := crawl.wordCounts[w]; exists || len(crawl.wordCounts) < core.WebSpiderMaxWordEntries {
								crawl.wordCounts[w] += cnt
							}
						}
						crawl.addSecretsLocked(res.Secrets)
						crawl.mu.Unlock()

						for _, sURL := range res.ScriptURLs {
							enqueueJS(sURL)
						}
						for _, link := range res.Links {
							enqueueURL(link, item.depth+1)
						}
					} else if isJS && parsedPageURL != nil {
						jsRes := core.ExtractJSArtifacts(parsedPageURL, string(body))
						crawl.mu.Lock()
						for _, ep := range jsRes.Endpoints {
							crawl.endpointsSet[ep] = struct{}{}
							crawl.pathsSet[ep] = struct{}{}
						}
						for _, p := range jsRes.Params {
							crawl.paramsSet[p] = struct{}{}
						}
						for _, em := range jsRes.Emails {
							crawl.emailsSet[em] = struct{}{}
						}
						if cfg.DeriveUsernames && len(jsRes.Emails) > 0 {
							for _, u := range core.DeriveUsernamesFromEmails(jsRes.Emails) {
								crawl.usernamesSet[u] = struct{}{}
							}
						}
						crawl.addSecretsLocked(jsRes.Secrets)
						crawl.mu.Unlock()
					}

					page := core.WebSpiderPage{
						URL:         item.url,
						StatusCode:  status,
						ContentType: ctype,
						SizeBytes:   int64(len(body)),
						Depth:       item.depth,
						Title:       title,
						LinksFound:  linksFound,
						DurationMs:  durMs,
						CrawledAt:   time.Now().UTC().Format(time.RFC3339),
					}
					crawl.mu.Lock()
					crawl.pages = append(crawl.pages, page)
					crawl.status.PagesCrawled = len(crawl.pages)
					crawl.status.UpdatedAt = page.CrawledAt
					crawl.syncCountsLocked()
					crawl.mu.Unlock()

					if opts.Callbacks.OnPage != nil {
						opts.Callbacks.OnPage(crawl.id, page)
					}
				}
			}()
		}
		wg.Wait()

		nextLayerMu.Lock()
		currentLayer = nextLayer
		nextLayer = nil
		nextLayerMu.Unlock()
	}

	// Process collected JS bundles (if enabled)
	if cfg.ParseJS && ctx.Err() == nil {
		jsQueueMu.Lock()
		jsList := make([]string, len(jsQueue))
		copy(jsList, jsQueue)
		jsQueueMu.Unlock()

		for _, jsURL := range jsList {
			if !crawl.waitIfPaused(ctx) {
				break
			}
			body, status, ctype, durMs, err := e.fetchURL(ctx, httpClient, jsURL, cfg.UserAgent, resolvedHeaders, authKey, authVal)
			if err != nil || status < 200 || status >= 400 {
				continue
			}
			parsedJS, _ := url.Parse(jsURL)
			if parsedJS != nil && utf8.Valid(body) && bytes.IndexByte(body, 0) < 0 {
				jsRes := core.ExtractJSArtifacts(parsedJS, string(body))
				crawl.mu.Lock()
				for _, ep := range jsRes.Endpoints {
					crawl.endpointsSet[ep] = struct{}{}
					crawl.pathsSet[ep] = struct{}{}
				}
				for _, p := range jsRes.Params {
					crawl.paramsSet[p] = struct{}{}
				}
				for _, em := range jsRes.Emails {
					crawl.emailsSet[em] = struct{}{}
				}
				if cfg.DeriveUsernames && len(jsRes.Emails) > 0 {
					for _, u := range core.DeriveUsernamesFromEmails(jsRes.Emails) {
						crawl.usernamesSet[u] = struct{}{}
					}
				}
				crawl.addSecretsLocked(jsRes.Secrets)
				crawl.syncCountsLocked()
				crawl.mu.Unlock()
			}
			page := core.WebSpiderPage{
				URL:         jsURL,
				StatusCode:  status,
				ContentType: ctype,
				SizeBytes:   int64(len(body)),
				Depth:       1,
				Title:       "[JS BUNDLE]",
				DurationMs:  durMs,
				CrawledAt:   time.Now().UTC().Format(time.RFC3339),
			}
			crawl.mu.Lock()
			crawl.pages = append(crawl.pages, page)
			crawl.status.PagesCrawled = len(crawl.pages)
			crawl.status.UpdatedAt = page.CrawledAt
			crawl.syncCountsLocked()
			crawl.mu.Unlock()
			if opts.Callbacks.OnPage != nil {
				opts.Callbacks.OnPage(crawl.id, page)
			}
		}
	}

	close(progressStop)

	nowStr := time.Now().UTC().Format(time.RFC3339)
	crawl.mu.Lock()
	crawl.status.PagesQueued = 0
	switch {
	case crawl.stoppedByUsr || errors.Is(ctx.Err(), context.Canceled):
		crawl.status.State = core.WebSpiderStateStopped
	default:
		crawl.status.State = core.WebSpiderStateCompleted
	}
	crawl.status.UpdatedAt = nowStr
	crawl.status.FinishedAt = nowStr
	crawl.syncCountsLocked()
	crawl.mu.Unlock()
	emitStatus()
}

func (e *Engine) fetchURL(
	ctx context.Context,
	client *http.Client,
	targetURL string,
	userAgent string,
	headers []resolvedHeader,
	authKey string,
	authVal string,
) ([]byte, int, string, int64, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, targetURL, nil)
	if err != nil {
		return nil, 0, "", 0, err
	}
	for _, h := range headers {
		if strings.EqualFold(h.Key, "Host") {
			req.Host = h.Value
			continue
		}
		req.Header.Add(h.Key, h.Value)
	}
	if authKey != "" && authVal != "" && req.Header.Get(authKey) == "" {
		req.Header.Set(authKey, authVal)
	}
	if req.Header.Get("User-Agent") == "" {
		req.Header.Set("User-Agent", userAgent)
	}

	start := time.Now()
	resp, err := client.Do(req)
	durMs := time.Since(start).Milliseconds()
	if err != nil {
		return nil, 0, "", durMs, err
	}
	defer resp.Body.Close()

	body, err := io.ReadAll(io.LimitReader(resp.Body, maxResponseBytes))
	if err != nil && !errors.Is(err, io.EOF) {
		return nil, resp.StatusCode, resp.Header.Get("Content-Type"), durMs, err
	}
	return body, resp.StatusCode, resp.Header.Get("Content-Type"), durMs, nil
}

func (e *Engine) buildHTTPTransport(route apiclient.ProxyTarget, tlsSkipVerify bool, concurrency int) (*http.Transport, func()) {
	maxConns := concurrency * 2
	if maxConns < 16 {
		maxConns = 16
	}
	tr := &http.Transport{
		TLSClientConfig: &tls.Config{
			InsecureSkipVerify: tlsSkipVerify, //nolint:gosec // Explicit operator opt-in for self-signed targets (F-52).
		},
		MaxIdleConns:        maxConns,
		MaxIdleConnsPerHost: maxConns,
		IdleConnTimeout:     30 * time.Second,
		TLSHandshakeTimeout: 10 * time.Second,
	}

	baseDial := e.DialContext
	if baseDial == nil {
		d := &net.Dialer{Timeout: 10 * time.Second, KeepAlive: 30 * time.Second}
		baseDial = d.DialContext
	}

	switch strings.ToLower(strings.TrimSpace(route.Kind)) {
	case "socks5":
		var auth *proxy.Auth
		if route.Username != "" || route.Password != "" {
			auth = &proxy.Auth{User: route.Username, Password: route.Password}
		}
		if socksDialer, err := proxy.SOCKS5("tcp", route.Address, auth, proxy.Direct); err == nil {
			if ctxDialer, ok := socksDialer.(proxy.ContextDialer); ok {
				tr.DialContext = ctxDialer.DialContext
			} else {
				tr.DialContext = func(_ context.Context, network, addr string) (net.Conn, error) {
					return socksDialer.Dial(network, addr)
				}
			}
		} else {
			tr.DialContext = baseDial
		}
	case "http":
		if u, err := url.Parse(route.Address); err == nil {
			tr.Proxy = http.ProxyURL(u)
		}
		tr.DialContext = baseDial
	default:
		tr.DialContext = baseDial
	}

	return tr, func() {
		tr.CloseIdleConnections()
	}
}

type resolvedHeader struct {
	Key   string
	Value string
}

func buildVarsMap(pairs []core.ApiKeyValue) map[string]string {
	m := make(map[string]string, len(pairs))
	for _, p := range pairs {
		if !p.Enabled || strings.TrimSpace(p.Key) == "" {
			continue
		}
		m[strings.TrimSpace(p.Key)] = p.Value
	}
	return m
}

func resolveStaticHeaders(headers []core.ApiKeyValue, vars map[string]string, resolveSecret apiclient.SecretResolver) ([]resolvedHeader, error) {
	out := make([]resolvedHeader, 0, len(headers))
	for _, h := range headers {
		if !h.Enabled || strings.TrimSpace(h.Key) == "" {
			continue
		}
		k, err := apiclient.ResolveTemplateString(strings.TrimSpace(h.Key), vars, resolveSecret)
		if err != nil {
			return nil, err
		}
		v, err := apiclient.ResolveTemplateString(h.Value, vars, resolveSecret)
		if err != nil {
			return nil, err
		}
		out = append(out, resolvedHeader{Key: k, Value: v})
	}
	return out, nil
}

func resolveAuthHeader(auth core.ApiAuthConfig, vars map[string]string, resolveSecret apiclient.SecretResolver, lookupAuth apiclient.AuthLookup) (string, string, error) {
	switch strings.ToLower(strings.TrimSpace(auth.Type)) {
	case "", "none":
		return "", "", nil
	case "bearer":
		tok, err := apiclient.ResolveTemplateString(auth.Token, vars, resolveSecret)
		if err != nil {
			return "", "", err
		}
		if strings.TrimSpace(tok) == "" {
			return "", "", nil
		}
		return "Authorization", "Bearer " + tok, nil
	case "basic":
		u, err := apiclient.ResolveTemplateString(auth.Username, vars, resolveSecret)
		if err != nil {
			return "", "", err
		}
		p, err := apiclient.ResolveTemplateString(auth.Password, vars, resolveSecret)
		if err != nil {
			return "", "", err
		}
		return "Authorization", "Basic " + base64.StdEncoding.EncodeToString([]byte(u+":"+p)), nil
	case "header":
		name, err := apiclient.ResolveTemplateString(strings.TrimSpace(auth.HeaderName), vars, resolveSecret)
		if err != nil {
			return "", "", err
		}
		val, err := apiclient.ResolveTemplateString(auth.HeaderValue, vars, resolveSecret)
		if err != nil {
			return "", "", err
		}
		if name == "" {
			return "", "", nil
		}
		return name, val, nil
	case "vault":
		if lookupAuth == nil {
			return "", "", errors.New("vault auth lookup is unavailable")
		}
		u, s, err := lookupAuth(auth)
		if err != nil {
			return "", "", err
		}
		if u != "" {
			return "Authorization", "Basic " + base64.StdEncoding.EncodeToString([]byte(u+":"+s)), nil
		}
		return "Authorization", "Bearer " + s, nil
	default:
		return "", "", fmt.Errorf("unsupported auth type %q", auth.Type)
	}
}
