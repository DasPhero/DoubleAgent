package core

import (
	"encoding/binary"
	"encoding/hex"
	"errors"
	"fmt"
	"strings"
)

// RfidNfcTag represents a normalized 125 kHz LF-RFID or 13.56 MHz HF-NFC card/tag capture (F-50).
type RfidNfcTag struct {
	ID            string   `json:"id"`
	Band          string   `json:"band"` // "lf_125k" | "hf_13m56"
	Standard      string   `json:"standard"`
	UIDHex        string   `json:"uidHex"`
	ATQAHex       string   `json:"atqaHex,omitempty"`
	SAKHex        string   `json:"sakHex,omitempty"`
	FacilityCode  uint8    `json:"facilityCode,omitempty"`
	CardNumber    uint32   `json:"cardNumber,omitempty"`
	ChecksumValid bool     `json:"checksumValid"`
	Writable      bool     `json:"writable"`
	NdefType      string   `json:"ndefType,omitempty"` // "uri" | "text" | "raw"
	NdefSummary   string   `json:"ndefSummary,omitempty"`
	NdefPayload   string   `json:"ndefPayload,omitempty"`
	PagesHex      []string `json:"pagesHex,omitempty"`
	RawHex        string   `json:"rawHex,omitempty"`
	ReadAt        string   `json:"readAt,omitempty"`
	BoardID       string   `json:"boardId,omitempty"`
}

// RfidWriteRequest writes a 5-byte EM4100 ID onto a writable 125 kHz T5577 blank tag (F-50).
type RfidWriteRequest struct {
	Standard     string `json:"standard"` // "T5577"
	UIDHex       string `json:"uidHex"`   // 5 bytes = 10 hex chars
	ConfirmWrite bool   `json:"confirmWrite"`
}

// NfcWriteNdefRequest encodes and writes an NDEF record onto a writable 13.56 MHz NFC tag via PN532 (F-50).
type NfcWriteNdefRequest struct {
	RecordType   string `json:"recordType"` // "uri" | "text" | "raw_hex"
	Content      string `json:"content"`
	Language     string `json:"language,omitempty"` // default "en"
	ConfirmWrite bool   `json:"confirmWrite"`
}

var ndefURIPrefixes = []struct {
	code   byte
	prefix string
}{
	{0x01, "http://www."},
	{0x02, "https://www."},
	{0x03, "http://"},
	{0x04, "https://"},
	{0x05, "tel:"},
	{0x06, "mailto:"},
}

func formatHexSpaced(b []byte) string {
	parts := make([]string, len(b))
	for i, v := range b {
		parts[i] = fmt.Sprintf("%02X", v)
	}
	return strings.Join(parts, " ")
}

// ParseRdm6300Frame validates and decodes a 125 kHz EM4100 UART frame emitted by an RDM6300 reader (F-50).
// Accepts either a 14-byte raw hex frame ("02 ... 03") or the 12-character ASCII payload (10 data + 2 XOR checksum).
func ParseRdm6300Frame(input string) (RfidNfcTag, error) {
	trimmed := strings.TrimSpace(input)
	if trimmed == "" {
		return RfidNfcTag{}, errors.New("RDM6300 frame is empty")
	}

	var payloadASCII string
	noSpace := strings.ReplaceAll(trimmed, " ", "")

	// Case A: 28 hex chars representing raw 14 bytes (0x02 + 12 ASCII bytes + 0x03)
	if len(noSpace) == 28 {
		rawBytes, err := hex.DecodeString(noSpace)
		if err == nil && len(rawBytes) == 14 && rawBytes[0] == 0x02 && rawBytes[13] == 0x03 {
			payloadASCII = string(rawBytes[1:13])
		}
	}
	// Case B: direct 12 ASCII hex chars (10 payload hex + 2 checksum hex)
	if payloadASCII == "" && len(noSpace) == 12 {
		payloadASCII = strings.ToUpper(noSpace)
	}
	// Case C: raw 14-byte string starting with 0x02 and ending with 0x03
	if payloadASCII == "" && len(trimmed) == 14 && trimmed[0] == 0x02 && trimmed[13] == 0x03 {
		payloadASCII = strings.ToUpper(trimmed[1:13])
	}

	if len(payloadASCII) != 12 {
		return RfidNfcTag{}, fmt.Errorf("invalid RDM6300 frame length (%d chars; expected 12 ASCII hex chars or 14-byte raw frame)", len(noSpace))
	}

	decoded, err := hex.DecodeString(payloadASCII)
	if err != nil || len(decoded) != 6 {
		return RfidNfcTag{}, fmt.Errorf("invalid hex payload in RDM6300 frame: %w", err)
	}

	var xorCalc byte
	for i := 0; i < 5; i++ {
		xorCalc ^= decoded[i]
	}
	valid := xorCalc == decoded[5]
	if !valid {
		return RfidNfcTag{}, fmt.Errorf("RDM6300 XOR checksum mismatch (computed 0x%02X, got 0x%02X)", xorCalc, decoded[5])
	}

	facility := decoded[0]
	cardNum := binary.BigEndian.Uint32(decoded[1:5])

	return RfidNfcTag{
		Band:          "lf_125k",
		Standard:      "EM4100",
		UIDHex:        formatHexSpaced(decoded[:5]),
		FacilityCode:  facility,
		CardNumber:    cardNum,
		ChecksumValid: true,
		Writable:      false,
		RawHex:        strings.ToUpper(payloadASCII),
	}, nil
}

