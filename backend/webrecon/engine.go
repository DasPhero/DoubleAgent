package webrecon

import (
	"bytes"
	"context"
	"crypto/rand"
	"crypto/tls"
	"encoding/base64"
	"encoding/hex"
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
	maxInspectResponseReadBytes = 512 * 1024 // Read up to 512 KiB per probe for metrics & regex matching
	maxStoredScans              = 20
	progressEmitInterval        = 250 * time.Millisecond
)

// Callbacks receives live scan lifecycle events from the engine (wired to Wails/RemoteDaemon EventHub).
type Callbacks struct {
	OnFinding  func(finding core.WebReconFinding)
	OnProgress func(status core.WebReconScanStatus)
	OnStatus   func(status core.WebReconScanStatus)
}

// VaultCredsResolver resolves Engagement Credential Pool entries (F-36) strictly inside Go memory (Golden Rule 2, F-51).
type VaultCredsResolver func(engagementID string, mode core.WebReconCredListMode) ([]core.WebReconCredCandidate, string, error)

// RunOptions supplies runtime resolvers and OPSEC guard rails to Engine.StartScan (F-51).
type RunOptions struct {
	ResolveSecret      apiclient.SecretResolver
	LookupAuth         apiclient.AuthLookup
	ResolveRoute       apiclient.RouteResolver
	ResolveVaultCreds  VaultCredsResolver
	LockoutMaxAttempts int
	Callbacks          Callbacks
}

// DNSLookupFunc resolves A/AAAA/CNAME records for an FQDN using an optional custom dnsServer ("host:port").
type DNSLookupFunc func(ctx context.Context, fqdn string, dnsServer string) ([]string, error)

// Engine manages active and completed pure-Go Web Recon scans (F-51).
type Engine struct {
	// DialContext optionally overrides TCP dialing (used in offline tests).
	DialContext func(ctx context.Context, network, addr string) (net.Conn, error)
	// LookupDNS optionally overrides DNS lookups (used in offline tests).
	LookupDNS DNSLookupFunc

	mu      sync.Mutex
	scans   map[string]*activeScan
	order   []string
	scanSeq uint64
}

type activeScan struct {
	mu           sync.Mutex
	id           string
	config       core.WebReconScanConfig // redacted snapshot
	status       core.WebReconScanStatus
	findings     []core.WebReconFinding
	findingSeq   uint64
	startedTime  time.Time
	cancel       context.CancelFunc
	pauseMu      sync.Mutex
	pauseCond    *sync.Cond
	paused       bool
	stoppedByUsr bool
	doneCh       chan struct{}
}

// NewEngine initializes a concurrent Web Recon scanning engine (F-51).
func NewEngine() *Engine {
	return &Engine{
		scans: make(map[string]*activeScan),
	}
}

