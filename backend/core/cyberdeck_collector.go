package core

import (
	"errors"
	"fmt"
	"math"
	"path"
	"strings"
)

// CollectorConfig defines autonomous MicroSD field-recorder settings stored in /collector.json (F-50).
type CollectorConfig struct {
	AutoStartNoUsbMs  int       `json:"autoStartNoUsbMs"`
	SubGhzEnabled     bool      `json:"subGhzEnabled"`
	SubGhzFreqsMHz    []float64 `json:"subGhzFreqsMHz"`
	SubGhzDwellMs     int       `json:"subGhzDwellMs"`
	SubGhzRssiSquelch int       `json:"subGhzRssiSquelch"`
	SubGhzMinEdges    int       `json:"subGhzMinEdges"`
	SubGhzSilenceMs   int       `json:"subGhzSilenceMs"`
	SubGhzModulation  string    `json:"subGhzModulation"`
	IrEnabled         bool      `json:"irEnabled"`
	LoRaEnabled       bool      `json:"loRaEnabled"`
	LoRaFreqMHz       float64   `json:"loRaFreqMHz"`
	LoRaSF            int       `json:"loRaSF"`
	RfidNfcEnabled    bool      `json:"rfidNfcEnabled"`
	WifiIntervalSec   int       `json:"wifiIntervalSec"`
}

// CollectorCounts tracks logged artifacts in the active collector session.
type CollectorCounts struct {
	SubGhz int `json:"subghz"`
	IR     int `json:"ir"`
	LoRa   int `json:"lora"`
	RFID   int `json:"rfid"`
	Wifi   int `json:"wifi"`
}

// CollectorStatus summarizes MicroSD and autonomous field-recorder state on the deck (F-50).
type CollectorStatus struct {
	Supported     bool            `json:"supported"`
	Active        bool            `json:"active"`
	Mode          string          `json:"mode"` // "bridge" | "collector"
	SdMounted     bool            `json:"sdMounted"`
	SdCsPin       int             `json:"sdCsPin"`
	FreeMB        int             `json:"freeMB"`
	TotalMB       int             `json:"totalMB"`
	ActiveSession string          `json:"activeSession"`
	Counts        CollectorCounts `json:"counts"`
	Config        CollectorConfig `json:"config"`
	LastError     string          `json:"lastError,omitempty"`
}

// CollectorSdEntry describes one file or directory on the deck MicroSD card.
type CollectorSdEntry struct {
	Name     string `json:"name"`
	Path     string `json:"path"`
	Size     int64  `json:"size"`
	IsDir    bool   `json:"isDir"`
	Category string `json:"category,omitempty"`
}

// CollectorImportResult returns imported signal captures or parsed log content from an SD file.
type CollectorImportResult struct {
	Path     string          `json:"path"`
	Kind     string          `json:"kind"` // "signal" | "jsonl" | "text"
	Captures []SignalCapture `json:"captures,omitempty"`
	RawText  string          `json:"rawText,omitempty"`
	Records  int             `json:"records"`
	Summary  string          `json:"summary"`
}

// DefaultCollectorConfig returns safe, field-tested defaults for autonomous collection.
func DefaultCollectorConfig() CollectorConfig {
	return CollectorConfig{
		AutoStartNoUsbMs:  3000,
		SubGhzEnabled:     true,
		SubGhzFreqsMHz:    []float64{433.92, 868.35},
		SubGhzDwellMs:     400,
		SubGhzRssiSquelch: -75,
		SubGhzMinEdges:    20,
		SubGhzSilenceMs:   250,
		SubGhzModulation:  "OOK",
		IrEnabled:         true,
		LoRaEnabled:       false,
		LoRaFreqMHz:       868.1,
		LoRaSF:            7,
		RfidNfcEnabled:    true,
		WifiIntervalSec:   15,
	}
}

