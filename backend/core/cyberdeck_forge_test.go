package core

import (
	"strings"
	"testing"
)

func TestCyberdeck_ForgeProtocolSignalsRoundTrip_F50(t *testing.T) {
	cases := []struct {
		name      string
		req       ForgeProtocolRequest
		wantProto string
		wantAddr  string
		wantCmd   string
	}{
		{
			name:      "NEC",
			req:       ForgeProtocolRequest{Protocol: "NEC", AddressHex: "0x00", CommandHex: "0x45"},
			wantProto: "NEC",
			wantAddr:  "0x00",
			wantCmd:   "0x45",
		},
		{
			name:      "SAMSUNG32",
			req:       ForgeProtocolRequest{Protocol: "SAMSUNG32", AddressHex: "0x07", CommandHex: "0x02"},
			wantProto: "SAMSUNG32",
			wantAddr:  "0x07",
			wantCmd:   "0x02",
		},
		{
			name:      "SONY_SIRC12",
			req:       ForgeProtocolRequest{Protocol: "SONY_SIRC12", AddressHex: "0x01", CommandHex: "0x15"},
			wantProto: "SONY_SIRC12",
			wantAddr:  "0x01",
			wantCmd:   "0x15",
		},
		{
			name:      "RC5",
			req:       ForgeProtocolRequest{Protocol: "RC5", AddressHex: "0x04", CommandHex: "0x0C", ToggleBit: true},
			wantProto: "RC5",
			wantAddr:  "0x04",
			wantCmd:   "0x0C",
		},
		{
			name:      "EV1527",
			req:       ForgeProtocolRequest{Protocol: "EV1527", CodeHex: "0xA1B2C3", FrequencyMHz: 868.35},
			wantProto: "EV1527",
			wantAddr:  "0xA1B2C",
			wantCmd:   "0x3",
		},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			cap, err := ForgeProtocolSignal(tc.req)
			if err != nil {
				t.Fatalf("ForgeProtocolSignal(%s) failed: %v", tc.name, err)
			}
			if cap.Protocol != tc.wantProto || cap.Address != tc.wantAddr || cap.Command != tc.wantCmd {
				t.Fatalf("%s round-trip mismatch: got %s %s/%s, want %s %s/%s",
					tc.name, cap.Protocol, cap.Address, cap.Command, tc.wantProto, tc.wantAddr, tc.wantCmd)
			}
		})
	}
}

func TestCyberdeck_MultiCarrierMessageEncoderAndMifareBCC_F50(t *testing.T) {
	// 1. Sub-GHz OOK encoding
	ook, err := EncodeMessageForCarrier(EncodeMessageRequest{
		Carrier:      "subghz_ook",
		Input:        "OPEN",
		InputFormat:  "text",
		FrequencyMHz: 868.35,
		BitUs:        400,
	})
	if err != nil || ook.Capture == nil || ook.Capture.Kind != SignalSubGHz || ook.Capture.FrequencyMHz != 868.35 {
		t.Fatalf("subghz_ook encode failed: %v %+v", err, ook)
	}
	if len(ook.Capture.RawTimingsUS) < 64 {
		t.Fatalf("expected rich OOK pulse stream, got %d pulses", len(ook.Capture.RawTimingsUS))
	}

	// 2. IR NEC stream encoding
	irStream, err := EncodeMessageForCarrier(EncodeMessageRequest{
		Carrier:     "ir_nec_stream",
		Input:       "45 46",
		InputFormat: "hex",
		AddressHex:  "0x00",
	})
	if err != nil || irStream.Capture == nil || irStream.ByteCount != 2 || irStream.Capture.CarrierHz != 38000 {
		t.Fatalf("ir_nec_stream encode failed: %v %+v", err, irStream)
	}

	// 3. NFC NDEF TLV encoding
	ndef, err := EncodeMessageForCarrier(EncodeMessageRequest{
		Carrier:  "nfc_ndef",
		Input:    "https://doubleagent.local",
		NdefType: "uri",
	})
	if err != nil || ndef.ByteCount < 10 || !strings.HasPrefix(ndef.HexPayload, "03 ") {
		t.Fatalf("nfc_ndef encode failed: %v %+v", err, ndef)
	}

	// 4. MIFARE Block 0 Live-BCC calculation & validation
	b0, err := BuildMifareBlock0WithBCC("04 A2 3F 11", "08", "0400", "")
	if err != nil {
		t.Fatalf("BuildMifareBlock0WithBCC failed: %v", err)
	}
	if b0.BccHex != "88" || len(b0.Block0Hex) != 32 {
		t.Fatalf("unexpected BCC/Block0: %+v", b0)
	}
	if _, err := ValidateMifareMagicWrite(MifareWriteMagicRequest{
		MagicType:    "gen2_cuid",
		Block0Hex:    b0.Block0Hex,
		ConfirmWrite: true,
	}); err != nil {
		t.Fatalf("generated Block 0 failed strict BCC validator: %v", err)
	}
}
