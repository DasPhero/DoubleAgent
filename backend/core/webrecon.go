package core

import (
	"bytes"
	"errors"
	"fmt"
	"net"
	"net/url"
	"regexp"
	"sort"
	"strconv"
	"strings"
)

// WebReconMode selects the active web reconnaissance strategy (F-51).
type WebReconMode string

const (
	WebReconModeSubdir    WebReconMode = "subdir"
	WebReconModeSubdomain WebReconMode = "subdomain"
	WebReconModeVHost     WebReconMode = "vhost"
	WebReconModeFuzz      WebReconMode = "fuzz"
)

// WebReconState tracks the lifecycle of a Web Recon scan (F-51).
type WebReconState string

const (
	WebReconStatePending     WebReconState = "pending"
	WebReconStateCalibrating WebReconState = "calibrating"
	WebReconStateRunning     WebReconState = "running"
	WebReconStatePaused      WebReconState = "paused"
	WebReconStateCompleted   WebReconState = "completed"
	WebReconStateStopped     WebReconState = "stopped"
	WebReconStateError       WebReconState = "error"
)

// WebReconWordlistSource defines where candidate payloads originate (F-51).
type WebReconWordlistSource string

const (
	WebReconWordlistBuiltin    WebReconWordlistSource = "builtin"
	WebReconWordlistFile       WebReconWordlistSource = "file"
	WebReconWordlistCustom     WebReconWordlistSource = "custom"
	WebReconWordlistVaultCreds WebReconWordlistSource = "vault-creds"
)

// WebReconCredListMode selects which projection of the Engagement Credential Pool (F-36) is used as payloads (F-51).
type WebReconCredListMode string

const (
	WebReconCredModeUsers     WebReconCredListMode = "users"
	WebReconCredModePasswords WebReconCredListMode = "passwords"
	WebReconCredModeUserPass  WebReconCredListMode = "userpass"
)

// WebReconVaultCredSummary exposes non-secret counts and lockout policy for the active engagement credential pool (F-51, F-36, F-40).
type WebReconVaultCredSummary struct {
	EngagementID     string `json:"engagementId,omitempty"`
	VaultLocked      bool   `json:"vaultLocked"`
	TotalEntries     int    `json:"totalEntries"`
	UniqueUsers      int    `json:"uniqueUsers"`
	UniqueSecrets    int    `json:"uniqueSecrets"`
	UserPassPairs    int    `json:"userPassPairs"`
	LockoutMax       int    `json:"lockoutMax,omitempty"`
	LockoutWindowMin int    `json:"lockoutWindowMin,omitempty"`
}

// WebReconCredCandidate holds one Go-internal credential payload paired with a redacted display label (Golden Rule 2, F-51).
type WebReconCredCandidate struct {
	Payload      string
	DisplayLabel string
	IsSecret     bool
}

const (
	WebReconDefaultConcurrency    = 20
	WebReconMaxConcurrency        = 100
	WebReconDefaultTimeoutSec     = 10
	WebReconMaxTimeoutSec         = 60
	WebReconMaxRatePerSec         = 500
	WebReconMaxDelayMs            = 10000
	WebReconDefaultRecursionDepth = 2
	WebReconMaxRecursionDepth     = 4
	WebReconMaxWordlistEntries    = 250000
	WebReconMaxFindingsPerScan    = 5000
	WebReconMaxBodyPreviewBytes   = 32 * 1024
	WebReconDefaultUserAgent      = "DoubleAgent-WebRecon/1.0"
	WebReconFuzzToken             = "FUZZ"
)

// WebReconWordlistInfo describes an available built-in or auto-discovered system wordlist (F-51).
type WebReconWordlistInfo struct {
	ID          string `json:"id"`
	Name        string `json:"name"`
	Category    string `json:"category"` // "subdir" | "api" | "subdomain" | "vhost" | "params" | "system"
	Source      string `json:"source"`   // "builtin" | "system"
	Path        string `json:"path,omitempty"`
	Description string `json:"description,omitempty"`
	EntryCount  int    `json:"entryCount"`
	SizeBytes   int64  `json:"sizeBytes,omitempty"`
}

// WebReconFilter configures ffuf-style match and filter criteria (F-51).
type WebReconFilter struct {
	MatchStatus  []int   `json:"matchStatus,omitempty"`
	FilterStatus []int   `json:"filterStatus,omitempty"`
	MatchSizes   []int64 `json:"matchSizes,omitempty"`
	FilterSizes  []int64 `json:"filterSizes,omitempty"`
	MatchWords   []int   `json:"matchWords,omitempty"`
	FilterWords  []int   `json:"filterWords,omitempty"`
	MatchLines   []int   `json:"matchLines,omitempty"`
	FilterLines  []int   `json:"filterLines,omitempty"`
	MatchRegex   string  `json:"matchRegex,omitempty"`
	FilterRegex  string  `json:"filterRegex,omitempty"`
}

// WebReconCalibrationRule captures an auto-calibrated soft-404/catch-all or DNS wildcard signature (F-51).
type WebReconCalibrationRule struct {
	Label             string   `json:"label"`
	Kind              string   `json:"kind"` // "http" | "dns"
	StatusCode        int      `json:"statusCode,omitempty"`
	SizeBytes         int64    `json:"sizeBytes,omitempty"`
	SizeMinusInputLen int64    `json:"sizeMinusInputLen,omitempty"`
	MatchAdjustedSize bool     `json:"matchAdjustedSize,omitempty"`
	Words             int      `json:"words,omitempty"`
	Lines             int      `json:"lines,omitempty"`
	DnsValues         []string `json:"dnsValues,omitempty"`
}

