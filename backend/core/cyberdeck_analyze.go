package core

import (
	"errors"
	"fmt"
	"math"
	"sort"
	"strconv"
	"strings"
)

// SignalTimingStats summarizes electrical timing metrics of a captured pulse train for 2 · ANALYZE (F-50).
type SignalTimingStats struct {
	PulseCount       int     `json:"pulseCount"`
	DurationMS       float64 `json:"durationMs"`
	MarkCount        int     `json:"markCount"`
	SpaceCount       int     `json:"spaceCount"`
	MarkMinUS        int     `json:"markMinUs"`
	MarkAvgUS        int     `json:"markAvgUs"`
	MarkMaxUS        int     `json:"markMaxUs"`
	SpaceMinUS       int     `json:"spaceMinUs"`
	SpaceAvgUS       int     `json:"spaceAvgUs"`
	SpaceMaxUS       int     `json:"spaceMaxUs"`
	DutyPercent      float64 `json:"dutyPercent"`
	EstBitrateBps    int     `json:"estBitrateBps"`
	Has38kHzCarrier  bool    `json:"has38kHzCarrier"`
	RawPreview       string  `json:"rawPreview"`
}

// ComputeSignalTimingStats extracts min/avg/max mark/space durations, duty cycle, and carrier hints (F-50).
func ComputeSignalTimingStats(cap SignalCapture) SignalTimingStats {
	raw := cap.RawTimingsUS
	if len(raw) == 0 {
		return SignalTimingStats{}
	}

	var markSum, spaceSum, totalUS int64
	markMin, spaceMin := math.MaxInt, math.MaxInt
	markMax, spaceMax := 0, 0
	markCount, spaceCount := 0, 0
	shortCarrierHits := 0

	var previewParts []string
	for i, v := range raw {
		dur := absInt(v)
		isMark := v > 0 || (v == 0 && i%2 == 0)
		totalUS += int64(dur)
		if isMark {
			markCount++
			markSum += int64(dur)
			if dur < markMin {
				markMin = dur
			}
			if dur > markMax {
				markMax = dur
			}
		} else {
			spaceCount++
			spaceSum += int64(dur)
			if dur < spaceMin {
				spaceMin = dur
			}
			if dur > spaceMax {
				spaceMax = dur
			}
		}
		if dur >= 6 && dur <= 22 {
			shortCarrierHits++
		}
		if i < 24 {
			if isMark {
				previewParts = append(previewParts, fmt.Sprintf("+%d", dur))
			} else {
				previewParts = append(previewParts, fmt.Sprintf("-%d", dur))
			}
		}
	}

	if markCount == 0 {
		markMin = 0
	}
	if spaceCount == 0 {
		spaceMin = 0
	}
	markAvg := 0
	if markCount > 0 {
		markAvg = int(math.Round(float64(markSum) / float64(markCount)))
	}
	spaceAvg := 0
	if spaceCount > 0 {
		spaceAvg = int(math.Round(float64(spaceSum) / float64(spaceCount)))
	}

	duty := 0.0
	if totalUS > 0 {
		duty = math.Round((float64(markSum)*100.0/float64(totalUS))*10) / 10
	}

	// Estimate elementary symbol rate from shortest non-glitch pulse (>= 20 us)
	minSym := math.MaxInt
	for _, v := range raw {
		d := absInt(v)
		if d >= 20 && d < minSym {
			minSym = d
		}
	}
	estBps := 0
	if minSym < math.MaxInt && minSym > 0 {
		estBps = int(math.Round(1_000_000.0 / float64(minSym)))
	}

	suffix := ""
	if len(raw) > 24 {
		suffix = fmt.Sprintf(" ... (+%d more)", len(raw)-24)
	}

	return SignalTimingStats{
		PulseCount:      len(raw),
		DurationMS:      math.Round((float64(totalUS)/1000.0)*100) / 100,
		MarkCount:       markCount,
		SpaceCount:      spaceCount,
		MarkMinUS:       markMin,
		MarkAvgUS:       markAvg,
		MarkMaxUS:       markMax,
		SpaceMinUS:      spaceMin,
		SpaceAvgUS:      spaceAvg,
		SpaceMaxUS:      spaceMax,
		DutyPercent:     duty,
		EstBitrateBps:   estBps,
		Has38kHzCarrier: shortCarrierHits >= 8 && shortCarrierHits*3 >= len(raw),
		RawPreview:      strings.Join(previewParts, " ") + suffix,
	}
}

