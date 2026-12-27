package serial

import (
	"context"
	"testing"
	"time"

	"doubleagent/backend/core"
)

func TestSerial_ConfigValidation_F23(t *testing.T) {
	// Valid default config
	def := core.DefaultSerialConfig()
	if err := core.ValidateSerialConfig(def); err != nil {
		t.Errorf("default config should be valid, got: %v", err)
	}

	// Empty port
	bad := def
	bad.Port = ""
	if err := core.ValidateSerialConfig(bad); err == nil {
		t.Errorf("expected error for empty port")
	}

	// Zero baud rate
	bad = def
	bad.BaudRate = 0
	if err := core.ValidateSerialConfig(bad); err == nil {
		t.Errorf("expected error for zero baud rate")
	}

	// Invalid data bits
	bad = def
	bad.DataBits = 4
	if err := core.ValidateSerialConfig(bad); err == nil {
		t.Errorf("expected error for data bits 4")
	}

	bad.DataBits = 9
	if err := core.ValidateSerialConfig(bad); err == nil {
		t.Errorf("expected error for data bits 9")
	}

	// Invalid parity
	bad = def
	bad.Parity = "invalid"
	if err := core.ValidateSerialConfig(bad); err == nil {
		t.Errorf("expected error for invalid parity")
	}

	// Invalid stop bits
	bad = def
	bad.StopBits = "3"
	if err := core.ValidateSerialConfig(bad); err == nil {
		t.Errorf("expected error for invalid stop bits")
	}

	// Invalid flow control
	bad = def
	bad.FlowControl = "invalid"
	if err := core.ValidateSerialConfig(bad); err == nil {
		t.Errorf("expected error for invalid flow control")
	}
}

func TestSerial_ListPorts_F23(t *testing.T) {
	ports, err := ListPorts()
	if err != nil {
		t.Fatalf("ListPorts returned error: %v", err)
	}
	// On many dev machines there may or may not be active hardware COM ports.
	// The function should return a slice without error.
	t.Logf("Detected %d COM ports: %+v", len(ports), ports)
}

func TestSerial_OpenInvalidPort_F23(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()

	cfg := core.DefaultSerialConfig()
	cfg.Port = "COM999" // Non-existent port

	_, err := Open(ctx, cfg)
	if err == nil {
		t.Errorf("expected error when opening non-existent port COM999, got nil")
	}
}

func TestSerial_AutoDetect_F23(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()

	// Probing non-existent port should return gracefully without crashing
	res, err := AutoDetect(ctx, "COM999")
	if err != nil {
		t.Fatalf("AutoDetect COM999 returned unexpected error: %v", err)
	}
	if res.Port != "COM999" {
		t.Errorf("expected port COM999, got %s", res.Port)
	}
	if res.BaudRate != 115200 {
		t.Errorf("expected default baud 115200, got %d", res.BaudRate)
	}

	// Probing empty port (auto-detects from detected ports or defaults)
	resEmpty, err := AutoDetect(ctx, "")
	if err != nil {
		t.Fatalf("AutoDetect empty returned error: %v", err)
	}
	t.Logf("AutoDetect result: %+v", resEmpty)
}

