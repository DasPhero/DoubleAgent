package core

import (
	"strings"
	"testing"
)

func TestF50_WiegandEncodeDecodeAndLogicAnalyzer(t *testing.T) {
	// 1. Wiegand-26 (H10301) round-trip + parity verification
	w26, err := EncodeWiegandFrame(26, 123, 45678)
	if err != nil {
		t.Fatalf("EncodeWiegandFrame(26) failed: %v", err)
	}
	if !w26.ParityValid || len(w26.RawBits) != 26 {
		t.Fatalf("unexpected W26 frame: %+v", w26)
	}
	parsed26, err := ParseWiegandBits(w26.RawBits)
	if err != nil || !parsed26.ParityValid || parsed26.FacilityCode != 123 || parsed26.CardNumber != 45678 {
		t.Fatalf("ParseWiegandBits(26) mismatch: %v %+v", err, parsed26)
	}

	// 2. Wiegand-34 round-trip
	w34, err := EncodeWiegandFrame(34, 4321, 54321)
	if err != nil {
		t.Fatalf("EncodeWiegandFrame(34) failed: %v", err)
	}
	parsed34, err := ParseWiegandBits(w34.RawBits)
	if err != nil || !parsed34.ParityValid || parsed34.FacilityCode != 4321 || parsed34.CardNumber != 54321 {
		t.Fatalf("ParseWiegandBits(34) mismatch: %v %+v", err, parsed34)
	}

	// 3. Multi-channel Logic Analyzer Wiegand D0/D1 decoding (active-low 50us pulses @ 100 kHz)
	samples := make([]uint16, 0, 2000)
	idle := uint16(0x0003) // CH0 (D0) = HIGH, CH1 (D1) = HIGH
	for i := 0; i < 20; i++ {
		samples = append(samples, idle)
	}
	for _, b := range w26.RawBits {
		lowMask := uint16(0x0002) // D0 LOW, D1 HIGH -> bit 0
		if b == '1' {
			lowMask = uint16(0x0001) // D0 HIGH, D1 LOW -> bit 1
		}
		for i := 0; i < 5; i++ { // 50 us pulse at 100 kHz
			samples = append(samples, lowMask)
		}
		for i := 0; i < 30; i++ { // 300 us inter-bit idle
			samples = append(samples, idle)
		}
	}
	frames := DecodeLogicWiegand(samples, 100000, 0, 1)
	if len(frames) != 1 {
		t.Fatalf("expected 1 decoded Wiegand frame, got %d", len(frames))
	}
	if !strings.Contains(frames[0].Label, "FC=123 CN=45678 [PARITY OK]") {
		t.Fatalf("unexpected decoded Wiegand label: %q", frames[0].Label)
	}
}

func TestF50_KeeLoq66BitAndRollingCodeClassifier(t *testing.T) {
	res, _, err := GenerateDemoSignalBundle("keeloq-rolling")
	if err != nil {
		t.Fatalf("GenerateDemoSignalBundle(keeloq-rolling) failed: %v", err)
	}
	if len(res.Captures) != 3 {
		t.Fatalf("expected 3 KeeLoq bursts, got %d", len(res.Captures))
	}
	for i, cap := range res.Captures {
		if cap.Protocol != "KEELOQ" || cap.Address != "0x1A2B3C4" || cap.Command != "0x2" {
			t.Fatalf("press %d: expected KEELOQ Serial 0x1A2B3C4 Btn 0x2, got %+v", i+1, cap)
		}
		dec := DecodeSignalToData(cap, false, false)
		if dec.BitCount != 66 || dec.Protocol != "KEELOQ" {
			t.Fatalf("press %d: expected 66-bit KEELOQ decode, got %+v", i+1, dec)
		}
	}

	mat := ComputeMultiSignalBitMatrix(res.Captures, false, false)
	if mat.BitCount != 66 || mat.RollingVerdict != "ROLLING_CODE" {
		t.Fatalf("expected ROLLING_CODE verdict across 3 KeeLoq presses, got verdict=%q (%s)", mat.RollingVerdict, mat.RollingNote)
	}
}

