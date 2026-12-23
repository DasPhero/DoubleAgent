package core

import (
	"errors"
	"fmt"
	"html"
	"net"
	"net/url"
	"regexp"
	"sort"
	"strings"
	"unicode"
)

// WebSpiderScope constrains crawler traversal boundaries (F-52).
type WebSpiderScope string

const (
	WebSpiderScopeSameHost   WebSpiderScope = "same-host"
	WebSpiderScopeSameDomain WebSpiderScope = "same-domain"
)

// WebSpiderState tracks the lifecycle of a Web Spider crawl (F-52).
type WebSpiderState string

const (
	WebSpiderStatePending   WebSpiderState = "pending"
	WebSpiderStateRunning   WebSpiderState = "running"
	WebSpiderStatePaused    WebSpiderState = "paused"
	WebSpiderStateCompleted WebSpiderState = "completed"
	WebSpiderStateStopped   WebSpiderState = "stopped"
	WebSpiderStateError     WebSpiderState = "error"
)

const (
	WebSpiderDefaultMaxDepth    = 2
	WebSpiderMaxDepthLimit      = 5
	WebSpiderDefaultMaxPages    = 100
	WebSpiderMaxPagesLimit      = 1000
	WebSpiderDefaultConcurrency = 8
	WebSpiderMaxConcurrency     = 32
	WebSpiderMaxDelayMs         = 5000
	WebSpiderDefaultTimeoutSec  = 10
	WebSpiderMaxTimeoutSec      = 60
	WebSpiderDefaultMinWordLen  = 4
	WebSpiderMaxSecretFindings  = 500
	WebSpiderDefaultMaxWordLen  = 32
	WebSpiderDefaultUserAgent   = "DoubleAgent-WebSpider/1.0"
	WebSpiderMaxJSFilesPerCrawl = 60
	WebSpiderMaxWordEntries     = 25000
)

// WebSpiderConfig configures an authorized BFS web crawl and wordlist harvest (F-52).
type WebSpiderConfig struct {
	CrawlID           string         `json:"crawlId,omitempty"`
	EngagementID      string         `json:"engagementId,omitempty"`
	EnvID             string         `json:"envId,omitempty"`
	StartURL          string         `json:"startUrl"`
	Scope             WebSpiderScope `json:"scope"`
	MaxDepth          int            `json:"maxDepth"`
	MaxPages          int            `json:"maxPages"`
	Concurrency       int            `json:"concurrency"`
	DelayMs           int            `json:"delayMs,omitempty"`
	TimeoutSec        int            `json:"timeoutSec,omitempty"`
	MinWordLen        int            `json:"minWordLen"`
	MaxWordLen        int            `json:"maxWordLen"`
	ParseJS           bool           `json:"parseJs"`
	SeedRobotsSitemap bool           `json:"seedRobotsSitemap"`
	DeriveUsernames   bool           `json:"deriveUsernames"`
	TlsSkipVerify     bool           `json:"tlsSkipVerify,omitempty"`
	RouteID           string         `json:"routeId,omitempty"`
	UserAgent         string         `json:"userAgent,omitempty"`
	Headers           []ApiKeyValue  `json:"headers,omitempty"`
	Auth              ApiAuthConfig  `json:"auth,omitempty"`
	Variables         []ApiKeyValue  `json:"variables,omitempty"`
}

// WebSpiderPage records metadata for one crawled page or JS bundle (F-52).
type WebSpiderPage struct {
	URL         string `json:"url"`
	StatusCode  int    `json:"statusCode"`
	ContentType string `json:"contentType,omitempty"`
	SizeBytes   int64  `json:"sizeBytes"`
	Depth       int    `json:"depth"`
	Title       string `json:"title,omitempty"`
	LinksFound  int    `json:"linksFound"`
	DurationMs  int64  `json:"durationMs"`
	CrawledAt   string `json:"crawledAt"`
}

// WebSpiderWordStat records one harvested word and its occurrence count across crawled pages (F-52).
type WebSpiderWordStat struct {
	Word  string `json:"word"`
	Count int    `json:"count"`
}

// WebSpiderSecretFinding captures a potential secret, internal URL, hidden input, or HTML comment discovered during crawling (F-52).
type WebSpiderSecretFinding struct {
	Kind      string `json:"kind"`      // "secret" | "internal_url" | "hidden_input" | "comment"
	Rule      string `json:"rule"`      // e.g. "AWS Access Key", "JWT Token", "HTML Comment", "Hidden Input"
	Value     string `json:"value"`     // Trimmed snippet/value (capped at 240 chars)
	SourceURL string `json:"sourceUrl"` // Page or JS bundle URL
}

