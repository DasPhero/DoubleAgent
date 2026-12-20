package cyberdeck

import (
	"context"
	"testing"

	"doubleagent/backend/core"
)

func TestCyberdeck_WirelessBleAndZigbeeWorkflow_F50(t *testing.T) {
	mgr := NewManager(EventCallbacks{})
	if _, err := mgr.ConnectSimulator("esp32c6"); err != nil {
		t.Fatalf("ConnectSimulator esp32c6: %v", err)
	}
	defer func() { _ = mgr.Disconnect() }()

	ctx := context.Background()

	// 1. Wi-Fi posture survey
	wifiSum, err := mgr.ScanDeckWifi(ctx)
	if err != nil || wifiSum.TotalAPs < 2 {
		t.Fatalf("ScanDeckWifi failed: err=%v sum=%+v", err, wifiSum)
	}

	// 2. BLE scan + GATT inspect + confirmed write
	bleDevs, err := mgr.ScanDeckBle(ctx, 5)
	if err != nil || len(bleDevs) == 0 {
		t.Fatalf("ScanDeckBle failed: err=%v devs=%+v", err, bleDevs)
	}
	chars, err := mgr.InspectDeckBleGatt(ctx, bleDevs[0].Address)
	if err != nil || len(chars) < 2 {
		t.Fatalf("InspectDeckBleGatt failed: err=%v chars=%+v", err, chars)
	}
	if err := mgr.WriteDeckBleGatt(ctx, core.BleGattWriteRequest{
		Address:      bleDevs[0].Address,
		ServiceUUID:  "FFE0",
		CharUUID:     "FFE1",
		ValueHex:     "01 02",
		ConfirmWrite: true,
	}); err != nil {
		t.Fatalf("WriteDeckBleGatt failed: %v", err)
	}

	// 3. Active Wi-Fi deauth (F-50 Phase 6): rejected without confirmation, accepted when authorized.
	if _, err := mgr.DeauthDeckWifi(ctx, core.WifiDeauthRequest{
		BSSID:   wifiSum.AccessPoints[0].BSSID,
		Channel: 6,
		Count:   8,
	}); err == nil {
		t.Fatal("expected unconfirmed Wi-Fi deauth to be rejected")
	}
	deauth, err := mgr.DeauthDeckWifi(ctx, core.WifiDeauthRequest{
		BSSID:         wifiSum.AccessPoints[0].BSSID,
		Channel:       6,
		Count:         8,
		ConfirmDeauth: true,
	})
	if err != nil || deauth.FramesSent != 8 || !deauth.Broadcast {
		t.Fatalf("DeauthDeckWifi failed: err=%v result=%+v", err, deauth)
	}

	// 4. IEEE 802.15.4 Zigbee/Thread scan (succeeds on ESP32-C6, rejected on ESP32 Classic)
	zb, err := mgr.ScanDeckZigbee(ctx)
	if err != nil || len(zb.Channels) != 16 || zb.TotalBeacons == 0 {
		t.Fatalf("ScanDeckZigbee failed on ESP32-C6: err=%v zb=%+v", err, zb)
	}

	if _, err := mgr.ConnectSimulator("esp32"); err != nil {
		t.Fatalf("ConnectSimulator esp32: %v", err)
	}
	if _, err := mgr.ScanDeckZigbee(ctx); err == nil {
		t.Fatal("expected ScanDeckZigbee to reject ESP32 classic without 802.15.4 radio")
	}
}
