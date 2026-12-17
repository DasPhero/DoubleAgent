package core

import (
	"encoding/hex"
	"errors"
	"fmt"
	"strconv"
	"strings"
)

// ForgeProtocolRequest synthesizes a canonical IR or Sub-GHz SignalCapture from protocol parameters (F-50).
type ForgeProtocolRequest struct {
	Protocol     string  `json:"protocol"`     // "NEC" | "SAMSUNG32" | "SONY_SIRC12" | "RC5" | "EV1527"
	AddressHex   string  `json:"addressHex"`   // hex byte/word (e.g. "0x00", "04")
	CommandHex   string  `json:"commandHex"`   // hex byte/word (e.g. "0x45", "0F")
	CodeHex      string  `json:"codeHex"`      // optional 24-bit hex for EV1527 (e.g. "0xA1B2C3")
	FrequencyMHz float64 `json:"frequencyMHz"` // Sub-GHz carrier (default 433.92)
	TeUS         int     `json:"teUs"`         // EV1527 elementary pulse period in us (default 350)
	ToggleBit    bool    `json:"toggleBit"`    // RC5 toggle bit
	Name         string  `json:"name"`
}

// EncodeMessageRequest transforms arbitrary text or hex bytes for a chosen hardware carrier (F-50).
type EncodeMessageRequest struct {
	Carrier      string  `json:"carrier"`      // "subghz_ook" | "ir_nec_stream" | "uart_8n1" | "spi_hex" | "nfc_ndef"
	Input        string  `json:"input"`        // UTF-8 text or hex bytes
	InputFormat  string  `json:"inputFormat"`  // "text" | "hex"
	FrequencyMHz float64 `json:"frequencyMHz"` // for subghz_ook (default 433.92)
	BitUs        int     `json:"bitUs"`        // bit period in us for subghz_ook (default 450)
	AddressHex   string  `json:"addressHex"`   // NEC address byte for ir_nec_stream (default 0x00)
	NdefType     string  `json:"ndefType"`     // "text" | "uri" for nfc_ndef
	Name         string  `json:"name"`
}

// EncodeMessageResult returns both human-readable hex/summary and an optional playable SignalCapture (F-50).
type EncodeMessageResult struct {
	Carrier     string         `json:"carrier"`
	ByteCount   int            `json:"byteCount"`
	HexPayload  string         `json:"hexPayload"`
	BitPreview  string         `json:"bitPreview"`
	Summary     string         `json:"summary"`
	Capture     *SignalCapture `json:"capture,omitempty"`
}

// MifareBlock0Result holds a BCC-validated 16-byte MIFARE Classic Block 0 ready for Magic Card writing (F-50).
type MifareBlock0Result struct {
	UidHex      string `json:"uidHex"`
	BccHex      string `json:"bccHex"`
	SakHex      string `json:"sakHex"`
	AtqaHex     string `json:"atqaHex"`
	Block0Hex   string `json:"block0Hex"`
	Summary     string `json:"summary"`
}

// BusI2CXferRequest describes a combined I2C write-then-read register transaction (F-50).
type BusI2CXferRequest struct {
	Address  uint8  `json:"address"`            // 7-bit I2C address (0x08..0x77)
	WriteHex string `json:"writeHex,omitempty"` // optional register/payload hex bytes to write first
	ReadLen  int    `json:"readLen"`            // bytes to read back (0..128)
	ClockHz  int    `json:"clockHz"`            // default 100000
}

// BusI2CXferResult reports the outcome of an I2C register read/write transaction (F-50).
type BusI2CXferResult struct {
	AddressHex string `json:"addressHex"`
	TxHex      string `json:"txHex"`
	RxHex      string `json:"rxHex"`
	RxAscii    string `json:"rxAscii"`
	Summary    string `json:"summary"`
}

// BusUartXferRequest sends raw bytes or text over a secondary UART on the connected deck and reads the response (F-50).
type BusUartXferRequest struct {
	TxHex     string `json:"txHex,omitempty"`
	TxText    string `json:"txText,omitempty"`
	BaudRate  int    `json:"baudRate"`
	TimeoutMS int    `json:"timeoutMs"`
}

