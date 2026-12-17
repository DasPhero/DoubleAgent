package core

import (
	"bufio"
	"errors"
	"fmt"
	"math"
	"sort"
	"strconv"
	"strings"
)

// SignalFrameSummary describes one unique (deduplicated) frame pattern detected inside a pulse capture (F-50).
type SignalFrameSummary struct {
	Index        int     `json:"index"`
	BurstIndex   int     `json:"burstIndex"`
	StartPulse   int     `json:"startPulse"`
	EndPulse     int     `json:"endPulse"`
	PulseCount   int     `json:"pulseCount"`
	RepeatCount  int     `json:"repeatCount"`
	DurationMS   float64 `json:"durationMs"`
	BitCount     int     `json:"bitCount"`
	Protocol     string  `json:"protocol"`
	Encoding     string  `json:"encoding"`
	Address      string  `json:"address,omitempty"`
	Command      string  `json:"command,omitempty"`
	HexBytes     string  `json:"hexBytes"`
	Bits         string  `json:"bits"`
	PreambleInfo string  `json:"preambleInfo"`
	SyncGapUS    int     `json:"syncGapUs"`
	UnitTimeUS   int     `json:"unitTimeUs"`
	IsRepeatStub bool    `json:"isRepeatStub,omitempty"`
}

// SignalStructureAnalysis summarizes bursts, repeating frames, preambles, sync gaps, and elementary Te (F-50).
type SignalStructureAnalysis struct {
	TotalPulses      int                  `json:"totalPulses"`
	TotalBursts      int                  `json:"totalBursts"`
	TotalFrames      int                  `json:"totalFrames"`
	UniqueFrameCount int                  `json:"uniqueFrameCount"`
	UnitTimeUS       int                  `json:"unitTimeUs"`
	EncodingHint     string               `json:"encodingHint"`
	PreambleSummary  string               `json:"preambleSummary"`
	SyncGapUS        int                  `json:"syncGapUs"`
	BestFrameIndex   int                  `json:"bestFrameIndex"`
	Frames           []SignalFrameSummary `json:"frames"`
	Summary          string               `json:"summary"`
}

// SignalBitRange groups consecutive static or changing bit positions in a bit-level diff (F-50).
type SignalBitRange struct {
	StartBit int    `json:"startBit"`
	EndBit   int    `json:"endBit"`
	Length   int    `json:"length"`
	Changed  bool   `json:"changed"`
	BitsA    string `json:"bitsA"`
	BitsB    string `json:"bitsB,omitempty"`
	HexA     string `json:"hexA,omitempty"`
	HexB     string `json:"hexB,omitempty"`
	Hint     string `json:"hint"`
}

// SignalBitDiffResult holds a bit-level comparison of two decoded captures (F-50).
type SignalBitDiffResult struct {
	LabelA          string           `json:"labelA"`
	LabelB          string           `json:"labelB"`
	BitCountA       int              `json:"bitCountA"`
	BitCountB       int              `json:"bitCountB"`
	ComparedBits    int              `json:"comparedBits"`
	ChangedBitCount int              `json:"changedBitCount"`
	StaticBitCount  int              `json:"staticBitCount"`
	SimilarityPct   float64          `json:"similarityPct"`
	BitsA           string           `json:"bitsA"`
	BitsB           string           `json:"bitsB"`
	DiffMask        string           `json:"diffMask"`
	HexA            string           `json:"hexA"`
	HexB            string           `json:"hexB"`
	XorHex          string           `json:"xorHex"`
	Ranges          []SignalBitRange `json:"ranges"`
	Summary         string           `json:"summary"`
}

// MultiSignalBitRow is one capture row in a multi-capture bit-alignment matrix (F-50).
type MultiSignalBitRow struct {
	CaptureID string `json:"captureId"`
	Name      string `json:"name"`
	Protocol  string `json:"protocol"`
	BitCount  int    `json:"bitCount"`
	Bits      string `json:"bits"`
	HexBytes  string `json:"hexBytes"`
}

// MultiSignalBitMatrix aligns multiple captures of equal bit width to reveal static IDs vs changing keys/counters (F-50).
type MultiSignalBitMatrix struct {
	BitCount       int                 `json:"bitCount"`
	ChangedColumns string              `json:"changedColumns"`
	StaticCount    int                 `json:"staticCount"`
	DynamicCount   int                 `json:"dynamicCount"`
	StaticMaskHex  string              `json:"staticMaskHex"`
	DynamicMaskHex string              `json:"dynamicMaskHex"`
	RollingVerdict string              `json:"rollingVerdict,omitempty"` // "FIXED_CODE" | "FIXED_ID_MULTI_KEY" | "ROLLING_CODE" | "ENCRYPTED_OR_ROLLING" | "DYNAMIC_PAYLOAD"
	RollingNote    string              `json:"rollingNote,omitempty"`
	Rows           []MultiSignalBitRow `json:"rows"`
	Ranges         []SignalBitRange    `json:"ranges"`
	Summary        string              `json:"summary"`
}

// SignalImportOptions configures universal signal file import (Saleae CSV, PulseView CSV, Flipper .sub, raw us) (F-50).
type SignalImportOptions struct {
	Name              string     `json:"name"`
	Kind              SignalKind `json:"kind"`
	FrequencyMHz      float64    `json:"frequencyMHz"`
	Modulation        string     `json:"modulation"`
	ChannelIndex      int        `json:"channelIndex"` // -1 = auto-select first active digital channel
	Invert            bool       `json:"invert"`
	AutoSplit         bool       `json:"autoSplit"`         // split multi-burst / multi-button captures automatically
	SkipAutoCondition bool       `json:"skipAutoCondition"` // when false (default), auto-detects Active-Low polarity and 30..60 kHz IR carriers
}

// SignalImportResult describes the imported capture(s) and detected file metadata (F-50).
type SignalImportResult struct {
	DetectedFormat    string          `json:"detectedFormat"`
	DetectedChannels  []string        `json:"detectedChannels,omitempty"`
	SelectedChannel   string          `json:"selectedChannel,omitempty"`
	TotalEdges        int             `json:"totalEdges"`
	BurstCount        int             `json:"burstCount"`
	AutoInverted      bool            `json:"autoInverted,omitempty"`
	AutoDemodulatedHz int             `json:"autoDemodulatedHz,omitempty"`
	PrimaryCapture    SignalCapture   `json:"primaryCapture"`
	Captures          []SignalCapture `json:"captures"`
	Summary           string          `json:"summary"`
}

type rawFrameSpan struct {
	burstIdx     int
	start        int
	end          int // inclusive index into raw timings
	syncGapUS    int
	preambleInfo string
	isRepeatStub bool
}

