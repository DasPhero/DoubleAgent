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

// ScanDeckWifi runs a read-only 2.4 GHz AP survey on a connected ESP32 / ESP32-C6 / ESP8266 deck (F-50).
func (m *Manager) ScanDeckWifi(ctx context.Context) (core.WifiAuditSummary, error) {
	st := m.Status()
	if !st.Connected {
		return core.WifiAuditSummary{}, errors.New("cyberdeck is not connected")
	}
	if !hasModule(st.Modules, "wifi") {
		return core.WifiAuditSummary{}, fmt.Errorf("connected board %q does not support Wi-Fi (requires ESP32, ESP32-C6, or ESP8266)", st.BoardID)
	}

	if st.Simulated {
		return SimulatedWifiAudit(st.BoardID), nil
	}

	resp, err := m.sendCommand(ctx, map[string]any{"cmd": "wifi.scan"})
	if err != nil {
		return core.WifiAuditSummary{}, err
	}
	for i := range resp.WifiAPs {
		resp.WifiAPs[i].Source = "deck"
	}
	return core.BuildWifiAuditSummary("deck-"+st.BoardID, st.Port, time.Now().UTC().Format(time.RFC3339), resp.WifiAPs), nil
}

// SimulatedWifiAudit generates a realistic multi-band Wi-Fi posture dataset for offline testing.
func SimulatedWifiAudit(source string) core.WifiAuditSummary {
	aps := []core.WifiAccessPoint{
		{
			BSSID:    "C0:A8:01:10:22:01",
			SSID:     "LabCorp-5G",
			Channel:  36,
			Band:     "5 GHz",
			FreqMHz:  5180,
			RSSI:     -44,
			Security: "WPA3-SAE",
			PMF:      "Required",
			Source:   "sim",
		},
		{
			BSSID:    "C0:A8:01:10:22:02",
			SSID:     "LabCorp-24",
			Channel:  6,
			Band:     "2.4 GHz",
			FreqMHz:  2437,
			RSSI:     -51,
			Security: "WPA2-PSK",
			PMF:      "Disabled",
			Source:   "sim",
		},
		{
			BSSID:      "C0:A8:01:10:22:03",
			SSID:       "IoT-Legacy-Lab",
			Channel:    11,
			Band:       "2.4 GHz",
			FreqMHz:    2462,
			RSSI:       -67,
			Security:   "WPA2-PSK",
			PMF:        "Disabled",
			WPSEnabled: true,
			Source:     "sim",
		},
	}
	return core.BuildWifiAuditSummary("sim-"+source, "sim0", time.Now().UTC().Format(time.RFC3339), aps)
}

// DeauthDeckWifi transmits authorized, confirmation-gated 802.11 deauthentication frames via a
// connected ESP32 / ESP32-C6 / ESP8266 deck (F-50 Phase 6). Validation (explicit ConfirmDeauth,
// MAC/channel/count bounds) runs in Go before anything touches the wire.
func (m *Manager) DeauthDeckWifi(ctx context.Context, req core.WifiDeauthRequest) (core.WifiDeauthResult, error) {
	clean, err := core.ValidateWifiDeauthRequest(req)
	if err != nil {
		return core.WifiDeauthResult{}, err
	}
	st := m.Status()
	if !st.Connected {
		return core.WifiDeauthResult{}, errors.New("cyberdeck is not connected")
	}
	if !hasModule(st.Modules, "wifi") {
		return core.WifiDeauthResult{}, fmt.Errorf("connected board %q does not support Wi-Fi deauth (requires ESP32, ESP32-C6, or ESP8266)", st.BoardID)
	}

	result := core.WifiDeauthResult{
		BSSID:      clean.BSSID,
		ClientMAC:  clean.ClientMAC,
		Channel:    clean.Channel,
		ReasonCode: clean.ReasonCode,
		FramesSent: clean.Count,
		Broadcast:  core.IsBroadcastMAC(clean.ClientMAC),
		ExecutedAt: time.Now().UTC().Format(time.RFC3339),
	}

	if st.Simulated {
		result.Source = "sim"
		return result, nil
	}

	resp, err := m.sendCommand(ctx, map[string]any{
		"cmd":     "wifi.deauth",
		"bssid":   clean.BSSID,
		"client":  clean.ClientMAC,
		"channel": clean.Channel,
		"count":   clean.Count,
		"reason":  clean.ReasonCode,
	})
	if err != nil {
		return core.WifiDeauthResult{}, err
	}
	result.Source = "deck"
	if resp.DeauthSent > 0 {
		result.FramesSent = resp.DeauthSent
	}
	return result, nil
}

