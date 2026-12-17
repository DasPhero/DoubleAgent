package core

import (
	"errors"
	"fmt"
	"math"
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
