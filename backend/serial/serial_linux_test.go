//go:build linux
// +build linux

package serial

import (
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
