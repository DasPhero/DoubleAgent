package core

import (
	"errors"
	"fmt"
	"sort"
	"strings"
	"time"
)

// ReportDraft stores the editable per-engagement report narrative inside the encrypted Vault (F-30).
// Fields left empty fall back to the selected ReportTemplate during compilation.
type ReportDraft struct {
	ID                   string    `json:"id"`
	EngagementID         string    `json:"engagementId"`
	TemplateID           string    `json:"templateId,omitempty"`
	Title                string    `json:"title,omitempty"`
	ClientName           string    `json:"clientName,omitempty"`
	Author               string    `json:"author,omitempty"`
	Classification       string    `json:"classification,omitempty"`
	AssessmentType       string    `json:"assessmentType,omitempty"` // black-box | grey-box | white-box | assumed-breach
	OverallRiskRating    string    `json:"overallRiskRating,omitempty"`
	ExecutiveSummary     string    `json:"executiveSummary,omitempty"`
	BusinessImpact       string    `json:"businessImpact,omitempty"`
	MethodologyText      string    `json:"methodologyText,omitempty"`
	ScopeNotes           string    `json:"scopeNotes,omitempty"`
	OutOfScopeNotes      string    `json:"outOfScopeNotes,omitempty"`
	AttackNarrative      string    `json:"attackNarrative,omitempty"`
	LimitationsText      string    `json:"limitationsText,omitempty"`
	ConclusionText       string    `json:"conclusionText,omitempty"`
	IncludeTimeline      bool      `json:"includeTimeline,omitempty"`
	IncludeCleanupLedger bool      `json:"includeCleanupLedger,omitempty"`
	LogoBase64           string    `json:"logoBase64,omitempty"`
	LogoMimeType         string    `json:"logoMimeType,omitempty"`
	LogoWidth            int       `json:"logoWidth,omitempty"`
	LogoHeight           int       `json:"logoHeight,omitempty"`
	BrandPrimaryColor    string    `json:"brandPrimaryColor,omitempty"` // #RRGGBB
	BrandAccentColor     string    `json:"brandAccentColor,omitempty"`  // #RRGGBB
	UpdatedAt            time.Time `json:"updatedAt"`
}

// SanitizeHexColor accepts #RRGGBB or RRGGBB (strict 6 ASCII hex digits) and returns uppercase #RRGGBB, or "" if invalid.
func SanitizeHexColor(raw string) string {
	s := strings.TrimSpace(raw)
	s = strings.TrimPrefix(s, "#")
	if len(s) != 6 {
		return ""
	}
	for i := 0; i < 6; i++ {
		c := s[i]
		isHex := (c >= '0' && c <= '9') || (c >= 'a' && c <= 'f') || (c >= 'A' && c <= 'F')
		if !isHex {
			return ""
		}
	}
	return "#" + strings.ToUpper(s)
}

// TimelineEntry logs a chronological milestone or finding event during an engagement (F-18, F-30).
type TimelineEntry struct {
	ID           string    `json:"id"`
	EngagementID string    `json:"engagementId"`
	Timestamp    time.Time `json:"timestamp"`
	Kind         string    `json:"kind"` // recon | access | privesc | lateral | finding | cleanup | note
	Title        string    `json:"title"`
	Details      string    `json:"details,omitempty"`
	HostID       string    `json:"hostId,omitempty"`
	FindingID    string    `json:"findingId,omitempty"`
	Auto         bool      `json:"auto,omitempty"`
}

// CleanupItem tracks a state modification made on a target host so it can be reverted and verified before report delivery (F-30, F-36).
type CleanupItem struct {
	ID            string    `json:"id"`
	EngagementID  string    `json:"engagementId"`
	HostID        string    `json:"hostId,omitempty"`
	Category      string    `json:"category"` // file | user | acl | spn | firewall | service | gpo | dns | listener | other
	Location      string    `json:"location"`
	Description   string    `json:"description"`
	RevertCommand string    `json:"revertCommand,omitempty"`
	Status        string    `json:"status"` // open | reverted | accepted
	CreatedAt     time.Time `json:"createdAt"`
	RevertedAt    time.Time `json:"revertedAt,omitempty"`
}

