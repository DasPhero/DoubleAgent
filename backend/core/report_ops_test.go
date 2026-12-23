package core_test

import (
	"strings"
	"testing"
	"time"

	"doubleagent/backend/core"
)

func TestBuildAutoReportDraftAndReadiness_F30(t *testing.T) {
	eng := core.Engagement{
		ID:        "eng-1",
		Name:      "ACME Corp",
		Timeframe: "2026-12-01 to 2026-12-05",
		ScopeRanges: []core.TargetRange{
			{ID: "r1", Label: "Corp LAN", CIDR: "10.10.10.0/24"},
			{ID: "r2", Label: "Prod Payment", CIDR: "10.10.99.0/24", Excluded: true},
		},
	}
	hosts := []core.HostRecord{
		{ID: "h1", Label: "DC01", Address: "10.10.10.10"},
	}
	findings := []core.FindingItem{
		{
			ID:                "f1",
			EngagementID:      "eng-1",
			HostID:            "h1",
			Title:             "Kerberoasting Exposes Admin Service",
			Category:          "Active Directory",
			Severity:          "critical",
			Status:            core.FindingStatusDraft,
			Description:       "Weak SPN password.",
			Impact:            "",
			Remediation:       "[TODO] Rotate password",
			RemediationEffort: "low",
			CVSS:              "",
			CreatedAt:         time.Now().UTC(),
		},
	}
	evidence := []core.EvidenceItem{
		{
			ID:           "ev-unlinked",
			EngagementID: "eng-1",
			Category:     "Recon",
			Title:        "Unlinked Nmap Scan",
			Type:         core.EvidenceTypeText,
			Content:      "80/tcp open",
			InReport:     true,
		},
	}
	cleanup := []core.CleanupItem{
		{
			ID:           "cl-1",
			EngagementID: "eng-1",
			HostID:       "h1",
			Category:     "user",
			Location:     "CN=tmp_audit,DC=corp,DC=local",
			Description:  "Temporary test user",
			Status:       "open",
		},
	}

	draft := core.BuildAutoReportDraft(eng, hosts, findings, nil)
	if draft.OverallRiskRating != "CRITICAL" {
		t.Fatalf("expected CRITICAL overall risk, got %q", draft.OverallRiskRating)
	}
	if !strings.Contains(draft.ExecutiveSummary, "ACME Corp") || !strings.Contains(draft.ExecutiveSummary, "Kerberoasting") {
		t.Fatalf("auto-draft executive summary missing expected context: %s", draft.ExecutiveSummary)
	}
	if !strings.Contains(draft.ScopeNotes, "10.10.10.0/24") || !strings.Contains(draft.OutOfScopeNotes, "10.10.99.0/24") {
		t.Fatalf("auto-draft scope split failed: in=%q out=%q", draft.ScopeNotes, draft.OutOfScopeNotes)
	}
	if !strings.Contains(draft.ConclusionText, "Immediate") {
		t.Fatalf("auto-draft conclusion missing prioritized roadmap: %s", draft.ConclusionText)
	}

	rep := core.EvaluateReportReadiness(eng, &draft, findings, evidence, cleanup)
	if rep.Ready {
		t.Fatalf("expected open cleanup item to mark report not ready")
	}
	if rep.ErrorCount != 1 || rep.OpenCleanup != 1 || rep.DraftFindings != 1 || rep.UnlinkedEvCount != 1 {
		t.Fatalf("unexpected readiness counters: %+v", rep)
	}
	if rep.Score >= 80 {
		t.Fatalf("expected degraded readiness score, got %d", rep.Score)
	}

	// Resolve cleanup, confirm finding, complete fields, link evidence -> ready & 100.
	cleanup[0].Status = "reverted"
	findings[0].Status = core.FindingStatusConfirmed
	findings[0].Impact = "Full domain compromise."
	findings[0].Remediation = "Enforce 25-char gMSA password."
	findings[0].CVSS = "9.3"
	findings[0].EvidenceIDs = []string{"ev-unlinked"}
	rep2 := core.EvaluateReportReadiness(eng, &draft, findings, evidence, cleanup)
	if !rep2.Ready || rep2.Score != 100 || rep2.ErrorCount != 0 || rep2.WarningCount != 0 {
		t.Fatalf("expected clean readiness score 100, got %+v", rep2)
	}
}