// TransformSignalCapture applies post-processing ("invert", "demod38k", "retarget", "redecode") in 2 · ANALYZE (F-50).
func TransformSignalCapture(
	cap SignalCapture,
	action string,
	targetKind SignalKind,
	freqMHz float64,
	modulation string,
) (SignalCapture, error) {
	if len(cap.RawTimingsUS) < 2 {
		return SignalCapture{}, errors.New("capture has no raw microsecond timings to transform")
	}

	out := cap
	raw := make([]int, len(cap.RawTimingsUS))
	copy(raw, cap.RawTimingsUS)

	switch strings.ToLower(strings.TrimSpace(action)) {
	case "invert":
		for i, v := range raw {
			if v == 0 {
				if i%2 == 0 {
					raw[i] = -1
				} else {
					raw[i] = 1
				}
			} else {
				raw[i] = -v
			}
		}
		// Strip leading negative idle gap so waveform starts cleanly on a positive mark
		for len(raw) > 2 && raw[0] < 0 {
			raw = raw[1:]
		}
		out.RawTimingsUS = raw
		out.Protocol = ""
		out.Address = ""
		out.Command = ""
		if !strings.HasSuffix(out.Name, " (inverted)") {
			out.Name = out.Name + " (inverted)"
		}

	case "demod38k":
		// Merge short <= 45 us spaces between positive marks into solid baseband envelopes
		var merged []int
		for _, v := range raw {
			if len(merged) >= 2 && v > 0 && merged[len(merged)-1] < 0 && absInt(merged[len(merged)-1]) <= 45 && merged[len(merged)-2] > 0 {
				merged[len(merged)-2] += absInt(merged[len(merged)-1]) + v
				merged = merged[:len(merged)-1]
				continue
			}
			if len(merged) > 0 && ((merged[len(merged)-1] > 0) == (v > 0)) {
				if merged[len(merged)-1] > 0 {
					merged[len(merged)-1] += absInt(v)
				} else {
					merged[len(merged)-1] -= absInt(v)
				}
			} else {
				merged = append(merged, v)
			}
		}
		if len(merged) < 2 {
			return SignalCapture{}, errors.New("demodulation collapsed all pulses; signal may already be baseband")
		}
		out.RawTimingsUS = merged
		out.Protocol = ""
		out.Address = ""
		out.Command = ""
		if !strings.HasSuffix(out.Name, " (demod)") {
			out.Name = out.Name + " (demod)"
		}

	case "retarget":
		if targetKind == SignalSubGHz {
			out.Kind = SignalSubGHz
			if freqMHz <= 0 {
				freqMHz = 433.92
			}
			if freqMHz < 300 || freqMHz > 928 {
				return SignalCapture{}, fmt.Errorf("CC1101 frequency %.2f MHz out of range (300..928 MHz)", freqMHz)
			}
			out.FrequencyMHz = math.Round(freqMHz*100) / 100
			mod := strings.ToUpper(strings.TrimSpace(modulation))
			if mod != "2-FSK" {
				mod = "OOK"
			}
			out.Modulation = mod
			out.CarrierHz = 0
		} else {
			out.Kind = SignalIR
			out.CarrierHz = 38000
			out.FrequencyMHz = 0
			out.Modulation = ""
		}
		out.Protocol = ""
		out.Address = ""
		out.Command = ""

	case "redecode":
		out.Protocol = ""
		out.Address = ""
		out.Command = ""

	default:
		return SignalCapture{}, fmt.Errorf("unsupported signal transform %q (expected invert, demod38k, retarget, or redecode)", action)
	}

	return NormalizeSignalCapture(out), nil
}

// SignalDecodedData translates raw microsecond timings or known IR/Sub-GHz frames into human-readable bits, hex, decimal, and ASCII (F-50).
type SignalDecodedData struct {
	Protocol       string `json:"protocol"`
	Encoding       string `json:"encoding"`
	BitCount       int    `json:"bitCount"`
	Bits           string `json:"bits"`
	HexBytes       string `json:"hexBytes"`
	DecimalValues  string `json:"decimalValues"`
	AsciiText      string `json:"asciiText"`
	AddressSummary string `json:"addressSummary,omitempty"`
	CommandSummary string `json:"commandSummary,omitempty"`
	ThresholdUS    int    `json:"thresholdUs,omitempty"`
	Bit0Timing     string `json:"bit0Timing,omitempty"`
	Bit1Timing     string `json:"bit1Timing,omitempty"`
	BitPeriodUS    int    `json:"bitPeriodUs,omitempty"`
	HeaderTiming   string `json:"headerTiming,omitempty"`
	Note           string `json:"note,omitempty"`
}

