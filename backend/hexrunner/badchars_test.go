package hexrunner_test

import (
	"bytes"
	"encoding/hex"
	"strings"
	"testing"

	"doubleagent/backend/hexrunner"
)

func TestBadCharGenerationAndDSL_F43(t *testing.T) {
	// Empty exclusion -> all 256 bytes
	all, err := hexrunner.GenerateBadCharArray("")
	if err != nil {
		t.Fatalf("GenerateBadCharArray empty failed: %v", err)
	}
	if all.ByteCount != 256 || len(all.ExcludedHex) != 0 || all.ExcludedLabel != "" {
		t.Fatalf("unexpected empty exclusion result: count=%d excl=%v label=%q", all.ByteCount, all.ExcludedHex, all.ExcludedLabel)
	}

	// Mixed formats + deduplication + sorting
	parsed, err := hexrunner.ParseByteList(`\x0d 00, 0x0a; 0a00 25`)
	if err != nil {
		t.Fatalf("ParseByteList failed: %v", err)
	}
	wantParsed := []byte{0x00, 0x0a, 0x0d, 0x25}
	if !bytes.Equal(parsed, wantParsed) {
		t.Fatalf("ParseByteList got %x, want %x", parsed, wantParsed)
	}

	// Invalid inputs must error cleanly
	for _, bad := range []string{`\xzz`, `0x`, `0xabc`, `0`, `zz`, `\x00g`} {
		if _, err := hexrunner.ParseByteList(bad); err == nil {
			t.Errorf("expected error for invalid byte list %q", bad)
		}
	}

	// Generate with exclusions
	arr, err := hexrunner.GenerateBadCharArray(`\x00\x0a\x0d`)
	if err != nil {
		t.Fatalf("GenerateBadCharArray failed: %v", err)
	}
	if arr.ByteCount != 253 {
		t.Fatalf("expected 253 bytes, got %d", arr.ByteCount)
	}
	if arr.ExcludedLabel != `\x00\x0a\x0d` {
		t.Fatalf("expected excluded label \\x00\\x0a\\x0d, got %q", arr.ExcludedLabel)
	}
	if strings.Contains(arr.DslExpr, `\x00`) || strings.Contains(arr.DslExpr, `\x0a`) || strings.Contains(arr.DslExpr, `\x0d`) {
		t.Fatalf("excluded byte leaked into DslExpr")
	}

	wantBytes, err := hex.DecodeString(arr.RawHex)
	if err != nil {
		t.Fatalf("decode RawHex: %v", err)
	}

	// DSL support: badchars(...), bytearray(...), empty parens, spaces/commas inside parens, and repeaters
	dslCases := []struct {
		expr string
		want []byte
	}{
		{`badchars(\x00\x0a\x0d)`, wantBytes},
		{`badchars(00, 0a, 0d)`, wantBytes},
		{`bytearray(\x00\x0a\x0d)`, wantBytes},
		{`BADCHARS()`, mustDecodeHex(t, all.RawHex)},
		{`A*4 badchars(\x00\x0a\x0d) u32le(0xdeadbeef)`, concatBytes([]byte("AAAA"), wantBytes, []byte{0xef, 0xbe, 0xad, 0xde})},
	}
	for _, tc := range dslCases {
		got, err := hexrunner.CompilePayload(tc.expr)
		if err != nil {
			t.Fatalf("CompilePayload(%q) error: %v", tc.expr, err)
		}
		if !bytes.Equal(got, tc.want) {
			t.Fatalf("CompilePayload(%q) length=%d want=%d mismatch", tc.expr, len(got), len(tc.want))
		}
	}

	// Unterminated parenthesis errors cleanly
	if _, err := hexrunner.CompilePayload(`badchars(00, 0a`); err == nil {
		t.Errorf("expected error for unterminated parenthesis")
	}
	// Quotes containing parens still work
	gotQuoted, err := hexrunner.CompilePayload(`"a(b)c"`)
	if err != nil || string(gotQuoted) != "a(b)c" {
		t.Fatalf("quoted parens failed: got=%q err=%v", gotQuoted, err)
	}
}

