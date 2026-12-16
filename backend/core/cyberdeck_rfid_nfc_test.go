package core

import (
	"strings"
	"testing"
)

func TestCyberdeck_Rdm6300EncodeDecodeAndChecksum_F50(t *testing.T) {
	frameHex, err := EncodeRdm6300Frame("0A 1B 2C 3D 4E")
	if err != nil {
		t.Fatalf("EncodeRdm6300Frame: %v", err)
	}
	if len(frameHex) != 28 || !strings.HasPrefix(frameHex, "02") || !strings.HasSuffix(frameHex, "03") {
		t.Fatalf("unexpected encoded frame: %s", frameHex)
	}

	tag, err := ParseRdm6300Frame(frameHex)
	if err != nil {
		t.Fatalf("ParseRdm6300Frame: %v", err)
	}
	if tag.Band != "lf_125k" || tag.Standard != "EM4100" || tag.UIDHex != "0A 1B 2C 3D 4E" || !tag.ChecksumValid {
		t.Fatalf("unexpected decoded EM4100 tag: %+v", tag)
	}
	if tag.FacilityCode != 0x0A || tag.CardNumber != 0x1B2C3D4E {
		t.Fatalf("unexpected facility/card numbers: fc=%d card=0x%X", tag.FacilityCode, tag.CardNumber)
	}

	// Corrupt checksum byte (flip last ASCII hex digit) must fail verification
	corruptPayload := tag.RawHex[:11] + "0"
	if corruptPayload == tag.RawHex {
		corruptPayload = tag.RawHex[:11] + "1"
	}
	if _, err := ParseRdm6300Frame(corruptPayload); err == nil {
		t.Fatal("expected XOR checksum mismatch error")
	}
}

func TestCyberdeck_NdefEncodeDecodeAndSafety_F50(t *testing.T) {
	// Unconfirmed write must be rejected
	if _, err := EncodeNdefMessage(NfcWriteNdefRequest{
		RecordType:   "uri",
		Content:      "https://example.local/lab",
		ConfirmWrite: false,
	}); err == nil {
		t.Fatal("expected unconfirmed NDEF write to fail")
	}

	// URI round-trip
	uriTLV, err := EncodeNdefMessage(NfcWriteNdefRequest{
		RecordType:   "uri",
		Content:      "https://example.local/lab",
		ConfirmWrite: true,
	})
	if err != nil {
		t.Fatalf("EncodeNdefMessage URI: %v", err)
	}
	if len(uriTLV)%4 != 0 {
		t.Fatalf("expected 4-byte page alignment, got %d bytes", len(uriTLV))
	}
	rType, _, payload, ok := DecodeNdefMessage(uriTLV)
	if !ok || rType != "uri" || payload != "https://example.local/lab" {
		t.Fatalf("URI round-trip mismatch: ok=%v type=%q payload=%q", ok, rType, payload)
	}

	// Text round-trip
	txtTLV, err := EncodeNdefMessage(NfcWriteNdefRequest{
		RecordType:   "text",
		Content:      "DoubleAgent Lab Tag",
		Language:     "en",
		ConfirmWrite: true,
	})
	if err != nil {
		t.Fatalf("EncodeNdefMessage Text: %v", err)
	}
	rType, _, payload, ok = DecodeNdefMessage(txtTLV)
	if !ok || rType != "text" || payload != "DoubleAgent Lab Tag" {
		t.Fatalf("Text round-trip mismatch: ok=%v type=%q payload=%q", ok, rType, payload)
	}

	// Tag identification
	std, writable := IdentifyNfcTagBySakAtqa("0044", "00")
	if !strings.Contains(std, "NTAG") || !writable {
		t.Fatalf("unexpected NTAG identification: %q writable=%v", std, writable)
	}
}
