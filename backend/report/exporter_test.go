package report_test

import (
	"archive/zip"
	"bytes"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/xml"
	"image"
	"image/color"
	"image/png"
	"io"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"doubleagent/backend/core"
	"doubleagent/backend/report"
)

func buildF30TestPayload(includeXSS bool) core.VaultPayload {
	t1 := time.Date(2026, 11, 15, 10, 0, 0, 0, time.UTC)
	t2 := time.Date(2026, 11, 15, 12, 30, 0, 0, time.UTC)

	title := "Kerberoastable Domain Admin SPN"
	desc := "Service account has weak RC4 password."
	if includeXSS {
		title = `XSS Test <script>alert(1)</script>`
		desc = `<img src=x onerror="alert('xss')">`
	}

	return core.VaultPayload{
		Engagements: []core.Engagement{
			{ID: "eng-1", Name: "ACME Red Team", Scope: "10.10.0.0/16", Timeframe: "2026-11"},
		},
		Hosts: []core.HostRecord{
			{ID: "h-dc", Label: "DC01", Address: "10.10.20.10", Tags: []string{"ad", "dc"}},
			{ID: "h-web", Label: "WEB01", Address: "10.10.20.50", Tags: []string{"web"}},
		},
		Findings: []core.FindingItem{
			{
				ID:           "f-low",
				EngagementID: "eng-1",
				HostID:       "h-web",
				Title:        "Verbose Server Header",
				Category:     "Web",
				Severity:     "low",
				Status:       core.FindingStatusConfirmed,
				Description:  "Nginx banner exposed.",
				CreatedAt:    t1,
				UpdatedAt:    t1,
			},
			{
				ID:           "f-crit",
				EngagementID: "eng-1",
				HostID:       "h-dc",
				Title:        title,
				Category:     "Active Directory",
				Severity:     "critical",
				Status:       core.FindingStatusConfirmed,
				CVSS:         "9.1",
				MitreAttack:  "T1558.003",
				Description:  desc,
				EvidenceIDs:  []string{"ev-rep", "ev-int"},
				NoteIDs:      []string{"n-1"},
				CreatedAt:    t1,
				UpdatedAt:    t2,
			},
		},
		Evidence: []core.EvidenceItem{
			{
				ID:           "ev-rep",
				EngagementID: "eng-1",
				FindingID:    "f-crit",
				HostID:       "h-dc",
				Category:     "Active Directory",
				Title:        "GetUserSPNs Proof",
				Type:         core.EvidenceTypeText,
				Content:      "$krb5tgs$23$*svc_sql*",
				Source:       "impacket",
				CapturedAt:   t2,
				InReport:     true,
			},
			{
				ID:           "ev-int",
				EngagementID: "eng-1",
				FindingID:    "f-crit",
				HostID:       "h-dc",
				Category:     "Credentials",
				Title:        "Raw Internal Scratchpad Dump",
				Type:         core.EvidenceTypeText,
				Content:      "internal secret dump",
				Source:       "manual",
				CapturedAt:   t2,
				InReport:     false,
			},
			{
				ID:           "ev-tbl",
				EngagementID: "eng-1",
				HostID:       "h-web",
				Category:     "Open Ports/Services",
				Title:        "Exposed Admin Endpoints",
				Type:         core.EvidenceTypeTable,
				Content:      `{"headers":["Path","Code"],"rows":[["/admin","200"]]}`,
				Source:       "ffuf",
				CapturedAt:   t1,
				InReport:     true,
			},
		},
		PortFindings: []core.PortFinding{
			{ID: "pf-80", HostID: "h-web", EngagementID: "eng-1", Port: 80, Protocol: "tcp", Service: "http", State: "open", Source: "nmap", CreatedAt: t1},
			{ID: "pf-88", HostID: "h-dc", EngagementID: "eng-1", Port: 88, Protocol: "tcp", Service: "kerberos", State: "open", Source: "nmap", CreatedAt: t1},
		},
		Notes: []core.NotePage{
			{ID: "n-1", HostID: "h-dc", Title: "AD Killchain", Body: "Kerberoast -> DA", UpdatedAt: t2},
		},
	}
}