// AnalyzeSignalStructure inspects a pulse train to detect bursts, repeating frames, preambles,
// sync gaps, elementary unit time Te, and decoded payloads across RF and IR encodings (F-50).
func AnalyzeSignalStructure(cap SignalCapture, lsbFirst bool, invertBits bool) SignalStructureAnalysis {
	raw := cap.RawTimingsUS
	if len(raw) < 4 {
		return SignalStructureAnalysis{
			TotalPulses: len(raw),
			Summary:     "Capture has fewer than 4 pulses.",
		}
	}

	unitTe := estimateUnitTimeUS(raw)
	spans, totalBursts, dominantSyncGap := segmentRawPulsesIntoFrames(raw, unitTe)
	if len(spans) == 0 {
		spans = []rawFrameSpan{{burstIdx: 0, start: 0, end: len(raw) - 1}}
		totalBursts = 1
	}

	type groupKey struct {
		proto    string
		hex      string
		bitCount int
		stub     bool
	}
	groupOrder := make([]groupKey, 0, len(spans))
	groups := make(map[groupKey]*SignalFrameSummary, len(spans))

	for _, sp := range spans {
		if sp.start < 0 || sp.end < sp.start || sp.end >= len(raw) {
			continue
		}
		slice := make([]int, sp.end-sp.start+1)
		copy(slice, raw[sp.start:sp.end+1])

		subCap := SignalCapture{
			Kind:         cap.Kind,
			CarrierHz:    cap.CarrierHz,
			FrequencyMHz: cap.FrequencyMHz,
			Modulation:   cap.Modulation,
			RawTimingsUS: slice,
		}
		subCap = NormalizeSignalCapture(subCap)
		decoded := DecodeSignalToData(subCap, lsbFirst, invertBits)
		isStub := sp.isRepeatStub || (len(slice) <= 5 && decoded.BitCount < 4)
		preamble := sp.preambleInfo
		if preamble == "" {
			preamble = describeFramePreamble(slice, unitTe)
		}
		if isStub && preamble == "None" {
			preamble = "Short repeat / tail stub"
		}

		proto := decoded.Protocol
		if proto == "" {
			proto = subCap.Protocol
		}
		if proto == "" {
			proto = "RAW"
		}

		key := groupKey{
			proto:    proto,
			hex:      decoded.HexBytes,
			bitCount: decoded.BitCount,
			stub:     isStub,
		}
		// If undecoded (0 bits), group by approximate pulse count bucket
		if decoded.BitCount == 0 && !isStub {
			key.hex = fmt.Sprintf("RAW_%dp", len(slice))
		}

		if existing, ok := groups[key]; ok {
			existing.RepeatCount++
			if sp.syncGapUS > existing.SyncGapUS {
				existing.SyncGapUS = sp.syncGapUS
			}
			continue
		}

		frameTe := estimateUnitTimeUS(slice)
		if frameTe == 0 {
			frameTe = unitTe
		}
		summary := &SignalFrameSummary{
			Index:        len(groupOrder),
			BurstIndex:   sp.burstIdx,
			StartPulse:   sp.start,
			EndPulse:     sp.end,
			PulseCount:   len(slice),
			RepeatCount:  1,
			DurationMS:   subCap.DurationMS,
			BitCount:     decoded.BitCount,
			Protocol:     proto,
			Encoding:     decoded.Encoding,
			Address:      subCap.Address,
			Command:      subCap.Command,
			HexBytes:     decoded.HexBytes,
			Bits:         decoded.Bits,
			PreambleInfo: preamble,
			SyncGapUS:    sp.syncGapUS,
			UnitTimeUS:   frameTe,
			IsRepeatStub: isStub,
		}
		groups[key] = summary
		groupOrder = append(groupOrder, key)
	}

	frames := make([]SignalFrameSummary, 0, len(groupOrder))
	bestIdx := 0
	bestScore := -1
	for i, k := range groupOrder {
		f := *groups[k]
		f.Index = i
		frames = append(frames, f)

		score := 0
		if !f.IsRepeatStub {
			score += 1000
		}
		if f.Protocol != "" && f.Protocol != "RAW" {
			score += 200
		}
		score += f.BitCount * 4
		if f.RepeatCount > 1 {
			score += minInt(f.RepeatCount, 50)
		}
		if score > bestScore {
			bestScore = score
			bestIdx = i
		}
	}

	encHint := "Unknown"
	preSummary := "None"
	syncGap := dominantSyncGap
	if len(frames) > 0 {
		best := frames[bestIdx]
		encHint = best.Encoding
		if best.Protocol != "" && best.Protocol != "RAW" {
			encHint = fmt.Sprintf("%s (%s)", best.Protocol, best.Encoding)
		}
		preSummary = best.PreambleInfo
		if best.SyncGapUS > 0 {
			syncGap = best.SyncGapUS
		}
		if best.UnitTimeUS > 0 {
			unitTe = best.UnitTimeUS
		}
	}

	summary := fmt.Sprintf(
		"%d frames (%d unique) across %d burst(s) · Te ~%d us · Preamble: %s · Sync: %d us",
		len(spans), len(frames), totalBursts, unitTe, preSummary, syncGap,
	)
	if syncGap == 0 {
		summary = fmt.Sprintf(
			"%d frames (%d unique) across %d burst(s) · Te ~%d us · Preamble: %s",
			len(spans), len(frames), totalBursts, unitTe, preSummary,
		)
	}

	return SignalStructureAnalysis{
		TotalPulses:      len(raw),
		TotalBursts:      totalBursts,
		TotalFrames:      len(spans),
		UniqueFrameCount: len(frames),
		UnitTimeUS:       unitTe,
		EncodingHint:     encHint,
		PreambleSummary:  preSummary,
		SyncGapUS:        syncGap,
		BestFrameIndex:   bestIdx,
		Frames:           frames,
		Summary:          summary,
	}
}

// IsolateSignalFrame crops a capture down to a single clean detected frame (or best frame when frameIdx < 0) (F-50).
func IsolateSignalFrame(cap SignalCapture, frameIdx int, lsbFirst bool, invertBits bool) (SignalCapture, error) {
	analysis := AnalyzeSignalStructure(cap, lsbFirst, invertBits)
	if len(analysis.Frames) == 0 {
		return SignalCapture{}, errors.New("no complete signal frame could be isolated from this capture")
	}
	idx := frameIdx
	if idx < 0 || idx >= len(analysis.Frames) {
		idx = analysis.BestFrameIndex
	}
	f := analysis.Frames[idx]
	if f.StartPulse < 0 || f.EndPulse >= len(cap.RawTimingsUS) || f.EndPulse < f.StartPulse {
		return SignalCapture{}, errors.New("isolated frame bounds out of range")
	}
	slice := make([]int, f.EndPulse-f.StartPulse+1)
	copy(slice, cap.RawTimingsUS[f.StartPulse:f.EndPulse+1])

	out := cap
	out.RawTimingsUS = slice
	out.Protocol = ""
	out.Address = ""
	out.Command = ""
	label := fmt.Sprintf("Frame #%d", idx+1)
	if f.HexBytes != "" {
		label = fmt.Sprintf("Frame #%d [%s]", idx+1, strings.ReplaceAll(f.HexBytes, " ", ""))
	}
	baseName := strings.TrimSpace(cap.Name)
	if baseName == "" {
		baseName = "Signal"
	}
	out.Name = fmt.Sprintf("%s · %s", baseName, label)
	return NormalizeSignalCapture(out), nil
}

// ExtractUniqueSignalFrames splits a multi-frame or multi-button capture into one clean SignalCapture per unique non-stub frame (F-50).
func ExtractUniqueSignalFrames(cap SignalCapture, lsbFirst bool, invertBits bool) ([]SignalCapture, error) {
	analysis := AnalyzeSignalStructure(cap, lsbFirst, invertBits)
	if len(analysis.Frames) == 0 {
		return nil, errors.New("no frames detected in capture")
	}
	var results []SignalCapture
	for _, f := range analysis.Frames {
		if f.IsRepeatStub && len(analysis.Frames) > 1 {
			continue
		}
		iso, err := IsolateSignalFrame(cap, f.Index, lsbFirst, invertBits)
		if err != nil {
			continue
		}
		results = append(results, iso)
	}
	if len(results) == 0 {
		iso, err := IsolateSignalFrame(cap, analysis.BestFrameIndex, lsbFirst, invertBits)
		if err != nil {
			return nil, err
		}
		results = append(results, iso)
	}
	return results, nil
}

