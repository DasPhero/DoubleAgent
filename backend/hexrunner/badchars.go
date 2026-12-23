package hexrunner

import (
	"bytes"
	"encoding/hex"
	"errors"
	"fmt"
	"regexp"
	"strings"

	"doubleagent/backend/core"
)

var (
	reColonAddr = regexp.MustCompile(`^(?:0[xX])?[0-9a-fA-F]{4,16}:\s*`)
	reSpaceAddr = regexp.MustCompile(`^[0-9a-fA-F]{8,16}(\s+)`)
	reMultiSp   = regexp.MustCompile(`\s{2,}`)
)

// ParseByteList parses an expression describing a set of byte values into a deduplicated ascending slice (F-43).
// Accepted formats: empty string, `\xHH` escapes, `0xHH` literals, space/comma/semicolon-separated `HH` pairs,
// or contiguous even-length hex streams.
func ParseByteList(expr string) ([]byte, error) {
	trimmed := strings.TrimSpace(expr)
	if trimmed == "" {
		return nil, nil
	}

	var seen [256]bool
	parts := strings.FieldsFunc(trimmed, func(r rune) bool {
		return r == ' ' || r == '\t' || r == '\n' || r == '\r' || r == ',' || r == ';'
	})
	for _, tok := range parts {
		parsed, err := parseStrictHexToken(tok)
		if err != nil {
			return nil, fmt.Errorf("invalid byte token %q: %w", tok, err)
		}
		for _, b := range parsed {
			seen[b] = true
		}
	}

	out := make([]byte, 0, len(parts))
	for i := 0; i < 256; i++ {
		if seen[i] {
			out = append(out, byte(i))
		}
	}
	return out, nil
}

func parseStrictHexToken(tok string) ([]byte, error) {
	if tok == "" {
		return nil, nil
	}
	lower := strings.ToLower(tok)

	// \xHH sequence(s) with no stray non-escape characters
	if strings.Contains(lower, `\x`) {
		var out []byte
		for i := 0; i < len(tok); {
			if i+3 < len(tok) && tok[i] == '\\' && (tok[i+1] == 'x' || tok[i+1] == 'X') {
				b, err := hex.DecodeString(tok[i+2 : i+4])
				if err != nil {
					return nil, fmt.Errorf("invalid \\x escape %q", tok[i:i+4])
				}
				out = append(out, b...)
				i += 4
				continue
			}
			return nil, errors.New("expected \\xHH escape sequence")
		}
		return out, nil
	}

	// 0xHH or 0xHH...
	if strings.HasPrefix(lower, "0x") {
		hexPart := tok[2:]
		if hexPart == "" {
			return nil, errors.New("incomplete 0x hex value")
		}
		if len(hexPart) == 1 {
			hexPart = "0" + hexPart
		}
		if len(hexPart)%2 != 0 {
			return nil, errors.New("hex literal must have even digit count")
		}
		b, err := hex.DecodeString(hexPart)
		if err != nil {
			return nil, err
		}
		return b, nil
	}

	// Contiguous even-length hex digits
	if len(tok)%2 != 0 {
		return nil, errors.New("hex byte token must have even digit count")
	}
	b, err := hex.DecodeString(tok)
	if err != nil {
		return nil, err
	}
	return b, nil
}

// GenerateBadCharArray builds the full 0x00..0xFF byte sequence excluding any bytes listed in excludedExpr (F-43).
func GenerateBadCharArray(excludedExpr string) (*core.BadCharArrayResult, error) {
	excluded, err := ParseByteList(excludedExpr)
	if err != nil {
		return nil, err
	}

	var excludedSet [256]bool
	excludedHex := make([]string, 0, len(excluded))
	var excludedLabel strings.Builder
	for _, b := range excluded {
		excludedSet[b] = true
		excludedHex = append(excludedHex, fmt.Sprintf("%02x", b))
		excludedLabel.WriteString(fmt.Sprintf(`\x%02x`, b))
	}

	payload := make([]byte, 0, 256-len(excluded))
	var dslExpr strings.Builder
	dslExpr.Grow((256 - len(excluded)) * 4)
	for i := 0; i < 256; i++ {
		if excludedSet[i] {
			continue
		}
		b := byte(i)
		payload = append(payload, b)
		dslExpr.WriteString(fmt.Sprintf(`\x%02x`, b))
	}

	return &core.BadCharArrayResult{
		StartByte:     0,
		EndByte:       255,
		ExcludedHex:   excludedHex,
		ByteCount:     len(payload),
		DslExpr:       dslExpr.String(),
		HexSpaced:     formatHexSpaced(payload),
		RawHex:        hex.EncodeToString(payload),
		ExcludedLabel: excludedLabel.String(),
	}, nil
}

