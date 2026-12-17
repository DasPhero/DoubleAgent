package core

import (
	"encoding/binary"
	"encoding/hex"
	"fmt"
	"math"
	"math/bits"
	"strings"
)

// --- 1. Wiegand 26 / 34 / 37-bit Access Control Codec (F-50) ---

// WiegandFrame represents a decoded or forged Wiegand access-control credential frame (F-50).
type WiegandFrame struct {
	BitLength      int    `json:"bitLength"`
	Format         string `json:"format"` // "WIEGAND26" | "WIEGAND34" | "WIEGAND37" | "WIEGAND_RAW"
	FacilityCode   uint32 `json:"facilityCode"`
	CardNumber     uint32 `json:"cardNumber"`
	RawHex         string `json:"rawHex"`
	RawBits        string `json:"rawBits"`
	ParityValid    bool   `json:"parityValid"`
	EvenParityOK   bool   `json:"evenParityOk"`
	OddParityOK    bool   `json:"oddParityOk"`
	Summary        string `json:"summary"`
}

// WiegandTxRequest transmits a Wiegand bit sequence over two active-low GPIOs (D0, D1) on the connected deck (F-50).
type WiegandTxRequest struct {
	BitLength    int    `json:"bitLength"`    // 26 or 34 (or inferred from RawBits)
	FacilityCode uint32 `json:"facilityCode"` // 8-bit (W26) or 16-bit (W34)
	CardNumber   uint32 `json:"cardNumber"`   // 16-bit
	RawBits      string `json:"rawBits,omitempty"`
	PulseUS      int    `json:"pulseUs"`    // default 50 us active-low pulse
	IntervalUS   int    `json:"intervalUs"` // default 2000 us inter-bit spacing
}

// EncodeWiegandFrame builds a parity-valid 26-bit (H10301) or 34-bit Wiegand frame (F-50).
func EncodeWiegandFrame(bitLen int, facilityCode, cardNumber uint32) (WiegandFrame, error) {
	if bitLen == 0 {
		bitLen = 26
	}
	var payload uint64
	var format string
	switch bitLen {
	case 26:
		if facilityCode > 0xFF {
			return WiegandFrame{}, fmt.Errorf("Wiegand-26 facility code %d exceeds 8-bit max (255)", facilityCode)
		}
		if cardNumber > 0xFFFF {
			return WiegandFrame{}, fmt.Errorf("Wiegand-26 card number %d exceeds 16-bit max (65535)", cardNumber)
		}
		format = "WIEGAND26"
		// Bits 1..8 = FC, Bits 9..24 = Card (MSB-first inside 26-bit word: bit 25=even, 24..17=FC, 16..1=Card, 0=odd)
		data24 := (uint64(facilityCode&0xFF) << 16) | uint64(cardNumber&0xFFFF)
		upper12 := (data24 >> 12) & 0xFFF
		lower12 := data24 & 0xFFF
		evenBit := uint64(bits.OnesCount64(upper12) % 2)      // even total across evenBit + upper12
		oddBit := uint64((bits.OnesCount64(lower12) + 1) % 2) // odd total across lower12 + oddBit
		payload = (evenBit << 25) | (data24 << 1) | oddBit

	case 34:
		if facilityCode > 0xFFFF {
			return WiegandFrame{}, fmt.Errorf("Wiegand-34 facility code %d exceeds 16-bit max (65535)", facilityCode)
		}
		if cardNumber > 0xFFFF {
			return WiegandFrame{}, fmt.Errorf("Wiegand-34 card number %d exceeds 16-bit max (65535)", cardNumber)
		}
		format = "WIEGAND34"
		data32 := (uint64(facilityCode&0xFFFF) << 16) | uint64(cardNumber&0xFFFF)
		upper16 := (data32 >> 16) & 0xFFFF
		lower16 := data32 & 0xFFFF
		evenBit := uint64(bits.OnesCount64(upper16) % 2)
		oddBit := uint64((bits.OnesCount64(lower16) + 1) % 2)
		payload = (evenBit << 33) | (data32 << 1) | oddBit

	default:
		return WiegandFrame{}, fmt.Errorf("unsupported Wiegand bit length %d (expected 26 or 34)", bitLen)
	}

	var sb strings.Builder
	for i := bitLen - 1; i >= 0; i-- {
		if (payload>>uint(i))&1 == 1 {
			sb.WriteByte('1')
		} else {
			sb.WriteByte('0')
		}
	}
	rawBits := sb.String()
	hexWidth := (bitLen + 3) / 4
	rawHex := fmt.Sprintf("0x%0*X", hexWidth, payload)
	return WiegandFrame{
		BitLength:    bitLen,
		Format:       format,
		FacilityCode: facilityCode,
		CardNumber:   cardNumber,
		RawHex:       rawHex,
		RawBits:      rawBits,
		ParityValid:  true,
		EvenParityOK: true,
		OddParityOK:  true,
		Summary:      fmt.Sprintf("%s FC=%d (0x%X) CN=%d (0x%04X) · Parity OK · %s", format, facilityCode, facilityCode, cardNumber, cardNumber, rawHex),
	}, nil
}