// ComputeSignalBitDiff compares two captures at the bit level, highlighting constant ID/header bits vs changing button/counter bits (F-50).
func ComputeSignalBitDiff(a, b SignalCapture, lsbFirst bool, invertBits bool) SignalBitDiffResult {
	da := DecodeSignalToData(a, lsbFirst, invertBits)
	db := DecodeSignalToData(b, lsbFirst, invertBits)

	bitsA := strings.ReplaceAll(da.Bits, " ", "")
	bitsB := strings.ReplaceAll(db.Bits, " ", "")

	res := SignalBitDiffResult{
		LabelA:    a.Name,
		LabelB:    b.Name,
		BitCountA: len(bitsA),
		BitCountB: len(bitsB),
		HexA:      da.HexBytes,
		HexB:      db.HexBytes,
	}
	if len(bitsA) == 0 || len(bitsB) == 0 {
		res.Summary = "One or both captures do not decode to a bitstream yet — isolate a single frame first."
		return res
	}

	cmpLen := len(bitsA)
	if len(bitsB) < cmpLen {
		cmpLen = len(bitsB)
	}
	res.ComparedBits = cmpLen
	res.BitsA = bitsA[:cmpLen]
	res.BitsB = bitsB[:cmpLen]

	var mask strings.Builder
	xorBits := make([]int, cmpLen)
	changed := 0
	for i := 0; i < cmpLen; i++ {
		if bitsA[i] == bitsB[i] {
			mask.WriteByte('=')
		} else {
			mask.WriteByte('^')
			xorBits[i] = 1
			changed++
		}
	}
	res.DiffMask = mask.String()
	res.ChangedBitCount = changed
	res.StaticBitCount = cmpLen - changed
	res.SimilarityPct = math.Round((float64(res.StaticBitCount)*100.0/float64(cmpLen))*10) / 10
	res.XorHex = formatCoreSpacedHex(packBitsToBytes(xorBits, lsbFirst))
	res.Ranges = buildBitDiffRanges(res.BitsA, res.BitsB, res.DiffMask)

	lenNote := ""
	if len(bitsA) != len(bitsB) {
		lenNote = fmt.Sprintf(" (length mismatch: %d vs %d bits)", len(bitsA), len(bitsB))
	}
	res.Summary = fmt.Sprintf(
		"%d/%d bits identical (%.1f%%) · %d bits changed · XOR %s%s",
		res.StaticBitCount, cmpLen, res.SimilarityPct, changed, res.XorHex, lenNote,
	)
	return res
}

// ComputeMultiSignalBitMatrix aligns multiple captures of matching bit length to expose fixed IDs vs dynamic keys/counters (F-50).
func ComputeMultiSignalBitMatrix(captures []SignalCapture, lsbFirst bool, invertBits bool) MultiSignalBitMatrix {
	if len(captures) < 2 {
		return MultiSignalBitMatrix{
			Summary: "Need at least 2 decoded captures to build a multi-signal bit matrix.",
		}
	}

	type decodedRow struct {
		cap  SignalCapture
		data SignalDecodedData
		bits string
	}
	var all []decodedRow
	lengthFreq := make(map[int]int)
	for _, c := range captures {
		d := DecodeSignalToData(c, lsbFirst, invertBits)
		bits := strings.ReplaceAll(d.Bits, " ", "")
		if len(bits) < 4 {
			continue
		}
		all = append(all, decodedRow{cap: c, data: d, bits: bits})
		lengthFreq[len(bits)]++
	}
	if len(all) < 2 {
		return MultiSignalBitMatrix{
			Summary: "Need at least 2 captures with decoded bitstreams.",
		}
	}

	// Anchor on the first capture's bit length if at least 2 captures match it; otherwise pick the most common bit length.
	targetLen := len(all[0].bits)
	if lengthFreq[targetLen] < 2 {
		bestCount := 0
		for bl, cnt := range lengthFreq {
			if cnt > bestCount || (cnt == bestCount && bl > targetLen) {
				bestCount = cnt
				targetLen = bl
			}
		}
	}

	rows := make([]MultiSignalBitRow, 0, len(all))
	for _, r := range all {
		if len(r.bits) != targetLen {
			continue
		}
		rows = append(rows, MultiSignalBitRow{
			CaptureID: r.cap.ID,
			Name:      r.cap.Name,
			Protocol:  r.data.Protocol,
			BitCount:  targetLen,
			Bits:      r.bits,
			HexBytes:  r.data.HexBytes,
		})
	}
	if len(rows) < 2 {
		return MultiSignalBitMatrix{
			Summary: "No 2 captures share the same bit length — isolate single frames first.",
		}
	}

	var colMask strings.Builder
	staticMaskBits := make([]int, targetLen)
	dynamicMaskBits := make([]int, targetLen)
	staticCount := 0
	dynamicCount := 0
	for bitIdx := 0; bitIdx < targetLen; bitIdx++ {
		ref := rows[0].Bits[bitIdx]
		varies := false
		for r := 1; r < len(rows); r++ {
			if rows[r].Bits[bitIdx] != ref {
				varies = true
				break
			}
		}
		if varies {
			colMask.WriteByte('^')
			dynamicMaskBits[bitIdx] = 1
			dynamicCount++
		} else {
			colMask.WriteByte('=')
			staticMaskBits[bitIdx] = 1
			staticCount++
		}
	}

	maskStr := colMask.String()
	ranges := buildBitDiffRanges(rows[0].Bits, "", maskStr)
	verdict, rollingNote := classifyRollingCodeMatrix(rows, maskStr, staticCount, dynamicCount)

	return MultiSignalBitMatrix{
		BitCount:       targetLen,
		ChangedColumns: maskStr,
		StaticCount:    staticCount,
		DynamicCount:   dynamicCount,
		StaticMaskHex:  formatCoreSpacedHex(packBitsToBytes(staticMaskBits, lsbFirst)),
		DynamicMaskHex: formatCoreSpacedHex(packBitsToBytes(dynamicMaskBits, lsbFirst)),
		RollingVerdict: verdict,
		RollingNote:    rollingNote,
		Rows:           rows,
		Ranges:         ranges,
		Summary: fmt.Sprintf(
			"Aligned %d captures (%d bits) · %d static bits · %d dynamic bits",
			len(rows), targetLen, staticCount, dynamicCount,
		),
	}
}

// ParseUniversalSignalFile auto-detects and imports Flipper .sub, Saleae Logic 1/2 Digital CSV,
// PulseView/sigrok CSV, or raw signed microsecond pulse lists (F-50).
func ParseUniversalSignalFile(raw string, opts SignalImportOptions) (SignalImportResult, error) {
	trimmed := strings.TrimSpace(strings.TrimPrefix(raw, "\ufeff"))
	if trimmed == "" {
		return SignalImportResult{}, errors.New("signal import content is empty")
	}

	if opts.Kind == "" {
		opts.Kind = SignalSubGHz
	}
	if opts.Kind == SignalSubGHz {
		if opts.FrequencyMHz <= 0 {
			opts.FrequencyMHz = 433.92
		}
		if strings.TrimSpace(opts.Modulation) == "" {
			opts.Modulation = "OOK"
		}
	}

	// 1. Flipper Zero SubGhz RAW (.sub)
	if strings.Contains(trimmed, "RAW_Data:") || strings.Contains(trimmed, "Flipper SubGhz") {
		cap, err := ParseFlipperSubFile(trimmed)
		if err != nil {
			return SignalImportResult{}, err
		}
		if opts.Invert {
			cap, _ = TransformSignalCapture(cap, "invert", cap.Kind, cap.FrequencyMHz, cap.Modulation)
		}
		if strings.TrimSpace(opts.Name) != "" {
			cap.Name = strings.TrimSpace(opts.Name)
		}
		return finalizeImportResult("Flipper .sub", nil, "", len(cap.RawTimingsUS), 1, []SignalCapture{cap}, opts.AutoSplit), nil
	}

	// 2. Saleae Logic / PulseView CSV (lines containing comma-separated timestamp & digital states)
	if looksLikeDigitalCSV(trimmed) {
		return parseSaleaeDigitalCSV(trimmed, opts)
	}

	// 3. Raw signed/unsigned microsecond pulse list (space/comma/newline separated integers)
	pulses := parseRawMicrosecondList(trimmed)
	if len(pulses) >= 4 {
		name := strings.TrimSpace(opts.Name)
		if name == "" {
			name = "Imported Raw Pulses"
		}
		cap := SignalCapture{
			Kind:         opts.Kind,
			Name:         name,
			Source:       "import-raw",
			FrequencyMHz: opts.FrequencyMHz,
			Modulation:   opts.Modulation,
			RawTimingsUS: pulses,
		}
		if opts.Kind == SignalIR {
			cap.CarrierHz = 38000
			cap.FrequencyMHz = 0
			cap.Modulation = ""
		}
		if opts.Invert {
			cap, _ = TransformSignalCapture(cap, "invert", cap.Kind, cap.FrequencyMHz, cap.Modulation)
		}
		cap = NormalizeSignalCapture(cap)
		return finalizeImportResult("Raw Microsecond Timings", nil, "", len(pulses), 1, []SignalCapture{cap}, opts.AutoSplit), nil
	}

	return SignalImportResult{}, errors.New("unrecognized signal format (expected Saleae CSV, PulseView CSV, Flipper .sub, or signed microsecond timings)")
}