// WebReconScanConfig configures an active Web Recon scan (F-51).
type WebReconScanConfig struct {
	ScanID          string                 `json:"scanId,omitempty"`
	Mode            WebReconMode           `json:"mode"`
	EngagementID    string                 `json:"engagementId,omitempty"`
	EnvID           string                 `json:"envId,omitempty"`
	Target          string                 `json:"target"`
	Domain          string                 `json:"domain,omitempty"`
	Method          string                 `json:"method,omitempty"`
	Headers         []ApiKeyValue          `json:"headers,omitempty"`
	Body            string                 `json:"body,omitempty"`
	Auth            ApiAuthConfig          `json:"auth,omitempty"`
	Variables       []ApiKeyValue          `json:"variables,omitempty"`
	RouteID         string                 `json:"routeId,omitempty"`
	TlsSkipVerify   bool                   `json:"tlsSkipVerify,omitempty"`
	FollowRedirects bool                   `json:"followRedirects,omitempty"`
	UserAgent       string                 `json:"userAgent,omitempty"`
	DnsServer       string                 `json:"dnsServer,omitempty"`
	WordlistSource  WebReconWordlistSource `json:"wordlistSource"`
	WordlistID      string                 `json:"wordlistId,omitempty"`
	WordlistPath    string                 `json:"wordlistPath,omitempty"`
	CustomWords     []string               `json:"customWords,omitempty"`
	CredListMode    WebReconCredListMode   `json:"credListMode,omitempty"`
	Extensions      []string               `json:"extensions,omitempty"`
	Recursion       bool                   `json:"recursion,omitempty"`
	RecursionDepth  int                    `json:"recursionDepth,omitempty"`
	AutoCalibrate   bool                   `json:"autoCalibrate"`
	Concurrency     int                    `json:"concurrency,omitempty"`
	RatePerSec      int                    `json:"ratePerSec,omitempty"`
	DelayMs         int                    `json:"delayMs,omitempty"`
	TimeoutSec      int                    `json:"timeoutSec,omitempty"`
	Filter          WebReconFilter         `json:"filter,omitempty"`
}

// WebReconFinding represents a single matched path, subdomain, vhost, or fuzzed hit (F-51).
type WebReconFinding struct {
	ID               string              `json:"id"`
	ScanID           string              `json:"scanId"`
	Mode             WebReconMode        `json:"mode"`
	Input            string              `json:"input"`
	Target           string              `json:"target"`
	HostHeader       string              `json:"hostHeader,omitempty"`
	Method           string              `json:"method,omitempty"`
	StatusCode       int                 `json:"statusCode,omitempty"`
	Status           string              `json:"status,omitempty"`
	SizeBytes        int64               `json:"sizeBytes,omitempty"`
	Words            int                 `json:"words,omitempty"`
	Lines            int                 `json:"lines,omitempty"`
	ContentType      string              `json:"contentType,omitempty"`
	RedirectLocation string              `json:"redirectLocation,omitempty"`
	DurationMs       int64               `json:"durationMs"`
	Depth            int                 `json:"depth,omitempty"`
	DnsRecords       []string            `json:"dnsRecords,omitempty"`
	Headers          map[string][]string `json:"headers,omitempty"`
	RawHeaders       string              `json:"rawHeaders,omitempty"`
	BodyPreview      string              `json:"bodyPreview,omitempty"`
	BodyTruncated    bool                `json:"bodyTruncated,omitempty"`
	MatchedAt        string              `json:"matchedAt"`
}

// WebReconScanStatus reports real-time progress and telemetry for a Web Recon scan (F-51).
type WebReconScanStatus struct {
	ScanID         string                    `json:"scanId"`
	Mode           WebReconMode              `json:"mode"`
	Target         string                    `json:"target"`
	Domain         string                    `json:"domain,omitempty"`
	State          WebReconState             `json:"state"`
	RouteUsed      string                    `json:"routeUsed,omitempty"`
	WordlistLabel  string                    `json:"wordlistLabel,omitempty"`
	TotalTasks     int                       `json:"totalTasks"`
	Completed      int                       `json:"completed"`
	FindingsCount  int                       `json:"findingsCount"`
	FilteredCount  int                       `json:"filteredCount"`
	ErrorCount     int                       `json:"errorCount"`
	RequestsPerSec float64                   `json:"requestsPerSec"`
	CurrentDepth   int                       `json:"currentDepth,omitempty"`
	QueuedDirs     int                       `json:"queuedDirs,omitempty"`
	Calibration    []WebReconCalibrationRule `json:"calibration,omitempty"`
	LockoutWarning string                    `json:"lockoutWarning,omitempty"`
	StartedAt      string                    `json:"startedAt,omitempty"`
	UpdatedAt      string                    `json:"updatedAt,omitempty"`
	FinishedAt     string                    `json:"finishedAt,omitempty"`
	LastError      string                    `json:"lastError,omitempty"`
}

// WebReconScanSnapshot bundles scan status, redacted config, and accumulated findings (F-51).
type WebReconScanSnapshot struct {
	Status   WebReconScanStatus `json:"status"`
	Config   WebReconScanConfig `json:"config"`
	Findings []WebReconFinding  `json:"findings"`
}

// WebReconProbeSample captures one canary probe response used by HTTP Auto-Calibration (F-51).
type WebReconProbeSample struct {
	InputLen   int
	StatusCode int
	SizeBytes  int64
	Words      int
	Lines      int
	Err        error
}

var domainHostRe = regexp.MustCompile(`^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$`)
var extensionRe = regexp.MustCompile(`^\.?[A-Za-z0-9_-]{1,16}$`)