// ParseWiegandBits decodes an arbitrary MSB-first Wiegand bit string ("01001...") into structured FC/CN + parity checks (F-50).
func ParseWiegandBits(bitStr string) (WiegandFrame, error) {
	cleaned := strings.NewReplacer(" ", "", "_", "", "-", "").Replace(strings.TrimSpace(bitStr))
	if len(cleaned) < 8 || len(cleaned) > 64 {
		return WiegandFrame{}, fmt.Errorf("invalid Wiegand bit length %d (expected 8..64)", len(cleaned))
	}
	var val uint64
	for _, ch := range cleaned {
		val <<= 1
		switch ch {
		case '1':
			val |= 1
		case '0':
		default:
			return WiegandFrame{}, fmt.Errorf("invalid bit character %q in Wiegand stream", ch)
		}
	}

	n := len(cleaned)
	hexWidth := (n + 3) / 4
	f := WiegandFrame{
		BitLength: n,
		Format:    fmt.Sprintf("WIEGAND_%d", n),
		RawHex:    fmt.Sprintf("0x%0*X", hexWidth, val),
		RawBits:   cleaned,
	}

	switch n {
	case 26:
		f.Format = "WIEGAND26"
		evenHalf := (val >> 13) & 0x1FFF // 13 bits (even parity + 12 upper)
		oddHalf := val & 0x1FFF          // 13 bits (12 lower + odd parity)
		f.EvenParityOK = bits.OnesCount64(evenHalf)%2 == 0
		f.OddParityOK = bits.OnesCount64(oddHalf)%2 == 1
		f.ParityValid = f.EvenParityOK && f.OddParityOK
		f.FacilityCode = uint32((val >> 17) & 0xFF)
		f.CardNumber = uint32((val >> 1) & 0xFFFF)
	case 34:
		f.Format = "WIEGAND34"
		evenHalf := (val >> 17) & 0x1FFFF
		oddHalf := val & 0x1FFFF
		f.EvenParityOK = bits.OnesCount64(evenHalf)%2 == 0
		f.OddParityOK = bits.OnesCount64(oddHalf)%2 == 1
		f.ParityValid = f.EvenParityOK && f.OddParityOK
		f.FacilityCode = uint32((val >> 17) & 0xFFFF)
		f.CardNumber = uint32((val >> 1) & 0xFFFF)
	case 37:
		f.Format = "WIEGAND37"
		evenHalf := (val >> 18) & 0x7FFFF
		oddHalf := val & 0x7FFFF
		f.EvenParityOK = bits.OnesCount64(evenHalf)%2 == 0
		f.OddParityOK = bits.OnesCount64(oddHalf)%2 == 1
		f.ParityValid = f.EvenParityOK && f.OddParityOK
		f.FacilityCode = uint32((val >> 20) & 0xFFFF)
		f.CardNumber = uint32((val >> 1) & 0x7FFFF)
	default:
		f.CardNumber = uint32(val & 0xFFFFFFFF)
	}

	pTag := "PARITY ERR"
	if f.ParityValid {
		pTag = "PARITY OK"
	} else if n != 26 && n != 34 && n != 37 {
		pTag = "RAW"
	}
	f.Summary = fmt.Sprintf("%s FC=%d CN=%d [%s] (%s)", f.Format, f.FacilityCode, f.CardNumber, pTag, f.RawHex)
	return f, nil
}