func TestExporter_MarkdownAndHTMLPerHostReproducibility_F30(t *testing.T) {
	payload := buildF30TestPayload(true)
	req := core.ReportExportRequest{
		EngagementID:            "eng-1",
		Format:                  core.ReportFormatMarkdown,
		IncludePortFindings:     true,
		IncludeUnlinkedEvidence: true,
		IncludeLinkedNotes:      true,
	}

	md1, err := report.CompileAndExport(req, payload)
	if err != nil {
		t.Fatalf("CompileAndExport markdown 1 failed: %v", err)
	}
	md2, err := report.CompileAndExport(req, payload)
	if err != nil {
		t.Fatalf("CompileAndExport markdown 2 failed: %v", err)
	}
	if md1.ContentSHA256 == "" || md1.ContentSHA256 != md2.ContentSHA256 || md1.Content != md2.Content {
		t.Fatalf("expected byte-for-byte reproducible markdown export: sha1=%s sha2=%s", md1.ContentSHA256, md2.ContentSHA256)
	}
	if md1.HostCount != 2 || md1.FindingsCount != 2 || md1.InternalExcluded != 1 {
		t.Fatalf("unexpected counts: hosts=%d findings=%d internalExcluded=%d", md1.HostCount, md1.FindingsCount, md1.InternalExcluded)
	}
	for _, want := range []string{
		"DC01",
		"WEB01",
		"GetUserSPNs Proof",
		"impacket",
		"2026-11-15T12:30:00Z",
		"| Path | Code |",
		"| /admin | 200 |",
		"AD Killchain",
	} {
		if !strings.Contains(md1.Content, want) {
			t.Fatalf("markdown export missing %q", want)
		}
	}
	if strings.Contains(md1.Content, "Raw Internal Scratchpad Dump") {
		t.Fatalf("internal evidence (inReport=false) leaked into default markdown export")
	}

	htmlReq := req
	htmlReq.Format = core.ReportFormatHTML
	html1, err := report.CompileAndExport(htmlReq, payload)
	if err != nil {
		t.Fatalf("CompileAndExport html 1 failed: %v", err)
	}
	html2, err := report.CompileAndExport(htmlReq, payload)
	if err != nil {
		t.Fatalf("CompileAndExport html 2 failed: %v", err)
	}
	if html1.ContentSHA256 == "" || html1.ContentSHA256 != html2.ContentSHA256 || html1.Content != html2.Content {
		t.Fatalf("expected byte-for-byte reproducible html export: sha1=%s sha2=%s", html1.ContentSHA256, html2.ContentSHA256)
	}
	if strings.Contains(html1.Content, "<script>alert(1)</script>") {
		t.Fatalf("raw unescaped <script> tag present in HTML output")
	}
	if !strings.Contains(html1.Content, "&lt;script&gt;alert(1)&lt;/script&gt;") {
		t.Fatalf("expected escaped script payload in HTML output")
	}
	if !strings.Contains(html1.Content, "<!DOCTYPE html>") || !strings.Contains(html1.Content, "GetUserSPNs Proof") {
		t.Fatalf("HTML export missing document structure or evidence")
	}
}

func TestExporter_SplitByHostAndFileExport_F30(t *testing.T) {
	payload := buildF30TestPayload(false)
	outDir := t.TempDir()

	batchReq := core.ReportExportRequest{
		EngagementID:            "eng-1",
		Format:                  core.ReportFormatHTML,
		SplitByHost:             true,
		IncludePortFindings:     true,
		IncludeUnlinkedEvidence: true,
		OutputDir:               outDir,
	}
	res, err := report.CompileAndExport(batchReq, payload)
	if err != nil {
		t.Fatalf("SplitByHost export failed: %v", err)
	}
	if len(res.WrittenFiles) != 3 {
		t.Fatalf("expected 2 per-host files + manifest.sha256 written, got %d (%+v)", len(res.WrittenFiles), res.WrittenFiles)
	}
	htmlFiles := 0
	for _, wf := range res.WrittenFiles {
		raw, err := os.ReadFile(wf.FilePath)
		if err != nil {
			t.Fatalf("read written host file %s: %v", wf.FilePath, err)
		}
		sum := sha256.Sum256(raw)
		if hex.EncodeToString(sum[:]) != wf.SHA256 {
			t.Fatalf("checksum mismatch for %s", wf.FilePath)
		}
		if wf.FileName != "manifest.sha256" {
			htmlFiles++
			if !strings.HasSuffix(wf.FileName, ".html") {
				t.Fatalf("expected .html suffix for %s", wf.FileName)
			}
		}
	}
	if htmlFiles != 2 {
		t.Fatalf("expected 2 host HTML files, got %d", htmlFiles)
	}
	manifestBytes, err := os.ReadFile(filepath.Join(outDir, "manifest.sha256"))
	if err != nil {
		t.Fatalf("expected manifest.sha256 in batch export dir: %v", err)
	}
	if !strings.Contains(string(manifestBytes), res.WrittenFiles[0].SHA256) {
		t.Fatalf("manifest.sha256 missing file hash")
	}

	singlePath := filepath.Join(t.TempDir(), "single-dc01.md")
	singleRes, err := report.ExportToFile(core.ReportExportRequest{
		EngagementID:        "eng-1",
		HostID:              "h-dc",
		Format:              core.ReportFormatMarkdown,
		IncludePortFindings: true,
	}, payload, singlePath)
	if err != nil {
		t.Fatalf("ExportToFile single host failed: %v", err)
	}
	diskBytes, err := os.ReadFile(singlePath)
	if err != nil {
		t.Fatalf("read single export file: %v", err)
	}
	diskSum := sha256.Sum256(diskBytes)
	if hex.EncodeToString(diskSum[:]) != singleRes.ContentSHA256 {
		t.Fatalf("single file SHA-256 mismatch")
	}
	if strings.Contains(string(diskBytes), "WEB01") {
		t.Fatalf("single-host filtered export unexpectedly included WEB01")
	}
}

