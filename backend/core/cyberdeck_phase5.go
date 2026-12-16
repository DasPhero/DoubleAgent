package core

import (
	"encoding/hex"
	"errors"
	"fmt"
	"math"
	"net"
	"sort"
	"strconv"
	"strings"
)

// BleDeviceEntry describes a discovered Bluetooth / BLE peripheral (F-50).
type BleDeviceEntry struct {
	Address      string   `json:"address"`
	Name         string   `json:"name"`
	RSSI         int      `json:"rssi"`
	AddressType  string   `json:"addressType,omitempty"` // "public" | "random"
	Connectable  bool     `json:"connectable"`
	Manufacturer string   `json:"manufacturer,omitempty"`
	ServiceUUIDs []string `json:"serviceUuids,omitempty"`
	LastSeen     string   `json:"lastSeen,omitempty"`
	Source       string   `json:"source,omitempty"` // "deck" | "linux-hci" | "sim"
}

// BleGattCharacteristic describes a single GATT characteristic on an inspected BLE device.
type BleGattCharacteristic struct {
	ServiceUUID string   `json:"serviceUuid"`
	CharUUID    string   `json:"charUuid"`
	KnownName   string   `json:"knownName,omitempty"`
	Properties  []string `json:"properties"` // "read", "write", "notify"
	ValueHex    string   `json:"valueHex,omitempty"`
	ValueASCII  string   `json:"valueAscii,omitempty"`
}

// BleGattWriteRequest writes raw hex bytes to a writable GATT characteristic on an authorized BLE device.
type BleGattWriteRequest struct {
	Address      string `json:"address"`
	ServiceUUID  string `json:"serviceUuid"`
	CharUUID     string `json:"charUuid"`
	ValueHex     string `json:"valueHex"`
	ConfirmWrite bool   `json:"confirmWrite"`
}

// ZigbeeChannelReport summarizes IEEE 802.15.4 energy & PAN activity on channels 11..26 (ESP32-C6).
type ZigbeeChannelReport struct {
	Channel      int      `json:"channel"`
	FreqMHz      int      `json:"freqMHz"`
	EnergyDBm    int      `json:"energyDbm"`
	PanIDs       []string `json:"panIds,omitempty"`
	BeaconCount  int      `json:"beaconCount"`
	ProtocolHint string   `json:"protocolHint"` // "Zigbee" | "Thread" | "Quiet"
}

// ZigbeeScanResult holds a complete IEEE 802.15.4 channel sweep (channels 11..26).
type ZigbeeScanResult struct {
	BoardID      string                `json:"boardId,omitempty"`
	ScannedAt    string                `json:"scannedAt"`
	Channels     []ZigbeeChannelReport `json:"channels"`
	TotalBeacons int                   `json:"totalBeacons"`
}

// WifiAccessPoint describes a surveyed wireless access point and its defensive security posture (F-50).
type WifiAccessPoint struct {
	BSSID      string   `json:"bssid"`
	SSID       string   `json:"ssid"`
	Hidden     bool     `json:"hidden"`
	Channel    int      `json:"channel"`
	Band       string   `json:"band"` // "2.4 GHz" | "5 GHz"
	FreqMHz    int      `json:"freqMHz"`
	RSSI       int      `json:"rssi"`
	Security   string   `json:"security"` // "OPEN", "WEP", "WPA", "WPA2-PSK", "WPA2/WPA3", "WPA3-SAE", "WPA2-EAP"
	PMF        string   `json:"pmf"`      // "Required" | "Capable" | "Disabled" | "Unknown"
	WPSEnabled bool     `json:"wpsEnabled"`
	RiskLevel  string   `json:"riskLevel"` // "critical" | "high" | "medium" | "low" | "info"
	AuditNotes []string `json:"auditNotes,omitempty"`
	Source     string   `json:"source,omitempty"` // "deck" | "linux-iw" | "sim"
}