// NormalizeDomainHost cleans and validates a root DNS domain name (F-51).
func NormalizeDomainHost(raw string) (string, error) {
	s := strings.TrimSpace(raw)
	if s == "" {
		return "", errors.New("domain is required")
	}
	if strings.Contains(s, "://") {
		parsed, err := url.Parse(s)
		if err != nil {
			return "", fmt.Errorf("invalid domain URL: %w", err)
		}
		s = parsed.Hostname()
	}
	if host, _, err := net.SplitHostPort(s); err == nil && host != "" {
		s = host
	}
	s = strings.TrimSpace(strings.TrimSuffix(strings.TrimPrefix(strings.ToLower(s), "*."), "."))
	if slash := strings.IndexByte(s, '/'); slash >= 0 {
		s = s[:slash]
	}
	if net.ParseIP(s) != nil {
		return "", fmt.Errorf("domain must be a hostname, not an IP address: %q", raw)
	}
	if s == "" || !domainHostRe.MatchString(s) {
		return "", fmt.Errorf("invalid domain %q (expected e.g. example.com or corp.local)", raw)
	}
	return s, nil
}

// NormalizeDnsServer normalizes a custom DNS resolver address to host:port (default :53) (F-51).
func NormalizeDnsServer(raw string) (string, error) {
	s := strings.TrimSpace(raw)
	if s == "" {
		return "", nil
	}
	if strings.Contains(s, "://") {
		return "", fmt.Errorf("dns server must be host or host:port, not a URL: %q", raw)
	}
	if host, port, err := net.SplitHostPort(s); err == nil {
		if host == "" {
			return "", fmt.Errorf("invalid dns server %q", raw)
		}
		p, err := strconv.Atoi(port)
		if err != nil || p < 1 || p > 65535 {
			return "", fmt.Errorf("invalid dns port in %q", raw)
		}
		return net.JoinHostPort(host, strconv.Itoa(p)), nil
	}
	if ip := net.ParseIP(s); ip != nil {
		return net.JoinHostPort(ip.String(), "53"), nil
	}
	// Accept hostname without port (e.g., dc01.corp.local)
	if strings.ContainsAny(s, " \t\r\n/") {
		return "", fmt.Errorf("invalid dns server %q", raw)
	}
	return net.JoinHostPort(s, "53"), nil
}

// NormalizeWebReconExtensions deduplicates and sanitizes file extensions to leading-dot form (F-51).
func NormalizeWebReconExtensions(raw []string) []string {
	seen := make(map[string]struct{}, len(raw))
	out := make([]string, 0, len(raw))
	for _, item := range raw {
		for _, part := range strings.Split(item, ",") {
			p := strings.TrimSpace(part)
			if p == "" {
				continue
			}
			if !extensionRe.MatchString(p) {
				continue
			}
			if !strings.HasPrefix(p, ".") {
				p = "." + p
			}
			key := strings.ToLower(p)
			if _, ok := seen[key]; ok {
				continue
			}
			seen[key] = struct{}{}
			out = append(out, p)
		}
	}
	return out
}

