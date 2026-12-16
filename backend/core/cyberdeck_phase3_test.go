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