// WifiAuditSummary aggregates a read-only wireless security audit across 2.4 GHz and/or 5 GHz bands.
type WifiAuditSummary struct {
	ScannedAt         string            `json:"scannedAt"`
	Source            string            `json:"source"`
	Interface         string            `json:"interface,omitempty"`
	TotalAPs          int               `json:"totalAps"`
	Band24Count       int               `json:"band24Count"`
	Band5Count        int               `json:"band5Count"`
	WeakSecurityCount int               `json:"weakSecurityCount"`
	PmfProtectedCount int               `json:"pmfProtectedCount"`
	AccessPoints      []WifiAccessPoint `json:"accessPoints"`
}

// WirelessHostStatus reports available Linux wireless & Bluetooth HCI adapters on the local or F-49 host.
type WirelessHostStatus struct {
	LinuxHost          bool     `json:"linuxHost"`
	IwFound            bool     `json:"iwFound"`
	BluetoothctlFound  bool     `json:"bluetoothctlFound"`
	WirelessInterfaces []string `json:"wirelessInterfaces"`
	BluetoothAdapters  []string `json:"bluetoothAdapters"`
	SetupHint          string   `json:"setupHint"`
}

// KnownBleUuidLabel returns standard Bluetooth SIG names for common 16-bit GATT UUIDs.
func KnownBleUuidLabel(uuid string) string {
	u := strings.ToUpper(strings.TrimPrefix(strings.TrimSpace(uuid), "0X"))
	if len(u) > 4 && strings.HasPrefix(u, "0000") && len(u) >= 8 {
		u = u[4:8]
	}
	switch u {
	case "1800":
		return "Generic Access"
	case "1801":
		return "Generic Attribute"
	case "180A":
		return "Device Information"
	case "180F":
		return "Battery Service"
	case "181A":
		return "Environmental Sensing"
	case "2A00":
		return "Device Name"
	case "2A19":
		return "Battery Level"
	case "2A24":
		return "Model Number"
	case "2A26":
		return "Firmware Revision"
	case "2A29":
		return "Manufacturer Name"
	case "FFE0", "FFE1":
		return "HM-10 / Serial UART Characteristic"
	default:
		return "Vendor Custom UUID"
	}
}

// ValidateBleGattWrite verifies safety confirmation and hex payload before writing a BLE GATT characteristic.
func ValidateBleGattWrite(req BleGattWriteRequest) ([]byte, error) {
	if !req.ConfirmWrite {
		return nil, errors.New("BLE GATT write requires explicit confirmation (confirmWrite=true)")
	}
	if strings.TrimSpace(req.Address) == "" || strings.TrimSpace(req.CharUUID) == "" {
		return nil, errors.New("BLE device address and characteristic UUID are required")
	}
	clean := strings.ReplaceAll(strings.TrimSpace(req.ValueHex), " ", "")
	b, err := hex.DecodeString(clean)
	if err != nil || len(b) == 0 {
		return nil, errors.New("invalid BLE GATT hex value")
	}
	if len(b) > 244 {
		return nil, errors.New("BLE GATT write payload exceeds 244 byte MTU cap")
	}
	return b, nil
}

// WifiFreqToChannel converts a 2.4/5 GHz center frequency in MHz into its IEEE 802.11 channel and band label.
func WifiFreqToChannel(freqMHz int) (channel int, band string) {
	if freqMHz >= 2412 && freqMHz <= 2484 {
		if freqMHz == 2484 {
			return 14, "2.4 GHz"
		}
		return (freqMHz - 2407) / 5, "2.4 GHz"
	}
	if freqMHz >= 5000 && freqMHz <= 5900 {
		return (freqMHz - 5000) / 5, "5 GHz"
	}
	return 0, "2.4 GHz"
}

