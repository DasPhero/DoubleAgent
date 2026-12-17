package cyberdeck

import (
	"context"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"

	"doubleagent/backend/core"
)

// SendWiegandFrame transmits a 26/34-bit Wiegand access-control frame over D0/D1 GPIOs on the connected deck (F-50).
func (m *Manager) SendWiegandFrame(ctx context.Context, req core.WiegandTxRequest) (core.WiegandFrame, error) {
	var frame core.WiegandFrame
	var err error
	if strings.TrimSpace(req.RawBits) != "" {
		frame, err = core.ParseWiegandBits(req.RawBits)
	} else {
		frame, err = core.EncodeWiegandFrame(req.BitLength, req.FacilityCode, req.CardNumber)
	}
	if err != nil {
		return core.WiegandFrame{}, err
	}

	pulseUS := req.PulseUS
	if pulseUS <= 0 {
		pulseUS = 50
	}
	intervalUS := req.IntervalUS
	if intervalUS <= 0 {
		intervalUS = 2000
	}

	m.mu.Lock()
	connected := m.info.Connected
	simulated := m.info.Simulated
	m.mu.Unlock()

	if !connected {
		return core.WiegandFrame{}, errors.New("no cyberdeck connected")
	}
	if simulated {
		return frame, nil
	}

	_, err = m.sendCommand(ctx, map[string]interface{}{
		"cmd":         "wiegand.tx",
		"bits":        frame.RawBits,
		"pulse_us":    pulseUS,
		"interval_us": intervalUS,
	})
	if err != nil {
		return core.WiegandFrame{}, err
	}
	return frame, nil
}

// RunLoRaReceive listens for LoRa / LoRaWAN / Meshtastic packets on an attached SX1276/SX1262 module (F-50).
func (m *Manager) RunLoRaReceive(ctx context.Context, cfg core.LoRaConfig) ([]core.LoRaPacket, error) {
	if cfg.FrequencyMHz <= 0 {
		cfg.FrequencyMHz = 868.1
	}
	if cfg.SpreadingFactor < 7 || cfg.SpreadingFactor > 12 {
		cfg.SpreadingFactor = 7
	}
	if cfg.BandwidthKHz <= 0 {
		cfg.BandwidthKHz = 125
	}
	if cfg.CodingRate < 5 || cfg.CodingRate > 8 {
		cfg.CodingRate = 5
	}
	if strings.TrimSpace(cfg.SyncWordHex) == "" {
		cfg.SyncWordHex = "0x34"
	}

	m.mu.Lock()
	connected := m.info.Connected
	simulated := m.info.Simulated
	m.mu.Unlock()

	if !connected {
		return nil, errors.New("no cyberdeck connected")
	}
	if simulated {
		// 1. Simulated LoRaWAN Unconfirmed Data Up (DevAddr 0x26011A4B, FCnt 42, FPort 1)
		p1, _ := core.ParseLoRaFrame("40 4B 1A 01 26 80 2A 00 01 7A 9C 3E 11 55 88 99 AA BB", cfg.FrequencyMHz, -84, 7.5, "0x34")
		// 2. Simulated LoRaWAN OTAA Join-Request (23 bytes)
		p2, _ := core.ParseLoRaFrame("00 01 02 03 04 05 06 07 70 B3 D5 7E D0 01 02 03 04 39 05 DE AD BE EF", cfg.FrequencyMHz, -96, 2.2, "0x34")
		// 3. Simulated Meshtastic Broadcast (SyncWord 0x2B)
		p3, _ := core.ParseLoRaFrame("FF FF FF FF 78 56 34 12 01 02 03 04 63 08 00 00 48 65 6C 6C 6F 20 4D 65 73 68", 869.525, -79, 9.0, "0x2B")
		return []core.LoRaPacket{p1, p2, p3}, nil
	}

	resp, err := m.sendCommand(ctx, map[string]interface{}{
		"cmd":       "lora.rx",
		"freq_mhz":  cfg.FrequencyMHz,
		"sf":        cfg.SpreadingFactor,
		"bw_khz":    cfg.BandwidthKHz,
		"cr":        cfg.CodingRate,
		"sync_word": cfg.SyncWordHex,
	})
	if err != nil {
		return nil, err
	}

	var rawPackets []struct {
		Hex  string  `json:"hex"`
		RSSI int     `json:"rssi"`
		SNR  float64 `json:"snr"`
	}
	if len(resp.Packets) > 0 {
		if err := json.Unmarshal(resp.Packets, &rawPackets); err != nil {
			return nil, fmt.Errorf("invalid lora.rx packets: %w", err)
		}
	}
	out := make([]core.LoRaPacket, 0, len(rawPackets))
	for _, rawP := range rawPackets {
		if pkt, perr := core.ParseLoRaFrame(rawP.Hex, cfg.FrequencyMHz, rawP.RSSI, rawP.SNR, cfg.SyncWordHex); perr == nil {
			out = append(out, pkt)
		}
	}
	return out, nil
}