// ReportReadinessIssue represents a single actionable preflight check item before exporting a report (F-30).
type ReportReadinessIssue struct {
	ID         string `json:"id"`
	Severity   string `json:"severity"` // "error" | "warning" | "info"
	Category   string `json:"category"` // "cleanup" | "finding" | "evidence" | "narrative"
	Title      string `json:"title"`
	Detail     string `json:"detail"`
	TargetType string `json:"targetType,omitempty"` // "finding" | "evidence" | "cleanup" | "draft"
	TargetID   string `json:"targetId,omitempty"`
}

// ReportReadinessReport summarizes preflight readiness score and blocking/non-blocking gaps (F-30).
type ReportReadinessReport struct {
	Score           int                    `json:"score"` // 0..100
	Ready           bool                   `json:"ready"` // true when errorCount == 0
	ErrorCount      int                    `json:"errorCount"`
	WarningCount    int                    `json:"warningCount"`
	InfoCount       int                    `json:"infoCount"`
	OpenCleanup     int                    `json:"openCleanup"`
	DraftFindings   int                    `json:"draftFindings"`
	TotalFindings   int                    `json:"totalFindings"`
	TotalEvidence   int                    `json:"totalEvidence"`
	UnlinkedEvCount int                    `json:"unlinkedEvidenceCount"`
	Issues          []ReportReadinessIssue `json:"issues"`
}

// ReportFindingIndexRow is one ordered line in the Executive Findings Index and Prioritized Remediation Table (F-30).
type ReportFindingIndexRow struct {
	Index             int    `json:"index"`
	FindingID         string `json:"findingId"`
	Severity          string `json:"severity"`
	Title             string `json:"title"`
	AffectedSystems   string `json:"affectedSystems"`
	CVSS              string `json:"cvss"`
	CVSSVersion       string `json:"cvssVersion"`
	Status            string `json:"status"`
	RemediationEffort string `json:"remediationEffort"`
	SLABucket         string `json:"slaBucket"`
}

// NormalizeReportDraft trims strings and ensures stable ID and defaults.
func NormalizeReportDraft(d ReportDraft) ReportDraft {
	d.ID = strings.TrimSpace(d.ID)
	d.EngagementID = strings.TrimSpace(d.EngagementID)
	if d.ID == "" && d.EngagementID != "" {
		d.ID = "draft-" + d.EngagementID
	}
	d.TemplateID = strings.TrimSpace(d.TemplateID)
	d.Title = strings.TrimSpace(d.Title)
	d.ClientName = strings.TrimSpace(d.ClientName)
	d.Author = strings.TrimSpace(d.Author)
	d.Classification = strings.TrimSpace(d.Classification)
	d.AssessmentType = strings.TrimSpace(d.AssessmentType)
	d.OverallRiskRating = strings.TrimSpace(d.OverallRiskRating)
	d.ExecutiveSummary = strings.TrimSpace(d.ExecutiveSummary)
	d.BusinessImpact = strings.TrimSpace(d.BusinessImpact)
	d.MethodologyText = strings.TrimSpace(d.MethodologyText)
	d.ScopeNotes = strings.TrimSpace(d.ScopeNotes)
	d.OutOfScopeNotes = strings.TrimSpace(d.OutOfScopeNotes)
	d.AttackNarrative = strings.TrimSpace(d.AttackNarrative)
	d.LimitationsText = strings.TrimSpace(d.LimitationsText)
	d.ConclusionText = strings.TrimSpace(d.ConclusionText)
	d.LogoBase64 = strings.TrimSpace(d.LogoBase64)
	d.LogoMimeType = strings.TrimSpace(d.LogoMimeType)
	d.BrandPrimaryColor = SanitizeHexColor(d.BrandPrimaryColor)
	d.BrandAccentColor = SanitizeHexColor(d.BrandAccentColor)
	if d.LogoBase64 == "" {
		d.LogoMimeType = ""
		d.LogoWidth = 0
		d.LogoHeight = 0
	}
	return d
}

// NormalizeTimelineEntry trims fields and sets sensible kind/timestamp defaults.
func NormalizeTimelineEntry(e TimelineEntry) TimelineEntry {
	e.ID = strings.TrimSpace(e.ID)
	e.EngagementID = strings.TrimSpace(e.EngagementID)
	e.Title = strings.TrimSpace(e.Title)
	e.Details = strings.TrimSpace(e.Details)
	e.HostID = strings.TrimSpace(e.HostID)
	e.FindingID = strings.TrimSpace(e.FindingID)
	e.Kind = strings.ToLower(strings.TrimSpace(e.Kind))
	switch e.Kind {
	case "recon", "access", "privesc", "lateral", "finding", "cleanup", "note":
	default:
		e.Kind = "note"
	}
	if e.Timestamp.IsZero() {
		e.Timestamp = time.Now().UTC()
	} else {
		e.Timestamp = e.Timestamp.UTC()
	}
	return e
}

