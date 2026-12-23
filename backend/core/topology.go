package core

import (
	"errors"
	"fmt"
	"net/netip"
	"regexp"
	"sort"
	"strings"
	"time"
)

// TopologyZoneKind classifies a named network segment or security boundary (F-37, ADR-0014).
type TopologyZoneKind string

const (
	TopologyZoneExternal TopologyZoneKind = "external"
	TopologyZoneDMZ      TopologyZoneKind = "dmz"
	TopologyZoneInternal TopologyZoneKind = "internal"
	TopologyZoneADDomain TopologyZoneKind = "ad_domain"
	TopologyZoneMgmt     TopologyZoneKind = "mgmt"
	TopologyZoneCloud    TopologyZoneKind = "cloud"
	TopologyZoneIsolated TopologyZoneKind = "isolated"
)

// TopologyEdgeKind classifies a modeled reachability, pivot, or trust relationship (F-37, ADR-0014).
type TopologyEdgeKind string

const (
	TopologyEdgeReachableVia  TopologyEdgeKind = "reachable_via"
	TopologyEdgePivot         TopologyEdgeKind = "pivot"
	TopologyEdgeFirewallAllow TopologyEdgeKind = "firewall_allow"
	TopologyEdgeADTrust       TopologyEdgeKind = "ad_trust"
	TopologyEdgeLateralPath   TopologyEdgeKind = "lateral_path"
	TopologyEdgeDependency    TopologyEdgeKind = "dependency"
	TopologyEdgeInfo          TopologyEdgeKind = "info"
)

// TopologyZone represents a named network zone container rendered on the Network Map (F-37, ADR-0014).
type TopologyZone struct {
	ID           string           `json:"id"`
	EngagementID string           `json:"engagementId,omitempty"`
	Name         string           `json:"name"`
	Kind         TopologyZoneKind `json:"kind"`
	CIDR         string           `json:"cidr,omitempty"`
	Domain       string           `json:"domain,omitempty"`
	VLAN         string           `json:"vlan,omitempty"`
	Color        string           `json:"color,omitempty"`
	Notes        string           `json:"notes,omitempty"`
	X            float64          `json:"x"`
	Y            float64          `json:"y"`
	Width        float64          `json:"width"`
	Height       float64          `json:"height"`
}

// TopologyEdge represents a modeled connection between hosts and/or zones (F-37, ADR-0014).
type TopologyEdge struct {
	ID            string           `json:"id"`
	EngagementID  string           `json:"engagementId,omitempty"`
	SourceID      string           `json:"sourceId"`
	TargetID      string           `json:"targetId"`
	Kind          TopologyEdgeKind `json:"kind"`
	Label         string           `json:"label,omitempty"`
	Port          string           `json:"port,omitempty"`
	Protocol      string           `json:"protocol,omitempty"`
	Bidirectional bool             `json:"bidirectional,omitempty"`
	Notes         string           `json:"notes,omitempty"`
	Source        string           `json:"source,omitempty"` // "manual" | "nmap" | "auto"
}

// TopologyNodePosition stores persisted canvas coordinates (and optional zone dimensions) (F-37).
type TopologyNodePosition struct {
	X      float64 `json:"x"`
	Y      float64 `json:"y"`
	Width  float64 `json:"width,omitempty"`
	Height float64 `json:"height,omitempty"`
}

// TopologyLayout stores per-engagement persisted node positions for the Network Map (F-37).
type TopologyLayout struct {
	ID           string                          `json:"id"`
	EngagementID string                          `json:"engagementId,omitempty"`
	Positions    map[string]TopologyNodePosition `json:"positions"`
	UpdatedAt    string                          `json:"updatedAt,omitempty"`
}

// TopologySnapshot aggregates topology entities, ports, layout, and routes for an engagement (F-37).
type TopologySnapshot struct {
	EngagementID string         `json:"engagementId,omitempty"`
	Zones        []TopologyZone `json:"zones"`
	Edges        []TopologyEdge `json:"edges"`
	Layout       TopologyLayout `json:"layout"`
	PortFindings []PortFinding  `json:"portFindings"`
	Routes       []NetworkRoute `json:"routes"`
}

