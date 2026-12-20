package core

import (
	"encoding/binary"
	"encoding/hex"
	"errors"
	"fmt"
	"math"
	"strings"
	"time"
)

// --- 4. LoRa / LoRaWAN & Meshtastic Codec & Airtime Calculator (F-50) ---

// LoRaConfig defines SX1276/SX1262 LoRa radio parameters (F-50).
type LoRaConfig struct {
	FrequencyMHz    float64 `json:"frequencyMHz"`    // e.g. 868.1, 869.525, 433.175, 915.0
	SpreadingFactor int     `json:"spreadingFactor"` // 7..12
	BandwidthKHz    float64 `json:"bandwidthKHz"`    // 125, 250, 500
	CodingRate      int     `json:"codingRate"`      // 5..8 representing 4/5..4/8
	SyncWordHex     string  `json:"syncWordHex"`     // 0x34 LoRaWAN, 0x2B Meshtastic, 0x12 Private
	TxPowerDbm      int     `json:"txPowerDbm"`      // 2..20 dBm
}

// LoRaAirtimeResult holds Semtech LoRa symbol duration and time-on-air calculation (F-50).
type LoRaAirtimeResult struct {
	SymbolMS      float64 `json:"symbolMs"`
	PreambleMS    float64 `json:"preambleMs"`
	PayloadMS     float64 `json:"payloadMs"`
	TotalMS       float64 `json:"totalMs"`
	EstBitrateBps int     `json:"estBitrateBps"`
	Summary       string  `json:"summary"`
}

// LoRaPacket represents a received or dissected LoRa / LoRaWAN / Meshtastic frame (F-50).
type LoRaPacket struct {
	ReceivedAt    string  `json:"receivedAt"`
	FrequencyMHz  float64 `json:"frequencyMHz"`
	RSSI          int     `json:"rssi"`
	SNR           float64 `json:"snr"`
	Protocol      string  `json:"protocol"` // "LoRaWAN" | "Meshtastic" | "LoRa RAW"
	MType         string  `json:"mtype"`
	DevAddr       string  `json:"devAddr,omitempty"`
	FCnt          uint16  `json:"fcnt,omitempty"`
	FPort         uint8   `json:"fport,omitempty"`
	ADR           bool    `json:"adr,omitempty"`
	ACK           bool    `json:"ack,omitempty"`
	MIC           string  `json:"mic,omitempty"`
	PayloadHex    string  `json:"payloadHex"`
	PayloadAscii  string  `json:"payloadAscii,omitempty"`
	RawHex        string  `json:"rawHex"`
	SecurityNote  string  `json:"securityNote,omitempty"`
	Summary       string  `json:"summary"`
}

// LoRaTxRequest sends a raw LoRa packet through an attached SX1276/SX1262 module (F-50).
type LoRaTxRequest struct {
	Config     LoRaConfig `json:"config"`
	PayloadHex string     `json:"payloadHex,omitempty"`
	PayloadTxt string     `json:"payloadText,omitempty"`
}