// DecodeLogicWiegand extracts active-low Wiegand D0/D1 access-control frames from multi-channel logic samples (F-50).
func DecodeLogicWiegand(samples []uint16, sampleRateHz int, d0Ch, d1Ch int) []DecodedBusFrame {
	if len(samples) < 8 || sampleRateHz <= 0 || d0Ch < 0 || d1Ch < 0 || d0Ch == d1Ch || d0Ch >= MaxLogicChannels || d1Ch >= MaxLogicChannels {
		return nil
	}
	d0Mask := uint16(1 << uint(d0Ch))
	d1Mask := uint16(1 << uint(d1Ch))
	gapSamples := (sampleRateHz * 20) / 1000 // 20 ms inter-frame gap
	if gapSamples < 20 {
		gapSamples = 20
	}

	var frames []DecodedBusFrame
	var curBits strings.Builder
	frameStart := -1
	lastEdge := -1

	flush := func(endIdx int) {
		if curBits.Len() < 8 {
			curBits.Reset()
			frameStart = -1
			return
		}
		wf, err := ParseWiegandBits(curBits.String())
		if err == nil {
			kind := "data"
			if (wf.BitLength == 26 || wf.BitLength == 34 || wf.BitLength == 37) && !wf.ParityValid {
				kind = "err"
			}
			frames = append(frames, DecodedBusFrame{
				Protocol:    "WIEGAND",
				Channel:     d0Ch,
				StartSample: frameStart,
				EndSample:   endIdx,
				Label:       wf.Summary,
				HexValue:    wf.RawHex,
				Kind:        kind,
			})
		}
		curBits.Reset()
		frameStart = -1
	}

	prev0 := (samples[0] & d0Mask) != 0
	prev1 := (samples[0] & d1Mask) != 0
	for i := 1; i < len(samples); i++ {
		cur0 := (samples[i] & d0Mask) != 0
		cur1 := (samples[i] & d1Mask) != 0

		if frameStart >= 0 && lastEdge >= 0 && (i-lastEdge) > gapSamples {
			flush(lastEdge)
		}

		// Falling edge on D0 -> bit 0; falling edge on D1 -> bit 1
		if prev0 && !cur0 {
			if frameStart < 0 {
				frameStart = i
			}
			curBits.WriteByte('0')
			lastEdge = i
		} else if prev1 && !cur1 {
			if frameStart < 0 {
				frameStart = i
			}
			curBits.WriteByte('1')
			lastEdge = i
		}
		prev0 = cur0
		prev1 = cur1
	}
	if frameStart >= 0 && lastEdge >= 0 {
		flush(lastEdge)
	}
	return frames
}

// --- 2. KeeLoq 66-bit Decoder & Universal Rolling-Code Classifier (F-50) ---

// KeeLoqFrame describes a decoded 66-bit KeeLoq (HCS200/HCS301) rolling-code frame (F-50).
type KeeLoqFrame struct {
	HoppingCodeHex string `json:"hoppingCodeHex"` // 32-bit encrypted hopping portion
	SerialHex      string `json:"serialHex"`      // 28-bit fixed transmitter serial
	ButtonHex      string `json:"buttonHex"`      // 4-bit button mask
	LowBattery     bool   `json:"lowBattery"`
	RepeatFlag     bool   `json:"repeatFlag"`
	UnitTimeUS     int    `json:"unitTimeUs"`
	Summary        string `json:"summary"`
}

// DecodeKeeLoqSubGHz decodes a 66-bit KeeLoq / HCS301 OOK PWM frame (preamble + ~10T header + 66 LSB-first PWM bits) (F-50).
// In KeeLoq PWM: Bit 1 = 1T HIGH / 2T LOW (short mark, long space); Bit 0 = 2T HIGH / 1T LOW (long mark, short space).
func DecodeKeeLoqSubGHz(rawUS []int) (KeeLoqFrame, bool) {
	if len(rawUS) < 132 {
		return KeeLoqFrame{}, false
	}

	candidates := make([]int, 0, 24)
	seen := make(map[int]bool, 24)
	addCand := func(idx int) {
		if idx < 0 || idx+132 > len(rawUS) || seen[idx] || rawUS[idx] < 0 {
			return
		}
		seen[idx] = true
		candidates = append(candidates, idx)
	}
	// Prefer starting immediately after any long header gap (>= 2000 us)
	for i := 0; i < len(rawUS)-132; i++ {
		if rawUS[i] < 0 && absInt(rawUS[i]) >= 2000 {
			addCand(i + 1)
			if len(candidates) >= 12 {
				break
			}
		}
	}
	for start := 0; start <= minInt(len(rawUS)-132, 32); start++ {
		addCand(start)
	}

	for _, start := range candidates {
		var shorts []int
		valid := true
		for i := 0; i < 66; i++ {
			mRaw := rawUS[start+i*2]
			sRaw := rawUS[start+i*2+1]
			if mRaw < 0 {
				valid = false
				break
			}
			m := absInt(mRaw)
			s := absInt(sRaw)
			if m < 120 || m > 2200 || s < 120 || s > 2200 {
				valid = false
				break
			}
			if m < s {
				shorts = append(shorts, m)
			} else {
				shorts = append(shorts, s)
			}
		}
		if !valid || len(shorts) != 66 {
			continue
		}
		sum := 0
		for _, v := range shorts {
			sum += v
		}
		te := float64(sum) / float64(len(shorts))
		if te < 150 || te > 700 {
			continue
		}

		// Decode 66 LSB-first bits
		var hop uint32
		var fixed uint32 // bits 32..63 (28-bit serial + 4-bit button)
		var status uint8 // bits 64..65
		ok := true
		for i := 0; i < 66; i++ {
			m := float64(absInt(rawUS[start+i*2]))
			s := float64(absInt(rawUS[start+i*2+1]))
			mShort := math.Abs(m-te) <= te*0.42
			sShort := math.Abs(s-te) <= te*0.42
			mLong := m >= te*1.55 && m <= te*3.6
			sLong := s >= te*1.55 && s <= te*3.6

			var bit uint32
			if mShort && sLong {
				bit = 1 // KeeLoq 1 = 1T mark, 2T space
			} else if mLong && sShort {
				bit = 0 // KeeLoq 0 = 2T mark, 1T space
			} else {
				ok = false
				break
			}
			switch {
			case i < 32:
				hop |= bit << uint(i)
			case i < 64:
				fixed |= bit << uint(i-32)
			default:
				status |= uint8(bit) << uint(i-64)
			}
		}
		if !ok {
			continue
		}
		serial := fixed & 0x0FFFFFFF
		btn := uint8((fixed >> 28) & 0xF)
		vlow := (status & 1) != 0
		rpt := (status & 2) != 0
		kf := KeeLoqFrame{
			HoppingCodeHex: fmt.Sprintf("0x%08X", hop),
			SerialHex:      fmt.Sprintf("0x%07X", serial),
			ButtonHex:      fmt.Sprintf("0x%X", btn),
			LowBattery:     vlow,
			RepeatFlag:     rpt,
			UnitTimeUS:     int(math.Round(te)),
			Summary: fmt.Sprintf(
				"KeeLoq 66-bit · Serial %07X · Btn 0x%X · Hop %08X (Te ~%d us)",
				serial, btn, hop, int(math.Round(te)),
			),
		}
		return kf, true
	}
	return KeeLoqFrame{}, false
}