// DecodeSignalToData converts a known IR/Sub-GHz protocol capture OR arbitrary RAW pulse timings
// into bits, hex bytes, decimal numbers, and printable ASCII (F-50).
func DecodeSignalToData(cap SignalCapture, lsbFirst bool, invertBits bool) SignalDecodedData {
	norm := NormalizeSignalCapture(cap)
	proto := strings.ToUpper(strings.TrimSpace(norm.Protocol))

	// 1. Known decoded protocols: give exact structured Addr/Cmd + bit/byte breakdown
	if proto != "" && proto != "RAW" {
		addrVal, hasAddr := parseHexFlexible(norm.Address)
		cmdVal, hasCmd := parseHexFlexible(norm.Command)

		var addrSum, cmdSum string
		if hasAddr {
			addrSum = formatValueSummary(addrVal)
		}
		if hasCmd {
			cmdSum = formatValueSummary(cmdVal)
		}

		var rawBytes []byte
		switch {
		case proto == "KEELOQ":
			if kf, ok := DecodeKeeLoqSubGHz(norm.RawTimingsUS); ok {
				hopVal, _ := parseHexFlexible(kf.HoppingCodeHex)
				serVal, _ := parseHexFlexible(kf.SerialHex)
				btnVal, _ := parseHexFlexible(kf.ButtonHex)
				fixed32 := (serVal & 0x0FFFFFFF) | ((btnVal & 0xF) << 28)
				status2 := uint8(0)
				if kf.LowBattery {
					status2 |= 1
				}
				if kf.RepeatFlag {
					status2 |= 2
				}
				// 66-bit LSB-first stream: 32-bit Hop + 28-bit Serial + 4-bit Button + 2-bit Status
				kBits := make([]int, 0, 66)
				for i := 0; i < 32; i++ {
					kBits = append(kBits, int((hopVal>>uint(i))&1))
				}
				for i := 0; i < 32; i++ {
					kBits = append(kBits, int((fixed32>>uint(i))&1))
				}
				kBits = append(kBits, int(status2&1), int((status2>>1)&1))
				if invertBits {
					for i := range kBits {
						kBits[i] ^= 1
					}
				}
				packed := packBitsToBytes(kBits, lsbFirst)
				te := kf.UnitTimeUS
				b0 := fmt.Sprintf("+%d / -%d us", te*2, te)
				b1 := fmt.Sprintf("+%d / -%d us", te, te*2)
				if invertBits {
					b0, b1 = b1, b0
				}
				return SignalDecodedData{
					Protocol:       "KEELOQ",
					Encoding:       fmt.Sprintf("KeeLoq 66-bit Rolling Code (Te ~%d us)", te),
					BitCount:       len(kBits),
					Bits:           formatBitGroups(kBits),
					HexBytes:       formatCoreSpacedHex(packed),
					DecimalValues:  formatDecimalList(packed),
					AsciiText:      formatAsciiSafe(packed),
					AddressSummary: fmt.Sprintf("Serial %s", kf.SerialHex),
					CommandSummary: fmt.Sprintf("Btn %s · Hop %s", kf.ButtonHex, kf.HoppingCodeHex),
					Bit0Timing:     b0,
					Bit1Timing:     b1,
					BitPeriodUS:    te * 3,
					HeaderTiming:   fmt.Sprintf("12x (+%d/-%d us) + gap -%d us", te, te, te*10),
					Note:           kf.Summary,
				}
			}
		case (proto == "EV1527" || proto == "CAME24" || proto == "NICE_FLO24") && hasAddr && hasCmd:
			code24 := ((addrVal & 0xFFFFF) << 4) | (cmdVal & 0xF)
			rawBytes = []byte{byte((code24 >> 16) & 0xFF), byte((code24 >> 8) & 0xFF), byte(code24 & 0xFF)}
		case (proto == "CAME12" || proto == "NICE_FLO12") && hasAddr && hasCmd:
			code12 := ((addrVal & 0xFF) << 4) | (cmdVal & 0xF)
			rawBytes = []byte{byte((code12 >> 8) & 0x0F), byte(code12 & 0xFF)}
		case hasAddr && hasCmd:
			if addrVal > 0xFF {
				rawBytes = append(rawBytes, byte((addrVal>>8)&0xFF), byte(addrVal&0xFF))
			} else {
				rawBytes = append(rawBytes, byte(addrVal&0xFF))
			}
			rawBytes = append(rawBytes, byte(cmdVal&0xFF))
		case hasCmd:
			rawBytes = []byte{byte(cmdVal & 0xFF)}
		}

		bits := bytesToBitSlice(rawBytes)
		if invertBits {
			for i := range bits {
				bits[i] ^= 1
			}
		}
		packed := packBitsToBytes(bits, lsbFirst)
		rawHint := decodeRawTimingsToData(norm.RawTimingsUS, lsbFirst, invertBits)
		return SignalDecodedData{
			Protocol:       proto,
			Encoding:       fmt.Sprintf("%s structured frame", proto),
			BitCount:       len(bits),
			Bits:           formatBitGroups(bits),
			HexBytes:       formatCoreSpacedHex(packed),
			DecimalValues:  formatDecimalList(packed),
			AsciiText:      formatAsciiSafe(packed),
			AddressSummary: addrSum,
			CommandSummary: cmdSum,
			ThresholdUS:    rawHint.ThresholdUS,
			Bit0Timing:     rawHint.Bit0Timing,
			Bit1Timing:     rawHint.Bit1Timing,
			BitPeriodUS:    rawHint.BitPeriodUS,
			HeaderTiming:   rawHint.HeaderTiming,
			Note:           fmt.Sprintf("Decoded %s protocol fields directly from pulse timings.", proto),
		}
	}

	// 2. Arbitrary RAW pulse train: auto-detect OOK PWM, Manchester, Pulse-Distance, or Pulse-Width
	return decodeRawTimingsToData(norm.RawTimingsUS, lsbFirst, invertBits)
}

