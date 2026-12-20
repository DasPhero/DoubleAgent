package wireless

import (
	"context"
	"errors"
	"fmt"
	"os/exec"
	"path/filepath"
	"regexp"
	"runtime"
	"sort"
	"strings"
	"time"

	"doubleagent/backend/core"
)

var safeIfaceRe = regexp.MustCompile(`^[a-zA-Z0-9_.-]{1,32}$`)

// DetectHostTools discovers Linux wireless interfaces (e.g., ALFA AWUS036ACHM / MT7610U) and Bluetooth HCI adapters.
// Works locally on Linux and transparently on a Linux VM or Raspberry Pi via F-49 Remote Daemon (F-50).
func DetectHostTools() core.WirelessHostStatus {
	st := core.WirelessHostStatus{
		LinuxHost:          runtime.GOOS == "linux",
		WirelessInterfaces: []string{},
		BluetoothAdapters:  []string{},
	}

	if _, err := exec.LookPath("iw"); err == nil {
		st.IwFound = true
	}
	if _, err := exec.LookPath("bluetoothctl"); err == nil {
		st.BluetoothctlFound = true
	}

	if runtime.GOOS == "linux" {
		if matches, err := filepath.Glob("/sys/class/net/*/wireless"); err == nil {
			for _, m := range matches {
				iface := filepath.Base(filepath.Dir(m))
				if iface != "" {
					st.WirelessInterfaces = append(st.WirelessInterfaces, iface)
				}
			}
			sort.Strings(st.WirelessInterfaces)
		}
		if matches, err := filepath.Glob("/sys/class/bluetooth/hci*"); err == nil {
			for _, m := range matches {
				st.BluetoothAdapters = append(st.BluetoothAdapters, filepath.Base(m))
			}
			sort.Strings(st.BluetoothAdapters)
		}
		st.SetupHint = "Linux / Remote Daemon host detected. Select a dual-band wireless interface (e.g., wlan0/wlan1 for ALFA MT7610U) for read-only 2.4+5 GHz security posture audits."
	} else {
		st.SetupHint = "Host OS is not Linux: use an attached ESP32/ESP32-C6 for 2.4 GHz Wi-Fi/BLE recon, or attach to a Linux VM / Raspberry Pi via Remote Daemon with a dual-band USB Wi-Fi & Bluetooth adapter."
	}

	return st
}

// ScanHostWifi performs a read-only `iw dev <iface> scan` security posture survey on Linux / F-49 (F-50).
func ScanHostWifi(ctx context.Context, iface string) (core.WifiAuditSummary, error) {
	if runtime.GOOS != "linux" {
		return core.WifiAuditSummary{}, errors.New("host dual-band Wi-Fi audit requires Linux (run locally on Linux or attach to a Linux VM/Pi via Remote Daemon)")
	}
	iface = strings.TrimSpace(iface)
	if iface == "" {
		st := DetectHostTools()
		if len(st.WirelessInterfaces) == 0 {
			return core.WifiAuditSummary{}, errors.New("no Linux wireless interfaces detected")
		}
		iface = st.WirelessInterfaces[0]
	}
	if !safeIfaceRe.MatchString(iface) {
		return core.WifiAuditSummary{}, fmt.Errorf("invalid wireless interface name %q", iface)
	}
	iwPath, err := exec.LookPath("iw")
	if err != nil {
		return core.WifiAuditSummary{}, errors.New("iw binary not found in PATH (install via 'sudo apt install iw')")
	}

	if ctx == nil {
		ctx = context.Background()
	}
	runCtx, cancel := context.WithTimeout(ctx, 15*time.Second)
	defer cancel()

	cmd := exec.CommandContext(runCtx, iwPath, "dev", iface, "scan")
	out, err := cmd.CombinedOutput()
	if err != nil {
		trimmed := strings.TrimSpace(string(out))
		if len(trimmed) > 220 {
			trimmed = trimmed[:220]
		}
		return core.WifiAuditSummary{}, fmt.Errorf("iw scan on %s failed (may require CAP_NET_ADMIN / sudo): %v (%s)", iface, err, trimmed)
	}

	aps := core.ParseLinuxIwScanOutput(string(out))
	return core.BuildWifiAuditSummary("linux-iw", iface, time.Now().UTC().Format(time.RFC3339), aps), nil
}

// ScanHostBluetooth lists discovered Bluetooth / BLE peripherals via read-only `bluetoothctl devices` (F-50).
func ScanHostBluetooth(ctx context.Context) ([]core.BleDeviceEntry, error) {
	if runtime.GOOS != "linux" {
		return nil, errors.New("host Bluetooth HCI scan requires Linux (use ESP32/ESP32-C6 deck or attach via Remote Daemon)")
	}
	btPath, err := exec.LookPath("bluetoothctl")
	if err != nil {
		return nil, errors.New("bluetoothctl not found in PATH (install bluez)")
	}
	if ctx == nil {
		ctx = context.Background()
	}
	runCtx, cancel := context.WithTimeout(ctx, 8*time.Second)
	defer cancel()

	cmd := exec.CommandContext(runCtx, btPath, "devices")
	out, err := cmd.CombinedOutput()
	if err != nil {
		return nil, fmt.Errorf("bluetoothctl devices failed: %w", err)
	}
	return core.ParseBluetoothctlDevices(string(out)), nil
}