// NormalizeWebReconConfig validates and clamps all Web Recon scan settings (F-51).
func NormalizeWebReconConfig(cfg WebReconScanConfig) (WebReconScanConfig, error) {
	out := cfg
	out.Mode = WebReconMode(strings.ToLower(strings.TrimSpace(string(out.Mode))))
	switch out.Mode {
	case WebReconModeSubdir, WebReconModeSubdomain, WebReconModeVHost, WebReconModeFuzz:
	default:
		return out, fmt.Errorf("unsupported web recon mode %q", cfg.Mode)
	}

	out.Target = strings.TrimSpace(out.Target)
	out.Domain = strings.TrimSpace(out.Domain)

	out.Method = strings.ToUpper(strings.TrimSpace(out.Method))
	if out.Method == "" {
		out.Method = "GET"
	}
	switch out.Method {
	case "GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS":
	default:
		return out, fmt.Errorf("unsupported HTTP method %q", out.Method)
	}

	out.UserAgent = strings.TrimSpace(out.UserAgent)
	if out.UserAgent == "" {
		out.UserAgent = WebReconDefaultUserAgent
	}

	if out.Concurrency <= 0 {
		out.Concurrency = WebReconDefaultConcurrency
	}
	if out.Concurrency > WebReconMaxConcurrency {
		out.Concurrency = WebReconMaxConcurrency
	}
	if out.TimeoutSec <= 0 {
		out.TimeoutSec = WebReconDefaultTimeoutSec
	}
	if out.TimeoutSec > WebReconMaxTimeoutSec {
		out.TimeoutSec = WebReconMaxTimeoutSec
	}
	if out.RatePerSec < 0 {
		out.RatePerSec = 0
	}
	if out.RatePerSec > WebReconMaxRatePerSec {
		out.RatePerSec = WebReconMaxRatePerSec
	}
	if out.DelayMs < 0 {
		out.DelayMs = 0
	}
	if out.DelayMs > WebReconMaxDelayMs {
		out.DelayMs = WebReconMaxDelayMs
	}
	if out.Recursion {
		if out.RecursionDepth <= 0 {
			out.RecursionDepth = WebReconDefaultRecursionDepth
		}
		if out.RecursionDepth > WebReconMaxRecursionDepth {
			out.RecursionDepth = WebReconMaxRecursionDepth
		}
	} else {
		out.RecursionDepth = 0
	}

	out.Extensions = NormalizeWebReconExtensions(out.Extensions)

	// Validate wordlist source
	out.WordlistSource = WebReconWordlistSource(strings.ToLower(strings.TrimSpace(string(out.WordlistSource))))
	if out.WordlistSource == "" {
		out.WordlistSource = WebReconWordlistBuiltin
	}
	switch out.WordlistSource {
	case WebReconWordlistBuiltin:
		if strings.TrimSpace(out.WordlistID) == "" {
			switch out.Mode {
			case WebReconModeSubdomain, WebReconModeVHost:
				out.WordlistID = "builtin-subdomains"
			case WebReconModeFuzz:
				out.WordlistID = "builtin-params"
			default:
				out.WordlistID = "builtin-dirs"
			}
		}
	case WebReconWordlistFile:
		out.WordlistPath = strings.TrimSpace(out.WordlistPath)
		if out.WordlistPath == "" {
			return out, errors.New("wordlist file path is required")
		}
	case WebReconWordlistCustom:
		cleaned := make([]string, 0, len(out.CustomWords))
		for _, w := range out.CustomWords {
			t := strings.TrimSpace(w)
			if t == "" || strings.HasPrefix(t, "#") {
				continue
			}
			cleaned = append(cleaned, t)
		}
		if len(cleaned) == 0 {
			return out, errors.New("custom wordlist must contain at least one non-empty entry")
		}
		out.CustomWords = cleaned
	case WebReconWordlistVaultCreds:
		if strings.TrimSpace(out.EngagementID) == "" {
			return out, errors.New("engagement credentials wordlist requires an active engagement")
		}
		out.CredListMode = WebReconCredListMode(strings.ToLower(strings.TrimSpace(string(out.CredListMode))))
		if out.CredListMode == "" {
			out.CredListMode = WebReconCredModeUsers
		}
		switch out.CredListMode {
		case WebReconCredModeUsers, WebReconCredModePasswords, WebReconCredModeUserPass:
		default:
			return out, fmt.Errorf("unsupported credential list mode %q", cfg.CredListMode)
		}
	default:
		return out, fmt.Errorf("unsupported wordlist source %q", cfg.WordlistSource)
	}

	// Mode-specific target & parameter validation
	switch out.Mode {
	case WebReconModeSubdir:
		u, err := validateHTTPTargetURL(out.Target, false)
		if err != nil {
			return out, err
		}
		out.Target = u

	case WebReconModeSubdomain:
		domSrc := out.Domain
		if domSrc == "" {
			domSrc = out.Target
		}
		dom, err := NormalizeDomainHost(domSrc)
		if err != nil {
			return out, err
		}
		out.Domain = dom
		out.Target = dom
		dnsSrv, err := NormalizeDnsServer(out.DnsServer)
		if err != nil {
			return out, err
		}
		out.DnsServer = dnsSrv

	case WebReconModeVHost:
		u, err := validateHTTPTargetURL(out.Target, false)
		if err != nil {
			return out, err
		}
		out.Target = u
		domSrc := out.Domain
		if domSrc == "" {
			if parsed, err := url.Parse(u); err == nil {
				domSrc = parsed.Hostname()
			}
		}
		dom, err := NormalizeDomainHost(domSrc)
		if err != nil {
			return out, fmt.Errorf("vhost mode requires a valid root domain: %w", err)
		}
		out.Domain = dom

	case WebReconModeFuzz:
		u, err := validateHTTPTargetURL(out.Target, true)
		if err != nil {
			return out, err
		}
		out.Target = u
		if !HasFuzzMarker(out) {
			return out, fmt.Errorf("fuzz mode requires at least one %s marker in URL, headers, or body", WebReconFuzzToken)
		}
	}

	// Validate regex filters early
	if _, err := CompileWebReconFilter(out.Filter); err != nil {
		return out, err
	}

	return out, nil
}

func validateHTTPTargetURL(raw string, allowFuzzInURL bool) (string, error) {
	s := strings.TrimSpace(raw)
	if s == "" {
		return "", errors.New("target URL is required")
	}
	if !strings.Contains(s, "://") {
		s = "http://" + s
	}
	parseCandidate := s
	if allowFuzzInURL {
		parseCandidate = strings.ReplaceAll(parseCandidate, WebReconFuzzToken, "fuzzplaceholder")
	}
	parsed, err := url.Parse(parseCandidate)
	if err != nil {
		return "", fmt.Errorf("invalid target URL: %w", err)
	}
	if parsed.Scheme != "http" && parsed.Scheme != "https" {
		return "", fmt.Errorf("target URL scheme must be http or https, got %q", parsed.Scheme)
	}
	if strings.TrimSpace(parsed.Host) == "" {
		return "", errors.New("target URL must include a host")
	}
	return s, nil
}

// HasFuzzMarker checks whether a scan configuration contains at least one FUZZ token (F-51).
func HasFuzzMarker(cfg WebReconScanConfig) bool {
	if strings.Contains(cfg.Target, WebReconFuzzToken) || strings.Contains(cfg.Body, WebReconFuzzToken) {
		return true
	}
	for _, h := range cfg.Headers {
		if !h.Enabled {
			continue
		}
		if strings.Contains(h.Key, WebReconFuzzToken) || strings.Contains(h.Value, WebReconFuzzToken) {
			return true
		}
	}
	return false
}

// ApplyFuzzMarker replaces every FUZZ placeholder in template with word (F-51).
func ApplyFuzzMarker(template string, word string) string {
	return strings.ReplaceAll(template, WebReconFuzzToken, word)
}

