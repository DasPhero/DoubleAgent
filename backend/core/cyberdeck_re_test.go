package core

import (
	"strings"
	"testing"
)

func TestF50_UniversalStructureAndBitDiff_433MultiButton(t *testing.T) {
	res, csvText, err := GenerateDemoSignalBundle("433-multibutton")
	if err != nil {
		t.Fatalf("GenerateDemoSignalBundle(433-multibutton) failed: %v", err)
	}
	if !strings.Contains(csvText, "Time [s],Channel 0") {
		t.Fatalf("expected Saleae CSV header in demo output")
	}
	if res.DetectedFormat != "Saleae / Digital CSV" {
		t.Fatalf("expected Saleae / Digital CSV format, got %q", res.DetectedFormat)
	}
	if res.BurstCount != 4 {
		t.Fatalf("expected 4 bursts for 4 buttons, got %d", res.BurstCount)
	}
	if len(res.Captures) != 4 {
		t.Fatalf("expected 4 isolated button captures, got %d", len(res.Captures))
	}

	expectedHex := []string{"A5 C3 01", "A5 C3 02", "A5 C3 03", "A5 C3 04"}
	for i, cap := range res.Captures {
		dec := DecodeSignalToData(cap, false, false)
		if dec.BitCount != 24 {
			t.Fatalf("button %d: expected 24 bits, got %d (%s)", i+1, dec.BitCount, dec.Encoding)
		}
		if dec.HexBytes != expectedHex[i] {
			t.Fatalf("button %d: expected hex %q, got %q (proto=%s)", i+1, expectedHex[i], dec.HexBytes, dec.Protocol)
		}
		if cap.Protocol != "EV1527" || cap.Address != "0xA5C30" {
			t.Fatalf("button %d: expected EV1527 addr 0xA5C30, got proto=%q addr=%q cmd=%q", i+1, cap.Protocol, cap.Address, cap.Command)
		}
	}

	// Bit-level diff between Button 1 (A5 C3 01) and Button 2 (A5 C3 02)
	diff := ComputeSignalBitDiff(res.Captures[0], res.Captures[1], false, false)
	if diff.ComparedBits != 24 || diff.ChangedBitCount != 2 || diff.StaticBitCount != 22 {
		t.Fatalf("unexpected bit diff: %+v", diff)
	}
	if diff.XorHex != "00 00 03" {
		t.Fatalf("expected XOR 00 00 03, got %q", diff.XorHex)
	}

	// Multi-signal bit matrix across all 4 buttons: bits 0..20 static, bits 21..23 dynamic (001, 010, 011, 100)
	mat := ComputeMultiSignalBitMatrix(res.Captures, false, false)
	if mat.BitCount != 24 || len(mat.Rows) != 4 {
		t.Fatalf("unexpected matrix dimensions: %+v", mat)
	}
	if mat.StaticCount != 21 || mat.DynamicCount != 3 {
		t.Fatalf("expected 21 static / 3 dynamic bits across buttons 1..4, got %d / %d (mask=%s)", mat.StaticCount, mat.DynamicCount, mat.ChangedColumns)
	}
	if !strings.HasPrefix(mat.ChangedColumns, "=====================") || !strings.HasSuffix(mat.ChangedColumns, "^^^") {
		t.Fatalf("unexpected column mask: %s", mat.ChangedColumns)
	}
}