func TestSerial_HardwareIdentification_F23(t *testing.T) {
	testCases := []struct {
		hwID         string
		expectedChip string
		expectedType string
	}{
		{"USB\\VID_303A&PID_1001&REV_0102", "ESP32-S3/C3 (USB JTAG / Serial CDC)", "Microcontroller"},
		{"USB\\VID_303A&PID_4001", "ESP32-C6 (USB JTAG / Serial CDC)", "Microcontroller"},
		{"USB\\VID_1A86&PID_7523", "WCH CH340 USB-to-Serial", "USB-UART Adapter"},
		{"USB\\VID_1A86&PID_55D3", "WCH CH343 High-Speed USB-Serial", "USB-UART Adapter"},
		{"USB\\VID_1A86&PID_55D4", "WCH CH347 High-Speed USB UART/SPI/I2C/JTAG", "Multi-Protocol Bridge"},
		{"USB\\VID_10C4&PID_EA60", "Silicon Labs CP2102/CP2104 USB-to-UART Bridge", "USB-UART Adapter"},
		{"USB\\VID_0403&PID_6001", "FTDI FT232R USB-to-UART", "USB-UART Adapter"},
		{"USB\\VID_0403&PID_6014", "FTDI FT232H Single High-Speed USB UART/SPI/I2C (MPSSE)", "Multi-Protocol Bridge"},
		{"USB\\VID_2341&PID_0043", "Arduino Uno (CDC-ACM)", "Microcontroller"},
		{"USB\\VID_2E8A&PID_0003", "Raspberry Pi Pico (RP2040 CDC)", "Microcontroller"},
		{"USB\\VID_2E8A&PID_000F", "Raspberry Pi Pico 2 (RP2350 CDC)", "Microcontroller"},
		{"USB\\VID_0BDA&PID_2838", "RTL-SDR (RTL2832U)", "SDR Receiver"},
		{"USB\\VID_0E8D&PID_7610", "ALFA AWUS036ACHM (MediaTek MT7610U)", "Wi-Fi Adapter"},
		{"USB\\VID_0483&PID_5740", "STM32 Virtual COM Port", "Microcontroller"},
		{"UNKNOWN_DEVICE_ID", "", "Serial Device"},
	}

	for _, tc := range testCases {
		chip, devType, _ := identifyDeviceByHardwareID(tc.hwID)
		if chip != tc.expectedChip {
			t.Errorf("for hwID %s: expected chip %q, got %q", tc.hwID, tc.expectedChip, chip)
		}
		if devType != tc.expectedType {
			t.Errorf("for hwID %s: expected type %q, got %q", tc.hwID, tc.expectedType, devType)
		}
	}

	// Test stripInfPrefix
	infTest := "@oem179.inf,%ch343ser.devicedesc%;USB-Enhanced-SERIAL CH343"
	stripped := stripInfPrefix(infTest)
	if stripped != "USB-Enhanced-SERIAL CH343" {
		t.Errorf("expected 'USB-Enhanced-SERIAL CH343', got %q", stripped)
	}

	normal := "Silicon Labs CP210x"
	if stripInfPrefix(normal) != normal {
		t.Errorf("expected unchaged string for normal name, got %q", stripInfPrefix(normal))
	}
}

func TestSerial_AssembleWindowsPortsExcludesOfflineHistory_F23_F50(t *testing.T) {
	historicalMeta := map[string][]winDevMeta{
		"COM1": {{friendlyName: "Communications Port (COM1)", isUSB: false}},
		"COM2": {{friendlyName: "USB-SERIAL CH340 (COM2)", hardwareID: `USB\VID_1A86&PID_7523`, isUSB: true}},
		"COM4": {{friendlyName: "Standard Serial over Bluetooth link (COM4)", isUSB: false}},
		"COM5": {{friendlyName: "CP2102 USB to UART (COM5)", hardwareID: `USB\VID_10C4&PID_EA60`, isUSB: true}},
		"COM7": {{friendlyName: "Old FTDI Adapter (COM7)", hardwareID: `USB\VID_0403&PID_6001`, isUSB: true}},
		"COM10": {
			{friendlyName: "Stale Generic COM10", isUSB: false},
			{friendlyName: "USB Serial Device (COM10)", hardwareID: `USB\VID_303A&PID_4001`, isUSB: true},
		},
	}

	// 1. When SERIALCOMM succeeded and is empty, historical Enum entries must not appear as ghost ports.
	empty := assembleWindowsPorts(map[string]string{}, true, historicalMeta, func(string) bool {
		t.Fatal("probeConnected must not be called when SERIALCOMM succeeded")
		return false
	})
	if len(empty) != 0 {
		t.Fatalf("expected 0 ports when SERIALCOMM is empty, got %+v", empty)
	}

	// 2. Only active SERIALCOMM entries appear; USB sorts before non-USB; numeric port order holds; offline COM7 omitted.
	active := map[string]string{
		"COM1":  `\Device\Serial0`,
		"COM10": `\Device\USBSER000`,
		"COM2":  `\Device\VCP0`,
		"COM4":  `\Device\BthModem0`,
	}
	got := assembleWindowsPorts(active, true, historicalMeta, nil)
	if len(got) != 4 {
		t.Fatalf("expected 4 active ports, got %d: %+v", len(got), got)
	}
	wantOrder := []string{"COM2", "COM10", "COM1", "COM4"}
	for i, want := range wantOrder {
		if got[i].Port != want {
			t.Fatalf("index %d: expected %s, got %s (full: %+v)", i, want, got[i].Port, got)
		}
		if !got[i].IsConnected {
			t.Fatalf("expected %s to have IsConnected=true", got[i].Port)
		}
	}
	if !got[0].IsUSB || !got[1].IsUSB {
		t.Fatalf("expected COM2 and COM10 to be marked IsUSB=true, got %+v", got[:2])
	}
	if got[1].Description != "ESP32-C6 (USB JTAG / Serial CDC)" {
		t.Fatalf("expected COM10 metadata to pick ESP32-C6 USB entry, got %q", got[1].Description)
	}
	if got[3].DeviceType != "Bluetooth Serial" || got[3].IsUSB {
		t.Fatalf("expected COM4 to be classified as non-USB Bluetooth Serial, got %+v", got[3])
	}

	// 3. Fallback when SERIALCOMM could not be read: include only ports confirmed by probeConnected.
	fallback := assembleWindowsPorts(nil, false, historicalMeta, func(port string) bool {
		return port == "COM5"
	})
	if len(fallback) != 1 || fallback[0].Port != "COM5" || !fallback[0].IsConnected {
		t.Fatalf("expected only probed COM5 in fallback mode, got %+v", fallback)
	}
}

