package main

import (
	"testing"

	"doubleagent/backend/hexrunner"
	"doubleagent/backend/remotedaemon"
)

func TestApp_BadCharBindingsAndRemoteDaemonParity_F43_F49(t *testing.T) {
	app := &App{}

	arr, err := app.GenerateBadCharArray(`\x00\x0a\x0d`)
	if err != nil {
		t.Fatalf("GenerateBadCharArray failed: %v", err)
	}
	if arr.ByteCount != 253 {
		t.Fatalf("expected 253 bytes, got %d", arr.ByteCount)
	}
	if arr.ExcludedLabel != `\x00\x0a\x0d` {
		t.Fatalf("unexpected ExcludedLabel: %q", arr.ExcludedLabel)
	}

	res, err := app.CompareBadCharOutput(`\x00\x0a\x0d`, arr.HexSpaced)
	if err != nil {
		t.Fatalf("CompareBadCharOutput failed: %v", err)
	}
	if !res.Clean || res.MatchedCount != 253 {
		t.Fatalf("expected clean 253/253 match, got %+v", res)
	}

	// Verify CompareBadCharOutput surfaces mismatches cleanly
	badDump := hexrunner.FormatHexDump([]byte{0x01, 0x02, 0x03})
	truncRes, err := app.CompareBadCharOutput(`\x00`, badDump)
	if err != nil {
		t.Fatalf("CompareBadCharOutput trunc failed: %v", err)
	}
	if truncRes.Clean || len(truncRes.SuspectedHex) != 1 || truncRes.SuspectedHex[0] != "04" {
		t.Fatalf("expected truncation at 04, got %+v", truncRes)
	}

	// Verify F-49 Remote Daemon RPC parity
	disp := remotedaemon.NewRPCDispatcher(app, nil)
	for _, method := range []string{"GenerateBadCharArray", "CompareBadCharOutput"} {
		if !disp.HasMethod(method) {
			t.Errorf("expected Remote Daemon RPC dispatcher to expose %s (F-49)", method)
		}
	}
}