// BusUartXferResult reports raw UART TX/RX bytes and printable ASCII (F-50).
type BusUartXferResult struct {
	BaudRate int    `json:"baudRate"`
	TxHex    string `json:"txHex"`
	RxHex    string `json:"rxHex"`
	RxAscii  string `json:"rxAscii"`
	Summary  string `json:"summary"`
}

func parseHexUint32(raw string, fallback uint32) (uint32, error) {
	s := strings.TrimSpace(raw)
	if s == "" {
		return fallback, nil
	}
	s = strings.TrimPrefix(strings.TrimPrefix(s, "0x"), "0X")
	s = strings.ReplaceAll(s, " ", "")
	v, err := strconv.ParseUint(s, 16, 32)
	if err != nil {
		return 0, fmt.Errorf("invalid hex value %q", raw)
	}
	return uint32(v), nil
}

// EncodeSonySirc12IR builds canonical 40 kHz Sony SIRC 12-bit IR microsecond timings (7-bit cmd + 5-bit addr) (F-50).
func EncodeSonySirc12IR(addr, cmd uint8) []int {
	bits := uint32(cmd&0x7F) | (uint32(addr&0x1F) << 7)
	pulses := make([]int, 0, 26)
	pulses = append(pulses, 2400, -600)
	for i := 0; i < 12; i++ {
		if (bits>>uint(i))&1 == 1 {
			pulses = append(pulses, 1200)
		} else {
			pulses = append(pulses, 600)
		}
		pulses = append(pulses, -600)
	}
	return pulses
}

// EncodeRC5IR builds canonical 36 kHz Philips RC5 Manchester bi-phase 14-bit IR microsecond timings (F-50).
func EncodeRC5IR(addr, cmd uint8, toggle bool) []int {
	// 14 bits MSB-first: S1=1, S2=1, T, A4..A0, C5..C0
	var frame uint16 = (1 << 13) | (1 << 12)
	if toggle {
		frame |= (1 << 11)
	}
	frame |= (uint16(addr&0x1F) << 6) | uint16(cmd&0x3F)

	// Expand into 28 half-bit levels: bit 1 => [0, 1], bit 0 => [1, 0]
	levels := make([]int, 0, 28)
	for b := 13; b >= 0; b-- {
		if (frame>>uint(b))&1 == 1 {
			levels = append(levels, 0, 1)
		} else {
			levels = append(levels, 1, 0)
		}
	}
	// Strip the implicit leading space of S1 so pulses start with the first visible mark
	levels = levels[1:]

	var pulses []int
	cur := levels[0]
	run := 1
	for i := 1; i < len(levels); i++ {
		if levels[i] == cur {
			run++
		} else {
			dur := run * 889
			if cur == 1 {
				pulses = append(pulses, dur)
			} else {
				pulses = append(pulses, -dur)
			}
			cur = levels[i]
			run = 1
		}
	}
	dur := run * 889
	if cur == 1 {
		pulses = append(pulses, dur)
	} else {
		pulses = append(pulses, -dur)
	}
	return pulses
}