// StartScan validates config, loads the wordlist, registers the scan, and launches execution asynchronously (F-51).
func (e *Engine) StartScan(parentCtx context.Context, rawCfg core.WebReconScanConfig, opts RunOptions) (*core.WebReconScanStatus, error) {
	cfg, err := core.NormalizeWebReconConfig(rawCfg)
	if err != nil {
		return nil, err
	}

	var candidates []core.WebReconCredCandidate
	var wordlistLabel string
	hasSecretPayloads := false
	if cfg.WordlistSource == core.WebReconWordlistVaultCreds {
		if opts.ResolveVaultCreds == nil {
			return nil, errors.New("engagement credential resolver unavailable")
		}
		candidates, wordlistLabel, err = opts.ResolveVaultCreds(cfg.EngagementID, cfg.CredListMode)
		if err != nil {
			return nil, err
		}
		if len(candidates) == 0 {
			return nil, errors.New("active engagement has no matching credentials for selected list mode")
		}
		for _, c := range candidates {
			if c.IsSecret {
				hasSecretPayloads = true
				break
			}
		}
	} else {
		words, label, wErr := LoadWordlistEntries(cfg)
		if wErr != nil {
			return nil, wErr
		}
		wordlistLabel = label
		candidates = make([]core.WebReconCredCandidate, len(words))
		for i, w := range words {
			candidates[i] = core.WebReconCredCandidate{
				Payload:      w,
				DisplayLabel: w,
				IsSecret:     false,
			}
		}
	}
	if hasSecretPayloads {
		// Never append file extensions or recurse directories using secret credentials.
		cfg.Extensions = nil
		cfg.Recursion = false
		cfg.RecursionDepth = 0
	}

	varsMap := buildVarsMap(cfg.Variables)

	// Pre-resolve target/domain/auth/route once so errors fail fast before spinning workers.
	if cfg.Mode != core.WebReconModeSubdomain {
		resolvedTarget, err := apiclient.ResolveTemplateString(cfg.Target, varsMap, opts.ResolveSecret)
		if err != nil {
			return nil, fmt.Errorf("resolve target template: %w", err)
		}
		cfg.Target = resolvedTarget
	}

	routeTarget := apiclient.ProxyTarget{Label: "Direct", Kind: "direct"}
	if cfg.Mode != core.WebReconModeSubdomain {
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
	} else if cfg.DnsServer != "" {
		routeTarget.Label = "DNS " + cfg.DnsServer
	} else {
		routeTarget.Label = "System DNS"
	}

	// Pre-resolve static auth & headers in Go memory (Golden Rule 2: never leave Go process).
	var resolvedHeaders []resolvedHeader
	var authHeaderKey, authHeaderVal string
	if cfg.Mode != core.WebReconModeSubdomain {
		resolvedHeaders, err = resolveStaticHeaders(cfg.Headers, varsMap, opts.ResolveSecret)
		if err != nil {
			return nil, fmt.Errorf("resolve headers: %w", err)
		}
		authHeaderKey, authHeaderVal, err = resolveAuthHeader(cfg.Auth, varsMap, opts.ResolveSecret, opts.LookupAuth)
		if err != nil {
			return nil, fmt.Errorf("resolve auth: %w", err)
		}
	}

	compiledFilter, err := core.CompileWebReconFilter(cfg.Filter)
	if err != nil {
		return nil, err
	}

	scanID := strings.TrimSpace(cfg.ScanID)
	if scanID == "" {
		seq := atomic.AddUint64(&e.scanSeq, 1)
		scanID = fmt.Sprintf("wr-%d-%d", time.Now().UnixMilli(), seq)
	}
	cfg.ScanID = scanID

	var initialTotal int
	if cfg.Mode == core.WebReconModeSubdir && !hasSecretPayloads {
		plainWords := candidatePayloads(candidates)
		initialTotal = len(core.ExpandSubdirCandidates("", plainWords, cfg.Extensions))
	} else {
		initialTotal = len(candidates)
	}

	lockoutWarning := ""
	if opts.LockoutMaxAttempts > 0 && initialTotal >= opts.LockoutMaxAttempts &&
		(cfg.WordlistSource == core.WebReconWordlistVaultCreds || cfg.Mode == core.WebReconModeFuzz || (cfg.Auth.Type != "" && cfg.Auth.Type != "none")) {
		if cfg.WordlistSource == core.WebReconWordlistVaultCreds {
			lockoutWarning = fmt.Sprintf(
				"OPSEC Lockout Notice (F-40): Engagement Credential Pool scan plans %d requests, meeting/exceeding engagement lockout threshold (%d). Consider rate/delay throttling.",
				initialTotal, opts.LockoutMaxAttempts,
			)
		} else {
			lockoutWarning = fmt.Sprintf(
				"OPSEC Lockout Notice (F-40): %d planned requests exceed engagement lockout threshold (%d). Ensure target endpoint is non-authenticating or apply rate/delay throttling.",
				initialTotal, opts.LockoutMaxAttempts,
			)
		}
	}

	if parentCtx == nil {
		parentCtx = context.Background()
	}
	runCtx, cancel := context.WithCancel(parentCtx)
	now := time.Now().UTC()

	scan := &activeScan{
		id:          scanID,
		config:      core.RedactWebReconConfig(cfg),
		startedTime: now,
		cancel:      cancel,
		doneCh:      make(chan struct{}),
		findings:    make([]core.WebReconFinding, 0, 64),
		status: core.WebReconScanStatus{
			ScanID:         scanID,
			Mode:           cfg.Mode,
			Target:         cfg.Target,
			Domain:         cfg.Domain,
			State:          core.WebReconStatePending,
			RouteUsed:      routeTarget.Label,
			WordlistLabel:  wordlistLabel,
			TotalTasks:     initialTotal,
			LockoutWarning: lockoutWarning,
			StartedAt:      now.Format(time.RFC3339),
			UpdatedAt:      now.Format(time.RFC3339),
		},
	}
	scan.pauseCond = sync.NewCond(&scan.pauseMu)

	e.mu.Lock()
	if old, exists := e.scans[scanID]; exists {
		old.stop()
	}
	e.scans[scanID] = scan
	e.order = append(e.order, scanID)
	e.pruneOldScansLocked()
	e.mu.Unlock()

	initialStatus := scan.snapshotStatus()

	go e.runScan(runCtx, scan, cfg, candidates, hasSecretPayloads, varsMap, routeTarget, resolvedHeaders, authHeaderKey, authHeaderVal, compiledFilter, opts)

	return &initialStatus, nil
}

// PauseScan pauses worker dispatch for a running scan (F-51).
func (e *Engine) PauseScan(scanID string) (*core.WebReconScanStatus, error) {
	scan, err := e.getScan(scanID)
	if err != nil {
		return nil, err
	}
	scan.pauseMu.Lock()
	scan.paused = true
	scan.pauseMu.Unlock()

	scan.mu.Lock()
	if scan.status.State == core.WebReconStateRunning || scan.status.State == core.WebReconStateCalibrating {
		scan.status.State = core.WebReconStatePaused
		scan.status.UpdatedAt = time.Now().UTC().Format(time.RFC3339)
	}
	st := scan.status
	scan.mu.Unlock()
	return &st, nil
}

// ResumeScan resumes a paused scan (F-51).
func (e *Engine) ResumeScan(scanID string) (*core.WebReconScanStatus, error) {
	scan, err := e.getScan(scanID)
	if err != nil {
		return nil, err
	}
	scan.pauseMu.Lock()
	scan.paused = false
	scan.pauseCond.Broadcast()
	scan.pauseMu.Unlock()

	scan.mu.Lock()
	if scan.status.State == core.WebReconStatePaused {
		scan.status.State = core.WebReconStateRunning
		scan.status.UpdatedAt = time.Now().UTC().Format(time.RFC3339)
	}
	st := scan.status
	scan.mu.Unlock()
	return &st, nil
}

// StopScan cancels an active scan and unblocks paused workers (F-51).
func (e *Engine) StopScan(scanID string) (*core.WebReconScanStatus, error) {
	scan, err := e.getScan(scanID)
	if err != nil {
		return nil, err
	}
	scan.stop()
	st := scan.snapshotStatus()
	return &st, nil
}