type pulsePair struct {
	m int
	s int
}

func decodeRawTimingsToData(raw []int, lsbFirst bool, invertBits bool) SignalDecodedData {
	if len(raw) < 4 {
		return SignalDecodedData{
			Protocol: "RAW",
			Encoding: "Insufficient pulses (< 4)",
			Note:     "Capture or crop at least 4 pulses to extract a bitstream.",
		}
	}

	// Build (mark, space) pairs, skipping any leading negative idle gap
	var allPairs []pulsePair
	for i := 0; i < len(raw); i++ {
		if raw[i] < 0 {
			continue
		}
		m := absInt(raw[i])
		s := 0
		if i+1 < len(raw) && raw[i+1] < 0 {
			s = absInt(raw[i+1])
			i++
		}
		if m > 0 {
			allPairs = append(allPairs, pulsePair{m: m, s: s})
		}
	}
	if len(allPairs) < 2 {
		return SignalDecodedData{
			Protocol: "RAW",
			Encoding: "No mark/space pairs",
			Note:     "Try INVERT POLARITY if the line idles HIGH.",
		}
	}

	// Find median non-zero mark & space to identify headers/sync gaps
	var marks, spaces []int
	for _, p := range allPairs {
		marks = append(marks, p.m)
		if p.s > 0 {
			spaces = append(spaces, p.s)
		}
	}
	medM := medianInt(marks)
	medS := medianInt(spaces)

	// Skip preamble before a long sync gap (e.g., OOK preamble + 8*Te sync gap, >= 2.4x even longest 3*Te data space)
	startIdx := 0
	syncGapThresh := maxInt(int(float64(medS)*2.4), 1500)
	if len(allPairs) >= 10 {
		limit := len(allPairs) / 3
		if limit > 16 {
			limit = 16
		}
		for i := 0; i < limit; i++ {
			if medS > 0 && allPairs[i].s >= syncGapThresh {
				startIdx = i + 1
				break
			}
			// Classic IR AGC header (e.g. 9000/4500 or 4500/4500 or Sony 2400/600)
			if i == 0 && medM > 0 && allPairs[0].m >= int(float64(medM)*2.5) && allPairs[0].m >= 1800 {
				startIdx = 1
			}
		}
	}

	dataPairs := allPairs[startIdx:]
	// Drop trailing sync/inter-frame stop pulse ONLY when it has an oversized sync gap or cropped glitch tail
	// (keep trailing mark with s==0 because Pulse-Width and Manchester use the final mark as data,
	// while OOK PWM and Pulse-Distance already skip p.s==0).
	p20Space := percentileInt(spaces, 20)
	for len(dataPairs) > 4 {
		last := dataPairs[len(dataPairs)-1]
		if last.s > 0 && medS > 0 && last.s >= syncGapThresh {
			dataPairs = dataPairs[:len(dataPairs)-1]
			continue
		}
		if last.s > 0 && p20Space >= 150 && last.s < int(float64(p20Space)*0.72) {
			dataPairs = dataPairs[:len(dataPairs)-1]
			continue
		}
		break
	}
	if len(dataPairs) == 0 {
		dataPairs = allPairs
	}

	// Measure spread of marks vs spaces in dataPairs (ignoring any embedded sync gaps)
	dMarks := make([]int, 0, len(dataPairs))
	dSpaces := make([]int, 0, len(dataPairs))
	for _, p := range dataPairs {
		dMarks = append(dMarks, p.m)
		if p.s > 0 && p.s < syncGapThresh {
			dSpaces = append(dSpaces, p.s)
		}
	}
	if len(dSpaces) == 0 {
		for _, p := range dataPairs {
			if p.s > 0 {
				dSpaces = append(dSpaces, p.s)
			}
		}
	}
	minM, maxM := minMaxInt(dMarks)
	minS, maxS := minMaxInt(dSpaces)
	markSpread := float64(maxM) / float64(maxInt(minM, 1))
	spaceSpread := float64(maxS) / float64(maxInt(minS, 1))

	var bits []int
	var encoding string
	var bit0Timing, bit1Timing, headerTiming string
	thresh := 0
	bitPeriodUS := 0

	// Build exact measured Header / Preamble + Sync timing summary
	if startIdx == 1 {
		headerTiming = fmt.Sprintf("+%d / -%d us", allPairs[0].m, allPairs[0].s)
	} else if startIdx > 1 {
		var preM, preS []int
		for i := 0; i < startIdx; i++ {
			preM = append(preM, allPairs[i].m)
			if i < startIdx-1 && allPairs[i].s > 0 {
				preS = append(preS, allPairs[i].s)
			}
		}
		syncGap := allPairs[startIdx-1].s
		if len(preS) > 0 {
			headerTiming = fmt.Sprintf("%dx (+%d/-%d us) + gap -%d us", startIdx, medianInt(preM), medianInt(preS), syncGap)
		} else {
			headerTiming = fmt.Sprintf("%dx (+%d us) + gap -%d us", startIdx, medianInt(preM), syncGap)
		}
	}

	var m0s, s0s, m1s, s1s, periods []int
	recordBitPair := func(bit int, m, s int) {
		if bit == 0 {
			m0s = append(m0s, m)
			if s > 0 && s < syncGapThresh {
				s0s = append(s0s, s)
			}
		} else {
			m1s = append(m1s, m)
			if s > 0 && s < syncGapThresh {
				s1s = append(s1s, s)
			}
		}
		if s > 0 && s < syncGapThresh {
			periods = append(periods, m+s)
		}
	}

	isStdShortByOne := func(n int) bool {
		switch n {
		case 7, 11, 15, 23, 31, 39, 47, 63, 65:
			return true
		default:
			return false
		}
	}

	switch {
	case markSpread >= 1.65 && spaceSpread >= 1.65:
		// Distinguish OOK PWM (anti-correlated: short+long / long+short, constant m+s period)
		// vs Manchester / Biphase (1T & 2T marks AND spaces with symmetric 1T/1T or 2T/2T pairs).
		asymCount := 0
		validPairs := 0
		for _, p := range dataPairs {
			if p.s == 0 || p.s >= syncGapThresh {
				continue
			}
			validPairs++
			hi, lo := p.m, p.s
			if lo > hi {
				hi, lo = lo, hi
			}
			if float64(hi)/float64(maxInt(lo, 1)) >= 1.65 {
				asymCount++
			}
		}
		asymRatio := float64(asymCount) / float64(maxInt(validPairs, 1))

		if asymRatio >= 0.72 {
			// OOK PWM (e.g. 3T/-1T = 1, 1T/-3T = 0)
			encoding = "Auto OOK PWM (Mark > Space = 1)"
			thresh = (minM + maxM) / 2
			// Trim leading symmetric 1T/1T preamble pulses
			trimmed := dataPairs
			for len(trimmed) > 4 {
				p := trimmed[0]
				hi, lo := p.m, p.s
				if lo > hi {
					hi, lo = lo, hi
				}
				if p.s > 0 && float64(hi)/float64(maxInt(lo, 1)) < 1.45 {
					trimmed = trimmed[1:]
					continue
				}
				break
			}
			// Trim trailing symmetric 1T/1T stop pulses, BUT preserve a lone trailing mark (p.s == 0)
			// if it is a wide 3T mark (always a cropped '1'-bit, never a stop pulse!) or completes a standard byte/nibble width.
			for len(trimmed) > 4 {
				p := trimmed[len(trimmed)-1]
				if p.s == 0 {
					if p.m >= thresh {
						break // Wide 3T trailing mark = cropped '1'-bit!
					}
					// Narrow trailing mark with s==0: count preceding valid pairs
					fullBefore := 0
					for _, q := range trimmed[:len(trimmed)-1] {
						if q.s > 0 && q.s < syncGapThresh {
							fullBefore++
						}
					}
					if isStdShortByOne(fullBefore) {
						break // Cropped final '0'-bit completing standard bit width
					}
					trimmed = trimmed[:len(trimmed)-1]
					continue
				}
				hi, lo := p.m, p.s
				if lo > hi {
					hi, lo = lo, hi
				}
				if float64(hi)/float64(maxInt(lo, 1)) < 1.45 {
					trimmed = trimmed[:len(trimmed)-1]
					continue
				}
				break
			}
			for _, p := range trimmed {
				if p.s >= syncGapThresh {
					continue
				}
				if p.s == 0 {
					b := 0
					if p.m >= thresh {
						b = 1
					}
					bits = append(bits, b)
					recordBitPair(b, p.m, 0)
					continue
				}
				if p.m > p.s {
					bits = append(bits, 1)
					recordBitPair(1, p.m, p.s)
				} else {
					bits = append(bits, 0)
					recordBitPair(0, p.m, p.s)
				}
			}
		} else if manBits, te, ok := decodeManchesterFromPairs(dataPairs, syncGapThresh); ok {
			bits = manBits
			thresh = te
			bitPeriodUS = te * 2
			bit0Timing = fmt.Sprintf("HIGH->LOW (Te ~%d us)", te)
			bit1Timing = fmt.Sprintf("LOW->HIGH (Te ~%d us)", te)
			encoding = fmt.Sprintf("Auto Manchester / Biphase (Te ~%d us)", te)
		} else {
			encoding = "Auto OOK PWM (Mark > Space = 1)"
			thresh = (minM + maxM) / 2
			for i, p := range dataPairs {
				if p.s >= syncGapThresh {
					continue
				}
				if p.s == 0 {
					if i == len(dataPairs)-1 && (p.m >= thresh || isStdShortByOne(len(bits))) {
						b := 0
						if p.m >= thresh {
							b = 1
						}
						bits = append(bits, b)
						recordBitPair(b, p.m, 0)
					}
					continue
				}
				if p.m > p.s {
					bits = append(bits, 1)
					recordBitPair(1, p.m, p.s)
				} else {
					bits = append(bits, 0)
					recordBitPair(0, p.m, p.s)
				}
			}
		}
	case spaceSpread >= 1.65:
		// Constant marks, bimodal spaces -> Pulse-Distance (NEC/Samsung/AC-style)
		thresh = (minS + maxS) / 2
		encoding = fmt.Sprintf("Auto Pulse-Distance (Space > %d us = 1)", thresh)
		for _, p := range dataPairs {
			if p.s == 0 || p.s >= syncGapThresh {
				continue
			}
			if p.s >= thresh {
				bits = append(bits, 1)
				recordBitPair(1, p.m, p.s)
			} else {
				bits = append(bits, 0)
				recordBitPair(0, p.m, p.s)
			}
		}
	case markSpread >= 1.65:
		// Constant spaces, bimodal marks -> Pulse-Width (Sony SIRC-style)
		thresh = (minM + maxM) / 2
		encoding = fmt.Sprintf("Auto Pulse-Width (Mark > %d us = 1)", thresh)
		for _, p := range dataPairs {
			if p.m >= thresh {
				bits = append(bits, 1)
				recordBitPair(1, p.m, p.s)
			} else {
				bits = append(bits, 0)
				recordBitPair(0, p.m, p.s)
			}
		}
	default:
		// Uniform clock / square wave (could also be all-same-bit Manchester!)
		encoding = "Uniform Square Wave / Clock (no data modulation)"
		for _, p := range dataPairs {
			if p.m >= p.s {
				bits = append(bits, 1)
				recordBitPair(1, p.m, p.s)
			} else {
				bits = append(bits, 0)
				recordBitPair(0, p.m, p.s)
			}
		}
	}

	if bit0Timing == "" && len(m0s) > 0 {
		if len(s0s) > 0 {
			bit0Timing = fmt.Sprintf("+%d / -%d us", medianInt(m0s), medianInt(s0s))
		} else {
			bit0Timing = fmt.Sprintf("+%d us", medianInt(m0s))
		}
	}
	if bit1Timing == "" && len(m1s) > 0 {
		if len(s1s) > 0 {
			bit1Timing = fmt.Sprintf("+%d / -%d us", medianInt(m1s), medianInt(s1s))
		} else {
			bit1Timing = fmt.Sprintf("+%d us", medianInt(m1s))
		}
	}
	if bitPeriodUS == 0 && len(periods) > 0 {
		bitPeriodUS = medianInt(periods)
	}

	if invertBits {
		for i := range bits {
			bits[i] ^= 1
		}
		bit0Timing, bit1Timing = bit1Timing, bit0Timing
	}

	packed := packBitsToBytes(bits, lsbFirst)
	return SignalDecodedData{
		Protocol:      "RAW",
		Encoding:      encoding,
		BitCount:      len(bits),
		Bits:          formatBitGroups(bits),
		HexBytes:      formatCoreSpacedHex(packed),
		DecimalValues: formatDecimalList(packed),
		AsciiText:     formatAsciiSafe(packed),
		ThresholdUS:   thresh,
		Bit0Timing:    bit0Timing,
		Bit1Timing:    bit1Timing,
		BitPeriodUS:   bitPeriodUS,
		HeaderTiming:  headerTiming,
		Note:          "Heuristic pulse-to-bit extraction · toggle LSB-first or Invert (0/1) if vendor bit order differs.",
	}
}