// ForgeProtocolSignal constructs a decoded, replay-ready SignalCapture from high-level protocol fields (F-50).
func ForgeProtocolSignal(req ForgeProtocolRequest) (SignalCapture, error) {
	proto := strings.ToUpper(strings.TrimSpace(req.Protocol))
	if proto == "" {
		proto = "NEC"
	}

	var cap SignalCapture
	switch proto {
	case "NEC":
		addr, err := parseHexUint32(req.AddressHex, 0x00)
		if err != nil {
			return SignalCapture{}, err
		}
		cmd, err := parseHexUint32(req.CommandHex, 0x45)
		if err != nil {
			return SignalCapture{}, err
		}
		cap = SignalCapture{
			Kind:         SignalIR,
			Name:         firstNonEmpty(req.Name, fmt.Sprintf("Forged NEC 0x%02X/0x%02X", uint8(addr), uint8(cmd))),
			Source:       "forge",
			CarrierHz:    38000,
			RawTimingsUS: EncodeNECPulseTimings(uint8(addr), uint8(cmd)),
		}
	case "SAMSUNG32":
		addr, err := parseHexUint32(req.AddressHex, 0x07)
		if err != nil {
			return SignalCapture{}, err
		}
		cmd, err := parseHexUint32(req.CommandHex, 0x02)
		if err != nil {
			return SignalCapture{}, err
		}
		cap = SignalCapture{
			Kind:         SignalIR,
			Name:         firstNonEmpty(req.Name, fmt.Sprintf("Forged SAMSUNG32 0x%02X/0x%02X", uint8(addr), uint8(cmd))),
			Source:       "forge",
			CarrierHz:    38000,
			RawTimingsUS: EncodeSamsung32IR(uint8(addr), uint8(cmd)),
		}
	case "SONY_SIRC12", "SONY_SIRC":
		addr, err := parseHexUint32(req.AddressHex, 0x01)
		if err != nil {
			return SignalCapture{}, err
		}
		cmd, err := parseHexUint32(req.CommandHex, 0x15)
		if err != nil {
			return SignalCapture{}, err
		}
		cap = SignalCapture{
			Kind:         SignalIR,
			Name:         firstNonEmpty(req.Name, fmt.Sprintf("Forged SONY SIRC12 0x%02X/0x%02X", uint8(addr&0x1F), uint8(cmd&0x7F))),
			Source:       "forge",
			CarrierHz:    40000,
			RawTimingsUS: EncodeSonySirc12IR(uint8(addr), uint8(cmd)),
		}
	case "RC5":
		addr, err := parseHexUint32(req.AddressHex, 0x00)
		if err != nil {
			return SignalCapture{}, err
		}
		cmd, err := parseHexUint32(req.CommandHex, 0x0C)
		if err != nil {
			return SignalCapture{}, err
		}
		cap = SignalCapture{
			Kind:         SignalIR,
			Name:         firstNonEmpty(req.Name, fmt.Sprintf("Forged RC5 0x%02X/0x%02X", uint8(addr&0x1F), uint8(cmd&0x3F))),
			Source:       "forge",
			CarrierHz:    36000,
			RawTimingsUS: EncodeRC5IR(uint8(addr), uint8(cmd), req.ToggleBit),
		}
	case "EV1527":
		var code uint32
		if strings.TrimSpace(req.CodeHex) != "" {
			v, err := parseHexUint32(req.CodeHex, 0xA1B2C3)
			if err != nil {
				return SignalCapture{}, err
			}
			code = v & 0xFFFFFF
		} else {
			addr, err := parseHexUint32(req.AddressHex, 0xA1B2C)
			if err != nil {
				return SignalCapture{}, err
			}
			cmd, err := parseHexUint32(req.CommandHex, 0x03)
			if err != nil {
				return SignalCapture{}, err
			}
			code = ((addr & 0xFFFFF) << 4) | (cmd & 0x0F)
		}
		freq := req.FrequencyMHz
		if freq <= 0 {
			freq = 433.92
		}
		te := req.TeUS
		if te <= 0 {
			te = 350
		}
		cap = SignalCapture{
			Kind:         SignalSubGHz,
			Name:         firstNonEmpty(req.Name, fmt.Sprintf("Forged EV1527 0x%06X (%.2f MHz)", code, freq)),
			Source:       "forge",
			FrequencyMHz: freq,
			Modulation:   "OOK",
			RawTimingsUS: EncodeEV1527SubGHz((code>>4)&0xFFFFF, uint8(code&0x0F), te),
		}
	case "CAME12", "CAME24", "NICE_FLO12", "NICE_FLO24":
		is24 := strings.HasSuffix(proto, "24")
		isCame := strings.HasPrefix(proto, "CAME")
		bitLen := 12
		mask := uint32(0xFFF)
		defCode := uint32(0x5A3)
		if is24 {
			bitLen = 24
			mask = 0xFFFFFF
			defCode = 0xA1B2C3
		}
		code, err := parseHexUint32(req.CodeHex, defCode)
		if err != nil {
			return SignalCapture{}, err
		}
		code &= mask
		freq := req.FrequencyMHz
		if freq <= 0 {
			freq = 433.92
		}
		te := req.TeUS
		var timings []int
		if isCame {
			if te <= 0 {
				te = 320
			}
			timings = EncodeCameSubGHz(code, bitLen, te)
		} else {
			if te <= 0 {
				te = 700
			}
			timings = EncodeNiceFloSubGHz(code, bitLen, te)
		}
		hexFmt := fmt.Sprintf("0x%03X", code)
		if is24 {
			hexFmt = fmt.Sprintf("0x%06X", code)
		}
		cap = SignalCapture{
			Kind:         SignalSubGHz,
			Name:         firstNonEmpty(req.Name, fmt.Sprintf("Forged %s %s (%.2f MHz)", proto, hexFmt, freq)),
			Source:       "forge",
			FrequencyMHz: freq,
			Modulation:   "OOK",
			RawTimingsUS: timings,
		}
	default:
		return SignalCapture{}, fmt.Errorf("unsupported forge protocol %q (supported: NEC, SAMSUNG32, SONY_SIRC12, RC5, EV1527, CAME12, CAME24, NICE_FLO12, NICE_FLO24)", req.Protocol)
	}

	return NormalizeSignalCapture(cap), nil
}