// EvaluateWifiAccessPointPosture assigns a defensive risk level and actionable remediation notes to a surveyed AP (F-50).
func EvaluateWifiAccessPointPosture(ap WifiAccessPoint) WifiAccessPoint {
	if ap.Band == "" {
		if ap.FreqMHz >= 5000 || ap.Channel > 14 {
			ap.Band = "5 GHz"
		} else {
			ap.Band = "2.4 GHz"
		}
	}
	if ap.Channel == 0 && ap.FreqMHz > 0 {
		ap.Channel, ap.Band = WifiFreqToChannel(ap.FreqMHz)
	}
	if strings.TrimSpace(ap.SSID) == "" {
		ap.Hidden = true
		ap.SSID = "<hidden>"
	}

	sec := strings.ToUpper(strings.TrimSpace(ap.Security))
	if sec == "" {
		sec = "OPEN"
		ap.Security = sec
	}
	pmf := strings.TrimSpace(ap.PMF)
	if pmf == "" {
		pmf = "Unknown"
		ap.PMF = pmf
	}

	var notes []string
	switch {
	case sec == "OPEN" || strings.Contains(sec, "WEP"):
		ap.RiskLevel = "critical"
		notes = append(notes, "Unencrypted or deprecated WEP network; migrate to WPA3-SAE or WPA2-AES.")
	case sec == "WPA" || strings.Contains(sec, "TKIP"):
		ap.RiskLevel = "high"
		notes = append(notes, "Legacy WPA/TKIP cipher detected; enforce WPA2/WPA3 with AES-CCMP.")
	case ap.WPSEnabled:
		ap.RiskLevel = "high"
		notes = append(notes, "WPS is advertised; disable WPS PIN/PBC to prevent offline/brute-force weaknesses.")
	case strings.Contains(sec, "WPA3"):
		ap.RiskLevel = "low"
		if strings.EqualFold(pmf, "Required") || strings.EqualFold(pmf, "Capable") {
			notes = append(notes, "Modern WPA3-SAE with 802.11w PMF management frame protection.")
		} else {
			notes = append(notes, "WPA3 enabled; verify 802.11w PMF is enforced for all clients.")
		}
	case strings.Contains(sec, "WPA2"):
		if strings.EqualFold(pmf, "Disabled") {
			ap.RiskLevel = "medium"
			notes = append(notes, "WPA2 without 802.11w PMF; enable PMF (Protected Management Frames) or upgrade to WPA3.")
		} else {
			ap.RiskLevel = "low"
			notes = append(notes, "WPA2-AES active; consider enabling WPA3 transition mode where supported.")
		}
	default:
		ap.RiskLevel = "info"
	}

	if ap.Hidden {
		notes = append(notes, "Hidden SSID provides minimal security and causes clients to broadcast probe requests.")
	}
	ap.AuditNotes = notes
	return ap
}

// BuildWifiAuditSummary computes aggregate band, PMF, and weak-posture counts over surveyed APs.
func BuildWifiAuditSummary(source, iface, scannedAt string, aps []WifiAccessPoint) WifiAuditSummary {
	graded := make([]WifiAccessPoint, 0, len(aps))
	sum := WifiAuditSummary{
		ScannedAt: scannedAt,
		Source:    source,
		Interface: iface,
	}
	for _, ap := range aps {
		g := EvaluateWifiAccessPointPosture(ap)
		graded = append(graded, g)
		if g.Band == "5 GHz" {
			sum.Band5Count++
		} else {
			sum.Band24Count++
		}
		if g.RiskLevel == "critical" || g.RiskLevel == "high" {
			sum.WeakSecurityCount++
		}
		if strings.EqualFold(g.PMF, "Required") || strings.EqualFold(g.PMF, "Capable") {
			sum.PmfProtectedCount++
		}
	}
	sort.Slice(graded, func(i, j int) bool {
		return graded[i].RSSI > graded[j].RSSI
	})
	sum.TotalAPs = len(graded)
	sum.AccessPoints = graded
	return sum
}

