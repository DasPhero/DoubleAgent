package webrecon

import (
	"bufio"
	"bytes"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"runtime"
	"sort"
	"strings"

	"doubleagent/backend/core"
)

type builtinWordlistDef struct {
	info  core.WebReconWordlistInfo
	words []string
}

var builtinWordlists = []builtinWordlistDef{
	{
		info: core.WebReconWordlistInfo{
			ID:          "builtin-dirs",
			Name:        "Common Web Paths & Files (Starter)",
			Category:    "subdir",
			Source:      "builtin",
			Description: "High-signal web directories, admin panels, backups, VCS metadata, and status pages.",
		},
		words: []string{
			"admin", "administrator", "admin-panel", "adminer", "adminer.php", "api", "app", "assets",
			"auth", "backup", "backups", "bak", "beta", "bin", "blog", "build", "cache", "cgi-bin",
			"client", "cms", "config", "config.json", "config.php", "config.yml", "configuration",
			"console", "content", "control", "cp", "cpanel", "cron", "crossdomain.xml", "css",
			"dashboard", "data", "database", "db", "dbadmin", "debug", "dev", "docs", "download",
			"downloads", "dump.sql", "env", ".env", ".env.bak", ".env.local", ".env.prod", "error",
			"export", "files", "forum", "ftp", ".git", ".git/HEAD", ".git/config", ".gitignore",
			"graphql", "graphiql", "health", "healthz", "help", "hidden", "home", ".htaccess",
			".htpasswd", "images", "img", "import", "include", "includes", "index.php", "index.html",
			"info", "info.php", "install", "internal", "intranet", "jenkins", "js", "key", "keys",
			"legacy", "lib", "license.txt", "log", "login", "logout", "logs", "mail", "manage",
			"management", "manager", "media", "metrics", "monitor", "new", "old", "openapi.json",
			"openapi.yaml", "panel", "passwd", "phpinfo.php", "phpmyadmin", "portal", "private",
			"prod", "profile", "public", "readme", "README.md", "register", "release", "report",
			"reports", "reset", "rest", "robots.txt", "root", "scripts", "search", "secret",
			"secrets", "security.txt", ".well-known/security.txt", "server-info", "server-status",
			"service", "services", "session", "settings", "setup", "sftp-config.json", "shop",
			"signin", "signup", "site", "sitemap.xml", "sql", "src", "ssh", "sso", "stage",
			"staging", "static", "stats", "status", "storage", "store", "support", "swagger",
			"swagger.json", "swagger-ui", "swagger-ui.html", ".svn/entries", "sys", "system",
			"temp", "template", "templates", "test", "testing", "tmp", "tools", "trace", "upload",
			"uploads", "user", "users", "util", "v1", "v2", "v3", "vendor", "version", "web",
			"web.config", "webmail", "wiki", "wordpress", "wp-admin", "wp-config.php",
			"wp-config.php.bak", "wp-content", "wp-includes", "wp-json", "wp-login.php",
			"xmlrpc.php", ".DS_Store", "actuator", "actuator/env", "actuator/health",
		},
	},
	{
		info: core.WebReconWordlistInfo{
			ID:          "builtin-api",
			Name:        "REST / GraphQL / Cloud API (Starter)",
			Category:    "api",
			Source:      "builtin",
			Description: "Common API routes, Swagger/OpenAPI specs, Spring Actuator, pprof, OAuth/OIDC discovery.",
		},
		words: []string{
			"api", "api/v1", "api/v2", "api/v3", "api/docs", "api/health", "api/status", "api/version",
			"api/config", "api/users", "api/user", "api/me", "api/auth", "api/login", "api/logout",
			"api/register", "api/token", "api/refresh", "api/admin", "api/keys", "api/secrets",
			"api/files", "api/upload", "api/export", "api/search", "api/graphql", "api-docs",
			"v1", "v1/users", "v1/auth", "v1/login", "v1/token", "v1/health", "v1/status",
			"v1/config", "v1/admin", "v1/keys", "v1/models", "v1/chat/completions", "v2",
			"v2/api-docs", "v3/api-docs", "graphql", "graphiql", "playground", "altair",
			"swagger", "swagger.json", "swagger.yaml", "swagger-ui", "swagger-ui.html",
			"swagger-resources", "openapi.json", "openapi.yaml", "redoc", "docs", "health",
			"healthz", "ready", "readyz", "live", "livez", "metrics", "prometheus", "status",
			"version", "info", "actuator", "actuator/health", "actuator/info", "actuator/env",
			"actuator/beans", "actuator/mappings", "actuator/configprops", "actuator/heapdump",
			"actuator/logfile", "actuator/metrics", "actuator/threaddump", "debug", "debug/pprof",
			"debug/vars", "trace", "env", "heapdump", "mappings", "oauth", "oauth/token",
			"oauth/authorize", "oauth2", "oauth2/token", "oauth2/authorize", "oidc", "jwks",
			"jwks.json", ".well-known/openid-configuration", ".well-known/jwks.json",
			".well-known/oauth-authorization-server", ".well-known/assetlinks.json",
			".well-known/apple-app-site-association", "rpc", "jsonrpc", "xmlrpc", "soap", "wsdl",
			"internal/api", "internal/health", "internal/metrics", "management", "management/health",
		},
	},
	{
		info: core.WebReconWordlistInfo{
			ID:          "builtin-subdomains",
			Name:        "Common Subdomains & VHosts (Starter)",
			Category:    "subdomain",
			Source:      "builtin",
			Description: "High-frequency enterprise, dev/staging, cloud, CI/CD, auth, and internal hostnames.",
		},
		words: []string{
			"www", "mail", "webmail", "smtp", "imap", "pop", "mx", "ns1", "ns2", "dns", "vpn",
			"remote", "rdp", "citrix", "gateway", "gw", "proxy", "edge", "cdn", "static", "assets",
			"media", "files", "download", "upload", "uploads", "storage", "s3", "minio", "ftp",
			"sftp", "ssh", "bastion", "jump", "admin", "panel", "portal", "intranet", "internal",
			"corp", "office", "hq", "ad", "dc", "dc01", "dc02", "ldap", "adfs", "sso", "idp",
			"auth", "login", "oauth", "account", "accounts", "identity", "owa", "autodiscover",
			"exchange", "lyncdiscover", "sip", "api", "api-dev", "api-stage", "api-staging",
			"api-test", "api-v1", "api-v2", "graphql", "app", "apps", "web", "mobile", "m",
			"dev", "develop", "development", "stage", "staging", "test", "testing", "qa", "uat",
			"preprod", "prod", "production", "beta", "alpha", "sandbox", "demo", "preview", "lab",
			"labs", "git", "gitlab", "gitea", "github", "bitbucket", "svn", "ci", "cd", "jenkins",
			"bamboo", "teamcity", "drone", "argo", "argocd", "sonar", "sonarqube", "nexus",
			"artifactory", "registry", "docker", "harbor", "k8s", "kube", "rancher", "vault",
			"consul", "nomad", "jira", "confluence", "wiki", "docs", "doc", "kb", "help",
			"helpdesk", "support", "ticket", "tickets", "status", "monitor", "monitoring",
			"grafana", "prometheus", "kibana", "elastic", "logstash", "splunk", "graylog", "sentry",
			"zabbix", "nagios", "metrics", "logs", "db", "database", "sql", "mysql", "postgres",
			"pgsql", "mongo", "redis", "memcached", "mq", "rabbit", "kafka", "billing", "pay",
			"payment", "crm", "erp", "hr", "shop", "store", "blog", "forum", "chat", "slack",
			"mattermost", "meet", "video", "backup", "backups", "old", "legacy", "v1", "v2",
			"new", "secure", "cloud", "aws", "azure", "gcp", "partner", "partners", "vendor",
		},
	},
	{
		info: core.WebReconWordlistInfo{
			ID:          "builtin-params",
			Name:        "Common URL / JSON / Header Params (Starter)",
			Category:    "params",
			Source:      "builtin",
			Description: "Frequent query parameters, debug flags, auth/redirect keys, and IDOR/SSRF/LFI targets.",
		},
		words: []string{
			"id", "uid", "pid", "cid", "oid", "user", "userid", "user_id", "username", "account",
			"email", "mail", "name", "role", "group", "org", "tenant", "project", "page", "p",
			"limit", "offset", "per_page", "size", "count", "sort", "order", "dir", "direction",
			"filter", "q", "query", "search", "s", "term", "keyword", "file", "filename", "path",
			"filepath", "folder", "document", "doc", "img", "image", "url", "uri", "link", "href",
			"src", "source", "dest", "destination", "redirect", "redirect_uri", "redirect_url",
			"next", "return", "returnUrl", "return_url", "continue", "goto", "callback", "jsonp",
			"target", "host", "hostname", "domain", "port", "ip", "endpoint", "proxy", "feed",
			"cmd", "command", "exec", "execute", "run", "shell", "action", "do", "op", "mode",
			"type", "kind", "method", "func", "function", "event", "admin", "isAdmin", "is_admin",
			"debug", "test", "verbose", "trace", "dev", "env", "config", "setting", "feature",
			"token", "access_token", "auth", "key", "api_key", "apikey", "secret", "password",
			"pass", "pwd", "session", "sid", "jwt", "code", "otp", "state", "nonce", "lang",
			"language", "locale", "tz", "template", "tpl", "view", "layout", "theme", "include",
			"inc", "require", "load", "read", "download", "upload", "export", "import", "format",
			"fmt", "output", "out", "data", "payload", "body", "json", "xml", "raw", "ref",
			"referer", "origin", "from", "to", "start", "end", "date", "since", "until", "fields",
			"select", "expand", "embed", "version", "v", "v1", "v2",
		},
	},
}

