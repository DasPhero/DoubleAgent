package core

import (
	"encoding/hex"
	"errors"
	"fmt"
	"math"
	"strings"
)

// DecodeIRMultiProtocol decodes NEC, NEC_EXT, SAMSUNG32, SONY_SIRC (12/15/20-bit), and RC5 IR timings (F-50).
func DecodeIRMultiProtocol(rawUS []int) (protocol, address, command string) {
	if p, a, c := DecodeIRPulseTimings(rawUS); p != "RAW" {
		return p, a, c
	}
	if p, a, c := DecodeSamsung32IR(rawUS); p != "RAW" {
		return p, a, c
	}
	if p, a, c := DecodeSonySircIR(rawUS); p != "RAW" {
		return p, a, c
	}
	if p, a, c := DecodeRC5IR(rawUS); p != "RAW" {
		return p, a, c
	}
	return "RAW", "", ""
}

// DecodeSamsung32IR decodes Samsung 32-bit IR frames (~4500us mark / ~4500us space header + 32 LSB-first bits).
func DecodeSamsung32IR(rawUS []int) (protocol, address, command string) {
	if len(rawUS) < 66 {
		return "RAW", "", ""
	}
	if !withinTolerance(rawUS[0], 4500, 22) || !withinTolerance(rawUS[1], 4500, 22) {
		return "RAW", "", ""
	}
	var bits uint32
	for i := 0; i < 32; i++ {
		mark := rawUS[2+i*2]
		space := rawUS[3+i*2]
		if !withinTolerance(mark, 560, 35) {
			return "RAW", "", ""
		}
		if withinTolerance(space, 1690, 30) {
			bits |= 1 << uint(i)
		} else if !withinTolerance(space, 560, 35) {
			return "RAW", "", ""
		}
	}
	addr := uint8(bits & 0xFF)
	addrRep := uint8((bits >> 8) & 0xFF)
	cmd := uint8((bits >> 16) & 0xFF)
	cmdInv := uint8((bits >> 24) & 0xFF)
	if addr != addrRep || (cmd^cmdInv) != 0xFF {
		return "RAW", "", ""
	}
	return "SAMSUNG32", fmt.Sprintf("0x%02X", addr), fmt.Sprintf("0x%02X", cmd)
}

// EncodeSamsung32IR builds canonical 38 kHz Samsung 32-bit IR microsecond timings.
func EncodeSamsung32IR(addr, cmd uint8) []int {
	frame := uint32(addr) | (uint32(addr) << 8) | (uint32(cmd) << 16) | (uint32(^cmd) << 24)
	pulses := make([]int, 0, 67)
	pulses = append(pulses, 4500, -4500)
	for i := 0; i < 32; i++ {
		pulses = append(pulses, 560)
		if (frame>>uint(i))&1 == 1 {
			pulses = append(pulses, -1690)
		} else {
			pulses = append(pulses, -560)
		}
	}
	pulses = append(pulses, 560)
	return pulses
}

// DecodeSonySircIR decodes Sony SIRC 12-bit, 15-bit, and 20-bit pulse-width-modulated IR frames (2400us/600us header).
func DecodeSonySircIR(rawUS []int) (protocol, address, command string) {
	if len(rawUS) < 25 {
		return "RAW", "", ""
	}
	if !withinTolerance(rawUS[0], 2400, 22) || !withinTolerance(rawUS[1], 600, 35) {
		return "RAW", "", ""
	}
	var bits uint32
	bitCount := 0
	for idx := 2; idx < len(rawUS) && bitCount < 20; idx += 2 {
		mark := rawUS[idx]
		if withinTolerance(mark, 1200, 30) {
			bits |= 1 << uint(bitCount)
		} else if !withinTolerance(mark, 600, 35) {
			break
		}
		bitCount++
		if idx+1 < len(rawUS) {
			space := absInt(rawUS[idx+1])
			if space > 2000 {
				break // inter-frame gap
			}
			if !withinTolerance(space, 600, 40) {
				break
			}
		}
	}
	if bitCount != 12 && bitCount != 15 && bitCount != 20 {
		return "RAW", "", ""
	}
	cmd := uint8(bits & 0x7F)
	addr := uint16((bits >> 7) & ((1 << uint(bitCount-7)) - 1))
	return fmt.Sprintf("SONY_SIRC%d", bitCount), fmt.Sprintf("0x%02X", addr), fmt.Sprintf("0x%02X", cmd)
}

