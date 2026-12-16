package core

import (
	"math"
	"testing"
)

func TestCyberdeck_SdrFFTAndTargetedOOKExtraction_F50(t *testing.T) {
	const (
		sampleRate = 1000000 // 1 MSPS
		fftSize    = 512
		offsetHz   = 125000.0 // +125 kHz above center -> bin 256 + 64 = 320
	)

	// 1. Synthesize pure complex tone at +125 kHz and verify FFT peak bin
	iqTone := make([]byte, fftSize*2)
	for n := 0; n < fftSize; n++ {
		ph := 2.0 * math.Pi * offsetHz * float64(n) / float64(sampleRate)
		iVal := 127.5 + 100.0*math.Cos(ph)
		qVal := 127.5 + 100.0*math.Sin(ph)
		iqTone[2*n] = byte(math.Round(iVal))
		iqTone[2*n+1] = byte(math.Round(qVal))
	}

	bins, peakBin, peakDB, noiseDB := ComputeIQPowerSpectrumDB(iqTone, fftSize)
	if len(bins) != fftSize {
		t.Fatalf("expected %d bins, got %d", fftSize, len(bins))
	}
	expectedBin := fftSize/2 + int(math.Round(offsetHz*float64(fftSize)/float64(sampleRate)))
	if absInt(peakBin-expectedBin) > 1 {
		t.Fatalf("expected FFT peak near bin %d, got %d (peak=%.1f dB, noise=%.1f dB)", expectedBin, peakBin, peakDB, noiseDB)
	}
	if peakDB-noiseDB < 20.0 {
		t.Fatalf("expected >=20 dB SNR for synthetic tone, got peak=%.1f noise=%.1f", peakDB, noiseDB)
	}

	// 2. Synthesize an OOK pulse train modulated at +100 kHz offset: [+1000us, -500us, +500us, -500us, +1000us]
	patternUS := []int{1000, -500, 500, -500, 1000}
	ookOffset := 100000.0
	leadSilenceUS := 400
	totalUS := leadSilenceUS
	for _, p := range patternUS {
		totalUS += absInt(p)
	}
	totalUS += 400 // tail silence

	totalSamples := (totalUS * sampleRate) / 1_000_000
	iqOOK := make([]byte, totalSamples*2)
	sampleIdx := 0
	writeSegment := func(durUS int, carrierOn bool) {
		count := (durUS * sampleRate) / 1_000_000
		for k := 0; k < count && sampleIdx < totalSamples; k++ {
			var iVal, qVal float64 = 127.5, 127.5
			if carrierOn {
				ph := 2.0 * math.Pi * ookOffset * float64(sampleIdx) / float64(sampleRate)
				iVal = 127.5 + 105.0*math.Cos(ph)
				qVal = 127.5 + 105.0*math.Sin(ph)
			}
			iqOOK[2*sampleIdx] = byte(math.Round(iVal))
			iqOOK[2*sampleIdx+1] = byte(math.Round(qVal))
			sampleIdx++
		}
	}

	writeSegment(leadSilenceUS, false)
	for _, p := range patternUS {
		writeSegment(absInt(p), p > 0)
	}
	writeSegment(400, false)

	extracted := ExtractOOKPulsesFromIQ(iqOOK, sampleRate, ookOffset, 30000)
	if len(extracted) != len(patternUS) {
		t.Fatalf("expected %d extracted OOK pulses, got %d: %v", len(patternUS), len(extracted), extracted)
	}
	for i, want := range patternUS {
		got := extracted[i]
		if (want > 0) != (got > 0) || absInt(absInt(got)-absInt(want)) > 120 {
			t.Errorf("pulse %d: want %d us, got %d us", i, want, got)
		}
	}
}

func TestCyberdeck_Rtl433AndFlipperSubParsers_F50(t *testing.T) {
	line := `{"time":"2026-12-16 15:00:00","model":"Generic-Remote","id":4821,"code":"0xa1b2c3","freq":433.922,"mod":"ASK","rssi":-48}`
	pkt, ok := ParseRtl433JSONLine(line)
	if !ok {
		t.Fatal("expected valid rtl_433 packet")
	}
	if pkt.Model != "Generic-Remote" || pkt.RSSI != -48 || pkt.Capture == nil || pkt.Capture.RawHex != "0xa1b2c3" {
		t.Fatalf("unexpected rtl_433 packet: %+v", pkt)
	}

	subRaw := `Filetype: Flipper SubGhz RAW File
Version: 1
Frequency: 433920000
Preset: FuriHalSubGhzPresetOok650Async
Protocol: RAW
RAW_Data: 500 -500 1000 -500 500 -1000
`
	cap, err := ParseFlipperSubFile(subRaw)
	if err != nil {
		t.Fatalf("ParseFlipperSubFile failed: %v", err)
	}
	if cap.Kind != SignalSubGHz || cap.PulseCount != 6 || cap.FrequencyMHz != 433.92 {
		t.Fatalf("unexpected parsed .sub capture: %+v", cap)
	}
}