// NormalizeCollectorConfig clamps every numeric field to safe hardware limits.
func NormalizeCollectorConfig(in CollectorConfig) CollectorConfig {
	def := DefaultCollectorConfig()
	out := in

	if out.AutoStartNoUsbMs < 0 {
		out.AutoStartNoUsbMs = 0
	}
	if out.AutoStartNoUsbMs > 60000 {
		out.AutoStartNoUsbMs = 60000
	}

	cleanedFreqs := make([]float64, 0, len(out.SubGhzFreqsMHz))
	for _, f := range out.SubGhzFreqsMHz {
		if math.IsNaN(f) || math.IsInf(f, 0) {
			continue
		}
		if (f >= 300 && f <= 348) || (f >= 387 && f <= 464) || (f >= 779 && f <= 928) {
			cleanedFreqs = append(cleanedFreqs, math.Round(f*100)/100)
		}
		if len(cleanedFreqs) >= 6 {
			break
		}
	}
	if len(cleanedFreqs) == 0 {
		cleanedFreqs = def.SubGhzFreqsMHz
	}
	out.SubGhzFreqsMHz = cleanedFreqs

	if out.SubGhzDwellMs < 150 {
		out.SubGhzDwellMs = def.SubGhzDwellMs
	}
	if out.SubGhzDwellMs > 5000 {
		out.SubGhzDwellMs = 5000
	}
	if out.SubGhzRssiSquelch == 0 {
		out.SubGhzRssiSquelch = def.SubGhzRssiSquelch
	}
	if out.SubGhzRssiSquelch < -105 {
		out.SubGhzRssiSquelch = -105
	}
	if out.SubGhzRssiSquelch > -30 {
		out.SubGhzRssiSquelch = -30
	}
	if out.SubGhzMinEdges < 8 {
		out.SubGhzMinEdges = def.SubGhzMinEdges
	}
	if out.SubGhzMinEdges > 200 {
		out.SubGhzMinEdges = 200
	}
	if out.SubGhzSilenceMs < 50 {
		out.SubGhzSilenceMs = def.SubGhzSilenceMs
	}
	if out.SubGhzSilenceMs > 2000 {
		out.SubGhzSilenceMs = 2000
	}
	if strings.EqualFold(strings.TrimSpace(out.SubGhzModulation), "2-FSK") {
		out.SubGhzModulation = "2-FSK"
	} else {
		out.SubGhzModulation = "OOK"
	}

	if out.LoRaFreqMHz < 410 || out.LoRaFreqMHz > 930 {
		out.LoRaFreqMHz = def.LoRaFreqMHz
	}
	if out.LoRaSF < 7 || out.LoRaSF > 12 {
		out.LoRaSF = def.LoRaSF
	}
	if out.WifiIntervalSec < 0 {
		out.WifiIntervalSec = 0
	}
	if out.WifiIntervalSec > 600 {
		out.WifiIntervalSec = 600
	}

	return out
}

// ValidateCollectorSdPath sanitizes and authorizes MicroSD paths to prevent traversal or system-file deletion.
func ValidateCollectorSdPath(rawPath string, allowDelete bool) (string, error) {
	p := strings.TrimSpace(rawPath)
	if p == "" {
		if allowDelete {
			return "", errors.New("delete path cannot be empty")
		}
		return "/captures", nil
	}
	if strings.ContainsRune(p, '\\') || strings.ContainsRune(p, '\x00') {
		return "", errors.New("invalid characters in SD path")
	}
	for _, r := range p {
		if r < 0x20 || r == 0x7f {
			return "", errors.New("control characters are not allowed in SD path")
		}
	}
	if !strings.HasPrefix(p, "/") {
		return "", errors.New("SD path must be absolute (start with '/')")
	}
	for _, seg := range strings.Split(p, "/") {
		if seg == ".." {
			return "", errors.New("path traversal ('..') is forbidden")
		}
	}
	cleaned := path.Clean(p)
	if allowDelete {
		if !strings.HasPrefix(cleaned, "/captures/") || cleaned == "/captures" {
			return "", fmt.Errorf("delete is restricted to paths strictly inside /captures/ (got %q)", cleaned)
		}
		return cleaned, nil
	}
	if cleaned != "/" && cleaned != "/collector.json" && cleaned != "/captures" && !strings.HasPrefix(cleaned, "/captures/") {
		return "", fmt.Errorf("SD access is restricted to /captures and /collector.json (got %q)", cleaned)
	}
	return cleaned, nil
}

// ClassifyCollectorSdEntry assigns a UI category badge to an SD file or folder.
func ClassifyCollectorSdEntry(p string, isDir bool) string {
	lower := strings.ToLower(p)
	base := path.Base(lower)
	if isDir {
		if strings.HasPrefix(base, "session_") {
			return "session"
		}
		switch base {
		case "subghz", "ir", "lora", "rfid", "wireless":
			return base
		}
		if strings.Contains(lower, "/subghz/") {
			return "subghz"
		}
		return "dir"
	}
	switch {
	case strings.Contains(lower, "/subghz/") || (strings.HasSuffix(base, ".sub") && !strings.Contains(lower, "/ir/")):
		return "subghz"
	case strings.Contains(lower, "/ir/") || strings.HasSuffix(base, ".ir"):
		return "ir"
	case strings.Contains(lower, "/lora/"):
		return "lora"
	case strings.Contains(lower, "/rfid/"):
		return "rfid"
	case strings.Contains(lower, "/wireless/"):
		return "wireless"
	default:
		return "meta"
	}
}
