package report

import (
	"archive/zip"
	"bytes"
	"encoding/xml"
	"fmt"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"doubleagent/backend/core"
)

var deterministicZipModTime = time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC)

// stripInvalidXMLRunes removes ASCII control characters forbidden in XML 1.0 (keeping tab, LF, CR)
// so raw terminal evidence dumps never corrupt the generated Word document.
func stripInvalidXMLRunes(s string) string {
	var b strings.Builder
	b.Grow(len(s))
	for _, r := range s {
		if r == '\t' || r == '\n' || r == '\r' ||
			(r >= 0x20 && r <= 0xD7FF) ||
			(r >= 0xE000 && r <= 0xFFFD) ||
			(r >= 0x10000 && r <= 0x10FFFF) {
			if utf8.ValidRune(r) {
				b.WriteRune(r)
			}
		}
	}
	return b.String()
}

func escXML(s string) string {
	var buf bytes.Buffer
	_ = xml.EscapeText(&buf, []byte(stripInvalidXMLRunes(s)))
	return buf.String()
}

type docxEmbeddedImage struct {
	RelID    string
	FileName string // relative to word/, e.g. "media/image1.png"
	Ext      string // "png" | "jpg" | "gif"
	MimeType string
	Data     []byte
	DocPrID  int
}

type docxBuilder struct {
	buf        strings.Builder
	images     []docxEmbeddedImage
	figureSeq  int
	primaryHex string
	accentHex  string
}

func (d *docxBuilder) writeLogo(raw []byte, mime string, widthPx, heightPx int) bool {
	ext := ""
	switch strings.ToLower(strings.TrimSpace(mime)) {
	case "image/png":
		ext = "png"
	case "image/jpeg":
		ext = "jpg"
	case "image/gif":
		ext = "gif"
	default:
		return false
	}

	imgIdx := len(d.images) + 1
	relID := fmt.Sprintf("rId%d", imgIdx+1) // rId1 is styles.xml
	relFile := fmt.Sprintf("media/image%d.%s", imgIdx, ext)
	d.images = append(d.images, docxEmbeddedImage{
		RelID:    relID,
		FileName: relFile,
		Ext:      ext,
		MimeType: mime,
		Data:     raw,
		DocPrID:  imgIdx,
	})

	const emuPerPx = 9525
	const maxWidthEMU = 2194560  // ~2.4 inches
	const maxHeightEMU = 1005840 // ~1.1 inches
	if widthPx <= 0 {
		widthPx = 220
	}
	if heightPx <= 0 {
		heightPx = 80
	}
	cx := int64(widthPx) * emuPerPx
	cy := int64(heightPx) * emuPerPx
	if cx > maxWidthEMU {
		scale := float64(maxWidthEMU) / float64(cx)
		cx = maxWidthEMU
		cy = int64(float64(cy) * scale)
	}
	if cy > maxHeightEMU {
		scale := float64(maxHeightEMU) / float64(cy)
		cy = maxHeightEMU
		cx = int64(float64(cx) * scale)
	}
	if cx < 9525 {
		cx = 9525
	}
	if cy < 9525 {
		cy = 9525
	}

	nameEsc := escXML(fmt.Sprintf("image%d.%s", imgIdx, ext))
	d.buf.WriteString(fmt.Sprintf(
		`<w:p><w:pPr><w:spacing w:before="0" w:after="140"/></w:pPr><w:r><w:drawing>`+
			`<wp:inline distT="0" distB="0" distL="0" distR="0">`+
			`<wp:extent cx="%d" cy="%d"/>`+
			`<wp:effectExtent l="0" t="0" r="0" b="0"/>`+
			`<wp:docPr id="%d" name="%s" descr="Report Logo"/>`+
			`<wp:cNvGraphicFramePr><a:graphicFrameLocks noChangeAspect="1"/></wp:cNvGraphicFramePr>`+
			`<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">`+
			`<pic:pic>`+
			`<pic:nvPicPr><pic:cNvPr id="%d" name="%s" descr="Report Logo"/><pic:cNvPicPr/></pic:nvPicPr>`+
			`<pic:blipFill><a:blip r:embed="%s"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>`+
			`<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="%d" cy="%d"/></a:xfrm>`+
			`<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr>`+
			`</pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>`,
		cx, cy, imgIdx, nameEsc, imgIdx, nameEsc, relID, cx, cy,
	))
	return true
}

func (d *docxBuilder) writeImage(raw []byte, mime string, widthPx, heightPx int, altText, caption string) bool {
	ext := ""
	switch strings.ToLower(strings.TrimSpace(mime)) {
	case "image/png":
		ext = "png"
	case "image/jpeg":
		ext = "jpg"
	case "image/gif":
		ext = "gif"
	default:
		// WebP is converted to PNG in the UI before Vault save; fall back gracefully if raw WebP arrives.
		return false
	}

	d.figureSeq++
	imgIdx := len(d.images) + 1
	relID := fmt.Sprintf("rId%d", imgIdx+1) // rId1 is styles.xml
	relFile := fmt.Sprintf("media/image%d.%s", imgIdx, ext)
	d.images = append(d.images, docxEmbeddedImage{
		RelID:    relID,
		FileName: relFile,
		Ext:      ext,
		MimeType: mime,
		Data:     raw,
		DocPrID:  imgIdx,
	})

	// Convert pixels at 96 DPI -> EMUs (1 px = 9525 EMU), preserving aspect ratio within printable bounds.
	const emuPerPx = 9525
	const maxWidthEMU = 5669280  // ~6.2 inches
	const maxHeightEMU = 6400800 // ~7.0 inches
	if widthPx <= 0 {
		widthPx = 640
	}
	if heightPx <= 0 {
		heightPx = 360
	}
	cx := int64(widthPx) * emuPerPx
	cy := int64(heightPx) * emuPerPx
	if cx > maxWidthEMU {
		scale := float64(maxWidthEMU) / float64(cx)
		cx = maxWidthEMU
		cy = int64(float64(cy) * scale)
	}
	if cy > maxHeightEMU {
		scale := float64(maxHeightEMU) / float64(cy)
		cy = maxHeightEMU
		cx = int64(float64(cx) * scale)
	}
	if cx < 9525 {
		cx = 9525
	}
	if cy < 9525 {
		cy = 9525
	}

	nameEsc := escXML(fmt.Sprintf("image%d.%s", imgIdx, ext))
	descEsc := escXML(altText)
	d.buf.WriteString(fmt.Sprintf(
		`<w:p><w:pPr><w:keepNext/><w:spacing w:before="60" w:after="40"/></w:pPr><w:r><w:drawing>`+
			`<wp:inline distT="0" distB="0" distL="0" distR="0">`+
			`<wp:extent cx="%d" cy="%d"/>`+
			`<wp:effectExtent l="0" t="0" r="0" b="0"/>`+
			`<wp:docPr id="%d" name="%s" descr="%s"/>`+
			`<wp:cNvGraphicFramePr><a:graphicFrameLocks noChangeAspect="1"/></wp:cNvGraphicFramePr>`+
			`<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">`+
			`<pic:pic>`+
			`<pic:nvPicPr><pic:cNvPr id="%d" name="%s" descr="%s"/><pic:cNvPicPr/></pic:nvPicPr>`+
			`<pic:blipFill><a:blip r:embed="%s"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>`+
			`<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="%d" cy="%d"/></a:xfrm>`+
			`<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr>`+
			`</pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>`,
		cx, cy, imgIdx, nameEsc, descEsc, imgIdx, nameEsc, descEsc, relID, cx, cy,
	))

	figText := fmt.Sprintf("Figure %d: %s", d.figureSeq, altText)
	if strings.TrimSpace(caption) != "" {
		figText = fmt.Sprintf("Figure %d: %s", d.figureSeq, strings.TrimSpace(caption))
	}
	d.writeParagraph(figText, docxParaOpts{
		Italic:         true,
		Color:          "475569",
		FontSizeHalfPt: 17,
		SpaceAfter:     120,
	})
	return true
}

