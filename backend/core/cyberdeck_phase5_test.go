package core

import (
	"strings"
	"testing"
)

func TestCyberdeck_WifiIwParserAndPostureGrading_F50(t *testing.T) {
	sample := `BSS aa:bb:cc:dd:ee:01(on wlan1)
	freq: 5180
	signal: -48.00 dBm
	SSID: LabNet-5G
	RSN:	 * Version: 1
		 * Authentication suites: SAE
		 * Capabilities: 4-PTKSA-RC 4-GTKSA-RC MFP-required (0x00cc)
BSS aa:bb:cc:dd:ee:02(on wlan1)
	freq: 2437
	signal: -62.00 dBm
	SSID: LegacyIoT
	RSN:	 * Version: 1
		 * Authentication suites: PSK
	WPS:	 * Version: 1.0
BSS aa:bb:cc:dd:ee:03(on wlan1)
	freq: 2412
	signal: -75.00 dBm
	SSID: GuestOpen
`
	aps := ParseLinuxIwScanOutput(sample)
	if len(aps) != 3 {
		t.Fatalf("expected 3 parsed APs, got %d", len(aps))
	}

	sum := BuildWifiAuditSummary("linux-iw", "wlan1", "2026-12-16T16:00:00Z", aps)
	if sum.Band5Count != 1 || sum.Band24Count != 2 {
		t.Fatalf("unexpected band counts: 5G=%d 2.4G=%d", sum.Band5Count, sum.Band24Count)
	}
	if sum.PmfProtectedCount != 1 {
		t.Fatalf("expected 1 PMF-protected AP, got %d", sum.PmfProtectedCount)
	}
	if sum.WeakSecurityCount != 2 {
		t.Fatalf("expected 2 high/critical APs (WPS + OPEN), got %d", sum.WeakSecurityCount)
	}

	md := FormatWifiAuditReportMarkdown(sum)
	if !strings.Contains(md, "LabNet-5G") || !strings.Contains(md, "WPA3-SAE") {
		t.Fatalf("unexpected markdown audit report: %s", md)
	}
}

func TestCyberdeck_BleValidationAndBluetoothctlParser_F50(t *testing.T) {
	if KnownBleUuidLabel("0000180f-0000-1000-8000-00805f9b34fb") != "Battery Service" {
		t.Fatal("expected Battery Service label for 180F UUID")
	}

	if _, err := ValidateBleGattWrite(BleGattWriteRequest{
		Address:      "AA:BB:CC:DD:EE:FF",
		CharUUID:     "FFE1",
		ValueHex:     "01 02",
		ConfirmWrite: false,
	}); err == nil {
		t.Fatal("expected unconfirmed BLE GATT write to fail")
	}
	b, err := ValidateBleGattWrite(BleGattWriteRequest{
		Address:      "AA:BB:CC:DD:EE:FF",
		CharUUID:     "FFE1",
		ValueHex:     "01 02 A0",
		ConfirmWrite: true,
	})
	if err != nil || len(b) != 3 {
		t.Fatalf("expected 3 valid BLE GATT bytes, err=%v len=%d", err, len(b))
	}

	devs := ParseBluetoothctlDevices("Device 11:22:33:44:55:66 Smart-Sensor-01\nDevice AA:BB:CC:DD:EE:00\n")
	if len(devs) != 2 || devs[0].Name != "Smart-Sensor-01" || devs[1].Name != "(Unnamed)" {
		t.Fatalf("unexpected bluetoothctl devices: %+v", devs)
	}
}

func TestCyberdeck_WifiDeauthValidation_F50(t *testing.T) {
	// Missing confirmation must be rejected.
	if _, err := ValidateWifiDeauthRequest(WifiDeauthRequest{
		BSSID:   "AA:BB:CC:DD:EE:FF",
		Channel: 6,
		Count:   10,
	}); err == nil {
		t.Fatal("expected unconfirmed deauth to fail")
	}

	// Invalid BSSID must be rejected.
	if _, err := ValidateWifiDeauthRequest(WifiDeauthRequest{
		BSSID:         "not-a-mac",
		Channel:       6,
		ConfirmDeauth: true,
	}); err == nil {
		t.Fatal("expected invalid BSSID to fail")
	}

	// Out-of-range channel must be rejected.
	if _, err := ValidateWifiDeauthRequest(WifiDeauthRequest{
		BSSID:         "AA:BB:CC:DD:EE:FF",
		Channel:       40,
		ConfirmDeauth: true,
	}); err == nil {
		t.Fatal("expected 5 GHz channel to be rejected for 2.4 GHz deauth")
	}

	// Count above the safety cap must be rejected.
	if _, err := ValidateWifiDeauthRequest(WifiDeauthRequest{
		BSSID:         "AA:BB:CC:DD:EE:FF",
		Channel:       6,
		Count:         MaxDeauthFrameCount + 1,
		ConfirmDeauth: true,
	}); err == nil {
		t.Fatal("expected count above safety cap to fail")
	}

	// Valid request: empty client normalizes to broadcast, defaults applied, MAC upper-cased.
	got, err := ValidateWifiDeauthRequest(WifiDeauthRequest{
		BSSID:         "aa-bb-cc-dd-ee-ff",
		Channel:       11,
		ConfirmDeauth: true,
	})
	if err != nil {
		t.Fatalf("expected valid deauth request, err=%v", err)
	}
	if got.BSSID != "AA:BB:CC:DD:EE:FF" {
		t.Fatalf("expected normalized upper-case BSSID, got %q", got.BSSID)
	}
	if !IsBroadcastMAC(got.ClientMAC) {
		t.Fatalf("expected empty client to default to broadcast, got %q", got.ClientMAC)
	}
	if got.Count != 1 {
		t.Fatalf("expected zero count to default to 1, got %d", got.Count)
	}
	if got.ReasonCode != DefaultDeauthReasonCode {
		t.Fatalf("expected default reason code %d, got %d", DefaultDeauthReasonCode, got.ReasonCode)
	}

	// Bare 12-hex client MAC is accepted and normalized.
	got2, err := ValidateWifiDeauthRequest(WifiDeauthRequest{
		BSSID:         "AABBCCDDEEFF",
		ClientMAC:     "112233445566",
		Channel:       1,
		Count:         64,
		ConfirmDeauth: true,
	})
	if err != nil {
		t.Fatalf("expected bare-hex MACs to be accepted, err=%v", err)
	}
	if got2.ClientMAC != "11:22:33:44:55:66" || IsBroadcastMAC(got2.ClientMAC) {
		t.Fatalf("unexpected normalized client MAC: %q", got2.ClientMAC)
	}
}
