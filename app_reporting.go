package main

import (
	"errors"
	"fmt"
	"sort"
	"strings"
	"time"

	"doubleagent/backend/core"
)

func (a *App) resolveActiveEngagementID(engagementID string, payload core.VaultPayload) string {
	id := strings.TrimSpace(engagementID)
	if id != "" {
		return id
	}
	for _, e := range payload.Engagements {
		if e.IsActive {
			return e.ID
		}
	}
	return ""
}

// GetReportDraft returns the saved per-engagement report narrative draft, or nil if none exists yet (F-30).
func (a *App) GetReportDraft(engagementID string) (*core.ReportDraft, error) {
	a.vaultStore.Touch()
	payload, err := a.vaultStore.GetPayload()
	if err != nil {
		return nil, err
	}
	engID := a.resolveActiveEngagementID(engagementID, payload)
	for i := range payload.ReportDrafts {
		if payload.ReportDrafts[i].EngagementID == engID {
			cp := payload.ReportDrafts[i]
			return &cp, nil
		}
	}
	return nil, nil
}

// SaveReportDraft validates, normalizes, and persists an engagement report narrative draft in the encrypted Vault (F-30).
func (a *App) SaveReportDraft(draft core.ReportDraft) (*core.ReportDraft, error) {
	a.vaultStore.Touch()
	payload, err := a.vaultStore.GetPayload()
	if err != nil {
		return nil, err
	}
	if strings.TrimSpace(draft.EngagementID) == "" {
		draft.EngagementID = a.resolveActiveEngagementID("", payload)
	}
	draft = core.NormalizeReportDraft(draft)
	if draft.ID == "" {
		draft.ID = fmt.Sprintf("draft-%d", time.Now().UnixNano())
	}
	draft.UpdatedAt = time.Now().UTC()

	idx := -1
	for i, existing := range payload.ReportDrafts {
		if existing.ID == draft.ID || (draft.EngagementID != "" && existing.EngagementID == draft.EngagementID) {
			idx = i
			draft.ID = existing.ID
			break
		}
	}
	if idx >= 0 {
		payload.ReportDrafts[idx] = draft
	} else {
		payload.ReportDrafts = append(payload.ReportDrafts, draft)
	}
	if err := a.vaultStore.SavePayload(a.ctx, payload); err != nil {
		return nil, err
	}
	a.emit(a.ctx, "vault:updated", true)
	return &draft, nil
}

// AutoDraftReportNarrative generates a deterministic plain-language ReportDraft from the engagement's
// scope, hosts, findings, and optional report template without requiring any external network or LLM call (F-30).
func (a *App) AutoDraftReportNarrative(engagementID string, templateID string) (*core.ReportDraft, error) {
	a.vaultStore.Touch()
	payload, err := a.vaultStore.GetPayload()
	if err != nil {
		return nil, err
	}
	engID := a.resolveActiveEngagementID(engagementID, payload)
	var eng core.Engagement
	for _, e := range payload.Engagements {
		if e.ID == engID {
			eng = e
			break
		}
	}
	if eng.ID == "" {
		eng = core.Engagement{ID: engID, Name: "Security Assessment"}
	}

	var hosts []core.HostRecord
	for _, h := range payload.Hosts {
		if engID == "" || h.EngagementID == "" || h.EngagementID == engID {
			hosts = append(hosts, h)
		}
	}
	var findings []core.FindingItem
	for _, f := range payload.Findings {
		if engID == "" || f.EngagementID == "" || f.EngagementID == engID {
			findings = append(findings, f)
		}
	}

	var tpl *core.ReportTemplate
	if strings.TrimSpace(templateID) != "" {
		if list, loadErr := core.LoadReportTemplates(a.getReportTemplatesFilePath()); loadErr == nil {
			for i := range list {
				if list[i].ID == templateID {
					cp := list[i]
					tpl = &cp
					break
				}
			}
		}
	}

	draft := core.BuildAutoReportDraft(eng, hosts, findings, tpl)
	return a.SaveReportDraft(draft)
}