// StopAll cancels every active scan cleanly during application shutdown (F-51).
func (e *Engine) StopAll() {
	e.mu.Lock()
	list := make([]*activeScan, 0, len(e.scans))
	for _, s := range e.scans {
		list = append(list, s)
	}
	e.mu.Unlock()
	for _, s := range list {
		s.stop()
	}
}

// WaitScan blocks until the scan finishes or ctx is cancelled (helper for deterministic tests).
func (e *Engine) WaitScan(ctx context.Context, scanID string) (*core.WebReconScanSnapshot, error) {
	scan, err := e.getScan(scanID)
	if err != nil {
		return nil, err
	}
	select {
	case <-scan.doneCh:
		return scan.snapshot(), nil
	case <-ctx.Done():
		return nil, ctx.Err()
	}
}

// GetScan returns a full snapshot (status, redacted config, and accumulated findings) for scanID (F-51).
func (e *Engine) GetScan(scanID string) (*core.WebReconScanSnapshot, error) {
	scan, err := e.getScan(scanID)
	if err != nil {
		return nil, err
	}
	return scan.snapshot(), nil
}

// ListScans returns statuses for all tracked scans in newest-first order (F-51).
func (e *Engine) ListScans() []core.WebReconScanStatus {
	e.mu.Lock()
	defer e.mu.Unlock()
	out := make([]core.WebReconScanStatus, 0, len(e.order))
	for i := len(e.order) - 1; i >= 0; i-- {
		if sc, ok := e.scans[e.order[i]]; ok {
			out = append(out, sc.snapshotStatus())
		}
	}
	return out
}

// DeleteScan stops (if active) and removes a scan from memory (F-51).
func (e *Engine) DeleteScan(scanID string) bool {
	e.mu.Lock()
	sc, ok := e.scans[scanID]
	if !ok {
		e.mu.Unlock()
		return false
	}
	delete(e.scans, scanID)
	newOrder := make([]string, 0, len(e.order))
	for _, id := range e.order {
		if id != scanID {
			newOrder = append(newOrder, id)
		}
	}
	e.order = newOrder
	e.mu.Unlock()
	sc.stop()
	return true
}

func (e *Engine) getScan(scanID string) (*activeScan, error) {
	e.mu.Lock()
	sc, ok := e.scans[strings.TrimSpace(scanID)]
	e.mu.Unlock()
	if !ok {
		return nil, fmt.Errorf("web recon scan %q not found", scanID)
	}
	return sc, nil
}

func (e *Engine) pruneOldScansLocked() {
	if len(e.order) <= maxStoredScans {
		return
	}
	for len(e.order) > maxStoredScans {
		evictIdx := -1
		for i, id := range e.order {
			if sc, ok := e.scans[id]; ok {
				st := sc.snapshotStatus().State
				if st == core.WebReconStateCompleted || st == core.WebReconStateStopped || st == core.WebReconStateError {
					evictIdx = i
					break
				}
			}
		}
		if evictIdx < 0 {
			break
		}
		evictID := e.order[evictIdx]
		delete(e.scans, evictID)
		e.order = append(e.order[:evictIdx], e.order[evictIdx+1:]...)
	}
}

func (s *activeScan) stop() {
	s.mu.Lock()
	s.stoppedByUsr = true
	s.mu.Unlock()
	s.cancel()
	s.pauseMu.Lock()
	s.paused = false
	s.pauseCond.Broadcast()
	s.pauseMu.Unlock()
}

func (s *activeScan) waitIfPaused(ctx context.Context) bool {
	s.pauseMu.Lock()
	defer s.pauseMu.Unlock()
	for s.paused {
		if ctx.Err() != nil {
			return false
		}
		// Wake periodically to notice cancellation cleanly even if Broadcast raced.
		doneWait := make(chan struct{})
		go func() {
			select {
			case <-ctx.Done():
				s.pauseMu.Lock()
				s.pauseCond.Broadcast()
				s.pauseMu.Unlock()
			case <-doneWait:
			}
		}()
		s.pauseCond.Wait()
		close(doneWait)
	}
	return ctx.Err() == nil
}

func (s *activeScan) snapshotStatus() core.WebReconScanStatus {
	s.mu.Lock()
	defer s.mu.Unlock()
	st := s.status
	if len(s.status.Calibration) > 0 {
		st.Calibration = make([]core.WebReconCalibrationRule, len(s.status.Calibration))
		copy(st.Calibration, s.status.Calibration)
	}
	return st
}

func (s *activeScan) snapshot() *core.WebReconScanSnapshot {
	s.mu.Lock()
	defer s.mu.Unlock()
	st := s.status
	if len(s.status.Calibration) > 0 {
		st.Calibration = make([]core.WebReconCalibrationRule, len(s.status.Calibration))
		copy(st.Calibration, s.status.Calibration)
	}
	findings := make([]core.WebReconFinding, len(s.findings))
	copy(findings, s.findings)
	return &core.WebReconScanSnapshot{
		Status:   st,
		Config:   s.config,
		Findings: findings,
	}
}

type resolvedHeader struct {
	Key   string
	Value string
}

type reconTask struct {
	input        string
	displayInput string
	maskSecret   bool
	depth        int
}

func candidatePayloads(candidates []core.WebReconCredCandidate) []string {
	out := make([]string, len(candidates))
	for i, c := range candidates {
		out[i] = c.Payload
	}
	return out
}

func redactSecretOccurrences(s string, secret string) string {
	if s == "" || secret == "" {
		return s
	}
	out := strings.ReplaceAll(s, secret, "***REDACTED***")
	if esc := url.QueryEscape(secret); esc != "" && esc != secret {
		out = strings.ReplaceAll(out, esc, "***REDACTED***")
	}
	return out
}