var (
	validHostOS = map[string]struct{}{
		"windows": {}, "linux": {}, "network": {}, "macos": {}, "other": {},
	}
	validHostRoles = map[string]struct{}{
		"dc": {}, "adcs": {}, "web": {}, "db": {}, "fileserver": {},
		"mail": {}, "workstation": {}, "server": {}, "pivot": {},
		"firewall": {}, "app": {}, "other": {},
	}
	validCompromiseStatuses = map[string]struct{}{
		"discovered": {}, "foothold": {}, "privileged": {}, "owned": {}, "out_of_scope": {},
	}
	validZoneKinds = map[TopologyZoneKind]struct{}{
		TopologyZoneExternal: {}, TopologyZoneDMZ: {}, TopologyZoneInternal: {},
		TopologyZoneADDomain: {}, TopologyZoneMgmt: {}, TopologyZoneCloud: {},
		TopologyZoneIsolated: {},
	}
	validEdgeKinds = map[TopologyEdgeKind]struct{}{
		TopologyEdgeReachableVia: {}, TopologyEdgePivot: {}, TopologyEdgeFirewallAllow: {},
		TopologyEdgeADTrust: {}, TopologyEdgeLateralPath: {}, TopologyEdgeDependency: {},
		TopologyEdgeInfo: {},
	}

	reADNamingContext = regexp.MustCompile(`(?i)defaultNamingContext:\s*([^\r\n]+)`)
	reDNSDomainKey    = regexp.MustCompile(`(?i)(?:dns[_\s-]*domain(?:[_\s-]*name)?|domain\s+name|domain):\s*([A-Za-z0-9][A-Za-z0-9.\-]+\.[A-Za-z]{2,})`)
	reFQDNKey         = regexp.MustCompile(`(?i)(?:fqdn|dns[_\s-]*computer[_\s-]*name|computer\s+name):\s*([A-Za-z0-9][A-Za-z0-9.\-]+\.[A-Za-z]{2,})`)
	reMermaidIDClean  = regexp.MustCompile(`[^A-Za-z0-9_]`)
)

// NormalizeHostTopologyFields trims and validates optional F-37 topology metadata on a HostRecord.
func NormalizeHostTopologyFields(h HostRecord) HostRecord {
	h.ID = strings.TrimSpace(h.ID)
	h.Label = strings.TrimSpace(h.Label)
	h.Address = strings.TrimSpace(h.Address)
	h.FQDN = strings.TrimSpace(h.FQDN)
	h.Domain = strings.ToLower(strings.TrimSpace(h.Domain))
	h.ZoneID = strings.TrimSpace(h.ZoneID)
	h.SummaryNote = strings.TrimSpace(h.SummaryNote)

	osVal := strings.ToLower(strings.TrimSpace(h.OS))
	if _, ok := validHostOS[osVal]; ok {
		h.OS = osVal
	} else {
		h.OS = ""
	}

	var outRoles []string
	seenRoles := make(map[string]struct{}, len(h.Roles))
	for _, rawRole := range h.Roles {
		rv := strings.ToLower(strings.TrimSpace(rawRole))
		if _, ok := validHostRoles[rv]; !ok {
			continue
		}
		if _, dup := seenRoles[rv]; dup {
			continue
		}
		seenRoles[rv] = struct{}{}
		outRoles = append(outRoles, rv)
	}
	if len(outRoles) == 0 {
		roleVal := strings.ToLower(strings.TrimSpace(h.Role))
		if _, ok := validHostRoles[roleVal]; ok {
			outRoles = []string{roleVal}
		}
	}
	h.Roles = outRoles
	if len(outRoles) > 0 {
		h.Role = outRoles[0]
	} else {
		h.Role = ""
	}

	statusVal := strings.ToLower(strings.TrimSpace(h.CompromiseStatus))
	if _, ok := validCompromiseStatuses[statusVal]; ok {
		h.CompromiseStatus = statusVal
	} else {
		h.CompromiseStatus = ""
	}

	if len(h.SecondaryIPs) > 0 {
		seen := make(map[string]struct{}, len(h.SecondaryIPs))
		if h.Address != "" {
			seen[strings.ToLower(h.Address)] = struct{}{}
		}
		out := make([]string, 0, len(h.SecondaryIPs))
		for _, raw := range h.SecondaryIPs {
			ip := strings.TrimSpace(raw)
			if ip == "" {
				continue
			}
			key := strings.ToLower(ip)
			if _, dup := seen[key]; dup {
				continue
			}
			seen[key] = struct{}{}
			out = append(out, ip)
		}
		h.SecondaryIPs = out
	}

	if h.Domain == "" && h.FQDN != "" {
		if dot := strings.IndexByte(h.FQDN, '.'); dot > 0 && dot < len(h.FQDN)-1 {
			h.Domain = strings.ToLower(h.FQDN[dot+1:])
		}
	}

	return h
}