func (d *docxBuilder) writeParagraph(text string, opts docxParaOpts) {
	d.buf.WriteString(`<w:p>`)
	hasPPr := opts.Style != "" || opts.SpaceBefore > 0 || opts.SpaceAfter > 0 || opts.ShadingFill != "" || opts.LeftBorderColor != "" || opts.KeepNext || opts.PageBreakBefore
	if hasPPr {
		d.buf.WriteString(`<w:pPr>`)
		if opts.Style != "" {
			d.buf.WriteString(fmt.Sprintf(`<w:pStyle w:val="%s"/>`, escXML(opts.Style)))
		}
		if opts.KeepNext {
			d.buf.WriteString(`<w:keepNext/>`)
		}
		if opts.PageBreakBefore {
			d.buf.WriteString(`<w:pageBreakBefore/>`)
		}
		if opts.LeftBorderColor != "" {
			d.buf.WriteString(fmt.Sprintf(`<w:pBdr><w:left w:val="single" w:sz="18" w:space="8" w:color="%s"/></w:pBdr>`, escXML(opts.LeftBorderColor)))
		}
		if opts.ShadingFill != "" {
			d.buf.WriteString(fmt.Sprintf(`<w:shd w:val="clear" w:color="auto" w:fill="%s"/>`, escXML(opts.ShadingFill)))
		}
		if opts.SpaceBefore > 0 || opts.SpaceAfter > 0 {
			d.buf.WriteString(fmt.Sprintf(`<w:spacing w:before="%d" w:after="%d"/>`, opts.SpaceBefore, opts.SpaceAfter))
		}
		d.buf.WriteString(`</w:pPr>`)
	}

	lines := strings.Split(strings.ReplaceAll(text, "\r\n", "\n"), "\n")
	for idx, line := range lines {
		d.buf.WriteString(`<w:r>`)
		if opts.Bold || opts.Italic || opts.Color != "" || opts.FontSizeHalfPt > 0 || opts.FontFamily != "" {
			d.buf.WriteString(`<w:rPr>`)
			if opts.FontFamily != "" {
				f := escXML(opts.FontFamily)
				d.buf.WriteString(fmt.Sprintf(`<w:rFonts w:ascii="%s" w:hAnsi="%s" w:cs="%s"/>`, f, f, f))
			}
			if opts.Bold {
				d.buf.WriteString(`<w:b/>`)
			}
			if opts.Italic {
				d.buf.WriteString(`<w:i/>`)
			}
			if opts.Color != "" {
				d.buf.WriteString(fmt.Sprintf(`<w:color w:val="%s"/>`, escXML(opts.Color)))
			}
			if opts.FontSizeHalfPt > 0 {
				d.buf.WriteString(fmt.Sprintf(`<w:sz w:val="%d"/><w:szCs w:val="%d"/>`, opts.FontSizeHalfPt, opts.FontSizeHalfPt))
			}
			d.buf.WriteString(`</w:rPr>`)
		}
		d.buf.WriteString(`<w:t xml:space="preserve">`)
		d.buf.WriteString(escXML(line))
		d.buf.WriteString(`</w:t></w:r>`)
		if idx < len(lines)-1 {
			d.buf.WriteString(`<w:r><w:br/></w:r>`)
		}
	}
	d.buf.WriteString(`</w:p>`)
}

type docxParaOpts struct {
	Style           string
	Bold            bool
	Italic          bool
	Color           string
	FontSizeHalfPt  int // e.g. 22 = 11pt, 18 = 9pt
	FontFamily      string
	SpaceBefore     int // twips
	SpaceAfter      int
	ShadingFill     string // 6-hex without #
	LeftBorderColor string
	KeepNext        bool
	PageBreakBefore bool
}

type docxTableCell struct {
	Text  string
	Bold  bool
	Fill  string
	Color string
	Mono  bool
}