func TestF50_UniversalStructure_IRNecWithRepeatStubs(t *testing.T) {
	res, _, err := GenerateDemoSignalBundle("ir-nec-multikey")
	if err != nil {
		t.Fatalf("GenerateDemoSignalBundle(ir-nec-multikey) failed: %v", err)
	}
	if len(res.Captures) != 3 {
		t.Fatalf("expected 3 NEC button captures, got %d", len(res.Captures))
	}
	wantCmds := []string{"0x45", "0x46", "0x47"}
	for i, cap := range res.Captures {
		if cap.Protocol != "NEC" || cap.Address != "0x00" || cap.Command != wantCmds[i] {
			t.Fatalf("NEC button %d: got proto=%q addr=%q cmd=%q, want NEC 0x00 %s", i+1, cap.Protocol, cap.Address, cap.Command, wantCmds[i])
		}
	}

	// Also verify AnalyzeSignalStructure on a single raw NEC burst with 2 repeat stubs
	var rawBurst []int
	rawBurst = append(rawBurst, EncodeNECPulseTimings(0x00, 0x45)...)
	rawBurst = append(rawBurst, -40000, 9000, -2250, 562, -96000, 9000, -2250, 562)
	st := AnalyzeSignalStructure(SignalCapture{Kind: SignalIR, RawTimingsUS: rawBurst}, false, false)
	if st.TotalFrames != 3 {
		t.Fatalf("expected 3 frames (1 data + 2 repeat stubs), got %d", st.TotalFrames)
	}
	best := st.Frames[st.BestFrameIndex]
	if best.IsRepeatStub || best.Protocol != "NEC" || best.Command != "0x45" {
		t.Fatalf("expected best frame to be full NEC 0x45 data frame, got %+v", best)
	}
}

func TestF50_UniversalStructure_ManchesterBiphase(t *testing.T) {
	res, _, err := GenerateDemoSignalBundle("rf-manchester")
	if err != nil {
		t.Fatalf("GenerateDemoSignalBundle(rf-manchester) failed: %v", err)
	}
	if len(res.Captures) != 3 {
		t.Fatalf("expected 3 Manchester sensor captures, got %d", len(res.Captures))
	}

	wantHex := []string{"BE EF 16", "BE EF 17", "BE EF 19"}
	for i, cap := range res.Captures {
		dec := DecodeSignalToData(cap, false, false)
		if !strings.Contains(dec.Encoding, "Manchester") {
			t.Fatalf("reading %d: expected Manchester auto-detection, got %q (hex=%s)", i+1, dec.Encoding, dec.HexBytes)
		}
		if dec.BitCount != 24 || dec.HexBytes != wantHex[i] {
			t.Fatalf("reading %d: expected 24 bits %q, got %d bits %q", i+1, wantHex[i], dec.BitCount, dec.HexBytes)
		}
	}

	// Matrix across 0xBEEF16, 0xBEEF17, 0xBEEF19: first 20 bits (0xBEEF1) are constant!
	mat := ComputeMultiSignalBitMatrix(res.Captures, false, false)
	if mat.BitCount != 24 || len(mat.Rows) != 3 {
		t.Fatalf("unexpected Manchester bit matrix: %+v", mat)
	}
	if !strings.HasPrefix(mat.ChangedColumns, "====================") {
		t.Fatalf("expected static prefix for 0xBEEF1x, got mask %s", mat.ChangedColumns)
	}
}