func (e *Engine) runScan(
	ctx context.Context,
	scan *activeScan,
	cfg core.WebReconScanConfig,
	candidates []core.WebReconCredCandidate,
	hasSecretPayloads bool,
	varsMap map[string]string,
	routeTarget apiclient.ProxyTarget,
	resolvedHeaders []resolvedHeader,
	authKey string,
	authVal string,
	compiledFilter *core.CompiledWebReconFilter,
	opts RunOptions,
) {
	defer close(scan.doneCh)

	emitStatus := func() {
		if opts.Callbacks.OnStatus != nil {
			opts.Callbacks.OnStatus(scan.snapshotStatus())
		}
	}
	emitProgress := func() {
		if opts.Callbacks.OnProgress != nil {
			opts.Callbacks.OnProgress(scan.snapshotStatus())
		}
	}

	var httpClient *http.Client
	var cleanupTransport func()
	if cfg.Mode != core.WebReconModeSubdomain {
		tr, cleanup := e.buildHTTPTransport(routeTarget, cfg.TlsSkipVerify, cfg.Concurrency)
		cleanupTransport = cleanup
		httpClient = &http.Client{
			Transport: tr,
			Timeout:   time.Duration(cfg.TimeoutSec) * time.Second,
		}
		if !cfg.FollowRedirects {
			httpClient.CheckRedirect = func(req *http.Request, via []*http.Request) error {
				return http.ErrUseLastResponse
			}
		}
	}
	if cleanupTransport != nil {
		defer cleanupTransport()
	}

	resolvedBody := cfg.Body
	if cfg.Mode != core.WebReconModeSubdomain && resolvedBody != "" {
		if rb, err := apiclient.ResolveTemplateString(resolvedBody, varsMap, opts.ResolveSecret); err == nil {
			resolvedBody = rb
		}
	}

	// Phase 1: Auto-Calibration (Soft-404 / Catch-All / Wildcard DNS)
	var calibrationRules []core.WebReconCalibrationRule
	if cfg.AutoCalibrate {
		scan.mu.Lock()
		scan.status.State = core.WebReconStateCalibrating
		scan.status.UpdatedAt = time.Now().UTC().Format(time.RFC3339)
		scan.mu.Unlock()
		emitStatus()

		if cfg.Mode == core.WebReconModeSubdomain {
			calibrationRules = e.calibrateDNS(ctx, cfg.Domain, cfg.DnsServer)
		} else {
			calibrationRules = e.calibrateHTTP(ctx, httpClient, cfg, resolvedHeaders, authKey, authVal, resolvedBody)
		}

		scan.mu.Lock()
		scan.status.Calibration = calibrationRules
		scan.status.UpdatedAt = time.Now().UTC().Format(time.RFC3339)
		scan.mu.Unlock()
	}

	if ctx.Err() != nil {
		e.finalizeScan(scan, ctx, nil, emitStatus)
		return
	}

	scan.mu.Lock()
	if scan.status.State != core.WebReconStatePaused {
		scan.status.State = core.WebReconStateRunning
	}
	scan.status.UpdatedAt = time.Now().UTC().Format(time.RFC3339)
	scan.mu.Unlock()
	emitStatus()

	// Optional rate limiter
	var rateTicker *time.Ticker
	if cfg.RatePerSec > 0 {
		interval := time.Second / time.Duration(cfg.RatePerSec)
		if interval < time.Millisecond {
			interval = time.Millisecond
		}
		rateTicker = time.NewTicker(interval)
		defer rateTicker.Stop()
	}

	// Periodic progress emitter
	progressStop := make(chan struct{})
	go func() {
		tk := time.NewTicker(progressEmitInterval)
		defer tk.Stop()
		for {
			select {
			case <-tk.C:
				scan.updateRPS()
				emitProgress()
			case <-progressStop:
				return
			case <-ctx.Done():
				return
			}
		}
	}()

	// Execute scan layers (single pass for subdomain/vhost/fuzz or non-recursive subdir; BFS layers for recursive subdir)
	var runErr error
	if cfg.Mode == core.WebReconModeSubdir && cfg.Recursion && !hasSecretPayloads {
		runErr = e.runRecursiveSubdir(ctx, scan, cfg, candidatePayloads(candidates), httpClient, resolvedHeaders, authKey, authVal, resolvedBody, compiledFilter, calibrationRules, rateTicker, opts.Callbacks)
	} else {
		var tasks []reconTask
		if cfg.Mode == core.WebReconModeSubdir && !hasSecretPayloads {
			cands := core.ExpandSubdirCandidates("", candidatePayloads(candidates), cfg.Extensions)
			tasks = make([]reconTask, len(cands))
			for i, c := range cands {
				tasks[i] = reconTask{input: c, displayInput: c, depth: 0}
			}
		} else {
			tasks = make([]reconTask, len(candidates))
			for i, c := range candidates {
				disp := c.DisplayLabel
				if disp == "" {
					disp = c.Payload
				}
				tasks[i] = reconTask{
					input:        c.Payload,
					displayInput: disp,
					maskSecret:   c.IsSecret,
					depth:        0,
				}
			}
		}
		scan.mu.Lock()
		scan.status.TotalTasks = len(tasks)
		scan.mu.Unlock()

		e.executeTaskBatch(ctx, scan, cfg, tasks, httpClient, resolvedHeaders, authKey, authVal, resolvedBody, compiledFilter, calibrationRules, rateTicker, opts.Callbacks, nil)
	}

	close(progressStop)
	scan.updateRPS()
	e.finalizeScan(scan, ctx, runErr, emitStatus)
}