// EncodeKeeLoqSubGHz generates canonical 66-bit KeeLoq microsecond timings (12-pulse preamble + 10T sync + 66 PWM bits) (F-50).
func EncodeKeeLoqSubGHz(hop32 uint32, serial28 uint32, button4 uint8, te int) []int {
	if te < 200 || te > 600 {
		te = 400
	}
	pulses := make([]int, 0, 160)
	// 12-pulse 1T/-1T preamble + 10T sync header gap
	for i := 0; i < 12; i++ {
		pulses = append(pulses, te)
		if i == 11 {
			pulses = append(pulses, -(te * 10))
		} else {
			pulses = append(pulses, -te)
		}
	}
	fixed := (serial28 & 0x0FFFFFFF) | (uint32(button4&0xF) << 28)
	for i := 0; i < 66; i++ {
		var bit uint32
		switch {
		case i < 32:
			bit = (hop32 >> uint(i)) & 1
		case i < 64:
			bit = (fixed >> uint(i-32)) & 1
		default:
			bit = 0
		}
		if bit == 1 {
			pulses = append(pulses, te, -(te * 2)) // KeeLoq 1 = 1T mark / 2T space
		} else {
			pulses = append(pulses, te*2, -te) // KeeLoq 0 = 2T mark / 1T space
		}
	}
	pulses = append(pulses, te, -(te * 35))
	return pulses
}

// classifyRollingCodeMatrix evaluates an aligned multi-capture bit matrix for Fixed Code vs Counter vs Rolling Code (F-50).
func classifyRollingCodeMatrix(rows []MultiSignalBitRow, changedColumns string, staticCount, dynamicCount int) (string, string) {
	if len(rows) < 2 || len(changedColumns) == 0 {
		return "", ""
	}
	if dynamicCount == 0 {
		return "FIXED_CODE", "FIXED CODE: Identical bits across all captures (vulnerable to direct replay)."
	}

	// Measure average pairwise flip density inside the dynamic columns
	dynIndices := make([]int, 0, dynamicCount)
	for i := 0; i < len(changedColumns); i++ {
		if changedColumns[i] == '^' {
			dynIndices = append(dynIndices, i)
		}
	}
	pairCount := 0
	totalFlips := 0
	for i := 0; i < len(rows); i++ {
		for j := i + 1; j < len(rows); j++ {
			pairCount++
			for _, idx := range dynIndices {
				if idx < len(rows[i].Bits) && idx < len(rows[j].Bits) && rows[i].Bits[idx] != rows[j].Bits[idx] {
					totalFlips++
				}
			}
		}
	}
	avgFlipRate := 0.0
	if pairCount > 0 && len(dynIndices) > 0 {
		avgFlipRate = float64(totalFlips) / float64(pairCount*len(dynIndices))
	}

	// Check if any row is already decoded as KEELOQ
	isKeeLoq := false
	for _, r := range rows {
		if strings.EqualFold(r.Protocol, "KEELOQ") {
			isKeeLoq = true
			break
		}
	}

	switch {
	case isKeeLoq || (dynamicCount >= 12 && staticCount >= 8 && avgFlipRate >= 0.28):
		return "ROLLING_CODE", fmt.Sprintf(
			"ROLLING CODE DETECTED: %d static ID bits + %d high-entropy hopping bits (%.0f%% avalanche flip rate — simple replay rejected).",
			staticCount, dynamicCount, avgFlipRate*100,
		)
	case dynamicCount >= 16 && staticCount < 8 && avgFlipRate >= 0.30:
		return "ENCRYPTED_OR_ROLLING", fmt.Sprintf(
			"HIGH-ENTROPY / ENCRYPTED STREAM: %d/%d bits vary (%.0f%% avalanche) — likely encrypted rolling code or dynamic telemetry.",
			dynamicCount, len(changedColumns), avgFlipRate*100,
		)
	case dynamicCount <= 6:
		return "FIXED_ID_MULTI_KEY", fmt.Sprintf(
			"FIXED DEVICE ID + SMALL DYNAMIC FIELD: %d constant ID bits + %d changing bits (different buttons or plain counter — likely replayable).",
			staticCount, dynamicCount,
		)
	default:
		return "DYNAMIC_PAYLOAD", fmt.Sprintf(
			"MIXED STATIC/DYNAMIC PAYLOAD: %d constant bits + %d variable bits (check for sensor value, counter, or checksum).",
			staticCount, dynamicCount,
		)
	}
}

