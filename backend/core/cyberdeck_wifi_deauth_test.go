package core

import "testing"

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