const maxDiscoveredSystemWordlists = 60

// ListWordlists returns all built-in starter wordlists plus auto-discovered system wordlists on the execution host (F-51).
func ListWordlists(extraRoots ...string) []core.WebReconWordlistInfo {
	out := make([]core.WebReconWordlistInfo, 0, len(builtinWordlists)+16)
	for _, def := range builtinWordlists {
		info := def.info
		info.EntryCount = len(def.words)
		out = append(out, info)
	}
	out = append(out, DiscoverSystemWordlists(extraRoots...)...)
	return out
}

// DiscoverSystemWordlists scans standard OS wordlist locations (SecLists, dirb, dirbuster, etc.) safely (F-51).
func DiscoverSystemWordlists(extraRoots ...string) []core.WebReconWordlistInfo {
	roots := make([]string, 0, 16)
	roots = append(roots, extraRoots...)
	roots = append(roots, defaultSystemWordlistRoots()...)

	seenPaths := make(map[string]struct{})
	found := make([]core.WebReconWordlistInfo, 0, 16)

	for _, root := range roots {
		cleanRoot := strings.TrimSpace(root)
		if cleanRoot == "" {
			continue
		}
		st, err := os.Stat(cleanRoot)
		if err != nil || !st.IsDir() {
			continue
		}
		walkWordlistDir(cleanRoot, 0, 2, seenPaths, &found)
		if len(found) >= maxDiscoveredSystemWordlists {
			break
		}
	}

	sort.Slice(found, func(i, j int) bool {
		if found[i].Category != found[j].Category {
			return found[i].Category < found[j].Category
		}
		return found[i].Name < found[j].Name
	})
	return found
}