func (d *docxBuilder) writeTable(headers []string, rows [][]docxTableCell) {
	if len(headers) == 0 {
		return
	}
	colCount := len(headers)
	colWidth := 9360 / colCount // ~6.5 inches US Letter/A4 printable width in twips

	d.buf.WriteString(`<w:tbl><w:tblPr>`)
	d.buf.WriteString(`<w:tblW w:w="9360" w:type="dxa"/>`)
	d.buf.WriteString(`<w:tblBorders>`)
	for _, b := range []string{"top", "left", "bottom", "right", "insideH", "insideV"} {
		d.buf.WriteString(fmt.Sprintf(`<w:%s w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/>`, b))
	}
	d.buf.WriteString(`</w:tblBorders></w:tblPr>`)
	d.buf.WriteString(`<w:tblGrid>`)
	for i := 0; i < colCount; i++ {
		d.buf.WriteString(fmt.Sprintf(`<w:gridCol w:w="%d"/>`, colWidth))
	}
	d.buf.WriteString(`</w:tblGrid>`)

	// Header row
	d.buf.WriteString(`<w:tr><w:trPr><w:tblHeader/></w:trPr>`)
	hdrFill := d.primaryHex
	if hdrFill == "" {
		hdrFill = "0F172A"
	}
	for _, h := range headers {
		d.writeCell(docxTableCell{
			Text:  h,
			Bold:  true,
			Fill:  hdrFill,
			Color: "F8FAFC",
		}, colWidth)
	}
	d.buf.WriteString(`</w:tr>`)

	for rIdx, row := range rows {
		d.buf.WriteString(`<w:tr>`)
		defaultFill := "FFFFFF"
		if rIdx%2 == 1 {
			defaultFill = "F8FAFC"
		}
		for cIdx := 0; cIdx < colCount; cIdx++ {
			var cell docxTableCell
			if cIdx < len(row) {
				cell = row[cIdx]
			}
			if cell.Fill == "" {
				cell.Fill = defaultFill
			}
			if cell.Color == "" {
				cell.Color = "1E293B"
			}
			d.writeCell(cell, colWidth)
		}
		d.buf.WriteString(`</w:tr>`)
	}
	d.buf.WriteString(`</w:tbl>`)
	d.writeParagraph("", docxParaOpts{SpaceAfter: 100})
}

func (d *docxBuilder) writeCell(cell docxTableCell, width int) {
	d.buf.WriteString(fmt.Sprintf(`<w:tc><w:tcPr><w:tcW w:w="%d" w:type="dxa"/>`, width))
	if cell.Fill != "" {
		d.buf.WriteString(fmt.Sprintf(`<w:shd w:val="clear" w:color="auto" w:fill="%s"/>`, escXML(cell.Fill)))
	}
	d.buf.WriteString(`<w:tcMar><w:top w:w="90" w:type="dxa"/><w:bottom w:w="90" w:type="dxa"/><w:left w:w="120" w:type="dxa"/><w:right w:w="120" w:type="dxa"/></w:tcMar></w:tcPr>`)
	opts := docxParaOpts{
		Bold:           cell.Bold,
		Color:          cell.Color,
		FontSizeHalfPt: 18,
		SpaceAfter:     20,
	}
	if cell.Mono {
		opts.FontFamily = "Consolas"
		opts.FontSizeHalfPt = 16
	}
	d.writeParagraph(cell.Text, opts)
	d.buf.WriteString(`</w:tc>`)
}

func severityDocxStyle(sev string) (fill string, text string) {
	switch strings.ToLower(strings.TrimSpace(sev)) {
	case "critical":
		return "FEE2E2", "991B1B"
	case "high":
		return "FFEDD5", "9A3412"
	case "medium":
		return "FEF9C3", "854D0E"
	case "low":
		return "DBEAFE", "1E40AF"
	default:
		return "F1F5F9", "334155"
	}
}

func writeZipFile(zw *zip.Writer, name string, data []byte) error {
	hdr := &zip.FileHeader{
		Name:   name,
		Method: zip.Deflate,
	}
	hdr.Modified = deterministicZipModTime
	w, err := zw.CreateHeader(hdr)
	if err != nil {
		return err
	}
	_, err = w.Write(data)
	return err
}

