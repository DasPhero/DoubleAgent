package main

import (
	"bytes"
	"context"
	"crypto/tls"
	"encoding/base64"
	"encoding/json"
	"image"
	"image/color"
	"image/png"
	"strings"
	"testing"

	"doubleagent/backend/core"
	"doubleagent/backend/remotedaemon"
	"doubleagent/backend/vault"
)

func makeReportingTestPNG() string {
	img := image.NewRGBA(image.Rect(0, 0, 24, 16))
	img.Set(0, 0, color.RGBA{0, 240, 255, 255})
	var buf bytes.Buffer
	_ = png.Encode(&buf, img)
	return base64.StdEncoding.EncodeToString(buf.Bytes())
}

func TestApp_ReportingSuiteAndRemoteDaemonParity_F18_F30_F49(t *testing.T) {
	remoteVault := vault.NewStore(vault.StoreOptions{FilePath: t.TempDir() + "/remote.vault"})
	if err := remoteVault.Initialize(context.Background(), "report-daemon-pass"); err != nil {
		t.Fatalf("remoteVault.Initialize: %v", err)
	}
	var daemonSrv *remotedaemon.DaemonServer
	remoteApp := NewAppWithDependencies(nil, nil, remoteVault, func(ctx context.Context, name string, data ...interface{}) {
		if daemonSrv != nil {
			daemonSrv.EmitEvent(ctx, name, data...)
		}
	})
	remoteApp.uiHost = &headlessUIHost{emit: remoteApp.emit}
	remoteApp.startup(context.Background())
	defer remoteApp.shutdown(context.Background())

	if err := remoteApp.SaveEngagement(core.Engagement{
		ID:        "eng-rep-1",
		Name:      "Orion Financial",
		Scope:     "10.50.0.0/24",
		Timeframe: "2026-12",
		IsActive:  true,
	}); err != nil {
		t.Fatalf("SaveEngagement: %v", err)
	}

	// Reject SVG screenshot locally
	if err := remoteApp.SaveEvidence(core.EvidenceItem{
		ID:              "ev-svg",
		EngagementID:    "eng-rep-1",
		Category:        "Web",
		Title:           "Bad SVG",
		Type:            core.EvidenceTypeImage,
		ImageDataBase64: base64.StdEncoding.EncodeToString([]byte(`<svg><script>alert(1)</script></svg>`)),
		ImageMimeType:   "image/svg+xml",
	}); err == nil {
		t.Fatalf("expected SVG screenshot save to fail")
	}

	tlsCfg, fp, err := remotedaemon.LoadOrGenerateTLSConfig("")
	if err != nil {
		t.Fatalf("LoadOrGenerateTLSConfig: %v", err)
	}
	token, err := remotedaemon.GenerateAuthToken()
	if err != nil {
		t.Fatalf("GenerateAuthToken: %v", err)
	}
	ln, err := tls.Listen("tcp", "127.0.0.1:0", tlsCfg)
	if err != nil {
		t.Fatalf("tls.Listen: %v", err)
	}
	defer ln.Close()

	daemonSrv = remotedaemon.NewDaemonServer(remotedaemon.ServerOptions{
		Target:      remoteApp,
		Blocklist:   remoteDaemonRPCBlocklist,
		AuthToken:   token,
		ListenAddr:  ln.Addr().String(),
		Fingerprint: fp,
		Version:     "0.1.0-test",
	})
	srvCtx, srvCancel := context.WithCancel(context.Background())
	defer srvCancel()
	go func() { _ = daemonSrv.ServeListener(srvCtx, ln, true) }()

	localApp := NewAppWithDependencies(nil, nil, vault.NewStore(vault.StoreOptions{
		FilePath: t.TempDir() + "/local.vault",
	}), nil)
	localApp.startup(context.Background())
	defer localApp.shutdown(context.Background())

	if _, err := localApp.AttachRemoteDaemonTLS(core.RemoteDaemonTLSRequest{
		Address:     ln.Addr().String(),
		Token:       token,
		Fingerprint: fp,
		Label:       "Remote Reporting Node",
	}); err != nil {
		t.Fatalf("AttachRemoteDaemonTLS: %v", err)
	}

	callRPC := func(method string, args ...any) string {
		t.Helper()
		rawArgs, _ := json.Marshal(args)
		res, rpcErr := localApp.InvokeRemoteDaemonRPC(method, string(rawArgs))
		if rpcErr != nil {
			t.Fatalf("RPC %s failed: %v", method, rpcErr)
		}
		return res
	}

	// 1. Save combined code+command+PNG evidence (pinned to timeline), prose evidence, and 3rd evidence across 2 hosts
	pngB64 := makeReportingTestPNG()
	callRPC("SaveEvidence", core.EvidenceItem{
		ID:              "ev-png-1",
		EngagementID:    "eng-rep-1",
		HostID:          "host-a",
		Category:        "Web",
		Title:           "Admin Panel Exposed",
		Type:            core.EvidenceTypeText,
		Command:         "curl -s https://orion.local/admin",
		ContentFormat:   core.EvidenceContentFormatCode,
		CodeLanguage:    "bash",
		Content:         "HTTP/1.1 200 OK\nOrion Admin Console",
		Severity:        "medium",
		ImageDataBase64: "data:image/png;base64," + pngB64,
		ImageMimeType:   "image/png",
		Caption:         "Unauthenticated /admin dashboard",
		InReport:        true,
		PinToTimeline:   true,
	})
	callRPC("SaveEvidence", core.EvidenceItem{
		ID:            "ev-prose-2",
		EngagementID:  "eng-rep-1",
		HostID:        "host-b",
		Category:      "Web",
		Title:         "Business Context Note",
		Type:          core.EvidenceTypeText,
		ContentFormat: core.EvidenceContentFormatProse,
		Content:       "No MFA or session cookie was required from the internal subnet.",
		Severity:      "high",
		InReport:      true,
	})
	callRPC("SaveEvidence", core.EvidenceItem{
		ID:            "ev-extra-3",
		EngagementID:  "eng-rep-1",
		HostID:        "host-b",
		Category:      "Web",
		Title:         "Follow-up Role Check",
		Type:          core.EvidenceTypeText,
		ContentFormat: core.EvidenceContentFormatCode,
		Content:       "role=superadmin",
		Severity:      "low",
		InReport:      true,
	})

	// Multi-evidence bundle promotion: preserves order, derives highest severity & multi-host AffectedHosts
	fRaw := callRPC("PromoteEvidencesToFinding", []string{"ev-png-1", "ev-prose-2"}, "")
	var promoted core.FindingItem
	if err := json.Unmarshal([]byte(fRaw), &promoted); err != nil || promoted.ID == "" {
		t.Fatalf("PromoteEvidencesToFinding failed: %s (err=%v)", fRaw, err)
	}
	if promoted.Severity != "high" || len(promoted.EvidenceIDs) != 2 || len(promoted.AffectedHosts) != 2 {
		t.Fatalf("unexpected multi-evidence finding: sev=%s evs=%v hosts=%v", promoted.Severity, promoted.EvidenceIDs, promoted.AffectedHosts)
	}

	// Attach a 3rd evidence item to the existing finding
	attRaw := callRPC("AttachEvidencesToFinding", promoted.ID, []string{"ev-extra-3"})
	var attached core.FindingItem
	if err := json.Unmarshal([]byte(attRaw), &attached); err != nil || len(attached.EvidenceIDs) != 3 {
		t.Fatalf("AttachEvidencesToFinding failed: %s (err=%v)", attRaw, err)
	}
	promoted = attached

	// 2. Verify auto-timeline recorded pinned evidence capture + finding creation
	tlRaw := callRPC("ListTimelineEntries", "eng-rep-1")
	var tl []core.TimelineEntry
	if err := json.Unmarshal([]byte(tlRaw), &tl); err != nil || len(tl) != 2 || !tl[0].Auto || !tl[1].Auto {
		t.Fatalf("expected 2 auto timeline entries (pinned evidence + finding), got %s", tlRaw)
	}

	// 3. Add open cleanup item -> readiness not ready
	clRaw := callRPC("SaveCleanupItem", core.CleanupItem{
		ID:           "cl-1",
		EngagementID: "eng-rep-1",
		Category:     "file",
		Location:     "/tmp/shell.php",
		Description:  "PoC upload",
		Status:       "open",
	})
	var cl core.CleanupItem
	if err := json.Unmarshal([]byte(clRaw), &cl); err != nil || cl.Status != "open" {
		t.Fatalf("SaveCleanupItem failed: %s", clRaw)
	}

	// 4. Auto-draft report narrative + readiness check
	draftRaw := callRPC("AutoDraftReportNarrative", "eng-rep-1", "")
	var draft core.ReportDraft
	if err := json.Unmarshal([]byte(draftRaw), &draft); err != nil || !strings.Contains(draft.ExecutiveSummary, "Orion Financial") {
		t.Fatalf("AutoDraftReportNarrative failed: %s", draftRaw)
	}
	rdRaw := callRPC("EvaluateReportReadiness", "eng-rep-1")
	var rd core.ReportReadinessReport
	if err := json.Unmarshal([]byte(rdRaw), &rd); err != nil || rd.Ready || rd.OpenCleanup != 1 {
		t.Fatalf("expected readiness blocked by open cleanup, got %s", rdRaw)
	}

	// 5. Revert cleanup & confirm finding -> ready!
	cl.Status = "reverted"
	callRPC("SaveCleanupItem", cl)
	promoted.Status = core.FindingStatusConfirmed
	promoted.Impact = "Unauthorized admin access."
	promoted.Remediation = "Enforce SSO + RBAC."
	promoted.CVSS = "9.3"
	promoted.CVSSVersion = "4.0"
	promoted.CWE = "CWE-306"
	callRPC("SaveFinding", promoted)

	rdRaw2 := callRPC("EvaluateReportReadiness", "eng-rep-1")
	var rd2 core.ReportReadinessReport
	if err := json.Unmarshal([]byte(rdRaw2), &rd2); err != nil || !rd2.Ready || rd2.Score != 100 {
		t.Fatalf("expected readiness 100/ready, got %s", rdRaw2)
	}

	// 6. Export HTML report via RPC — draft auto-loaded + PNG embedded + timeline & cleanup included
	repRaw := callRPC("GenerateEvidenceReport", core.ReportExportRequest{
		EngagementID:         "eng-rep-1",
		Format:               core.ReportFormatHTML,
		IncludeTimeline:      true,
		IncludeCleanupLedger: true,
	})
	var repRes core.ReportExportResult
	if err := json.Unmarshal([]byte(repRaw), &repRes); err != nil {
		t.Fatalf("unmarshal report result: %v", err)
	}
	checks := []struct {
		name string
		want string
	}{
		{"png data URI", "data:image/png;base64," + pngB64},
		{"command bar", `curl -s https://orion.local/admin`},
		{"code lang pill", `<span class="evidence-lang">BASH</span>`},
		{"prose block", `<div class="evidence-prose">No MFA or session cookie was required from the internal subnet.</div>`},
		{"CWE-306", "CWE-306"},
		{"cleanup location", "/tmp/shell.php"},
		{"engagement/draft name", "Orion Financial"},
	}
	var missing []string
	for _, c := range checks {
		if !strings.Contains(repRes.Content, c.want) {
			missing = append(missing, c.name)
		}
	}
	if len(missing) > 0 {
		excerpt := repRes.Content
		if len(excerpt) > 1200 {
			excerpt = excerpt[:1200]
		}
		t.Fatalf("remote HTML report missing %v (len=%d, findings=%d, evidence=%d); excerpt:\n%s", missing, len(repRes.Content), repRes.FindingsCount, repRes.EvidenceCount, excerpt)
	}

	// 7. CVSS v4.0 RPC sanity check
	cvssRaw := callRPC("CalculateCVSSv40", core.CvssV40Input{
		AV: "N", AC: "L", AT: "N", PR: "N", UI: "N",
		VC: "H", VI: "H", VA: "H", SC: "N", SI: "N", SA: "N",
	})
	var cvssRes core.CvssScoreResult
	if err := json.Unmarshal([]byte(cvssRaw), &cvssRes); err != nil || cvssRes.Score != 9.3 {
		t.Fatalf("expected CVSS v4.0 score 9.3 via RPC, got %s", cvssRaw)
	}

	// 8. SaveReportDraft validates branding logo (rejects SVG) and sanitizes hex colors over RPC
	if _, err := remoteApp.SaveReportDraft(core.ReportDraft{
		ID:           "draft-svg-bad",
		EngagementID: "eng-rep-1",
		LogoBase64:   base64.StdEncoding.EncodeToString([]byte("<svg xmlns='http://www.w3.org/2000/svg'></svg>")),
		LogoMimeType: "image/svg+xml",
	}); err == nil {
		t.Fatalf("expected SaveReportDraft to reject SVG logo")
	}
	savedBrand, err := remoteApp.SaveReportDraft(core.ReportDraft{
		EngagementID:      "eng-rep-1",
		LogoBase64:        pngB64,
		LogoMimeType:      "image/png",
		BrandPrimaryColor: "#112233",
		BrandAccentColor:  "#cc3344",
	})
	if err != nil {
		t.Fatalf("SaveReportDraft with branding failed: %v", err)
	}
	if savedBrand.BrandPrimaryColor != "#112233" || savedBrand.BrandAccentColor != "#CC3344" || savedBrand.LogoMimeType != "image/png" {
		t.Fatalf("unexpected sanitized brand draft: %+v", savedBrand)
	}
}