func (e *Engine) runRecursiveSubdir(
	ctx context.Context,
	scan *activeScan,
	cfg core.WebReconScanConfig,
	words []string,
	httpClient *http.Client,
	resolvedHeaders []resolvedHeader,
	authKey string,
	authVal string,
	resolvedBody string,
	compiledFilter *core.CompiledWebReconFilter,
	calibrationRules []core.WebReconCalibrationRule,
	rateTicker *time.Ticker,
	cb Callbacks,
) error {
	type dirQueueItem struct {
		prefix string
		depth  int
	}
	queue := []dirQueueItem{{prefix: "", depth: 0}}
	visitedDirs := map[string]struct{}{"": {}}

	for len(queue) > 0 {
		if ctx.Err() != nil {
			return ctx.Err()
		}
		cur := queue[0]
		queue = queue[1:]

		cands := core.ExpandSubdirCandidates(cur.prefix, words, cfg.Extensions)
		tasks := make([]reconTask, len(cands))
		for i, c := range cands {
			tasks[i] = reconTask{input: c, depth: cur.depth}
		}

		scan.mu.Lock()
		scan.status.CurrentDepth = cur.depth
		scan.status.QueuedDirs = len(queue)
		if cur.depth > 0 {
			scan.status.TotalTasks += len(tasks)
		} else {
			scan.status.TotalTasks = len(tasks)
		}
		scan.mu.Unlock()

		var discoveredMu sync.Mutex
		var nextDirs []string

		onDirCandidate := func(finding core.WebReconFinding) {
			if cur.depth >= cfg.RecursionDepth {
				return
			}
			if !isRecursiveDirectoryHit(finding) {
				return
			}
			dirPrefix := strings.Trim(finding.Input, "/")
			if dirPrefix == "" || hasLikelyFileExtension(dirPrefix) {
				return
			}
			discoveredMu.Lock()
			if _, seen := visitedDirs[dirPrefix]; !seen && len(visitedDirs) < 128 {
				visitedDirs[dirPrefix] = struct{}{}
				nextDirs = append(nextDirs, dirPrefix)
			}
			discoveredMu.Unlock()
		}

		e.executeTaskBatch(ctx, scan, cfg, tasks, httpClient, resolvedHeaders, authKey, authVal, resolvedBody, compiledFilter, calibrationRules, rateTicker, cb, onDirCandidate)

		sort.Strings(nextDirs)
		for _, d := range nextDirs {
			queue = append(queue, dirQueueItem{prefix: d, depth: cur.depth + 1})
		}
		scan.mu.Lock()
		scan.status.QueuedDirs = len(queue)
		scan.mu.Unlock()
	}
	return nil
}

func isRecursiveDirectoryHit(f core.WebReconFinding) bool {
	if f.StatusCode == 301 || f.StatusCode == 302 || f.StatusCode == 307 || f.StatusCode == 308 {
		loc := strings.TrimSpace(f.RedirectLocation)
		if strings.HasSuffix(loc, "/") {
			return true
		}
	}
	// Directory-style 200 or 403 without a file extension
	return (f.StatusCode == 200 || f.StatusCode == 403) && !hasLikelyFileExtension(strings.Trim(f.Input, "/"))
}

func hasLikelyFileExtension(path string) bool {
	last := path
	if idx := strings.LastIndexByte(path, '/'); idx >= 0 {
		last = path[idx+1:]
	}
	dot := strings.LastIndexByte(last, '.')
	return dot > 0 && dot < len(last)-1
}

func (e *Engine) executeTaskBatch(
	ctx context.Context,
	scan *activeScan,
	cfg core.WebReconScanConfig,
	tasks []reconTask,
	httpClient *http.Client,
	resolvedHeaders []resolvedHeader,
	authKey string,
	authVal string,
	resolvedBody string,
	compiledFilter *core.CompiledWebReconFilter,
	calibrationRules []core.WebReconCalibrationRule,
	rateTicker *time.Ticker,
	cb Callbacks,
	onMatchHook func(core.WebReconFinding),
) {
	if len(tasks) == 0 {
		return
	}
	workers := cfg.Concurrency
	if workers > len(tasks) {
		workers = len(tasks)
	}
	if workers < 1 {
		workers = 1
	}

	taskCh := make(chan reconTask, workers*2)
	var wg sync.WaitGroup

	for i := 0; i < workers; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			for t := range taskCh {
				if !scan.waitIfPaused(ctx) {
					return
				}
				if rateTicker != nil {
					select {
					case <-rateTicker.C:
					case <-ctx.Done():
						return
					}
				}
				if cfg.DelayMs > 0 {
					timer := time.NewTimer(time.Duration(cfg.DelayMs) * time.Millisecond)
					select {
					case <-timer.C:
					case <-ctx.Done():
						timer.Stop()
						return
					}
				}

				if cfg.Mode == core.WebReconModeSubdomain {
					e.processSubdomainTask(ctx, scan, cfg, t, calibrationRules, cb)
				} else {
					e.processHTTPTask(ctx, scan, cfg, t, httpClient, resolvedHeaders, authKey, authVal, resolvedBody, compiledFilter, calibrationRules, cb, onMatchHook)
				}
			}
		}()
	}

	for _, t := range tasks {
		if ctx.Err() != nil {
			break
		}
		select {
		case taskCh <- t:
		case <-ctx.Done():
		}
	}
	close(taskCh)
	wg.Wait()
}