// ValidateTimelineEntry validates required timeline entry fields.
func ValidateTimelineEntry(e TimelineEntry) error {
	if strings.TrimSpace(e.ID) == "" {
		return errors.New("timeline entry ID must not be empty")
	}
	if strings.TrimSpace(e.Title) == "" {
		return errors.New("timeline entry title must not be empty")
	}
	return nil
}

// NormalizeCleanupItem trims fields and normalizes status/category.
func NormalizeCleanupItem(c CleanupItem) CleanupItem {
	c.ID = strings.TrimSpace(c.ID)
	c.EngagementID = strings.TrimSpace(c.EngagementID)
	c.HostID = strings.TrimSpace(c.HostID)
	c.Location = strings.TrimSpace(c.Location)
	c.Description = strings.TrimSpace(c.Description)
	c.RevertCommand = strings.TrimSpace(c.RevertCommand)
	c.Category = strings.ToLower(strings.TrimSpace(c.Category))
	switch c.Category {
	case "file", "user", "acl", "spn", "firewall", "service", "gpo", "dns", "listener", "other":
	default:
		c.Category = "other"
	}
	c.Status = strings.ToLower(strings.TrimSpace(c.Status))
	switch c.Status {
	case "open", "reverted", "accepted":
	default:
		c.Status = "open"
	}
	if c.CreatedAt.IsZero() {
		c.CreatedAt = time.Now().UTC()
	} else {
		c.CreatedAt = c.CreatedAt.UTC()
	}
	if c.Status == "reverted" && c.RevertedAt.IsZero() {
		c.RevertedAt = time.Now().UTC()
	}
	if c.Status == "open" {
		c.RevertedAt = time.Time{}
	}
	return c
}

// ValidateCleanupItem checks required fields for a cleanup ledger entry.
func ValidateCleanupItem(c CleanupItem) error {
	if strings.TrimSpace(c.ID) == "" {
		return errors.New("cleanup item ID must not be empty")
	}
	if strings.TrimSpace(c.Description) == "" && strings.TrimSpace(c.Location) == "" {
		return errors.New("cleanup item must include a location or description")
	}
	return nil
}

// DeriveOverallRiskRating maps the highest finding severity to a clean executive overall rating label.
func DeriveOverallRiskRating(findings []FindingItem) string {
	best := 99
	for _, f := range findings {
		r := severityRank(f.Severity)
		if r < best {
			best = r
		}
	}
	switch best {
	case 0:
		return "CRITICAL"
	case 1:
		return "HIGH"
	case 2:
		return "MEDIUM"
	case 3:
		return "LOW"
	default:
		return "INFORMATIONAL"
	}
}

// RemediationSLABucket returns the recommended remediation timeframe label from severity and effort.
func RemediationSLABucket(severity string, effort string) string {
	switch strings.ToLower(strings.TrimSpace(severity)) {
	case "critical":
		return "Immediate (within 48h-7d)"
	case "high":
		if strings.EqualFold(strings.TrimSpace(effort), "low") {
			return "Immediate / Short-term (7-14d)"
		}
		return "Short-term (within 30d)"
	case "medium":
		return "Medium-term (within 90d)"
	case "low":
		return "Long-term (within 180d)"
	default:
		return "Advisory / Informational"
	}
}