// ParseLinuxIwScanOutput parses read-only `iw dev <iface> scan` output into graded WifiAccessPoint entries (F-50).
func ParseLinuxIwScanOutput(output string) []WifiAccessPoint {
	lines := strings.Split(strings.ReplaceAll(output, "\r\n", "\n"), "\n")
	var aps []WifiAccessPoint
	var cur *WifiAccessPoint
	hasRSN := false
	hasWPA := false
	hasSAE := false
	hasEAP := false
	hasPSK := false

	flush := func() {
		if cur == nil {
			return
		}
		switch {
		case hasSAE && hasPSK:
			cur.Security = "WPA2/WPA3"
		case hasSAE:
			cur.Security = "WPA3-SAE"
		case hasRSN && hasEAP:
			cur.Security = "WPA2-EAP"
		case hasRSN:
			cur.Security = "WPA2-PSK"
		case hasWPA:
			cur.Security = "WPA"
		default:
			if cur.Security == "" {
				cur.Security = "OPEN"
			}
		}
		if cur.PMF == "" {
			cur.PMF = "Disabled"
		}
		aps = append(aps, EvaluateWifiAccessPointPosture(*cur))
		cur = nil
		hasRSN, hasWPA, hasSAE, hasEAP, hasPSK = false, false, false, false, false
	}

	for _, raw := range lines {
		trimmed := strings.TrimSpace(raw)
		if strings.HasPrefix(trimmed, "BSS ") {
			flush()
			fields := strings.Fields(trimmed)
			bssid := ""
			if len(fields) >= 2 {
				bssid = strings.ToUpper(strings.TrimSuffix(fields[1], "(on"))
				if idx := strings.Index(bssid, "("); idx > 0 {
					bssid = bssid[:idx]
				}
			}
			cur = &WifiAccessPoint{
				BSSID:  bssid,
				Source: "linux-iw",
			}
			continue
		}
		if cur == nil {
			continue
		}
		switch {
		case strings.HasPrefix(trimmed, "freq:"):
			if v, err := strconv.Atoi(strings.TrimSpace(strings.TrimPrefix(trimmed, "freq:"))); err == nil {
				cur.FreqMHz = v
				cur.Channel, cur.Band = WifiFreqToChannel(v)
			}
		case strings.HasPrefix(trimmed, "signal:"):
			sigStr := strings.Fields(strings.TrimPrefix(trimmed, "signal:"))
			if len(sigStr) > 0 {
				if f, err := strconv.ParseFloat(sigStr[0], 64); err == nil {
					cur.RSSI = int(math.Round(f))
				}
			}
		case strings.HasPrefix(trimmed, "SSID:"):
			cur.SSID = strings.TrimSpace(strings.TrimPrefix(trimmed, "SSID:"))
		case strings.HasPrefix(trimmed, "RSN:"):
			hasRSN = true
		case strings.HasPrefix(trimmed, "WPA:"):
			hasWPA = true
		case strings.HasPrefix(trimmed, "WPS:"):
			cur.WPSEnabled = true
		case strings.Contains(trimmed, "Authentication suites:"):
			upper := strings.ToUpper(trimmed)
			if strings.Contains(upper, "SAE") {
				hasSAE = true
			}
			if strings.Contains(upper, "PSK") {
				hasPSK = true
			}
			if strings.Contains(upper, "802.1X") || strings.Contains(upper, "EAP") {
				hasEAP = true
			}
		case strings.Contains(trimmed, "Capabilities:"):
			if strings.Contains(trimmed, "MFP-required") {
				cur.PMF = "Required"
			} else if strings.Contains(trimmed, "MFP-capable") {
				cur.PMF = "Capable"
			}
		}
	}
	flush()
	return aps
}