// --- 3. Smart-Meter / Wireless M-Bus (EN 13757-4) Frame Parser (F-50) ---

// SmartMeterReading represents a decoded Wireless M-Bus (868 MHz) or utility meter packet (F-50).
type SmartMeterReading struct {
	Standard       string   `json:"standard"`       // "Wireless M-Bus (EN 13757)" | "ERT / SCM" | "Izar"
	Manufacturer   string   `json:"manufacturer"`   // e.g. "KAM (Kamstrup)"
	SerialNumber   string   `json:"serialNumber"`   // 8-digit BCD meter serial
	DeviceType     string   `json:"deviceType"`     // "Water Meter", "Heat Meter", "Electricity Meter", ...
	Version        uint8    `json:"version"`
	ControlField   string   `json:"controlField"`
	AccessNumber   uint8    `json:"accessNumber"`
	Encrypted      bool     `json:"encrypted"`
	EncryptionMode string   `json:"encryptionMode"` // "Cleartext (Mode 0)" | "AES-128-CBC (Mode 5)" | ...
	Readings       []string `json:"readings,omitempty"`
	RawHex         string   `json:"rawHex"`
	Summary        string   `json:"summary"`
}

var wmbusManufacturers = map[string]string{
	"KAM": "Kamstrup",
	"TCH": "Techem",
	"LSE": "Landis+Gyr",
	"DME": "Diehl Metering",
	"SAP": "Sappel / Diehl Izar",
	"HYD": "Hydrometer / Diehl",
	"EFE": "Engelmann",
	"ITR": "Itron",
	"SON": "Sontex",
	"ZEN": "Zenner",
	"ELV": "Elvaco",
	"QDS": "Qundis",
	"APA": "Apator",
	"MAD": "Maddalena",
	"BMT": "B-Meters",
}

var wmbusDeviceTypes = map[byte]string{
	0x00: "Other Utility",
	0x01: "Oil Meter",
	0x02: "Electricity Meter",
	0x03: "Gas Meter",
	0x04: "Heat Meter (Outlet)",
	0x05: "Steam Meter",
	0x06: "Warm Water Meter",
	0x07: "Water Meter",
	0x08: "Heat Cost Allocator",
	0x0C: "Heat Meter (Inlet)",
	0x0D: "Heat/Cooling Meter",
	0x15: "Hot Water Meter",
	0x16: "Cold Water Meter",
	0x1A: "Smoke Detector",
	0x1B: "Room Sensor",
}