// EncodeRdm6300Frame encodes a 5-byte EM4100 UID hex string into a valid 14-byte RDM6300 UART frame hex string.
func EncodeRdm6300Frame(uidHex string) (string, error) {
	clean := strings.ToUpper(strings.ReplaceAll(strings.TrimSpace(uidHex), " ", ""))
	clean = strings.ReplaceAll(clean, ":", "")
	b, err := hex.DecodeString(clean)
	if err != nil || len(b) != 5 {
		return "", errors.New("EM4100 UID must be exactly 5 bytes (10 hex characters)")
	}
	var chk byte
	for _, v := range b {
		chk ^= v
	}
	asciiPayload := fmt.Sprintf("%02X%02X%02X%02X%02X%02X", b[0], b[1], b[2], b[3], b[4], chk)
	frame := make([]byte, 0, 14)
	frame = append(frame, 0x02)
	frame = append(frame, []byte(asciiPayload)...)
	frame = append(frame, 0x03)
	return strings.ToUpper(hex.EncodeToString(frame)), nil
}

// ValidateRfidWriteRequest checks safety confirmation and 5-byte EM4100 UID validity before writing a T5577 tag.
func ValidateRfidWriteRequest(req RfidWriteRequest) ([]byte, error) {
	if !req.ConfirmWrite {
		return nil, errors.New("RFID write requires explicit confirmation (confirmWrite=true)")
	}
	clean := strings.ToUpper(strings.ReplaceAll(strings.TrimSpace(req.UIDHex), " ", ""))
	clean = strings.ReplaceAll(clean, ":", "")
	b, err := hex.DecodeString(clean)
	if err != nil || len(b) != 5 {
		return nil, errors.New("T5577 EM4100 UID must be exactly 5 bytes (10 hex characters)")
	}
	return b, nil
}

// IdentifyNfcTagBySakAtqa identifies common ISO 14443A HF-NFC tag families from PN532 ATQA & SAK bytes.
func IdentifyNfcTagBySakAtqa(atqaHex, sakHex string) (standard string, writable bool) {
	sak := strings.ToUpper(strings.TrimPrefix(strings.TrimSpace(sakHex), "0X"))
	atqa := strings.ToUpper(strings.TrimPrefix(strings.TrimSpace(atqaHex), "0X"))
	switch sak {
	case "00":
		return "NTAG21x / MIFARE Ultralight", true
	case "08":
		return "MIFARE Classic 1K", true
	case "18":
		return "MIFARE Classic 4K", true
	case "09":
		return "MIFARE Mini", true
	case "20":
		if atqa == "0344" || atqa == "4403" {
			return "MIFARE DESFire", false
		}
		return "ISO 14443-4 Smart Card", false
	default:
		return "ISO 14443A Tag", true
	}
}

