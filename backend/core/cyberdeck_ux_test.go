package core

import (
	"strings"
	"testing"
)

func TestCyberdeck_MultiProtocolDecodersAndTrim_F50(t *testing.T) {
	// 1. Samsung 32-bit IR
	samRaw := EncodeSamsung32IR(0x07, 0x02)
	proto, addr, cmd := DecodeIRMultiProtocol(samRaw)
	if proto != "SAMSUNG32" || addr != "0x07" || cmd != "0x02" {
		t.Fatalf("unexpected Samsung decode: %s %s %s", proto, addr, cmd)
	}

	// 2. Sony SIRC 12-bit IR (cmd=0x15, addr=0x01)
	sonyRaw := []int{2400, -600}
	bits := uint32(0x15) | (uint32(0x01) << 7)
	for i := 0; i < 12; i++ {
		if (bits>>uint(i))&1 == 1 {
			sonyRaw = append(sonyRaw, 1200, -600)
		} else {
			sonyRaw = append(sonyRaw, 600, -600)
		}
	}
	proto, addr, cmd = DecodeIRMultiProtocol(sonyRaw)
	if proto != "SONY_SIRC12" || addr != "0x01" || cmd != "0x15" {
		t.Fatalf("unexpected Sony SIRC decode: %s %s %s", proto, addr, cmd)
	}

	// 3. EV1527 / PT2262 24-bit Sub-GHz OOK
	evRaw := EncodeEV1527SubGHz(0xABCDE, 0x5, 350)
	capSub := NormalizeSignalCapture(SignalCapture{
		Kind:         SignalSubGHz,
		Name:         "SubGHz EV1527",
		FrequencyMHz: 433.92,
		Modulation:   "OOK",
		RawTimingsUS: evRaw,
	})
	if capSub.Protocol != "EV1527" || capSub.Address != "0xABCDE" || capSub.Command != "0x5" {
		t.Fatalf("unexpected EV1527 decode: %+v", capSub)
	}

	// 4. Trim & AutoTrim (prepend noise gap + glitch)
	noisy := append([]int{-35000, 20, -25000}, EncodeNECPulseTimings(0x00, 0x45)...)
	noisy = append(noisy, -40000)
	auto, err := AutoTrimSignalCapture(SignalCapture{
		Kind:         SignalIR,
		Name:         "Noisy NEC",
		RawTimingsUS: noisy,
	})
	if err != nil {
		t.Fatalf("AutoTrimSignalCapture failed: %v", err)
	}
	if auto.Protocol != "NEC" || auto.Address != "0x00" || auto.Command != "0x45" {
		t.Fatalf("expected NEC after auto-trim, got %+v", auto)
	}
	if !strings.HasSuffix(auto.Name, "(trimmed)") {
		t.Fatalf("expected trimmed suffix, got %q", auto.Name)
	}
}

func TestCyberdeck_MifareClassicAndSdrSweepValidation_F50(t *testing.T) {
	// Valid Block 0: UID 04 A2 3F 11 -> BCC = 04^A2^3F^11 = 88
	bcc, err := ComputeMifareBlock0BCC([]byte{0x04, 0xA2, 0x3F, 0x11})
	if err != nil || bcc != 0x88 {
		t.Fatalf("expected BCC 0x88, got 0x%02X err=%v", bcc, err)
	}
	validBlock0 := "04A23F11880804000102030405060708"
	if _, err := ValidateMifareMagicWrite(MifareWriteMagicRequest{
		MagicType:    "gen2_cuid",
		Block0Hex:    validBlock0,
		ConfirmWrite: false,
	}); err == nil {
		t.Fatal("expected unconfirmed magic write to fail")
	}
	if _, err := ValidateMifareMagicWrite(MifareWriteMagicRequest{
		MagicType:    "gen2_cuid",
		Block0Hex:    "04A23F11000804000102030405060708", // bad BCC
		ConfirmWrite: true,
	}); err == nil {
		t.Fatal("expected bad BCC magic write to fail (brick guard)")
	}
	clean, err := ValidateMifareMagicWrite(MifareWriteMagicRequest{
		MagicType:    "gen2_cuid",
		Block0Hex:    validBlock0,
		ConfirmWrite: true,
	})
	if err != nil || clean != validBlock0 {
		t.Fatalf("expected valid magic write, got %q err=%v", clean, err)
	}

	// SDR Sweep validation
	if _, err := ValidateSdrSweepConfig(SdrSweepConfig{StartFreqMHz: 430, StopFreqMHz: 420}); err == nil {
		t.Fatal("expected invalid start>stop sweep to fail")
	}
	cfg, err := ValidateSdrSweepConfig(SdrSweepConfig{StartFreqMHz: 430, StopFreqMHz: 440, Source: "sim"})
	if err != nil || cfg.StepMHz <= 0 {
		t.Fatalf("expected valid sweep config, got %+v err=%v", cfg, err)
	}
}