// ParseWMBusFrame decodes a Wireless M-Bus (EN 13757-4) link-layer + TPL hex frame (F-50).
func ParseWMBusFrame(hexInput string) (SmartMeterReading, error) {
	clean := strings.NewReplacer(" ", "", ":", "", "-", "", "\n", "", "\r", "", "\t", "").Replace(strings.TrimSpace(hexInput))
	clean = strings.TrimPrefix(strings.TrimPrefix(clean, "0x"), "0X")
	data, err := hex.DecodeString(clean)
	if err != nil {
		return SmartMeterReading{}, fmt.Errorf("invalid wM-Bus hex: %w", err)
	}
	if len(data) < 10 {
		return SmartMeterReading{}, fmt.Errorf("wM-Bus frame too short (%d bytes, need >= 10)", len(data))
	}

	cField := data[1]
	// Decode 2-byte little-endian ISO 3-letter manufacturer ID
	mVal := binary.LittleEndian.Uint16(data[2:4])
	c1 := byte(((mVal >> 10) & 0x1F) + 64)
	c2 := byte(((mVal >> 5) & 0x1F) + 64)
	c3 := byte((mVal & 0x1F) + 64)
	mCode := string([]byte{c1, c2, c3})
	mLabel := mCode
	if full, ok := wmbusManufacturers[mCode]; ok {
		mLabel = fmt.Sprintf("%s (%s)", mCode, full)
	}

	// 4-byte little-endian BCD 8-digit meter serial number (data[4..7])
	serial := fmt.Sprintf("%02X%02X%02X%02X", data[7], data[6], data[5], data[4])
	version := data[8]
	devByte := data[9]
	devType := wmbusDeviceTypes[devByte]
	if devType == "" {
		devType = fmt.Sprintf("Device 0x%02X", devByte)
	}

	reading := SmartMeterReading{
		Standard:       "Wireless M-Bus (EN 13757-4)",
		Manufacturer:   mLabel,
		SerialNumber:   serial,
		DeviceType:     devType,
		Version:        version,
		ControlField:   fmt.Sprintf("0x%02X", cField),
		EncryptionMode: "Unknown / Short Frame",
		RawHex:         formatCoreSpacedHex(data),
	}

	// Parse Transport Layer (TPL) if present
	if len(data) >= 15 {
		ci := data[10]
		if ci == 0x7A { // Short TPL header (4 bytes: ACC, STS, Config 2B)
			reading.AccessNumber = data[11]
			cfg := binary.LittleEndian.Uint16(data[13:15])
			encMode := (cfg >> 8) & 0x0F
			reading.Encrypted, reading.EncryptionMode = describeWMBusEncMode(encMode)
			if !reading.Encrypted && len(data) > 15 {
				reading.Readings = parseWMBusCleartextRecords(data[15:])
			}
		} else if ci == 0x72 && len(data) >= 23 { // Long TPL header
			reading.AccessNumber = data[19]
			cfg := binary.LittleEndian.Uint16(data[21:23])
			encMode := (cfg >> 8) & 0x0F
			reading.Encrypted, reading.EncryptionMode = describeWMBusEncMode(encMode)
			if !reading.Encrypted && len(data) > 23 {
				reading.Readings = parseWMBusCleartextRecords(data[23:])
			}
		} else if ci == 0x8C || ci == 0x8D {
			reading.Encrypted = true
			reading.EncryptionMode = "Extended Link Layer (AES-CTR)"
		}
	}

	encBadge := "CLEARTEXT"
	if reading.Encrypted {
		encBadge = "ENCRYPTED"
	}
	reading.Summary = fmt.Sprintf(
		"%s · %s · S/N %s · %s (%s)",
		reading.Manufacturer, reading.DeviceType, reading.SerialNumber, reading.EncryptionMode, encBadge,
	)
	return reading, nil
}

func describeWMBusEncMode(mode uint16) (bool, string) {
	switch mode {
	case 0:
		return false, "Cleartext (Mode 0)"
	case 5:
		return true, "AES-128-CBC IV (Mode 5)"
	case 7:
		return true, "AES-128-CBC Dynamic Key (Mode 7)"
	default:
		return true, fmt.Sprintf("Encrypted (Mode %d)", mode)
	}
}

// parseWMBusCleartextRecords extracts common EN 13757-3 DIB/VIB values (Volume m3, Energy kWh, Temperature C).
func parseWMBusCleartextRecords(payload []byte) []string {
	var out []string
	i := 0
	for i+2 < len(payload) {
		dif := payload[i]
		if dif == 0x2F { // AES idle filler
			i++
			continue
		}
		if dif == 0x0F || dif == 0x1F { // Manufacturer-specific block
			break
		}
		dataLen := 0
		isBCD := false
		switch dif & 0x0F {
		case 0x01:
			dataLen = 1
		case 0x02:
			dataLen = 2
		case 0x04:
			dataLen = 4
		case 0x0A:
			dataLen = 2
			isBCD = true
		case 0x0C:
			dataLen = 4
			isBCD = true
		default:
			i++
			continue
		}
		vif := payload[i+1]
		if i+2+dataLen > len(payload) {
			break
		}
		valBytes := payload[i+2 : i+2+dataLen]
		var val float64
		if isBCD {
			val = float64(decodeLittleEndianBCD(valBytes))
		} else {
			var u uint32
			for k := dataLen - 1; k >= 0; k-- {
				u = (u << 8) | uint32(valBytes[k])
			}
			val = float64(u)
		}

		switch {
		case vif >= 0x10 && vif <= 0x17: // Volume 10^(nnn-6) m^3
			exp := int(vif&0x07) - 6
			out = append(out, fmt.Sprintf("Volume: %.3f m3", val*math.Pow10(exp)))
		case vif >= 0x00 && vif <= 0x07: // Energy 10^(nnn-3) Wh
			exp := int(vif&0x07) - 3
			wh := val * math.Pow10(exp)
			if wh >= 1000 {
				out = append(out, fmt.Sprintf("Energy: %.2f kWh", wh/1000.0))
			} else {
				out = append(out, fmt.Sprintf("Energy: %.1f Wh", wh))
			}
		case vif >= 0x58 && vif <= 0x5B: // Flow temperature 10^(nn-3) C
			exp := int(vif&0x03) - 3
			out = append(out, fmt.Sprintf("Temp: %.1f C", val*math.Pow10(exp)))
		}
		i += 2 + dataLen
	}
	return out
}