func defaultSystemWordlistRoots() []string {
	home, _ := os.UserHomeDir()
	if runtime.GOOS == "windows" {
		roots := []string{
			`C:\wordlists`,
			`C:\SecLists\Discovery\Web-Content`,
			`C:\SecLists\Discovery\DNS`,
			`C:\tools\SecLists\Discovery\Web-Content`,
			`C:\tools\SecLists\Discovery\DNS`,
		}
		if home != "" {
			roots = append(roots,
				filepath.Join(home, "wordlists"),
				filepath.Join(home, "SecLists", "Discovery", "Web-Content"),
				filepath.Join(home, "SecLists", "Discovery", "DNS"),
			)
		}
		return roots
	}
	roots := []string{
		"/usr/share/seclists/Discovery/Web-Content",
		"/usr/share/seclists/Discovery/DNS",
		"/usr/share/wordlists/dirb",
		"/usr/share/wordlists/dirbuster",
		"/usr/share/wordlists/seclists/Discovery/Web-Content",
		"/usr/share/wordlists/seclists/Discovery/DNS",
		"/opt/SecLists/Discovery/Web-Content",
		"/opt/SecLists/Discovery/DNS",
	}
	if home != "" {
		roots = append(roots,
			filepath.Join(home, "wordlists"),
			filepath.Join(home, "SecLists", "Discovery", "Web-Content"),
			filepath.Join(home, "SecLists", "Discovery", "DNS"),
		)
	}
	return roots
}

func walkWordlistDir(dir string, depth, maxDepth int, seen map[string]struct{}, out *[]core.WebReconWordlistInfo) {
	if depth > maxDepth || len(*out) >= maxDiscoveredSystemWordlists {
		return
	}
	entries, err := os.ReadDir(dir)
	if err != nil {
		return
	}
	for _, entry := range entries {
		if len(*out) >= maxDiscoveredSystemWordlists {
			return
		}
		fullPath := filepath.Join(dir, entry.Name())
		if entry.IsDir() {
			if depth < maxDepth {
				walkWordlistDir(fullPath, depth+1, maxDepth, seen, out)
			}
			continue
		}
		ext := strings.ToLower(filepath.Ext(entry.Name()))
		if ext != ".txt" && ext != ".lst" && ext != ".dic" {
			continue
		}
		absPath, err := filepath.Abs(fullPath)
		if err != nil {
			absPath = fullPath
		}
		if _, dup := seen[absPath]; dup {
			continue
		}
		info, err := entry.Info()
		if err != nil || info.Size() == 0 || info.Size() > 64*1024*1024 {
			continue
		}
		seen[absPath] = struct{}{}
		cat := classifySystemWordlistCategory(absPath)
		count := estimateWordlistEntries(absPath, info.Size())
		*out = append(*out, core.WebReconWordlistInfo{
			ID:          "sys:" + absPath,
			Name:        entry.Name(),
			Category:    cat,
			Source:      "system",
			Path:        absPath,
			Description: filepath.Dir(absPath),
			EntryCount:  count,
			SizeBytes:   info.Size(),
		})
	}
}