// EncodeNdefMessage builds an NFC Forum Type 2 Tag TLV container (0x03 <len> <NDEF> 0xFE) padded to 4-byte pages (F-50).
func EncodeNdefMessage(req NfcWriteNdefRequest) ([]byte, error) {
	if !req.ConfirmWrite {
		return nil, errors.New("NFC write requires explicit confirmation (confirmWrite=true)")
	}
	kind := strings.ToLower(strings.TrimSpace(req.RecordType))
	content := strings.TrimSpace(req.Content)
	if content == "" {
		return nil, errors.New("NDEF record content cannot be empty")
	}

	var record []byte
	switch kind {
	case "uri":
		var prefixCode byte = 0x00
		rest := content
		for _, p := range ndefURIPrefixes {
			if strings.HasPrefix(content, p.prefix) {
				prefixCode = p.code
				rest = strings.TrimPrefix(content, p.prefix)
				break
			}
		}
		payload := append([]byte{prefixCode}, []byte(rest)...)
		if len(payload) > 240 {
			return nil, errors.New("NDEF URI payload exceeds short-record limit (240 bytes)")
		}
		// Header 0xD1 = MB|ME|SR|TNF=0x01 (Well-Known), TypeLen=1, PayloadLen, Type='U'
		record = make([]byte, 0, 4+len(payload))
		record = append(record, 0xD1, 0x01, byte(len(payload)), 'U')
		record = append(record, payload...)

	case "text":
		lang := strings.TrimSpace(req.Language)
		if lang == "" {
			lang = "en"
		}
		if len(lang) > 15 {
			lang = lang[:15]
		}
		payload := make([]byte, 0, 1+len(lang)+len(content))
		payload = append(payload, byte(len(lang)))
		payload = append(payload, []byte(lang)...)
		payload = append(payload, []byte(content)...)
		if len(payload) > 240 {
			return nil, errors.New("NDEF Text payload exceeds short-record limit (240 bytes)")
		}
		record = make([]byte, 0, 4+len(payload))
		record = append(record, 0xD1, 0x01, byte(len(payload)), 'T')
		record = append(record, payload...)

	case "raw_hex":
		clean := strings.ReplaceAll(content, " ", "")
		raw, err := hex.DecodeString(clean)
		if err != nil || len(raw) == 0 {
			return nil, errors.New("invalid raw NDEF hex bytes")
		}
		if len(raw) > 248 {
			return nil, errors.New("raw NDEF payload exceeds 248 bytes")
		}
		record = raw

	default:
		return nil, fmt.Errorf("unsupported NDEF record type %q (expected uri, text, or raw_hex)", req.RecordType)
	}

	// Wrap in NFC Type 2 Tag TLV: 0x03 <len> <record> 0xFE, padded to 4-byte NTAG pages
	tlv := make([]byte, 0, len(record)+6)
	tlv = append(tlv, 0x03, byte(len(record)))
	tlv = append(tlv, record...)
	tlv = append(tlv, 0xFE)
	for len(tlv)%4 != 0 {
		tlv = append(tlv, 0x00)
	}
	return tlv, nil
}

// DecodeNdefMessage extracts the first NDEF Well-Known URI or Text record from an NFC Type 2 Tag TLV byte slice (F-50).
func DecodeNdefMessage(data []byte) (recordType, summary, payload string, ok bool) {
	if len(data) < 6 {
		return "", "", "", false
	}

	// Locate 0x03 NDEF TLV tag
	idx := 0
	for idx < len(data)-2 {
		if data[idx] == 0x00 {
			idx++
			continue
		}
		if data[idx] == 0x03 {
			msgLen := int(data[idx+1])
			start := idx + 2
			if start+msgLen > len(data) || msgLen < 4 {
				return "", "", "", false
			}
			rec := data[start : start+msgLen]
			tnf := rec[0] & 0x07
			isShort := (rec[0] & 0x10) != 0
			typeLen := int(rec[1])
			if tnf != 0x01 || !isShort || typeLen != 1 || len(rec) < 4 {
				return "raw", fmt.Sprintf("NDEF (%d bytes)", msgLen), strings.ToUpper(hex.EncodeToString(rec)), true
			}
			payLen := int(rec[2])
			recType := rec[3]
			if 4+payLen > len(rec) || payLen < 1 {
				return "", "", "", false
			}
			pay := rec[4 : 4+payLen]
			if recType == 'U' {
				prefix := ""
				for _, p := range ndefURIPrefixes {
					if p.code == pay[0] {
						prefix = p.prefix
						break
					}
				}
				uri := prefix + string(pay[1:])
				return "uri", fmt.Sprintf("URI: %s", uri), uri, true
			}
			if recType == 'T' {
				langLen := int(pay[0] & 0x3F)
				if 1+langLen <= len(pay) {
					lang := string(pay[1 : 1+langLen])
					text := string(pay[1+langLen:])
					return "text", fmt.Sprintf("TEXT (%s): %s", lang, text), text, true
				}
			}
			return "raw", fmt.Sprintf("NDEF '%c' (%d bytes)", recType, payLen), strings.ToUpper(hex.EncodeToString(pay)), true
		}
		if data[idx] == 0xFE {
			break
		}
		// Skip unknown TLV
		if idx+1 >= len(data) {
			break
		}
		idx += 2 + int(data[idx+1])
	}
	return "", "", "", false
}