// ParseObservedDump extracts raw bytes from DoubleAgent/hexdump/xxd/debugger/GDB dumps or plain hex/escaped strings (F-43).
func ParseObservedDump(raw string) ([]byte, error) {
	normalized := strings.ReplaceAll(raw, "\r\n", "\n")
	if strings.TrimSpace(normalized) == "" {
		return nil, errors.New("observed byte dump is empty")
	}

	lines := strings.Split(normalized, "\n")
	var out []byte

	for lineNum, rawLine := range lines {
		line := strings.TrimSpace(rawLine)
		if line == "" || strings.HasPrefix(line, "#") || strings.HasPrefix(line, "//") {
			continue
		}

		hasPipe := false
		if pipeIdx := strings.IndexByte(line, '|'); pipeIdx >= 0 {
			line = strings.TrimSpace(line[:pipeIdx])
			hasPipe = true
			if line == "" {
				continue
			}
		}

		hasAddr := false
		if loc := reColonAddr.FindStringIndex(line); loc != nil {
			line = line[loc[1]:]
			hasAddr = true
		} else if m := reSpaceAddr.FindStringSubmatchIndex(line); m != nil {
			wsLen := m[3] - m[2]
			rest := line[m[1]:]
			if wsLen >= 2 || looksLikeDumpBody(rest) {
				line = rest
				hasAddr = true
			}
		}

		line = strings.TrimSpace(line)
		if line == "" {
			continue
		}

		if hasAddr && !hasPipe {
			b, err := parseAddressDumpBody(line)
			if err != nil {
				return nil, fmt.Errorf("line %d: %w", lineNum+1, err)
			}
			out = append(out, b...)
			continue
		}

		b, err := parseHexBodyTokens(line)
		if err != nil {
			return nil, fmt.Errorf("line %d: %w", lineNum+1, err)
		}
		out = append(out, b...)
	}

	if len(out) == 0 {
		return nil, errors.New("no valid hex bytes found in observed dump")
	}
	return out, nil
}

func looksLikeDumpBody(rest string) bool {
	fields := strings.Fields(rest)
	if len(fields) == 0 {
		return false
	}
	first := fields[0]
	if strings.Contains(first, "-") || strings.HasPrefix(strings.ToLower(first), "0x") || strings.Contains(strings.ToLower(first), `\x`) {
		return true
	}
	if len(first) == 2 || len(first) == 4 {
		_, err := hex.DecodeString(first)
		return err == nil
	}
	return false
}

func parseAddressDumpBody(body string) ([]byte, error) {
	segments := reMultiSp.Split(body, -1)
	var out []byte

	for idx, seg := range segments {
		seg = strings.TrimSpace(seg)
		if seg == "" {
			continue
		}
		if idx > 0 && len(out) > 0 {
			if isAsciiPreviewColumn(seg, len(out)) {
				break
			}
		}
		// Even within the first segment, debugger lines typically have at most 16 bytes
		// before ASCII separated by double spaces; stop once a non-hex tail starts.
		tokens := splitDumpTokens(seg)
		segBytes := make([]byte, 0, len(tokens))
		hitAsciiTail := false
		for ti, tok := range tokens {
			b, err := parseStrictHexToken(tok)
			if err != nil {
				if idx > 0 || (len(out)+len(segBytes) > 0 && ti > 0) {
					hitAsciiTail = true
					break
				}
				return nil, fmt.Errorf("invalid byte token %q: %w", tok, err)
			}
			segBytes = append(segBytes, b...)
		}
		out = append(out, segBytes...)
		if hitAsciiTail {
			break
		}
	}
	return out, nil
}

func isAsciiPreviewColumn(seg string, parsedBytes int) bool {
	if parsedBytes >= 16 {
		return true
	}
	compact := strings.ReplaceAll(seg, " ", "")
	if len(compact) == parsedBytes {
		return true
	}
	// If any token is not valid strict hex (e.g. dots, punctuation, odd-length words), treat as ASCII preview.
	for _, tok := range splitDumpTokens(seg) {
		if _, err := parseStrictHexToken(tok); err != nil {
			return true
		}
	}
	return false
}

func parseHexBodyTokens(line string) ([]byte, error) {
	var out []byte
	for _, tok := range splitDumpTokens(line) {
		b, err := parseStrictHexToken(tok)
		if err != nil {
			return nil, fmt.Errorf("invalid byte token %q: %w", tok, err)
		}
		out = append(out, b...)
	}
	return out, nil
}

func splitDumpTokens(seg string) []string {
	raw := strings.FieldsFunc(seg, func(r rune) bool {
		return r == ' ' || r == '\t' || r == ',' || r == ';'
	})
	tokens := make([]string, 0, len(raw))
	for _, tok := range raw {
		// Handle debugger mid-line separators such as "08-09".
		if strings.Contains(tok, "-") && !strings.HasPrefix(tok, "-") && !strings.HasSuffix(tok, "-") {
			parts := strings.Split(tok, "-")
			allHex := true
			for _, p := range parts {
				if _, err := parseStrictHexToken(p); err != nil || p == "" {
					allHex = false
					break
				}
			}
			if allHex {
				tokens = append(tokens, parts...)
				continue
			}
		}
		tokens = append(tokens, tok)
	}
	return tokens
}