// EvaluateReportReadiness runs a deterministic preflight quality & cleanup hygiene check for an engagement (F-30).
func (a *App) EvaluateReportReadiness(engagementID string) (*core.ReportReadinessReport, error) {
	a.vaultStore.Touch()
	payload, err := a.vaultStore.GetPayload()
	if err != nil {
		return nil, err
	}
	engID := a.resolveActiveEngagementID(engagementID, payload)
	var eng core.Engagement
	for _, e := range payload.Engagements {
		if e.ID == engID {
			eng = e
			break
		}
	}
	var draft *core.ReportDraft
	for i := range payload.ReportDrafts {
		if payload.ReportDrafts[i].EngagementID == engID {
			cp := payload.ReportDrafts[i]
			draft = &cp
			break
		}
	}
	var findings []core.FindingItem
	for _, f := range payload.Findings {
		if engID == "" || f.EngagementID == "" || f.EngagementID == engID {
			findings = append(findings, f)
		}
	}
	var evidence []core.EvidenceItem
	for _, ev := range payload.Evidence {
		if engID == "" || ev.EngagementID == "" || ev.EngagementID == engID {
			evidence = append(evidence, ev)
		}
	}
	var cleanup []core.CleanupItem
	for _, ci := range payload.CleanupItems {
		if engID == "" || ci.EngagementID == "" || ci.EngagementID == engID {
			cleanup = append(cleanup, ci)
		}
	}
	rep := core.EvaluateReportReadiness(eng, draft, findings, evidence, cleanup)
	return &rep, nil
}

// PromoteEvidenceToFinding creates a new Finding linked to an existing EvidenceItem (and marks it reportable) in one click (F-18, F-30).
func (a *App) PromoteEvidenceToFinding(evidenceID string, templateID string) (*core.FindingItem, error) {
	a.vaultStore.Touch()
	payload, err := a.vaultStore.GetPayload()
	if err != nil {
		return nil, err
	}
	evIdx := -1
	for i := range payload.Evidence {
		if payload.Evidence[i].ID == evidenceID {
			evIdx = i
			break
		}
	}
	if evIdx < 0 {
		return nil, errors.New("evidence item not found")
	}
	ev := payload.Evidence[evIdx]
	now := time.Now().UTC()
	sev := strings.ToLower(strings.TrimSpace(ev.Severity))
	if sev == "" {
		sev = "medium"
	}

	finding := core.FindingItem{
		ID:           fmt.Sprintf("find-%d", now.UnixNano()),
		EngagementID: ev.EngagementID,
		Title:        ev.Title,
		Category:     ev.Category,
		Severity:     sev,
		Status:       core.FindingStatusDraft,
		HostID:       ev.HostID,
		Description:  strings.TrimSpace(ev.Caption),
		EvidenceIDs:  []string{ev.ID},
		CreatedAt:    now,
		UpdatedAt:    now,
		Tags:         append([]string(nil), ev.Tags...),
	}
	if finding.Description == "" {
		if ev.Type == core.EvidenceTypeImage {
			finding.Description = fmt.Sprintf("Observed via screenshot evidence \"%s\".", ev.Title)
		} else {
			finding.Description = fmt.Sprintf("Promoted from evidence artifact \"%s\".", ev.Title)
		}
	}

	if strings.TrimSpace(templateID) != "" {
		if tpls, loadErr := core.LoadFindingTemplates(a.getFindingTemplatesFilePath()); loadErr == nil {
			for _, tpl := range tpls {
				if tpl.ID == templateID {
					finding.Title = tpl.Title
					finding.Category = tpl.Category
					finding.Severity = tpl.Severity
					finding.Description = tpl.Description
					finding.Impact = tpl.Impact
					finding.Remediation = tpl.Remediation
					finding.RemediationVerify = tpl.RemediationVerify
					finding.CVE = tpl.CVE
					finding.CWE = tpl.CWE
					finding.CVSS = tpl.CVSS
					finding.CVSSVersion = tpl.CVSSVersion
					finding.CVSSVector = tpl.CVSSVector
					finding.MitreAttack = tpl.MitreAttack
					break
				}
			}
		}
	}

	payload.Evidence[evIdx].FindingID = finding.ID
	payload.Evidence[evIdx].InReport = true
	payload.Findings = append(payload.Findings, finding)

	// Record auto-timeline milestone.
	if finding.EngagementID != "" {
		payload.TimelineEntries = append(payload.TimelineEntries, core.NormalizeTimelineEntry(core.TimelineEntry{
			ID:           fmt.Sprintf("tl-find-%s", finding.ID),
			EngagementID: finding.EngagementID,
			Timestamp:    now,
			Kind:         "finding",
			Title:        fmt.Sprintf("Finding logged [%s]: %s", strings.ToUpper(finding.Severity), finding.Title),
			HostID:       finding.HostID,
			FindingID:    finding.ID,
			Auto:         true,
		}))
	}

	if err := a.vaultStore.SavePayload(a.ctx, payload); err != nil {
		return nil, err
	}
	a.emit(a.ctx, "vault:updated", true)
	return &finding, nil
}