// GenerateDemoSignalBundle synthesizes realistic multi-button demo Saleae CSV captures for immediate workflow testing (F-50).
// Supported presets: "433-multibutton", "ir-nec-multikey", "rf-manchester".
func GenerateDemoSignalBundle(preset string) (SignalImportResult, string, error) {
	switch strings.ToLower(strings.TrimSpace(preset)) {
	case "", "433-multibutton", "keyfinder":
		csvText := buildDemo433MultiButtonSaleaeCSV()
		res, err := ParseUniversalSignalFile(csvText, SignalImportOptions{
			Name:         "Demo 433 MHz 4-Button Remote",
			Kind:         SignalSubGHz,
			FrequencyMHz: 433.92,
			Modulation:   "OOK",
			ChannelIndex: 0,
			AutoSplit:    true,
		})
		return res, csvText, err

	case "ir-nec-multikey", "nec":
		csvText := buildDemoIRNecMultiKeySaleaeCSV()
		res, err := ParseUniversalSignalFile(csvText, SignalImportOptions{
			Name:         "Demo 38 kHz NEC IR Remote",
			Kind:         SignalIR,
			ChannelIndex: 0,
			AutoSplit:    true,
		})
		return res, csvText, err

	case "rf-manchester", "manchester":
		csvText := buildDemoManchesterSensorSaleaeCSV()
		res, err := ParseUniversalSignalFile(csvText, SignalImportOptions{
			Name:         "Demo 433 MHz Manchester Sensor",
			Kind:         SignalSubGHz,
			FrequencyMHz: 433.92,
			Modulation:   "OOK",
			ChannelIndex: 0,
			AutoSplit:    true,
		})
		return res, csvText, err

	case "ir-raw-38k-tap", "ir-38k":
		csvText := buildDemoRaw38kIrTapSaleaeCSV()
		res, err := ParseUniversalSignalFile(csvText, SignalImportOptions{
			Name:         "Demo Raw 38 kHz IR LED Tap",
			Kind:         SignalSubGHz, // intentionally left as Sub-GHz to verify auto-detection switches to IR 38 kHz!
			ChannelIndex: 0,
			AutoSplit:    true,
		})
		return res, csvText, err

	case "keeloq-rolling", "keeloq":
		csvText := buildDemoKeeLoqRollingSaleaeCSV()
		res, err := ParseUniversalSignalFile(csvText, SignalImportOptions{
			Name:         "Demo KeeLoq 66-bit Rolling Code",
			Kind:         SignalSubGHz,
			FrequencyMHz: 433.92,
			Modulation:   "OOK",
			ChannelIndex: 0,
			AutoSplit:    true,
		})
		return res, csvText, err

	default:
		return SignalImportResult{}, "", fmt.Errorf("unknown demo preset %q (expected 433-multibutton, ir-nec-multikey, rf-manchester, ir-raw-38k-tap, or keeloq-rolling)", preset)
	}
}

// --- Internal Structure Segmentation Helpers ---

func estimateUnitTimeUS(raw []int) int {
	durs := make([]int, 0, len(raw))
	for _, v := range raw {
		d := absInt(v)
		if d >= 40 && d <= 2500 {
			durs = append(durs, d)
		}
	}
	if len(durs) == 0 {
		return 0
	}
	sort.Ints(durs)
	// Lower quartile represents the 1T short pulse cluster across OOK PWM, Pulse-Distance, Pulse-Width & Manchester
	return durs[len(durs)/5]
}

func detectSyncGapThreshold(raw []int, unitTe int) int {
	marks := make([]int, 0, len(raw)/2)
	for _, v := range raw {
		if v > 0 {
			marks = append(marks, v)
		}
	}
	medM := medianInt(marks)
	leaderMarkThresh := maxInt(int(float64(medM)*2.5), 1800)

	spaces := make([]int, 0, len(raw)/2)
	for i, v := range raw {
		if v < 0 {
			// Skip AGC leader spaces directly following giant leader marks (e.g., NEC +9000/-4500, Samsung +4500/-4500)
			if i > 0 && raw[i-1] >= leaderMarkThresh {
				continue
			}
			d := -v
			if d >= 40 {
				spaces = append(spaces, d)
			}
		}
	}
	if len(spaces) < 4 {
		return maxInt(unitTe*6, 2500)
	}
	sort.Ints(spaces)

	// Look for the first clear bimodal jump into sync/inter-frame territory (>= 1.85x jump and >= max(1800, 4.5*Te))
	minSync := maxInt(int(float64(unitTe)*4.5), 1800)
	bestGap := 0
	bestRatio := 0.0
	for i := 0; i < len(spaces)-1; i++ {
		if spaces[i+1] < minSync {
			continue
		}
		if spaces[i] < 100 {
			continue
		}
		ratio := float64(spaces[i+1]) / float64(spaces[i])
		if ratio >= 1.85 && ratio > bestRatio {
			bestRatio = ratio
			bestGap = (spaces[i] + spaces[i+1]) / 2
			// Stop at the first strong separation between data spaces and frame sync gaps (not burst gaps)
			if spaces[i+1] < 50000 {
				break
			}
		}
	}
	if bestGap > 0 {
		return bestGap
	}
	medS := spaces[len(spaces)/2]
	return maxInt(int(float64(medS)*2.5), minSync)
}