// ScanDeckBle runs a BLE advertisement scan on a connected ESP32 / ESP32-C6 deck (F-50).
func (m *Manager) ScanDeckBle(ctx context.Context, durationS int) ([]core.BleDeviceEntry, error) {
	st := m.Status()
	if !st.Connected {
		return nil, errors.New("cyberdeck is not connected")
	}
	if !hasModule(st.Modules, "ble") {
		return nil, fmt.Errorf("connected board %q does not support BLE (requires ESP32 or ESP32-C6)", st.BoardID)
	}
	if durationS < 2 {
		durationS = 5
	}
	if durationS > 20 {
		durationS = 20
	}

	if st.Simulated {
		now := time.Now().UTC().Format(time.RFC3339)
		return []core.BleDeviceEntry{
			{
				Address:      "D4:8A:FC:11:22:33",
				Name:         "BLE-EnvSensor-01",
				RSSI:         -52,
				AddressType:  "public",
				Connectable:  true,
				Manufacturer: "Nordic Semiconductor",
				ServiceUUIDs: []string{"180A", "180F", "181A"},
				LastSeen:     now,
				Source:       "sim",
			},
			{
				Address:      "E2:44:9B:77:88:99",
				Name:         "BLE-Controller-A",
				RSSI:         -64,
				AddressType:  "random",
				Connectable:  true,
				Manufacturer: "Espressif Systems",
				ServiceUUIDs: []string{"1800", "FFE0"},
				LastSeen:     now,
				Source:       "sim",
			},
		}, nil
	}

	resp, err := m.sendCommand(ctx, map[string]any{
		"cmd":        "ble.scan",
		"duration_s": durationS,
	})
	if err != nil {
		return nil, err
	}
	return resp.BleDevs, nil
}

// InspectDeckBleGatt connects to an authorized BLE peripheral and enumerates its GATT characteristics (F-50).
func (m *Manager) InspectDeckBleGatt(ctx context.Context, address string) ([]core.BleGattCharacteristic, error) {
	address = strings.TrimSpace(address)
	if address == "" {
		return nil, errors.New("BLE device address is required")
	}
	st := m.Status()
	if !st.Connected {
		return nil, errors.New("cyberdeck is not connected")
	}
	if !hasModule(st.Modules, "ble") {
		return nil, fmt.Errorf("connected board %q does not support BLE GATT", st.BoardID)
	}

	if st.Simulated {
		return []core.BleGattCharacteristic{
			{
				ServiceUUID: "180A",
				CharUUID:    "2A29",
				KnownName:   core.KnownBleUuidLabel("2A29"),
				Properties:  []string{"read"},
				ValueHex:    "44 41 2D 4C 61 62",
				ValueASCII:  "DA-Lab",
			},
			{
				ServiceUUID: "180F",
				CharUUID:    "2A19",
				KnownName:   core.KnownBleUuidLabel("2A19"),
				Properties:  []string{"read", "notify"},
				ValueHex:    "5C",
				ValueASCII:  "92%",
			},
			{
				ServiceUUID: "FFE0",
				CharUUID:    "FFE1",
				KnownName:   core.KnownBleUuidLabel("FFE1"),
				Properties:  []string{"read", "write", "notify"},
				ValueHex:    "00 01",
				ValueASCII:  "..",
			},
		}, nil
	}

	resp, err := m.sendCommand(ctx, map[string]any{
		"cmd":  "ble.gatt.list",
		"addr": address,
	})
	if err != nil {
		return nil, err
	}
	for i := range resp.BleChars {
		if resp.BleChars[i].KnownName == "" {
			resp.BleChars[i].KnownName = core.KnownBleUuidLabel(resp.BleChars[i].CharUUID)
		}
	}
	return resp.BleChars, nil
}