func TestExporter_DocxScaffoldReproducibilityAndXML_F30(t *testing.T) {
	payload := buildF30TestPayload(true)
	req := core.ReportExportRequest{
		EngagementID:            "eng-1",
		Format:                  core.ReportFormatDOCX,
		IncludePortFindings:     true,
		IncludeUnlinkedEvidence: true,
		IncludeLinkedNotes:      true,
	}

	d1, err := report.CompileAndExport(req, payload)
	if err != nil {
		t.Fatalf("CompileAndExport docx 1 failed: %v", err)
	}
	d2, err := report.CompileAndExport(req, payload)
	if err != nil {
		t.Fatalf("CompileAndExport docx 2 failed: %v", err)
	}
	if d1.ContentSHA256 == "" || d1.ContentSHA256 != d2.ContentSHA256 || d1.ContentBase64 != d2.ContentBase64 {
		t.Fatalf("expected deterministic byte-for-byte reproducible docx export: sha1=%s sha2=%s", d1.ContentSHA256, d2.ContentSHA256)
	}

	rawZip, err := base64.StdEncoding.DecodeString(d1.ContentBase64)
	if err != nil {
		t.Fatalf("decode ContentBase64 failed: %v", err)
	}
	zr, err := zip.NewReader(bytes.NewReader(rawZip), int64(len(rawZip)))
	if err != nil {
		t.Fatalf("invalid OOXML zip container: %v", err)
	}

	var docXML string
	for _, f := range zr.File {
		if f.Name == "word/document.xml" {
			rc, oErr := f.Open()
			if oErr != nil {
				t.Fatalf("open word/document.xml: %v", oErr)
			}
			b, rErr := io.ReadAll(rc)
			_ = rc.Close()
			if rErr != nil {
				t.Fatalf("read word/document.xml: %v", rErr)
			}
			docXML = string(b)
		}
	}
	if docXML == "" {
		t.Fatal("missing word/document.xml in generated .docx package")
	}

	// Verify XML well-formedness strictly with encoding/xml decoder
	dec := xml.NewDecoder(strings.NewReader(docXML))
	for {
		if _, err := dec.Token(); err != nil {
			if err == io.EOF {
				break
			}
			t.Fatalf("malformed XML in word/document.xml: %v", err)
		}
	}

	for _, want := range []string{
		"1. Executive Summary",
		"2. Assessment Scope",
		"3. Attack Path",
		"4. Detailed Technical Findings",
		"5. Appendix A",
		"6. Appendix B",
		"[AUTHOR NOTE",
		"DC01",
		"GetUserSPNs Proof",
		"&lt;script&gt;alert(1)&lt;/script&gt;",
	} {
		if !strings.Contains(docXML, want) {
			t.Fatalf("word/document.xml missing expected section/content %q", want)
		}
	}

	outPath := filepath.Join(t.TempDir(), "customer-report.docx")
	if _, err := report.ExportToFile(req, payload, outPath); err != nil {
		t.Fatalf("ExportToFile .docx failed: %v", err)
	}
	diskBytes, err := os.ReadFile(outPath)
	if err != nil {
		t.Fatalf("read written .docx file: %v", err)
	}
	if !bytes.Equal(diskBytes, rawZip) {
		t.Fatalf("written .docx bytes on disk differed from compiled Base64 artifact")
	}
}

func TestF30ReportTemplatePopulatesMarkdownHTMLAndDOCX(t *testing.T) {
	payload := buildF30TestPayload(false)
	tpl := core.DefaultReportTemplates()[1] // tpl-rep-ad
	tpl.Author = "Jane Operator (DoubleAgent Red Team)"
	tpl.Classification = "STRICTLY CONFIDENTIAL - ACME CORP"
	tpl.ExecutiveSummaryIntro = "Domain takeover confirmed via Kerberoasting and weak service ACLs."
	tpl.MethodologyText = "Assumed-breach Active Directory audit using BloodHound and Impacket."
	tpl.ScopeNotes = "Internal AD forest corp.acme.local (DC01 and member servers)."
	tpl.AttackPathTemplate = "Unprivileged user to Kerberoast svc_sql to DA compromise."
	tpl.LimitationsText = "Legacy mainframe segment excluded by written ROE."
	tpl.ConclusionText = "Rotate krbtgt twice and migrate SQL SPNs to gMSA accounts."

	for _, format := range []string{"markdown", "html"} {
		res, err := report.CompileAndExport(core.ReportExportRequest{
			EngagementID:   "eng-1",
			Format:         format,
			ReportTemplate: &tpl,
		}, payload)
		if err != nil {
			t.Fatalf("CompileAndExport(%s) failed: %v", format, err)
		}
		for _, want := range []string{
			tpl.TitlePrefix,
			tpl.Author,
			tpl.Classification,
			tpl.ExecutiveSummaryIntro,
			tpl.MethodologyText,
			tpl.ScopeNotes,
			tpl.AttackPathTemplate,
			tpl.LimitationsText,
			tpl.ConclusionText,
		} {
			if !strings.Contains(res.Content, want) {
				t.Fatalf("%s export missing template content %q", format, want)
			}
		}
	}

	docxRes, err := report.CompileAndExport(core.ReportExportRequest{
		EngagementID:   "eng-1",
		Format:         "docx",
		ReportTemplate: &tpl,
	}, payload)
	if err != nil {
		t.Fatalf("CompileAndExport(docx) failed: %v", err)
	}
	rawZip, err := base64.StdEncoding.DecodeString(docxRes.ContentBase64)
	if err != nil {
		t.Fatalf("decode base64 docx: %v", err)
	}
	zr, err := zip.NewReader(bytes.NewReader(rawZip), int64(len(rawZip)))
	if err != nil {
		t.Fatalf("open docx zip: %v", err)
	}
	var docXML string
	for _, f := range zr.File {
		if f.Name == "word/document.xml" {
			rc, _ := f.Open()
			b, _ := io.ReadAll(rc)
			_ = rc.Close()
			docXML = string(b)
		}
	}
	for _, want := range []string{
		strings.ToUpper(tpl.TitlePrefix),
		tpl.Author,
		tpl.Classification,
		tpl.ExecutiveSummaryIntro,
		tpl.MethodologyText,
		tpl.ScopeNotes,
		tpl.AttackPathTemplate,
		tpl.LimitationsText,
		tpl.ConclusionText,
	} {
		if !strings.Contains(docXML, want) {
			t.Fatalf("docx word/document.xml missing template text %q", want)
		}
	}
	if strings.Contains(docXML, "[AUTHOR NOTE - REPLACE BEFORE PDF EXPORT]") || strings.Contains(docXML, "[AUTHOR NOTE: Insert Assessor Name") {
		t.Fatalf("docx should replace report-level [AUTHOR NOTE placeholders when ReportTemplate is supplied")
	}
}