func segmentRawPulsesIntoFrames(raw []int, unitTe int) ([]rawFrameSpan, int, int) {
	if len(raw) < 4 {
		return nil, 1, 0
	}

	syncThresh := detectSyncGapThreshold(raw, unitTe)
	burstThresh := maxInt(syncThresh*8, 180000)

	// Also detect recurring long leader/AGC marks (e.g., NEC 9000 us, Samsung 4500 us, Sony 2400 us)
	marks := make([]int, 0, len(raw)/2)
	for _, v := range raw {
		if v > 0 {
			marks = append(marks, v)
		}
	}
	medM := medianInt(marks)
	leaderMarkThresh := maxInt(int(float64(medM)*2.5), 1800)
	leaderMarks := 0
	for _, m := range marks {
		if m >= leaderMarkThresh {
			leaderMarks++
		}
	}
	hasRecurringLeader := leaderMarks >= 2

	// Collect raw segments split by sync gaps (negative spaces >= syncThresh) or recurring leader marks
	type rawChunk struct {
		burstIdx int
		start    int
		end      int // inclusive
		gapAfter int
	}
	var chunks []rawChunk
	burstIdx := 0
	segStart := 0
	// Skip leading negative idle space
	for segStart < len(raw) && raw[segStart] < 0 {
		segStart++
	}
	if segStart >= len(raw) {
		return nil, 1, 0
	}

	dominantSyncGap := 0
	for i := segStart; i < len(raw); i++ {
		v := raw[i]
		if v < 0 && -v >= syncThresh {
			// Do not split on an AGC leader space directly following a giant leader mark (e.g., NEC +9000/-4500)
			if i > segStart && raw[i-1] >= leaderMarkThresh && -v < 10000 {
				continue
			}
			gap := -v
			if gap < burstThresh && gap > dominantSyncGap {
				dominantSyncGap = gap
			}
			if i > segStart {
				chunks = append(chunks, rawChunk{
					burstIdx: burstIdx,
					start:    segStart,
					end:      i, // include the sync gap at index i
					gapAfter: gap,
				})
			}
			if gap >= burstThresh {
				burstIdx++
			}
			segStart = i + 1
			for segStart < len(raw) && raw[segStart] < 0 {
				segStart++
			}
			i = segStart - 1
			continue
		}
		if hasRecurringLeader && v > 0 && v >= leaderMarkThresh && i > segStart+2 {
			chunks = append(chunks, rawChunk{
				burstIdx: burstIdx,
				start:    segStart,
				end:      i - 1,
				gapAfter: 0,
			})
			segStart = i
		}
	}
	if segStart < len(raw) {
		end := len(raw) - 1
		if end > segStart {
			chunks = append(chunks, rawChunk{
				burstIdx: burstIdx,
				start:    segStart,
				end:      end,
				gapAfter: 0,
			})
		}
	}

	if len(chunks) == 0 {
		return []rawFrameSpan{{burstIdx: 0, start: 0, end: len(raw) - 1}}, 1, dominantSyncGap
	}

	// Merge pure leading preamble chunks (e.g. 1..16 short 1T/1T pulses + sync gap right before a payload chunk)
	// AND shift trailing short symmetric preamble pulses from the end of repeat chunks onto the start of the next frame!
	var spans []rawFrameSpan
	pendingPreStart := -1
	pendingPrePulses := 0
	pendingPreGap := 0

	for idx, ch := range chunks {
		seg := raw[ch.start : ch.end+1]
		isPre := isPurePreambleChunk(seg, unitTe, syncThresh)

		if isPre && idx+1 < len(chunks) && chunks[idx+1].burstIdx == ch.burstIdx {
			pendingPreStart = ch.start
			pendingPrePulses = countMarks(seg)
			pendingPreGap = ch.gapAfter
			continue
		}

		frameStart := ch.start
		frameEnd := ch.end
		preInfo := ""
		syncGap := ch.gapAfter

		// Trim trailing sync gap off the frame end for cleaner single-frame representation,
		// EXCEPT if it's followed by a pure preamble tail right before the sync gap.
		if frameEnd > frameStart && raw[frameEnd] < 0 && -raw[frameEnd] >= syncThresh {
			syncGap = -raw[frameEnd]
			frameEnd--
		}

		// Detect trailing symmetric 1T/1T preamble pulses right before the sync gap (e.g. continuous Keyfinder repeats)
		trailingPreStart := findTrailingPreambleStart(raw, frameStart, frameEnd, unitTe)
		nextPreStart := -1
		nextPrePulses := 0
		nextPreGap := 0
		if trailingPreStart > frameStart+8 && idx+1 < len(chunks) && chunks[idx+1].burstIdx == ch.burstIdx {
			nextPreStart = trailingPreStart
			nextPrePulses = countMarks(raw[trailingPreStart : frameEnd+1])
			nextPreGap = syncGap
			// Leave 1 stop mark if present right before the preamble, or end cleanly at trailingPreStart-1
			frameEnd = trailingPreStart - 1
			if frameEnd > frameStart && raw[frameEnd] < 0 {
				frameEnd--
			}
		}

		if pendingPreStart >= 0 {
			frameStart = pendingPreStart
			preInfo = fmt.Sprintf("%d preamble pulse(s) + %d us sync", pendingPrePulses, pendingPreGap)
			if pendingPreGap > syncGap {
				syncGap = pendingPreGap
			}
			pendingPreStart = -1
		}

		// Detect classic IR AGC / NEC repeat stub
		isStub := false
		if frameEnd-frameStart+1 <= 5 && raw[frameStart] >= 2000 {
			isStub = true
			if frameStart+1 <= frameEnd && raw[frameStart+1] < 0 {
				preInfo = fmt.Sprintf("Repeat stub +%d/%d us", raw[frameStart], raw[frameStart+1])
			}
		}

		spans = append(spans, rawFrameSpan{
			burstIdx:     ch.burstIdx,
			start:        frameStart,
			end:          frameEnd,
			syncGapUS:    syncGap,
			preambleInfo: preInfo,
			isRepeatStub: isStub,
		})

		if nextPreStart >= 0 {
			pendingPreStart = nextPreStart
			pendingPrePulses = nextPrePulses
			pendingPreGap = nextPreGap
		}
	}

	return spans, burstIdx + 1, dominantSyncGap
}

func countMarks(seg []int) int {
	c := 0
	for _, v := range seg {
		if v > 0 {
			c++
		}
	}
	return c
}

// isPurePreambleChunk returns true when a short chunk before a sync gap contains only uniform clock-sync pulses (<= 16 marks).
func isPurePreambleChunk(seg []int, unitTe int, syncThresh int) bool {
	marks := 0
	hasModulation := false
	for i := 0; i < len(seg); i++ {
		if seg[i] < 0 {
			continue
		}
		m := seg[i]
		marks++
		if i+1 < len(seg) && seg[i+1] < 0 {
			s := -seg[i+1]
			if s < syncThresh {
				hi, lo := m, s
				if lo > hi {
					hi, lo = lo, hi
				}
				if float64(hi)/float64(maxInt(lo, 1)) >= 1.75 {
					hasModulation = true
				}
			}
		}
		if unitTe > 0 && float64(m) > float64(unitTe)*2.2 {
			hasModulation = true
		}
	}
	return marks >= 1 && marks <= 16 && !hasModulation
}

// findTrailingPreambleStart checks if an OOK PWM frame ends with >= 2 consecutive symmetric ~1T/-1T preamble pairs
// directly before an inter-frame sync gap (as seen in continuous multi-repeat OOK streams).
// Never steals trailing 1T/-1T pairs from Pulse-Distance, Pulse-Width (e.g. Sony SIRC), or Manchester frames where 1T/-1T is real data.
func findTrailingPreambleStart(raw []int, start, end, unitTe int) int {
	if unitTe <= 0 || end-start < 20 {
		return -1
	}
	// Verify that the core payload is actually OOK PWM (both short-mark/long-space and long-mark/short-space pairs)
	if !isSpanOOKPWM(raw[start:end+1], unitTe) {
		return -1
	}
	maxPreDur := int(float64(unitTe) * 1.65)
	minPreDur := int(float64(unitTe) * 0.55)

	// Walk backwards from end counting short mark/space pairs (~1T)
	i := end
	shortMarks := 0
	firstShortMarkIdx := -1
	for i >= start {
		if raw[i] < 0 {
			d := -raw[i]
			if d >= minPreDur && d <= maxPreDur {
				i--
				continue
			}
			break
		}
		d := raw[i]
		if d >= minPreDur && d <= maxPreDur {
			// Check the preceding space: if it was a long 3T space (part of a 0-bit), STOP — that mark is a stop pulse or data mark
			if i-1 >= start && raw[i-1] < 0 && -raw[i-1] > maxPreDur {
				// This mark is the stop pulse right after the last 0-bit; include it if we already have >=2 preamble pulses after it
				break
			}
			shortMarks++
			firstShortMarkIdx = i
			i--
			continue
		}
		break
	}
	// Require at least 2 trailing short symmetric pulses to treat as preamble
	if shortMarks >= 2 && firstShortMarkIdx > start+8 {
		return firstShortMarkIdx
	}
	return -1
}

// isSpanOOKPWM checks whether a pulse span contains bimodal asymmetric mark/space pairs (both m<<s and m>>s).
func isSpanOOKPWM(seg []int, unitTe int) bool {
	if unitTe <= 0 || len(seg) < 12 {
		return false
	}
	longSpaceCount := 0
	longMarkCount := 0
	totalPairs := 0
	for i := 0; i+1 < len(seg); i++ {
		if seg[i] < 0 {
			continue
		}
		m := seg[i]
		if seg[i+1] >= 0 {
			continue
		}
		s := -seg[i+1]
		i++
		if m > unitTe*6 || s > unitTe*6 {
			continue
		}
		totalPairs++
		if float64(s)/float64(maxInt(m, 1)) >= 1.75 {
			longSpaceCount++
		} else if float64(m)/float64(maxInt(s, 1)) >= 1.75 {
			longMarkCount++
		}
	}
	// True OOK PWM has both asymmetric polarities (or predominantly asymmetric pairs, never Sony SIRC where s is always 1T)
	return totalPairs >= 8 && longSpaceCount >= 2 && longMarkCount >= 2 && float64(longSpaceCount+longMarkCount)/float64(totalPairs) >= 0.65
}

func describeFramePreamble(slice []int, unitTe int) string {
	if len(slice) < 2 {
		return "None"
	}
	// Check for leading AGC/leader mark (NEC 9000/-4500, Samsung 4500/-4500, Sony 2400/-600)
	firstIdx := 0
	for firstIdx < len(slice) && slice[firstIdx] < 0 {
		firstIdx++
	}
	if firstIdx >= len(slice) {
		return "None"
	}
	m0 := slice[firstIdx]
	s0 := 0
	if firstIdx+1 < len(slice) && slice[firstIdx+1] < 0 {
		s0 = -slice[firstIdx+1]
	}
	if unitTe > 0 && m0 >= maxInt(int(float64(unitTe)*2.5), 1800) {
		if s0 > 0 {
			return fmt.Sprintf("Leader +%d/-%d us", m0, s0)
		}
		return fmt.Sprintf("Leader +%d us", m0)
	}

	// Check for leading short preamble pulses + sync gap
	syncThresh := detectSyncGapThreshold(slice, unitTe)
	limit := len(slice) / 3
	if limit > 32 {
		limit = 32
	}
	preMarks := 0
	for i := firstIdx; i < limit; i++ {
		if slice[i] > 0 {
			preMarks++
		} else if -slice[i] >= syncThresh {
			return fmt.Sprintf("%d preamble pulse(s) + %d us sync", preMarks, -slice[i])
		}
	}
	return "None"
}