func TestSerial_LineEndingTranslationAndLocalEcho_F23(t *testing.T) {
	// Line ending translation (including paste cases without doubling \r\n)
	cases := []struct {
		name string
		in   string
		le   string
		want string
	}{
		{"crlf single CR", "AT\r", "crlf", "AT\r\n"},
		{"default empty uses crlf", "AT\r", "", "AT\r\n"},
		{"crlf unix paste", "AT\nATI\n", "crlf", "AT\r\nATI\r\n"},
		{"crlf windows paste no double", "AT\r\nATI\r\n", "crlf", "AT\r\nATI\r\n"},
		{"crlf double blank line", "a\r\n\r\nb", "crlf", "a\r\n\r\nb"},
		{"lf mixed paste", "a\r\nb\nc\r", "lf", "a\nb\nc\n"},
		{"cr mixed paste", "a\r\nb\nc\r", "cr", "a\rb\rc\r"},
		{"none keeps verbatim", "a\r\nb\nc\r", "none", "a\r\nb\nc\r"},
		{"control and ansi unchanged", "\x1b[A\x03test", "crlf", "\x1b[A\x03test"},
	}
	for _, tc := range cases {
		if got := core.TranslateSerialLineEndings(tc.in, tc.le); got != tc.want {
			t.Errorf("%s: TranslateSerialLineEndings(%q, %q) = %q, want %q", tc.name, tc.in, tc.le, got, tc.want)
		}
	}

	// Local echo formatting
	echoCases := []struct {
		in   string
		want string
	}{
		{"AT\r", "AT\r\n"},
		{"AT\n", "AT\r\n"},
		{"AT\r\nATI\r\n", "AT\r\nATI\r\n"},
		{"a\x7f\b", "a\b \b\b \b"},
		{"\x03", "^C\r\n"},
		{"a\x1b[Ab\x1bOPc", "abc"},
		{"hällo\r", "hällo\r\n"},
	}
	for _, tc := range echoCases {
		if got := core.FormatSerialLocalEcho(tc.in); got != tc.want {
			t.Errorf("FormatSerialLocalEcho(%q) = %q, want %q", tc.in, got, tc.want)
		}
	}

	// Validation rejects invalid LineEnding
	bad := core.DefaultSerialConfig()
	bad.LineEnding = "bogus"
	if err := core.ValidateSerialConfig(bad); err == nil {
		t.Fatal("expected ValidateSerialConfig to reject invalid line ending")
	}
}