// ParseBluetoothctlDevices parses read-only `bluetoothctl devices` output lines (`Device AA:BB:CC:DD:EE:FF Name`).
func ParseBluetoothctlDevices(output string) []BleDeviceEntry {
	lines := strings.Split(strings.ReplaceAll(output, "\r\n", "\n"), "\n")
	var out []BleDeviceEntry
	for _, line := range lines {
		trimmed := strings.TrimSpace(line)
		if !strings.HasPrefix(trimmed, "Device ") {
			continue
		}
		rest := strings.TrimSpace(strings.TrimPrefix(trimmed, "Device "))
		parts := strings.SplitN(rest, " ", 2)
		if len(parts) == 0 || parts[0] == "" {
			continue
		}
		name := "(Unnamed)"
		if len(parts) == 2 && strings.TrimSpace(parts[1]) != "" {
			name = strings.TrimSpace(parts[1])
		}
		out = append(out, BleDeviceEntry{
			Address:     strings.ToUpper(parts[0]),
			Name:        name,
			RSSI:        -65,
			Connectable: true,
			Source:      "linux-hci",
		})
	}
	return out
}

// FormatWifiAuditReportMarkdown renders a Wi-Fi security audit into Markdown for Evidence/Notes export (F-50).
func FormatWifiAuditReportMarkdown(sum WifiAuditSummary) string {
	var sb strings.Builder
	sb.WriteString(fmt.Sprintf("# Wireless Security Posture Audit (%s)\n\n", sum.Source))
	sb.WriteString(fmt.Sprintf("- **Scanned At:** %s\n", sum.ScannedAt))
	if sum.Interface != "" {
		sb.WriteString(fmt.Sprintf("- **Interface:** `%s`\n", sum.Interface))
	}
	sb.WriteString(fmt.Sprintf("- **Total APs:** %d (2.4 GHz: %d · 5 GHz: %d)\n", sum.TotalAPs, sum.Band24Count, sum.Band5Count))
	sb.WriteString(fmt.Sprintf("- **PMF Protected:** %d · **High/Critical Posture Findings:** %d\n\n", sum.PmfProtectedCount, sum.WeakSecurityCount))
	sb.WriteString("| SSID | BSSID | Band / Ch | RSSI | Security | PMF | Risk | Notes |\n")
	sb.WriteString("| --- | --- | --- | --- | --- | --- | --- | --- |\n")
	for _, ap := range sum.AccessPoints {
		notes := strings.Join(ap.AuditNotes, "; ")
		sb.WriteString(fmt.Sprintf("| %s | `%s` | %s (Ch %d) | %d dBm | %s | %s | **%s** | %s |\n",
			ap.SSID, ap.BSSID, ap.Band, ap.Channel, ap.RSSI, ap.Security, ap.PMF, strings.ToUpper(ap.RiskLevel), notes))
	}
	return sb.String()
}

// --- Phase 6: Active 802.11 Wi-Fi Deauthentication (Pwnagotchi-style, confirmation-gated) ---

// BroadcastMAC is the layer-2 broadcast address used to deauthenticate every client of an AP.
const BroadcastMAC = "FF:FF:FF:FF:FF:FF"

// MaxDeauthFrameCount caps a single deauth burst to a sane upper bound validated in Go.
const MaxDeauthFrameCount = 1024

// DefaultDeauthReasonCode is 802.11 reason 7 ("Class 3 frame received from nonassociated STA").
const DefaultDeauthReasonCode = 7

// WifiDeauthRequest requests active 802.11 deauthentication frame transmission against an
// authorized target AP via a connected ESP32 / ESP32-C6 / ESP8266 deck (F-50 Phase 6).
//
// This is an intentionally active/offensive capability (dual-use). It is gated by an explicit
// ConfirmDeauth flag validated in Go, mirroring the other destructive deck operations
// (T5577 / NDEF / MIFARE Block 0 / BLE GATT write / USB-HID macro). Note that 802.11w PMF
// (Protected Management Frames) renders deauth ineffective — the Wi-Fi posture audit already
// surfaces which APs enforce PMF.
type WifiDeauthRequest struct {
	BSSID         string `json:"bssid"`                // target AP MAC (required)
	ClientMAC     string `json:"clientMac,omitempty"`  // specific client; empty = broadcast (all clients)
	Channel       int    `json:"channel"`              // 2.4 GHz channel 1..14 the AP operates on
	Count         int    `json:"count"`                // number of deauth frames to transmit (1..MaxDeauthFrameCount)
	ReasonCode    int    `json:"reasonCode,omitempty"` // 802.11 reason code (default DefaultDeauthReasonCode)
	ConfirmDeauth bool   `json:"confirmDeauth"`        // mandatory explicit authorization flag
}