// NormalizeTopologyZone validates and applies safe defaults for a TopologyZone (F-37).
func NormalizeTopologyZone(z TopologyZone) (TopologyZone, error) {
	z.ID = strings.TrimSpace(z.ID)
	z.EngagementID = strings.TrimSpace(z.EngagementID)
	z.Name = strings.TrimSpace(z.Name)
	z.CIDR = strings.TrimSpace(z.CIDR)
	z.Domain = strings.ToLower(strings.TrimSpace(z.Domain))
	z.VLAN = strings.TrimSpace(z.VLAN)
	z.Color = strings.TrimSpace(z.Color)
	z.Notes = strings.TrimSpace(z.Notes)

	if z.Name == "" {
		return z, errors.New("topology zone name is required")
	}

	z.Kind = TopologyZoneKind(strings.ToLower(strings.TrimSpace(string(z.Kind))))
	if z.Kind == "" {
		z.Kind = TopologyZoneInternal
	}
	if _, ok := validZoneKinds[z.Kind]; !ok {
		return z, fmt.Errorf("unsupported topology zone kind %q", z.Kind)
	}

	if z.Width <= 0 {
		z.Width = 460
	} else if z.Width < 260 {
		z.Width = 260
	}
	if z.Height <= 0 {
		z.Height = 340
	} else if z.Height < 180 {
		z.Height = 180
	}

	return z, nil
}

// NormalizeTopologyEdge validates and applies safe defaults for a TopologyEdge (F-37).
func NormalizeTopologyEdge(e TopologyEdge) (TopologyEdge, error) {
	e.ID = strings.TrimSpace(e.ID)
	e.EngagementID = strings.TrimSpace(e.EngagementID)
	e.SourceID = strings.TrimSpace(e.SourceID)
	e.TargetID = strings.TrimSpace(e.TargetID)
	e.Label = strings.TrimSpace(e.Label)
	e.Port = strings.TrimSpace(e.Port)
	e.Protocol = strings.ToLower(strings.TrimSpace(e.Protocol))
	e.Notes = strings.TrimSpace(e.Notes)
	e.Source = strings.ToLower(strings.TrimSpace(e.Source))

	if e.SourceID == "" || e.TargetID == "" {
		return e, errors.New("topology edge sourceId and targetId are required")
	}
	if e.SourceID == e.TargetID {
		return e, errors.New("topology edge cannot connect a node to itself")
	}

	e.Kind = TopologyEdgeKind(strings.ToLower(strings.TrimSpace(string(e.Kind))))
	if e.Kind == "" {
		e.Kind = TopologyEdgeReachableVia
	}
	if _, ok := validEdgeKinds[e.Kind]; !ok {
		return e, fmt.Errorf("unsupported topology edge kind %q", e.Kind)
	}

	if e.Source == "" {
		e.Source = "manual"
	}

	return e, nil
}

// NormalizePortFinding validates and normalizes a manual or Nmap PortFinding record (F-37, F-39).
func NormalizePortFinding(pf PortFinding) (PortFinding, error) {
	pf.ID = strings.TrimSpace(pf.ID)
	pf.HostID = strings.TrimSpace(pf.HostID)
	pf.EngagementID = strings.TrimSpace(pf.EngagementID)
	pf.Protocol = strings.ToLower(strings.TrimSpace(pf.Protocol))
	pf.Service = strings.TrimSpace(pf.Service)
	pf.Product = strings.TrimSpace(pf.Product)
	pf.Version = strings.TrimSpace(pf.Version)
	pf.State = strings.ToLower(strings.TrimSpace(pf.State))
	pf.Source = strings.ToLower(strings.TrimSpace(pf.Source))

	if pf.HostID == "" {
		return pf, errors.New("port finding hostId is required")
	}
	if pf.Port == 0 {
		return pf, errors.New("port finding port must be between 1 and 65535")
	}
	if pf.Protocol == "" {
		pf.Protocol = "tcp"
	}
	if pf.Protocol != "tcp" && pf.Protocol != "udp" {
		return pf, fmt.Errorf("unsupported port protocol %q", pf.Protocol)
	}
	if pf.State == "" {
		pf.State = "open"
	}
	if pf.Source == "" {
		pf.Source = "manual"
	}
	if pf.CreatedAt.IsZero() {
		pf.CreatedAt = time.Now().UTC()
	}
	if pf.ID == "" {
		pf.ID = fmt.Sprintf("pf-%s-%d-%s", pf.HostID, pf.Port, pf.Protocol)
	}
	return pf, nil
}