// SendLoRaPacket transmits a LoRa packet via an attached SX1276/SX1262 module (F-50).
func (m *Manager) SendLoRaPacket(ctx context.Context, req core.LoRaTxRequest) (core.LoRaPacket, error) {
	hexStr := strings.TrimSpace(req.PayloadHex)
	if hexStr == "" && req.PayloadTxt != "" {
		hexStr = hex.EncodeToString([]byte(req.PayloadTxt))
	}
	if hexStr == "" {
		return core.LoRaPacket{}, errors.New("LoRa payload hex or text is required")
	}
	if req.Config.FrequencyMHz <= 0 {
		req.Config.FrequencyMHz = 868.1
	}
	if req.Config.SpreadingFactor < 7 || req.Config.SpreadingFactor > 12 {
		req.Config.SpreadingFactor = 7
	}
	if req.Config.BandwidthKHz <= 0 {
		req.Config.BandwidthKHz = 125
	}
	if req.Config.CodingRate < 5 || req.Config.CodingRate > 8 {
		req.Config.CodingRate = 5
	}
	if req.Config.TxPowerDbm <= 0 {
		req.Config.TxPowerDbm = 14
	}
	pkt, err := core.ParseLoRaFrame(hexStr, req.Config.FrequencyMHz, -30, 10.0, req.Config.SyncWordHex)
	if err != nil {
		return core.LoRaPacket{}, err
	}

	m.mu.Lock()
	connected := m.info.Connected
	simulated := m.info.Simulated
	m.mu.Unlock()

	if !connected {
		return core.LoRaPacket{}, errors.New("no cyberdeck connected")
	}
	if simulated {
		return pkt, nil
	}

	_, err = m.sendCommand(ctx, map[string]interface{}{
		"cmd":       "lora.tx",
		"freq_mhz":  req.Config.FrequencyMHz,
		"sf":        req.Config.SpreadingFactor,
		"bw_khz":    req.Config.BandwidthKHz,
		"cr":        req.Config.CodingRate,
		"sync_word": req.Config.SyncWordHex,
		"tx_dbm":    req.Config.TxPowerDbm,
		"hex":       strings.ReplaceAll(pkt.RawHex, " ", ""),
	})
	if err != nil {
		return core.LoRaPacket{}, err
	}
	return pkt, nil
}