// ComputeLoRaAirtime calculates exact Semtech SX127x/SX126x time-on-air for given SF/BW/CR and payload bytes (F-50).
func ComputeLoRaAirtime(cfg LoRaConfig, payloadBytes int) (LoRaAirtimeResult, error) {
	if cfg.SpreadingFactor < 7 || cfg.SpreadingFactor > 12 {
		cfg.SpreadingFactor = 7
	}
	if cfg.BandwidthKHz <= 0 {
		cfg.BandwidthKHz = 125
	}
	if cfg.CodingRate < 5 || cfg.CodingRate > 8 {
		cfg.CodingRate = 5
	}
	if payloadBytes < 1 {
		payloadBytes = 12
	}

	bwHz := cfg.BandwidthKHz * 1000.0
	tSymMS := (math.Pow(2, float64(cfg.SpreadingFactor)) / bwHz) * 1000.0
	tPreambleMS := (8.0 + 4.25) * tSymMS

	de := 0.0
	if tSymMS >= 16.0 {
		de = 1.0 // LowDataRateOptimize
	}
	cr := float64(cfg.CodingRate - 4)
	num := float64(8*payloadBytes - 4*cfg.SpreadingFactor + 28 + 16)
	den := 4.0 * (float64(cfg.SpreadingFactor) - 2.0*de)
	payloadSym := 8.0 + math.Max(math.Ceil(num/den)*(cr+4.0), 0.0)
	tPayloadMS := payloadSym * tSymMS
	totalMS := tPreambleMS + tPayloadMS
	bps := int(math.Round(float64(cfg.SpreadingFactor) * (bwHz / math.Pow(2, float64(cfg.SpreadingFactor))) * (4.0 / float64(cfg.CodingRate))))

	return LoRaAirtimeResult{
		SymbolMS:      math.Round(tSymMS*100) / 100,
		PreambleMS:    math.Round(tPreambleMS*100) / 100,
		PayloadMS:     math.Round(tPayloadMS*100) / 100,
		TotalMS:       math.Round(totalMS*100) / 100,
		EstBitrateBps: bps,
		Summary:       fmt.Sprintf("SF%d / %.0f kHz / CR 4/%d · %dB payload · Airtime %.1f ms (~%d bps)", cfg.SpreadingFactor, cfg.BandwidthKHz, cfg.CodingRate, payloadBytes, totalMS, bps),
	}, nil
}