// MatchIPToZone returns the ID of the zone whose CIDR is the longest prefix match for ip (F-37).
func MatchIPToZone(ip string, zones []TopologyZone) string {
	addr, err := netip.ParseAddr(strings.TrimSpace(ip))
	if err != nil {
		return ""
	}
	addr = addr.Unmap()

	bestID := ""
	bestBits := -1
	for _, z := range zones {
		if strings.TrimSpace(z.CIDR) == "" {
			continue
		}
		for _, part := range strings.FieldsFunc(z.CIDR, func(r rune) bool {
			return r == ',' || r == ';' || r == ' ' || r == '\n'
		}) {
			prefix, pErr := netip.ParsePrefix(strings.TrimSpace(part))
			if pErr != nil {
				continue
			}
			prefix = prefix.Masked()
			if prefix.Contains(addr) && prefix.Bits() > bestBits {
				bestBits = prefix.Bits()
				bestID = z.ID
			}
		}
	}
	return bestID
}

// InferZoneCIDRFromIP derives a default /24 (IPv4) or /64 (IPv6) subnet CIDR from an IP address (F-37, F-39).
func InferZoneCIDRFromIP(ip string) string {
	addr, err := netip.ParseAddr(strings.TrimSpace(ip))
	if err != nil {
		return ""
	}
	addr = addr.Unmap()
	if addr.Is4() {
		return netip.PrefixFrom(addr, 24).Masked().String()
	}
	return netip.PrefixFrom(addr, 64).Masked().String()
}

func inferZoneKindFromLabel(label string) TopologyZoneKind {
	low := strings.ToLower(label)
	switch {
	case strings.Contains(low, "dmz"):
		return TopologyZoneDMZ
	case strings.Contains(low, "ad") || strings.Contains(low, "domain") || strings.Contains(low, "dc") || strings.Contains(low, "kerberos") || strings.Contains(low, "corp"):
		return TopologyZoneADDomain
	case strings.Contains(low, "mgmt") || strings.Contains(low, "manage") || strings.Contains(low, "admin"):
		return TopologyZoneMgmt
	case strings.Contains(low, "cloud") || strings.Contains(low, "aws") || strings.Contains(low, "azure") || strings.Contains(low, "gcp") || strings.Contains(low, "vpc"):
		return TopologyZoneCloud
	case strings.Contains(low, "ot") || strings.Contains(low, "ics") || strings.Contains(low, "scada") || strings.Contains(low, "isolat") || strings.Contains(low, "airgap"):
		return TopologyZoneIsolated
	case strings.Contains(low, "ext") || strings.Contains(low, "wan") || strings.Contains(low, "internet") || strings.Contains(low, "attack"):
		return TopologyZoneExternal
	default:
		return TopologyZoneInternal
	}
}

// GenerateZonesFromScopeRanges creates missing non-excluded TopologyZones from Engagement.ScopeRanges (F-37).
func GenerateZonesFromScopeRanges(eng Engagement, existing []TopologyZone) []TopologyZone {
	existingCIDRs := make(map[string]struct{}, len(existing))
	existingNames := make(map[string]struct{}, len(existing))
	for _, z := range existing {
		if z.CIDR != "" {
			existingCIDRs[strings.ToLower(strings.TrimSpace(z.CIDR))] = struct{}{}
		}
		if z.Name != "" {
			existingNames[strings.ToLower(strings.TrimSpace(z.Name))] = struct{}{}
		}
	}

	var created []TopologyZone
	offset := len(existing)
	for i, r := range eng.ScopeRanges {
		if r.Excluded {
			continue
		}
		cidr := strings.TrimSpace(r.CIDR)
		if cidr == "" {
			continue
		}
		name := strings.TrimSpace(r.Label)
		if name == "" {
			name = cidr
		}
		if _, dup := existingCIDRs[strings.ToLower(cidr)]; dup {
			continue
		}
		if _, dup := existingNames[strings.ToLower(name)]; dup {
			continue
		}

		kind := inferZoneKindFromLabel(name + " " + r.Notes)
		col := (offset + len(created)) % 2
		row := (offset + len(created)) / 2
		x := 360.0 + float64(col)*540.0
		y := 60.0 + float64(row)*410.0
		if kind == TopologyZoneDMZ {
			x = 360.0
		}

		zone := TopologyZone{
			ID:           fmt.Sprintf("zone-scope-%s-%d", eng.ID, i+1),
			EngagementID: eng.ID,
			Name:         name,
			Kind:         kind,
			CIDR:         cidr,
			Domain:       strings.ToLower(strings.TrimSpace(eng.DefaultDomain)),
			Notes:        strings.TrimSpace(r.Notes),
			X:            x,
			Y:            y,
			Width:        480,
			Height:       350,
		}
		if eng.ID == "" {
			zone.ID = fmt.Sprintf("zone-scope-%d", i+1)
		}
		created = append(created, zone)
		existingCIDRs[strings.ToLower(cidr)] = struct{}{}
		existingNames[strings.ToLower(name)] = struct{}{}
	}
	return created
}

