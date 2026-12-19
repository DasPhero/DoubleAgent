package core

import (
	"testing"
)

func TestCyberdeck_LogicDecodersUARTI2CSPI_F50(t *testing.T) {
	demo := SynthesizeDemoLogicCapture(1000000, 1024)
	if demo.ChannelCount != 8 || len(demo.Samples) != 1024 {
		t.Fatalf("unexpected demo capture shape: ch=%d len=%d", demo.ChannelCount, len(demo.Samples))
	}

	// Verify UART decoded 'D' (0x44) and 'A' (0x41)
	uart := DecodeLogicUART(demo.Samples, demo.SampleRateHz, 0, 115200)
	if len(uart) != 2 || uart[0].HexValue != "0x44" || uart[1].HexValue != "0x41" {
		t.Fatalf("expected UART frames 0x44, 0x41; got %+v", uart)
	}

	// Verify I2C decoded START, 0x3C W ACK, 0xAE ACK, STOP
	i2c := DecodeLogicI2C(demo.Samples, 1, 2)
	if len(i2c) < 4 {
		t.Fatalf("expected >=4 I2C events, got %+v", i2c)
	}
	if i2c[0].Kind != "start" || i2c[1].HexValue != "0x3C" || i2c[2].HexValue != "0xAE" || i2c[3].Kind != "stop" {
		t.Fatalf("unexpected I2C decode sequence: %+v", i2c)
	}

	// Verify SPI decoded 0x9F and 0xEF
	spi := DecodeLogicSPI(demo.Samples, 3, 4, 5)
	if len(spi) != 2 || spi[0].HexValue != "0x9F" || spi[1].HexValue != "0xEF" {
		t.Fatalf("expected SPI frames 0x9F, 0xEF; got %+v", spi)
	}
}

func TestCyberdeck_LogicAndHidValidation_F50(t *testing.T) {
	norm, err := NormalizeLogicCaptureRequest(LogicCaptureRequest{
		Channels:       8,
		SampleRateHz:   1000000,
		SampleCount:    1024,
		TriggerChannel: 0,
		TriggerEdge:    "falling",
	})
	if err != nil || norm.TriggerChannel != 0 {
		t.Fatalf("valid logic request failed: %v %+v", err, norm)
	}
	if _, err := NormalizeLogicCaptureRequest(LogicCaptureRequest{
		Channels:       8,
		SampleRateHz:   1000000,
		TriggerChannel: 12,
		TriggerEdge:    "rising",
	}); err == nil {
		t.Fatal("expected out-of-range trigger channel error")
	}

	// HID macro MUST reject unarmed execution
	if err := ValidateHidMacro(HidMacroRequest{
		Name:         "Test Macro",
		Script:       "STRING hello\nENTER",
		ConfirmArmed: false,
	}); err == nil {
		t.Fatal("expected unarmed HID macro to be rejected")
	}
	if err := ValidateHidMacro(HidMacroRequest{
		Name:         "Test Macro",
		Script:       "STRING hello\nENTER",
		ConfirmArmed: true,
	}); err != nil {
		t.Fatalf("expected armed HID macro to pass, got %v", err)
	}

	if KnownI2CAddressLabel(0x24) != "PN532 NFC Transceiver" {
		t.Errorf("expected PN532 label for 0x24, got %q", KnownI2CAddressLabel(0x24))
	}
}

func TestCyberdeck_LogicFingerprintCropAndChannelToTxExtract_F50(t *testing.T) {
	demo := SynthesizeDemoLogicCapture(1000000, 1024)
	fps := AnalyzeLogicChannels(demo)
	if len(fps) != 8 {
		t.Fatalf("expected 8 channel fingerprints, got %d", len(fps))
	}
	if fps[0].LikelyType != "UART_CANDIDATE" {
		t.Fatalf("expected CH0 UART_CANDIDATE, got %+v", fps[0])
	}
	if fps[6].LikelyType != "CLOCK_OR_PWM" {
		t.Fatalf("expected CH6 CLOCK_OR_PWM, got %+v", fps[6])
	}

	// Test Logic Crop
	cropped, err := CropLogicCapture(demo, 40, 240)
	if err != nil || len(cropped.Samples) != 201 {
		t.Fatalf("CropLogicCapture failed: err=%v len=%d", err, len(cropped.Samples))
	}

	// Test direct-wire 38 kHz modulated NEC IR LED extraction with demodulate38kHz = true
	// Sample rate = 1 MHz (1 us/sample); synthesize modulated NEC (0x00 / 0x45) on CH1
	nec := EncodeNECPulseTimings(0x00, 0x45)
	samples := make([]uint16, 0, 80000)
	// Leading 200 us idle LOW
	for i := 0; i < 200; i++ {
		samples = append(samples, 0)
	}
	for _, us := range nec {
		if us > 0 {
			// Modulate at ~38.46 kHz (13 us HIGH, 13 us LOW)
			for t := 0; t < us; t++ {
				if (t % 26) < 13 {
					samples = append(samples, 1<<1)
				} else {
					samples = append(samples, 0)
				}
			}
		} else {
			for t := 0; t < -us; t++ {
				samples = append(samples, 0)
			}
		}
	}

	wiredCap := LogicCaptureResult{
		BoardID:      "pico",
		SampleRateHz: 1000000,
		ChannelCount: 8,
		Samples:      samples,
	}
	extracted, err := ExtractLogicChannelToPulseCapture(wiredCap, 1, 0, len(samples)-1, SignalIR, true, "Wired IR Tap")
	if err != nil {
		t.Fatalf("ExtractLogicChannelToPulseCapture failed: %v", err)
	}
	if extracted.Protocol != "NEC" || extracted.Address != "0x00" || extracted.Command != "0x45" {
		t.Fatalf("expected extracted wired IR tap to auto-decode as NEC 0x00/0x45, got %+v", extracted)
	}
}

func TestF50OneWireROMDecodeAndCRC(t *testing.T) {
	// Maxim Application Note 27 worked example: family 0x02, serial 0x00000001B81C, CRC 0xA2.
	dev, err := DecodeOneWireROM("02 1C B8 01 00 00 00 A2")
	if err != nil {
		t.Fatal(err)
	}
	if !dev.CrcOK || dev.FamilyCode != 0x02 || dev.SerialHex != "00000001B81C" {
		t.Fatalf("unexpected decode: %+v", dev)
	}
	if bad, _ := DecodeOneWireROM("021CB801000000A3"); bad.CrcOK {
		t.Fatal("a wrong CRC byte must be flagged")
	}
	if _, err := DecodeOneWireROM("021CB8"); err == nil {
		t.Fatal("short ROM must be rejected")
	}
	if OneWireCRC8([]byte{0x02, 0x1C, 0xB8, 0x01, 0x00, 0x00, 0x00}) != 0xA2 {
		t.Fatal("CRC-8 mismatch with AN27")
	}
}