// RenderDOCX builds a deterministic, customer-ready editable Word (.docx) Pentest Report (F-30).
func RenderDOCX(doc *core.CompiledReport) ([]byte, string, error) {
	if doc == nil {
		return nil, "", fmt.Errorf("compiled report cannot be nil")
	}
	populateArtifactHashes(doc)
	narr := resolveNarrative(doc)

	b := &docxBuilder{
		primaryHex: narr.BrandPrimaryHex,
		accentHex:  narr.BrandAccentHex,
	}
	if b.primaryHex == "" {
		b.primaryHex = "0F172A"
	}
	if b.accentHex == "" {
		b.accentHex = "0284C7"
	}

	if narr.LogoBase64 != "" {
		if _, mime, w, h, raw, err := core.ValidateAndNormalizeEvidenceImage(narr.LogoBase64, narr.LogoMimeType); err == nil {
			b.writeLogo(raw, mime, w, h)
		}
	}

	bannerTitle := "SECURITY ASSESSMENT & PENETRATION TEST REPORT"
	authorText := "[AUTHOR NOTE: Insert Assessor Name & Organization]"
	classText := "CONFIDENTIAL - AUTHORIZED RECIPIENTS ONLY"
	execIntroText := "[AUTHOR NOTE - REPLACE BEFORE PDF EXPORT]: Summarize the overall security posture, primary business risks observed during the engagement, and top 3 strategic remediation themes for executive stakeholders."
	execIntroIsCustom := false
	methText := "[AUTHOR NOTE]: Describe rules of engagement, testing perspective (External / Internal / Assumed Breach), source IP(s) used, and any out-of-scope exclusions. Standard phases followed: Reconnaissance -> Service Enumeration -> Vulnerability Validation -> Privilege Escalation / Lateral Movement -> Evidence Verification -> Reporting."
	methIsCustom := false
	attackPathText := "[AUTHOR NOTE]: Walk through the end-to-end attack narrative: how initial access or misconfigurations combined to reach high-value assets."
	attackPathIsCustom := false

	if narr.TitlePrefix != "" {
		bannerTitle = strings.ToUpper(narr.TitlePrefix)
	}
	if narr.Author != "" {
		authorText = narr.Author
	}
	if narr.Classification != "" {
		classText = narr.Classification
	}
	if narr.ExecutiveSummary != "" {
		execIntroText = narr.ExecutiveSummary
		execIntroIsCustom = true
	}
	if narr.MethodologyText != "" {
		methText = narr.MethodologyText
		methIsCustom = true
	}
	if narr.AttackNarrative != "" {
		attackPathText = narr.AttackNarrative
		attackPathIsCustom = true
	}

	b.writeParagraph(bannerTitle, docxParaOpts{
		Bold:           true,
		Color:          b.accentHex,
		FontSizeHalfPt: 20,
		SpaceAfter:     80,
	})
	b.writeParagraph(doc.EngagementName, docxParaOpts{
		Style:          "Title",
		Bold:           true,
		Color:          b.primaryHex,
		FontSizeHalfPt: 48,
		SpaceAfter:     120,
	})
	b.writeParagraph("Customer Deliverable · Pre-populated from DoubleAgent Encrypted Vault", docxParaOpts{
		Italic:         true,
		Color:          "475569",
		FontSizeHalfPt: 22,
		SpaceAfter:     240,
	})

	scopeText := doc.EngagementScope
	if strings.TrimSpace(scopeText) == "" {
		scopeText = "[AUTHOR NOTE: Specify tested IP ranges, domains, and target applications]"
	}
	timeframeText := doc.EngagementTimeframe
	if strings.TrimSpace(timeframeText) == "" {
		timeframeText = "[AUTHOR NOTE: Specify testing start and end dates]"
	}
	riskFill, riskColor := severityDocxStyle(narr.OverallRiskRating)
	controlRows := [][]docxTableCell{
		{{Text: "Client / Engagement", Bold: true}, {Text: narr.ClientName}},
		{{Text: "Overall Risk Rating", Bold: true}, {Text: narr.OverallRiskRating, Bold: true, Fill: riskFill, Color: riskColor}},
		{{Text: "Authorized Scope", Bold: true}, {Text: scopeText}},
		{{Text: "Assessment Window", Bold: true}, {Text: timeframeText}},
		{{Text: "Report Timestamp (UTC)", Bold: true}, {Text: doc.DeterministicTimestamp}},
		{{Text: "Lead Tester / Author", Bold: true}, {Text: authorText}},
		{{Text: "Document Classification", Bold: true}, {Text: classText, Bold: true, Color: "991B1B"}},
		{{Text: "Compiled Totals", Bold: true}, {Text: fmt.Sprintf("%d Host(s) · %d Finding(s) · %d Evidence Artifact(s)", len(doc.HostSections), doc.TotalFindings, doc.TotalEvidence)}},
	}
	if narr.AssessmentType != "" {
		controlRows = append(controlRows, []docxTableCell{
			{Text: "Assessment Type", Bold: true},
			{Text: strings.ToUpper(narr.AssessmentType)},
		})
	}
	b.writeTable([]string{"Document Field", "Value"}, controlRows)

	// 1. Executive Summary
	b.writeParagraph("1. Executive Summary", docxParaOpts{
		Style:           "Heading1",
		Bold:            true,
		Color:           b.primaryHex,
		FontSizeHalfPt:  32,
		SpaceBefore:     200,
		SpaceAfter:      120,
		KeepNext:        true,
		PageBreakBefore: true,
	})
	execParaOpts := docxParaOpts{
		Italic:          true,
		Color:           "92400E",
		FontSizeHalfPt:  20,
		ShadingFill:     "FEF3C7",
		LeftBorderColor: "D97706",
		SpaceAfter:      160,
	}
	if execIntroIsCustom {
		execParaOpts = docxParaOpts{
			Color:          "1E293B",
			FontSizeHalfPt: 21,
			SpaceAfter:     140,
		}
	}
	b.writeParagraph(execIntroText, execParaOpts)
	if narr.BusinessImpact != "" {
		b.writeParagraph("Business Impact: "+narr.BusinessImpact, docxParaOpts{
			Color:          "1E293B",
			FontSizeHalfPt: 20,
			SpaceAfter:     140,
		})
	}

	b.writeTable(
		[]string{"Severity Rating", "Count", "Remediation SLA Guidance"},
		[][]docxTableCell{
			{{Text: "CRITICAL", Bold: true, Fill: "FEE2E2", Color: "991B1B"}, {Text: strconv.Itoa(doc.TotalSeverityCounts.Critical), Bold: true}, {Text: "Immediate containment / emergency patch (< 7 days)"}},
			{{Text: "HIGH", Bold: true, Fill: "FFEDD5", Color: "9A3412"}, {Text: strconv.Itoa(doc.TotalSeverityCounts.High), Bold: true}, {Text: "Prioritized remediation (< 30 days)"}},
			{{Text: "MEDIUM", Bold: true, Fill: "FEF9C3", Color: "854D0E"}, {Text: strconv.Itoa(doc.TotalSeverityCounts.Medium), Bold: true}, {Text: "Planned remediation cycle (< 90 days)"}},
			{{Text: "LOW", Bold: true, Fill: "DBEAFE", Color: "1E40AF"}, {Text: strconv.Itoa(doc.TotalSeverityCounts.Low), Bold: true}, {Text: "Defense-in-depth hardening (< 180 days)"}},
			{{Text: "INFORMATIONAL", Bold: true, Fill: "F1F5F9", Color: "334155"}, {Text: strconv.Itoa(doc.TotalSeverityCounts.Info), Bold: true}, {Text: "Architectural observation / advisory"}},
			{{Text: "TOTAL FINDINGS", Bold: true}, {Text: strconv.Itoa(doc.TotalFindings), Bold: true}, {Text: fmt.Sprintf("%d verified evidence proof(s) attached", doc.TotalEvidence)}},
		},
	)

	if len(doc.FindingsIndex) > 0 {
		b.writeParagraph("1.1 Findings Index & Prioritized Remediation Roadmap", docxParaOpts{
			Style:          "Heading2",
			Bold:           true,
			Color:          b.accentHex,
			FontSizeHalfPt: 24,
			SpaceBefore:    120,
			SpaceAfter:     80,
			KeepNext:       true,
		})
		idxRows := make([][]docxTableCell, 0, len(doc.FindingsIndex))
		for _, row := range doc.FindingsIndex {
			sFill, sCol := severityDocxStyle(row.Severity)
			cvss := "-"
			if row.CVSS != "" {
				cvss = fmt.Sprintf("%s (v%s)", row.CVSS, row.CVSSVersion)
			}
			idxRows = append(idxRows, []docxTableCell{
				{Text: strconv.Itoa(row.Index), Bold: true},
				{Text: row.Severity, Bold: true, Fill: sFill, Color: sCol},
				{Text: row.Title},
				{Text: row.AffectedSystems},
				{Text: cvss, Mono: true},
				{Text: row.SLABucket},
			})
		}
		b.writeTable([]string{"#", "Severity", "Finding Title", "Affected Systems", "CVSS", "Remediation SLA"}, idxRows)
	}

	// 2. Scope & Methodology
	b.writeParagraph("2. Assessment Scope & Methodology", docxParaOpts{
		Style:          "Heading1",
		Bold:           true,
		Color:          b.primaryHex,
		FontSizeHalfPt: 32,
		SpaceBefore:    200,
		SpaceAfter:     120,
		KeepNext:       true,
	})
	methParaOpts := docxParaOpts{
		Italic:          true,
		Color:           "1E3A8A",
		FontSizeHalfPt:  20,
		ShadingFill:     "EFF6FF",
		LeftBorderColor: "2563EB",
		SpaceAfter:      140,
	}
	if methIsCustom {
		methParaOpts = docxParaOpts{
			Color:          "1E293B",
			FontSizeHalfPt: 21,
			SpaceAfter:     100,
		}
	}
	b.writeParagraph(methText, methParaOpts)
	if narr.ScopeNotes != "" {
		b.writeParagraph("Scope Notes: "+narr.ScopeNotes, docxParaOpts{
			Color:          "334155",
			FontSizeHalfPt: 20,
			SpaceAfter:     80,
		})
	}
	if narr.OutOfScopeNotes != "" {
		b.writeParagraph("Out of Scope: "+narr.OutOfScopeNotes, docxParaOpts{
			Color:          "475569",
			FontSizeHalfPt: 20,
			SpaceAfter:     80,
		})
	}
	if narr.LimitationsText != "" {
		b.writeParagraph("Assessment Limitations: "+narr.LimitationsText, docxParaOpts{
			Color:          "475569",
			FontSizeHalfPt: 20,
			SpaceAfter:     120,
		})
	}

	if len(doc.HostSections) > 0 {
		hostRows := make([][]docxTableCell, 0, len(doc.HostSections))
		for _, sec := range doc.HostSections {
			addr := sec.Address
			if addr == "" {
				addr = "N/A"
			}
			tags := "-"
			if len(sec.Tags) > 0 {
				tags = strings.Join(sec.Tags, ", ")
			}
			hostRows = append(hostRows, []docxTableCell{
				{Text: sec.HostLabel, Bold: true},
				{Text: addr, Mono: true},
				{Text: tags},
				{Text: fmt.Sprintf("%d finding(s), %d port(s)", len(sec.Findings), len(sec.PortFindings))},
			})
		}
		b.writeTable([]string{"Target Host", "IP / Address", "Tags / Role", "Coverage Summary"}, hostRows)
	}

	// 3. Attack Path & Key Takeaways
	b.writeParagraph("3. Attack Path & Key Takeaways", docxParaOpts{
		Style:          "Heading1",
		Bold:           true,
		Color:          b.primaryHex,
		FontSizeHalfPt: 32,
		SpaceBefore:    180,
		SpaceAfter:     100,
		KeepNext:       true,
	})
	attackParaOpts := docxParaOpts{
		Italic:          true,
		Color:           "92400E",
		FontSizeHalfPt:  20,
		ShadingFill:     "FEF3C7",
		LeftBorderColor: "D97706",
		SpaceAfter:      120,
	}
	if attackPathIsCustom {
		attackParaOpts = docxParaOpts{
			Color:          "1E293B",
			FontSizeHalfPt: 21,
			SpaceAfter:     120,
		}
	}
	b.writeParagraph(attackPathText, attackParaOpts)
	highImpactCount := 0
	for _, sec := range doc.HostSections {
		for _, fs := range sec.Findings {
			sevLower := strings.ToLower(fs.Finding.Severity)
			if sevLower == "critical" || sevLower == "high" {
				highImpactCount++
				b.writeParagraph(
					fmt.Sprintf("• [%s] %s (%s)", strings.ToUpper(fs.Finding.Severity), fs.Finding.Title, sec.HostLabel),
					docxParaOpts{Bold: true, Color: "1E293B", FontSizeHalfPt: 20, SpaceAfter: 40},
				)
			}
		}
	}
	if highImpactCount == 0 {
		b.writeParagraph("• Review detailed technical findings below for complete risk context.", docxParaOpts{Color: "475569", FontSizeHalfPt: 20, SpaceAfter: 80})
	}

	// 4. Detailed Technical Findings Grouped Per Host
	b.writeParagraph("4. Detailed Technical Findings (Per Target Host)", docxParaOpts{
		Style:           "Heading1",
		Bold:            true,
		Color:           b.primaryHex,
		FontSizeHalfPt:  32,
		SpaceBefore:     200,
		SpaceAfter:      120,
		KeepNext:        true,
		PageBreakBefore: true,
	})

	var portRows [][]docxTableCell
	var provenanceRows [][]docxTableCell

	for hostIdx, sec := range doc.HostSections {
		hostHeading := fmt.Sprintf("4.%d Target Host: %s", hostIdx+1, sec.HostLabel)
		if sec.Address != "" {
			hostHeading += fmt.Sprintf(" (%s)", sec.Address)
		}
		b.writeParagraph(hostHeading, docxParaOpts{
			Style:           "Heading2",
			Bold:            true,
			Color:           b.accentHex,
			FontSizeHalfPt:  28,
			SpaceBefore:     180,
			SpaceAfter:      100,
			LeftBorderColor: b.accentHex,
			KeepNext:        true,
		})

		for fIdx, fs := range sec.Findings {
			f := fs.Finding
			sevFill, sevColor := severityDocxStyle(f.Severity)
			b.writeParagraph(fmt.Sprintf("4.%d.%d [%s] %s", hostIdx+1, fIdx+1, strings.ToUpper(f.Severity), f.Title), docxParaOpts{
				Style:          "Heading3",
				Bold:           true,
				Color:          b.primaryHex,
				FontSizeHalfPt: 24,
				SpaceBefore:    140,
				SpaceAfter:     80,
				KeepNext:       true,
			})

			cvssDisplay := f.CVSS
			if cvssDisplay == "" {
				cvssDisplay = "[TODO]"
			} else if f.CVSSVector != "" {
				cvssDisplay += " (" + f.CVSSVector + ")"
			}
			cveDisplay := f.CVE
			if cveDisplay == "" {
				cveDisplay = "-"
			}
			cweDisplay := f.CWE
			if cweDisplay == "" {
				cweDisplay = "-"
			}
			mitreDisplay := f.MitreAttack
			if mitreDisplay == "" {
				mitreDisplay = "-"
			}

			b.writeTable(
				[]string{"Severity", "Status", "Category", findingCvssLabel(f), "CVE / CWE / MITRE ATT&CK"},
				[][]docxTableCell{
					{
						{Text: strings.ToUpper(f.Severity), Bold: true, Fill: sevFill, Color: sevColor},
						{Text: strings.ToUpper(string(f.Status)), Bold: true},
						{Text: f.Category},
						{Text: cvssDisplay, Mono: true},
						{Text: fmt.Sprintf("CVE: %s | CWE: %s | ATT&CK: %s", cveDisplay, cweDisplay, mitreDisplay)},
					},
				},
			)

			b.writeParagraph("Description", docxParaOpts{Bold: true, Color: b.primaryHex, FontSizeHalfPt: 21, SpaceAfter: 40, KeepNext: true})
			desc := strings.TrimSpace(f.Description)
			if desc == "" {
				desc = "[AUTHOR NOTE: Describe technical root cause and affected endpoint.]"
			}
			b.writeParagraph(desc, docxParaOpts{Color: "1E293B", FontSizeHalfPt: 20, SpaceAfter: 100})

			b.writeParagraph("Business Impact", docxParaOpts{Bold: true, Color: b.primaryHex, FontSizeHalfPt: 21, SpaceAfter: 40, KeepNext: true})
			impact := strings.TrimSpace(f.Impact)
			if impact == "" {
				impact = "[AUTHOR NOTE: Explain confidentiality, integrity, or operational impact if exploited.]"
			}
			b.writeParagraph(impact, docxParaOpts{Color: "1E293B", FontSizeHalfPt: 20, SpaceAfter: 100})

			b.writeParagraph("Remediation Recommendation", docxParaOpts{Bold: true, Color: b.primaryHex, FontSizeHalfPt: 21, SpaceAfter: 40, KeepNext: true})
			rem := strings.TrimSpace(f.Remediation)
			if rem == "" {
				rem = "[AUTHOR NOTE: Specify actionable configuration change, patch, or compensating control.]"
			}
			b.writeParagraph(rem, docxParaOpts{Color: "1E293B", FontSizeHalfPt: 20, SpaceAfter: 80})

			if strings.TrimSpace(f.RemediationVerify) != "" {
				b.writeParagraph("Verification Step", docxParaOpts{Bold: true, Color: b.primaryHex, FontSizeHalfPt: 20, SpaceAfter: 30, KeepNext: true})
				b.writeParagraph(strings.TrimSpace(f.RemediationVerify), docxParaOpts{
					FontFamily:      "Consolas",
					FontSizeHalfPt:  17,
					Color:           b.primaryHex,
					ShadingFill:     "F1F5F9",
					LeftBorderColor: b.accentHex,
					SpaceAfter:      90,
				})
			}

			if len(f.References) > 0 {
				b.writeParagraph("References", docxParaOpts{Bold: true, Color: b.primaryHex, FontSizeHalfPt: 20, SpaceAfter: 30, KeepNext: true})
				for _, ref := range f.References {
					if strings.TrimSpace(ref) != "" {
						b.writeParagraph("• "+strings.TrimSpace(ref), docxParaOpts{Color: "334155", FontSizeHalfPt: 18, SpaceAfter: 25})
					}
				}
			}

			if len(fs.Evidence) > 0 {
				b.writeParagraph(fmt.Sprintf("Verified Proof & Evidence (%d)", len(fs.Evidence)), docxParaOpts{
					Bold:           true,
					Color:          b.accentHex,
					FontSizeHalfPt: 21,
					SpaceBefore:    60,
					SpaceAfter:     60,
					KeepNext:       true,
				})
				for evIdx, ev := range fs.Evidence {
					writeDocxEvidence(b, evIdx+1, sec.HostLabel, ev, &provenanceRows)
				}
			}

			if len(fs.Notes) > 0 {
				b.writeParagraph(fmt.Sprintf("Linked Killchain Notes (%d)", len(fs.Notes)), docxParaOpts{
					Bold:           true,
					Color:          "334155",
					FontSizeHalfPt: 20,
					SpaceAfter:     40,
					KeepNext:       true,
				})
				for _, np := range fs.Notes {
					b.writeParagraph(fmt.Sprintf("%s\n%s", np.Title, np.Body), docxParaOpts{
						FontFamily:      "Consolas",
						FontSizeHalfPt:  17,
						Color:           "1E293B",
						ShadingFill:     "F8FAFC",
						LeftBorderColor: "64748B",
						SpaceAfter:      80,
					})
				}
			}
		}

		if len(sec.StandaloneEvidence) > 0 {
			b.writeParagraph(fmt.Sprintf("Additional Host Evidence Artifacts - %s (%d)", sec.HostLabel, len(sec.StandaloneEvidence)), docxParaOpts{
				Bold:           true,
				Color:          b.accentHex,
				FontSizeHalfPt: 22,
				SpaceBefore:    100,
				SpaceAfter:     60,
				KeepNext:       true,
			})
			for evIdx, ev := range sec.StandaloneEvidence {
				writeDocxEvidence(b, evIdx+1, sec.HostLabel, ev, &provenanceRows)
			}
		}

		if len(sec.Notes) > 0 {
			b.writeParagraph(fmt.Sprintf("Host Recon & Operator Notes - %s (%d)", sec.HostLabel, len(sec.Notes)), docxParaOpts{
				Bold:           true,
				Color:          "334155",
				FontSizeHalfPt: 21,
				SpaceBefore:    80,
				SpaceAfter:     40,
				KeepNext:       true,
			})
			for _, np := range sec.Notes {
				b.writeParagraph(fmt.Sprintf("%s\n%s", np.Title, np.Body), docxParaOpts{
					FontFamily:      "Consolas",
					FontSizeHalfPt:  17,
					Color:           "1E293B",
					ShadingFill:     "F8FAFC",
					LeftBorderColor: "64748B",
					SpaceAfter:      80,
				})
			}
		}

		for _, pf := range sec.PortFindings {
			prod := strings.TrimSpace(strings.TrimSpace(pf.Product) + " " + strings.TrimSpace(pf.Version))
			if prod == "" {
				prod = "-"
			}
			portRows = append(portRows, []docxTableCell{
				{Text: sec.HostLabel, Bold: true},
				{Text: fmt.Sprintf("%d/%s", pf.Port, pf.Protocol), Mono: true},
				{Text: pf.Service},
				{Text: prod},
				{Text: pf.State},
				{Text: pf.Source},
			})
		}
	}

	if narr.ConclusionText != "" {
		b.writeParagraph("Conclusion & Strategic Remediation Roadmap", docxParaOpts{
			Style:          "Heading1",
			Bold:           true,
			Color:          b.primaryHex,
			FontSizeHalfPt: 30,
			SpaceBefore:    180,
			SpaceAfter:     100,
			KeepNext:       true,
		})
		b.writeParagraph(narr.ConclusionText, docxParaOpts{
			Color:          "1E293B",
			FontSizeHalfPt: 21,
			SpaceAfter:     140,
		})
	}

	// 5. Appendix A: Discovered Ports & Services
	b.writeParagraph("5. Appendix A - Discovered Ports & Services Matrix", docxParaOpts{
		Style:           "Heading1",
		Bold:            true,
		Color:           b.primaryHex,
		FontSizeHalfPt:  32,
		SpaceBefore:     200,
		SpaceAfter:      100,
		KeepNext:        true,
		PageBreakBefore: true,
	})
	if len(portRows) > 0 {
		b.writeTable([]string{"Host", "Port/Proto", "Service", "Product / Version", "State", "Source"}, portRows)
	} else {
		b.writeParagraph("No port discovery entries were attached to this report export.", docxParaOpts{Italic: true, Color: "64748B", FontSizeHalfPt: 20, SpaceAfter: 120})
	}

	// Dynamic appendix numbering preserves "6. Appendix B" when optional Timeline/Cleanup appendices are omitted.
	nextSec := 6
	nextLetter := 'B'

	// Optional Timeline Appendix
	if len(doc.TimelineEntries) > 0 {
		b.writeParagraph(fmt.Sprintf("%d. Appendix %c - Engagement Activity Timeline", nextSec, nextLetter), docxParaOpts{
			Style:          "Heading1",
			Bold:           true,
			Color:          b.primaryHex,
			FontSizeHalfPt: 28,
			SpaceBefore:    180,
			SpaceAfter:     100,
			KeepNext:       true,
		})
		tRows := make([][]docxTableCell, 0, len(doc.TimelineEntries))
		for _, te := range doc.TimelineEntries {
			details := te.Details
			if details == "" {
				details = "-"
			}
			tRows = append(tRows, []docxTableCell{
				{Text: te.Timestamp.UTC().Format("2006-01-02 15:04:05"), Mono: true},
				{Text: strings.ToUpper(te.Kind), Bold: true},
				{Text: te.Title},
				{Text: details},
			})
		}
		b.writeTable([]string{"Timestamp (UTC)", "Phase", "Activity", "Details"}, tRows)
		nextSec++
		nextLetter++
	}

	// Optional Cleanup Ledger Appendix
	if len(doc.CleanupItems) > 0 {
		b.writeParagraph(fmt.Sprintf("%d. Appendix %c - Cleanup & State-Change Verification Ledger", nextSec, nextLetter), docxParaOpts{
			Style:          "Heading1",
			Bold:           true,
			Color:          b.primaryHex,
			FontSizeHalfPt: 28,
			SpaceBefore:    180,
			SpaceAfter:     100,
			KeepNext:       true,
		})
		cRows := make([][]docxTableCell, 0, len(doc.CleanupItems))
		for _, ci := range doc.CleanupItems {
			rev := ci.RevertCommand
			if rev == "" {
				rev = "-"
			}
			stFill, stColor := "DCFCE7", "166534"
			if strings.EqualFold(ci.Status, "open") {
				stFill, stColor = "FEE2E2", "991B1B"
			} else if strings.EqualFold(ci.Status, "accepted") {
				stFill, stColor = "FEF9C3", "854D0E"
			}
			cRows = append(cRows, []docxTableCell{
				{Text: strings.ToUpper(ci.Status), Bold: true, Fill: stFill, Color: stColor},
				{Text: strings.ToUpper(ci.Category)},
				{Text: ci.Location, Mono: true},
				{Text: ci.Description},
				{Text: rev, Mono: true},
			})
		}
		b.writeTable([]string{"Status", "Category", "Location", "Description", "Revert Command"}, cRows)
		nextSec++
		nextLetter++
	}

	// Final Appendix: Integrity & Provenance Manifest
	b.writeParagraph(fmt.Sprintf("%d. Appendix %c - Evidence Provenance & SHA-256 Integrity Manifest", nextSec, nextLetter), docxParaOpts{
		Style:          "Heading1",
		Bold:           true,
		Color:          b.primaryHex,
		FontSizeHalfPt: 28,
		SpaceBefore:    180,
		SpaceAfter:     100,
		KeepNext:       true,
	})
	if len(provenanceRows) > 0 {
		b.writeTable([]string{"Artifact ID", "Title", "Host", "Source", "Captured (UTC)", "SHA-256 Digest"}, provenanceRows)
	} else {
		b.writeParagraph("No evidence artifacts were included in this export.", docxParaOpts{Italic: true, Color: "64748B", FontSizeHalfPt: 20, SpaceAfter: 100})
	}

	var zipBuf bytes.Buffer
	zw := zip.NewWriter(&zipBuf)

	// Collect unique image extensions deterministically.
	extSeen := make(map[string]bool)
	var extraContentTypes strings.Builder
	for _, img := range b.images {
		if !extSeen[img.Ext] {
			extSeen[img.Ext] = true
			extraContentTypes.WriteString(fmt.Sprintf("\n  <Default Extension=\"%s\" ContentType=\"%s\"/>", img.Ext, img.MimeType))
		}
	}

	contentTypesXML := `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>` + extraContentTypes.String() + `
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
  <Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
</Types>`

	rootRelsXML := `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`

	var imgRels strings.Builder
	for _, img := range b.images {
		imgRels.WriteString(fmt.Sprintf("\n  <Relationship Id=\"%s\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/image\" Target=\"%s\"/>", img.RelID, img.FileName))
	}

	docRelsXML := `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>` + imgRels.String() + `
</Relationships>`

	stylesXML := `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:docDefaults>
    <w:rPrDefault><w:rPr>
      <w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Calibri"/>
      <w:sz w:val="21"/><w:szCs w:val="21"/>
    </w:rPr></w:rPrDefault>
  </w:docDefaults>
  <w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/></w:style>
  <w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/></w:style>
  <w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/></w:style>
  <w:style w:type="paragraph" w:styleId="Heading3"><w:name w:val="heading 3"/></w:style>
</w:styles>`

	documentXML := `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"` +
		` xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"` +
		` xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"` +
		` xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"` +
		` xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture">` +
		`<w:body>` + b.buf.String() + `<w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440"/></w:sectPr></w:body>` +
		`</w:document>`

	zipEntries := []struct {
		name string
		data []byte
	}{
		{name: "[Content_Types].xml", data: []byte(contentTypesXML)},
		{name: "_rels/.rels", data: []byte(rootRelsXML)},
		{name: "word/_rels/document.xml.rels", data: []byte(docRelsXML)},
		{name: "word/styles.xml", data: []byte(stylesXML)},
		{name: "word/document.xml", data: []byte(documentXML)},
	}
	for _, img := range b.images {
		zipEntries = append(zipEntries, struct {
			name string
			data []byte
		}{name: "word/" + img.FileName, data: img.Data})
	}
	for _, entry := range zipEntries {
		if err := writeZipFile(zw, entry.name, entry.data); err != nil {
			_ = zw.Close()
			return nil, "", err
		}
	}
	if err := zw.Close(); err != nil {
		return nil, "", err
	}

	rawBytes := zipBuf.Bytes()
	return rawBytes, sha256Hex(rawBytes), nil
}

