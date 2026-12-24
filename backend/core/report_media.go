package core

import (
	"bytes"
	"encoding/base64"
	"encoding/binary"
	"errors"
	"fmt"
	"image"
	"image/draw"
	"image/gif"
	"image/jpeg"
	"image/png"
	"strings"
)

// MaxEvidenceImageBytes caps decoded screenshot evidence payloads at 8 MiB per image (F-18, F-30).
const MaxEvidenceImageBytes = 8 << 20

var (
	pngMagic  = []byte{0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A}
	jpegMagic = []byte{0xFF, 0xD8, 0xFF}
	gif87a    = []byte("GIF87a")
	gif89a    = []byte("GIF89a")
)

// StripImageDataURIPrefix removes an optional "data:image/...;base64," prefix from a base64 image string.
// SVG data URIs are explicitly rejected before decoding.
func StripImageDataURIPrefix(raw string) (string, error) {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return "", errors.New("image data is empty")
	}
	if strings.HasPrefix(strings.ToLower(trimmed), "data:") {
		commaIdx := strings.IndexByte(trimmed, ',')
		if commaIdx < 0 {
			return "", errors.New("invalid image data URI")
		}
		header := strings.ToLower(trimmed[:commaIdx])
		if strings.Contains(header, "svg") {
			return "", errors.New("SVG image evidence is rejected for security; use PNG, JPEG, GIF, or WebP")
		}
		if !strings.HasPrefix(header, "data:image/") || !strings.HasSuffix(header, ";base64") {
			return "", errors.New("unsupported image data URI format; expected base64 PNG, JPEG, GIF, or WebP")
		}
		trimmed = strings.TrimSpace(trimmed[commaIdx+1:])
	}
	return trimmed, nil
}

// SelectedVaultImage holds a validated raster image selected from disk via the native OS file picker (F-18, F-30).
type SelectedVaultImage struct {
	Base64   string `json:"base64"`
	MimeType string `json:"mimeType"`
	Width    int    `json:"width"`
	Height   int    `json:"height"`
	FileName string `json:"fileName"`
}

// ValidateAndNormalizeEvidenceImageBytes verifies size limits and magic bytes on raw image bytes,
// extracts dimensions, rejects SVG/HTML/arbitrary binaries, and returns canonical base64 (F-18, F-30).
func ValidateAndNormalizeEvidenceImageBytes(raw []byte) (cleanB64 string, mime string, width int, height int, rawBytes []byte, err error) {
	if len(raw) == 0 {
		return "", "", 0, 0, nil, errors.New("image payload is empty")
	}
	if len(raw) > MaxEvidenceImageBytes {
		return "", "", 0, 0, nil, fmt.Errorf("image exceeds maximum allowed size of %d MiB", MaxEvidenceImageBytes>>20)
	}

	// Explicitly guard against SVG/XML/HTML payloads even if disguised without a data URI header.
	headCheck := strings.ToLower(strings.TrimSpace(string(raw[:min(len(raw), 256)])))
	if strings.HasPrefix(headCheck, "<svg") || strings.HasPrefix(headCheck, "<?xml") || strings.HasPrefix(headCheck, "<!doctype html") || strings.HasPrefix(headCheck, "<html") {
		return "", "", 0, 0, nil, errors.New("SVG/HTML payloads are not permitted as image evidence")
	}

	switch {
	case bytes.HasPrefix(raw, pngMagic):
		cfg, decErr := png.DecodeConfig(bytes.NewReader(raw))
		if decErr != nil || cfg.Width <= 0 || cfg.Height <= 0 {
			return "", "", 0, 0, nil, errors.New("corrupted or invalid PNG screenshot")
		}
		mime = "image/png"
		width = cfg.Width
		height = cfg.Height

	case bytes.HasPrefix(raw, jpegMagic):
		cfg, decErr := jpeg.DecodeConfig(bytes.NewReader(raw))
		if decErr != nil || cfg.Width <= 0 || cfg.Height <= 0 {
			return "", "", 0, 0, nil, errors.New("corrupted or invalid JPEG screenshot")
		}
		mime = "image/jpeg"
		width = cfg.Width
		height = cfg.Height

	case bytes.HasPrefix(raw, gif87a) || bytes.HasPrefix(raw, gif89a):
		cfg, decErr := gif.DecodeConfig(bytes.NewReader(raw))
		if decErr != nil || cfg.Width <= 0 || cfg.Height <= 0 {
			return "", "", 0, 0, nil, errors.New("corrupted or invalid GIF screenshot")
		}
		mime = "image/gif"
		width = cfg.Width
		height = cfg.Height

	case len(raw) >= 12 && string(raw[0:4]) == "RIFF" && string(raw[8:12]) == "WEBP":
		w, h, wErr := parseWebPDimensions(raw)
		if wErr != nil || w <= 0 || h <= 0 {
			return "", "", 0, 0, nil, fmt.Errorf("corrupted or invalid WebP screenshot: %w", wErr)
		}
		mime = "image/webp"
		width = w
		height = h

	default:
		return "", "", 0, 0, nil, errors.New("unsupported image format; only PNG, JPEG, GIF, and WebP magic bytes are allowed")
	}

	return base64.StdEncoding.EncodeToString(raw), mime, width, height, raw, nil
}