// ListTimelineEntries returns chronological engagement timeline entries (F-30).
func (a *App) ListTimelineEntries(engagementID string) ([]core.TimelineEntry, error) {
	a.vaultStore.Touch()
	payload, err := a.vaultStore.GetPayload()
	if err != nil {
		return nil, err
	}
	engID := a.resolveActiveEngagementID(engagementID, payload)
	out := make([]core.TimelineEntry, 0)
	for _, te := range payload.TimelineEntries {
		if engID == "" || te.EngagementID == "" || te.EngagementID == engID {
			out = append(out, te)
		}
	}
	sort.Slice(out, func(i, j int) bool {
		if !out[i].Timestamp.Equal(out[j].Timestamp) {
			return out[i].Timestamp.Before(out[j].Timestamp)
		}
		return out[i].ID < out[j].ID
	})
	return out, nil
}

// SaveTimelineEntry creates or updates a timeline milestone inside the encrypted Vault (F-30).
func (a *App) SaveTimelineEntry(entry core.TimelineEntry) (*core.TimelineEntry, error) {
	a.vaultStore.Touch()
	payload, err := a.vaultStore.GetPayload()
	if err != nil {
		return nil, err
	}
	if strings.TrimSpace(entry.EngagementID) == "" {
		entry.EngagementID = a.resolveActiveEngagementID("", payload)
	}
	if strings.TrimSpace(entry.ID) == "" {
		entry.ID = fmt.Sprintf("tl-%d", time.Now().UnixNano())
	}
	entry = core.NormalizeTimelineEntry(entry)
	if err := core.ValidateTimelineEntry(entry); err != nil {
		return nil, err
	}

	idx := -1
	for i, existing := range payload.TimelineEntries {
		if existing.ID == entry.ID {
			idx = i
			break
		}
	}
	if idx >= 0 {
		payload.TimelineEntries[idx] = entry
	} else {
		payload.TimelineEntries = append(payload.TimelineEntries, entry)
	}
	if err := a.vaultStore.SavePayload(a.ctx, payload); err != nil {
		return nil, err
	}
	a.emit(a.ctx, "vault:updated", true)
	return &entry, nil
}

// DeleteTimelineEntry removes a timeline entry by ID from the encrypted Vault (F-30).
func (a *App) DeleteTimelineEntry(id string) error {
	a.vaultStore.Touch()
	payload, err := a.vaultStore.GetPayload()
	if err != nil {
		return err
	}
	filtered := make([]core.TimelineEntry, 0, len(payload.TimelineEntries))
	for _, te := range payload.TimelineEntries {
		if te.ID != id {
			filtered = append(filtered, te)
		}
	}
	payload.TimelineEntries = filtered
	if err := a.vaultStore.SavePayload(a.ctx, payload); err != nil {
		return err
	}
	a.emit(a.ctx, "vault:updated", true)
	return nil
}