// ExpandSubdirCandidates joins a directory prefix with wordlist entries and optional extensions (F-51).
func ExpandSubdirCandidates(prefix string, words []string, extensions []string) []string {
	cleanPrefix := strings.Trim(strings.TrimSpace(prefix), "/")
	exts := NormalizeWebReconExtensions(extensions)

	seen := make(map[string]struct{}, len(words)*(1+len(exts)))
	out := make([]string, 0, len(words)*(1+len(exts)))

	addPath := func(rel string) {
		rel = strings.TrimLeft(rel, "/")
		if rel == "" {
			return
		}
		full := rel
		if cleanPrefix != "" {
			full = cleanPrefix + "/" + rel
		}
		if _, ok := seen[full]; ok {
			return
		}
		seen[full] = struct{}{}
		out = append(out, full)
	}

	for _, rawWord := range words {
		w := strings.TrimSpace(rawWord)
		if w == "" || strings.HasPrefix(w, "#") {
			continue
		}
		w = strings.TrimLeft(w, "/")
		if w == "" {
			continue
		}
		addPath(w)
		// Avoid appending extensions to directory-suffixed entries or words that already contain a file extension.
		if len(exts) > 0 && !strings.HasSuffix(w, "/") && !wordHasExtension(w) {
			for _, ext := range exts {
				addPath(w + ext)
			}
		}
	}
	return out
}

func wordHasExtension(word string) bool {
	lastSeg := word
	if idx := strings.LastIndexByte(word, '/'); idx >= 0 {
		lastSeg = word[idx+1:]
	}
	dot := strings.LastIndexByte(lastSeg, '.')
	return dot > 0 && dot < len(lastSeg)-1
}

// JoinTargetPath cleanly appends a candidate relative path to an HTTP base URL (F-51).
func JoinTargetPath(baseURL string, relPath string) string {
	rel := strings.TrimLeft(strings.TrimSpace(relPath), "/")
	if strings.Contains(baseURL, WebReconFuzzToken) {
		return ApplyFuzzMarker(baseURL, rel)
	}
	base := strings.TrimRight(strings.TrimSpace(baseURL), "/")
	if rel == "" {
		return base + "/"
	}
	return base + "/" + rel
}

// CountResponseMetrics computes ffuf-compatible response size, word count, and line count (F-51).
func CountResponseMetrics(body []byte) (sizeBytes int64, words int, lines int) {
	sizeBytes = int64(len(body))
	if len(body) == 0 {
		return 0, 0, 0
	}
	words = len(bytes.Fields(body))
	lines = bytes.Count(body, []byte("\n")) + 1
	if body[len(body)-1] == '\n' {
		lines--
	}
	if lines < 1 {
		lines = 1
	}
	return sizeBytes, words, lines
}

// CompiledWebReconFilter holds pre-compiled match/filter lookup sets and regexes (F-51).
type CompiledWebReconFilter struct {
	matchStatus  map[int]struct{}
	filterStatus map[int]struct{}
	matchSizes   map[int64]struct{}
	filterSizes  map[int64]struct{}
	matchWords   map[int]struct{}
	filterWords  map[int]struct{}
	matchLines   map[int]struct{}
	filterLines  map[int]struct{}
	matchRe      *regexp.Regexp
	filterRe     *regexp.Regexp
}

// CompileWebReconFilter compiles numeric sets and regex expressions for fast worker-pool evaluation (F-51).
func CompileWebReconFilter(f WebReconFilter) (*CompiledWebReconFilter, error) {
	cf := &CompiledWebReconFilter{
		matchStatus:  intSliceToSet(f.MatchStatus),
		filterStatus: intSliceToSet(f.FilterStatus),
		matchSizes:   int64SliceToSet(f.MatchSizes),
		filterSizes:  int64SliceToSet(f.FilterSizes),
		matchWords:   intSliceToSet(f.MatchWords),
		filterWords:  intSliceToSet(f.FilterWords),
		matchLines:   intSliceToSet(f.MatchLines),
		filterLines:  intSliceToSet(f.FilterLines),
	}
	if s := strings.TrimSpace(f.MatchRegex); s != "" {
		re, err := regexp.Compile(s)
		if err != nil {
			return nil, fmt.Errorf("invalid match regex: %w", err)
		}
		cf.matchRe = re
	}
	if s := strings.TrimSpace(f.FilterRegex); s != "" {
		re, err := regexp.Compile(s)
		if err != nil {
			return nil, fmt.Errorf("invalid filter regex: %w", err)
		}
		cf.filterRe = re
	}
	return cf, nil
}

// Matches returns true when an HTTP response passes all configured match/filter rules (F-51).
func (cf *CompiledWebReconFilter) Matches(status int, size int64, words int, lines int, body string) bool {
	if cf == nil {
		return true
	}
	// Match rules (if specified, response MUST match them)
	if len(cf.matchStatus) > 0 {
		if _, ok := cf.matchStatus[status]; !ok {
			return false
		}
	}
	if len(cf.matchSizes) > 0 {
		if _, ok := cf.matchSizes[size]; !ok {
			return false
		}
	}
	if len(cf.matchWords) > 0 {
		if _, ok := cf.matchWords[words]; !ok {
			return false
		}
	}
	if len(cf.matchLines) > 0 {
		if _, ok := cf.matchLines[lines]; !ok {
			return false
		}
	}
	if cf.matchRe != nil && !cf.matchRe.MatchString(body) {
		return false
	}

	// Filter rules (if any filter matches, exclude the response)
	if _, ok := cf.filterStatus[status]; ok {
		return false
	}
	if _, ok := cf.filterSizes[size]; ok {
		return false
	}
	if _, ok := cf.filterWords[words]; ok {
		return false
	}
	if _, ok := cf.filterLines[lines]; ok {
		return false
	}
	if cf.filterRe != nil && cf.filterRe.MatchString(body) {
		return false
	}
	return true
}