// decodeManchesterFromPairs decodes IEEE 802.3 / G.E. Thomas Manchester biphase timings (1T & 2T half-bits).
func decodeManchesterFromPairs(pairs []pulsePair, syncGapThresh int) ([]int, int, bool) {
	var allDur []int
	for _, p := range pairs {
		if p.m >= 40 {
			allDur = append(allDur, p.m)
		}
		if p.s >= 40 && p.s < syncGapThresh {
			allDur = append(allDur, p.s)
		}
	}
	if len(allDur) < 8 {
		return nil, 0, false
	}
	sort.Ints(allDur)
	// Elementary half-bit time Te is the median of the lower half (1T cluster)
	te := allDur[len(allDur)/4]
	if te < 50 || te > 2500 {
		return nil, 0, false
	}
	// Verify bimodal 1T / 2T structure: upper quartile should be ~1.6x..2.6x Te
	upper := allDur[(len(allDur)*7)/8]
	ratio := float64(upper) / float64(te)
	if ratio < 1.55 || ratio > 2.65 {
		return nil, 0, false
	}

	// Quantize marks and spaces into 1 or 2 half-bits
	halfBits := make([]int, 0, len(allDur)*2)
	splitThresh := int(float64(te) * 1.5)
	maxAllowed := int(float64(te) * 2.65)
	for _, p := range pairs {
		if p.m > maxAllowed {
			continue
		}
		nM := 1
		if p.m >= splitThresh {
			nM = 2
		}
		for k := 0; k < nM; k++ {
			halfBits = append(halfBits, 1)
		}
		if p.s > 0 && p.s < syncGapThresh && p.s <= maxAllowed {
			nS := 1
			if p.s >= splitThresh {
				nS = 2
			}
			for k := 0; k < nS; k++ {
				halfBits = append(halfBits, 0)
			}
		}
	}
	// If the final falling edge returns to idle LOW without a subsequent rising edge, close the trailing half-bit.
	if len(halfBits)%2 == 1 && len(halfBits) > 0 && halfBits[len(halfBits)-1] == 1 {
		halfBits = append(halfBits, 0)
	}
	if len(halfBits) < 8 {
		return nil, 0, false
	}

	// Pick phase offset (0 or 1) that minimizes invalid (0,0)/(1,1) Manchester pairs
	bestOffset := 0
	bestErrors := math.MaxInt
	for off := 0; off <= 1; off++ {
		errs := 0
		for i := off; i+1 < len(halfBits); i += 2 {
			if halfBits[i] == halfBits[i+1] {
				errs++
			}
		}
		if errs < bestErrors {
			bestErrors = errs
			bestOffset = off
		}
	}
	totalPairs := (len(halfBits) - bestOffset) / 2
	if totalPairs < 4 || float64(bestErrors)/float64(totalPairs) > 0.15 {
		return nil, 0, false
	}

	bits := make([]int, 0, totalPairs)
	for i := bestOffset; i+1 < len(halfBits); i += 2 {
		if halfBits[i] == 1 && halfBits[i+1] == 0 {
			bits = append(bits, 1) // Falling edge = 1 (IEEE 802.3; Invert gives G.E. Thomas)
		} else if halfBits[i] == 0 && halfBits[i+1] == 1 {
			bits = append(bits, 0) // Rising edge = 0
		}
	}
	if len(bits) < 4 {
		return nil, 0, false
	}
	return bits, te, true
}

