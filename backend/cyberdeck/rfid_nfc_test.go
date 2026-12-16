package cyberdeck

import (
	"context"
	"testing"

	"doubleagent/backend/core"
)

func TestCyberdeck_RfidAndNfcReadWriteWorkflow_F50(t *testing.T) {
	mgr := NewManager(EventCallbacks{})
	if _, err := mgr.ConnectSimulator("esp32"); err != nil {
		t.Fatalf("ConnectSimulator esp32: %v", err)
	}
	defer func() { _ = mgr.Disconnect() }()

	ctx := context.Background()

	// 1. Read 125 kHz EM4100 tag
	rfidTag, err := mgr.ReadRfid125k(ctx)
	if err != nil {
		t.Fatalf("ReadRfid125k: %v", err)
	}
	if rfidTag.Band != "lf_125k" || !rfidTag.ChecksumValid || rfidTag.UIDHex == "" {
		t.Fatalf("unexpected RFID tag: %+v", rfidTag)
	}

	// 2. Write 125 kHz T5577 tag (requires confirmWrite=true)
	if _, err := mgr.WriteRfid125k(ctx, core.RfidWriteRequest{
		Standard:     "T5577",
		UIDHex:       "11 22 33 44 55",
		ConfirmWrite: false,
	}); err == nil {
		t.Fatal("expected unconfirmed T5577 write to be rejected")
	}
	writtenRfid, err := mgr.WriteRfid125k(ctx, core.RfidWriteRequest{
		Standard:     "T5577",
		UIDHex:       "11 22 33 44 55",
		ConfirmWrite: true,
	})
	if err != nil || writtenRfid.UIDHex != "11 22 33 44 55" {
		t.Fatalf("WriteRfid125k failed: err=%v tag=%+v", err, writtenRfid)
	}

	// 3. Read 13.56 MHz NFC tag (PN532)
	nfcTag, err := mgr.ReadNfcTag(ctx)
	if err != nil {
		t.Fatalf("ReadNfcTag: %v", err)
	}
	if nfcTag.Band != "hf_13m56" || nfcTag.NdefType != "uri" || len(nfcTag.PagesHex) == 0 {
		t.Fatalf("unexpected NFC tag: %+v", nfcTag)
	}

	// 4. Write NDEF Text record
	writtenNfc, err := mgr.WriteNfcNdef(ctx, core.NfcWriteNdefRequest{
		RecordType:   "text",
		Content:      "Authorized Lab Badge",
		Language:     "en",
		ConfirmWrite: true,
	})
	if err != nil || writtenNfc.NdefPayload != "Authorized Lab Badge" {
		t.Fatalf("WriteNfcNdef failed: err=%v tag=%+v", err, writtenNfc)
	}
}