// DecodeRC5IR decodes Philips RC5 Manchester bi-phase 14-bit IR frames (889us half-bit period).
func DecodeRC5IR(rawUS []int) (protocol, address, command string) {
	if len(rawUS) < 16 || len(rawUS) > 32 {
		return "RAW", "", ""
	}
	// Convert mark/space durations into half-bit level stream (1 = mark, 0 = space)
	// Standard RC5 starts with S1=1 (space then mark -> first visible pulse is mark of S1).
	levels := make([]int, 0, 30)
	levels = append(levels, 0) // implicit leading space of S1
	for i, d := range rawUS {
		val := 1
		if d < 0 || (d > 0 && i%2 == 1) {
			val = 0
		}
		ad := absInt(d)
		if withinTolerance(ad, 889, 32) {
			levels = append(levels, val)
		} else if withinTolerance(ad, 1778, 28) {
			levels = append(levels, val, val)
		} else if i == len(rawUS)-1 && ad > 2500 {
			break
		} else {
			return "RAW", "", ""
		}
	}
	if len(levels) < 28 {
		// Trailing space of final '0' bit may be omitted
		if len(levels) == 27 {
			levels = append(levels, 0)
		} else {
			return "RAW", "", ""
		}
	}
	var frame uint16
	for b := 0; b < 14; b++ {
		first := levels[b*2]
		second := levels[b*2+1]
		if first == 0 && second == 1 {
			frame = (frame << 1) | 1
		} else if first == 1 && second == 0 {
			frame = (frame << 1) | 0
		} else {
			return "RAW", "", ""
		}
	}
	// Check S1 == 1
	if (frame>>13)&1 != 1 {
		return "RAW", "", ""
	}
	addr := uint8((frame >> 6) & 0x1F)
	cmd := uint8(frame & 0x3F)
	// Field bit S2 inverted extends command bit 6 in RC5X
	if ((frame >> 12) & 1) == 0 {
		cmd |= 0x40
	}
	return "RC5", fmt.Sprintf("0x%02X", addr), fmt.Sprintf("0x%02X", cmd)
}

// DecodeEV1527SubGHz decodes common 24-bit EV1527 / PT2262 / Princeton OOK Sub-GHz fixed-code frames (F-50).
// Each bit is encoded as short-mark + long-space (0) or long-mark + short-space (1) with ~1:3 ratio.
// Tolerates arbitrary leading gaps, multi-pulse preambles + sync gaps, and repeated multi-frame bursts.
func DecodeEV1527SubGHz(rawUS []int) (protocol, address, command string) {
	if len(rawUS) < 48 {
		return "RAW", "", ""
	}

	// Build candidate start indices:
	// 1) Immediately after any long sync gap (negative space >= 2000 us) — handles multi-pulse preambles of any length.
	// 2) Early offsets 0..32 where rawUS[start] is a positive mark (or unsigned fallback).
	candidates := make([]int, 0, 48)
	seen := make(map[int]bool, 48)
	addCand := func(idx int) {
		if idx < 0 || idx+48 > len(rawUS) || seen[idx] {
			return
		}
		if rawUS[idx] < 0 {
			return
		}
		seen[idx] = true
		candidates = append(candidates, idx)
	}

	for i := 0; i < len(rawUS)-48; i++ {
		if rawUS[i] < 0 && absInt(rawUS[i]) >= 2000 {
			addCand(i + 1)
			if len(candidates) >= 16 {
				break
			}
		}
	}
	maxEarly := len(rawUS) - 48
	if maxEarly > 32 {
		maxEarly = 32
	}
	for start := 0; start <= maxEarly; start++ {
		addCand(start)
	}

	for _, start := range candidates {
		// Estimate unit pulse time T from the first 24 pairs: short ~1T, long ~3T.
		var shorts []int
		validWindow := true
		for i := 0; i < 24; i++ {
			mRaw := rawUS[start+i*2]
			sRaw := rawUS[start+i*2+1]
			if mRaw < 0 || sRaw > 0 {
				// Enforce alternating mark (+), space (-) when signed values are present
				if mRaw < 0 {
					validWindow = false
					break
				}
			}
			m := absInt(mRaw)
			s := absInt(sRaw)
			if m < 100 || m > 2800 || s < 100 || s > 2800 {
				validWindow = false
				break
			}
			if m < s {
				shorts = append(shorts, m)
			} else {
				shorts = append(shorts, s)
			}
		}
		if !validWindow || len(shorts) != 24 {
			continue
		}
		sum := 0
		for _, v := range shorts {
			sum += v
		}
		unitT := float64(sum) / float64(len(shorts))
		if unitT < 120 || unitT > 800 {
			continue
		}

		var code uint32
		ok := true
		for i := 0; i < 24; i++ {
			m := float64(absInt(rawUS[start+i*2]))
			s := float64(absInt(rawUS[start+i*2+1]))
			mShort := math.Abs(m-unitT) <= unitT*0.45
			sShort := math.Abs(s-unitT) <= unitT*0.45
			mLong := m >= unitT*2.0 && m <= unitT*4.4
			sLong := s >= unitT*2.0 && s <= unitT*4.4

			if mShort && sLong {
				code = code << 1 // bit 0
			} else if mLong && sShort {
				code = (code << 1) | 1 // bit 1
			} else {
				ok = false
				break
			}
		}
		if !ok {
			continue
		}
		// EV1527/PT2262 is strictly 24 bits: reject if this 24-bit window is a slice inside a longer
		// 32-bit / 64-bit / 66-bit OOK PWM payload (either preceded OR followed by valid 1:3 data pairs).
		isDataPair := func(idx int) bool {
			if idx < 0 || idx+1 >= len(rawUS) {
				return false
			}
			m := float64(absInt(rawUS[idx]))
			s := float64(absInt(rawUS[idx+1]))
			mShort := math.Abs(m-unitT) <= unitT*0.45
			sShort := math.Abs(s-unitT) <= unitT*0.45
			mLong := m >= unitT*2.0 && m <= unitT*4.4
			sLong := s >= unitT*2.0 && s <= unitT*4.4
			return (mShort && sLong) || (mLong && sShort)
		}
		if start >= 2 && isDataPair(start-2) {
			continue
		}
		afterIdx := start + 48
		if isDataPair(afterIdx) && isDataPair(afterIdx+2) {
			continue
		}
		addr := (code >> 4) & 0xFFFFF
		key := code & 0xF
		return "EV1527", fmt.Sprintf("0x%05X", addr), fmt.Sprintf("0x%X", key)
	}
	return "RAW", "", ""
}