func (e *Engine) processSubdomainTask(
	ctx context.Context,
	scan *activeScan,
	cfg core.WebReconScanConfig,
	task reconTask,
	calibrationRules []core.WebReconCalibrationRule,
	cb Callbacks,
) {
	label := strings.Trim(strings.TrimSpace(task.input), ".")
	if label == "" {
		scan.recordCompleted(false, true, false)
		return
	}
	fqdn := label + "." + cfg.Domain

	start := time.Now()
	lookupCtx, cancel := context.WithTimeout(ctx, time.Duration(cfg.TimeoutSec)*time.Second)
	records, err := e.lookupSubdomain(lookupCtx, fqdn, cfg.DnsServer)
	cancel()
	durMs := time.Since(start).Milliseconds()

	if err != nil || len(records) == 0 {
		// NXDOMAIN is normal noise, not an operational error unless context cancelled or timeout
		isErr := err != nil && !isNotFoundDNSError(err) && ctx.Err() == nil
		scan.recordCompleted(false, !isErr, isErr)
		return
	}

	if cfg.AutoCalibrate && core.MatchesDnsWildcard(calibrationRules, records) {
		scan.recordCompleted(false, true, false)
		return
	}

	shownInput := task.displayInput
	if shownInput == "" {
		shownInput = label
	}
	shownTarget := fqdn
	if task.maskSecret && task.input != "" {
		shownTarget = redactSecretOccurrences(shownTarget, task.input)
	}
	finding := core.WebReconFinding{
		ID:         scan.nextFindingID(),
		ScanID:     scan.id,
		Mode:       core.WebReconModeSubdomain,
		Input:      shownInput,
		Target:     shownTarget,
		DurationMs: durMs,
		DnsRecords: records,
		MatchedAt:  time.Now().UTC().Format(time.RFC3339),
	}
	if scan.recordFinding(finding) && cb.OnFinding != nil {
		cb.OnFinding(finding)
	}
}

func (e *Engine) processHTTPTask(
	ctx context.Context,
	scan *activeScan,
	cfg core.WebReconScanConfig,
	task reconTask,
	httpClient *http.Client,
	resolvedHeaders []resolvedHeader,
	authKey string,
	authVal string,
	resolvedBody string,
	compiledFilter *core.CompiledWebReconFilter,
	calibrationRules []core.WebReconCalibrationRule,
	cb Callbacks,
	onMatchHook func(core.WebReconFinding),
) {
	req, targetURL, hostHeader, err := buildProbeHTTPRequest(ctx, cfg, task.input, resolvedHeaders, authKey, authVal, resolvedBody)
	if err != nil {
		scan.recordCompleted(false, false, true)
		return
	}

	start := time.Now()
	resp, err := httpClient.Do(req)
	durMs := time.Since(start).Milliseconds()
	if err != nil {
		if ctx.Err() == nil {
			scan.recordCompleted(false, false, true)
		}
		return
	}
	defer resp.Body.Close()

	bodyBytes, readErr := io.ReadAll(io.LimitReader(resp.Body, maxInspectResponseReadBytes+1))
	if readErr != nil && !errors.Is(readErr, io.EOF) {
		if ctx.Err() == nil {
			scan.recordCompleted(false, false, true)
		}
		return
	}

	truncated := false
	if len(bodyBytes) > maxInspectResponseReadBytes {
		truncated = true
		bodyBytes = bodyBytes[:maxInspectResponseReadBytes]
	}

	sizeBytes, words, lines := core.CountResponseMetrics(bodyBytes)

	// Default filter: if user supplied neither MatchStatus nor FilterStatus, suppress plain 404 unless matched.
	if len(cfg.Filter.MatchStatus) == 0 && len(cfg.Filter.FilterStatus) == 0 && resp.StatusCode == http.StatusNotFound {
		scan.recordCompleted(false, true, false)
		return
	}

	if cfg.AutoCalibrate && core.MatchesHttpCalibration(calibrationRules, resp.StatusCode, sizeBytes, len(task.input), words, lines) {
		scan.recordCompleted(false, true, false)
		return
	}

	bodyStr := ""
	if utf8.Valid(bodyBytes) && bytes.IndexByte(bodyBytes, 0) < 0 {
		bodyStr = string(bodyBytes)
	}

	if !compiledFilter.Matches(resp.StatusCode, sizeBytes, words, lines, bodyStr) {
		scan.recordCompleted(false, true, false)
		return
	}

	preview, previewTrunc := buildSafeBodyPreview(bodyBytes, truncated)
	rawHeaders := formatHeaders(resp.Header)
	shownInput := task.displayInput
	if shownInput == "" {
		shownInput = task.input
	}
	shownTarget := targetURL
	shownHost := hostHeader
	shownLocation := resp.Header.Get("Location")
	shownHeaders := cloneHeadersCapped(resp.Header)
	if task.maskSecret && task.input != "" {
		shownTarget = redactSecretOccurrences(shownTarget, task.input)
		shownHost = redactSecretOccurrences(shownHost, task.input)
		shownLocation = redactSecretOccurrences(shownLocation, task.input)
		preview = redactSecretOccurrences(preview, task.input)
		rawHeaders = redactSecretOccurrences(rawHeaders, task.input)
		for hk, vals := range shownHeaders {
			for vi, v := range vals {
				vals[vi] = redactSecretOccurrences(v, task.input)
			}
			shownHeaders[hk] = vals
		}
	}

	finding := core.WebReconFinding{
		ID:               scan.nextFindingID(),
		ScanID:           scan.id,
		Mode:             cfg.Mode,
		Input:            shownInput,
		Target:           shownTarget,
		HostHeader:       shownHost,
		Method:           cfg.Method,
		StatusCode:       resp.StatusCode,
		Status:           resp.Status,
		SizeBytes:        sizeBytes,
		Words:            words,
		Lines:            lines,
		ContentType:      resp.Header.Get("Content-Type"),
		RedirectLocation: shownLocation,
		DurationMs:       durMs,
		Depth:            task.depth,
		Headers:          shownHeaders,
		RawHeaders:       rawHeaders,
		BodyPreview:      preview,
		BodyTruncated:    previewTrunc,
		MatchedAt:        time.Now().UTC().Format(time.RFC3339),
	}

	if scan.recordFinding(finding) {
		if cb.OnFinding != nil {
			cb.OnFinding(finding)
		}
		if onMatchHook != nil && !task.maskSecret {
			onMatchHook(finding)
		}
	}
}