func TestExporter_ScreenshotsDraftCvss4TimelineCleanup_F18_F30(t *testing.T) {
	img := image.NewRGBA(image.Rect(0, 0, 64, 32))
	img.Set(1, 1, color.RGBA{0, 240, 255, 255})
	var pngBuf bytes.Buffer
	if err := png.Encode(&pngBuf, img); err != nil {
		t.Fatalf("encode png: %v", err)
	}
	pngBytes := pngBuf.Bytes()
	pngB64 := base64.StdEncoding.EncodeToString(pngBytes)

	payload := buildF30TestPayload(false)
	now := time.Date(2026, 12, 23, 3, 0, 0, 0, time.UTC)

	// Upgrade finding with CVSS v4.0, CWE, Verification, References
	payload.Findings[1].CWE = "CWE-522"
	payload.Findings[1].CVSS = "9.3"
	payload.Findings[1].CVSSVersion = "4.0"
	payload.Findings[1].CVSSVector = "CVSS:4.0/AV:N/AC:L/AT:N/PR:N/UI:N/VC:H/VI:H/VA:H/SC:N/SI:N/SA:N"
	payload.Findings[1].RemediationVerify = "Get-ADUser -Filter {ServicePrincipalName -ne '$null'}"
	payload.Findings[1].RemediationEffort = "low"
	payload.Findings[1].References = []string{"https://attack.mitre.org/techniques/T1558/003/"}

	// Add screenshot evidence + malicious SVG attempt
	payload.Evidence = append(payload.Evidence, core.EvidenceItem{
		ID:              "ev-shot-1",
		EngagementID:    "eng-1",
		FindingID:       "f-crit",
		HostID:          "h-dc",
		Category:        "Active Directory",
		Title:           "SPN Ticket Capture",
		Type:            core.EvidenceTypeImage,
		ImageDataBase64: pngB64,
		ImageMimeType:   "image/png",
		ImageWidth:      64,
		ImageHeight:     32,
		Caption:         "Kerberoast ticket proof on DC01",
		Source:          "screenshot_paste",
		CapturedAt:      now,
		InReport:        true,
	})
	payload.Findings[1].EvidenceIDs = append(payload.Findings[1].EvidenceIDs, "ev-shot-1")

	payload.Evidence = append(payload.Evidence, core.EvidenceItem{
		ID:              "ev-bad-svg",
		EngagementID:    "eng-1",
		FindingID:       "f-crit",
		HostID:          "h-dc",
		Category:        "Web",
		Title:           "Bad SVG",
		Type:            core.EvidenceTypeImage,
		ImageDataBase64: base64.StdEncoding.EncodeToString([]byte(`<svg onload="alert(1)"></svg>`)),
		ImageMimeType:   "image/svg+xml",
		InReport:        true,
		CapturedAt:      now,
	})

	draft := core.ReportDraft{
		ID:                   "draft-eng-1",
		EngagementID:         "eng-1",
		Title:                "Custom Client Security Deliverable",
		ClientName:           "ACME Global",
		Author:               "Lead Assessor",
		AssessmentType:       "assumed-breach",
		OverallRiskRating:    "CRITICAL",
		ExecutiveSummary:     "Plain language executive summary.",
		BusinessImpact:       "Full domain credential exposure risk.",
		ScopeNotes:           "10.10.0.0/16 internal AD",
		OutOfScopeNotes:      "10.10.99.0/24 mainframe",
		ConclusionText:       "Prioritize gMSA migration immediately.",
		IncludeTimeline:      true,
		IncludeCleanupLedger: true,
		UpdatedAt:            now,
	}
	payload.TimelineEntries = []core.TimelineEntry{
		{ID: "tl-1", EngagementID: "eng-1", Timestamp: now, Kind: "finding", Title: "Logged Kerberoasting", HostID: "h-dc"},
	}
	payload.CleanupItems = []core.CleanupItem{
		{ID: "cl-1", EngagementID: "eng-1", HostID: "h-dc", Category: "file", Location: "/tmp/k.kirbi", Description: "Ticket cache", RevertCommand: "rm -f /tmp/k.kirbi", Status: "reverted", CreatedAt: now, RevertedAt: now},
	}

	req := core.ReportExportRequest{
		EngagementID:            "eng-1",
		Format:                  core.ReportFormatDOCX,
		ReportDraft:             &draft,
		IncludePortFindings:     true,
		IncludeUnlinkedEvidence: true,
		IncludeTimeline:         true,
		IncludeCleanupLedger:    true,
	}

	// 1. DOCX embedding + determinism + valid XML
	d1, err := report.CompileAndExport(req, payload)
	if err != nil {
		t.Fatalf("docx export 1: %v", err)
	}
	d2, err := report.CompileAndExport(req, payload)
	if err != nil {
		t.Fatalf("docx export 2: %v", err)
	}
	if d1.ContentSHA256 != d2.ContentSHA256 {
		t.Fatalf("docx with embedded image not deterministic: %s vs %s", d1.ContentSHA256, d2.ContentSHA256)
	}
	rawZip, err := base64.StdEncoding.DecodeString(d1.ContentBase64)
	if err != nil {
		t.Fatalf("decode docx: %v", err)
	}
	zr, err := zip.NewReader(bytes.NewReader(rawZip), int64(len(rawZip)))
	if err != nil {
		t.Fatalf("zip reader: %v", err)
	}
	zipFiles := make(map[string][]byte)
	for _, zf := range zr.File {
		rc, _ := zf.Open()
		b, _ := io.ReadAll(rc)
		_ = rc.Close()
		zipFiles[zf.Name] = b
	}
	media, ok := zipFiles["word/media/image1.png"]
	if !ok || !bytes.Equal(media, pngBytes) {
		t.Fatalf("expected word/media/image1.png matching original PNG bytes")
	}
	for _, xmlPart := range []string{"[Content_Types].xml", "_rels/.rels", "word/_rels/document.xml.rels", "word/styles.xml", "word/document.xml"} {
		var tmp any
		if err := xml.Unmarshal(zipFiles[xmlPart], &tmp); err != nil {
			t.Fatalf("invalid XML in %s: %v", xmlPart, err)
		}
	}
	docXML := string(zipFiles["word/document.xml"])
	for _, want := range []string{
		"<w:drawing>", "CWE-522", "CVSS v4.0", "9.3", "Plain language executive summary.",
		"Kerberoast ticket proof on DC01", "Logged Kerberoasting", "/tmp/k.kirbi", "REVERTED",
		"10.10.99.0/24 mainframe",
	} {
		if !strings.Contains(docXML, want) {
			t.Fatalf("docx missing %q", want)
		}
	}

	// 2. HTML5 embedded PNG allowed, SVG rejected
	htmlReq := req
	htmlReq.Format = core.ReportFormatHTML
	htmlRes, err := report.CompileAndExport(htmlReq, payload)
	if err != nil {
		t.Fatalf("html export: %v", err)
	}
	if !strings.Contains(htmlRes.Content, "data:image/png;base64,"+pngB64) {
		t.Fatalf("html missing embedded PNG data URI")
	}
	if strings.Contains(htmlRes.Content, "image/svg+xml") || strings.Contains(htmlRes.Content, "<svg") {
		t.Fatalf("SVG image payload must never be emitted into HTML report")
	}
	if !strings.Contains(htmlRes.Content, "CWE-522") || !strings.Contains(htmlRes.Content, "CVSS v4.0") || !strings.Contains(htmlRes.Content, "Logged Kerberoasting") {
		t.Fatalf("html missing CWE/CVSS v4.0/timeline sections")
	}

	// 3. Markdown writes sibling assets/ PNG file
	mdDir := t.TempDir()
	mdReq := req
	mdReq.Format = core.ReportFormatMarkdown
	mdReq.OutputDir = mdDir
	mdRes, err := report.CompileAndExport(mdReq, payload)
	if err != nil {
		t.Fatalf("markdown export: %v", err)
	}
	if !strings.Contains(mdRes.Content, "![Kerberoast ticket proof on DC01](assets/ev-shot-1.png)") {
		t.Fatalf("markdown missing asset link:\n%s", mdRes.Content)
	}
	assetBytes, err := os.ReadFile(filepath.Join(mdDir, "assets", "ev-shot-1.png"))
	if err != nil || !bytes.Equal(assetBytes, pngBytes) {
		t.Fatalf("expected sibling assets/ev-shot-1.png matching PNG bytes, err=%v", err)
	}
	sum := sha256.Sum256(assetBytes)
	if !strings.Contains(mdRes.Content, hex.EncodeToString(sum[:])) {
		t.Fatalf("markdown missing raw screenshot SHA-256 provenance digest")
	}
}