func percentileInt(vals []int, pct int) int {
	if len(vals) == 0 {
		return 0
	}
	cp := make([]int, len(vals))
	copy(cp, vals)
	sort.Ints(cp)
	idx := (len(cp) - 1) * pct / 100
	if idx < 0 {
		idx = 0
	}
	if idx >= len(cp) {
		idx = len(cp) - 1
	}
	return cp[idx]
}

func parseHexFlexible(raw string) (uint32, bool) {
	s := strings.TrimSpace(raw)
	if s == "" {
		return 0, false
	}
	s = strings.TrimPrefix(strings.TrimPrefix(s, "0x"), "0X")
	v, err := strconv.ParseUint(s, 16, 32)
	if err != nil {
		return 0, false
	}
	return uint32(v), true
}

func formatValueSummary(v uint32) string {
	ascii := ""
	if v >= 32 && v <= 126 {
		ascii = fmt.Sprintf(", '%c'", rune(v))
	}
	if v > 0xFF {
		return fmt.Sprintf("0x%X (dec %d%s)", v, v, ascii)
	}
	return fmt.Sprintf("0x%02X (dec %d%s)", v, v, ascii)
}

func bytesToBitSlice(b []byte) []int {
	bits := make([]int, 0, len(b)*8)
	for _, v := range b {
		for i := 7; i >= 0; i-- {
			bits = append(bits, int((v>>uint(i))&1))
		}
	}
	return bits
}