// ParseLoRaFrame dissects a raw LoRa PHYPayload into LoRaWAN 1.0/1.1 fields, Meshtastic header hints, or raw ASCII (F-50).
func ParseLoRaFrame(hexInput string, freqMHz float64, rssi int, snr float64, syncWordHex string) (LoRaPacket, error) {
	clean := strings.NewReplacer(" ", "", ":", "", "-", "", "\n", "", "\r", "", "\t", "").Replace(strings.TrimSpace(hexInput))
	clean = strings.TrimPrefix(strings.TrimPrefix(clean, "0x"), "0X")
	data, err := hex.DecodeString(clean)
	if err != nil {
		return LoRaPacket{}, fmt.Errorf("invalid LoRa hex payload: %w", err)
	}
	if len(data) < 2 {
		return LoRaPacket{}, errors.New("LoRa payload too short (need >= 2 bytes)")
	}

	pkt := LoRaPacket{
		ReceivedAt:   time.Now().UTC().Format(time.RFC3339),
		FrequencyMHz: freqMHz,
		RSSI:         rssi,
		SNR:          snr,
		Protocol:     "LoRa RAW",
		RawHex:       formatCoreSpacedHex(data),
		PayloadHex:   formatCoreSpacedHex(data),
		PayloadAscii: formatAsciiSafe(data),
	}

	// Meshtastic 16-byte header check (SyncWord 0x2B or 4B To + 4B From + 4B PacketID + Flags)
	if strings.EqualFold(strings.TrimPrefix(strings.TrimSpace(syncWordHex), "0x"), "2B") && len(data) >= 16 {
		toNode := binary.LittleEndian.Uint32(data[0:4])
		fromNode := binary.LittleEndian.Uint32(data[4:8])
		pktID := binary.LittleEndian.Uint32(data[8:12])
		flags := data[12]
		hopLimit := flags & 0x07
		chHash := data[13]
		pkt.Protocol = "Meshtastic"
		pkt.MType = fmt.Sprintf("Mesh Broadcast (Hop=%d, ChHash=0x%02X)", hopLimit, chHash)
		pkt.DevAddr = fmt.Sprintf("!%08x -> !%08x", fromNode, toNode)
		pkt.MIC = fmt.Sprintf("ID 0x%08X", pktID)
		pkt.PayloadHex = formatCoreSpacedHex(data[16:])
		pkt.PayloadAscii = formatAsciiSafe(data[16:])
		pkt.SecurityNote = "Meshtastic channel hash detected — default LongFast PSK (AQ==) frames are decryptable with standard key."
		pkt.Summary = fmt.Sprintf("Meshtastic %s · Hop %d · %dB encrypted/protobuf payload", pkt.DevAddr, hopLimit, len(data)-16)
		return pkt, nil
	}

	// LoRaWAN 1.0 / 1.1 PHYPayload: MHDR (1B) + MACPayload + MIC (4B)
	mhdr := data[0]
	major := mhdr & 0x03
	mtype := (mhdr >> 5) & 0x07
	mtypeNames := []string{
		"Join Request",
		"Join Accept",
		"Unconfirmed Data Up",
		"Unconfirmed Data Down",
		"Confirmed Data Up",
		"Confirmed Data Down",
		"RFU / Rejoin",
		"Proprietary",
	}

	if major == 0 && len(data) >= 12 {
		pkt.Protocol = "LoRaWAN"
		pkt.MType = mtypeNames[mtype]
		pkt.MIC = formatCoreSpacedHex(data[len(data)-4:])

		if mtype == 0 && len(data) == 23 { // OTAA Join-Request: JoinEUI (8) + DevEUI (8) + DevNonce (2)
			joinEUI := reverseBytesCopy(data[1:9])
			devEUI := reverseBytesCopy(data[9:17])
			devNonce := binary.LittleEndian.Uint16(data[17:19])
			pkt.DevAddr = fmt.Sprintf("DevEUI %s", strings.ReplaceAll(formatCoreSpacedHex(devEUI), " ", ""))
			pkt.FCnt = devNonce
			pkt.PayloadHex = formatCoreSpacedHex(joinEUI)
			pkt.SecurityNote = "OTAA Join-Request: JoinEUI & DevEUI transmitted in cleartext (MIC signed with AppKey)."
			pkt.Summary = fmt.Sprintf("LoRaWAN Join-Request · %s · JoinEUI %s · Nonce 0x%04X", pkt.DevAddr, strings.ReplaceAll(pkt.PayloadHex, " ", ""), devNonce)
			return pkt, nil
		}

		if mtype >= 2 && mtype <= 5 && len(data) >= 12 {
			devAddr := binary.LittleEndian.Uint32(data[1:5])
			fCtrl := data[5]
			fCnt := binary.LittleEndian.Uint16(data[6:8])
			fOptsLen := int(fCtrl & 0x0F)
			pkt.DevAddr = fmt.Sprintf("0x%08X", devAddr)
			pkt.FCnt = fCnt
			pkt.ADR = (fCtrl & 0x80) != 0
			pkt.ACK = (fCtrl & 0x20) != 0

			bodyStart := 8 + fOptsLen
			micStart := len(data) - 4
			if bodyStart < micStart {
				pkt.FPort = data[bodyStart]
				frm := data[bodyStart+1 : micStart]
				pkt.PayloadHex = formatCoreSpacedHex(frm)
				pkt.PayloadAscii = formatAsciiSafe(frm)
			}
			pkt.SecurityNote = "LoRaWAN Data Frame: DevAddr, FCnt, and FPort are plaintext; FRMPayload is AES-128-CTR encrypted with AppSKey."
			pkt.Summary = fmt.Sprintf("LoRaWAN %s · DevAddr %s · FCnt %d · FPort %d · %dB", pkt.MType, pkt.DevAddr, pkt.FCnt, pkt.FPort, len(data))
			return pkt, nil
		}
	}

	pkt.MType = "Raw LoRa Frame"
	pkt.SecurityNote = "Unencrypted or custom private LoRa frame (inspect ASCII / Hex directly)."
	pkt.Summary = fmt.Sprintf("LoRa RAW %.3f MHz · %dB · RSSI %d dBm · SNR %.1f dB", freqMHz, len(data), rssi, snr)
	return pkt, nil
}

func reverseBytesCopy(in []byte) []byte {
	out := make([]byte, len(in))
	for i := range in {
		out[i] = in[len(in)-1-i]
	}
	return out
}