func TestExporter_CommandCodeVsProseCombinedImageAndOrder_F18_F30(t *testing.T) {
	img := image.NewRGBA(image.Rect(0, 0, 32, 20))
	img.Set(2, 2, color.RGBA{255, 100, 0, 255})
	var pngBuf bytes.Buffer
	if err := png.Encode(&pngBuf, img); err != nil {
		t.Fatalf("encode png: %v", err)
	}
	pngBytes := pngBuf.Bytes()
	pngB64 := base64.StdEncoding.EncodeToString(pngBytes)
	now := time.Date(2026, 12, 23, 10, 0, 0, 0, time.UTC)

	payload := core.VaultPayload{
		Engagements: []core.Engagement{{ID: "eng-e1", Name: "Evidence-First Lab"}},
		Hosts:       []core.HostRecord{{ID: "h-1", Label: "APP01", Address: "10.0.0.10"}},
		Evidence: []core.EvidenceItem{
			{
				ID:            "ev-prose",
				EngagementID:  "eng-e1",
				FindingID:     "f-1",
				HostID:        "h-1",
				Category:      "Web",
				Title:         "Observation Note",
				Type:          core.EvidenceTypeText,
				ContentFormat: core.EvidenceContentFormatProse,
				Content:       "The password reset endpoint exposes user emails in HTTP 404 responses.",
				CapturedAt:    now,
				InReport:      true,
			},
			{
				ID:              "ev-combo",
				EngagementID:    "eng-e1",
				FindingID:       "f-1",
				HostID:          "h-1",
				Category:        "Web",
				Title:           "Command Proof With Screenshot",
				Type:            core.EvidenceTypeText,
				Command:         "curl -s https://app.local/admin",
				ContentFormat:   core.EvidenceContentFormatCode,
				CodeLanguage:    "bash",
				Content:         "HTTP/1.1 200 OK\nAdmin Dashboard",
				ImageDataBase64: pngB64,
				ImageMimeType:   "image/png",
				ImageWidth:      32,
				ImageHeight:     20,
				Caption:         "Admin screen reached unauthenticated",
				CapturedAt:      now.Add(time.Minute),
				InReport:        true,
			},
		},
		Findings: []core.FindingItem{
			{
				ID:           "f-1",
				EngagementID: "eng-e1",
				HostID:       "h-1",
				Title:        "Unauthenticated Admin Panel",
				Category:     "Web",
				Severity:     "high",
				Status:       core.FindingStatusConfirmed,
				Description:  "Admin panel lacks auth.",
				// Deliberately put ev-combo BEFORE ev-prose even though ev-prose was captured earlier.
				EvidenceIDs: []string{"ev-combo", "ev-prose"},
				CreatedAt:   now,
				UpdatedAt:   now,
			},
		},
	}

	// 1. Markdown: order + command + bash fence + prose without fence + combined asset file
	mdDir := t.TempDir()
	mdRes, err := report.CompileAndExport(core.ReportExportRequest{
		EngagementID: "eng-e1",
		Format:       core.ReportFormatMarkdown,
		OutputDir:    mdDir,
	}, payload)
	if err != nil {
		t.Fatalf("markdown export: %v", err)
	}
	idxCombo := strings.Index(mdRes.Content, "Command Proof With Screenshot")
	idxProse := strings.Index(mdRes.Content, "Observation Note")
	if idxCombo < 0 || idxProse < 0 || idxCombo > idxProse {
		t.Fatalf("expected ev-combo before ev-prose in markdown (combo=%d prose=%d)", idxCombo, idxProse)
	}
	for _, want := range []string{
		"- **Command:** `curl -s https://app.local/admin`",
		"```bash\nHTTP/1.1 200 OK",
		"The password reset endpoint exposes user emails in HTTP 404 responses.",
		"![Admin screen reached unauthenticated](assets/ev-combo.png)",
	} {
		if !strings.Contains(mdRes.Content, want) {
			t.Fatalf("markdown missing %q:\n%s", want, mdRes.Content)
		}
	}
	if strings.Contains(mdRes.Content, "```text\nThe password reset endpoint") {
		t.Fatalf("prose evidence must not be wrapped in code fence")
	}
	if assetBytes, err := os.ReadFile(filepath.Join(mdDir, "assets", "ev-combo.png")); err != nil || !bytes.Equal(assetBytes, pngBytes) {
		t.Fatalf("expected sibling assets/ev-combo.png for combined text+image evidence, err=%v", err)
	}

	// 2. HTML5: command bar, bash pill, prose div (no <pre>), embedded PNG
	htmlRes, err := report.CompileAndExport(core.ReportExportRequest{
		EngagementID: "eng-e1",
		Format:       core.ReportFormatHTML,
	}, payload)
	if err != nil {
		t.Fatalf("html export: %v", err)
	}
	for _, want := range []string{
		`<div class="evidence-cmd">`,
		`curl -s https://app.local/admin`,
		`<span class="evidence-lang">BASH</span>`,
		`<div class="evidence-prose">The password reset endpoint exposes user emails in HTTP 404 responses.</div>`,
		`src="data:image/png;base64,` + pngB64 + `"`,
	} {
		if !strings.Contains(htmlRes.Content, want) {
			t.Fatalf("html missing %q", want)
		}
	}
	if strings.Contains(htmlRes.Content, `<pre>The password reset endpoint`) {
		t.Fatalf("prose evidence must not render inside <pre> in HTML")
	}

	// 3. DOCX: command box, Consolas code, normal prose paragraph, DrawingML image for combined item
	docxRes, err := report.CompileAndExport(core.ReportExportRequest{
		EngagementID: "eng-e1",
		Format:       core.ReportFormatDOCX,
	}, payload)
	if err != nil {
		t.Fatalf("docx export: %v", err)
	}
	rawZip, err := base64.StdEncoding.DecodeString(docxRes.ContentBase64)
	if err != nil {
		t.Fatalf("decode docx: %v", err)
	}
	zr, err := zip.NewReader(bytes.NewReader(rawZip), int64(len(rawZip)))
	if err != nil {
		t.Fatalf("zip reader: %v", err)
	}
	var docXML string
	var gotMedia []byte
	for _, f := range zr.File {
		rc, _ := f.Open()
		b, _ := io.ReadAll(rc)
		_ = rc.Close()
		if f.Name == "word/document.xml" {
			docXML = string(b)
		}
		if f.Name == "word/media/image1.png" {
			gotMedia = b
		}
	}
	if !bytes.Equal(gotMedia, pngBytes) {
		t.Fatalf("expected word/media/image1.png for combined text+image evidence")
	}
	if !strings.Contains(docXML, "$ curl -s https://app.local/admin") || !strings.Contains(docXML, "<w:drawing>") {
		t.Fatalf("docx missing command header or embedded drawing")
	}
	if strings.Index(docXML, "Command Proof With Screenshot") > strings.Index(docXML, "Observation Note") {
		t.Fatalf("docx did not preserve Finding.EvidenceIDs order")
	}
}