// ValidateAndNormalizeEvidenceImage decodes base64 image data, verifies size limits and magic bytes,
// extracts dimensions, and rejects SVG/HTML/arbitrary binaries (F-18, F-30).
func ValidateAndNormalizeEvidenceImage(rawBase64 string, mimeHint string) (cleanB64 string, mime string, width int, height int, rawBytes []byte, err error) {
	lowerHint := strings.ToLower(strings.TrimSpace(mimeHint))
	if strings.Contains(lowerHint, "svg") {
		return "", "", 0, 0, nil, errors.New("SVG image evidence is rejected for security; use PNG, JPEG, GIF, or WebP")
	}

	b64Body, err := StripImageDataURIPrefix(rawBase64)
	if err != nil {
		return "", "", 0, 0, nil, err
	}

	// Remove embedded whitespace/newlines common in clipboard or wrapped base64.
	var compact strings.Builder
	compact.Grow(len(b64Body))
	for i := 0; i < len(b64Body); i++ {
		ch := b64Body[i]
		if ch == ' ' || ch == '\n' || ch == '\r' || ch == '\t' {
			continue
		}
		compact.WriteByte(ch)
	}
	compactStr := compact.String()
	if compactStr == "" {
		return "", "", 0, 0, nil, errors.New("image data is empty")
	}
	if base64.StdEncoding.DecodedLen(len(compactStr)) > MaxEvidenceImageBytes+64 {
		return "", "", 0, 0, nil, fmt.Errorf("image exceeds maximum allowed size of %d MiB", MaxEvidenceImageBytes>>20)
	}

	raw, err := base64.StdEncoding.DecodeString(compactStr)
	if err != nil {
		raw, err = base64.RawStdEncoding.DecodeString(compactStr)
		if err != nil {
			return "", "", 0, 0, nil, fmt.Errorf("invalid base64 image payload: %w", err)
		}
	}
	if len(raw) == 0 {
		return "", "", 0, 0, nil, errors.New("decoded image payload is empty")
	}
	return ValidateAndNormalizeEvidenceImageBytes(raw)
}

// parseWebPDimensions extracts pixel dimensions from VP8X, VP8L, or VP8 WebP containers in pure Go.
func parseWebPDimensions(data []byte) (int, int, error) {
	if len(data) < 20 {
		return 0, 0, errors.New("buffer too short")
	}
	offset := 12
	for offset+8 <= len(data) {
		fourCC := string(data[offset : offset+4])
		chunkSize := int(binary.LittleEndian.Uint32(data[offset+4 : offset+8]))
		payloadStart := offset + 8
		if payloadStart > len(data) || chunkSize < 0 {
			break
		}
		payload := data[payloadStart:]
		switch fourCC {
		case "VP8X":
			if len(payload) < 10 {
				return 0, 0, errors.New("truncated VP8X chunk")
			}
			w := 1 + int(payload[4]) + (int(payload[5]) << 8) + (int(payload[6]) << 16)
			h := 1 + int(payload[7]) + (int(payload[8]) << 8) + (int(payload[9]) << 16)
			return w, h, nil
		case "VP8L":
			if len(payload) < 5 || payload[0] != 0x2F {
				return 0, 0, errors.New("invalid VP8L header")
			}
			bits := binary.LittleEndian.Uint32(payload[1:5])
			w := int(bits&0x3FFF) + 1
			h := int((bits>>14)&0x3FFF) + 1
			return w, h, nil
		case "VP8 ":
			if len(payload) < 10 {
				return 0, 0, errors.New("truncated VP8 chunk")
			}
			// Keyframe signature 0x9D 0x01 0x2A at payload[3:6].
			if payload[3] != 0x9D || payload[4] != 0x01 || payload[5] != 0x2A {
				return 0, 0, errors.New("invalid VP8 keyframe signature")
			}
			w := int(binary.LittleEndian.Uint16(payload[6:8]) & 0x3FFF)
			h := int(binary.LittleEndian.Uint16(payload[8:10]) & 0x3FFF)
			return w, h, nil
		}
		step := chunkSize + (chunkSize & 1)
		offset = payloadStart + step
	}
	return 0, 0, errors.New("no WebP image header chunk found")
}