// InferHostRolesAndOS infers all applicable host roles, OS family, FQDN, and domain from discovered ports, OS matches, hostnames, and NSE script outputs (F-37, F-39).
func InferHostRolesAndOS(openPorts []PortFinding, osName string, hostnames []string, scriptOutputs []string) (roles []string, osType, fqdn, domain string) {
	// 1. FQDN / Domain from hostnames
	for _, rawHN := range hostnames {
		hn := strings.TrimSuffix(strings.ToLower(strings.TrimSpace(rawHN)), ".")
		if hn == "" || strings.Contains(hn, " ") {
			continue
		}
		if _, err := netip.ParseAddr(hn); err == nil {
			continue
		}
		if fqdn == "" && strings.Contains(hn, ".") {
			fqdn = hn
		}
		if domain == "" && strings.Count(hn, ".") >= 2 {
			if dot := strings.IndexByte(hn, '.'); dot > 0 && dot < len(hn)-1 {
				domain = hn[dot+1:]
			}
		}
	}

	// 2. Domain / FQDN enrichment from NSE script outputs (smb-os-discovery, ldap-rootdse, rdp-ntlm-info)
	joinedScripts := strings.Join(scriptOutputs, "\n")
	if domain == "" {
		if m := reADNamingContext.FindStringSubmatch(joinedScripts); len(m) == 2 {
			if d := parseLDAPBaseDNDomain(m[1]); d != "" {
				domain = d
			}
		}
	}
	if domain == "" {
		if m := reDNSDomainKey.FindStringSubmatch(joinedScripts); len(m) == 2 {
			domain = strings.ToLower(strings.TrimSpace(m[1]))
		}
	}
	if fqdn == "" {
		if m := reFQDNKey.FindStringSubmatch(joinedScripts); len(m) == 2 {
			fqdn = strings.ToLower(strings.TrimSpace(m[1]))
			if domain == "" && strings.Count(fqdn, ".") >= 2 {
				if dot := strings.IndexByte(fqdn, '.'); dot > 0 {
					domain = fqdn[dot+1:]
				}
			}
		}
	}

	// 3. Collect port / service / product signals
	portSet := make(map[uint16]struct{}, len(openPorts))
	var sigBuilder strings.Builder
	sigBuilder.WriteString(strings.ToLower(osName))
	sigBuilder.WriteByte(' ')
	for _, p := range openPorts {
		portSet[p.Port] = struct{}{}
		sigBuilder.WriteString(strings.ToLower(p.Service))
		sigBuilder.WriteByte(' ')
		sigBuilder.WriteString(strings.ToLower(p.Product))
		sigBuilder.WriteByte(' ')
		sigBuilder.WriteString(strings.ToLower(p.Version))
		sigBuilder.WriteByte(' ')
	}
	sigBuilder.WriteString(strings.ToLower(strings.Join(hostnames, " ")))
	sigBuilder.WriteByte(' ')
	sigBuilder.WriteString(strings.ToLower(joinedScripts))
	sig := sigBuilder.String()

	hasPort := func(nums ...uint16) bool {
		for _, n := range nums {
			if _, ok := portSet[n]; ok {
				return true
			}
		}
		return false
	}

	// 4. OS classification
	isNetworkVendor := strings.Contains(sig, "cisco") ||
		strings.Contains(sig, "fortigate") ||
		strings.Contains(sig, "fortinet") ||
		strings.Contains(sig, "pfsense") ||
		strings.Contains(sig, "opnsense") ||
		strings.Contains(sig, "mikrotik") ||
		strings.Contains(sig, "juniper") ||
		strings.Contains(sig, "palo alto") ||
		strings.Contains(sig, "sophos") ||
		strings.Contains(sig, "ubiquiti")
	isSamba := strings.Contains(sig, "samba")

	switch {
	case isNetworkVendor:
		osType = "network"
	case strings.Contains(sig, "windows") || strings.Contains(sig, "microsoft-ds") || strings.Contains(sig, "microsoft iis") || strings.Contains(sig, "microsoft sql") || strings.Contains(sig, "msrpc") || strings.Contains(sig, "ms-wbt-server"):
		osType = "windows"
	case strings.Contains(sig, "macos") || strings.Contains(sig, "darwin") || strings.Contains(sig, "apple"):
		osType = "macos"
	case strings.Contains(sig, "linux") || strings.Contains(sig, "ubuntu") || strings.Contains(sig, "debian") || strings.Contains(sig, "centos") || strings.Contains(sig, "red hat") || strings.Contains(sig, "fedora") || strings.Contains(sig, "alpine") || isSamba:
		osType = "linux"
	case hasPort(88, 135, 3389, 5985, 5986) || (hasPort(445) && !isSamba):
		osType = "windows"
	case hasPort(22) && strings.Contains(sig, "openssh"):
		osType = "linux"
	}

	// 5. Multi-role classification (works across AD, Linux, and mixed environments)
	hnLow := strings.ToLower(strings.Join(hostnames, " "))
	seenRole := make(map[string]struct{})
	addRole := func(r string) {
		if _, dup := seenRole[r]; dup {
			return
		}
		seenRole[r] = struct{}{}
		roles = append(roles, r)
	}

	if isNetworkVendor || strings.Contains(hnLow, "fw") || strings.Contains(hnLow, "firewall") || strings.Contains(hnLow, "gateway") || strings.Contains(hnLow, "router") {
		addRole("firewall")
	}
	isDC := hasPort(88) && hasPort(389, 636, 3268, 3269)
	if isDC {
		addRole("dc")
		if osType == "" && !isSamba {
			osType = "windows"
		}
	}
	if strings.Contains(sig, "certsrv") || strings.Contains(sig, "adcs") || strings.Contains(sig, "active directory certificate") || strings.Contains(hnLow, "pki") || strings.Contains(hnLow, "subca") || strings.Contains(hnLow, "-ca") {
		addRole("adcs")
	}
	if hasPort(25, 465, 587, 993, 995, 143, 110) && (strings.Contains(sig, "smtp") || strings.Contains(sig, "imap") || strings.Contains(sig, "pop3") || strings.Contains(sig, "exchange") || strings.Contains(sig, "postfix") || strings.Contains(sig, "dovecot")) {
		addRole("mail")
	}
	if hasPort(1433, 3306, 5432, 1521, 27017, 6379) {
		addRole("db")
	}
	if hasPort(80, 443, 8080, 8443, 8000, 3000) && !isNetworkVendor {
		addRole("web")
	}
	if (hasPort(445) || hasPort(2049)) && (strings.Contains(hnLow, "fs") || strings.Contains(hnLow, "file") || strings.Contains(hnLow, "nas") || strings.Contains(hnLow, "share") || strings.Contains(sig, "nfs")) {
		addRole("fileserver")
	}
	if !isDC && osType == "windows" && hasPort(3389, 5985, 445) && (strings.Contains(hnLow, "ws") || strings.Contains(hnLow, "pc") || strings.Contains(hnLow, "laptop") || strings.Contains(hnLow, "desktop") || strings.Contains(hnLow, "client")) {
		addRole("workstation")
	}
	if len(roles) == 0 && len(openPorts) > 0 {
		addRole("server")
	}

	return roles, osType, fqdn, domain
}