func TestBadCharCompareObservedDumps_F43(t *testing.T) {
	base, err := hexrunner.GenerateBadCharArray(`\x00`)
	if err != nil {
		t.Fatalf("GenerateBadCharArray: %v", err)
	}
	expected, err := hex.DecodeString(base.RawHex)
	if err != nil {
		t.Fatalf("decode expected: %v", err)
	}

	// 1. Clean match via FormatHexDump
	cleanRes, err := hexrunner.CompareBadCharOutput(`\x00`, hexrunner.FormatHexDump(expected))
	if err != nil {
		t.Fatalf("clean compare failed: %v", err)
	}
	if !cleanRes.Clean || cleanRes.MatchedCount != 255 || len(cleanRes.Mismatches) != 0 {
		t.Fatalf("expected clean 255/255 match, got %+v", cleanRes)
	}

	// 2. Modified byte (0x0a -> 0x00)
	mod := append([]byte(nil), expected...)
	mod[9] = 0x00 // 0x0a is at index 9 when 0x00 is excluded
	modRes, err := hexrunner.CompareBadCharOutput(`\x00`, hexrunner.FormatHexDump(mod))
	if err != nil {
		t.Fatalf("modified compare failed: %v", err)
	}
	if modRes.Clean || len(modRes.SuspectedHex) != 1 || modRes.SuspectedHex[0] != "0a" {
		t.Fatalf("expected single suspected byte 0a, got %+v", modRes)
	}
	if modRes.Mismatches[0].Kind != "modified" || modRes.Mismatches[0].Observed != "00" {
		t.Fatalf("unexpected mismatch entry: %+v", modRes.Mismatches[0])
	}

	// 3. Dropped byte (0x20 removed) with clean re-sync
	dropped := append(append([]byte(nil), expected[:0x1f]...), expected[0x20:]...)
	dropRes, err := hexrunner.CompareBadCharOutput(`\x00`, hexrunner.FormatHexDump(dropped))
	if err != nil {
		t.Fatalf("dropped compare failed: %v", err)
	}
	if dropRes.Clean || len(dropRes.SuspectedHex) != 1 || dropRes.SuspectedHex[0] != "20" || dropRes.Mismatches[0].Kind != "dropped" {
		t.Fatalf("expected single dropped byte 20, got %+v", dropRes)
	}
	if dropRes.MatchedCount != 254 {
		t.Fatalf("expected 254 matched bytes after re-sync, got %d", dropRes.MatchedCount)
	}

	// 4. Byte expansion (0x0a -> 0x0d 0x0a)
	var expanded []byte
	for _, b := range expected {
		if b == 0x0a {
			expanded = append(expanded, 0x0d, 0x0a)
		} else {
			expanded = append(expanded, b)
		}
	}
	expRes, err := hexrunner.CompareBadCharOutput(`\x00`, hexrunner.FormatHexDump(expanded))
	if err != nil {
		t.Fatalf("expanded compare failed: %v", err)
	}
	if expRes.Clean || len(expRes.SuspectedHex) != 1 || expRes.SuspectedHex[0] != "0a" {
		t.Fatalf("expected expansion suspected byte 0a, got %+v", expRes)
	}
	if expRes.MatchedCount != 254 {
		t.Fatalf("expected 254 matched bytes after expansion re-sync, got %d", expRes.MatchedCount)
	}

	// 5. Truncation after terminator
	trunc := expected[:9] // stops right before 0x0a
	truncRes, err := hexrunner.CompareBadCharOutput(`\x00`, hexrunner.FormatHexDump(trunc))
	if err != nil {
		t.Fatalf("trunc compare failed: %v", err)
	}
	if truncRes.Clean || len(truncRes.SuspectedHex) != 1 || truncRes.SuspectedHex[0] != "0a" || truncRes.Mismatches[0].Kind != "truncated" {
		t.Fatalf("expected truncation at 0a, got %+v", truncRes)
	}

	// 6. Auto-alignment past leading prefix (41 41 41 41)
	prefixed := append([]byte{0x41, 0x41, 0x41, 0x41}, expected...)
	alignRes, err := hexrunner.CompareBadCharOutput(`\x00`, hex.EncodeToString(prefixed))
	if err != nil {
		t.Fatalf("align compare failed: %v", err)
	}
	if !alignRes.Clean || alignRes.StartOffset != 4 || alignRes.MatchedCount != 255 {
		t.Fatalf("expected auto-aligned clean match at offset 4, got %+v", alignRes)
	}

	// 7. Multi-format dump parsing: debugger dash separator + ASCII column (including hex-like ASCII)
	dbgDump := "0019FF00  01 02 03 04 05 06 07 08-09 0A 0B 0C 0D 0E 0F 10  0123456789abcdef\n"
	dbgBytes, err := hexrunner.ParseObservedDump(dbgDump)
	if err != nil || len(dbgBytes) != 16 || dbgBytes[0] != 0x01 || dbgBytes[15] != 0x10 {
		t.Fatalf("debugger dump parse failed: len=%d err=%v bytes=%x", len(dbgBytes), err, dbgBytes)
	}

	// GDB style
	gdbDump := "0x7fffffffe100: 0x01 0x02 0x03 0x04\n"
	gdbBytes, err := hexrunner.ParseObservedDump(gdbDump)
	if err != nil || !bytes.Equal(gdbBytes, []byte{0x01, 0x02, 0x03, 0x04}) {
		t.Fatalf("GDB dump parse failed: bytes=%x err=%v", gdbBytes, err)
	}

	// Escaped \xHH dump
	escBytes, err := hexrunner.ParseObservedDump(`\x01\x02\x03\x04`)
	if err != nil || !bytes.Equal(escBytes, []byte{0x01, 0x02, 0x03, 0x04}) {
		t.Fatalf("escaped dump parse failed: bytes=%x err=%v", escBytes, err)
	}

	// Short xxd line with hex-digit ASCII preview column (must NOT double-parse "4142")
	shortDump := "00000000: 41 42 43 44  ABCD\n"
	shortBytes, err := hexrunner.ParseObservedDump(shortDump)
	if err != nil || !bytes.Equal(shortBytes, []byte{0x41, 0x42, 0x43, 0x44}) {
		t.Fatalf("short xxd dump parse failed: bytes=%x err=%v", shortBytes, err)
	}
}

func mustDecodeHex(t *testing.T, s string) []byte {
	t.Helper()
	b, err := hex.DecodeString(s)
	if err != nil {
		t.Fatalf("decode hex: %v", err)
	}
	return b
}

func concatBytes(slices ...[]byte) []byte {
	var out []byte
	for _, s := range slices {
		out = append(out, s...)
	}
	return out
}
