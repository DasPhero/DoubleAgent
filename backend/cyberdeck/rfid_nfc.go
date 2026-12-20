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

// ReadMifareClassic probes a 13.56 MHz MIFARE Classic 1K/4K tag via PN532 using default + custom 6-byte keys (F-50).
func (m *Manager) ReadMifareClassic(ctx context.Context, customKeys []string) (core.MifareDumpResult, error) {
	st := m.Status()
	if !st.Connected {
		return core.MifareDumpResult{}, errors.New("cyberdeck is not connected")
	}

	keys := append([]string{}, core.DefaultMifareKeys()...)
	for _, k := range customKeys {
		clean := strings.ToUpper(strings.ReplaceAll(strings.TrimSpace(k), " ", ""))
		if len(clean) == 12 {
			keys = append(keys, clean)
		}
	}

	if st.Simulated {
		sectors := make([]core.MifareSectorDump, 0, 16)
		var flat strings.Builder
		for s := 0; s < 16; s++ {
			blk0 := fmt.Sprintf("04A23F11880804006263646566676869")
			if s > 0 {
				blk0 = fmt.Sprintf("%02X000000000000000000000000000000", s)
			}
			sec := core.MifareSectorDump{
				Sector: s,
				KeyA:   "FFFFFFFFFFFF",
				KeyB:   "FFFFFFFFFFFF",
				Access: "FF078069",
				Blocks: []string{
					blk0,
					"00000000000000000000000000000000",
					"00000000000000000000000000000000",
					"FFFFFFFFFFFFFF078069FFFFFFFFFFFF",
				},
			}
			if s == 2 {
				sec.KeyA = "A0A1A2A3A4A5"
				sec.Blocks[3] = "A0A1A2A3A4A5FF078069FFFFFFFFFFFF"
			}
			for _, b := range sec.Blocks {
				flat.WriteString(b)
			}
			sectors = append(sectors, sec)
		}
		return core.MifareDumpResult{
			UID:             "04 A2 3F 11",
			ATQA:            "0004",
			SAK:             "08",
			CardType:        "MIFARE Classic 1K",
			TotalSectors:    16,
			UnlockedSectors: 16,
			KeysTested:      len(keys),
			Sectors:         sectors,
			MfdHex:          flat.String(),
			Summary:         "Simulated MIFARE Classic 1K dump (16/16 sectors unlocked via PN532 default keys).",
		}, nil
	}

	resp, err := m.sendCommand(ctx, map[string]any{
		"cmd":  "nfc.mifare.read",
		"keys": keys,
	})
	if err != nil {
		return core.MifareDumpResult{}, err
	}

	unlocked := 0
	var flat strings.Builder
	for _, s := range resp.MifareSectors {
		if !s.Locked {
			unlocked++
		}
		for _, b := range s.Blocks {
			flat.WriteString(b)
		}
	}
	cardType := "MIFARE Classic 1K"
	if len(resp.MifareSectors) > 16 || strings.EqualFold(resp.SAKHex, "18") {
		cardType = "MIFARE Classic 4K"
	}
	return core.MifareDumpResult{
		UID:             strings.ToUpper(strings.TrimSpace(resp.UIDHex)),
		ATQA:            strings.ToUpper(strings.TrimSpace(resp.ATQAHex)),
		SAK:             strings.ToUpper(strings.TrimSpace(resp.SAKHex)),
		CardType:        cardType,
		TotalSectors:    len(resp.MifareSectors),
		UnlockedSectors: unlocked,
		KeysTested:      len(keys),
		Sectors:         resp.MifareSectors,
		MfdHex:          flat.String(),
		Summary:         fmt.Sprintf("%s dump via PN532: %d/%d sectors unlocked.", cardType, unlocked, len(resp.MifareSectors)),
	}, nil
}

// WriteMifareMagic writes a BCC-validated Block 0 (and optional sector blocks) to a Gen1A / Gen2 CUID Magic Card via PN532 (F-50).
func (m *Manager) WriteMifareMagic(ctx context.Context, req core.MifareWriteMagicRequest) error {
	cleanBlock0, err := core.ValidateMifareMagicWrite(req)
	if err != nil {
		return err
	}
	st := m.Status()
	if !st.Connected {
		return errors.New("cyberdeck is not connected")
	}
	if st.Simulated {
		return nil
	}
	_, err = m.sendCommand(ctx, map[string]any{
		"cmd":        "nfc.mifare.write_magic",
		"magic_type": req.MagicType,
		"block0_hex": cleanBlock0,
		"blocks":     req.SectorBlocks,
	})
	return err
}
