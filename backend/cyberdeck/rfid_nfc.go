package cyberdeck

import (
	"context"
	"encoding/hex"
	"errors"
	"fmt"
	"strings"
	"time"

	"doubleagent/backend/core"
)

// ReadRfid125k reads one 125 kHz EM4100 RFID tag (e.g., via RDM6300 UART) on the connected deck (F-50).
func (m *Manager) ReadRfid125k(ctx context.Context) (core.RfidNfcTag, error) {
	st := m.Status()
	if !st.Connected {
		return core.RfidNfcTag{}, errors.New("cyberdeck is not connected")
	}

	if st.Simulated {
		frameHex, _ := core.EncodeRdm6300Frame("0A 1B 2C 3D 4E")
		tag, err := core.ParseRdm6300Frame(frameHex)
		if err != nil {
			return core.RfidNfcTag{}, err
		}
		tag.ID = randomCaptureID()
		tag.ReadAt = time.Now().UTC().Format(time.RFC3339)
		tag.BoardID = st.BoardID
		return tag, nil
	}

	resp, err := m.sendCommand(ctx, map[string]any{
		"cmd":        "rfid.read",
		"timeout_ms": 5000,
	})
	if err != nil {
		return core.RfidNfcTag{}, err
	}

	raw := strings.TrimSpace(resp.RawHex)
	if raw == "" {
		raw = strings.TrimSpace(resp.UIDHex)
	}
	tag, err := core.ParseRdm6300Frame(raw)
	if err != nil {
		return core.RfidNfcTag{}, err
	}
	tag.ID = randomCaptureID()
	tag.ReadAt = time.Now().UTC().Format(time.RFC3339)
	tag.BoardID = st.BoardID
	return tag, nil
}

// WriteRfid125k writes a verified 5-byte EM4100 ID onto a writable 125 kHz T5577 tag (F-50).
func (m *Manager) WriteRfid125k(ctx context.Context, req core.RfidWriteRequest) (core.RfidNfcTag, error) {
	uidBytes, err := core.ValidateRfidWriteRequest(req)
	if err != nil {
		return core.RfidNfcTag{}, err
	}
	st := m.Status()
	if !st.Connected {
		return core.RfidNfcTag{}, errors.New("cyberdeck is not connected")
	}

	uidCompact := strings.ToUpper(hex.EncodeToString(uidBytes))
	if !st.Simulated {
		if _, err := m.sendCommand(ctx, map[string]any{
			"cmd":      "rfid.write",
			"standard": "T5577",
			"uid_hex":  uidCompact,
		}); err != nil {
			return core.RfidNfcTag{}, err
		}
	}

	frameHex, _ := core.EncodeRdm6300Frame(uidCompact)
	tag, err := core.ParseRdm6300Frame(frameHex)
	if err != nil {
		return core.RfidNfcTag{}, err
	}
	tag.ID = randomCaptureID()
	tag.Standard = "T5577 (EM4100)"
	tag.Writable = true
	tag.ReadAt = time.Now().UTC().Format(time.RFC3339)
	tag.BoardID = st.BoardID
	return tag, nil
}

