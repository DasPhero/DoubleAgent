package main

import (
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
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

// SelectImageFileForVault opens the native OS file chooser for PNG/JPEG/GIF/WebP images,
// reads and validates the file inside Go (capped at core.MaxEvidenceImageBytes), and returns
// normalized base64 + dimensions without invoking the WebView HTML file chooser (F-18, F-30).
func (a *App) SelectImageFileForVault(title string) (*core.SelectedVaultImage, error) {
	if a.ctx == nil {
		return nil, errors.New("application context not initialized")
	}
	dialogTitle := strings.TrimSpace(title)
	if dialogTitle == "" {
		dialogTitle = "Select Image File"
	}
	path, err := a.getUIHost().OpenFileDialog(a.ctx, dialogTitle, []UIFileFilter{
		{DisplayName: "Images (*.png;*.jpg;*.jpeg;*.gif;*.webp)", Pattern: "*.png;*.jpg;*.jpeg;*.gif;*.webp"},
		{DisplayName: "All Files (*.*)", Pattern: "*.*"},
	})
	if err != nil {
		if errors.Is(err, errHeadlessDialogUnavailable) {
			return nil, errors.New("native image picker is unavailable in headless mode")
		}
		return nil, err
	}
	trimmedPath := strings.TrimSpace(path)
	if trimmedPath == "" {
		return nil, nil
	}
	f, err := os.Open(trimmedPath)
	if err != nil {
		return nil, fmt.Errorf("open image file: %w", err)
	}
	defer func() { _ = f.Close() }()

	fi, err := f.Stat()
	if err != nil {
		return nil, fmt.Errorf("stat image file: %w", err)
	}
	if fi.IsDir() {
		return nil, errors.New("selected path is a directory, not an image file")
	}

	raw, err := io.ReadAll(io.LimitReader(f, core.MaxEvidenceImageBytes+1))
	if err != nil {
		return nil, fmt.Errorf("read image file: %w", err)
	}
	if len(raw) > core.MaxEvidenceImageBytes {
		return nil, fmt.Errorf("image exceeds maximum allowed size of %d MiB", core.MaxEvidenceImageBytes>>20)
	}

	cleanB64, mime, w, h, _, err := core.ValidateAndNormalizeEvidenceImageBytes(raw)
	if err != nil {
		return nil, err
	}
	return &core.SelectedVaultImage{
		Base64:   cleanB64,
		MimeType: mime,
		Width:    w,
		Height:   h,
		FileName: filepath.Base(trimmedPath),
	}, nil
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
	if draft.LogoBase64 != "" {
		cleanB64, mime, w, h, _, imgErr := core.ValidateAndNormalizeEvidenceImage(draft.LogoBase64, draft.LogoMimeType)
		if imgErr != nil {
			return nil, fmt.Errorf("invalid report logo: %w", imgErr)
		}
		draft.LogoBase64 = cleanB64
		draft.LogoMimeType = mime
		draft.LogoWidth = w
		draft.LogoHeight = h
	}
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

func evidenceSeverityRank(sev string) int {
	switch strings.ToLower(strings.TrimSpace(sev)) {
	case "critical":
		return 0
	case "high":
		return 1
	case "medium":
		return 2
	case "low":
		return 3
	default:
		return 4
	}
}

// PromoteEvidencesToFinding bundles one or more ordered EvidenceItems into a single new Finding,
// deriving AffectedHosts, highest severity, deduplicated tags, and auto-marking proofs reportable (F-18, F-30).
func (a *App) PromoteEvidencesToFinding(evidenceIDs []string, templateID string) (*core.FindingItem, error) {
	if len(evidenceIDs) == 0 {
		return nil, errors.New("at least one evidence ID is required")
	}
	a.vaultStore.Touch()
	payload, err := a.vaultStore.GetPayload()
	if err != nil {
		return nil, err
	}

	seenEv := make(map[string]bool)
	orderedIdx := make([]int, 0, len(evidenceIDs))
	for _, rawID := range evidenceIDs {
		id := strings.TrimSpace(rawID)
		if id == "" || seenEv[id] {
			continue
		}
		idx := -1
		for i := range payload.Evidence {
			if payload.Evidence[i].ID == id {
				idx = i
				break
			}
		}
		if idx < 0 {
			return nil, fmt.Errorf("evidence item %q not found", id)
		}
		seenEv[id] = true
		orderedIdx = append(orderedIdx, idx)
	}
	if len(orderedIdx) == 0 {
		return nil, errors.New("at least one valid evidence ID is required")
	}

	firstEv := payload.Evidence[orderedIdx[0]]
	now := time.Now().UTC()

	bestSev := "medium"
	bestRank := 99
	hasExplicitSev := false
	seenHosts := make(map[string]bool)
	var affectedHosts []string
	var primaryHost string
	seenTags := make(map[string]bool)
	var tags []string
	orderedEvIDs := make([]string, 0, len(orderedIdx))
	var descParts []string

	for _, idx := range orderedIdx {
		ev := payload.Evidence[idx]
		orderedEvIDs = append(orderedEvIDs, ev.ID)
		if s := strings.ToLower(strings.TrimSpace(ev.Severity)); s != "" {
			if r := evidenceSeverityRank(s); !hasExplicitSev || r < bestRank {
				hasExplicitSev = true
				bestRank = r
				bestSev = s
			}
		}
		if hid := strings.TrimSpace(ev.HostID); hid != "" && !seenHosts[hid] {
			seenHosts[hid] = true
			if primaryHost == "" {
				primaryHost = hid
			}
			affectedHosts = append(affectedHosts, hid)
		}
		for _, tag := range ev.Tags {
			if t := strings.TrimSpace(tag); t != "" && !seenTags[t] {
				seenTags[t] = true
				tags = append(tags, t)
			}
		}
		if ev.ContentFormat == core.EvidenceContentFormatProse && strings.TrimSpace(ev.Content) != "" {
			descParts = append(descParts, strings.TrimSpace(ev.Content))
		} else if capTxt := strings.TrimSpace(ev.Caption); capTxt != "" {
			descParts = append(descParts, capTxt)
		}
	}

	engID := firstEv.EngagementID
	if strings.TrimSpace(engID) == "" {
		engID = a.resolveActiveEngagementID("", payload)
	}
	findingTitle := firstEv.Title
	if len(orderedIdx) > 1 {
		findingTitle = fmt.Sprintf("%s (+%d evidence)", firstEv.Title, len(orderedIdx)-1)
	}

	finding := core.FindingItem{
		ID:            fmt.Sprintf("find-%d", now.UnixNano()),
		EngagementID:  engID,
		Title:         findingTitle,
		Category:      firstEv.Category,
		Severity:      bestSev,
		Status:        core.FindingStatusDraft,
		HostID:        primaryHost,
		AffectedHosts: affectedHosts,
		Description:   strings.Join(descParts, "\n\n"),
		EvidenceIDs:   orderedEvIDs,
		CreatedAt:     now,
		UpdatedAt:     now,
		Tags:          tags,
	}
	if finding.Description == "" {
		if len(orderedIdx) == 1 && firstEv.Type == core.EvidenceTypeImage {
			finding.Description = fmt.Sprintf("Observed via screenshot evidence \"%s\".", firstEv.Title)
		} else if len(orderedIdx) == 1 {
			finding.Description = fmt.Sprintf("Promoted from evidence artifact \"%s\".", firstEv.Title)
		} else {
			finding.Description = fmt.Sprintf("Built from %d collected evidence artifact(s), starting with \"%s\".", len(orderedIdx), firstEv.Title)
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

	for _, idx := range orderedIdx {
		payload.Evidence[idx].FindingID = finding.ID
		payload.Evidence[idx].InReport = true
	}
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

// PromoteEvidenceToFinding creates a new Finding linked to a single existing EvidenceItem (F-18, F-30).
func (a *App) PromoteEvidenceToFinding(evidenceID string, templateID string) (*core.FindingItem, error) {
	return a.PromoteEvidencesToFinding([]string{evidenceID}, templateID)
}

// AttachEvidencesToFinding links one or more existing EvidenceItems to an existing Finding in order,
// merging distinct target hosts into AffectedHosts and marking attached proofs reportable (F-18, F-30).
func (a *App) AttachEvidencesToFinding(findingID string, evidenceIDs []string) (*core.FindingItem, error) {
	fid := strings.TrimSpace(findingID)
	if fid == "" {
		return nil, errors.New("finding ID is required")
	}
	if len(evidenceIDs) == 0 {
		return nil, errors.New("at least one evidence ID is required")
	}
	a.vaultStore.Touch()
	payload, err := a.vaultStore.GetPayload()
	if err != nil {
		return nil, err
	}

	fIdx := -1
	for i := range payload.Findings {
		if payload.Findings[i].ID == fid {
			fIdx = i
			break
		}
	}
	if fIdx < 0 {
		return nil, fmt.Errorf("finding %q not found", fid)
	}

	finding := &payload.Findings[fIdx]
	seenEv := make(map[string]bool, len(finding.EvidenceIDs))
	for _, eid := range finding.EvidenceIDs {
		seenEv[eid] = true
	}
	seenHosts := make(map[string]bool, len(finding.AffectedHosts)+1)
	if strings.TrimSpace(finding.HostID) != "" {
		seenHosts[finding.HostID] = true
	}
	for _, hid := range finding.AffectedHosts {
		if strings.TrimSpace(hid) != "" {
			seenHosts[hid] = true
		}
	}

	for _, rawID := range evidenceIDs {
		id := strings.TrimSpace(rawID)
		if id == "" {
			continue
		}
		evIdx := -1
		for i := range payload.Evidence {
			if payload.Evidence[i].ID == id {
				evIdx = i
				break
			}
		}
		if evIdx < 0 {
			return nil, fmt.Errorf("evidence item %q not found", id)
		}
		if !seenEv[id] {
			seenEv[id] = true
			finding.EvidenceIDs = append(finding.EvidenceIDs, id)
		}
		payload.Evidence[evIdx].FindingID = finding.ID
		payload.Evidence[evIdx].InReport = true
		if hid := strings.TrimSpace(payload.Evidence[evIdx].HostID); hid != "" {
			if strings.TrimSpace(finding.HostID) == "" {
				finding.HostID = hid
			}
			if !seenHosts[hid] {
				seenHosts[hid] = true
				finding.AffectedHosts = append(finding.AffectedHosts, hid)
			}
		}
	}
	finding.UpdatedAt = time.Now().UTC()
	out := *finding

	if err := a.vaultStore.SavePayload(a.ctx, payload); err != nil {
		return nil, err
	}
	a.emit(a.ctx, "vault:updated", true)
	return &out, nil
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