// WebSpiderHarvest aggregates deduplicated wordlist candidates extracted during a crawl (F-52).
type WebSpiderHarvest struct {
	Paths      []string                 `json:"paths"`
	Words      []WebSpiderWordStat      `json:"words"`
	Emails     []string                 `json:"emails"`
	Usernames  []string                 `json:"usernames"`
	Params     []string                 `json:"params"`
	Subdomains []string                 `json:"subdomains"`
	Endpoints  []string                 `json:"endpoints"`
	Secrets    []WebSpiderSecretFinding `json:"secrets,omitempty"`
}

// WebSpiderStatus reports live progress and harvested bucket counts for a crawl (F-52).
type WebSpiderStatus struct {
	CrawlID         string         `json:"crawlId"`
	StartURL        string         `json:"startUrl"`
	Scope           WebSpiderScope `json:"scope"`
	State           WebSpiderState `json:"state"`
	RouteUsed       string         `json:"routeUsed,omitempty"`
	PagesCrawled    int            `json:"pagesCrawled"`
	PagesQueued     int            `json:"pagesQueued"`
	MaxPages        int            `json:"maxPages"`
	CurrentDepth    int            `json:"currentDepth"`
	ErrorCount      int            `json:"errorCount"`
	PathsCount      int            `json:"pathsCount"`
	WordsCount      int            `json:"wordsCount"`
	EmailsCount     int            `json:"emailsCount"`
	UsernamesCount  int            `json:"usernamesCount"`
	ParamsCount     int            `json:"paramsCount"`
	SubdomainsCount int            `json:"subdomainsCount"`
	EndpointsCount  int            `json:"endpointsCount"`
	SecretsCount    int            `json:"secretsCount"`
	StartedAt       string         `json:"startedAt,omitempty"`
	UpdatedAt       string         `json:"updatedAt,omitempty"`
	FinishedAt      string         `json:"finishedAt,omitempty"`
	LastError       string         `json:"lastError,omitempty"`
}

// WebSpiderSnapshot bundles status, redacted config, crawled pages, and harvest buckets (F-52).
type WebSpiderSnapshot struct {
	Status  WebSpiderStatus  `json:"status"`
	Config  WebSpiderConfig  `json:"config"`
	Pages   []WebSpiderPage  `json:"pages"`
	Harvest WebSpiderHarvest `json:"harvest"`
}

// WebSpiderHTMLResult holds artifacts parsed from a single HTML document (F-52).
type WebSpiderHTMLResult struct {
	Title      string
	Links      []string
	ScriptURLs []string
	Params     []string
	Emails     []string
	Words      map[string]int
	Secrets    []WebSpiderSecretFinding
}

// WebSpiderJSResult holds artifacts parsed from a JavaScript file (F-52).
type WebSpiderJSResult struct {
	Endpoints []string
	Emails    []string
	Params    []string
	Secrets   []WebSpiderSecretFinding
}

var (
	spiderTitleRe    = regexp.MustCompile(`(?is)<title[^>]*>(.*?)</title>`)
	spiderCommentRe  = regexp.MustCompile(`(?s)<!--.*?-->`)
	spiderScriptRe   = regexp.MustCompile(`(?is)<script[^>]*>.*?</script>`)
	spiderStyleRe    = regexp.MustCompile(`(?is)<style[^>]*>.*?</style>`)
	spiderTagRe      = regexp.MustCompile(`(?s)<[^>]+>`)
	spiderAttrURLRe  = regexp.MustCompile(`(?i)\b(?:href|src|action)\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s"'=<>` + "`" + `]+))`)
	spiderScriptSrc  = regexp.MustCompile(`(?is)<script[^>]*\bsrc\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s"'=<>` + "`" + `]+))`)
	spiderFormNameRe = regexp.MustCompile(`(?is)<(?:input|select|textarea)[^>]*\bname\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s"'=<>` + "`" + `]+))`)
	spiderInputTagRe = regexp.MustCompile(`(?is)<input\b[^>]*>`)
	spiderTypeAttrRe = regexp.MustCompile(`(?i)\btype\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>` + "`" + `]+))`)
	spiderNameAttrRe = regexp.MustCompile(`(?i)\bname\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>` + "`" + `]+))`)
	spiderValAttrRe  = regexp.MustCompile(`(?i)\bvalue\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>` + "`" + `]+))`)
	spiderEmailRe    = regexp.MustCompile(`[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,18}`)
	spiderJSEndptRe  = regexp.MustCompile(`["']((?:https?://[^\s"'<>\\]+)|(?:/[A-Za-z0-9._~:/?#\[\]@!$&()*+,;=%\-]{2,160}))["']`)
	spiderLocXMLRe   = regexp.MustCompile(`(?is)<loc>\s*([^<\s]+)\s*</loc>`)

	spiderSecretPatterns = []struct {
		rule string
		re   *regexp.Regexp
	}{
		{"AWS Access Key", regexp.MustCompile(`\b(?:AKIA|ASIA)[0-9A-Z]{16}\b`)},
		{"GitHub Token", regexp.MustCompile(`\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}\b`)},
		{"GitLab Token", regexp.MustCompile(`\bglpat-[A-Za-z0-9_-]{20,}\b`)},
		{"JWT Token", regexp.MustCompile(`\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b`)},
		{"Private Key Header", regexp.MustCompile(`-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----`)},
		{"API / Slack Secret Key", regexp.MustCompile(`\b(?:sk-(?:live|test|proj)?-?[A-Za-z0-9_-]{20,}|xox[baprs]-[A-Za-z0-9-]{10,})\b`)},
	}
	spiderSecretAssignRe = regexp.MustCompile(`(?i)\b(api[_-]?key|secret[_-]?key|client[_-]?secret|access[_-]?token|auth[_-]?token|db[_-]?pass(?:word)?|password)\s*[:=]\s*["']([^"'\r\n]{6,120})["']`)
	spiderInternalURLRe  = regexp.MustCompile(`https?://(?:10\.\d{1,3}\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3}|172\.(?:1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3}|localhost|127\.0\.0\.1)(?::\d{1,5})?(?:/[^\s"'<>]*)?`)
)

