package serial

import (
	"fmt"
	"sort"
	"strconv"
	"strings"

	"doubleagent/backend/core"
)

type winDevMeta struct {
	friendlyName string
	deviceDesc   string
	mfg          string
	hardwareID   string
	isUSB        bool
}

func splitPortSuffix(s string) (prefix string, num int, hasNum bool) {
	i := len(s)
	for i > 0 && s[i-1] >= '0' && s[i-1] <= '9' {
		i--
	}
	if i == len(s) {
		return s, 0, false
	}
	n, err := strconv.Atoi(s[i:])
	if err != nil {
		return s, 0, false
	}
	return s[:i], n, true
}

// comparePortNames sorts port names naturally so COM2 < COM10 and /dev/ttyUSB2 < /dev/ttyUSB10.
func comparePortNames(a, b string) bool {
	pa, na, ha := splitPortSuffix(a)
	pb, nb, hb := splitPortSuffix(b)
	if ha && hb && pa == pb && na != nb {
		return na < nb
	}
	return a < b
}

func isWindowsKernelDevBluetooth(kernelDev string) bool {
	return strings.Contains(strings.ToUpper(kernelDev), "BTHMODEM")
}

func isWindowsKernelDevUSB(kernelDev string) bool {
	u := strings.ToUpper(kernelDev)
	for _, token := range []string{"USBSER", "VCP", "SILABSER", "FTDI", "CH34", "PROLIFIC", "USB"} {
		if strings.Contains(u, token) {
			return true
		}
	}
	return false
}

func pickWinDevMeta(candidates []winDevMeta, kernelDev string) (winDevMeta, bool) {
	if len(candidates) == 0 {
		return winDevMeta{}, false
	}
	if len(candidates) == 1 {
		return candidates[0], true
	}

	wantUSB := isWindowsKernelDevUSB(kernelDev)
	wantNonUSB := strings.Contains(strings.ToUpper(kernelDev), `\DEVICE\SERIAL`)

	bestIdx := -1
	bestScore := -1
	for i, c := range candidates {
		score := 0
		if wantUSB && c.isUSB {
			score += 4
		} else if wantNonUSB && !c.isUSB {
			score += 4
		}
		if c.hardwareID != "" {
			score += 2
		}
		if c.friendlyName != "" {
			score++
		}
		if score > bestScore {
			bestScore = score
			bestIdx = i
		}
	}
	if bestIdx >= 0 {
		return candidates[bestIdx], true
	}
	return candidates[0], true
}

func assembleWindowsPorts(
	activeInSerialComm map[string]string,
	serialCommOK bool,
	metaMap map[string][]winDevMeta,
	probeConnected func(string) bool,
) []core.SerialPortInfo {
	selected := make(map[string]string)
	if serialCommOK {
		for portName, kernelDev := range activeInSerialComm {
			p := strings.ToUpper(strings.TrimSpace(portName))
			if p != "" {
				selected[p] = kernelDev
			}
		}
	} else {
		for portName := range metaMap {
			p := strings.ToUpper(strings.TrimSpace(portName))
			if p == "" {
				continue
			}
			if probeConnected != nil && probeConnected(p) {
				selected[p] = ""
			}
		}
	}

	ports := make([]core.SerialPortInfo, 0, len(selected))
	for portName, kernelDev := range selected {
		meta, hasMeta := pickWinDevMeta(metaMap[portName], kernelDev)
		isBT := isWindowsKernelDevBluetooth(kernelDev)
		isUSB := (hasMeta && meta.isUSB) || (!isBT && isWindowsKernelDevUSB(kernelDev))

		chipName, devType, vendor := identifyDeviceByHardwareID(meta.hardwareID)
		if meta.mfg != "" && vendor == "" {
			vendor = meta.mfg
		}

		desc := meta.friendlyName
		if desc == "" {
			desc = meta.deviceDesc
		}
		if chipName != "" {
			desc = chipName
		}
		if desc == "" {
			if isBT {
				desc = fmt.Sprintf("Bluetooth Serial Port (%s)", portName)
			} else if isUSB {
				desc = fmt.Sprintf("USB-Serial Port (%s)", portName)
			} else {
				desc = fmt.Sprintf("Serial Port (%s)", portName)
			}
		}

		if devType == "" || devType == "Serial Device" {
			if isBT {
				devType = "Bluetooth Serial"
			} else if isUSB {
				devType = "USB-UART Adapter"
			} else {
				devType = "Serial Port"
			}
		}

		ports = append(ports, core.SerialPortInfo{
			Port:         portName,
			Description:  desc,
			Manufacturer: vendor,
			HardwareID:   meta.hardwareID,
			DeviceType:   devType,
			IsUSB:        isUSB,
			IsConnected:  true,
		})
	}

	sort.Slice(ports, func(i, j int) bool {
		if ports[i].IsConnected != ports[j].IsConnected {
			return ports[i].IsConnected
		}
		if ports[i].IsUSB != ports[j].IsUSB {
			return ports[i].IsUSB
		}
		return comparePortNames(ports[i].Port, ports[j].Port)
	})

	return ports
}