func TestExporter_NoEmDashesAndBrandingLogoColors_F30(t *testing.T) {
	// 1. Default templates and auto-draft must never contain em-dashes (U+2014) or prose en-dashes (U+2013)
	for _, tpl := range core.DefaultReportTemplates() {
		joined := strings.Join([]string{
			tpl.Name, tpl.Description, tpl.TitlePrefix, tpl.Author, tpl.Classification,
			tpl.ExecutiveSummaryIntro, tpl.MethodologyText, tpl.ScopeNotes,
			tpl.AttackPathTemplate, tpl.LimitationsText, tpl.ConclusionText,
		}, "\n")
		if strings.Contains(joined, "\u2014") || strings.Contains(joined, "\u2013") {
			t.Fatalf("template %q contains em/en-dash: %s", tpl.ID, joined)
		}
	}
	draft := core.BuildAutoReportDraft(
		core.Engagement{ID: "eng-brand", Name: "BrandCorp", Scope: "10.0.0.0/24"},
		nil,
		[]core.FindingItem{{ID: "f1", Title: "Crit Issue", Severity: "critical", Category: "Web"}},
		nil,
	)
	if strings.Contains(draft.Classification, "\u2014") || strings.Contains(draft.ConclusionText, "\u2013") {
		t.Fatalf("auto-draft contains em/en-dash: class=%q conc=%q", draft.Classification, draft.ConclusionText)
	}

	// 2. Custom PNG logo + Brand primary/accent colors across MD, HTML, DOCX
	img := image.NewRGBA(image.Rect(0, 0, 80, 24))
	img.Set(0, 0, color.RGBA{26, 43, 60, 255})
	var pngBuf bytes.Buffer
	if err := png.Encode(&pngBuf, img); err != nil {
		t.Fatalf("encode logo png: %v", err)
	}
	logoBytes := pngBuf.Bytes()
	draft.LogoBase64 = base64.StdEncoding.EncodeToString(logoBytes)
	draft.LogoMimeType = "image/png"
	draft.LogoWidth = 80
	draft.LogoHeight = 24
	draft.BrandPrimaryColor = "#1a2b3c"
	draft.BrandAccentColor = "#cc3344"

	payload := buildF30TestPayload(false)
	outDir := t.TempDir()

	// Markdown writes assets/report-logo.png and contains zero em-dashes
	mdRes, err := report.CompileAndExport(core.ReportExportRequest{
		EngagementID: "eng-1",
		Format:       core.ReportFormatMarkdown,
		ReportDraft:  &draft,
		OutputDir:    outDir,
	}, payload)
	if err != nil {
		t.Fatalf("CompileAndExport(md): %v", err)
	}
	if strings.Contains(mdRes.Content, "\u2014") {
		t.Fatalf("markdown report still contains em-dash")
	}
	if !strings.Contains(mdRes.Content, "![Report Logo](assets/report-logo.png)") {
		t.Fatalf("markdown missing report logo link")
	}
	diskLogo, err := os.ReadFile(filepath.Join(outDir, "assets", "report-logo.png"))
	if err != nil || !bytes.Equal(diskLogo, logoBytes) {
		t.Fatalf("expected written assets/report-logo.png matching input bytes, err=%v", err)
	}

	// HTML embeds logo + custom brand colors, zero em-dashes
	htmlRes, err := report.CompileAndExport(core.ReportExportRequest{
		EngagementID: "eng-1",
		Format:       core.ReportFormatHTML,
		ReportDraft:  &draft,
	}, payload)
	if err != nil {
		t.Fatalf("CompileAndExport(html): %v", err)
	}
	if strings.Contains(htmlRes.Content, "\u2014") {
		t.Fatalf("html report still contains em-dash")
	}
	for _, want := range []string{
		`src="data:image/png;base64,` + draft.LogoBase64 + `"`,
		`--brand-primary: #1A2B3C;`,
		`--accent: #CC3344;`,
		`--accent-print: #CC3344;`,
	} {
		if !strings.Contains(htmlRes.Content, want) {
			t.Fatalf("html missing branding token %q", want)
		}
	}

	// DOCX embeds logo in word/media/image1.png + custom hex colors in document.xml, zero em-dashes
	docxRes, err := report.CompileAndExport(core.ReportExportRequest{
		EngagementID: "eng-1",
		Format:       core.ReportFormatDOCX,
		ReportDraft:  &draft,
	}, payload)
	if err != nil {
		t.Fatalf("CompileAndExport(docx): %v", err)
	}
	if strings.Contains(docxRes.Content, "\u2014") {
		t.Fatalf("docx preview banner/markdown still contains em-dash")
	}
	rawZip, err := base64.StdEncoding.DecodeString(docxRes.ContentBase64)
	if err != nil {
		t.Fatalf("decode docx: %v", err)
	}
	zr, err := zip.NewReader(bytes.NewReader(rawZip), int64(len(rawZip)))
	if err != nil {
		t.Fatalf("open docx zip: %v", err)
	}
	var docXML string
	var gotLogo []byte
	for _, f := range zr.File {
		rc, _ := f.Open()
		b, _ := io.ReadAll(rc)
		_ = rc.Close()
		if f.Name == "word/document.xml" {
			docXML = string(b)
		}
		if f.Name == "word/media/image1.png" {
			gotLogo = b
		}
	}
	if strings.Contains(docXML, "\u2014") {
		t.Fatalf("docx document.xml still contains em-dash")
	}
	if !bytes.Equal(gotLogo, logoBytes) {
		t.Fatalf("expected docx logo bytes in word/media/image1.png")
	}
	if !strings.Contains(docXML, `1A2B3C`) || !strings.Contains(docXML, `CC3344`) {
		t.Fatalf("docx document.xml missing custom brand colors 1A2B3C / CC3344")
	}
	for _, wantCSS := range []string{
		`max-height: 120px;`,
		`max-width: 440px;`,
		`flex-direction: column;`,
	} {
		if !strings.Contains(htmlRes.Content, wantCSS) {
			t.Fatalf("html header logo CSS missing %q", wantCSS)
		}
	}

	// 3. Transparent-padded PNG logo is automatically trimmed across HTML, DOCX, and Markdown exports
	paddedLogo := image.NewNRGBA(image.Rect(0, 0, 300, 300))
	for y := 130; y < 170; y++ {
		for x := 70; x < 230; x++ {
			paddedLogo.SetNRGBA(x, y, color.NRGBA{R: 12, G: 180, B: 240, A: 255})
		}
	}
	var padBuf bytes.Buffer
	if err := png.Encode(&padBuf, paddedLogo); err != nil {
		t.Fatalf("encode padded logo: %v", err)
	}
	padDraft := draft
	padDraft.LogoBase64 = base64.StdEncoding.EncodeToString(padBuf.Bytes())
	padDraft.LogoWidth = 300
	padDraft.LogoHeight = 300
	padOutDir := t.TempDir()

	// Markdown asset trimmed
	if _, err := report.CompileAndExport(core.ReportExportRequest{
		EngagementID: "eng-1",
		Format:       core.ReportFormatMarkdown,
		ReportDraft:  &padDraft,
		OutputDir:    padOutDir,
	}, payload); err != nil {
		t.Fatalf("CompileAndExport(md padded): %v", err)
	}
	mdDiskTrimmed, err := os.ReadFile(filepath.Join(padOutDir, "assets", "report-logo.png"))
	if err != nil {
		t.Fatalf("read trimmed md logo: %v", err)
	}
	if cfg, decErr := png.DecodeConfig(bytes.NewReader(mdDiskTrimmed)); decErr != nil || cfg.Width != 168 || cfg.Height != 48 {
		t.Fatalf("expected trimmed md logo 168x48, got %dx%d err=%v", cfg.Width, cfg.Height, decErr)
	}

	// HTML embedded logo trimmed
	htmlPadRes, err := report.CompileAndExport(core.ReportExportRequest{
		EngagementID: "eng-1",
		Format:       core.ReportFormatHTML,
		ReportDraft:  &padDraft,
	}, payload)
	if err != nil {
		t.Fatalf("CompileAndExport(html padded): %v", err)
	}
	if !strings.Contains(htmlPadRes.Content, base64.StdEncoding.EncodeToString(mdDiskTrimmed)) {
		t.Fatalf("expected HTML export to embed trimmed logo PNG")
	}

	// DOCX embedded logo trimmed
	docxPadRes, err := report.CompileAndExport(core.ReportExportRequest{
		EngagementID: "eng-1",
		Format:       core.ReportFormatDOCX,
		ReportDraft:  &padDraft,
	}, payload)
	if err != nil {
		t.Fatalf("CompileAndExport(docx padded): %v", err)
	}
	padZipBytes, err := base64.StdEncoding.DecodeString(docxPadRes.ContentBase64)
	if err != nil {
		t.Fatalf("decode padded docx: %v", err)
	}
	padZr, err := zip.NewReader(bytes.NewReader(padZipBytes), int64(len(padZipBytes)))
	if err != nil {
		t.Fatalf("open padded docx zip: %v", err)
	}
	foundDocxTrimmed := false
	for _, f := range padZr.File {
		if f.Name == "word/media/image1.png" {
			rc, _ := f.Open()
			b, _ := io.ReadAll(rc)
			_ = rc.Close()
			if cfg, decErr := png.DecodeConfig(bytes.NewReader(b)); decErr != nil || cfg.Width != 168 || cfg.Height != 48 {
				t.Fatalf("expected trimmed docx logo 168x48, got %dx%d err=%v", cfg.Width, cfg.Height, decErr)
			}
			foundDocxTrimmed = true
		}
	}
	if !foundDocxTrimmed {
		t.Fatalf("missing word/media/image1.png in padded docx")
	}
}