func packBitsToBytes(bits []int, lsbFirst bool) []byte {
	if len(bits) == 0 {
		return nil
	}
	outLen := (len(bits) + 7) / 8
	out := make([]byte, outLen)
	for i, bit := range bits {
		if bit == 0 {
			continue
		}
		byteIdx := i / 8
		bitPos := i % 8
		if lsbFirst {
			out[byteIdx] |= 1 << uint(bitPos)
		} else {
			out[byteIdx] |= 1 << uint(7-bitPos)
		}
	}
	return out
}

func formatBitGroups(bits []int) string {
	if len(bits) == 0 {
		return ""
	}
	var sb strings.Builder
	for i, b := range bits {
		if i > 0 && i%8 == 0 {
			sb.WriteByte(' ')
		}
		if b != 0 {
			sb.WriteByte('1')
		} else {
			sb.WriteByte('0')
		}
	}
	return sb.String()
}

func formatDecimalList(b []byte) string {
	if len(b) == 0 {
		return ""
	}
	parts := make([]string, len(b))
	for i, v := range b {
		parts[i] = strconv.Itoa(int(v))
	}
	return strings.Join(parts, ", ")
}

func formatAsciiSafe(b []byte) string {
	if len(b) == 0 {
		return ""
	}
	var sb strings.Builder
	for _, v := range b {
		if v >= 32 && v <= 126 {
			sb.WriteByte(v)
		} else {
			sb.WriteByte('.')
		}
	}
	return sb.String()
}

func medianInt(vals []int) int {
	if len(vals) == 0 {
		return 0
	}
	cp := make([]int, len(vals))
	copy(cp, vals)
	sort.Ints(cp)
	return cp[len(cp)/2]
}

func minMaxInt(vals []int) (int, int) {
	if len(vals) == 0 {
		return 0, 0
	}
	lo, hi := vals[0], vals[0]
	for _, v := range vals[1:] {
		if v < lo {
			lo = v
		}
		if v > hi {
			hi = v
		}
	}
	return lo, hi
}

func maxInt(a, b int) int {
	if a > b {
		return a
	}
	return b
}