// EncodeMessageForCarrier converts arbitrary text or hex bytes into carrier-specific pulses, bus bytes, or NDEF TLV (F-50).
func EncodeMessageForCarrier(req EncodeMessageRequest) (EncodeMessageResult, error) {
	carrier := strings.ToLower(strings.TrimSpace(req.Carrier))
	if carrier == "" {
		carrier = "subghz_ook"
	}

	var payload []byte
	if strings.EqualFold(strings.TrimSpace(req.InputFormat), "hex") {
		clean := strings.ReplaceAll(strings.ReplaceAll(strings.TrimSpace(req.Input), " ", ""), "0x", "")
		clean = strings.ReplaceAll(clean, "0X", "")
		if clean == "" {
			return EncodeMessageResult{}, errors.New("hex input is empty")
		}
		b, err := hex.DecodeString(clean)
		if err != nil {
			return EncodeMessageResult{}, fmt.Errorf("invalid hex payload: %w", err)
		}
		payload = b
	} else {
		if req.Input == "" {
			return EncodeMessageResult{}, errors.New("message input is empty")
		}
		payload = []byte(req.Input)
	}

	if len(payload) > 64 {
		return EncodeMessageResult{}, fmt.Errorf("payload length %d exceeds 64-byte carrier encoder cap", len(payload))
	}

	hexSpaced := formatCoreSpacedHex(payload)
	bitPreview := buildBitPreview(payload, 4)

	switch carrier {
	case "subghz_ook":
		freq := req.FrequencyMHz
		if freq <= 0 {
			freq = 433.92
		}
		te := req.BitUs
		if te < 120 || te > 4000 {
			te = 450
		}
		// Build OOK PWM frame: 4-pulse preamble + 8*te sync gap + MSB-first bits (1 = 3*te/-1*te, 0 = 1*te/-3*te)
		pulses := make([]int, 0, 12+len(payload)*16)
		for i := 0; i < 4; i++ {
			pulses = append(pulses, te, -te)
		}
		pulses = append(pulses, te, -(te * 8))
		for _, b := range payload {
			for bit := 7; bit >= 0; bit-- {
				if (b>>uint(bit))&1 == 1 {
					pulses = append(pulses, te*3, -te)
				} else {
					pulses = append(pulses, te, -(te * 3))
				}
			}
		}
		pulses = append(pulses, te, -(te * 12))
		cap := NormalizeSignalCapture(SignalCapture{
			Kind:         SignalSubGHz,
			Name:         firstNonEmpty(req.Name, fmt.Sprintf("Encoded OOK (%dB @ %.2f MHz)", len(payload), freq)),
			Source:       "forge",
			FrequencyMHz: freq,
			Modulation:   "OOK",
			RawTimingsUS: pulses,
		})
		return EncodeMessageResult{
			Carrier:    carrier,
			ByteCount:  len(payload),
			HexPayload: hexSpaced,
			BitPreview: bitPreview,
			Summary:    fmt.Sprintf("Sub-GHz OOK PWM frame (%d bytes, Te=%d us, %d pulses @ %.2f MHz)", len(payload), te, len(pulses), freq),
			Capture:    &cap,
		}, nil

	case "ir_nec_stream":
		if len(payload) > 12 {
			return EncodeMessageResult{}, errors.New("IR NEC stream capped at 12 bytes to stay within deck RMT timing buffer")
		}
		addrVal, err := parseHexUint32(req.AddressHex, 0x00)
		if err != nil {
			return EncodeMessageResult{}, err
		}
		var pulses []int
		for idx, b := range payload {
			pulses = append(pulses, EncodeNECPulseTimings(uint8(addrVal), b)...)
			if idx < len(payload)-1 {
				pulses = append(pulses, -25000) // 25 ms inter-frame gap
			}
		}
		cap := NormalizeSignalCapture(SignalCapture{
			Kind:         SignalIR,
			Name:         firstNonEmpty(req.Name, fmt.Sprintf("Encoded IR NEC Stream (%dB)", len(payload))),
			Source:       "forge",
			CarrierHz:    38000,
			RawTimingsUS: pulses,
		})
		return EncodeMessageResult{
			Carrier:    carrier,
			ByteCount:  len(payload),
			HexPayload: hexSpaced,
			BitPreview: bitPreview,
			Summary:    fmt.Sprintf("IR 38 kHz NEC byte stream (addr 0x%02X, %d frame(s), %d pulses)", uint8(addrVal), len(payload), len(pulses)),
			Capture:    &cap,
		}, nil

	case "uart_8n1":
		return EncodeMessageResult{
			Carrier:    carrier,
			ByteCount:  len(payload),
			HexPayload: hexSpaced,
			BitPreview: bitPreview,
			Summary:    fmt.Sprintf("UART 8N1 payload (%d bytes · %d bits incl. start/stop)", len(payload), len(payload)*10),
		}, nil

	case "spi_hex":
		return EncodeMessageResult{
			Carrier:    carrier,
			ByteCount:  len(payload),
			HexPayload: hexSpaced,
			BitPreview: bitPreview,
			Summary:    fmt.Sprintf("SPI Mode 0 MSB-first transfer (%d bytes)", len(payload)),
		}, nil

	case "nfc_ndef":
		recType := strings.ToLower(strings.TrimSpace(req.NdefType))
		if recType == "" {
			if strings.HasPrefix(req.Input, "http://") || strings.HasPrefix(req.Input, "https://") {
				recType = "uri"
			} else {
				recType = "text"
			}
		}
		tlv, err := EncodeNdefMessage(NfcWriteNdefRequest{
			RecordType:   recType,
			Content:      req.Input,
			Language:     "en",
			ConfirmWrite: true, // pure offline TLV encoding; actual hardware write still requires confirmation in RfidNfcView
		})
		if err != nil {
			return EncodeMessageResult{}, err
		}
		return EncodeMessageResult{
			Carrier:    carrier,
			ByteCount:  len(tlv),
			HexPayload: formatCoreSpacedHex(tlv),
			BitPreview: buildBitPreview(tlv, 4),
			Summary:    fmt.Sprintf("NFC Forum Type 2 NDEF TLV (%s record · %d bytes · %d NTAG pages)", strings.ToUpper(recType), len(tlv), (len(tlv)+3)/4),
		}, nil

	default:
		return EncodeMessageResult{}, fmt.Errorf("unsupported carrier %q", req.Carrier)
	}
}