// ListCleanupItems returns cleanup/state-change tracking items for an engagement (open items first) (F-30).
func (a *App) ListCleanupItems(engagementID string) ([]core.CleanupItem, error) {
	a.vaultStore.Touch()
	payload, err := a.vaultStore.GetPayload()
	if err != nil {
		return nil, err
	}
	engID := a.resolveActiveEngagementID(engagementID, payload)
	out := make([]core.CleanupItem, 0)
	for _, ci := range payload.CleanupItems {
		if engID == "" || ci.EngagementID == "" || ci.EngagementID == engID {
			out = append(out, ci)
		}
	}
	rank := func(s string) int {
		switch strings.ToLower(s) {
		case "open":
			return 0
		case "accepted":
			return 1
		default:
			return 2
		}
	}
	sort.Slice(out, func(i, j int) bool {
		ri, rj := rank(out[i].Status), rank(out[j].Status)
		if ri != rj {
			return ri < rj
		}
		if out[i].CreatedAt.Equal(out[j].CreatedAt) {
			return out[i].ID < out[j].ID
		}
		return out[i].CreatedAt.After(out[j].CreatedAt)
	})
	return out, nil
}

// SaveCleanupItem creates or updates a target state-change cleanup entry inside the encrypted Vault (F-30).
func (a *App) SaveCleanupItem(item core.CleanupItem) (*core.CleanupItem, error) {
	a.vaultStore.Touch()
	payload, err := a.vaultStore.GetPayload()
	if err != nil {
		return nil, err
	}
	if strings.TrimSpace(item.EngagementID) == "" {
		item.EngagementID = a.resolveActiveEngagementID("", payload)
	}
	if strings.TrimSpace(item.ID) == "" {
		item.ID = fmt.Sprintf("cl-%d", time.Now().UnixNano())
	}
	item = core.NormalizeCleanupItem(item)
	if err := core.ValidateCleanupItem(item); err != nil {
		return nil, err
	}

	idx := -1
	for i, existing := range payload.CleanupItems {
		if existing.ID == item.ID {
			idx = i
			break
		}
	}
	if idx >= 0 {
		payload.CleanupItems[idx] = item
	} else {
		payload.CleanupItems = append(payload.CleanupItems, item)
	}
	if err := a.vaultStore.SavePayload(a.ctx, payload); err != nil {
		return nil, err
	}
	a.emit(a.ctx, "vault:updated", true)
	return &item, nil
}

// DeleteCleanupItem removes a cleanup item by ID from the encrypted Vault (F-30).
func (a *App) DeleteCleanupItem(id string) error {
	a.vaultStore.Touch()
	payload, err := a.vaultStore.GetPayload()
	if err != nil {
		return err
	}
	filtered := make([]core.CleanupItem, 0, len(payload.CleanupItems))
	for _, ci := range payload.CleanupItems {
		if ci.ID != id {
			filtered = append(filtered, ci)
		}
	}
	payload.CleanupItems = filtered
	if err := a.vaultStore.SavePayload(a.ctx, payload); err != nil {
		return err
	}
	a.emit(a.ctx, "vault:updated", true)
	return nil
}

// CalculateCVSSv31 computes the official FIRST.org CVSS v3.1 base score and vector (F-18, F-30).
func (a *App) CalculateCVSSv31(input core.CvssV31Input) core.CvssScoreResult {
	return core.ComputeCVSSv31(input)
}

// CalculateCVSSv40 computes the official FIRST.org CVSS v4.0 base/threat score and vector (F-18, F-30).
func (a *App) CalculateCVSSv40(input core.CvssV40Input) core.CvssScoreResult {
	return core.ComputeCVSSv40(input)
}