var nonCrawlableExtensions = map[string]struct{}{
	".png": {}, ".jpg": {}, ".jpeg": {}, ".gif": {}, ".webp": {}, ".svg": {}, ".ico": {},
	".bmp": {}, ".tiff": {}, ".woff": {}, ".woff2": {}, ".ttf": {}, ".eot": {}, ".otf": {},
	".pdf": {}, ".zip": {}, ".tar": {}, ".gz": {}, ".bz2": {}, ".7z": {}, ".rar": {},
	".mp4": {}, ".mp3": {}, ".avi": {}, ".mov": {}, ".mkv": {}, ".webm": {}, ".ogg": {},
	".css": {}, ".map": {}, ".exe": {}, ".dll": {}, ".bin": {},
}

var imageLikeEmailTLDs = map[string]struct{}{
	"png": {}, "jpg": {}, "jpeg": {}, "gif": {}, "webp": {}, "svg": {}, "ico": {}, "css": {}, "js": {},
}

// NormalizeWebSpiderConfig validates and clamps crawl configuration bounds (F-52).
func NormalizeWebSpiderConfig(cfg WebSpiderConfig) (WebSpiderConfig, error) {
	out := cfg
	u, err := validateHTTPTargetURL(out.StartURL, false)
	if err != nil {
		return out, fmt.Errorf("invalid start URL: %w", err)
	}
	out.StartURL = u

	out.Scope = WebSpiderScope(strings.ToLower(strings.TrimSpace(string(out.Scope))))
	switch out.Scope {
	case WebSpiderScopeSameHost, WebSpiderScopeSameDomain:
	case "":
		out.Scope = WebSpiderScopeSameHost
	default:
		return out, fmt.Errorf("unsupported spider scope %q", cfg.Scope)
	}

	if out.MaxDepth <= 0 {
		out.MaxDepth = WebSpiderDefaultMaxDepth
	}
	if out.MaxDepth > WebSpiderMaxDepthLimit {
		out.MaxDepth = WebSpiderMaxDepthLimit
	}
	if out.MaxPages <= 0 {
		out.MaxPages = WebSpiderDefaultMaxPages
	}
	if out.MaxPages > WebSpiderMaxPagesLimit {
		out.MaxPages = WebSpiderMaxPagesLimit
	}
	if out.Concurrency <= 0 {
		out.Concurrency = WebSpiderDefaultConcurrency
	}
	if out.Concurrency > WebSpiderMaxConcurrency {
		out.Concurrency = WebSpiderMaxConcurrency
	}
	if out.DelayMs < 0 {
		out.DelayMs = 0
	}
	if out.DelayMs > WebSpiderMaxDelayMs {
		out.DelayMs = WebSpiderMaxDelayMs
	}
	if out.TimeoutSec <= 0 {
		out.TimeoutSec = WebSpiderDefaultTimeoutSec
	}
	if out.TimeoutSec > WebSpiderMaxTimeoutSec {
		out.TimeoutSec = WebSpiderMaxTimeoutSec
	}
	if out.MinWordLen <= 0 {
		out.MinWordLen = WebSpiderDefaultMinWordLen
	}
	if out.MinWordLen < 2 {
		out.MinWordLen = 2
	}
	if out.MinWordLen > 32 {
		out.MinWordLen = 32
	}
	if out.MaxWordLen <= 0 {
		out.MaxWordLen = WebSpiderDefaultMaxWordLen
	}
	if out.MaxWordLen < 4 {
		out.MaxWordLen = 4
	}
	if out.MaxWordLen > 64 {
		out.MaxWordLen = 64
	}
	if out.MaxWordLen < out.MinWordLen {
		out.MaxWordLen = out.MinWordLen
	}
	out.UserAgent = strings.TrimSpace(out.UserAgent)
	if out.UserAgent == "" {
		out.UserAgent = WebSpiderDefaultUserAgent
	}
	return out, nil
}

