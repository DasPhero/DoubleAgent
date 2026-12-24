package core_test

import (
	"bytes"
	"encoding/base64"
	"encoding/binary"
	"image"
	"image/color"
	"image/gif"
	"image/jpeg"
	"image/png"
	"testing"

	"doubleagent/backend/core"
)

func makeTestPNG(w, h int) []byte {
	img := image.NewRGBA(image.Rect(0, 0, w, h))
	img.Set(0, 0, color.RGBA{0, 240, 255, 255})
	var buf bytes.Buffer
	_ = png.Encode(&buf, img)
	return buf.Bytes()
}

func makeTestJPEG(w, h int) []byte {
	img := image.NewRGBA(image.Rect(0, 0, w, h))
	var buf bytes.Buffer
	_ = jpeg.Encode(&buf, img, &jpeg.Options{Quality: 85})
	return buf.Bytes()
}

func makeTestGIF(w, h int) []byte {
	p := color.Palette{color.Black, color.White}
	img := image.NewPaletted(image.Rect(0, 0, w, h), p)
	var buf bytes.Buffer
	_ = gif.Encode(&buf, img, nil)
	return buf.Bytes()
}

func makeMinimalWebPVP8X(w, h int) []byte {
	// 12-byte RIFF header + 18-byte VP8X chunk (8 hdr + 10 payload)
	var buf bytes.Buffer
	buf.WriteString("RIFF")
	_ = binary.Write(&buf, binary.LittleEndian, uint32(4+8+10))
	buf.WriteString("WEBP")
	buf.WriteString("VP8X")
	_ = binary.Write(&buf, binary.LittleEndian, uint32(10))
	buf.Write([]byte{0, 0, 0, 0}) // flags
	wm1 := w - 1
	hm1 := h - 1
	buf.Write([]byte{byte(wm1), byte(wm1 >> 8), byte(wm1 >> 16)})
	buf.Write([]byte{byte(hm1), byte(hm1 >> 8), byte(hm1 >> 16)})
	return buf.Bytes()
}

func TestValidateAndNormalizeEvidenceImage_F18_F30(t *testing.T) {
	pngBytes := makeTestPNG(120, 45)
	dataURI := "data:image/png;base64," + base64.StdEncoding.EncodeToString(pngBytes)

	cleanB64, mime, w, h, raw, err := core.ValidateAndNormalizeEvidenceImage(dataURI, "image/png")
	if err != nil {
		t.Fatalf("PNG failed: %v", err)
	}
	if mime != "image/png" || w != 120 || h != 45 || len(raw) != len(pngBytes) || cleanB64 == "" {
		t.Fatalf("unexpected PNG metadata: mime=%s %dx%d len=%d", mime, w, h, len(raw))
	}

	// JPEG
	jpegBytes := makeTestJPEG(80, 60)
	_, mime, w, h, _, err = core.ValidateAndNormalizeEvidenceImage(base64.StdEncoding.EncodeToString(jpegBytes), "")
	if err != nil || mime != "image/jpeg" || w != 80 || h != 60 {
		t.Fatalf("JPEG failed: mime=%s %dx%d err=%v", mime, w, h, err)
	}

	// GIF
	gifBytes := makeTestGIF(16, 12)
	_, mime, w, h, _, err = core.ValidateAndNormalizeEvidenceImage(base64.StdEncoding.EncodeToString(gifBytes), "")
	if err != nil || mime != "image/gif" || w != 16 || h != 12 {
		t.Fatalf("GIF failed: mime=%s %dx%d err=%v", mime, w, h, err)
	}

	// WebP VP8X
	webpBytes := makeMinimalWebPVP8X(320, 180)
	_, mime, w, h, _, err = core.ValidateAndNormalizeEvidenceImage(base64.StdEncoding.EncodeToString(webpBytes), "image/webp")
	if err != nil || mime != "image/webp" || w != 320 || h != 180 {
		t.Fatalf("WebP failed: mime=%s %dx%d err=%v", mime, w, h, err)
	}

	// SVG data URI rejected
	svg := `<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>`
	if _, _, _, _, _, err := core.ValidateAndNormalizeEvidenceImage("data:image/svg+xml;base64,"+base64.StdEncoding.EncodeToString([]byte(svg)), "image/svg+xml"); err == nil {
		t.Fatalf("expected SVG data URI to be rejected")
	}

	// Raw disguised SVG rejected even with image/png hint
	if _, _, _, _, _, err := core.ValidateAndNormalizeEvidenceImage(base64.StdEncoding.EncodeToString([]byte(svg)), "image/png"); err == nil {
		t.Fatalf("expected disguised SVG bytes to be rejected")
	}

	// Arbitrary HTML rejected
	if _, _, _, _, _, err := core.ValidateAndNormalizeEvidenceImage(base64.StdEncoding.EncodeToString([]byte("<!DOCTYPE html><html></html>")), ""); err == nil {
		t.Fatalf("expected HTML bytes to be rejected")
	}

	// Oversized image rejected
	big := make([]byte, core.MaxEvidenceImageBytes+10)
	copy(big, pngBytes)
	if _, _, _, _, _, err := core.ValidateAndNormalizeEvidenceImage(base64.StdEncoding.EncodeToString(big), "image/png"); err == nil {
		t.Fatalf("expected oversized image to be rejected")
	}
}

