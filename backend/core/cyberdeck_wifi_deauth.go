package core

import (
	"encoding/hex"
	"errors"
	"fmt"
	"net"
	"strings"
)

// Active 802.11 Wi-Fi deauthentication (Pwnagotchi-style, confirmation-gated) — F-50 Phase 6.
//
// DoubleAgent is explicitly a dual-use security-research tool; this is an active/offensive
// capability gated by an explicit ConfirmDeauth flag validated in Go, mirroring the other
// destructive deck operations (T5577 / NDEF / MIFARE Block 0 / BLE GATT write / USB-HID macro).
// Note that 802.11w PMF (Protected Management Frames) renders deauth ineffective — the Wi-Fi
// posture audit (cyberdeck_wireless.go) already surfaces which APs enforce PMF.

// BroadcastMAC is the layer-2 broadcast address used to deauthenticate every client of an AP.
const BroadcastMAC = "FF:FF:FF:FF:FF:FF"

// MaxDeauthFrameCount caps a single deauth burst to a sane upper bound validated in Go.
const MaxDeauthFrameCount = 1024

// DefaultDeauthReasonCode is 802.11 reason 7 ("Class 3 frame received from nonassociated STA").
const DefaultDeauthReasonCode = 7

// WifiDeauthRequest requests active 802.11 deauthentication frame transmission against an
// authorized target AP via a connected ESP32 / ESP32-C6 / ESP8266 deck (F-50 Phase 6).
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
