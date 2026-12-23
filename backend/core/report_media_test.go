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