// WriteDeckBleGatt writes verified raw hex bytes to a writable BLE GATT characteristic (F-50).
func (m *Manager) WriteDeckBleGatt(ctx context.Context, req core.BleGattWriteRequest) error {
	valBytes, err := core.ValidateBleGattWrite(req)
	if err != nil {
		return err
	}
	st := m.Status()
	if !st.Connected {
		return errors.New("cyberdeck is not connected")
	}
	if !hasModule(st.Modules, "ble") {
		return fmt.Errorf("connected board %q does not support BLE GATT write", st.BoardID)
	}
	if st.Simulated {
		return nil
	}
	_, err = m.sendCommand(ctx, map[string]any{
		"cmd":       "ble.gatt.write",
		"addr":      req.Address,
		"svc_uuid":  req.ServiceUUID,
		"char_uuid": req.CharUUID,
		"val_hex":   strings.ToUpper(hex.EncodeToString(valBytes)),
	})
	return err
}

// ScanDeckZigbee sweeps IEEE 802.15.4 channels 11..26 on an ESP32-C6 board (F-50).
func (m *Manager) ScanDeckZigbee(ctx context.Context) (core.ZigbeeScanResult, error) {
	st := m.Status()
	if !st.Connected {
		return core.ZigbeeScanResult{}, errors.New("cyberdeck is not connected")
	}
	if !hasModule(st.Modules, "zigbee") {
		return core.ZigbeeScanResult{}, fmt.Errorf("connected board %q does not have an IEEE 802.15.4 radio (requires ESP32-C6)", st.BoardID)
	}

	now := time.Now().UTC().Format(time.RFC3339)
	if st.Simulated {
		channels := make([]core.ZigbeeChannelReport, 0, 16)
		total := 0
		for ch := 11; ch <= 26; ch++ {
			freq := 2405 + (ch-11)*5
			rep := core.ZigbeeChannelReport{
				Channel:      ch,
				FreqMHz:      freq,
				EnergyDBm:    -92 + (ch%4)*2,
				ProtocolHint: "Quiet",
			}
			if ch == 15 {
				rep.EnergyDBm = -54
				rep.PanIDs = []string{"0x1A62"}
				rep.BeaconCount = 4
				rep.ProtocolHint = "Zigbee"
				total += 4
			} else if ch == 25 {
				rep.EnergyDBm = -61
				rep.PanIDs = []string{"0x4F10"}
				rep.BeaconCount = 2
				rep.ProtocolHint = "Thread"
				total += 2
			}
			channels = append(channels, rep)
		}
		return core.ZigbeeScanResult{
			BoardID:      st.BoardID,
			ScannedAt:    now,
			Channels:     channels,
			TotalBeacons: total,
		}, nil
	}

	resp, err := m.sendCommand(ctx, map[string]any{"cmd": "zigbee.scan"})
	if err != nil {
		return core.ZigbeeScanResult{}, err
	}
	total := 0
	for _, c := range resp.ZigbeeCh {
		total += c.BeaconCount
	}
	return core.ZigbeeScanResult{
		BoardID:      st.BoardID,
		ScannedAt:    now,
		Channels:     resp.ZigbeeCh,
		TotalBeacons: total,
	}, nil
}

func hasModule(mods []string, want string) bool {
	for _, m := range mods {
		if strings.EqualFold(m, want) {
			return true
		}
	}
	return false
}