// --- 5. nRF24L01+ Enhanced ShockBurst (2.4 GHz) Codec & Scanner Models (F-50) ---

// Nrf24ChannelActivity summarizes carrier/RPD energy on one 2.4 GHz nRF24L01+ channel (0..125 => 2400..2525 MHz) (F-50).
type Nrf24ChannelActivity struct {
	Channel    int      `json:"channel"`
	FreqMHz    int      `json:"freqMHz"`
	EnergyHits int      `json:"energyHits"`
	Addresses  []string `json:"addresses,omitempty"`
}

// Nrf24ScanResult reports a 2.4 GHz nRF24L01+ spectrum & Enhanced ShockBurst address scan (F-50).
type Nrf24ScanResult struct {
	ScannedAt       string                 `json:"scannedAt"`
	BoardID         string                 `json:"boardId,omitempty"`
	ActiveChannels  []Nrf24ChannelActivity `json:"activeChannels"`
	DetectedDevices []Nrf24Packet          `json:"detectedDevices"`
	Summary         string                 `json:"summary"`
}

// Nrf24Packet represents a decoded or crafted 2.4 GHz Nordic Enhanced ShockBurst packet (F-50).
type Nrf24Packet struct {
	ReceivedAt   string `json:"receivedAt"`
	Channel      int    `json:"channel"`
	FreqMHz      int    `json:"freqMHz"`
	AddressHex   string `json:"addressHex"`
	DataRate     string `json:"dataRate"` // "250K" | "1M" | "2M"
	PayloadHex   string `json:"payloadHex"`
	PayloadAscii string `json:"payloadAscii"`
	CRC16Hex     string `json:"crc16Hex"`
	DeviceHint   string `json:"deviceHint"`
	Summary      string `json:"summary"`
}

// Nrf24TxRequest transmits an Enhanced ShockBurst packet via an attached nRF24L01+ module (F-50).
type Nrf24TxRequest struct {
	Channel    int    `json:"channel"`    // 0..125 (2400..2525 MHz)
	AddressHex string `json:"addressHex"` // 3..5 bytes hex (e.g. "E7:E7:E7:E7:E7")
	DataRate   string `json:"dataRate"`   // "250K" | "1M" | "2M"
	PayloadHex string `json:"payloadHex,omitempty"`
	PayloadTxt string `json:"payloadText,omitempty"`
}