func TestF50_UniversalImport_MultiChannelCSVAndCroppedStopPulse(t *testing.T) {
	// Multi-channel Saleae CSV where Channel 0 is idle and Channel 1 carries a single frame with 3-pulse preamble + cropped stop tail
	var sb strings.Builder
	sb.WriteString("Time [s],Channel 0,Channel 1\n")
	sb.WriteString("0.000000000,0,0\n")
	// Encode 0x3C6902 with 3 preamble pulses + 3977us sync gap + cropped 274us tail
	pulses := []int{401, -413, 401, -409, 401, -3977}
	code := uint32(0x3C6902)
	for bit := 23; bit >= 0; bit-- {
		if (code>>uint(bit))&1 == 1 {
			pulses = append(pulses, 1188, -405)
		} else {
			pulses = append(pulses, 401, -1191)
		}
	}
	pulses = append(pulses, 401, -274)

	tSec := 1.000000000
	for _, p := range pulses {
		if p > 0 {
			sb.WriteString(strings.ReplaceAll(strings.TrimSpace(
				func() string {
					s := ""
					s += formatSecRow(tSec, 0, 1)
					tSec += float64(p) / 1_000_000.0
					s += formatSecRow(tSec, 0, 0)
					return s
				}(),
			), "", "") + "\n")
		} else {
			tSec += float64(-p) / 1_000_000.0
		}
	}

	imp, err := ParseUniversalSignalFile(sb.String(), SignalImportOptions{
		Kind:         SignalSubGHz,
		FrequencyMHz: 433.92,
		Modulation:   "OOK",
		ChannelIndex: -1, // auto-select active Channel 1!
	})
	if err != nil {
		t.Fatalf("ParseUniversalSignalFile failed: %v", err)
	}
	if imp.SelectedChannel != "Channel 1" {
		t.Fatalf("expected auto-selected Channel 1, got %q", imp.SelectedChannel)
	}
	dec := DecodeSignalToData(imp.PrimaryCapture, false, false)
	if dec.BitCount != 24 || dec.HexBytes != "3C 69 02" {
		t.Fatalf("expected exact 24 bits 3C 69 02 (no ghost 25th bit), got %d bits %q", dec.BitCount, dec.HexBytes)
	}
}

func TestF50_UniversalStructure_SonySircPulseWidthRepeats(t *testing.T) {
	frame := EncodeSonySirc12IR(0x01, 0x15)
	var repeated []int
	for r := 0; r < 3; r++ {
		if r > 0 {
			repeated = append(repeated, -25000)
		}
		repeated = append(repeated, frame...)
	}
	cap := SignalCapture{Kind: SignalIR, Name: "Sony Power", RawTimingsUS: repeated}
	st := AnalyzeSignalStructure(cap, false, false)
	if st.TotalFrames != 3 || st.UniqueFrameCount != 1 {
		t.Fatalf("expected 3 total / 1 unique Sony SIRC frame, got %d / %d (%s)", st.TotalFrames, st.UniqueFrameCount, st.Summary)
	}
	if st.Frames[0].RepeatCount != 3 || st.Frames[0].Protocol != "SONY_SIRC12" {
		t.Fatalf("expected RepeatCount=3 SONY_SIRC12, got %+v", st.Frames[0])
	}
	iso, err := IsolateSignalFrame(cap, -1, false, false)
	if err != nil {
		t.Fatalf("IsolateSignalFrame failed: %v", err)
	}
	if iso.Protocol != "SONY_SIRC12" || iso.Address != "0x01" || iso.Command != "0x15" {
		t.Fatalf("expected isolated SONY_SIRC12 0x01/0x15, got %q %q %q", iso.Protocol, iso.Address, iso.Command)
	}
}