// ReadNfcTag reads an ISO 14443A / NTAG / MIFARE 13.56 MHz tag via PN532 and decodes any NDEF payload (F-50).
func (m *Manager) ReadNfcTag(ctx context.Context) (core.RfidNfcTag, error) {
	st := m.Status()
	if !st.Connected {
		return core.RfidNfcTag{}, errors.New("cyberdeck is not connected")
	}

	if st.Simulated {
		tlv, _ := core.EncodeNdefMessage(core.NfcWriteNdefRequest{
			RecordType:   "uri",
			Content:      "https://doubleagent.local/lab",
			ConfirmWrite: true,
		})
		pages := splitBytesToPagesHex(tlv, 4)
		rType, summary, payload, _ := core.DecodeNdefMessage(tlv)
		return core.RfidNfcTag{
			ID:            randomCaptureID(),
			Band:          "hf_13m56",
			Standard:      "NTAG21x / MIFARE Ultralight",
			UIDHex:        "04 A1 B2 C3 D4 E5 80",
			ATQAHex:       "0044",
			SAKHex:        "00",
			ChecksumValid: true,
			Writable:      true,
			NdefType:      rType,
			NdefSummary:   summary,
			NdefPayload:   payload,
			PagesHex:      pages,
			RawHex:        strings.ToUpper(hex.EncodeToString(tlv)),
			ReadAt:        time.Now().UTC().Format(time.RFC3339),
			BoardID:       st.BoardID,
		}, nil
	}

	resp, err := m.sendCommand(ctx, map[string]any{
		"cmd":        "nfc.read",
		"timeout_ms": 5000,
	})
	if err != nil {
		return core.RfidNfcTag{}, err
	}

	std, writable := core.IdentifyNfcTagBySakAtqa(resp.ATQAHex, resp.SAKHex)
	var rawData []byte
	for _, p := range resp.PagesHex {
		b, dErr := hex.DecodeString(strings.ReplaceAll(strings.TrimSpace(p), " ", ""))
		if dErr == nil {
			rawData = append(rawData, b...)
		}
	}
	if len(rawData) == 0 && resp.RawHex != "" {
		rawData, _ = hex.DecodeString(strings.ReplaceAll(strings.TrimSpace(resp.RawHex), " ", ""))
	}

	rType, summary, payload, _ := core.DecodeNdefMessage(rawData)
	uidClean := strings.ToUpper(strings.TrimSpace(resp.UIDHex))
	if !strings.Contains(uidClean, " ") && len(uidClean) >= 8 {
		if b, dErr := hex.DecodeString(uidClean); dErr == nil {
			uidClean = formatSpacedHex(b)
		}
	}

	return core.RfidNfcTag{
		ID:            randomCaptureID(),
		Band:          "hf_13m56",
		Standard:      std,
		UIDHex:        uidClean,
		ATQAHex:       strings.ToUpper(strings.TrimSpace(resp.ATQAHex)),
		SAKHex:        strings.ToUpper(strings.TrimSpace(resp.SAKHex)),
		ChecksumValid: uidClean != "",
		Writable:      writable,
		NdefType:      rType,
		NdefSummary:   summary,
		NdefPayload:   payload,
		PagesHex:      resp.PagesHex,
		RawHex:        strings.ToUpper(hex.EncodeToString(rawData)),
		ReadAt:        time.Now().UTC().Format(time.RFC3339),
		BoardID:       st.BoardID,
	}, nil
}

// WriteNfcNdef encodes a verified NDEF TLV payload and writes it to a 13.56 MHz NFC tag via PN532 (F-50).
func (m *Manager) WriteNfcNdef(ctx context.Context, req core.NfcWriteNdefRequest) (core.RfidNfcTag, error) {
	tlv, err := core.EncodeNdefMessage(req)
	if err != nil {
		return core.RfidNfcTag{}, err
	}
	st := m.Status()
	if !st.Connected {
		return core.RfidNfcTag{}, errors.New("cyberdeck is not connected")
	}

	tlvHex := strings.ToUpper(hex.EncodeToString(tlv))
	if !st.Simulated {
		if _, err := m.sendCommand(ctx, map[string]any{
			"cmd":     "nfc.write_ndef",
			"tlv_hex": tlvHex,
		}); err != nil {
			return core.RfidNfcTag{}, err
		}
	}

	rType, summary, payload, _ := core.DecodeNdefMessage(tlv)
	return core.RfidNfcTag{
		ID:            randomCaptureID(),
		Band:          "hf_13m56",
		Standard:      "NTAG21x (Written)",
		UIDHex:        "04 A1 B2 C3 D4 E5 80",
		ATQAHex:       "0044",
		SAKHex:        "00",
		ChecksumValid: true,
		Writable:      true,
		NdefType:      rType,
		NdefSummary:   summary,
		NdefPayload:   payload,
		PagesHex:      splitBytesToPagesHex(tlv, 4),
		RawHex:        tlvHex,
		ReadAt:        time.Now().UTC().Format(time.RFC3339),
		BoardID:       st.BoardID,
	}, nil
}

func splitBytesToPagesHex(data []byte, startPage int) []string {
	var pages []string
	for off := 0; off < len(data); off += 4 {
		end := off + 4
		if end > len(data) {
			end = len(data)
		}
		pageIdx := startPage + (off / 4)
		pages = append(pages, fmt.Sprintf("P%02d: %s", pageIdx, formatSpacedHex(data[off:end])))
	}
	return pages
}
