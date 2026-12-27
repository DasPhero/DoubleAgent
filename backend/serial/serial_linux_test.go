//go:build linux
// +build linux

package serial

import (
	"os"
	"path/filepath"
	"testing"

	"golang.org/x/sys/unix"

	"doubleagent/backend/core"
)

func TestBuildLinuxTermios_F23_F50(t *testing.T) {
	base := &unix.Termios{}
	cfg := core.SerialConfig{
		Port:        "/dev/ttyUSB0",
		BaudRate:    115200,
		DataBits:    8,
		Parity:      core.ParityEven,
		StopBits:    core.StopBits2,
		FlowControl: core.FlowHardware,
	}

	got, err := buildLinuxTermios(base, cfg)
	if err != nil {
		t.Fatalf("buildLinuxTermios returned error: %v", err)
	}
	if got.Ispeed != unix.B115200 || got.Ospeed != unix.B115200 {
		t.Fatalf("expected 115200 speed, got in=%d out=%d", got.Ispeed, got.Ospeed)
	}
	if got.Cflag&unix.CS8 != unix.CS8 {
		t.Errorf("expected CS8 flag")
	}
	if got.Cflag&unix.PARENB == 0 || got.Cflag&unix.PARODD != 0 {
		t.Errorf("expected even parity (PARENB set, PARODD clear)")
	}
	if got.Cflag&unix.CSTOPB == 0 {
		t.Errorf("expected 2 stop bits (CSTOPB set)")
	}
	if got.Cflag&unix.CRTSCTS == 0 {
		t.Errorf("expected hardware flow control (CRTSCTS set)")
	}
	if got.Cc[unix.VTIME] != 1 {
		t.Errorf("expected VTIME=1 for non-blocking close safety, got %d", got.Cc[unix.VTIME])
	}

	badCfg := cfg
	badCfg.BaudRate = 12345
	if _, err := buildLinuxTermios(base, badCfg); err == nil {
		t.Errorf("expected error for unsupported baud rate 12345")
	}
}

func TestIsLinuxSerialPortPresent_FiltersGhostTtyS_F23_F50(t *testing.T) {
	sysRoot := t.TempDir()

	// Real UART: ttyS0 has device dir and type != 0
	s0 := filepath.Join(sysRoot, "ttyS0")
	if err := os.MkdirAll(filepath.Join(s0, "device"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(s0, "type"), []byte("4\n"), 0o644); err != nil {
		t.Fatal(err)
	}

	// Unpopulated serial8250 slot: ttyS1 has device dir and type == 0 (PORT_UNKNOWN)
	s1 := filepath.Join(sysRoot, "ttyS1")
	if err := os.MkdirAll(filepath.Join(s1, "device"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(s1, "type"), []byte("0\n"), 0o644); err != nil {
		t.Fatal(err)
	}

	// Missing device directory: ttyS2
	if err := os.MkdirAll(filepath.Join(sysRoot, "ttyS2"), 0o755); err != nil {
		t.Fatal(err)
	}

	// Hardware UART without type file: ttyAMA0
	if err := os.MkdirAll(filepath.Join(sysRoot, "ttyAMA0", "device"), 0o755); err != nil {
		t.Fatal(err)
	}

	if !isLinuxSerialPortPresent(sysRoot, "ttyS0", false) {
		t.Errorf("expected ttyS0 (type=4) to be reported present")
	}
	if isLinuxSerialPortPresent(sysRoot, "ttyS1", false) {
		t.Errorf("expected ttyS1 (type=0 PORT_UNKNOWN) to be filtered out")
	}
	if isLinuxSerialPortPresent(sysRoot, "ttyS2", false) {
		t.Errorf("expected ttyS2 (missing device) to be filtered out")
	}
	if !isLinuxSerialPortPresent(sysRoot, "ttyAMA0", false) {
		t.Errorf("expected ttyAMA0 (device present, no type file) to be reported present")
	}
	if !isLinuxSerialPortPresent(sysRoot, "ttyUSB0", true) {
		t.Errorf("expected USB ttyUSB0 to always be reported present")
	}
}