// BuildHttpCalibrationRules inspects canary probe samples and derives soft-404 / catch-all filter rules (F-51).
func BuildHttpCalibrationRules(samples []WebReconProbeSample) []WebReconCalibrationRule {
	valid := make([]WebReconProbeSample, 0, len(samples))
	for _, s := range samples {
		if s.Err != nil || s.StatusCode <= 0 {
			continue
		}
		valid = append(valid, s)
	}
	if len(valid) < 2 {
		return nil
	}

	// Group by status code
	byStatus := make(map[int][]WebReconProbeSample)
	for _, s := range valid {
		byStatus[s.StatusCode] = append(byStatus[s.StatusCode], s)
	}

	statuses := make([]int, 0, len(byStatus))
	for st := range byStatus {
		statuses = append(statuses, st)
	}
	sort.Ints(statuses)

	var rules []WebReconCalibrationRule
	for _, st := range statuses {
		group := byStatus[st]
		if len(group) < 2 {
			continue
		}
		first := group[0]
		sameSize := true
		sameAdjustedSize := true
		sameWords := true
		sameLines := true
		firstAdj := first.SizeBytes - int64(first.InputLen)

		for _, g := range group[1:] {
			if g.SizeBytes != first.SizeBytes {
				sameSize = false
			}
			if g.SizeBytes-int64(g.InputLen) != firstAdj {
				sameAdjustedSize = false
			}
			if g.Words != first.Words {
				sameWords = false
			}
			if g.Lines != first.Lines {
				sameLines = false
			}
		}

		if sameSize {
			rules = append(rules, WebReconCalibrationRule{
				Label:      fmt.Sprintf("HTTP %d · size=%dB · words=%d · lines=%d", st, first.SizeBytes, first.Words, first.Lines),
				Kind:       "http",
				StatusCode: st,
				SizeBytes:  first.SizeBytes,
				Words:      first.Words,
				Lines:      first.Lines,
			})
			continue
		}
		if sameAdjustedSize {
			rules = append(rules, WebReconCalibrationRule{
				Label:             fmt.Sprintf("HTTP %d · reflected size=%d+len(input) · words=%d · lines=%d", st, firstAdj, first.Words, first.Lines),
				Kind:              "http",
				StatusCode:        st,
				SizeMinusInputLen: firstAdj,
				MatchAdjustedSize: true,
				Words:             first.Words,
				Lines:             first.Lines,
			})
			continue
		}
		if sameWords && sameLines {
			rules = append(rules, WebReconCalibrationRule{
				Label:      fmt.Sprintf("HTTP %d · words=%d · lines=%d", st, first.Words, first.Lines),
				Kind:       "http",
				StatusCode: st,
				SizeBytes:  -1,
				Words:      first.Words,
				Lines:      first.Lines,
			})
		}
	}
	return rules
}

// MatchesHttpCalibration returns true if a response matches an auto-calibrated baseline noise signature (F-51).
func MatchesHttpCalibration(rules []WebReconCalibrationRule, status int, size int64, inputLen int, words int, lines int) bool {
	for _, r := range rules {
		if r.Kind != "http" || r.StatusCode != status {
			continue
		}
		if r.MatchAdjustedSize {
			if size-int64(inputLen) == r.SizeMinusInputLen {
				return true
			}
			continue
		}
		if r.SizeBytes >= 0 {
			if size == r.SizeBytes {
				return true
			}
			continue
		}
		if words == r.Words && lines == r.Lines {
			return true
		}
	}
	return false
}

// BuildDnsWildcardRules builds a wildcard DNS calibration rule from canary record sets (F-51).
func BuildDnsWildcardRules(canaryRecordSets [][]string) []WebReconCalibrationRule {
	valSet := make(map[string]struct{})
	for _, recs := range canaryRecordSets {
		for _, r := range recs {
			v := strings.TrimSpace(r)
			if v != "" {
				valSet[v] = struct{}{}
			}
		}
	}
	if len(valSet) == 0 {
		return nil
	}
	vals := make([]string, 0, len(valSet))
	for v := range valSet {
		vals = append(vals, v)
	}
	sort.Strings(vals)
	return []WebReconCalibrationRule{
		{
			Label:     fmt.Sprintf("DNS wildcard · %s", strings.Join(vals, ", ")),
			Kind:      "dns",
			DnsValues: vals,
		},
	}
}

// MatchesDnsWildcard returns true when all resolved records belong to the wildcard DNS signature (F-51).
func MatchesDnsWildcard(rules []WebReconCalibrationRule, records []string) bool {
	if len(records) == 0 {
		return true
	}
	wildcardSet := make(map[string]struct{})
	for _, r := range rules {
		if r.Kind != "dns" {
			continue
		}
		for _, v := range r.DnsValues {
			wildcardSet[v] = struct{}{}
		}
	}
	if len(wildcardSet) == 0 {
		return false
	}
	for _, rec := range records {
		if _, ok := wildcardSet[strings.TrimSpace(rec)]; !ok {
			return false
		}
	}
	return true
}