func (e *Engine) calibrateHTTP(
	ctx context.Context,
	httpClient *http.Client,
	cfg core.WebReconScanConfig,
	resolvedHeaders []resolvedHeader,
	authKey string,
	authVal string,
	resolvedBody string,
) []core.WebReconCalibrationRule {
	// Use two random tokens of different lengths so both static soft-404s AND reflected-input soft-404s are detected!
	canaries := []string{
		"da-" + randomHexToken(5),
		"doubleagent-canary-" + randomHexToken(7),
	}
	samples := make([]core.WebReconProbeSample, 0, len(canaries))
	for _, token := range canaries {
		if ctx.Err() != nil {
			break
		}
		req, _, _, err := buildProbeHTTPRequest(ctx, cfg, token, resolvedHeaders, authKey, authVal, resolvedBody)
		if err != nil {
			samples = append(samples, core.WebReconProbeSample{InputLen: len(token), Err: err})
			continue
		}
		resp, err := httpClient.Do(req)
		if err != nil {
			samples = append(samples, core.WebReconProbeSample{InputLen: len(token), Err: err})
			continue
		}
		bodyBytes, _ := io.ReadAll(io.LimitReader(resp.Body, maxInspectResponseReadBytes))
		_ = resp.Body.Close()
		sz, words, lines := core.CountResponseMetrics(bodyBytes)
		samples = append(samples, core.WebReconProbeSample{
			InputLen:   len(token),
			StatusCode: resp.StatusCode,
			SizeBytes:  sz,
			Words:      words,
			Lines:      lines,
		})
	}
	return core.BuildHttpCalibrationRules(samples)
}

func (e *Engine) calibrateDNS(ctx context.Context, domain string, dnsServer string) []core.WebReconCalibrationRule {
	canaries := []string{
		"da-wc-" + randomHexToken(6) + "." + domain,
		"da-wc2-" + randomHexToken(8) + "." + domain,
	}
	var sets [][]string
	for _, fqdn := range canaries {
		if ctx.Err() != nil {
			break
		}
		lookupCtx, cancel := context.WithTimeout(ctx, 5*time.Second)
		recs, err := e.lookupSubdomain(lookupCtx, fqdn, dnsServer)
		cancel()
		if err == nil && len(recs) > 0 {
			sets = append(sets, recs)
		}
	}
	return core.BuildDnsWildcardRules(sets)
}

func (e *Engine) lookupSubdomain(ctx context.Context, fqdn string, dnsServer string) ([]string, error) {
	if e.LookupDNS != nil {
		return e.LookupDNS(ctx, fqdn, dnsServer)
	}
	resolver := net.DefaultResolver
	if dnsServer != "" {
		dialer := &net.Dialer{Timeout: 4 * time.Second}
		resolver = &net.Resolver{
			PreferGo: true,
			Dial: func(dCtx context.Context, network, _ string) (net.Conn, error) {
				return dialer.DialContext(dCtx, network, dnsServer)
			},
		}
	}

	var records []string
	seen := make(map[string]struct{})
	addRec := func(r string) {
		if _, ok := seen[r]; ok {
			return
		}
		seen[r] = struct{}{}
		records = append(records, r)
	}

	if cname, err := resolver.LookupCNAME(ctx, fqdn); err == nil {
		cleanCname := strings.TrimSuffix(strings.ToLower(strings.TrimSpace(cname)), ".")
		if cleanCname != "" && cleanCname != strings.ToLower(fqdn) {
			addRec("CNAME " + cleanCname)
		}
	}

	ips, err := resolver.LookupIPAddr(ctx, fqdn)
	if err != nil && len(records) == 0 {
		return nil, err
	}
	for _, ip := range ips {
		if ip.IP.To4() != nil {
			addRec("A " + ip.IP.String())
		} else {
			addRec("AAAA " + ip.IP.String())
		}
	}
	sort.Strings(records)
	return records, nil
}

func isNotFoundDNSError(err error) bool {
	var dnsErr *net.DNSError
	if errors.As(err, &dnsErr) {
		return dnsErr.IsNotFound
	}
	return false
}