func TestF50_SmartMeterWMBusDissector(t *testing.T) {
	samples := SampleWMBusFrames()
	if len(samples) != 2 {
		t.Fatalf("expected 2 sample wM-Bus frames, got %d", len(samples))
	}
	// 1. Cleartext Kamstrup Water Meter
	m1 := samples[0]
	if !strings.Contains(m1.Manufacturer, "Kamstrup") || m1.SerialNumber != "12345678" || m1.Encrypted {
		t.Fatalf("unexpected cleartext wM-Bus meter: %+v", m1)
	}
	if len(m1.Readings) == 0 || !strings.Contains(m1.Readings[0], "42.350 m3") {
		t.Fatalf("expected cleartext 42.350 m3 reading, got %+v", m1.Readings)
	}
	// 2. Encrypted Techem Heat Cost Allocator
	m2 := samples[1]
	if !strings.Contains(m2.Manufacturer, "Techem") || m2.SerialNumber != "87654321" || !m2.Encrypted {
		t.Fatalf("unexpected encrypted wM-Bus meter: %+v", m2)
	}
}

func TestF50_LoRaWANMeshtasticAndNrf24ShockBurst(t *testing.T) {
	// 1. LoRa Airtime SF7 / 125 kHz / 20 bytes
	air, err := ComputeLoRaAirtime(LoRaConfig{SpreadingFactor: 7, BandwidthKHz: 125, CodingRate: 5}, 20)
	if err != nil || air.TotalMS < 40 || air.TotalMS > 80 {
		t.Fatalf("unexpected LoRa SF7 airtime: %v %+v", err, air)
	}

	// 2. LoRaWAN Unconfirmed Data Up
	lw, err := ParseLoRaFrame("40 4B 1A 01 26 80 2A 00 01 7A 9C 3E 11 55 88 99 AA BB", 868.1, -84, 7.5, "0x34")
	if err != nil || lw.Protocol != "LoRaWAN" || lw.DevAddr != "0x26011A4B" || lw.FCnt != 42 || lw.FPort != 1 {
		t.Fatalf("unexpected LoRaWAN decode: %v %+v", err, lw)
	}

	// 3. Meshtastic header
	mesh, err := ParseLoRaFrame("FF FF FF FF 78 56 34 12 01 02 03 04 63 08 00 00 48 65 6C 6C 6F", 869.525, -79, 9.0, "0x2B")
	if err != nil || mesh.Protocol != "Meshtastic" || !strings.Contains(mesh.DevAddr, "!12345678") {
		t.Fatalf("unexpected Meshtastic decode: %v %+v", err, mesh)
	}

	// 4. nRF24L01+ Enhanced ShockBurst Logitech Unifying HID detection + CRC-16
	nrf, err := ParseNrf24ShockBurstPacket("A4:31:8B:12:01", "00 C1 00 04 00 00 00 00 00 3B", 5, "2M")
	if err != nil || nrf.FreqMHz != 2405 || !strings.Contains(nrf.DeviceHint, "Logitech") || !strings.HasPrefix(nrf.CRC16Hex, "0x") {
		t.Fatalf("unexpected nRF24 ESB decode: %v %+v", err, nrf)
	}
}

func TestF50_CameAndNiceFlo12And24BitRoundTrip(t *testing.T) {
	cases := []struct {
		proto    string
		codeHex  string
		wantAddr string
		wantCmd  string
		wantHex  string
	}{
		{proto: "CAME12", codeHex: "0x5A3", wantAddr: "0x5A", wantCmd: "0x3", wantHex: "05 A3"},
		{proto: "CAME24", codeHex: "0xA1B2C3", wantAddr: "0xA1B2C", wantCmd: "0x3", wantHex: "A1 B2 C3"},
		{proto: "NICE_FLO12", codeHex: "0x7E9", wantAddr: "0x7E", wantCmd: "0x9", wantHex: "07 E9"},
		{proto: "NICE_FLO24", codeHex: "0x3C6905", wantAddr: "0x3C690", wantCmd: "0x5", wantHex: "3C 69 05"},
	}

	for _, tc := range cases {
		forged, err := ForgeProtocolSignal(ForgeProtocolRequest{
			Protocol:     tc.proto,
			CodeHex:      tc.codeHex,
			FrequencyMHz: 433.92,
		})
		if err != nil {
			t.Fatalf("ForgeProtocolSignal(%s) failed: %v", tc.proto, err)
		}
		if forged.Protocol != tc.proto || forged.Address != tc.wantAddr || forged.Command != tc.wantCmd {
			t.Fatalf("%s round-trip mismatch: got proto=%q addr=%q cmd=%q, want %q %q %q",
				tc.proto, forged.Protocol, forged.Address, forged.Command, tc.proto, tc.wantAddr, tc.wantCmd)
		}
		dec := DecodeSignalToData(forged, false, false)
		if dec.Protocol != tc.proto || dec.HexBytes != tc.wantHex {
			t.Fatalf("%s DecodeSignalToData mismatch: got proto=%q hex=%q, want %q %q",
				tc.proto, dec.Protocol, dec.HexBytes, tc.proto, tc.wantHex)
		}
	}
}