// InferHostRoleAndOS infers the primary host role, OS family, FQDN, and domain (F-37, F-39).
// Kept for backwards compatibility; prefer InferHostRolesAndOS for multi-role detection.
func InferHostRoleAndOS(openPorts []PortFinding, osName string, hostnames []string, scriptOutputs []string) (role, osType, fqdn, domain string) {
	roles, osType, fqdn, domain := InferHostRolesAndOS(openPorts, osName, hostnames, scriptOutputs)
	if len(roles) > 0 {
		role = roles[0]
	}
	return role, osType, fqdn, domain
}

func parseLDAPBaseDNDomain(dn string) string {
	var parts []string
	for _, seg := range strings.Split(dn, ",") {
		seg = strings.TrimSpace(seg)
		if len(seg) > 3 && strings.EqualFold(seg[:3], "DC=") {
			val := strings.TrimSpace(seg[3:])
			if val != "" {
				parts = append(parts, strings.ToLower(val))
			}
		}
	}
	if len(parts) < 2 {
		return ""
	}
	return strings.Join(parts, ".")
}

// ExportTopologyMermaid renders a deterministic, sanitized Mermaid flowchart LR diagram (F-37).
func ExportTopologyMermaid(hosts []HostSummary, zones []TopologyZone, edges []TopologyEdge, ports []PortFinding) string {
	var b strings.Builder
	b.WriteString("flowchart LR\n")
	b.WriteString("  CLIENT[\"Client Workstation\"]\n")

	portsByHost := make(map[string][]PortFinding)
	for _, pf := range ports {
		if strings.EqualFold(pf.State, "open") || pf.State == "" {
			portsByHost[pf.HostID] = append(portsByHost[pf.HostID], pf)
		}
	}
	for hid := range portsByHost {
		sort.Slice(portsByHost[hid], func(i, j int) bool {
			return portsByHost[hid][i].Port < portsByHost[hid][j].Port
		})
	}

	zoneByID := make(map[string]TopologyZone, len(zones))
	hostsByZone := make(map[string][]HostSummary)
	var unzoned []HostSummary

	for _, z := range zones {
		zoneByID[z.ID] = z
	}
	for _, h := range hosts {
		zid := h.ZoneID
		if zid == "" {
			zid = MatchIPToZone(h.Address, zones)
		}
		if zid != "" {
			if _, ok := zoneByID[zid]; ok {
				hostsByZone[zid] = append(hostsByZone[zid], h)
				continue
			}
		}
		unzoned = append(unzoned, h)
	}

	nodeIDMap := make(map[string]string, len(hosts)+len(zones)+1)
	nodeIDMap["client-node"] = "CLIENT"

	sortedZones := make([]TopologyZone, len(zones))
	copy(sortedZones, zones)
	sort.Slice(sortedZones, func(i, j int) bool {
		if sortedZones[i].X != sortedZones[j].X {
			return sortedZones[i].X < sortedZones[j].X
		}
		return sortedZones[i].Name < sortedZones[j].Name
	})

	writeHost := func(indent string, h HostSummary) {
		mid := mermaidSafeID("H_" + h.ID)
		nodeIDMap[h.ID] = mid
		label := formatMermaidHostLabel(h, portsByHost[h.ID])
		b.WriteString(fmt.Sprintf("%s%s[\"%s\"]\n", indent, mid, label))
	}

	for _, z := range sortedZones {
		zid := mermaidSafeID("Z_" + z.ID)
		nodeIDMap[z.ID] = zid
		zTitle := sanitizeMermaidText(z.Name)
		if z.CIDR != "" {
			zTitle += " (" + sanitizeMermaidText(z.CIDR) + ")"
		}
		if z.Domain != "" {
			zTitle += " · " + sanitizeMermaidText(z.Domain)
		}
		b.WriteString(fmt.Sprintf("  subgraph %s[\"%s\"]\n", zid, zTitle))
		zHosts := hostsByZone[z.ID]
		sort.Slice(zHosts, func(i, j int) bool { return zHosts[i].Label < zHosts[j].Label })
		if len(zHosts) == 0 {
			b.WriteString(fmt.Sprintf("    %s_empty[\"empty zone\"]\n", zid))
		} else {
			for _, h := range zHosts {
				writeHost("    ", h)
			}
		}
		b.WriteString("  end\n")
	}

	sort.Slice(unzoned, func(i, j int) bool { return unzoned[i].Label < unzoned[j].Label })
	for _, h := range unzoned {
		writeHost("  ", h)
	}

	// Modeled edges
	edgeList := make([]TopologyEdge, len(edges))
	copy(edgeList, edges)
	sort.Slice(edgeList, func(i, j int) bool {
		if edgeList[i].SourceID != edgeList[j].SourceID {
			return edgeList[i].SourceID < edgeList[j].SourceID
		}
		return edgeList[i].TargetID < edgeList[j].TargetID
	})
	for _, e := range edgeList {
		src, okSrc := nodeIDMap[e.SourceID]
		dst, okDst := nodeIDMap[e.TargetID]
		if !okSrc || !okDst {
			continue
		}
		lbl := strings.TrimSpace(e.Label)
		if lbl == "" {
			lbl = string(e.Kind)
		}
		if e.Port != "" {
			lbl += " :" + e.Port
		}
		lbl = sanitizeMermaidText(lbl)
		arrow := "-->"
		if e.Bidirectional {
			arrow = "<-->"
		} else if e.Kind == TopologyEdgeFirewallAllow || e.Kind == TopologyEdgePivot || e.Kind == TopologyEdgeReachableVia {
			arrow = "-.->"
		}
		b.WriteString(fmt.Sprintf("  %s %s|\"%s\"| %s\n", src, arrow, lbl, dst))
	}

	// Also emit SSH JumpChain edges for completeness
	for _, h := range hosts {
		if len(h.JumpChain) == 0 {
			continue
		}
		dst, okDst := nodeIDMap[h.ID]
		if !okDst {
			continue
		}
		prev := "CLIENT"
		for _, hop := range h.JumpChain {
			if hopID, ok := nodeIDMap[hop]; ok {
				b.WriteString(fmt.Sprintf("  %s -.->|\"ssh jump\"| %s\n", prev, hopID))
				prev = hopID
			}
		}
		if prev != dst {
			b.WriteString(fmt.Sprintf("  %s -.->|\"ssh target\"| %s\n", prev, dst))
		}
	}

	return b.String()
}