func TestEvidenceContentFormatCommandCombinedImageAndOrder_F18_F30(t *testing.T) {
	pngB64 := base64.StdEncoding.EncodeToString(makeTestPNG(10, 10))

	// Combined text + valid PNG passes validation
	if err := core.ValidateEvidenceItem(core.EvidenceItem{
		ID:              "ev-combo",
		Category:        "Web",
		Title:           "Combined Proof",
		Type:            core.EvidenceTypeText,
		Command:         "id",
		ContentFormat:   core.EvidenceContentFormatCode,
		CodeLanguage:    "bash",
		Content:         "uid=0(root)",
		ImageDataBase64: pngB64,
		ImageMimeType:   "image/png",
	}); err != nil {
		t.Fatalf("expected combined text + PNG evidence to validate, got: %v", err)
	}

	// Combined text + disguised SVG fails validation
	svgB64 := base64.StdEncoding.EncodeToString([]byte(`<svg onload="alert(1)"></svg>`))
	if err := core.ValidateEvidenceItem(core.EvidenceItem{
		ID:              "ev-bad-combo",
		Category:        "Web",
		Title:           "Bad Combo",
		Type:            core.EvidenceTypeText,
		Content:         "note",
		ImageDataBase64: svgB64,
		ImageMimeType:   "image/png",
	}); err == nil {
		t.Fatalf("expected combined text + SVG evidence to be rejected")
	}

	// Default contentFormat normalization
	if got := core.NormalizeEvidenceContentFormat("", core.EvidenceTypeText); got != core.EvidenceContentFormatCode {
		t.Fatalf("expected legacy text default=code, got %q", got)
	}
	if got := core.NormalizeEvidenceContentFormat("", core.EvidenceTypeImage); got != core.EvidenceContentFormatProse {
		t.Fatalf("expected image default=prose, got %q", got)
	}
	if got := core.NormalizeEvidenceContentFormat("PROSE", core.EvidenceTypeText); got != core.EvidenceContentFormatProse {
		t.Fatalf("expected explicit prose, got %q", got)
	}

	// Code language sanitization
	if got := core.SanitizeCodeLanguage("  PowerShell "); got != "powershell" {
		t.Fatalf("expected powershell, got %q", got)
	}
	if got := core.SanitizeCodeLanguage("bash\n```evil"); got != "" {
		t.Fatalf("expected injected language token to be cleared, got %q", got)
	}

	// BuildCompiledReport preserves explicit Finding.EvidenceIDs order
	payload := core.VaultPayload{
		Engagements: []core.Engagement{{ID: "eng-1", Name: "OrderTest"}},
		Evidence: []core.EvidenceItem{
			{ID: "ev-1", EngagementID: "eng-1", FindingID: "f-1", Category: "Web", Title: "First Captured", Type: core.EvidenceTypeText, Content: "step 1", InReport: true},
			{ID: "ev-2", EngagementID: "eng-1", FindingID: "f-1", Category: "Web", Title: "Second Captured", Type: core.EvidenceTypeText, Command: "whoami", CodeLanguage: "bash", Content: "root", InReport: true},
			{ID: "ev-3", EngagementID: "eng-1", FindingID: "f-1", Category: "Web", Title: "Third Extra", Type: core.EvidenceTypeText, ContentFormat: core.EvidenceContentFormatProse, Content: "Prose note.", InReport: true},
		},
		Findings: []core.FindingItem{
			{ID: "f-1", EngagementID: "eng-1", Title: "Finding", Category: "Web", Severity: "high", Status: core.FindingStatusConfirmed, Description: "Desc", EvidenceIDs: []string{"ev-2", "ev-1"}},
		},
	}
	doc, err := core.BuildCompiledReport(core.ReportExportRequest{EngagementID: "eng-1", Format: core.ReportFormatMarkdown}, payload)
	if err != nil {
		t.Fatalf("BuildCompiledReport: %v", err)
	}
	evs := doc.HostSections[0].Findings[0].Evidence
	if len(evs) != 3 || evs[0].ID != "ev-2" || evs[1].ID != "ev-1" || evs[2].ID != "ev-3" {
		t.Fatalf("unexpected evidence ordering: got [%s, %s, %s]", evs[0].ID, evs[1].ID, evs[2].ID)
	}
	if evs[0].Command != "whoami" || evs[0].CodeLanguage != "bash" || evs[0].ContentFormat != core.EvidenceContentFormatCode {
		t.Fatalf("unexpected ev-2 metadata: %+v", evs[0])
	}
	if evs[2].ContentFormat != core.EvidenceContentFormatProse {
		t.Fatalf("expected ev-3 prose format, got %q", evs[2].ContentFormat)
	}
}