func buildBitDiffRanges(bitsA, bitsB, mask string) []SignalBitRange {
	if len(mask) == 0 {
		return nil
	}
	var ranges []SignalBitRange
	start := 0
	for start < len(mask) {
		changed := mask[start] == '^'
		end := start
		for end+1 < len(mask) && (mask[end+1] == '^') == changed {
			end++
		}
		segA := bitsA[start : end+1]
		segB := ""
		if len(bitsB) >= end+1 {
			segB = bitsB[start : end+1]
		}
		length := end - start + 1
		hint := "Static (likely Device ID / Header)"
		if changed {
			if length <= 6 {
				hint = "Dynamic (likely Button / Key / Flag)"
			} else {
				hint = "Dynamic (likely Counter / Payload / Checksum)"
			}
		}
		ranges = append(ranges, SignalBitRange{
			StartBit: start,
			EndBit:   end,
			Length:   length,
			Changed:  changed,
			BitsA:    segA,
			BitsB:    segB,
			HexA:     bitStringToHex(segA),
			HexB:     bitStringToHex(segB),
			Hint:     hint,
		})
		start = end + 1
	}
	return ranges
}

func bitStringToHex(bitStr string) string {
	if bitStr == "" {
		return ""
	}
	var val uint64
	if len(bitStr) <= 64 {
		for _, ch := range bitStr {
			val <<= 1
			if ch == '1' {
				val |= 1
			}
		}
		nibbles := (len(bitStr) + 3) / 4
		return fmt.Sprintf("0x%0*X", nibbles, val)
	}
	bits := make([]int, len(bitStr))
	for i, ch := range bitStr {
		if ch == '1' {
			bits[i] = 1
		}
	}
	return "0x" + strings.ReplaceAll(formatCoreSpacedHex(packBitsToBytes(bits, false)), " ", "")
}

// --- Universal Saleae / PulseView CSV & Raw Microsecond Importer ---

func looksLikeDigitalCSV(raw string) bool {
	scanner := bufio.NewScanner(strings.NewReader(raw))
	checked := 0
	for scanner.Scan() && checked < 8 {
		line := strings.TrimSpace(scanner.Text())
		if line == "" || strings.HasPrefix(line, "#") || strings.HasPrefix(line, ";") {
			continue
		}
		checked++
		low := strings.ToLower(line)
		if strings.Contains(line, ",") && (strings.Contains(low, "time") || strings.Contains(low, "channel")) {
			return true
		}
		parts := strings.Split(line, ",")
		if len(parts) >= 2 {
			if _, err := strconv.ParseFloat(strings.TrimSpace(parts[0]), 64); err == nil {
				s1 := strings.TrimSpace(parts[1])
				if s1 == "0" || s1 == "1" {
					return true
				}
			}
		}
	}
	return false
}