// CompareBadCharOutput compares an observed hex/memory dump against the expected 0x00..0xFF byte array
// after applying excludedExpr (F-43).
func CompareBadCharOutput(excludedExpr string, observedDump string) (*core.BadCharCompareResult, error) {
	arr, err := GenerateBadCharArray(excludedExpr)
	if err != nil {
		return nil, err
	}
	if arr.ByteCount == 0 {
		return nil, errors.New("all bytes (0x00-0xFF) are excluded; nothing to compare")
	}

	expected, err := hex.DecodeString(arr.RawHex)
	if err != nil {
		return nil, err
	}
	observed, err := ParseObservedDump(observedDump)
	if err != nil {
		return nil, err
	}

	// Auto-align start offset when a leading buffer prefix precedes the test array.
	startOffset := 0
	checkLen := len(expected)
	if checkLen > 4 {
		checkLen = 4
	}
	if checkLen > len(observed) {
		checkLen = len(observed)
	}
	matchesAtZero := 0
	for i := 0; i < checkLen; i++ {
		if expected[i] == observed[i] {
			matchesAtZero++
		}
	}
	needAlign := (len(expected) == 1 && matchesAtZero == 0) || (len(expected) > 1 && matchesAtZero < 2)
	if needAlign {
		needleLen := len(expected)
		if needleLen > 4 {
			needleLen = 4
		}
		if idx := bytes.Index(observed, expected[:needleLen]); idx > 0 {
			startOffset = idx
		}
	}

	oi := startOffset
	matchedCount := 0
	mismatches := make([]core.BadCharMismatch, 0)
	suspectedHex := make([]string, 0)
	var suspectedSet [256]bool
	addSuspected := func(b byte) {
		if !suspectedSet[b] {
			suspectedSet[b] = true
			suspectedHex = append(suspectedHex, fmt.Sprintf("%02x", b))
		}
	}

	inMismatchRun := false
	truncatedReported := false

	for ei := 0; ei < len(expected); ei++ {
		exp := expected[ei]
		if oi >= len(observed) {
			mismatches = append(mismatches, core.BadCharMismatch{
				Index:    ei,
				Expected: fmt.Sprintf("%02x", exp),
				Observed: "",
				Kind:     "truncated",
			})
			if !truncatedReported {
				addSuspected(exp)
				truncatedReported = true
			}
			inMismatchRun = true
			continue
		}

		obs := observed[oi]
		if exp == obs {
			matchedCount++
			inMismatchRun = false
			oi++
			continue
		}

		// Dropped-byte lookahead: expected[ei] missing, stream resumes at expected[ei+1].
		if ei+1 < len(expected) && obs == expected[ei+1] &&
			(ei+2 >= len(expected) || oi+1 >= len(observed) || observed[oi+1] == expected[ei+2]) {
			mismatches = append(mismatches, core.BadCharMismatch{
				Index:    ei,
				Expected: fmt.Sprintf("%02x", exp),
				Observed: "",
				Kind:     "dropped",
			})
			addSuspected(exp)
			inMismatchRun = false
			continue
		}

		// Byte-expansion lookahead (e.g. 0x0a -> 0x0d 0x0a): expected[ei] shifted right by 1.
		if oi+1 < len(observed) && exp == observed[oi+1] &&
			(ei+1 >= len(expected) || oi+2 >= len(observed) || expected[ei+1] == observed[oi+2]) {
			mismatches = append(mismatches, core.BadCharMismatch{
				Index:    ei,
				Expected: fmt.Sprintf("%02x", exp),
				Observed: fmt.Sprintf("%02x", obs),
				Kind:     "modified",
			})
			addSuspected(exp)
			inMismatchRun = false
			oi += 2
			continue
		}

		mismatches = append(mismatches, core.BadCharMismatch{
			Index:    ei,
			Expected: fmt.Sprintf("%02x", exp),
			Observed: fmt.Sprintf("%02x", obs),
			Kind:     "modified",
		})
		if !inMismatchRun {
			addSuspected(exp)
			inMismatchRun = true
		}
		oi++
	}

	clean := len(mismatches) == 0
	var summary string
	if clean {
		summary = fmt.Sprintf("Clean! All %d/%d bytes matched with zero corruption.", matchedCount, len(expected))
	} else {
		labels := make([]string, 0, len(suspectedHex))
		for _, h := range suspectedHex {
			labels = append(labels, `\x`+h)
		}
		summary = fmt.Sprintf("%d suspected bad byte(s): %s (matched %d/%d)", len(suspectedHex), strings.Join(labels, ", "), matchedCount, len(expected))
	}

	return &core.BadCharCompareResult{
		ExpectedCount: len(expected),
		ObservedCount: len(observed),
		MatchedCount:  matchedCount,
		Clean:         clean,
		StartOffset:   startOffset,
		Mismatches:    mismatches,
		SuspectedHex:  suspectedHex,
		Summary:       summary,
	}, nil
}