// IsAllowedEvidenceImageMime returns true only for raster formats safe to embed in reports.
func IsAllowedEvidenceImageMime(mime string) bool {
	switch strings.ToLower(strings.TrimSpace(mime)) {
	case "image/png", "image/jpeg", "image/gif", "image/webp":
		return true
	default:
		return false
	}
}

// TrimTransparentPNGMargins losslessly crops empty transparent padding around PNG logos (F-30).
// Small images (< 8x8 visible bounds) and images with < 10% padding are returned untouched.
func TrimTransparentPNGMargins(raw []byte) (trimmed []byte, width int, height int, didTrim bool) {
	if !bytes.HasPrefix(raw, pngMagic) {
		return raw, 0, 0, false
	}
	img, err := png.Decode(bytes.NewReader(raw))
	if err != nil {
		return raw, 0, 0, false
	}
	bounds := img.Bounds()
	origW, origH := bounds.Dx(), bounds.Dy()
	if origW <= 0 || origH <= 0 || origW*origH > 25_000_000 {
		return raw, origW, origH, false
	}

	minX, minY := bounds.Max.X, bounds.Max.Y
	maxX, maxY := bounds.Min.X-1, bounds.Min.Y-1
	for y := bounds.Min.Y; y < bounds.Max.Y; y++ {
		for x := bounds.Min.X; x < bounds.Max.X; x++ {
			_, _, _, a := img.At(x, y).RGBA()
			if a > 0 {
				if x < minX {
					minX = x
				}
				if y < minY {
					minY = y
				}
				if x > maxX {
					maxX = x
				}
				if y > maxY {
					maxY = y
				}
			}
		}
	}
	if maxX < minX || maxY < minY {
		return raw, origW, origH, false
	}
	cropW := maxX - minX + 1
	cropH := maxY - minY + 1
	if cropW < 8 || cropH < 8 {
		return raw, origW, origH, false
	}
	if cropW*10 > origW*9 && cropH*10 > origH*9 {
		return raw, origW, origH, false
	}

	const pad = 4
	x0 := max(bounds.Min.X, minX-pad)
	y0 := max(bounds.Min.Y, minY-pad)
	x1 := min(bounds.Max.X, maxX+1+pad)
	y1 := min(bounds.Max.Y, maxY+1+pad)
	newW, newH := x1-x0, y1-y0
	if newW >= origW && newH >= origH {
		return raw, origW, origH, false
	}

	dst := image.NewNRGBA(image.Rect(0, 0, newW, newH))
	draw.Draw(dst, dst.Bounds(), img, image.Point{X: x0, Y: y0}, draw.Src)
	var buf bytes.Buffer
	if encErr := png.Encode(&buf, dst); encErr != nil {
		return raw, origW, origH, false
	}
	return buf.Bytes(), newW, newH, true
}

// NormalizeReportLogo validates a report branding logo and losslessly trims excess transparent PNG margins (F-30).
func NormalizeReportLogo(rawBase64 string, mimeHint string) (cleanB64 string, mime string, width int, height int, rawBytes []byte, err error) {
	cleanB64, mime, width, height, rawBytes, err = ValidateAndNormalizeEvidenceImage(rawBase64, mimeHint)
	if err != nil || mime != "image/png" {
		return cleanB64, mime, width, height, rawBytes, err
	}
	if trimmed, tw, th, didTrim := TrimTransparentPNGMargins(rawBytes); didTrim {
		return base64.StdEncoding.EncodeToString(trimmed), mime, tw, th, trimmed, nil
	}
	return cleanB64, mime, width, height, rawBytes, nil
}

// ImageFileExtension maps a verified raster MIME type to a safe lowercase file extension.
func ImageFileExtension(mime string) string {
	switch strings.ToLower(strings.TrimSpace(mime)) {
	case "image/jpeg":
		return "jpg"
	case "image/gif":
		return "gif"
	case "image/webp":
		return "webp"
	default:
		return "png"
	}
}