func buildProbeHTTPRequest(
	ctx context.Context,
	cfg core.WebReconScanConfig,
	word string,
	resolvedHeaders []resolvedHeader,
	authKey string,
	authVal string,
	resolvedBody string,
) (*http.Request, string, string, error) {
	var targetURL string
	var hostHeader string
	bodyStr := resolvedBody

	switch cfg.Mode {
	case core.WebReconModeSubdir:
		targetURL = core.JoinTargetPath(cfg.Target, word)
	case core.WebReconModeVHost:
		targetURL = cfg.Target
		hostHeader = strings.Trim(strings.TrimSpace(word), ".") + "." + cfg.Domain
	case core.WebReconModeFuzz:
		targetURL = core.ApplyFuzzMarker(cfg.Target, word)
		bodyStr = core.ApplyFuzzMarker(bodyStr, word)
	default:
		return nil, "", "", fmt.Errorf("unsupported HTTP mode %q", cfg.Mode)
	}

	var bodyReader io.Reader
	if bodyStr != "" {
		bodyReader = strings.NewReader(bodyStr)
	}
	req, err := http.NewRequestWithContext(ctx, cfg.Method, targetURL, bodyReader)
	if err != nil {
		return nil, "", "", err
	}

	for _, h := range resolvedHeaders {
		k := h.Key
		v := h.Value
		if cfg.Mode == core.WebReconModeFuzz {
			k = core.ApplyFuzzMarker(k, word)
			v = core.ApplyFuzzMarker(v, word)
		}
		if strings.EqualFold(k, "Host") {
			if hostHeader == "" {
				hostHeader = v
			}
			continue
		}
		req.Header.Add(k, v)
	}

	if hostHeader != "" {
		req.Host = hostHeader
	}
	if authKey != "" && authVal != "" && req.Header.Get(authKey) == "" {
		req.Header.Set(authKey, authVal)
	}
	if req.Header.Get("User-Agent") == "" {
		req.Header.Set("User-Agent", cfg.UserAgent)
	}
	return req, targetURL, hostHeader, nil
}

func (e *Engine) buildHTTPTransport(route apiclient.ProxyTarget, tlsSkipVerify bool, concurrency int) (*http.Transport, func()) {
	maxConns := concurrency * 2
	if maxConns < 32 {
		maxConns = 32
	}
	tr := &http.Transport{
		TLSClientConfig: &tls.Config{
			InsecureSkipVerify: tlsSkipVerify, //nolint:gosec // Explicit operator opt-in for self-signed targets (F-51).
		},
		MaxIdleConns:          maxConns,
		MaxIdleConnsPerHost:   maxConns,
		IdleConnTimeout:       30 * time.Second,
		TLSHandshakeTimeout:   10 * time.Second,
		ExpectContinueTimeout: 1 * time.Second,
		DisableCompression:    false,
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

func (e *Engine) finalizeScan(scan *activeScan, ctx context.Context, runErr error, emitStatus func()) {
	nowStr := time.Now().UTC().Format(time.RFC3339)
	scan.mu.Lock()
	switch {
	case scan.stoppedByUsr || errors.Is(ctx.Err(), context.Canceled):
		scan.status.State = core.WebReconStateStopped
	case runErr != nil:
		scan.status.State = core.WebReconStateError
		scan.status.LastError = runErr.Error()
	default:
		scan.status.State = core.WebReconStateCompleted
	}
	scan.status.UpdatedAt = nowStr
	scan.status.FinishedAt = nowStr
	scan.mu.Unlock()
	emitStatus()
}

func (s *activeScan) nextFindingID() string {
	seq := atomic.AddUint64(&s.findingSeq, 1)
	return fmt.Sprintf("%s-hit-%d", s.id, seq)
}

func (s *activeScan) recordCompleted(matched bool, filtered bool, isErr bool) {
	s.mu.Lock()
	s.status.Completed++
	if filtered {
		s.status.FilteredCount++
	}
	if isErr {
		s.status.ErrorCount++
	}
	s.status.UpdatedAt = time.Now().UTC().Format(time.RFC3339)
	s.mu.Unlock()
}

func (s *activeScan) recordFinding(f core.WebReconFinding) bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.status.Completed++
	s.status.FindingsCount++
	s.status.UpdatedAt = time.Now().UTC().Format(time.RFC3339)
	if len(s.findings) >= core.WebReconMaxFindingsPerScan {
		return false
	}
	s.findings = append(s.findings, f)
	return true
}

func (s *activeScan) updateRPS() {
	s.mu.Lock()
	defer s.mu.Unlock()
	elapsed := time.Since(s.startedTime).Seconds()
	if elapsed > 0.05 {
		s.status.RequestsPerSec = float64(int((float64(s.status.Completed)/elapsed)*10)) / 10.0
	}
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

func buildSafeBodyPreview(body []byte, readTruncated bool) (string, bool) {
	if len(body) == 0 {
		return "", false
	}
	isBinary := !utf8.Valid(body) || bytes.IndexByte(body, 0) >= 0
	if isBinary {
		return fmt.Sprintf("[binary response: %d bytes]", len(body)), readTruncated
	}
	if len(body) > core.WebReconMaxBodyPreviewBytes {
		return string(body[:core.WebReconMaxBodyPreviewBytes]), true
	}
	return string(body), readTruncated
}

func formatHeaders(h http.Header) string {
	keys := make([]string, 0, len(h))
	for k := range h {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	var b strings.Builder
	for _, k := range keys {
		for _, v := range h[k] {
			b.WriteString(k)
			b.WriteString(": ")
			b.WriteString(v)
			b.WriteByte('\n')
		}
	}
	return b.String()
}

func cloneHeadersCapped(h http.Header) map[string][]string {
	out := make(map[string][]string, len(h))
	count := 0
	for k, vals := range h {
		if count >= 40 {
			break
		}
		cp := make([]string, len(vals))
		copy(cp, vals)
		out[k] = cp
		count++
	}
	return out
}

func randomHexToken(numBytes int) string {
	b := make([]byte, numBytes)
	if _, err := rand.Read(b); err != nil {
		return fmt.Sprintf("%x", time.Now().UnixNano())
	}
	return hex.EncodeToString(b)
}
