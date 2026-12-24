package vault

import (
	"bytes"
	"context"
	"encoding/base64"
	"image"
	"image/color"
	"image/png"
	"path/filepath"
	"testing"
	"time"

	"doubleagent/backend/core"
)

func makeTinyPNGBase64() string {
	img := image.NewRGBA(image.Rect(0, 0, 12, 8))
	img.Set(0, 0, color.RGBA{255, 0, 60, 255})
	var buf bytes.Buffer
	_ = png.Encode(&buf, img)
	return base64.StdEncoding.EncodeToString(buf.Bytes())
}

func TestVault_ReportingDraftTimelineCleanupImageAndMerge_F18_F30(t *testing.T) {
	ctx := context.Background()
	s1 := NewStore(StoreOptions{FilePath: filepath.Join(t.TempDir(), "v1.vault")})
	if err := s1.Initialize(ctx, "StrongPass#12345"); err != nil {
		t.Fatalf("init v1: %v", err)
	}

	now := time.Date(2026, 12, 23, 2, 0, 0, 0, time.UTC)
	pngB64 := makeTinyPNGBase64()

	p := core.VaultPayload{
		Engagements: []core.Engagement{
			{ID: "eng-1", Name: "ACME Audit", Scope: "10.10.0.0/24", IsActive: true, CreatedAt: now, UpdatedAt: now},
		},
		Hosts: []core.HostRecord{
			{ID: "h-1", EngagementID: "eng-1", Label: "APP01", Address: "10.10.0.10", Port: 22},
		},
		Evidence: []core.EvidenceItem{
			{
				ID:              "ev-img-1",
				EngagementID:    "eng-1",
				HostID:          "h-1",
				Category:        "Web",
				Title:           "RCE Proof Screenshot",
				Type:            core.EvidenceTypeImage,
				ImageDataBase64: pngB64,
				ImageMimeType:   "image/png",
				ImageWidth:      12,
				ImageHeight:     8,
				Caption:         "whoami output",
				InReport:        true,
				CapturedAt:      now,
			},
		},
		ReportDrafts: []core.ReportDraft{
			{
				ID:                   "draft-eng-1",
				EngagementID:         "eng-1",
				OverallRiskRating:    "HIGH",
				ExecutiveSummary:     "Executive summary text.",
				IncludeTimeline:      true,
				IncludeCleanupLedger: true,
				UpdatedAt:            now,
			},
		},
		TimelineEntries: []core.TimelineEntry{
			{ID: "tl-1", EngagementID: "eng-1", Timestamp: now, Kind: "access", Title: "Initial shell on APP01", HostID: "h-1"},
		},
		CleanupItems: []core.CleanupItem{
			{ID: "cl-1", EngagementID: "eng-1", HostID: "h-1", Category: "file", Location: "/tmp/pwn", Description: "Test script", Status: "open", CreatedAt: now},
		},
	}
	if err := s1.SavePayload(ctx, p); err != nil {
		t.Fatalf("save v1 payload: %v", err)
	}

	// Encrypted .daeng export -> import into fresh vault
	pkgBytes, err := s1.ExportEngagementPackage("eng-1", "BundlePass#999")
	if err != nil {
		t.Fatalf("export daeng: %v", err)
	}
	s2 := NewStore(StoreOptions{FilePath: filepath.Join(t.TempDir(), "v2.vault")})
	if err := s2.Initialize(ctx, "OtherPass#12345"); err != nil {
		t.Fatalf("init v2: %v", err)
	}
	if _, err := s2.ImportEngagementPackage(pkgBytes, "BundlePass#999"); err != nil {
		t.Fatalf("import daeng: %v", err)
	}
	got2, err := s2.GetPayload()
	if err != nil {
		t.Fatalf("get v2 payload: %v", err)
	}
	if len(got2.ReportDrafts) != 1 || len(got2.TimelineEntries) != 1 || len(got2.CleanupItems) != 1 {
		t.Fatalf("missing reporting entities after daeng import: drafts=%d tl=%d cl=%d", len(got2.ReportDrafts), len(got2.TimelineEntries), len(got2.CleanupItems))
	}
	if len(got2.Evidence) != 1 || got2.Evidence[0].ImageDataBase64 != pngB64 || got2.Evidence[0].ImageMimeType != "image/png" {
		t.Fatalf("image evidence did not round-trip intact through .daeng")
	}

	// 3-way merge picks up remote additions and flags conflicts on CleanupItems
	remote := got2
	remote.TimelineEntries = append(remote.TimelineEntries, core.TimelineEntry{
		ID: "tl-remote", EngagementID: "eng-1", Timestamp: now.Add(time.Minute), Kind: "cleanup", Title: "Remote event",
	})
	remote.CleanupItems[0].Status = "reverted"
	merged, rep := MergeVaultPayloads(p, remote)
	if rep.AutoMerged != 1 || !rep.HasConflicts {
		t.Fatalf("expected 1 automerged timeline + 1 cleanup conflict, got %+v", rep)
	}
	resolved := ResolveVaultConflicts(merged, remote, map[string]core.VaultConflictResolution{"cl-1": core.ResolutionKeepRemote})
	if len(resolved.TimelineEntries) != 2 || resolved.CleanupItems[0].Status != "reverted" {
		t.Fatalf("unexpected conflict resolution result: tl=%d status=%s", len(resolved.TimelineEntries), resolved.CleanupItems[0].Status)
	}

	// Cascade delete removes draft, timeline, cleanup, evidence, and findings
	if err := s2.DeleteEngagement("eng-1"); err != nil {
		t.Fatalf("delete engagement: %v", err)
	}
	afterDel, _ := s2.GetPayload()
	if len(afterDel.ReportDrafts) != 0 || len(afterDel.TimelineEntries) != 0 || len(afterDel.CleanupItems) != 0 ||
		len(afterDel.Evidence) != 0 || len(afterDel.Findings) != 0 {
		t.Fatalf("expected cascade delete to remove reporting records: drafts=%d tl=%d cl=%d ev=%d find=%d",
			len(afterDel.ReportDrafts), len(afterDel.TimelineEntries), len(afterDel.CleanupItems),
			len(afterDel.Evidence), len(afterDel.Findings))
	}
}