func decodeLittleEndianBCD(b []byte) uint64 {
	var total uint64
	for i := len(b) - 1; i >= 0; i-- {
		hi := uint64((b[i] >> 4) & 0x0F)
		lo := uint64(b[i] & 0x0F)
		if hi > 9 {
			hi = 0
		}
		if lo > 9 {
			lo = 0
		}
		total = total*100 + hi*10 + lo
	}
	return total
}

// SampleWMBusFrames returns realistic synthetic 868.95 MHz Wireless M-Bus demo frames (1 cleartext water meter, 1 encrypted heat meter) (F-50).
func SampleWMBusFrames() []SmartMeterReading {
	// Frame 1: Kamstrup (KAM = 0x2C2D) Cold Water Meter (0x16), S/N 12345678, CI=0x7A, Mode 0 (Cleartext), Volume 42.350 m3 (DIF=0x04, VIF=0x13 = 10^-3 m3 -> 42350 = 0x0000A56E)
	f1, _ := ParseWMBusFrame("19 44 2D 2C 78 56 34 12 01 16 7A 12 00 00 00 04 13 6E A5 00 00 02 5B 18 00")
	// Frame 2: Techem (TCH = 0x5068) Heat Cost Allocator (0x08), S/N 87654321, CI=0x7A, Mode 5 (AES-128-CBC)
	f2, _ := ParseWMBusFrame("1E 44 68 50 21 43 65 87 02 08 7A 44 00 20 05 A1 B2 C3 D4 E5 F6 07 18 29 3A 4B 5C 6D 7E 8F")
	return []SmartMeterReading{f1, f2}
}

// buildDemoKeeLoqRollingSaleaeCSV builds a 3-press 433.92 MHz KeeLoq 66-bit rolling-code Saleae CSV (same Serial 0x1A2B3C4, Btn 0x2, 3 distinct hopping ciphers) (F-50).
func buildDemoKeeLoqRollingSaleaeCSV() string {
	hops := []uint32{0x9E4B21F7, 0x3A8C6512, 0xD710E9A4}
	bursts := make([][]int, 0, len(hops))
	for _, h := range hops {
		frame := EncodeKeeLoqSubGHz(h, 0x1A2B3C4, 0x2, 400)
		var burst []int
		burst = append(burst, frame...)
		burst = append(burst, frame...)
		bursts = append(bursts, burst)
	}
	return pulsesToSaleaeCSV(bursts, 0.85)
}

// --- 4. CAME (12/24-bit) & NICE FLO (12/24-bit) European Gate/Shutter OOK Codecs (F-50) ---

// EncodeCameSubGHz builds canonical CAME 12-bit or 24-bit OOK microsecond timings (default Te = 320 us, 1:2 ratio) (F-50).
// Framing: Start pulse +1T, then MSB-first bits: bit 0 = -1T/+2T, bit 1 = -2T/+1T, trailing -36T sync gap.
func EncodeCameSubGHz(code uint32, bitLen int, te int) []int {
	if bitLen != 24 {
		bitLen = 12
	}
	if te < 220 || te > 460 {
		te = 320
	}
	pulses := make([]int, 0, bitLen*2+2)
	pulses = append(pulses, te) // leading +1T start pulse
	for i := bitLen - 1; i >= 0; i-- {
		if (code>>uint(i))&1 == 1 {
			pulses = append(pulses, -(te * 2), te) // bit 1 = long LOW (-2T), short HIGH (+1T)
		} else {
			pulses = append(pulses, -te, te*2) // bit 0 = short LOW (-1T), long HIGH (+2T)
		}
	}
	pulses = append(pulses, -(te * 36))
	return pulses
}

// EncodeNiceFloSubGHz builds canonical NICE FLO 12-bit or 24-bit OOK microsecond timings (default Te = 700 us, 1:2 ratio) (F-50).
// Framing: Start pulse +1T, then MSB-first bits: bit 0 = -2T/+1T, bit 1 = -1T/+2T, trailing -36T sync gap.
func EncodeNiceFloSubGHz(code uint32, bitLen int, te int) []int {
	if bitLen != 24 {
		bitLen = 12
	}
	if te < 500 || te > 950 {
		te = 700
	}
	pulses := make([]int, 0, bitLen*2+2)
	pulses = append(pulses, te) // leading +1T start pulse
	for i := bitLen - 1; i >= 0; i-- {
		if (code>>uint(i))&1 == 1 {
			pulses = append(pulses, -te, te*2) // bit 1 = short LOW (-1T), long HIGH (+2T)
		} else {
			pulses = append(pulses, -(te * 2), te) // bit 0 = long LOW (-2T), short HIGH (+1T)
		}
	}
	pulses = append(pulses, -(te * 36))
	return pulses
}