// RedactWebSpiderConfig strips inline auth secrets before storing crawl snapshots (Golden Rule 2, F-52).
func RedactWebSpiderConfig(cfg WebSpiderConfig) WebSpiderConfig {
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

// SpiderBaseDomain computes the apex/last-2-label domain for same-domain scoping (F-52).
func SpiderBaseDomain(host string) string {
	h := strings.TrimSuffix(strings.ToLower(strings.TrimSpace(host)), ".")
	if h == "" || net.ParseIP(h) != nil {
		return h
	}
	parts := strings.Split(h, ".")
	if len(parts) <= 2 {
		return h
	}
	return strings.Join(parts[len(parts)-2:], ".")
}

// IsURLInSpiderScope checks whether cand stays strictly within the authorized crawl scope (F-52).
func IsURLInSpiderScope(seed, cand *url.URL, scope WebSpiderScope) bool {
	if seed == nil || cand == nil {
		return false
	}
	scheme := strings.ToLower(cand.Scheme)
	if scheme != "http" && scheme != "https" {
		return false
	}
	seedHost := strings.ToLower(seed.Hostname())
	candHost := strings.ToLower(cand.Hostname())
	if seedHost == "" || candHost == "" {
		return false
	}
	if scope == WebSpiderScopeSameDomain && net.ParseIP(seedHost) == nil {
		base := SpiderBaseDomain(seedHost)
		return candHost == base || strings.HasSuffix(candHost, "."+base)
	}
	return candHost == seedHost
}

// IsCrawlablePageURL filters out non-HTML static media, font, archive, and stylesheet URLs (F-52).
func IsCrawlablePageURL(u *url.URL) bool {
	if u == nil {
		return false
	}
	p := strings.ToLower(u.Path)
	if dot := strings.LastIndexByte(p, '.'); dot >= 0 {
		slash := strings.LastIndexByte(p, '/')
		if dot > slash {
			ext := p[dot:]
			if _, skip := nonCrawlableExtensions[ext]; skip {
				return false
			}
		}
	}
	return true
}

// CanonicalizeSpiderURL normalizes a URL for deduplication (lowercase scheme/host, no fragment) (F-52).
func CanonicalizeSpiderURL(u *url.URL) string {
	if u == nil {
		return ""
	}
	cp := *u
	cp.Scheme = strings.ToLower(cp.Scheme)
	cp.Host = strings.ToLower(cp.Host)
	cp.Fragment = ""
	if cp.Path == "" {
		cp.Path = "/"
	}
	return cp.String()
}

// ExtractHTMLArtifacts extracts links, JS script URLs, form/query params, emails, and CeWL-style words from HTML (F-52).
func ExtractHTMLArtifacts(baseURL *url.URL, body string, minWordLen, maxWordLen int) WebSpiderHTMLResult {
	res := WebSpiderHTMLResult{
		Words: make(map[string]int),
	}
	if minWordLen <= 0 {
		minWordLen = WebSpiderDefaultMinWordLen
	}
	if maxWordLen < minWordLen {
		maxWordLen = WebSpiderDefaultMaxWordLen
	}

	if m := spiderTitleRe.FindStringSubmatch(body); len(m) > 1 {
		t := spiderTagRe.ReplaceAllString(m[1], "")
		t = html.UnescapeString(t)
		t = strings.Join(strings.Fields(t), " ")
		if len(t) > 120 {
			t = t[:120]
		}
		res.Title = t
	}

	linkSeen := make(map[string]struct{})
	scriptSeen := make(map[string]struct{})
	paramSeen := make(map[string]struct{})
	emailSeen := make(map[string]struct{})

	addParam := func(name string) {
		p := strings.TrimSpace(name)
		if p == "" || len(p) > 80 || strings.ContainsAny(p, " \t\r\n<>\"'") {
			return
		}
		if _, ok := paramSeen[p]; ok {
			return
		}
		paramSeen[p] = struct{}{}
		res.Params = append(res.Params, p)
	}
	addEmail := func(raw string) {
		e := cleanExtractedEmail(raw)
		if e == "" {
			return
		}
		if _, ok := emailSeen[e]; ok {
			return
		}
		emailSeen[e] = struct{}{}
		res.Emails = append(res.Emails, e)
	}

	for _, m := range spiderScriptSrc.FindAllStringSubmatch(body, -1) {
		raw := firstNonEmptyGroup(m)
		resolved := resolveSpiderRef(baseURL, raw)
		if resolved != "" {
			if _, ok := scriptSeen[resolved]; !ok {
				scriptSeen[resolved] = struct{}{}
				res.ScriptURLs = append(res.ScriptURLs, resolved)
			}
		}
	}

	for _, m := range spiderAttrURLRe.FindAllStringSubmatch(body, -1) {
		raw := strings.TrimSpace(firstNonEmptyGroup(m))
		if raw == "" || strings.HasPrefix(strings.ToLower(raw), "javascript:") || strings.HasPrefix(strings.ToLower(raw), "data:") {
			continue
		}
		if strings.HasPrefix(strings.ToLower(raw), "mailto:") {
			addr := strings.TrimPrefix(raw[len("mailto:"):], " ")
			if q := strings.IndexByte(addr, '?'); q >= 0 {
				addr = addr[:q]
			}
			addEmail(addr)
			continue
		}
		resolved := resolveSpiderRef(baseURL, raw)
		if resolved == "" {
			continue
		}
		if parsed, err := url.Parse(resolved); err == nil {
			for key := range parsed.Query() {
				addParam(key)
			}
		}
		if _, ok := linkSeen[resolved]; !ok {
			linkSeen[resolved] = struct{}{}
			res.Links = append(res.Links, resolved)
		}
	}

	for _, m := range spiderFormNameRe.FindAllStringSubmatch(body, -1) {
		addParam(firstNonEmptyGroup(m))
	}

	for _, m := range spiderEmailRe.FindAllString(body, -1) {
		addEmail(m)
	}

	// Capture HTML comments, hidden form inputs, secrets, and internal URLs before stripping comments/scripts.
	sourceURL := ""
	if baseURL != nil {
		sourceURL = baseURL.String()
	}
	secretSeen := make(map[string]struct{})
	addSecret := func(item WebSpiderSecretFinding) {
		if len(res.Secrets) >= WebSpiderMaxSecretFindings {
			return
		}
		item.Value = capSpiderSnippet(item.Value, 240)
		if item.Value == "" {
			return
		}
		item.SourceURL = sourceURL
		key := item.Kind + "|" + item.Rule + "|" + item.Value
		if _, dup := secretSeen[key]; dup {
			return
		}
		secretSeen[key] = struct{}{}
		res.Secrets = append(res.Secrets, item)
	}

	for _, rawComment := range spiderCommentRe.FindAllString(body, -1) {
		inner := strings.TrimPrefix(rawComment, "<!--")
		inner = strings.TrimSuffix(inner, "-->")
		inner = strings.Join(strings.Fields(strings.TrimSpace(inner)), " ")
		if isNoisyHTMLComment(inner) {
			continue
		}
		addSecret(WebSpiderSecretFinding{Kind: "comment", Rule: "HTML Comment", Value: inner})
	}

	for _, tag := range spiderInputTagRe.FindAllString(body, -1) {
		tm := spiderTypeAttrRe.FindStringSubmatch(tag)
		if !strings.EqualFold(strings.TrimSpace(firstNonEmptyGroup(tm)), "hidden") {
			continue
		}
		nm := strings.TrimSpace(firstNonEmptyGroup(spiderNameAttrRe.FindStringSubmatch(tag)))
		vm := strings.TrimSpace(html.UnescapeString(firstNonEmptyGroup(spiderValAttrRe.FindStringSubmatch(tag))))
		if nm == "" && vm == "" {
			continue
		}
		entry := nm
		if vm != "" {
			if nm != "" {
				entry = nm + "=" + vm
			} else {
				entry = vm
			}
		}
		addSecret(WebSpiderSecretFinding{Kind: "hidden_input", Rule: "Hidden Input", Value: entry})
	}

	for _, sf := range extractSpiderSecretsAndInternalURLs(baseURL, body) {
		addSecret(sf)
	}

	// Strip comments, scripts, styles, and tags before word frequency tokenization
	cleaned := spiderCommentRe.ReplaceAllString(body, " ")
	cleaned = spiderScriptRe.ReplaceAllString(cleaned, " ")
	cleaned = spiderStyleRe.ReplaceAllString(cleaned, " ")
	cleaned = spiderTagRe.ReplaceAllString(cleaned, " ")
	cleaned = html.UnescapeString(cleaned)

	for _, e := range spiderEmailRe.FindAllString(cleaned, -1) {
		addEmail(e)
	}

	tokenizeSpiderWords(cleaned, minWordLen, maxWordLen, res.Words)
	return res
}

// ExtractJSArtifacts extracts API/path endpoints, query parameter keys, and emails from JavaScript source (F-52).
func ExtractJSArtifacts(baseURL *url.URL, jsBody string) WebSpiderJSResult {
	var res WebSpiderJSResult
	endptSeen := make(map[string]struct{})
	paramSeen := make(map[string]struct{})
	emailSeen := make(map[string]struct{})

	for _, m := range spiderJSEndptRe.FindAllStringSubmatch(jsBody, -1) {
		raw := strings.TrimSpace(m[1])
		if raw == "" || strings.HasPrefix(raw, "//") || strings.ContainsAny(raw, " \t\r\n") {
			continue
		}
		if strings.HasPrefix(raw, "/") && !looksLikeJSPath(raw) {
			continue
		}
		resolved := resolveSpiderRef(baseURL, raw)
		if resolved == "" {
			continue
		}
		if parsed, err := url.Parse(resolved); err == nil {
			for key := range parsed.Query() {
				p := strings.TrimSpace(key)
				if p != "" && len(p) <= 80 {
					if _, ok := paramSeen[p]; !ok {
						paramSeen[p] = struct{}{}
						res.Params = append(res.Params, p)
					}
				}
			}
			// Record clean endpoint path or absolute URL
			ep := parsed.Path
			if ep == "" {
				ep = "/"
			}
			if _, ok := endptSeen[ep]; !ok {
				endptSeen[ep] = struct{}{}
				res.Endpoints = append(res.Endpoints, ep)
			}
		}
	}

	for _, raw := range spiderEmailRe.FindAllString(jsBody, -1) {
		e := cleanExtractedEmail(raw)
		if e == "" {
			continue
		}
		if _, ok := emailSeen[e]; !ok {
			emailSeen[e] = struct{}{}
			res.Emails = append(res.Emails, e)
		}
	}

	res.Secrets = extractSpiderSecretsAndInternalURLs(baseURL, jsBody)
	return res
}

func capSpiderSnippet(s string, maxLen int) string {
	trimmed := strings.TrimSpace(s)
	if len(trimmed) <= maxLen {
		return trimmed
	}
	return trimmed[:maxLen] + "..."
}

func isNoisyHTMLComment(inner string) bool {
	if len(inner) < 4 {
		return true
	}
	low := strings.ToLower(inner)
	if strings.HasPrefix(low, "[if") || strings.HasPrefix(low, "<![") || strings.HasPrefix(low, "lit-part") || strings.HasPrefix(low, "/lit-part") {
		return true
	}
	if inner == "[]" || inner == "-->" || strings.HasPrefix(low, "doctype") {
		return true
	}
	return false
}

func isLikelyPlaceholderSecret(val string) bool {
	low := strings.ToLower(strings.TrimSpace(val))
	if low == "" {
		return true
	}
	for _, needle := range []string{"changeme", "placeholder", "example", "your_", "your-", "dummy", "test_key", "xxxx", "****", "<", ">"} {
		if strings.Contains(low, needle) {
			return true
		}
	}
	return false
}

func extractSpiderSecretsAndInternalURLs(baseURL *url.URL, body string) []WebSpiderSecretFinding {
	sourceURL := ""
	baseHost := ""
	if baseURL != nil {
		sourceURL = baseURL.String()
		baseHost = strings.ToLower(baseURL.Host)
	}
	seen := make(map[string]struct{})
	var out []WebSpiderSecretFinding
	add := func(kind, rule, val string) {
		if len(out) >= WebSpiderMaxSecretFindings {
			return
		}
		v := capSpiderSnippet(val, 240)
		if v == "" {
			return
		}
		key := kind + "|" + rule + "|" + v
		if _, dup := seen[key]; dup {
			return
		}
		seen[key] = struct{}{}
		out = append(out, WebSpiderSecretFinding{
			Kind:      kind,
			Rule:      rule,
			Value:     v,
			SourceURL: sourceURL,
		})
	}

	for _, pat := range spiderSecretPatterns {
		for _, match := range pat.re.FindAllString(body, -1) {
			add("secret", pat.rule, match)
		}
	}

	for _, m := range spiderSecretAssignRe.FindAllStringSubmatch(body, -1) {
		if len(m) < 3 {
			continue
		}
		if isLikelyPlaceholderSecret(m[2]) {
			continue
		}
		add("secret", "JS Secret Assignment", m[1]+"="+m[2])
	}

	for _, rawURL := range spiderInternalURLRe.FindAllString(body, -1) {
		cleaned := strings.TrimRight(rawURL, ".,;)")
		if parsed, err := url.Parse(cleaned); err == nil && baseHost != "" && strings.ToLower(parsed.Host) == baseHost {
			continue
		}
		add("internal_url", "Internal URL", cleaned)
	}

	return out
}

// ParseRobotsTxt extracts Allow/Disallow paths and Sitemap URLs from robots.txt (F-52).
func ParseRobotsTxt(baseURL *url.URL, body string) (paths []string, sitemapURLs []string) {
	pathSeen := make(map[string]struct{})
	smSeen := make(map[string]struct{})
	for _, line := range strings.Split(body, "\n") {
		line = strings.TrimSpace(line)
		if line == "" || strings.HasPrefix(line, "#") {
			continue
		}
		if idx := strings.IndexByte(line, '#'); idx >= 0 {
			line = strings.TrimSpace(line[:idx])
		}
		colon := strings.IndexByte(line, ':')
		if colon <= 0 {
			continue
		}
		key := strings.ToLower(strings.TrimSpace(line[:colon]))
		val := strings.TrimSpace(line[colon+1:])
		if val == "" {
			continue
		}
		switch key {
		case "allow", "disallow":
			if strings.Contains(val, "*") || strings.Contains(val, "$") {
				val = strings.TrimRight(strings.Split(val, "*")[0], "$")
			}
			if !strings.HasPrefix(val, "/") {
				continue
			}
			if _, ok := pathSeen[val]; !ok {
				pathSeen[val] = struct{}{}
				paths = append(paths, val)
			}
		case "sitemap":
			resolved := resolveSpiderRef(baseURL, val)
			if resolved != "" {
				if _, ok := smSeen[resolved]; !ok {
					smSeen[resolved] = struct{}{}
					sitemapURLs = append(sitemapURLs, resolved)
				}
			}
		}
	}
	return paths, sitemapURLs
}

// ParseSitemapXML extracts <loc> URLs from sitemap.xml documents (F-52).
func ParseSitemapXML(body string) []string {
	seen := make(map[string]struct{})
	var out []string
	for _, m := range spiderLocXMLRe.FindAllStringSubmatch(body, -1) {
		raw := html.UnescapeString(strings.TrimSpace(m[1]))
		if raw == "" {
			continue
		}
		if _, ok := seen[raw]; ok {
			continue
		}
		seen[raw] = struct{}{}
		out = append(out, raw)
	}
	return out
}

// DeriveUsernamesFromEmails generates common enterprise username patterns from email addresses for user enum (F-52).
func DeriveUsernamesFromEmails(emails []string) []string {
	seen := make(map[string]struct{}, len(emails)*4)
	add := func(u string) {
		u = strings.TrimSpace(strings.ToLower(u))
		if len(u) < 2 || len(u) > 64 {
			return
		}
		if _, ok := seen[u]; ok {
			return
		}
		seen[u] = struct{}{}
	}

	for _, raw := range emails {
		e := cleanExtractedEmail(raw)
		if e == "" {
			continue
		}
		at := strings.IndexByte(e, '@')
		if at <= 0 {
			continue
		}
		local := e[:at]
		if plus := strings.IndexByte(local, '+'); plus > 0 {
			local = local[:plus]
		}
		add(local)

		parts := strings.FieldsFunc(local, func(r rune) bool {
			return r == '.' || r == '_' || r == '-'
		})
		if len(parts) >= 2 && parts[0] != "" && parts[len(parts)-1] != "" {
			first := parts[0]
			last := parts[len(parts)-1]
			add(first + "." + last)
			add(first[:1] + last)
			add(first[:1] + "." + last)
			add(first + last)
			add(first)
			add(last)
		}
	}

	out := make([]string, 0, len(seen))
	for u := range seen {
		out = append(out, u)
	}
	sort.Strings(out)
	return out
}

// BuildSpiderWordlistEntries converts a harvested bucket into deduplicated entries and its target F-51 category (F-52).
func BuildSpiderWordlistEntries(harvest WebSpiderHarvest, bucket string, maxCount int) ([]string, string, error) {
	key := strings.ToLower(strings.TrimSpace(bucket))
	var raw []string
	var category string

	switch key {
	case "paths":
		category = "subdir"
		for _, p := range harvest.Paths {
			trimmed := strings.TrimLeft(strings.TrimSpace(p), "/")
			if trimmed != "" {
				raw = append(raw, trimmed)
			}
		}
	case "endpoints":
		category = "subdir"
		for _, ep := range harvest.Endpoints {
			trimmed := strings.TrimLeft(strings.TrimSpace(ep), "/")
			if trimmed != "" {
				raw = append(raw, trimmed)
			}
		}
	case "words":
		category = "custom"
		raw = make([]string, 0, len(harvest.Words))
		for _, ws := range harvest.Words {
			raw = append(raw, ws.Word)
		}
	case "usernames":
		category = "usernames"
		raw = harvest.Usernames
	case "emails":
		category = "usernames"
		raw = harvest.Emails
	case "params":
		category = "params"
		raw = harvest.Params
	case "subdomains":
		category = "subdomain"
		raw = harvest.Subdomains
	case "secrets":
		category = "custom"
		raw = make([]string, 0, len(harvest.Secrets))
		for _, s := range harvest.Secrets {
			raw = append(raw, s.Value)
		}
	default:
		return nil, "", fmt.Errorf("unsupported spider harvest bucket %q", bucket)
	}

	limit := WebReconMaxCustomVaultWords
	if maxCount > 0 && maxCount < limit {
		limit = maxCount
	}
	seen := make(map[string]struct{}, len(raw))
	out := make([]string, 0, len(raw))
	for _, item := range raw {
		v := strings.TrimSpace(item)
		if v == "" {
			continue
		}
		if _, dup := seen[v]; dup {
			continue
		}
		seen[v] = struct{}{}
		out = append(out, v)
		if len(out) >= limit {
			break
		}
	}
	if len(out) == 0 {
		return nil, "", errors.New("selected spider bucket has no harvested entries yet")
	}
	return out, category, nil
}

func firstNonEmptyGroup(m []string) string {
	for i := 1; i < len(m); i++ {
		if m[i] != "" {
			return m[i]
		}
	}
	return ""
}

func resolveSpiderRef(baseURL *url.URL, raw string) string {
	s := strings.TrimSpace(html.UnescapeString(raw))
	if s == "" {
		return ""
	}
	if strings.HasPrefix(s, "#") {
		return ""
	}
	parsed, err := url.Parse(s)
	if err != nil {
		return ""
	}
	if baseURL != nil {
		parsed = baseURL.ResolveReference(parsed)
	}
	scheme := strings.ToLower(parsed.Scheme)
	if scheme != "http" && scheme != "https" {
		return ""
	}
	return CanonicalizeSpiderURL(parsed)
}

func cleanExtractedEmail(raw string) string {
	e := strings.Trim(strings.ToLower(strings.TrimSpace(raw)), ".,;:\"'<>()[]{}")
	at := strings.IndexByte(e, '@')
	if at <= 0 || at >= len(e)-3 {
		return ""
	}
	domain := e[at+1:]
	dot := strings.LastIndexByte(domain, '.')
	if dot <= 0 || dot >= len(domain)-1 {
		return ""
	}
	tld := domain[dot+1:]
	if _, skip := imageLikeEmailTLDs[tld]; skip {
		return ""
	}
	return e
}

func looksLikeJSPath(p string) bool {
	if len(p) < 2 || strings.HasPrefix(p, "//") {
		return false
	}
	// Skip regex-like or MIME-like strings such as /json or /g
	if strings.ContainsAny(p, "*\\^$()|") {
		return false
	}
	// Accept multi-segment paths or known path/API tokens
	if strings.Count(p, "/") >= 2 {
		return true
	}
	return len(p) >= 4
}

func tokenizeSpiderWords(text string, minLen, maxLen int, counts map[string]int) {
	var buf []rune
	flush := func() {
		if len(buf) == 0 {
			return
		}
		word := strings.Trim(string(buf), "-_'")
		buf = buf[:0]
		if len([]rune(word)) < minLen || len([]rune(word)) > maxLen {
			return
		}
		hasLetter := false
		for _, r := range word {
			if unicode.IsLetter(r) {
				hasLetter = true
				break
			}
		}
		if !hasLetter {
			return
		}
		counts[strings.ToLower(word)]++
	}

	for _, r := range text {
		if unicode.IsLetter(r) || unicode.IsDigit(r) || r == '-' || r == '_' || r == '\'' {
			buf = append(buf, r)
		} else {
			flush()
		}
	}
	flush()
}