func parseSaleaeDigitalCSV(raw string, opts SignalImportOptions) (SignalImportResult, error) {
	scanner := bufio.NewScanner(strings.NewReader(raw))
	// Allow long lines if many channels exist
	scanner.Buffer(make([]byte, 0, 64*1024), 1024*1024)

	var headers []string
	type csvEdge struct {
		tSec float64
		vals []uint8
	}

	const maxCSVRows = 500000
	edges := make([]csvEdge, 0, 1024)
	numChannels := 0

	for scanner.Scan() {
		line := strings.TrimSpace(scanner.Text())
		if line == "" || strings.HasPrefix(line, "#") || strings.HasPrefix(line, ";") {
			continue
		}
		parts := strings.Split(line, ",")
		if len(parts) < 2 {
			continue
		}
		tVal, err := strconv.ParseFloat(strings.TrimSpace(parts[0]), 64)
		if err != nil {
			if len(headers) == 0 {
				for _, p := range parts[1:] {
					headers = append(headers, strings.TrimSpace(p))
				}
			}
			continue
		}
		vals := make([]uint8, len(parts)-1)
		valid := true
		for i := 1; i < len(parts); i++ {
			s := strings.TrimSpace(parts[i])
			if s == "1" || strings.EqualFold(s, "true") || strings.EqualFold(s, "high") {
				vals[i-1] = 1
			} else if s == "0" || strings.EqualFold(s, "false") || strings.EqualFold(s, "low") {
				vals[i-1] = 0
			} else {
				fv, ferr := strconv.ParseFloat(s, 64)
				if ferr != nil {
					valid = false
					break
				}
				if fv > 0.5 {
					vals[i-1] = 1
				}
			}
		}
		if !valid {
			continue
		}
		if len(vals) > numChannels {
			numChannels = len(vals)
		}
		edges = append(edges, csvEdge{tSec: tVal, vals: vals})
		if len(edges) >= maxCSVRows {
			break
		}
	}
	if len(edges) < 4 || numChannels == 0 {
		return SignalImportResult{}, errors.New("CSV does not contain enough digital edge transitions (need >= 4 rows)")
	}

	if len(headers) < numChannels {
		for i := len(headers); i < numChannels; i++ {
			headers = append(headers, fmt.Sprintf("Channel %d", i))
		}
	}

	// Pick channel index: user-selected or first channel with the most transitions
	selCh := opts.ChannelIndex
	if selCh < 0 || selCh >= numChannels {
		bestCh := 0
		bestTrans := -1
		for ch := 0; ch < numChannels; ch++ {
			trans := 0
			prev := edges[0].vals[ch]
			for i := 1; i < len(edges); i++ {
				if ch < len(edges[i].vals) && edges[i].vals[ch] != prev {
					trans++
					prev = edges[i].vals[ch]
				}
			}
			if trans > bestTrans {
				bestTrans = trans
				bestCh = ch
			}
		}
		selCh = bestCh
	}

	// Auto-detect Active-Low polarity (e.g. direct IR LED cathode tap or TSOP4838/VS1838B open-collector receiver)
	// when the user did not manually force Invert and auto-conditioning is enabled.
	effectiveInvert := opts.Invert
	autoInverted := false
	if !opts.Invert && !opts.SkipAutoCondition && selCh < len(edges[0].vals) && edges[0].vals[selCh] == 1 {
		var longHighUS, longLowUS, totalHighUS, totalLowUS int64
		longHighCnt, longLowCnt := 0, 0
		pT := edges[0].tSec
		pL := edges[0].vals[selCh]
		for i := 1; i < len(edges); i++ {
			if selCh >= len(edges[i].vals) {
				continue
			}
			l := edges[i].vals[selCh]
			if l == pL {
				continue
			}
			dt := int64(math.Round((edges[i].tSec - pT) * 1_000_000.0))
			if dt < 1 {
				dt = 1
			}
			if pL == 1 {
				totalHighUS += dt
				if dt >= 1500 {
					longHighUS += dt
					longHighCnt++
				}
			} else {
				totalLowUS += dt
				if dt >= 1500 {
					longLowUS += dt
					longLowCnt++
				}
			}
			pT = edges[i].tSec
			pL = l
		}
		if (longHighCnt > 0 && longHighUS > longLowUS*2) ||
			(longHighCnt == 0 && longLowCnt == 0 && totalHighUS > (totalLowUS*3)/2) {
			effectiveInvert = true
			autoInverted = true
		}
	}

	// Convert edge transitions on selected channel into full signed microsecond bursts (splitting on > 180 ms idle gaps so 108ms NEC/RC5 repeats stay grouped)
	const burstGapUS = 180000 // 180 ms separates distinct button presses / bursts
	type rawBurst struct {
		startSec float64
		pulses   []int
	}
	var bursts []rawBurst
	var curPulses []int
	curStartSec := 0.0

	prevTime := edges[0].tSec
	prevLevel := uint8(0)
	if selCh < len(edges[0].vals) {
		prevLevel = edges[0].vals[selCh]
	}
	if effectiveInvert {
		prevLevel ^= 1
	}

	totalTransitions := 0
	for i := 1; i < len(edges); i++ {
		if selCh >= len(edges[i].vals) {
			continue
		}
		lvl := edges[i].vals[selCh]
		if effectiveInvert {
			lvl ^= 1
		}
		if lvl == prevLevel {
			continue
		}
		totalTransitions++
		dtUS := int(math.Round((edges[i].tSec - prevTime) * 1_000_000.0))
		if dtUS <= 0 {
			dtUS = 1
		}

		if prevLevel == 1 {
			if len(curPulses) == 0 {
				curStartSec = prevTime
			}
			curPulses = append(curPulses, dtUS)
		} else {
			// Negative LOW space
			if len(curPulses) > 0 {
				if dtUS >= burstGapUS {
					bursts = append(bursts, rawBurst{startSec: curStartSec, pulses: curPulses})
					curPulses = nil
				} else {
					curPulses = append(curPulses, -dtUS)
				}
			}
		}
		prevTime = edges[i].tSec
		prevLevel = lvl
	}
	if len(curPulses) >= 4 {
		bursts = append(bursts, rawBurst{startSec: curStartSec, pulses: curPulses})
	}
	if len(bursts) == 0 {
		return SignalImportResult{}, fmt.Errorf("channel %q has no usable pulse transitions", headers[selCh])
	}

	baseName := strings.TrimSpace(opts.Name)
	if baseName == "" {
		baseName = fmt.Sprintf("Saleae %s", headers[selCh])
	}

	captures := make([]SignalCapture, 0, len(bursts))
	autoDemodHz := 0
	for bIdx, b := range bursts {
		if len(b.pulses) < 4 {
			continue
		}
		pulses := b.pulses
		effKind := opts.Kind
		effCarrierHz := 0
		effFreqMHz := opts.FrequencyMHz
		effMod := opts.Modulation

		// Auto-detect and envelope-demodulate 30..60 kHz IR carriers (36/38/40/56 kHz) BEFORE truncation or frame splitting!
		if !opts.SkipAutoCondition {
			if demodPulses, estHz, ok := autoDemodulateIRCarrier(pulses); ok {
				pulses = demodPulses
				effKind = SignalIR
				effCarrierHz = estHz
				effFreqMHz = 0
				effMod = ""
				if autoDemodHz == 0 {
					autoDemodHz = estHz
				}
			}
		}

		// If a single burst has > MaxSignalRawPulses (e.g. 55 repeats = 3000+ pulses), keep a clean slice
		// OR isolate its best representative frame when multi-burst auto-split is active.
		burstCap := SignalCapture{
			Kind:         effKind,
			Name:         baseName,
			Source:       "import-saleae-csv",
			CarrierHz:    effCarrierHz,
			FrequencyMHz: effFreqMHz,
			Modulation:   effMod,
			RawTimingsUS: pulses,
		}
		if effKind == SignalIR {
			if burstCap.CarrierHz <= 0 {
				burstCap.CarrierHz = 38000
			}
			burstCap.FrequencyMHz = 0
			burstCap.Modulation = ""
		}

		if len(bursts) > 1 {
			// For multi-burst captures (e.g. 6 buttons pressed in one CSV), auto-isolate each burst's cleanest frame
			// so every button press becomes a clean, replayable, bit-diffable capture!
			if opts.AutoSplit || len(pulses) > MaxSignalRawPulses {
				analysis := AnalyzeSignalStructure(burstCap, false, false)
				if len(analysis.Frames) > 0 {
					best := analysis.Frames[analysis.BestFrameIndex]
					if best.StartPulse >= 0 && best.EndPulse < len(pulses) && best.EndPulse >= best.StartPulse {
						isoSlice := make([]int, best.EndPulse-best.StartPulse+1)
						copy(isoSlice, pulses[best.StartPulse:best.EndPulse+1])
						burstCap.RawTimingsUS = isoSlice
					}
					hexTag := ""
					if best.HexBytes != "" {
						hexTag = " [" + strings.ReplaceAll(best.HexBytes, " ", "") + "]"
					}
					burstCap.Name = fmt.Sprintf("%s · Burst #%d%s (x%d)", baseName, bIdx+1, hexTag, best.RepeatCount)
				} else {
					burstCap.Name = fmt.Sprintf("%s · Burst #%d (%.2fs)", baseName, bIdx+1, b.startSec)
				}
			} else {
				burstCap.Name = fmt.Sprintf("%s · Burst #%d (%.2fs)", baseName, bIdx+1, b.startSec)
			}
		}

		captures = append(captures, NormalizeSignalCapture(burstCap))
	}
	if len(captures) == 0 {
		return SignalImportResult{}, errors.New("no valid signal bursts found in CSV")
	}

	res := finalizeImportResult("Saleae / Digital CSV", headers, headers[selCh], totalTransitions, len(bursts), captures, false)
	res.AutoInverted = autoInverted
	res.AutoDemodulatedHz = autoDemodHz
	var condNotes []string
	if autoInverted {
		condNotes = append(condNotes, "Auto-inverted Active-Low")
	}
	if autoDemodHz > 0 {
		condNotes = append(condNotes, fmt.Sprintf("Auto-demodulated %.0f kHz IR carrier", float64(autoDemodHz)/1000.0))
	}
	if len(condNotes) > 0 {
		res.Summary = res.Summary + " · " + strings.Join(condNotes, " · ")
	}
	return res, nil
}

// autoDemodulateIRCarrier detects raw 30..60 kHz modulated IR carrier bursts (36/38/40/56 kHz)
// and merges inter-cycle carrier spaces into clean baseband mark/space microsecond timings (F-50).
func autoDemodulateIRCarrier(pulses []int) ([]int, int, bool) {
	if len(pulses) < 48 {
		return nil, 0, false
	}
	shortCount := 0
	var periods []int
	for i := 0; i < len(pulses); i++ {
		d := absInt(pulses[i])
		if d >= 5 && d <= 34 {
			shortCount++
			if pulses[i] > 0 && i+1 < len(pulses) && pulses[i+1] < 0 {
				sp := -pulses[i+1]
				if sp >= 5 && sp <= 34 {
					p := d + sp
					if p >= 15 && p <= 40 { // 25..66 kHz
						periods = append(periods, p)
					}
				}
			}
		}
	}
	if shortCount < 32 || shortCount*100/len(pulses) < 55 || len(periods) < 16 {
		return nil, 0, false
	}

	medPeriod := medianInt(periods)
	if medPeriod < 15 || medPeriod > 40 {
		return nil, 0, false
	}
	estHz := int(math.Round(1_000_000.0 / float64(medPeriod)))
	// Snap to the closest common IR carrier frequency within +/-1.5 kHz
	bestStd := estHz
	bestDelta := 1501
	for _, std := range []int{36000, 38000, 40000, 56000} {
		delta := absInt(estHz - std)
		if delta < bestDelta {
			bestDelta = delta
			bestStd = std
		}
	}
	estHz = bestStd

	mergeGapMax := maxInt(int(float64(medPeriod)*1.9), 48)
	var out []int
	curMark := 0
	for _, v := range pulses {
		if v > 0 {
			curMark += v
			continue
		}
		sp := -v
		if curMark > 0 && sp <= mergeGapMax {
			curMark += sp
			continue
		}
		if curMark > 0 {
			out = append(out, curMark)
			curMark = 0
		}
		if sp > 0 {
			out = append(out, -sp)
		}
	}
	if curMark > 0 {
		out = append(out, curMark)
	}
	if len(out) < 4 {
		return nil, 0, false
	}
	return out, estHz, true
}

