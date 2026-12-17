package core

import "testing"

func TestCyberdeck_AnalyzeStatsAndTransforms_F50(t *testing.T) {
	nec := EncodeNECPulseTimings(0x00, 0x45)
	base := NormalizeSignalCapture(SignalCapture{
		Kind:         SignalIR,
		Name:         "NEC Test",
		CarrierHz:    38000,
		RawTimingsUS: nec,
	})

	stats := ComputeSignalTimingStats(base)
	if stats.PulseCount != len(nec) || stats.MarkMaxUS < 8500 || stats.SpaceMaxUS < 4000 || stats.DutyPercent <= 0 {
		t.Fatalf("unexpected timing stats: %+v", stats)
	}

	// Invert active-low NEC back into valid active-high NEC
	invertedRaw := make([]int, len(nec)+1)
	invertedRaw[0] = 5000 // active-low idle HIGH
	for i, v := range nec {
		invertedRaw[i+1] = -v
	}
	invCap, err := TransformSignalCapture(SignalCapture{
		Kind:         SignalIR,
		Name:         "ActiveLow IR",
		CarrierHz:    38000,
		RawTimingsUS: invertedRaw,
	}, "invert", SignalIR, 0, "")
	if err != nil || invCap.Protocol != "NEC" || invCap.Command != "0x45" {
		t.Fatalf("invert transform failed to recover NEC 0x45: %v %+v", err, invCap)
	}

	// Demodulate 38 kHz modulated pulses
	modRaw := []int{13, -13, 13, -13, 13, -13, 13, -600, 13, -13, 13, -1200}
	modStats := ComputeSignalTimingStats(SignalCapture{RawTimingsUS: modRaw})
	if !modStats.Has38kHzCarrier {
		t.Fatalf("expected Has38kHzCarrier=true for 13us carrier pulses: %+v", modStats)
	}
	demod, err := TransformSignalCapture(SignalCapture{
		Kind:         SignalIR,
		Name:         "Modulated",
		RawTimingsUS: modRaw,
	}, "demod38k", SignalIR, 0, "")
	if err != nil || len(demod.RawTimingsUS) >= len(modRaw) {
		t.Fatalf("demod38k failed to collapse carrier gaps: %v %+v", err, demod)
	}

	// Retarget IR -> Sub-GHz 868.35 MHz 2-FSK
	retargeted, err := TransformSignalCapture(base, "retarget", SignalSubGHz, 868.35, "2-FSK")
	if err != nil || retargeted.Kind != SignalSubGHz || retargeted.FrequencyMHz != 868.35 || retargeted.Modulation != "2-FSK" {
		t.Fatalf("retarget transform failed: %v %+v", err, retargeted)
	}
}