func formatMermaidOSLabel(osCode string) string {
	switch strings.ToLower(strings.TrimSpace(osCode)) {
	case "windows":
		return "Windows"
	case "linux":
		return "Linux"
	case "macos":
		return "macOS"
	case "network":
		return "Network"
	case "other":
		return "Other"
	default:
		return strings.TrimSpace(osCode)
	}
}

func formatMermaidHostLabel(h HostSummary, openPorts []PortFinding) string {
	parts := []string{sanitizeMermaidText(h.Label)}
	roleList := h.Roles
	if len(roleList) == 0 && h.Role != "" {
		roleList = []string{h.Role}
	}
	var roleUpper []string
	for _, r := range roleList {
		if r != "" {
			roleUpper = append(roleUpper, strings.ToUpper(r))
		}
	}
	roleMeta := strings.Join(roleUpper, "/")
	osMeta := formatMermaidOSLabel(h.OS)
	if roleMeta != "" || osMeta != "" {
		meta := strings.TrimSpace(roleMeta + " " + osMeta)
		if meta != "" {
			parts = append(parts, sanitizeMermaidText(meta))
		}
	}
	parts = append(parts, sanitizeMermaidText(h.Address))
	if h.Domain != "" && !strings.Contains(strings.ToLower(h.Label), strings.ToLower(h.Domain)) {
		parts = append(parts, sanitizeMermaidText(h.Domain))
	}
	if len(openPorts) > 0 {
		limit := len(openPorts)
		if limit > 4 {
			limit = 4
		}
		pStrs := make([]string, 0, limit+1)
		for i := 0; i < limit; i++ {
			pStrs = append(pStrs, fmt.Sprintf("%d/%s", openPorts[i].Port, openPorts[i].Service))
		}
		if len(openPorts) > limit {
			pStrs = append(pStrs, fmt.Sprintf("+%d", len(openPorts)-limit))
		}
		parts = append(parts, sanitizeMermaidText(strings.Join(pStrs, ", ")))
	}
	return strings.Join(parts, " - ")
}

func mermaidSafeID(raw string) string {
	s := reMermaidIDClean.ReplaceAllString(raw, "_")
	if s == "" {
		return "N_0"
	}
	return s
}

func sanitizeMermaidText(s string) string {
	r := strings.NewReplacer(
		"\r", " ",
		"\n", " ",
		"\"", "'",
		"`", "'",
		"[", "(",
		"]", ")",
		"{", "(",
		"}", ")",
		"|", "/",
		"<", "",
		">", "",
	)
	return strings.TrimSpace(r.Replace(s))
}