// WifiDeauthResult reports the outcome of an authorized deauthentication burst (F-50 Phase 6).
type WifiDeauthResult struct {
	BSSID      string `json:"bssid"`
	ClientMAC  string `json:"clientMac"`
	Channel    int    `json:"channel"`
	ReasonCode int    `json:"reasonCode"`
	FramesSent int    `json:"framesSent"`
	Broadcast  bool   `json:"broadcast"`
	ExecutedAt string `json:"executedAt"`
	Source     string `json:"source"` // "deck" | "sim"
}

// NormalizeMAC validates and canonicalizes a 6-octet MAC address to upper-case colon form.
// It accepts colon, hyphen and bare 12-hex-digit input.
func NormalizeMAC(mac string) (string, error) {
	s := strings.TrimSpace(mac)
	hw, err := net.ParseMAC(s)
	if err != nil {
		clean := strings.ReplaceAll(strings.ReplaceAll(s, " ", ""), ":", "")
		if b, e2 := hex.DecodeString(clean); e2 == nil && len(b) == 6 {
			hw = net.HardwareAddr(b)
		} else {
			return "", fmt.Errorf("invalid MAC address %q", mac)
		}
	}
	if len(hw) != 6 {
		return "", fmt.Errorf("invalid MAC address %q (expected 6 octets)", mac)
	}
	return strings.ToUpper(hw.String()), nil
}

// IsBroadcastMAC reports whether a MAC address is the layer-2 broadcast address.
func IsBroadcastMAC(mac string) bool {
	return strings.EqualFold(strings.TrimSpace(mac), BroadcastMAC)
}

// ValidateWifiDeauthRequest enforces explicit authorization, validates the target MAC /
// channel / count / reason bounds and returns a normalized request (F-50 Phase 6).
func ValidateWifiDeauthRequest(req WifiDeauthRequest) (WifiDeauthRequest, error) {
	if !req.ConfirmDeauth {
		return req, errors.New("Wi-Fi deauthentication requires explicit confirmation (confirmDeauth=true)")
	}
	bssid, err := NormalizeMAC(req.BSSID)
	if err != nil {
		return req, fmt.Errorf("target BSSID: %w", err)
	}
	req.BSSID = bssid

	if strings.TrimSpace(req.ClientMAC) == "" {
		req.ClientMAC = BroadcastMAC
	} else {
		cm, err := NormalizeMAC(req.ClientMAC)
		if err != nil {
			return req, fmt.Errorf("client MAC: %w", err)
		}
		req.ClientMAC = cm
	}

	if req.Channel < 1 || req.Channel > 14 {
		return req, fmt.Errorf("channel %d is outside the 2.4 GHz range (1..14)", req.Channel)
	}

	if req.Count <= 0 {
		req.Count = 1
	}
	if req.Count > MaxDeauthFrameCount {
		return req, fmt.Errorf("deauth frame count %d exceeds the safety cap of %d", req.Count, MaxDeauthFrameCount)
	}

	if req.ReasonCode == 0 {
		req.ReasonCode = DefaultDeauthReasonCode
	}
	if req.ReasonCode < 1 || req.ReasonCode > 65535 {
		return req, fmt.Errorf("invalid 802.11 reason code %d (expected 1..65535)", req.ReasonCode)
	}
	return req, nil
}