// BuildAutoReportDraft deterministically generates a complete, plain-language ReportDraft
// from engagement scope, hosts, findings, and an optional ReportTemplate (PRG 17.2 aligned, zero network/AI deps).
func BuildAutoReportDraft(eng Engagement, hosts []HostRecord, findings []FindingItem, tpl *ReportTemplate) ReportDraft {
	sorted := make([]FindingItem, len(findings))
	copy(sorted, findings)
	sort.Slice(sorted, func(i, j int) bool {
		ri, rj := severityRank(sorted[i].Severity), severityRank(sorted[j].Severity)
		if ri != rj {
			return ri < rj
		}
		if sorted[i].Title != sorted[j].Title {
			return sorted[i].Title < sorted[j].Title
		}
		return sorted[i].ID < sorted[j].ID
	})

	var counts ReportSeverityCounts
	for _, f := range sorted {
		counts.add(f.Severity)
	}
	overall := DeriveOverallRiskRating(sorted)

	engName := strings.TrimSpace(eng.Name)
	if engName == "" {
		engName = "Security Assessment"
	}
	timeframe := strings.TrimSpace(eng.Timeframe)
	if timeframe == "" {
		timeframe = "the agreed assessment window"
	}
	scopeLabel := strings.TrimSpace(eng.Scope)
	var inScopeList []string
	var outScopeList []string
	for _, r := range eng.ScopeRanges {
		entry := r.CIDR
		if r.Label != "" && r.Label != r.CIDR {
			entry = fmt.Sprintf("%s (%s)", r.CIDR, r.Label)
		}
		if r.Excluded {
			outScopeList = append(outScopeList, entry)
		} else {
			inScopeList = append(inScopeList, entry)
		}
	}
	if scopeLabel == "" && len(inScopeList) > 0 {
		scopeLabel = strings.Join(inScopeList, ", ")
	}
	if scopeLabel == "" {
		scopeLabel = fmt.Sprintf("%d target host(s)", len(hosts))
	}

	var execB strings.Builder
	execB.WriteString(fmt.Sprintf(
		"%s underwent an authorized penetration test covering %s during %s. The assessment identified %d finding(s): %d Critical, %d High, %d Medium, %d Low, and %d Informational.",
		engName, scopeLabel, timeframe, counts.Total, counts.Critical, counts.High, counts.Medium, counts.Low, counts.Info,
	))
	execB.WriteString(fmt.Sprintf("\n\nOverall Risk Rating: %s.", overall))

	topCount := 0
	for _, f := range sorted {
		if topCount >= 3 {
			break
		}
		sev := strings.ToLower(strings.TrimSpace(f.Severity))
		if sev == "critical" || sev == "high" || (counts.Critical == 0 && counts.High == 0) {
			if topCount == 0 {
				execB.WriteString("\n\nKey priorities identified during testing:")
			}
			execB.WriteString(fmt.Sprintf("\n- [%s] %s", strings.ToUpper(f.Severity), f.Title))
			topCount++
		}
	}

	var impactB strings.Builder
	switch overall {
	case "CRITICAL":
		impactB.WriteString("Critical vulnerabilities identified during this assessment expose core systems, privileged credentials, or sensitive data to direct compromise with limited or no prior access required. Immediate containment and remediation are advised.")
	case "HIGH":
		impactB.WriteString("High-severity weaknesses could enable an attacker with limited access to escalate privileges, move laterally across in-scope systems, or expose sensitive operational data.")
	case "MEDIUM":
		impactB.WriteString("Moderate weaknesses increase the likelihood of targeted abuse when chained with additional misconfigurations or user interaction. Remediating these items hardens defense-in-depth.")
	default:
		impactB.WriteString("No critical or high-severity exploitable paths were confirmed during the assessment window. Implementing the recommended hardening observations will further reduce residual risk.")
	}

	var immediate, shortTerm, mediumTerm []string
	for _, f := range sorted {
		line := fmt.Sprintf("[%s] %s", strings.ToUpper(f.Severity), f.Title)
		switch strings.ToLower(strings.TrimSpace(f.Severity)) {
		case "critical":
			immediate = append(immediate, line)
		case "high":
			if strings.EqualFold(f.RemediationEffort, "low") {
				immediate = append(immediate, line)
			} else {
				shortTerm = append(shortTerm, line)
			}
		case "medium":
			mediumTerm = append(mediumTerm, line)
		}
	}
	var concB strings.Builder
	concB.WriteString("Remediation Roadmap:")
	if len(immediate) > 0 {
		concB.WriteString("\n\nImmediate (48h-7 days):\n- " + strings.Join(immediate, "\n- "))
	}
	if len(shortTerm) > 0 {
		concB.WriteString("\n\nShort-term (within 30 days):\n- " + strings.Join(shortTerm, "\n- "))
	}
	if len(mediumTerm) > 0 {
		concB.WriteString("\n\nMedium-term (within 90 days):\n- " + strings.Join(mediumTerm, "\n- "))
	}
	if len(immediate) == 0 && len(shortTerm) == 0 && len(mediumTerm) == 0 {
		concB.WriteString("\n\nContinue routine patching, least-privilege reviews, and periodic security testing.")
	}
	concB.WriteString("\n\nRetesting is recommended after remediation measures are deployed to verify complete closure.")

	draft := ReportDraft{
		ID:                "draft-" + eng.ID,
		EngagementID:      eng.ID,
		Title:             "Penetration Test & Security Assessment Report",
		ClientName:        engName,
		Author:            "Security Assessment Team",
		Classification:    "CONFIDENTIAL - AUTHORIZED RECIPIENTS ONLY",
		AssessmentType:    "grey-box",
		OverallRiskRating: overall,
		ExecutiveSummary:  execB.String(),
		BusinessImpact:    impactB.String(),
		MethodologyText:   "Testing combined service discovery, manual configuration analysis, authentication/authorization validation, and targeted proof-of-concept verification aligned with PTES and OWASP Testing Guide practices.",
		ScopeNotes:        strings.Join(inScopeList, "\n"),
		OutOfScopeNotes:   strings.Join(outScopeList, "\n"),
		AttackNarrative:   "Initial discovery enumerated exposed services across the authorized scope, followed by manual verification of misconfigurations and privilege escalation vectors documented in the Technical Findings section.",
		LimitationsText:   "Findings represent a point-in-time assessment performed within the authorized testing window and approved rules of engagement.",
		ConclusionText:    concB.String(),
		UpdatedAt:         time.Now().UTC(),
	}
	if draft.ScopeNotes == "" && strings.TrimSpace(eng.Scope) != "" {
		draft.ScopeNotes = strings.TrimSpace(eng.Scope)
	}
	if tpl != nil {
		draft.TemplateID = tpl.ID
		if strings.TrimSpace(tpl.TitlePrefix) != "" {
			draft.Title = strings.TrimSpace(tpl.TitlePrefix)
		}
		if strings.TrimSpace(tpl.Author) != "" {
			draft.Author = strings.TrimSpace(tpl.Author)
		}
		if strings.TrimSpace(tpl.Classification) != "" {
			draft.Classification = strings.TrimSpace(tpl.Classification)
		}
		if strings.TrimSpace(tpl.MethodologyText) != "" {
			draft.MethodologyText = strings.TrimSpace(tpl.MethodologyText)
		}
		if strings.TrimSpace(tpl.AttackPathTemplate) != "" {
			draft.AttackNarrative = strings.TrimSpace(tpl.AttackPathTemplate)
		}
		if strings.TrimSpace(tpl.LimitationsText) != "" {
			draft.LimitationsText = strings.TrimSpace(tpl.LimitationsText)
		}
	}
	return draft
}