func classifySystemWordlistCategory(path string) string {
	lower := strings.ToLower(filepath.ToSlash(path))
	switch {
	case strings.Contains(lower, "/dns/") || strings.Contains(lower, "subdomain") || strings.Contains(lower, "vhost"):
		return "subdomain"
	case strings.Contains(lower, "param") || strings.Contains(lower, "burp-parameter"):
		return "params"
	case strings.Contains(lower, "api"):
		return "api"
	case strings.Contains(lower, "web-content") || strings.Contains(lower, "dirb") || strings.Contains(lower, "dirbuster") || strings.Contains(lower, "raft"):
		return "subdir"
	default:
		return "system"
	}
}

func estimateWordlistEntries(path string, sizeBytes int64) int {
	// Exact count for files <= 2 MiB; fast sampled estimate for huge files so listing stays instant.
	f, err := os.Open(path)
	if err != nil {
		return 0
	}
	defer f.Close()

	const sampleLimit = 2 * 1024 * 1024
	if sizeBytes <= sampleLimit {
		return countNewlines(f)
	}
	buf := make([]byte, 256*1024)
	n, _ := io.ReadFull(f, buf)
	if n <= 0 {
		return 0
	}
	nl := bytes.Count(buf[:n], []byte{'\n'})
	if nl <= 0 {
		return 1
	}
	est := int(float64(nl) * (float64(sizeBytes) / float64(n)))
	if est < nl {
		return nl
	}
	return est
}

func countNewlines(r io.Reader) int {
	buf := make([]byte, 32*1024)
	count := 0
	lastByte := byte(0)
	hasBytes := false
	for {
		n, err := r.Read(buf)
		if n > 0 {
			hasBytes = true
			count += bytes.Count(buf[:n], []byte{'\n'})
			lastByte = buf[n-1]
		}
		if err != nil {
			break
		}
	}
	if hasBytes && lastByte != '\n' {
		count++
	}
	return count
}

// LoadWordlistEntries resolves the configured wordlist into a deduplicated, bounded slice of entries (F-51).
func LoadWordlistEntries(cfg core.WebReconScanConfig) ([]string, string, error) {
	switch cfg.WordlistSource {
	case core.WebReconWordlistBuiltin, "":
		targetID := strings.TrimSpace(cfg.WordlistID)
		for _, def := range builtinWordlists {
			if def.info.ID == targetID {
				out := make([]string, len(def.words))
				copy(out, def.words)
				return out, def.info.Name, nil
			}
		}
		return nil, "", fmt.Errorf("unknown built-in wordlist %q", targetID)

	case core.WebReconWordlistCustom:
		seen := make(map[string]struct{}, len(cfg.CustomWords))
		out := make([]string, 0, len(cfg.CustomWords))
		for _, raw := range cfg.CustomWords {
			w := strings.TrimSpace(raw)
			if w == "" || strings.HasPrefix(w, "#") {
				continue
			}
			if _, ok := seen[w]; ok {
				continue
			}
			seen[w] = struct{}{}
			out = append(out, w)
			if len(out) >= core.WebReconMaxWordlistEntries {
				break
			}
		}
		if len(out) == 0 {
			return nil, "", errors.New("custom wordlist has no usable entries")
		}
		return out, fmt.Sprintf("Custom (%d words)", len(out)), nil

	case core.WebReconWordlistFile:
		p := strings.TrimSpace(cfg.WordlistPath)
		if p == "" {
			return nil, "", errors.New("wordlist path is empty")
		}
		f, err := os.Open(p)
		if err != nil {
			return nil, "", fmt.Errorf("open wordlist %q: %w", p, err)
		}
		defer f.Close()

		seen := make(map[string]struct{}, 1024)
		out := make([]string, 0, 1024)
		scanner := bufio.NewScanner(f)
		scanner.Buffer(make([]byte, 0, 64*1024), 1024*1024)
		for scanner.Scan() {
			line := strings.TrimSpace(scanner.Text())
			if line == "" || strings.HasPrefix(line, "#") {
				continue
			}
			if _, ok := seen[line]; ok {
				continue
			}
			seen[line] = struct{}{}
			out = append(out, line)
			if len(out) >= core.WebReconMaxWordlistEntries {
				break
			}
		}
		if err := scanner.Err(); err != nil {
			return nil, "", fmt.Errorf("read wordlist %q: %w", p, err)
		}
		if len(out) == 0 {
			return nil, "", fmt.Errorf("wordlist %q contains no usable entries", filepath.Base(p))
		}
		return out, filepath.Base(p), nil

	default:
		return nil, "", fmt.Errorf("unsupported wordlist source %q", cfg.WordlistSource)
	}
}