// BuildWebReconCredCandidates projects Engagement Credential Pool entries into deduplicated payloads with safe display labels (F-51, F-36).
// Passwords are never trimmed so exact whitespace secrets are preserved, and IsSecret marks payloads that must be masked in UI snapshots.
func BuildWebReconCredCandidates(creds []CredentialEntry, mode WebReconCredListMode) []WebReconCredCandidate {
	normMode := WebReconCredListMode(strings.ToLower(strings.TrimSpace(string(mode))))
	if normMode == "" {
		normMode = WebReconCredModeUsers
	}
	seen := make(map[string]struct{}, len(creds))
	out := make([]WebReconCredCandidate, 0, len(creds))

	for i, c := range creds {
		if len(out) >= WebReconMaxWordlistEntries {
			break
		}
		user := strings.TrimSpace(c.Username)
		label := strings.TrimSpace(c.Label)
		switch normMode {
		case WebReconCredModeUsers:
			if user == "" {
				continue
			}
			if _, ok := seen[user]; ok {
				continue
			}
			seen[user] = struct{}{}
			out = append(out, WebReconCredCandidate{
				Payload:      user,
				DisplayLabel: user,
				IsSecret:     false,
			})
		case WebReconCredModePasswords:
			if c.Secret == "" {
				continue
			}
			if _, ok := seen[c.Secret]; ok {
				continue
			}
			seen[c.Secret] = struct{}{}
			dispName := label
			if dispName == "" {
				dispName = user
			}
			if dispName == "" {
				dispName = fmt.Sprintf("Secret #%d", i+1)
			}
			out = append(out, WebReconCredCandidate{
				Payload:      c.Secret,
				DisplayLabel: fmt.Sprintf("[Vault: %s]", dispName),
				IsSecret:     true,
			})
		case WebReconCredModeUserPass:
			if user == "" || c.Secret == "" {
				continue
			}
			payload := user + ":" + c.Secret
			if _, ok := seen[payload]; ok {
				continue
			}
			seen[payload] = struct{}{}
			disp := fmt.Sprintf("%s:*** [Vault]", user)
			if label != "" {
				disp = fmt.Sprintf("%s:*** [Vault: %s]", user, label)
			}
			out = append(out, WebReconCredCandidate{
				Payload:      payload,
				DisplayLabel: disp,
				IsSecret:     true,
			})
		}
	}
	return out
}

// SummarizeWebReconCreds builds non-secret counts and lockout policy telemetry for the frontend (Golden Rule 2, F-51, F-36).
func SummarizeWebReconCreds(engagementID string, vaultLocked bool, creds []CredentialEntry, policy LockoutPolicy) WebReconVaultCredSummary {
	summary := WebReconVaultCredSummary{
		EngagementID:     strings.TrimSpace(engagementID),
		VaultLocked:      vaultLocked,
		LockoutMax:       policy.MaxAttemptsPerUser,
		LockoutWindowMin: policy.LockoutWindowMinutes,
	}
	if vaultLocked {
		return summary
	}
	summary.TotalEntries = len(creds)
	summary.UniqueUsers = len(BuildWebReconCredCandidates(creds, WebReconCredModeUsers))
	summary.UniqueSecrets = len(BuildWebReconCredCandidates(creds, WebReconCredModePasswords))
	summary.UserPassPairs = len(BuildWebReconCredCandidates(creds, WebReconCredModeUserPass))
	return summary
}

// RedactWebReconConfig removes inline credentials/tokens before exposing config snapshots (Golden Rule 2, F-51).
func RedactWebReconConfig(cfg WebReconScanConfig) WebReconScanConfig {
	out := cfg
	if out.Auth.Token != "" {
		out.Auth.Token = "***REDACTED***"
	}
	if out.Auth.Password != "" {
		out.Auth.Password = "***REDACTED***"
	}
	if out.Auth.HeaderValue != "" {
		out.Auth.HeaderValue = "***REDACTED***"
	}
	if len(out.Headers) > 0 {
		redacted := make([]ApiKeyValue, len(out.Headers))
		for i, h := range out.Headers {
			redacted[i] = h
			lower := strings.ToLower(strings.TrimSpace(h.Key))
			if h.IsSecret || lower == "authorization" || lower == "cookie" || lower == "x-api-key" {
				if !strings.Contains(h.Value, "{{SECRET:") {
					redacted[i].Value = "***REDACTED***"
				}
			}
		}
		out.Headers = redacted
	}
	if len(out.Variables) > 0 {
		vars := make([]ApiKeyValue, len(out.Variables))
		for i, v := range out.Variables {
			vars[i] = v
			if v.IsSecret {
				vars[i].Value = "***REDACTED***"
			}
		}
		out.Variables = vars
	}
	return out
}