func writeDocxEvidence(b *docxBuilder, idx int, hostLabel string, ev core.ReportEvidenceArtifact, provenanceRows *[][]docxTableCell) {
	title := fmt.Sprintf("Evidence %d: %s", idx, ev.Title)
	if !ev.InReport {
		title += " [INTERNAL VAULT ONLY]"
	}
	b.writeParagraph(title, docxParaOpts{
		Bold:           true,
		Color:          b.primaryHex,
		FontSizeHalfPt: 20,
		SpaceBefore:    80,
		SpaceAfter:     20,
		KeepNext:       true,
	})
	meta := fmt.Sprintf("ID: %s · Source: %s · Captured UTC: %s · SHA-256: %s", ev.ID, ev.Source, ev.CapturedAt, ev.ContentSHA256)
	b.writeParagraph(meta, docxParaOpts{
		FontFamily:     "Consolas",
		FontSizeHalfPt: 15,
		Color:          "64748B",
		SpaceAfter:     40,
		KeepNext:       true,
	})

	*provenanceRows = append(*provenanceRows, []docxTableCell{
		{Text: ev.ID, Mono: true},
		{Text: ev.Title},
		{Text: hostLabel},
		{Text: ev.Source},
		{Text: ev.CapturedAt, Mono: true},
		{Text: ev.ContentSHA256, Mono: true},
	})

	if cmd := strings.TrimSpace(ev.Command); cmd != "" {
		b.writeParagraph("$ "+cmd, docxParaOpts{
			Bold:            true,
			FontFamily:      "Consolas",
			FontSizeHalfPt:  17,
			Color:           b.primaryHex,
			ShadingFill:     "E2E8F0",
			LeftBorderColor: b.accentHex,
			SpaceAfter:      40,
			KeepNext:        true,
		})
	}

	if ev.Table != nil && len(ev.Table.Headers) > 0 {
		tRows := make([][]docxTableCell, 0, len(ev.Table.Rows))
		for _, r := range ev.Table.Rows {
			cells := make([]docxTableCell, len(ev.Table.Headers))
			for i := range ev.Table.Headers {
				if i < len(r) {
					cells[i] = docxTableCell{Text: r[i], Mono: true}
				}
			}
			tRows = append(tRows, cells)
		}
		b.writeTable(ev.Table.Headers, tRows)
	} else if trimmedContent := strings.TrimSpace(ev.Content); trimmedContent != "" {
		format := core.NormalizeEvidenceContentFormat(ev.ContentFormat, ev.Type)
		if format == core.EvidenceContentFormatProse {
			b.writeParagraph(trimmedContent, docxParaOpts{
				Color:          "1E293B",
				FontSizeHalfPt: 20,
				SpaceAfter:     80,
			})
		} else {
			if lang := core.SanitizeCodeLanguage(ev.CodeLanguage); lang != "" {
				b.writeParagraph(strings.ToUpper(lang), docxParaOpts{
					Bold:           true,
					FontFamily:     "Consolas",
					FontSizeHalfPt: 14,
					Color:          b.accentHex,
					SpaceAfter:     15,
					KeepNext:       true,
				})
			}
			b.writeParagraph(ev.Content, docxParaOpts{
				FontFamily:      "Consolas",
				FontSizeHalfPt:  17,
				Color:           b.primaryHex,
				ShadingFill:     "F1F5F9",
				LeftBorderColor: b.accentHex,
				SpaceAfter:      80,
			})
		}
	}

	if strings.TrimSpace(ev.ImageDataBase64) != "" {
		if raw, mime, err := decodeEvidenceImageBytes(ev); err == nil {
			if !b.writeImage(raw, mime, ev.ImageWidth, ev.ImageHeight, ev.Title, ev.Caption) {
				b.writeParagraph("[Screenshot image format ("+mime+") cannot be embedded directly in Word; convert to PNG to embed.]", docxParaOpts{
					Italic:         true,
					Color:          "92400E",
					FontSizeHalfPt: 18,
					SpaceAfter:     80,
				})
			}
		}
	}
}