// EncodeEV1527SubGHz builds canonical 24-bit EV1527 / PT2262 OOK microsecond timings (default unitT = 350us).
func EncodeEV1527SubGHz(addr20 uint32, key4 uint8, unitT int) []int {
	if unitT < 150 || unitT > 750 {
		unitT = 350
	}
	code := ((addr20 & 0xFFFFF) << 4) | uint32(key4&0xF)
	pulses := make([]int, 0, 50)
	for i := 23; i >= 0; i-- {
		if (code>>uint(i))&1 == 1 {
			pulses = append(pulses, unitT*3, -unitT)
		} else {
			pulses = append(pulses, unitT, -(unitT * 3))
		}
	}
	// Trailing sync pulse (1T mark + 31T space)
	pulses = append(pulses, unitT, -(unitT * 31))
	return pulses
}

// TrimSignalCapture crops a timing capture to the inclusive pulse index range [startIdx, endIdx]
// and re-runs normalization & protocol decoding (F-50).
func TrimSignalCapture(cap SignalCapture, startIdx, endIdx int) (SignalCapture, error) {
	n := len(cap.RawTimingsUS)
	if n == 0 {
		return SignalCapture{}, errors.New("capture contains no raw microsecond timings to trim")
	}
	if startIdx < 0 {
		startIdx = 0
	}
	if endIdx < 0 || endIdx >= n {
		endIdx = n - 1
	}
	if startIdx >= endIdx {
		return SignalCapture{}, fmt.Errorf("invalid trim range [%d..%d] (start must be < end)", startIdx, endIdx)
	}
	sliced := make([]int, endIdx-startIdx+1)
	copy(sliced, cap.RawTimingsUS[startIdx:endIdx+1])

	trimmed := cap
	trimmed.RawTimingsUS = sliced
	trimmed.Protocol = ""
	trimmed.Address = ""
	trimmed.Command = ""
	if trimmed.Name != "" && !strings.HasSuffix(trimmed.Name, " (trimmed)") {
		trimmed.Name = trimmed.Name + " (trimmed)"
	}
	return NormalizeSignalCapture(trimmed), nil
}