func TestF50_AutoActiveLowAndIRCarrierDemodulation_AllVariants(t *testing.T) {
	// 1. Active-Low 38 kHz NEC IR LED tap (0x80 / 0x05 & 0x06), imported even with Kind left at Sub-GHz and Invert=false
	res, _, err := GenerateDemoSignalBundle("ir-raw-38k-tap")
	if err != nil {
		t.Fatalf("GenerateDemoSignalBundle(ir-raw-38k-tap) failed: %v", err)
	}
	if !res.AutoInverted {
		t.Fatalf("expected AutoInverted=true for Active-Low IR LED tap")
	}
	if res.AutoDemodulatedHz != 38000 {
		t.Fatalf("expected AutoDemodulatedHz=38000, got %d", res.AutoDemodulatedHz)
	}
	if len(res.Captures) != 2 {
		t.Fatalf("expected 2 NEC captures, got %d", len(res.Captures))
	}
	if res.Captures[0].Kind != SignalIR || res.Captures[0].Protocol != "NEC" || res.Captures[0].Address != "0x80" || res.Captures[0].Command != "0x05" {
		t.Fatalf("expected auto-decoded NEC 0x80/0x05, got %+v", res.Captures[0])
	}
	if res.Captures[1].Protocol != "NEC" || res.Captures[1].Address != "0x80" || res.Captures[1].Command != "0x06" {
		t.Fatalf("expected auto-decoded NEC 0x80/0x06, got %+v", res.Captures[1])
	}

	// 2. Active-Low 40 kHz Sony SIRC IR LED tap (12.5us / 12.5us)
	sonyCSV := modulatePulsesToActiveLowSaleaeCSV([][]int{EncodeSonySirc12IR(0x01, 0x15)}, 12.5, 12.5, 0.5)
	sonyRes, err := ParseUniversalSignalFile(sonyCSV, SignalImportOptions{
		Kind:         SignalSubGHz,
		ChannelIndex: 0,
	})
	if err != nil {
		t.Fatalf("ParseUniversalSignalFile(Sony 40kHz) failed: %v", err)
	}
	if !sonyRes.AutoInverted || sonyRes.AutoDemodulatedHz != 40000 {
		t.Fatalf("expected AutoInverted=true and AutoDemodulatedHz=40000, got inv=%v hz=%d", sonyRes.AutoInverted, sonyRes.AutoDemodulatedHz)
	}
	if sonyRes.PrimaryCapture.Protocol != "SONY_SIRC12" || sonyRes.PrimaryCapture.Address != "0x01" || sonyRes.PrimaryCapture.Command != "0x15" {
		t.Fatalf("expected SONY_SIRC12 0x01/0x15, got %+v", sonyRes.PrimaryCapture)
	}

	// 3. Active-Low baseband TSOP4838 / VS1838B receiver (idles HIGH, no 38 kHz carrier)
	var tsop strings.Builder
	tsop.WriteString("Time [s],Channel 0\n0.000000000,1\n")
	tSec := 0.200000000
	for _, p := range EncodeNECPulseTimings(0x00, 0x45) {
		if p > 0 {
			tsop.WriteString(formatFloat9(tSec) + ",0\n")
			tSec += float64(p) / 1_000_000.0
			tsop.WriteString(formatFloat9(tSec) + ",1\n")
		} else {
			tSec += float64(-p) / 1_000_000.0
		}
	}
	tsopRes, err := ParseUniversalSignalFile(tsop.String(), SignalImportOptions{
		Kind:         SignalIR,
		ChannelIndex: 0,
	})
	if err != nil {
		t.Fatalf("ParseUniversalSignalFile(TSOP active-low) failed: %v", err)
	}
	if !tsopRes.AutoInverted || tsopRes.AutoDemodulatedHz != 0 {
		t.Fatalf("expected AutoInverted=true and AutoDemodulatedHz=0 for TSOP baseband, got inv=%v hz=%d", tsopRes.AutoInverted, tsopRes.AutoDemodulatedHz)
	}
	if tsopRes.PrimaryCapture.Protocol != "NEC" || tsopRes.PrimaryCapture.Address != "0x00" || tsopRes.PrimaryCapture.Command != "0x45" {
		t.Fatalf("expected NEC 0x00/0x45 from active-low TSOP, got %+v", tsopRes.PrimaryCapture)
	}
}

func formatSecRow(tSec float64, c0, c1 int) string {
	return strings.TrimSpace(
		func() string {
			return strings.Join([]string{
				formatFloat9(tSec),
				string(rune('0' + c0)),
				string(rune('0' + c1)),
			}, ",")
		}(),
	) + "\n"
}

func formatFloat9(v float64) string {
	// Keep dependency-free formatting matching Saleae CSV precision
	intPart := int64(v)
	frac := int64((v - float64(intPart)) * 1_000_000_000.0)
	if frac < 0 {
		frac = 0
	}
	fracStr := strings.Repeat("0", 9)
	raw := []byte(fracStr)
	for i := 8; i >= 0; i-- {
		raw[i] = byte('0' + frac%10)
		frac /= 10
	}
	return string(append([]byte(strconvItoa64(intPart)+"."), raw...))
}