func parseRawMicrosecondList(raw string) []int {
	replacer := strings.NewReplacer(",", " ", ";", " ", "\t", " ", "\r", " ", "\n", " ")
	fields := strings.Fields(replacer.Replace(raw))
	pulses := make([]int, 0, len(fields))
	for i, f := range fields {
		v, err := strconv.Atoi(f)
		if err != nil || v == 0 {
			continue
		}
		// If all values are unsigned positive integers, alternate +mark, -space
		if i > 0 && v > 0 && len(pulses) > 0 && pulses[len(pulses)-1] > 0 {
			v = -v
		}
		pulses = append(pulses, v)
		if len(pulses) >= MaxSignalRawPulses {
			break
		}
	}
	return pulses
}

func finalizeImportResult(
	format string,
	channels []string,
	selectedCh string,
	totalEdges int,
	burstCount int,
	captures []SignalCapture,
	autoSplitSingle bool,
) SignalImportResult {
	if autoSplitSingle && len(captures) == 1 {
		analysis := AnalyzeSignalStructure(captures[0], false, false)
		if analysis.UniqueFrameCount > 1 {
			if extracted, err := ExtractUniqueSignalFrames(captures[0], false, false); err == nil && len(extracted) > 1 {
				captures = append(captures, extracted...)
			}
		}
	}
	primary := captures[0]
	summary := fmt.Sprintf("Imported %s · %d burst(s) · %d capture(s) ready", format, burstCount, len(captures))
	if selectedCh != "" {
		summary = fmt.Sprintf("Imported %s (%s, %d edges) · %d burst(s) · %d capture(s) ready", format, selectedCh, totalEdges, burstCount, len(captures))
	}
	return SignalImportResult{
		DetectedFormat:   format,
		DetectedChannels: channels,
		SelectedChannel:  selectedCh,
		TotalEdges:       totalEdges,
		BurstCount:       burstCount,
		PrimaryCapture:   primary,
		Captures:         captures,
		Summary:          summary,
	}
}

// --- Synthetic Multi-Variant Demo CSV Generators ---

func pulsesToSaleaeCSV(bursts [][]int, interBurstSec float64) string {
	var sb strings.Builder
	sb.WriteString("Time [s],Channel 0\n")
	sb.WriteString("0.000000000,0\n")
	tSec := 0.250000000
	for bIdx, pulses := range bursts {
		if bIdx > 0 {
			tSec += interBurstSec
		}
		for _, p := range pulses {
			if p == 0 {
				continue
			}
			if p > 0 {
				sb.WriteString(fmt.Sprintf("%.9f,1\n", tSec))
				tSec += float64(p) / 1_000_000.0
				sb.WriteString(fmt.Sprintf("%.9f,0\n", tSec))
			} else {
				tSec += float64(-p) / 1_000_000.0
			}
		}
	}
	return sb.String()
}

// buildDemo433MultiButtonSaleaeCSV creates a 4-button 433.92 MHz OOK PWM remote CSV (Te=400us, 3-pulse preamble + 4ms sync, ID 0xA5C30, Keys 1..4, 6 repeats each).
func buildDemo433MultiButtonSaleaeCSV() string {
	const (
		te      = 400
		devID   = uint32(0xA5C30)
		repeats = 6
	)
	bursts := make([][]int, 0, 4)
	for key := uint32(1); key <= 4; key++ {
		code24 := (devID << 4) | (key & 0xF)
		var burst []int
		for r := 0; r < repeats; r++ {
			// 3-pulse clock preamble + 4 ms sync gap
			burst = append(burst, te, -te, te, -te, te, -3980)
			for bit := 23; bit >= 0; bit-- {
				if (code24>>uint(bit))&1 == 1 {
					burst = append(burst, te*3, -te)
				} else {
					burst = append(burst, te, -(te * 3))
				}
			}
			burst = append(burst, te, -te) // stop pulse before next repeat
		}
		bursts = append(bursts, burst)
	}
	return pulsesToSaleaeCSV(bursts, 0.85)
}

// buildDemoIRNecMultiKeySaleaeCSV creates a 3-button 38 kHz NEC IR remote CSV (Addr 0x00, Cmds 0x45/0x46/0x47 + NEC repeat stubs).
func buildDemoIRNecMultiKeySaleaeCSV() string {
	cmds := []uint8{0x45, 0x46, 0x47}
	bursts := make([][]int, 0, len(cmds))
	for _, cmd := range cmds {
		frame := EncodeNECPulseTimings(0x00, cmd)
		var burst []int
		burst = append(burst, frame...)
		burst = append(burst, -40000)
		// Add 2 canonical NEC repeat stubs (9000/-2250/+562)
		burst = append(burst, 9000, -2250, 562, -96000)
		burst = append(burst, 9000, -2250, 562)
		bursts = append(bursts, burst)
	}
	return pulsesToSaleaeCSV(bursts, 0.65)
}

// buildDemoManchesterSensorSaleaeCSV creates a 3-reading 433.92 MHz Manchester sensor CSV (static 16-bit ID 0xBEEF + changing 8-bit sensor byte).
func buildDemoManchesterSensorSaleaeCSV() string {
	const te = 500
	payloads := []uint32{0xBEEF16, 0xBEEF17, 0xBEEF19}
	bursts := make([][]int, 0, len(payloads))
	for _, code := range payloads {
		frame := encodeManchester24(code, te)
		var burst []int
		for r := 0; r < 3; r++ {
			if r > 0 {
				burst = append(burst, -12000)
			}
			burst = append(burst, frame...)
		}
		bursts = append(bursts, burst)
	}
	return pulsesToSaleaeCSV(bursts, 0.70)
}

func encodeManchester24(code24 uint32, te int) []int {
	// IEEE 802.3 Manchester: bit 1 = HIGH->LOW (1,0), bit 0 = LOW->HIGH (0,1)
	halfBits := make([]int, 0, 48)
	for i := 23; i >= 0; i-- {
		if (code24>>uint(i))&1 == 1 {
			halfBits = append(halfBits, 1, 0)
		} else {
			halfBits = append(halfBits, 0, 1)
		}
	}
	// Run-length encode half-bits into signed microsecond timings
	var pulses []int
	idx := 0
	for idx < len(halfBits) && halfBits[idx] == 0 {
		idx++ // start on first HIGH mark
	}
	for idx < len(halfBits) {
		lvl := halfBits[idx]
		run := 0
		for idx < len(halfBits) && halfBits[idx] == lvl {
			run++
			idx++
		}
		if lvl == 1 {
			pulses = append(pulses, run*te)
		} else {
			pulses = append(pulses, -(run * te))
		}
	}
	return pulses
}

// modulatePulsesToActiveLowSaleaeCSV synthesizes an active-low (idle HIGH) carrier-modulated IR LED tap CSV.
func modulatePulsesToActiveLowSaleaeCSV(bursts [][]int, carrierMarkUS, carrierSpaceUS float64, interBurstSec float64) string {
	var sb strings.Builder
	sb.WriteString("Time [s],Channel 0\n")
	sb.WriteString("0.000000000,1\n")
	tSec := 0.250000000
	periodUS := carrierMarkUS + carrierSpaceUS
	for bIdx, pulses := range bursts {
		if bIdx > 0 {
			tSec += interBurstSec
		}
		for _, p := range pulses {
			if p == 0 {
				continue
			}
			if p > 0 {
				elapsed := 0.0
				dur := float64(p)
				for elapsed < dur {
					sb.WriteString(fmt.Sprintf("%.9f,0\n", tSec))
					tSec += carrierMarkUS / 1_000_000.0
					sb.WriteString(fmt.Sprintf("%.9f,1\n", tSec))
					if elapsed+periodUS >= dur {
						break
					}
					tSec += carrierSpaceUS / 1_000_000.0
					elapsed += periodUS
				}
			} else {
				tSec += float64(-p) / 1_000_000.0
			}
		}
	}
	return sb.String()
}

// buildDemoRaw38kIrTapSaleaeCSV creates an Active-Low 38 kHz IR LED tap CSV with 2 NEC keys (0x80/0x05 & 0x80/0x06).
func buildDemoRaw38kIrTapSaleaeCSV() string {
	bursts := [][]int{
		EncodeNECPulseTimings(0x80, 0x05),
		EncodeNECPulseTimings(0x80, 0x06),
	}
	return modulatePulsesToActiveLowSaleaeCSV(bursts, 12.0, 14.3, 0.65)
}

func minInt(a, b int) int {
	if a < b {
		return a
	}
	return b
}