// AutoTrimSignalCapture removes leading/trailing long idle gaps (> 18 ms) or glitch pulses (< 50 us)
// to isolate the primary burst before replay or saving (F-50).
func AutoTrimSignalCapture(cap SignalCapture) (SignalCapture, error) {
	n := len(cap.RawTimingsUS)
	if n < 4 {
		return SignalCapture{}, errors.New("capture has too few pulses for auto-trim")
	}
	start := 0
	for start < n-2 {
		v := absInt(cap.RawTimingsUS[start])
		if v < 50 || v > 18000 || cap.RawTimingsUS[start] < 0 {
			start++
			continue
		}
		break
	}
	end := n - 1
	for end > start+2 {
		v := absInt(cap.RawTimingsUS[end])
		if v < 50 || v > 18000 {
			end--
			continue
		}
		break
	}
	if start >= end {
		return cap, nil
	}
	return TrimSignalCapture(cap, start, end)
}

// SdrSweepConfig configures a wideband stepped RTL-SDR range sweep across arbitrary start..stop MHz (F-50).
type SdrSweepConfig struct {
	StartFreqMHz float64 `json:"startFreqMHz"`
	StopFreqMHz  float64 `json:"stopFreqMHz"`
	StepMHz      float64 `json:"stepMHz"`
	SampleRateHz int     `json:"sampleRateHz"`
	Source       string  `json:"source"` // "rtl_sdr" | "rtl_tcp" | "sim"
	TcpAddr      string  `json:"tcpAddr,omitempty"`
}

// SdrSweepPoint represents one peak-detected frequency window during a wideband sweep.
type SdrSweepPoint struct {
	FreqMHz  float64 `json:"freqMHz"`
	PeakDB   float64 `json:"peakDb"`
	NoiseDB  float64 `json:"noiseDb"`
	SnrDB    float64 `json:"snrDb"`
}

// SdrSweepResult aggregates stepped sweep power bins and top detected carrier peaks (F-50).
type SdrSweepResult struct {
	StartFreqMHz float64         `json:"startFreqMHz"`
	StopFreqMHz  float64         `json:"stopFreqMHz"`
	StepMHz      float64         `json:"stepMHz"`
	Source       string          `json:"source"`
	Points       []SdrSweepPoint `json:"points"`
	TopPeaks     []SdrSweepPoint `json:"topPeaks"`
	Summary      string          `json:"summary"`
}

// ValidateSdrSweepConfig normalizes and bounds a stepped RTL-SDR sweep request.
func ValidateSdrSweepConfig(cfg SdrSweepConfig) (SdrSweepConfig, error) {
	if cfg.StartFreqMHz < 24.0 || cfg.StartFreqMHz > 1700.0 {
		return cfg, errors.New("start frequency must be between 24 and 1700 MHz")
	}
	if cfg.StopFreqMHz <= cfg.StartFreqMHz || cfg.StopFreqMHz > 1700.0 {
		return cfg, errors.New("stop frequency must be greater than start frequency and <= 1700 MHz")
	}
	if cfg.StopFreqMHz-cfg.StartFreqMHz > 100.0 {
		return cfg, errors.New("sweep span cannot exceed 100 MHz per run")
	}
	if cfg.SampleRateHz <= 0 {
		cfg.SampleRateHz = 2048000
	}
	if cfg.StepMHz <= 0 {
		cfg.StepMHz = 1.6
	}
	if cfg.StepMHz < 0.25 {
		cfg.StepMHz = 0.25
	}
	src := strings.ToLower(strings.TrimSpace(cfg.Source))
	if src == "" {
		src = "sim"
	}
	if src != "rtl_sdr" && src != "rtl_tcp" && src != "sim" {
		return cfg, fmt.Errorf("unsupported sweep source %q", cfg.Source)
	}
	cfg.Source = src
	if cfg.Source == "rtl_tcp" && strings.TrimSpace(cfg.TcpAddr) == "" {
		cfg.TcpAddr = "127.0.0.1:1234"
	}
	return cfg, nil
}

// MifareSectorDump holds decoded blocks and recovered key metadata for one MIFARE Classic sector (F-50).
type MifareSectorDump struct {
	Sector int      `json:"sector"`
	KeyA   string   `json:"keyA,omitempty"`
	KeyB   string   `json:"keyB,omitempty"`
	Access string   `json:"access,omitempty"`
	Blocks []string `json:"blocks"` // 4 (or 16 for 4K high sectors) 16-byte hex strings
	Locked bool     `json:"locked,omitempty"`
}