// DecodeCameOrNiceFloSubGHz decodes CAME 12/24-bit (~320 us Te) and NICE FLO 12/24-bit (~700 us Te) OOK gate frames (F-50).
func DecodeCameOrNiceFloSubGHz(rawUS []int) (protocol, address, command string) {
	if len(rawUS) < 25 {
		return "RAW", "", ""
	}

	candidates := make([]int, 0, 16)
	seen := make(map[int]bool, 16)
	addCand := func(idx int) {
		if idx < 0 || idx+25 > len(rawUS) || seen[idx] || rawUS[idx] <= 0 {
			return
		}
		seen[idx] = true
		candidates = append(candidates, idx)
	}
	// Candidate after any long sync gap (>= 3500 us) or early start
	for i := 0; i < len(rawUS)-25; i++ {
		if rawUS[i] < 0 && absInt(rawUS[i]) >= 3500 {
			addCand(i + 1)
			if len(candidates) >= 8 {
				break
			}
		}
	}
	for start := 0; start <= minInt(len(rawUS)-25, 6); start++ {
		addCand(start)
	}

	// Try 24-bit before 12-bit so a 24-bit frame is never truncated to 12-bit
	for _, bitLen := range []int{24, 12} {
		needed := 1 + bitLen*2 // +1T start mark + bitLen*(space, mark)
		for _, start := range candidates {
			if start+needed > len(rawUS) {
				continue
			}
			startMark := float64(rawUS[start])
			if startMark < 220 || startMark > 960 {
				continue
			}

			// Estimate Te from the start mark and the shorter element of each (space, mark) pair
			shortsSum := startMark
			valid := true
			for i := 0; i < bitLen; i++ {
				spRaw := rawUS[start+1+i*2]
				mkRaw := rawUS[start+2+i*2]
				if spRaw >= 0 || mkRaw <= 0 {
					valid = false
					break
				}
				sp := float64(-spRaw)
				mk := float64(mkRaw)
				lo, hi := sp, mk
				if lo > hi {
					lo, hi = hi, lo
				}
				ratio := hi / lo
				// Strict 1:2 ratio (excludes 1:3 EV1527!)
				if ratio < 1.55 || ratio > 2.48 {
					valid = false
					break
				}
				shortsSum += lo
			}
			if !valid {
				continue
			}

			te := shortsSum / float64(bitLen+1)
			isCame := te >= 230 && te <= 450
			isNice := te >= 520 && te <= 920
			if !isCame && !isNice {
				continue
			}
			if math.Abs(startMark-te) > te*0.40 {
				continue
			}

			// Verify the frame ends cleanly (end of capture OR trailing sync gap >= 4*Te, NOT more 1:2 data pairs!)
			afterIdx := start + needed
			if afterIdx < len(rawUS) {
				nextGap := rawUS[afterIdx]
				if nextGap >= 0 || float64(-nextGap) < te*4.0 {
					continue
				}
			}

			var code uint32
			ok := true
			for i := 0; i < bitLen; i++ {
				sp := float64(-rawUS[start+1+i*2])
				mk := float64(rawUS[start+2+i*2])
				spShort := math.Abs(sp-te) <= te*0.42
				mkShort := math.Abs(mk-te) <= te*0.42
				spLong := sp >= te*1.55 && sp <= te*2.50
				mkLong := mk >= te*1.55 && mk <= te*2.50

				if isCame {
					// CAME: bit 0 = -1T/+2T, bit 1 = -2T/+1T
					if spShort && mkLong {
						code = code << 1
					} else if spLong && mkShort {
						code = (code << 1) | 1
					} else {
						ok = false
						break
					}
				} else {
					// NICE FLO: bit 0 = -2T/+1T, bit 1 = -1T/+2T
					if spLong && mkShort {
						code = code << 1
					} else if spShort && mkLong {
						code = (code << 1) | 1
					} else {
						ok = false
						break
					}
				}
			}
			if !ok {
				continue
			}

			if isCame {
				if bitLen == 24 {
					return "CAME24", fmt.Sprintf("0x%05X", (code>>4)&0xFFFFF), fmt.Sprintf("0x%X", code&0xF)
				}
				return "CAME12", fmt.Sprintf("0x%02X", (code>>4)&0xFF), fmt.Sprintf("0x%X", code&0xF)
			}
			if bitLen == 24 {
				return "NICE_FLO24", fmt.Sprintf("0x%05X", (code>>4)&0xFFFFF), fmt.Sprintf("0x%X", code&0xF)
			}
			return "NICE_FLO12", fmt.Sprintf("0x%02X", (code>>4)&0xFF), fmt.Sprintf("0x%X", code&0xF)
		}
	}
	return "RAW", "", ""
}
