package vault

import (
	"context"
	"path/filepath"
	"testing"

	"doubleagent/backend/core"
)

func TestVault_CustomWordlistsCRUDExportImportAndMerge_F51(t *testing.T) {
	store := NewStore(StoreOptions{
		FilePath: filepath.Join(t.TempDir(), "test.vault"),
	})
	if err := store.Initialize(context.Background(), "correct-horse-battery-staple"); err != nil {
		t.Fatalf("Initialize failed: %v", err)
	}

	if err := store.SaveEngagement(core.Engagement{ID: "eng-a", Name: "Alpha Corp"}); err != nil {
		t.Fatalf("SaveEngagement A failed: %v", err)
	}
	if err := store.SaveEngagement(core.Engagement{ID: "eng-b", Name: "Beta Corp"}); err != nil {
		t.Fatalf("SaveEngagement B failed: %v", err)
	}

	// Save engagement-scoped, other-engagement, and global wordlists
	savedEng, err := store.SaveCustomWordlist(core.WebReconWordlistRecord{
		EngagementID: "eng-a",
		Name:         "Alpha Internal Paths",
		Category:     "subdir",
		Source:       "spider",
		Words:        []string{"# crawled", "portal", "internal-api", "portal"},
	})
	if err != nil {
		t.Fatalf("SaveCustomWordlist eng-a failed: %v", err)
	}
	if savedEng.ID == "" || savedEng.Source != "spider" || len(savedEng.Words) != 2 {
		t.Fatalf("unexpected saved record: %#v", savedEng)
	}

	if _, err := store.SaveCustomWordlist(core.WebReconWordlistRecord{
		ID:           "wl-global-1",
		Name:         "Global API Words",
		Category:     "params",
		Words:        []string{"debug", "trace"},
	}); err != nil {
		t.Fatalf("SaveCustomWordlist global failed: %v", err)
	}

	if _, err := store.SaveCustomWordlist(core.WebReconWordlistRecord{
		ID:           "wl-beta-1",
		EngagementID: "eng-b",
		Name:         "Beta Only",
		Words:        []string{"beta-secret"},
	}); err != nil {
		t.Fatalf("SaveCustomWordlist eng-b failed: %v", err)
	}

	// List scoped to eng-a must return eng-a first, then global, and exclude eng-b
	listed, err := store.ListCustomWordlists("eng-a")
	if err != nil {
		t.Fatalf("ListCustomWordlists failed: %v", err)
	}
	if len(listed) != 2 || listed[0].ID != savedEng.ID || listed[1].ID != "wl-global-1" {
		t.Fatalf("unexpected scoped list for eng-a: %#v", listed)
	}

	// Update existing record
	savedEng.Words = append(savedEng.Words, "v2")
	updated, err := store.SaveCustomWordlist(savedEng)
	if err != nil || len(updated.Words) != 3 {
		t.Fatalf("update failed: err=%v updated=%#v", err, updated)
	}

	// .daeng Export + Import round-trip
	pkgBytes, err := store.ExportEngagementPackage("eng-a", "pkg-pass-123")
	if err != nil {
		t.Fatalf("ExportEngagementPackage failed: %v", err)
	}

	store2 := NewStore(StoreOptions{
		FilePath: filepath.Join(t.TempDir(), "test2.vault"),
	})
	if err := store2.Initialize(context.Background(), "other-passphrase-456"); err != nil {
		t.Fatalf("Initialize store2 failed: %v", err)
	}
	importedPkg, err := store2.ImportEngagementPackage(pkgBytes, "pkg-pass-123")
	if err != nil {
		t.Fatalf("ImportEngagementPackage failed: %v", err)
	}
	if len(importedPkg.CustomWordlists) != 1 || importedPkg.CustomWordlists[0].ID != savedEng.ID {
		t.Fatalf("expected 1 exported custom wordlist in .daeng, got %#v", importedPkg.CustomWordlists)
	}
	reloaded, err := store2.ListCustomWordlists("eng-a")
	if err != nil || len(reloaded) != 1 || len(reloaded[0].Words) != 3 {
		t.Fatalf("expected imported custom wordlist in store2, err=%v got=%#v", err, reloaded)
	}

	// Cascade delete when engagement eng-a is removed
	if err := store.DeleteEngagement("eng-a"); err != nil {
		t.Fatalf("DeleteEngagement failed: %v", err)
	}
	afterDel, err := store.ListCustomWordlists("")
	if err != nil {
		t.Fatalf("ListCustomWordlists after delete failed: %v", err)
	}
	for _, wl := range afterDel {
		if wl.EngagementID == "eng-a" {
			t.Fatalf("expected eng-a wordlist to be cascade-deleted, found %#v", wl)
		}
	}

	// Delete global list directly
	if err := store.DeleteCustomWordlist("wl-global-1"); err != nil {
		t.Fatalf("DeleteCustomWordlist failed: %v", err)
	}
	afterGlobalDel, _ := store.ListCustomWordlists("")
	if len(afterGlobalDel) != 1 || afterGlobalDel[0].ID != "wl-beta-1" {
		t.Fatalf("expected only wl-beta-1 left, got %#v", afterGlobalDel)
	}

	// 3-way Vault merge & conflict resolution
	localPayload := core.VaultPayload{
		CustomWordlists: []core.WebReconWordlistRecord{
			{ID: "wl-merge-1", Name: "Shared", Words: []string{"a", "b"}},
			{ID: "wl-local-only", Name: "Local", Words: []string{"x"}},
		},
	}
	remotePayload := core.VaultPayload{
		CustomWordlists: []core.WebReconWordlistRecord{
			{ID: "wl-merge-1", Name: "Shared", Words: []string{"a", "c"}},
			{ID: "wl-remote-only", Name: "Remote", Words: []string{"y"}},
		},
	}
	merged, report := MergeVaultPayloads(localPayload, remotePayload)
	if len(merged.CustomWordlists) != 3 {
		t.Fatalf("expected 3 merged wordlists, got %#v", merged.CustomWordlists)
	}
	if !report.HasConflicts || len(report.Conflicts) != 1 || report.Conflicts[0].Type != "custom_wordlist" {
		t.Fatalf("expected 1 custom_wordlist conflict, got %#v", report)
	}
}
