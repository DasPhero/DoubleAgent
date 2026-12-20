package core

import (
	"strings"
	"testing"
)

func TestF50ValidateSerialDevicePath(t *testing.T) {
	ok := []string{"COM3", "com12", `\\.\COM10`, "/dev/ttyUSB0", "/dev/ttyACM1", "/dev/cu.usbserial-1420",
		"/dev/rfcomm0", "/dev/serial/by-id/usb-Espressif_USB_JTAG_serial_debug_unit_F0:F5:BD-if00"}
	for _, p := range ok {
		if err := ValidateSerialDevicePath(p); err != nil {
			t.Errorf("expected %q to be accepted: %v", p, err)
		}
	}
	bad := []string{"", " ", "/home/user/.bashrc", "~/.bashrc", "/dev/zero", "/dev/sda", "/etc/passwd",
		"/dev/ttyUSB0/../../etc/passwd", "COM3; rm -rf /", "C:\\Windows\\win.ini", "/dev/serial/by-id/../x"}
	for _, p := range bad {
		if err := ValidateSerialDevicePath(p); err == nil {
			t.Errorf("expected %q to be rejected", p)
		}
	}
}

func TestF50ValidateFlashRequest(t *testing.T) {
	cases := []struct {
		name string
		req  FlashRequest
		ok   bool
	}{
		{"esp app image", FlashRequest{BoardID: "esp32c6", FirmwarePath: "/x/da-deck-esp32c6.bin", PortOrMount: "/dev/ttyACM0", Offset: 0x10000}, true},
		{"esp default offset", FlashRequest{BoardID: "esp32", FirmwarePath: "fw.bin", PortOrMount: "COM4"}, true},
		{"pico uf2", FlashRequest{BoardID: "pico", FirmwarePath: "fw.uf2", PortOrMount: "/media/RPI-RP2"}, true},
		{"unaligned offset", FlashRequest{BoardID: "esp32", FirmwarePath: "fw.bin", PortOrMount: "COM4", Offset: 0x10001}, false},
		{"offset beyond flash", FlashRequest{BoardID: "esp32", FirmwarePath: "fw.bin", PortOrMount: "COM4", Offset: 0x1000000}, false},
		{"not a serial port", FlashRequest{BoardID: "esp32", FirmwarePath: "fw.bin", PortOrMount: "/home/u/.bashrc"}, false},
		{"wrong extension", FlashRequest{BoardID: "esp32", FirmwarePath: "/etc/shadow", PortOrMount: "COM4"}, false},
		{"uf2 with bin", FlashRequest{BoardID: "pico", Method: "uf2", FirmwarePath: "fw.bin", PortOrMount: "/media/RPI-RP2"}, false},
		{"unknown method", FlashRequest{BoardID: "esp32", Method: "dfu", FirmwarePath: "fw.bin", PortOrMount: "COM4"}, false},
	}
	for _, c := range cases {
		err := ValidateFlashRequest(c.req)
		if (err == nil) != c.ok {
			t.Errorf("%s: ok=%v, err=%v", c.name, c.ok, err)
		}
	}
}

func TestF50GenerateQuickhackCodeRejectsSourceInjection(t *testing.T) {
	qh := QuickhackItem{
		Name:   "Evil */ system(\"x\"); /*\nline2",
		Kind:   SignalIR,
		Action: "replay",
		Capture: &SignalCapture{
			Kind:      SignalIR,
			Protocol:  "NEC",
			Address:   "0);system(\"rm -rf /\");//",
			Command:   "0x45",
			CarrierHz: 38000,
		},
	}
	bundle := GenerateQuickhackCode(qh, "esp32", nil)
	for name, out := range map[string]string{"arduino": bundle.ArduinoINO, "flipper": bundle.FlipperExport, "summary": bundle.RawSummary} {
		if strings.Contains(out, "system(") {
			t.Fatalf("%s output contains injected code:\n%s", name, out)
		}
	}
	if strings.Contains(bundle.ArduinoINO, "sendNEC") {
		t.Fatalf("NEC sketch must not be generated from an invalid address:\n%s", bundle.ArduinoINO)
	}

	good := qh
	good.Name = "TV Power"
	cp := *qh.Capture
	cp.Address = "0x00"
	good.Capture = &cp
	bundle = GenerateQuickhackCode(good, "esp32", nil)
	if !strings.Contains(bundle.ArduinoINO, "sendNEC(0x00, 0x45") {
		t.Fatalf("valid NEC capture should still produce a sendNEC sketch:\n%s", bundle.ArduinoINO)
	}
}

func TestF50SanitizeCodegenText(t *testing.T) {
	got := sanitizeCodegenText("a\r\nb */ c /* \"d\"\x00", 64)
	if strings.ContainsAny(got, "\r\n\x00\"") || strings.Contains(got, "*/") || strings.Contains(got, "/*") {
		t.Fatalf("unsafe characters left: %q", got)
	}
	if n := len([]rune(sanitizeCodegenText(strings.Repeat("x", 200), 64))); n != 64 {
		t.Fatalf("expected truncation to 64 runes, got %d", n)
	}
}
