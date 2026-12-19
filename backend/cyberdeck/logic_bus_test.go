package cyberdeck

import (
	"context"
	"strings"
	"testing"

	"doubleagent/backend/core"
)

func TestCyberdeck_PicoLogicBusAndHidWorkflow_F50(t *testing.T) {
	mgr := NewManager(EventCallbacks{})
	if _, err := mgr.ConnectSimulator("pico"); err != nil {
		t.Fatalf("ConnectSimulator pico: %v", err)
	}
	defer func() { _ = mgr.Disconnect() }()

	ctx := context.Background()

	// 1. Multi-channel Logic Capture on simulated Pi Pico
	cap, err := mgr.RunLogicCapture(ctx, core.LogicCaptureRequest{
		Channels:       8,
		SampleRateHz:   1000000,
		SampleCount:    1024,
		TriggerChannel: 0,
		TriggerEdge:    "falling",
	})
	if err != nil {
		t.Fatalf("RunLogicCapture: %v", err)
	}
	if cap.ChannelCount != 8 || len(cap.Samples) != 1024 || len(cap.DecodedFrames) == 0 {
		t.Fatalf("unexpected logic capture result: ch=%d samples=%d decoded=%d", cap.ChannelCount, len(cap.Samples), len(cap.DecodedFrames))
	}

	// 2. I2C Bus Scanner
	scan, err := mgr.RunBusI2CScan(ctx)
	if err != nil {
		t.Fatalf("RunBusI2CScan: %v", err)
	}
	if len(scan.Devices) < 3 {
		t.Fatalf("expected simulated I2C devices, got %+v", scan.Devices)
	}

	// 3. SPI Flash JEDEC ID transfer
	spiRes, err := mgr.RunBusSpiTransfer(ctx, core.BusSpiTransferRequest{TxHex: "9F 00 00 00"})
	if err != nil {
		t.Fatalf("RunBusSpiTransfer: %v", err)
	}
	if !strings.Contains(spiRes.RxHex, "EF 40 16") {
		t.Fatalf("expected Winbond JEDEC ID in RX, got %q", spiRes.RxHex)
	}

	// 4. GPIO + PWM
	gpio, err := mgr.SetGpioPin(ctx, 25, "output", 1)
	if err != nil || gpio.Value != 1 {
		t.Fatalf("SetGpioPin failed: %v %+v", err, gpio)
	}
	if err := mgr.SetPwmOutput(ctx, core.PwmConfig{Pin: 14, FreqHz: 50, DutyPct: 8}); err != nil {
		t.Fatalf("SetPwmOutput failed: %v", err)
	}

	// 5. USB-HID Macro: armed succeeds on Pico, fails on ESP32 (no native HID)
	if err := mgr.ExecuteHidMacro(ctx, core.HidMacroRequest{
		Name:         "Lab Ping",
		Script:       "STRING id\nENTER",
		ConfirmArmed: true,
	}); err != nil {
		t.Fatalf("ExecuteHidMacro on Pico failed: %v", err)
	}

	if _, err := mgr.ConnectSimulator("esp32"); err != nil {
		t.Fatalf("ConnectSimulator esp32: %v", err)
	}
	if err := mgr.ExecuteHidMacro(ctx, core.HidMacroRequest{
		Name:         "Lab Ping",
		Script:       "STRING id\nENTER",
		ConfirmArmed: true,
	}); err == nil {
		t.Fatal("expected ExecuteHidMacro to fail on ESP32 without native USB-HID")
	}
}

func TestF50OneWireScanSimulator(t *testing.T) {
	mgr := NewManager(EventCallbacks{})
	if _, err := mgr.ConnectSimulator("pico"); err != nil {
		t.Fatalf("ConnectSimulator: %v", err)
	}
	res, err := mgr.RunBusOneWireScan(context.Background())
	if err != nil {
		t.Fatalf("RunBusOneWireScan: %v", err)
	}
	if res.Pin != 14 || len(res.Devices) != 2 {
		t.Fatalf("unexpected scan result: %+v", res)
	}
	for _, d := range res.Devices {
		if !d.CrcOK {
			t.Fatalf("simulated ROM %s has a bad CRC", d.RomHex)
		}
	}
	if res.Devices[0].FamilyCode != 0x02 || res.Devices[1].KnownDevice != "DS18B20 temperature sensor" {
		t.Fatalf("unexpected devices: %+v", res.Devices)
	}
}