// RunNrf24Scan sweeps all 126 nRF24L01+ channels (2400..2525 MHz) for active Enhanced ShockBurst devices (F-50).
func (m *Manager) RunNrf24Scan(ctx context.Context) (core.Nrf24ScanResult, error) {
	m.mu.Lock()
	connected := m.info.Connected
	simulated := m.info.Simulated
	boardID := m.info.BoardID
	m.mu.Unlock()

	if !connected {
		return core.Nrf24ScanResult{}, errors.New("no cyberdeck connected")
	}
	if simulated {
		p1, _ := core.ParseNrf24ShockBurstPacket("A4:31:8B:12:01", "00 C1 00 04 00 00 00 00 00 3B", 5, "2M")
		p2, _ := core.ParseNrf24ShockBurstPacket("E7:E7:E7:E7:E7", "01 40 54 45 4D 50 3D 32 32", 76, "1M")
		return core.Nrf24ScanResult{
			ScannedAt: time.Now().UTC().Format(time.RFC3339),
			BoardID:   boardID,
			ActiveChannels: []core.Nrf24ChannelActivity{
				{Channel: 5, FreqMHz: 2405, EnergyHits: 18, Addresses: []string{p1.AddressHex}},
				{Channel: 38, FreqMHz: 2438, EnergyHits: 9},
				{Channel: 76, FreqMHz: 2476, EnergyHits: 24, Addresses: []string{p2.AddressHex}},
			},
			DetectedDevices: []core.Nrf24Packet{p1, p2},
			Summary:         "Scanned 126 channels (2400..2525 MHz) · 3 active channels · 2 Enhanced ShockBurst devices detected",
		}, nil
	}

	resp, err := m.sendCommand(ctx, map[string]interface{}{"cmd": "nrf24.scan"})
	if err != nil {
		return core.Nrf24ScanResult{}, err
	}
	var chList []core.Nrf24ChannelActivity
	if len(resp.Channels) > 0 {
		if err := json.Unmarshal(resp.Channels, &chList); err != nil {
			return core.Nrf24ScanResult{}, fmt.Errorf("invalid nrf24.scan channels: %w", err)
		}
	}
	var rawPkts []struct {
		Channel int    `json:"ch"`
		Addr    string `json:"addr"`
		Hex     string `json:"hex"`
		Rate    string `json:"rate"`
	}
	if len(resp.Packets) > 0 {
		_ = json.Unmarshal(resp.Packets, &rawPkts)
	}
	devs := make([]core.Nrf24Packet, 0, len(rawPkts))
	for _, rp := range rawPkts {
		if pkt, perr := core.ParseNrf24ShockBurstPacket(rp.Addr, rp.Hex, rp.Channel, rp.Rate); perr == nil {
			devs = append(devs, pkt)
		}
	}
	return core.Nrf24ScanResult{
		ScannedAt:       time.Now().UTC().Format(time.RFC3339),
		BoardID:         boardID,
		ActiveChannels:  chList,
		DetectedDevices: devs,
		Summary:         fmt.Sprintf("Scanned 126 channels · %d active · %d ESB packets captured", len(chList), len(devs)),
	}, nil
}

// SendNrf24Packet transmits an Enhanced ShockBurst frame via an attached nRF24L01+ module (F-50).
func (m *Manager) SendNrf24Packet(ctx context.Context, req core.Nrf24TxRequest) (core.Nrf24Packet, error) {
	hexStr := strings.TrimSpace(req.PayloadHex)
	if hexStr == "" && req.PayloadTxt != "" {
		hexStr = hex.EncodeToString([]byte(req.PayloadTxt))
	}
	pkt, err := core.ParseNrf24ShockBurstPacket(req.AddressHex, hexStr, req.Channel, req.DataRate)
	if err != nil {
		return core.Nrf24Packet{}, err
	}

	m.mu.Lock()
	connected := m.info.Connected
	simulated := m.info.Simulated
	m.mu.Unlock()

	if !connected {
		return core.Nrf24Packet{}, errors.New("no cyberdeck connected")
	}
	if simulated {
		return pkt, nil
	}

	_, err = m.sendCommand(ctx, map[string]interface{}{
		"cmd":  "nrf24.tx",
		"ch":   pkt.Channel,
		"addr": strings.ReplaceAll(pkt.AddressHex, ":", ""),
		"rate": pkt.DataRate,
		"hex":  strings.ReplaceAll(pkt.PayloadHex, " ", ""),
	})
	if err != nil {
		return core.Nrf24Packet{}, err
	}
	return pkt, nil
}