// BuildMifareBlock0WithBCC constructs a BCC-validated 16-byte MIFARE Classic Block 0 from a 4-byte UID hex (F-50).
func BuildMifareBlock0WithBCC(uidHex, sakHex, atqaHex, mfgHex string) (MifareBlock0Result, error) {
	cleanUID := strings.ToUpper(strings.ReplaceAll(strings.ReplaceAll(strings.TrimSpace(uidHex), " ", ""), ":", ""))
	uidBytes, err := hex.DecodeString(cleanUID)
	if err != nil || len(uidBytes) != 4 {
		return MifareBlock0Result{}, errors.New("UID must be exactly 4 bytes (8 hex characters, e.g. 04 A2 3F 11)")
	}
	bcc := uidBytes[0] ^ uidBytes[1] ^ uidBytes[2] ^ uidBytes[3]

	sakBytes := []byte{0x08}
	if strings.TrimSpace(sakHex) != "" {
		b, err := hex.DecodeString(strings.ReplaceAll(strings.TrimSpace(sakHex), " ", ""))
		if err != nil || len(b) != 1 {
			return MifareBlock0Result{}, errors.New("SAK must be 1 byte (2 hex characters, e.g. 08)")
		}
		sakBytes = b
	}
	atqaBytes := []byte{0x04, 0x00}
	if strings.TrimSpace(atqaHex) != "" {
		b, err := hex.DecodeString(strings.ReplaceAll(strings.TrimSpace(atqaHex), " ", ""))
		if err != nil || len(b) != 2 {
			return MifareBlock0Result{}, errors.New("ATQA must be 2 bytes (4 hex characters, e.g. 0400)")
		}
		atqaBytes = b
	}
	mfgBytes := []byte{0x62, 0x63, 0x64, 0x65, 0x66, 0x67, 0x68, 0x69}
	if strings.TrimSpace(mfgHex) != "" {
		b, err := hex.DecodeString(strings.ReplaceAll(strings.TrimSpace(mfgHex), " ", ""))
		if err != nil || len(b) != 8 {
			return MifareBlock0Result{}, errors.New("manufacturer data must be 8 bytes (16 hex characters)")
		}
		mfgBytes = b
	}

	block0 := make([]byte, 0, 16)
	block0 = append(block0, uidBytes...)
	block0 = append(block0, bcc)
	block0 = append(block0, sakBytes...)
	block0 = append(block0, atqaBytes...)
	block0 = append(block0, mfgBytes...)

	block0Hex := strings.ToUpper(hex.EncodeToString(block0))
	return MifareBlock0Result{
		UidHex:    formatCoreSpacedHex(uidBytes),
		BccHex:    fmt.Sprintf("%02X", bcc),
		SakHex:    fmt.Sprintf("%02X", sakBytes[0]),
		AtqaHex:   strings.ToUpper(hex.EncodeToString(atqaBytes)),
		Block0Hex: block0Hex,
		Summary:   fmt.Sprintf("Valid Block 0: UID %s · BCC 0x%02X · SAK 0x%02X · ATQA %s", formatCoreSpacedHex(uidBytes), bcc, sakBytes[0], strings.ToUpper(hex.EncodeToString(atqaBytes))),
	}, nil
}

func firstNonEmpty(a, b string) string {
	if strings.TrimSpace(a) != "" {
		return strings.TrimSpace(a)
	}
	return b
}

func formatCoreSpacedHex(b []byte) string {
	if len(b) == 0 {
		return ""
	}
	parts := make([]string, len(b))
	for i, v := range b {
		parts[i] = fmt.Sprintf("%02X", v)
	}
	return strings.Join(parts, " ")
}

func buildBitPreview(b []byte, maxBytes int) string {
	if len(b) == 0 {
		return ""
	}
	limit := len(b)
	if limit > maxBytes {
		limit = maxBytes
	}
	parts := make([]string, limit)
	for i := 0; i < limit; i++ {
		parts[i] = fmt.Sprintf("%08b", b[i])
	}
	suffix := ""
	if len(b) > maxBytes {
		suffix = " ..."
	}
	return strings.Join(parts, " ") + suffix
}