// BuildWebReconCommandExport produces a deterministic, copy-ready ffuf or curl command with secrets redacted (F-51).
func BuildWebReconCommandExport(cfg WebReconScanConfig, format string) (string, error) {
	norm, err := NormalizeWebReconConfig(cfg)
	if err != nil {
		return "", err
	}
	safe := RedactWebReconConfig(norm)
	fmtName := strings.ToLower(strings.TrimSpace(format))
	if fmtName == "" {
		fmtName = "ffuf"
	}

	wordlistArg := "/path/to/wordlist.txt"
	switch safe.WordlistSource {
	case WebReconWordlistFile:
		if safe.WordlistPath != "" {
			wordlistArg = safe.WordlistPath
		}
	case WebReconWordlistVaultCreds:
		wordlistArg = fmt.Sprintf("<engagement-vault-creds:%s>", safe.CredListMode)
	}

	switch fmtName {
	case "ffuf":
		if safe.Mode == WebReconModeSubdomain {
			// ffuf is HTTP-oriented; export a clean dnsx/dig-compatible or ffuf-vhost hint
			args := []string{"ffuf", "-u", shellQuote("https://FUZZ." + safe.Domain), "-w", shellQuote(wordlistArg)}
			if safe.AutoCalibrate {
				args = append(args, "-ac")
			}
			args = append(args, "-t", strconv.Itoa(safe.Concurrency))
			return strings.Join(args, " "), nil
		}

		targetURL := safe.Target
		if safe.Mode == WebReconModeSubdir && !strings.Contains(targetURL, WebReconFuzzToken) {
			targetURL = strings.TrimRight(targetURL, "/") + "/" + WebReconFuzzToken
		}
		args := []string{"ffuf", "-u", shellQuote(targetURL), "-w", shellQuote(wordlistArg)}
		if safe.Method != "GET" {
			args = append(args, "-X", safe.Method)
		}
		if safe.Mode == WebReconModeVHost {
			args = append(args, "-H", shellQuote("Host: FUZZ."+safe.Domain))
		}
		for _, h := range safe.Headers {
			if !h.Enabled || strings.TrimSpace(h.Key) == "" {
				continue
			}
			args = append(args, "-H", shellQuote(fmt.Sprintf("%s: %s", strings.TrimSpace(h.Key), h.Value)))
		}
		if strings.TrimSpace(safe.Body) != "" {
			args = append(args, "-d", shellQuote(safe.Body))
		}
		if safe.Mode == WebReconModeSubdir && len(safe.Extensions) > 0 {
			args = append(args, "-e", shellQuote(strings.Join(safe.Extensions, ",")))
		}
		if safe.Mode == WebReconModeSubdir && safe.Recursion {
			args = append(args, "-recursion", "-recursion-depth", strconv.Itoa(safe.RecursionDepth))
		}
		if safe.AutoCalibrate {
			args = append(args, "-ac")
		}
		if safe.FollowRedirects {
			args = append(args, "-r")
		}
		args = append(args, "-t", strconv.Itoa(safe.Concurrency))
		if safe.RatePerSec > 0 {
			args = append(args, "-rate", strconv.Itoa(safe.RatePerSec))
		}
		if len(safe.Filter.MatchStatus) > 0 {
			args = append(args, "-mc", joinInts(safe.Filter.MatchStatus))
		}
		if len(safe.Filter.FilterStatus) > 0 {
			args = append(args, "-fc", joinInts(safe.Filter.FilterStatus))
		}
		if len(safe.Filter.FilterSizes) > 0 {
			args = append(args, "-fs", joinInt64s(safe.Filter.FilterSizes))
		}
		if len(safe.Filter.FilterWords) > 0 {
			args = append(args, "-fw", joinInts(safe.Filter.FilterWords))
		}
		if len(safe.Filter.FilterLines) > 0 {
			args = append(args, "-fl", joinInts(safe.Filter.FilterLines))
		}
		if strings.TrimSpace(safe.Filter.MatchRegex) != "" {
			args = append(args, "-mr", shellQuote(safe.Filter.MatchRegex))
		}
		if strings.TrimSpace(safe.Filter.FilterRegex) != "" {
			args = append(args, "-fr", shellQuote(safe.Filter.FilterRegex))
		}
		return strings.Join(args, " "), nil

	case "curl":
		if safe.Mode == WebReconModeSubdomain {
			if safe.DnsServer != "" {
				host, _, err := net.SplitHostPort(safe.DnsServer)
				if err != nil {
					host = safe.DnsServer
				}
				return fmt.Sprintf("dig @%s %s A", shellQuote(host), shellQuote("FUZZ."+safe.Domain)), nil
			}
			return fmt.Sprintf("dig %s A", shellQuote("FUZZ."+safe.Domain)), nil
		}
		targetURL := safe.Target
		if safe.Mode == WebReconModeSubdir && !strings.Contains(targetURL, WebReconFuzzToken) {
			targetURL = strings.TrimRight(targetURL, "/") + "/" + WebReconFuzzToken
		}
		args := []string{"curl", "-i", "-sS"}
		if safe.TlsSkipVerify {
			args = append(args, "-k")
		}
		if safe.FollowRedirects {
			args = append(args, "-L")
		}
		if safe.Method != "GET" {
			args = append(args, "-X", safe.Method)
		}
		if safe.Mode == WebReconModeVHost {
			args = append(args, "-H", shellQuote("Host: FUZZ."+safe.Domain))
		}
		for _, h := range safe.Headers {
			if !h.Enabled || strings.TrimSpace(h.Key) == "" {
				continue
			}
			args = append(args, "-H", shellQuote(fmt.Sprintf("%s: %s", strings.TrimSpace(h.Key), h.Value)))
		}
		if strings.TrimSpace(safe.Body) != "" {
			args = append(args, "--data-raw", shellQuote(safe.Body))
		}
		args = append(args, shellQuote(targetURL))
		return strings.Join(args, " "), nil

	default:
		return "", fmt.Errorf("unsupported export format %q (expected ffuf or curl)", format)
	}
}

func shellQuote(s string) string {
	return "'" + strings.ReplaceAll(s, "'", `'\''`) + "'"
}

func intSliceToSet(vals []int) map[int]struct{} {
	if len(vals) == 0 {
		return nil
	}
	m := make(map[int]struct{}, len(vals))
	for _, v := range vals {
		m[v] = struct{}{}
	}
	return m
}

func int64SliceToSet(vals []int64) map[int64]struct{} {
	if len(vals) == 0 {
		return nil
	}
	m := make(map[int64]struct{}, len(vals))
	for _, v := range vals {
		m[v] = struct{}{}
	}
	return m
}

func joinInts(vals []int) string {
	parts := make([]string, len(vals))
	for i, v := range vals {
		parts[i] = strconv.Itoa(v)
	}
	return strings.Join(parts, ",")
}

func joinInt64s(vals []int64) string {
	parts := make([]string, len(vals))
	for i, v := range vals {
		parts[i] = strconv.FormatInt(v, 10)
	}
	return strings.Join(parts, ",")
}