func strconvItoa64(v int64) string {
	if v == 0 {
		return "0"
	}
	var buf [20]byte
	i := len(buf)
	for v > 0 {
		i--
		buf[i] = byte('0' + v%10)
		v /= 10
	}
	return string(buf[i:])
}

func TestF50_OOKPWMCroppedFinalBitAndSymbolTimings(t *testing.T) {
	// Reproduce exact 24-bit 433 MHz Keyfinder frame with 3-pulse preamble + -3978 us sync gap:
	// Signal A (53 pulses): 0x3C6901, cut right after final wide HIGH mark (no trailing LOW space!)
	// Signal B (55 pulses): 0x3C6902, followed by a narrow 1T stop pulse
	buildFrame := func(code uint32, dropLastSpace bool, addStopPulse bool) SignalCapture {
		raw := []int{400, -400, 400, -400, 400, -3978}
		for bit := 23; bit >= 0; bit-- {
			if (code>>uint(bit))&1 == 1 {
				raw = append(raw, 1200, -400)
			} else {
				raw = append(raw, 400, -1200)
			}
		}
		if dropLastSpace {
			raw = raw[:len(raw)-1] // 6 + 48 - 1 = 53 pulses
		}
		if addStopPulse {
			raw = append(raw, 400) // 6 + 48 + 1 = 55 pulses
		}
		return SignalCapture{
			ID:           "kf-test",
			Kind:         SignalSubGHz,
			Protocol:     "RAW",
			FrequencyMHz: 433.92,
			RawTimingsUS: raw,
		}
	}

	capA := buildFrame(0x3C6901, true, false)
	capB := buildFrame(0x3C6902, false, true)
	if len(capA.RawTimingsUS) != 53 || len(capB.RawTimingsUS) != 55 {
		t.Fatalf("unexpected fixture pulse counts: %d vs %d", len(capA.RawTimingsUS), len(capB.RawTimingsUS))
	}

	decA := DecodeSignalToData(capA, false, false)
	decB := DecodeSignalToData(capB, false, false)
	if decA.BitCount != 24 || decA.HexBytes != "3C 69 01" {
		t.Fatalf("expected Signal A to decode 24-bit 3C 69 01, got %d-bit %q", decA.BitCount, decA.HexBytes)
	}
	if decB.BitCount != 24 || decB.HexBytes != "3C 69 02" {
		t.Fatalf("expected Signal B to decode 24-bit 3C 69 02, got %d-bit %q", decB.BitCount, decB.HexBytes)
	}
	if decA.Bit0Timing != "+400 / -1200 us" || decA.Bit1Timing != "+1200 / -400 us" || decA.BitPeriodUS != 1600 {
		t.Fatalf("unexpected symbol timings: bit0=%q bit1=%q period=%d", decA.Bit0Timing, decA.Bit1Timing, decA.BitPeriodUS)
	}
	if !strings.Contains(decA.HeaderTiming, "3978") {
		t.Fatalf("expected preamble+sync timing with 3978, got %q", decA.HeaderTiming)
	}

	// Invert(0/1) must swap bit0Timing and bit1Timing
	decAInv := DecodeSignalToData(capA, false, true)
	if decAInv.Bit0Timing != "+1200 / -400 us" || decAInv.Bit1Timing != "+400 / -1200 us" {
		t.Fatalf("expected inverted timings to swap, got bit0=%q bit1=%q", decAInv.Bit0Timing, decAInv.Bit1Timing)
	}

	// Bit-level diff must match cleanly on 24/24 bits with XOR 00 00 03 (Bits 22..23)
	diff := ComputeSignalBitDiff(capA, capB, false, false)
	if diff.BitCountA != 24 || diff.BitCountB != 24 || diff.ChangedBitCount != 2 || diff.XorHex != "00 00 03" {
		t.Fatalf("unexpected bit diff: %+v", diff)
	}
}