// ParseNrf24ShockBurstPacket validates an ESB address/payload, computes CRC-16-CCITT, and classifies known HID/sensor formats (F-50).
func ParseNrf24ShockBurstPacket(addrHex, payloadHex string, channel int, dataRate string) (Nrf24Packet, error) {
	if channel < 0 || channel > 125 {
		return Nrf24Packet{}, fmt.Errorf("nRF24 channel %d out of range (0..125 => 2400..2525 MHz)", channel)
	}
	cleanAddr := strings.NewReplacer(" ", "", ":", "", "-", "").Replace(strings.TrimSpace(addrHex))
	cleanAddr = strings.TrimPrefix(strings.TrimPrefix(cleanAddr, "0x"), "0X")
	addrBytes, err := hex.DecodeString(cleanAddr)
	if err != nil || len(addrBytes) < 3 || len(addrBytes) > 5 {
		return Nrf24Packet{}, fmt.Errorf("nRF24 address must be 3..5 hex bytes (got %q)", addrHex)
	}

	cleanPay := strings.NewReplacer(" ", "", ":", "", "-", "").Replace(strings.TrimSpace(payloadHex))
	cleanPay = strings.TrimPrefix(strings.TrimPrefix(cleanPay, "0x"), "0X")
	payBytes, err := hex.DecodeString(cleanPay)
	if err != nil || len(payBytes) == 0 || len(payBytes) > 32 {
		return Nrf24Packet{}, fmt.Errorf("nRF24 payload must be 1..32 hex bytes (got %q)", payloadHex)
	}

	if dataRate == "" {
		dataRate = "2M"
	}
	crcInput := append(append([]byte{}, addrBytes...), payBytes...)
	crc := crc16CCITT(crcInput)

	hint := "Generic Nordic Enhanced ShockBurst (ESB) Telemetry"
	switch {
	case len(payBytes) >= 5 && (payBytes[1] == 0xC1 || payBytes[1] == 0xC2 || payBytes[1] == 0xD3 || payBytes[1] == 0x4F):
		hint = "Logitech Unifying / Wireless HID Frame (audit MouseJack / firmware patch status)"
	case len(payBytes) >= 4 && payBytes[0] == 0x0A && payBytes[1] == 0x78:
		hint = "Microsoft Wireless HID Frame (2.4 GHz)"
	case len(payBytes) >= 4 && (payBytes[0] == 0x00 || payBytes[0] == 0x01) && payBytes[1] == 0x40:
		hint = "2.4 GHz Wireless Keepalive / Dongle Beacon"
	}

	addrFmt := strings.ReplaceAll(formatCoreSpacedHex(addrBytes), " ", ":")
	return Nrf24Packet{
		ReceivedAt:   time.Now().UTC().Format(time.RFC3339),
		Channel:      channel,
		FreqMHz:      2400 + channel,
		AddressHex:   addrFmt,
		DataRate:     strings.ToUpper(dataRate),
		PayloadHex:   formatCoreSpacedHex(payBytes),
		PayloadAscii: formatAsciiSafe(payBytes),
		CRC16Hex:     fmt.Sprintf("0x%04X", crc),
		DeviceHint:   hint,
		Summary:      fmt.Sprintf("CH%d (%d MHz · %s) Addr %s · %dB · CRC %04X · %s", channel, 2400+channel, strings.ToUpper(dataRate), addrFmt, len(payBytes), crc, hint),
	}, nil
}

func crc16CCITT(data []byte) uint16 {
	crc := uint16(0xFFFF)
	for _, b := range data {
		crc ^= uint16(b) << 8
		for i := 0; i < 8; i++ {
			if crc&0x8000 != 0 {
				crc = (crc << 1) ^ 0x1021
			} else {
				crc <<= 1
			}
		}
	}
	return crc
}

// --- 6. Passive LAN / IoT / BLE Beacon Discovery Models (F-50) ---

// PassiveIotDevice represents a device discovered via mDNS, SSDP, ONVIF WS-Discovery, MQTT, or BLE Beacon parsing (F-50).
type PassiveIotDevice struct {
	ID            string   `json:"id"`
	Protocol      string   `json:"protocol"` // "ONVIF/RTSP" | "mDNS" | "SSDP/UPnP" | "MQTT" | "BLE Beacon"
	Name          string   `json:"name"`
	IP            string   `json:"ip,omitempty"`
	Port          int      `json:"port,omitempty"`
	Category      string   `json:"category"` // "IP Camera" | "Smart Home / Hub" | "MQTT Broker" | "Media / Printer" | "BLE Tracker / Sensor" | "Network Device"
	Vendor        string   `json:"vendor,omitempty"`
	Endpoints     []string `json:"endpoints,omitempty"` // e.g. http://192.168.1.50/onvif/device_service, rtsp://192.168.1.50:554/stream1
	Details       string   `json:"details,omitempty"`
	SecurityHints []string `json:"securityHints,omitempty"`
	DiscoveredAt  string   `json:"discoveredAt"`
}

// PassiveIotDiscoveryResult aggregates all devices observed during a passive LAN/IoT sweep (F-50).
type PassiveIotDiscoveryResult struct {
	ScannedAt    string             `json:"scannedAt"`
	Source       string             `json:"source"` // "local-lan" | "simulated"
	DurationMS   int                `json:"durationMs"`
	CameraCount  int                `json:"cameraCount"`
	SmartIoTCount int               `json:"smartIotCount"`
	BeaconCount  int                `json:"beaconCount"`
	Devices      []PassiveIotDevice `json:"devices"`
	Summary      string             `json:"summary"`
}