func TestTrimTransparentPNGMargins_F30(t *testing.T) {
	// 1. 400x400 transparent PNG containing a centered 200x50 opaque bar -> trimmed to 208x58 (4px pad)
	padded := image.NewNRGBA(image.Rect(0, 0, 400, 400))
	for y := 175; y < 225; y++ {
		for x := 100; x < 300; x++ {
			padded.SetNRGBA(x, y, color.NRGBA{R: 56, G: 189, B: 248, A: 255})
		}
	}
	var paddedBuf bytes.Buffer
	if err := png.Encode(&paddedBuf, padded); err != nil {
		t.Fatalf("encode padded png: %v", err)
	}
	trimmed, w, h, didTrim := core.TrimTransparentPNGMargins(paddedBuf.Bytes())
	if !didTrim || w != 208 || h != 58 {
		t.Fatalf("expected didTrim=true 208x58, got didTrim=%v %dx%d", didTrim, w, h)
	}
	cfg, err := png.DecodeConfig(bytes.NewReader(trimmed))
	if err != nil || cfg.Width != 208 || cfg.Height != 58 {
		t.Fatalf("decoded trimmed png invalid: %dx%d err=%v", cfg.Width, cfg.Height, err)
	}

	// 2. Tightly cropped 200x50 opaque PNG -> untouched
	tight := image.NewNRGBA(image.Rect(0, 0, 200, 50))
	for y := 0; y < 50; y++ {
		for x := 0; x < 200; x++ {
			tight.SetNRGBA(x, y, color.NRGBA{R: 255, G: 255, B: 255, A: 255})
		}
	}
	var tightBuf bytes.Buffer
	_ = png.Encode(&tightBuf, tight)
	_, _, _, didTrim = core.TrimTransparentPNGMargins(tightBuf.Bytes())
	if didTrim {
		t.Fatalf("expected tightly cropped PNG to remain untrimmed")
	}

	// 3. Small 24x16 single-pixel fixture (< 8x8 visible bbox) -> untouched
	tiny := makeTestPNG(24, 16)
	gotTiny, _, _, didTrim := core.TrimTransparentPNGMargins(tiny)
	if didTrim || !bytes.Equal(gotTiny, tiny) {
		t.Fatalf("expected tiny single-pixel PNG fixture to remain byte-identical")
	}

	// 4. Non-PNG bytes -> untouched
	jpegBytes := makeTestJPEG(80, 60)
	gotJPEG, _, _, didTrim := core.TrimTransparentPNGMargins(jpegBytes)
	if didTrim || !bytes.Equal(gotJPEG, jpegBytes) {
		t.Fatalf("expected non-PNG bytes to remain untouched")
	}
}