// MifareDumpResult holds a PN532 MIFARE Classic 1K/4K sector dump (F-50).
type MifareDumpResult struct {
	UID             string             `json:"uid"`
	ATQA            string             `json:"atqa"`
	SAK             string             `json:"sak"`
	CardType        string             `json:"cardType"` // "MIFARE Classic 1K" | "MIFARE Classic 4K"
	TotalSectors    int                `json:"totalSectors"`
	UnlockedSectors int                `json:"unlockedSectors"`
	KeysTested      int                `json:"keysTested"`
	Sectors         []MifareSectorDump `json:"sectors"`
	MfdHex          string             `json:"mfdHex"` // flat hex dump suitable for .mfd export
	Summary         string             `json:"summary"`
}

// MifareWriteMagicRequest writes Block 0 (UID+BCC+SAK+ATQA) or full sector dump to a Gen1A / Gen2 CUID Magic Card (F-50).
type MifareWriteMagicRequest struct {
	MagicType    string   `json:"magicType"` // "gen2_cuid" | "gen1a_backdoor"
	Block0Hex    string   `json:"block0Hex"` // 16-byte (32 hex chars) manufacturer block
	SectorBlocks []string `json:"sectorBlocks,omitempty"`
	ConfirmWrite bool     `json:"confirmWrite"`
}

// DefaultMifareKeys returns well-known public factory/transport MIFARE Classic 6-byte keys.
func DefaultMifareKeys() []string {
	return []string{
		"FFFFFFFFFFFF",
		"A0A1A2A3A4A5",
		"D3F7D3F7D3F7",
		"000000000000",
		"B0B1B2B3B4B5",
		"4D3A99C351DD",
		"1A982C7E459A",
		"AABBCCDDEEFF",
	}
}

// ComputeMifareBlock0BCC calculates the mandatory 4-byte UID XOR checksum (BCC) for MIFARE Classic Block 0.
func ComputeMifareBlock0BCC(uid4 []byte) (byte, error) {
	if len(uid4) != 4 {
		return 0, errors.New("4-byte UID required for MIFARE Classic BCC calculation")
	}
	return uid4[0] ^ uid4[1] ^ uid4[2] ^ uid4[3], nil
}

// ValidateMifareMagicWrite validates confirmation, magic card type, 16-byte Block 0 length, and BCC checksum (F-50).
// A wrong BCC in Block 0 permanently bricks most magic cards — strict verification prevents accidental bricks.
func ValidateMifareMagicWrite(req MifareWriteMagicRequest) (string, error) {
	if !req.ConfirmWrite {
		return "", errors.New("explicit write confirmation is required before writing a MIFARE Magic Card")
	}
	mt := strings.ToLower(strings.TrimSpace(req.MagicType))
	if mt != "gen2_cuid" && mt != "gen1a_backdoor" {
		return "", fmt.Errorf("unsupported magic card type %q (expected gen2_cuid or gen1a_backdoor)", req.MagicType)
	}
	clean := strings.ToUpper(strings.ReplaceAll(strings.ReplaceAll(strings.TrimSpace(req.Block0Hex), " ", ""), ":", ""))
	raw, err := hex.DecodeString(clean)
	if err != nil || len(raw) != 16 {
		return "", errors.New("Block 0 must be exactly 16 bytes (32 hex characters)")
	}
	expectedBCC, err := ComputeMifareBlock0BCC(raw[:4])
	if err != nil {
		return "", err
	}
	if raw[4] != expectedBCC {
		return "", fmt.Errorf("Block 0 BCC mismatch: got 0x%02X, expected 0x%02X (refusing write to prevent bricking magic card)", raw[4], expectedBCC)
	}
	return clean, nil
}

// FormatMifareDumpHex joins all sector blocks into a readable annotated hex dump for Vault/Evidence export.
func FormatMifareDumpHex(dump MifareDumpResult) string {
	var b strings.Builder
	b.WriteString(fmt.Sprintf("# %s — UID %s (ATQA %s / SAK %s)\n", dump.CardType, dump.UID, dump.ATQA, dump.SAK))
	b.WriteString(fmt.Sprintf("# Unlocked: %d/%d sectors\n", dump.UnlockedSectors, dump.TotalSectors))
	for _, sec := range dump.Sectors {
		status := fmt.Sprintf("KeyA=%s", sec.KeyA)
		if sec.Locked {
			status = "LOCKED"
		}
		b.WriteString(fmt.Sprintf("\n[Sector %02d] %s\n", sec.Sector, status))
		for bi, blk := range sec.Blocks {
			b.WriteString(fmt.Sprintf("  B%02d: %s\n", bi, blk))
		}
	}
	return b.String()
}