func containsUnresolvedMarker(s string) bool {
	upper := strings.ToUpper(s)
	return strings.Contains(upper, "[TODO") || strings.Contains(upper, "[AUTHOR NOTE")
}

// EvaluateReportReadiness runs a deterministic preflight quality & hygiene audit before exporting (F-30).
func EvaluateReportReadiness(
	eng Engagement,
	draft *ReportDraft,
	findings []FindingItem,
	evidence []EvidenceItem,
	cleanup []CleanupItem,
) ReportReadinessReport {
	rep := ReportReadinessReport{
		Score:         100,
		TotalFindings: len(findings),
		TotalEvidence: len(evidence),
		Issues:        make([]ReportReadinessIssue, 0),
	}

	addIssue := func(sev, cat, title, detail, targetType, targetID string, penalty int) {
		rep.Issues = append(rep.Issues, ReportReadinessIssue{
			ID:         fmt.Sprintf("rd-%d", len(rep.Issues)+1),
			Severity:   sev,
			Category:   cat,
			Title:      title,
			Detail:     detail,
			TargetType: targetType,
			TargetID:   targetID,
		})
		switch sev {
		case "error":
			rep.ErrorCount++
		case "warning":
			rep.WarningCount++
		default:
			rep.InfoCount++
		}
		rep.Score -= penalty
	}

	// 1. Open cleanup items are blocking hygiene errors.
	for _, item := range cleanup {
		if strings.ToLower(strings.TrimSpace(item.Status)) == "open" {
			rep.OpenCleanup++
			label := item.Location
			if label == "" {
				label = item.Description
			}
			addIssue("error", "cleanup", "Unreverted cleanup item: "+label,
				"Revert this state modification on the target host or mark it Accepted before delivering the report.",
				"cleanup", item.ID, 15)
		}
	}

	// 2. Build evidence linkage lookup.
	linkedEv := make(map[string]bool)
	for _, f := range findings {
		for _, eid := range f.EvidenceIDs {
			linkedEv[eid] = true
		}
	}
	for _, ev := range evidence {
		if ev.FindingID != "" {
			linkedEv[ev.ID] = true
		}
	}

	evByID := make(map[string]EvidenceItem, len(evidence))
	for _, ev := range evidence {
		evByID[ev.ID] = ev
	}

	// 3. Finding completeness checks.
	for _, f := range findings {
		if f.Status == FindingStatusDraft || f.Status == "" {
			rep.DraftFindings++
			addIssue("warning", "finding", fmt.Sprintf("Finding in draft: %s", f.Title),
				"Confirm and move status from Draft to Confirmed before final export.",
				"finding", f.ID, 5)
		}
		var missing []string
		if strings.TrimSpace(f.Description) == "" {
			missing = append(missing, "description")
		}
		if strings.TrimSpace(f.Impact) == "" {
			missing = append(missing, "impact")
		}
		if strings.TrimSpace(f.Remediation) == "" {
			missing = append(missing, "remediation")
		}
		if strings.TrimSpace(f.CVSS) == "" {
			missing = append(missing, "CVSS")
		}
		if len(missing) > 0 {
			addIssue("warning", "finding", fmt.Sprintf("Incomplete finding: %s", f.Title),
				"Missing: "+strings.Join(missing, ", ")+".",
				"finding", f.ID, 5)
		}
		if containsUnresolvedMarker(f.Description) || containsUnresolvedMarker(f.Impact) || containsUnresolvedMarker(f.Remediation) {
			addIssue("warning", "finding", fmt.Sprintf("Unresolved TODO marker in: %s", f.Title),
				"Replace placeholder [TODO] / [AUTHOR NOTE] text before export.",
				"finding", f.ID, 5)
		}
		hasReportableEv := false
		for _, eid := range f.EvidenceIDs {
			if ev, ok := evByID[eid]; ok && ev.InReport {
				hasReportableEv = true
				break
			}
		}
		if !hasReportableEv {
			for _, ev := range evidence {
				if ev.FindingID == f.ID && ev.InReport {
					hasReportableEv = true
					break
				}
			}
		}
		if !hasReportableEv {
			addIssue("warning", "evidence", fmt.Sprintf("No reportable proof attached: %s", f.Title),
				"Attach a screenshot or proof artifact marked In Report.",
				"finding", f.ID, 6)
		}
	}

	// 4. Narrative draft checks.
	if draft == nil || strings.TrimSpace(draft.ExecutiveSummary) == "" {
		addIssue("warning", "narrative", "Executive Summary is empty",
			"Use Auto-Draft in Overview to generate a plain-language summary from your findings.",
			"draft", eng.ID, 10)
	} else {
		if containsUnresolvedMarker(draft.ExecutiveSummary) ||
			containsUnresolvedMarker(draft.BusinessImpact) ||
			containsUnresolvedMarker(draft.MethodologyText) ||
			containsUnresolvedMarker(draft.AttackNarrative) ||
			containsUnresolvedMarker(draft.ConclusionText) {
			addIssue("warning", "narrative", "Unresolved [TODO] / [AUTHOR NOTE] markers in narrative draft",
				"Review and replace placeholder text in Report Studio -> Overview.",
				"draft", eng.ID, 5)
		}
	}
	if strings.TrimSpace(eng.Scope) == "" && len(eng.ScopeRanges) == 0 && (draft == nil || strings.TrimSpace(draft.ScopeNotes) == "") {
		addIssue("warning", "narrative", "Engagement scope is empty",
			"Document tested IP ranges, domains, or applications in Engagement Scope or Overview.",
			"draft", eng.ID, 5)
	}

	// 5. Unlinked reportable evidence hint.
	for _, ev := range evidence {
		if ev.InReport && !linkedEv[ev.ID] {
			rep.UnlinkedEvCount++
		}
	}
	if rep.UnlinkedEvCount > 0 {
		addIssue("info", "evidence",
			fmt.Sprintf("%d reportable evidence item(s) not linked to a finding", rep.UnlinkedEvCount),
			"Promote standalone proofs to Findings or attach them in Evidence & Screenshots.",
			"evidence", "", 0)
	}

	if rep.Score < 0 {
		rep.Score = 0
	}
	rep.Ready = rep.ErrorCount == 0
	return rep
}
