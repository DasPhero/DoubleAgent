//go:build linux
// +build linux

package serial

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"syscall"

	"golang.org/x/sys/unix"

	"doubleagent/backend/core"
)

type unixSerialPort struct {
	id     string
	cfg    core.SerialConfig
	file   *os.File
	mu     sync.Mutex
	closed bool
}

func (p *unixSerialPort) ID() string               { return p.id }
func (p *unixSerialPort) Config() core.SerialConfig { return p.cfg }

func (p *unixSerialPort) Read(b []byte) (int, error) {
	for {
		p.mu.Lock()
		if p.closed {
			p.mu.Unlock()
			return 0, io.EOF
		}
		f := p.file
		p.mu.Unlock()

		n, err := f.Read(b)
		if err != nil {
			p.mu.Lock()
			wasClosed := p.closed
			p.mu.Unlock()
			if wasClosed {
				return 0, io.EOF
			}
			return n, err
		}
		if n > 0 {
			return n, nil
		}
		// VTIME=1 (100ms) returned 0 bytes without error; re-check closed state and continue waiting.
	}
}

func (p *unixSerialPort) Write(b []byte) (int, error) {
	p.mu.Lock()
	if p.closed {
		p.mu.Unlock()
		return 0, errors.New("serial port closed")
	}
	f := p.file
	p.mu.Unlock()
	return f.Write(b)
}

func (p *unixSerialPort) SetDTR(state bool) error {
	return p.setModemBit(unix.TIOCM_DTR, state)
}

func (p *unixSerialPort) SetRTS(state bool) error {
	return p.setModemBit(unix.TIOCM_RTS, state)
}

func (p *unixSerialPort) setModemBit(bit int, state bool) error {
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.closed || p.file == nil {
		return errors.New("serial port closed")
	}
	fd := int(p.file.Fd())
	status, err := unix.IoctlGetInt(fd, unix.TIOCMGET)
	if err != nil {
		return err
	}
	if state {
		status |= bit
	} else {
		status &^= bit
	}
	return unix.IoctlSetPointerInt(fd, unix.TIOCMSET, status)
}

func (p *unixSerialPort) SendBreak() error {
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.closed || p.file == nil {
		return errors.New("serial port closed")
	}
	return unix.IoctlSetInt(int(p.file.Fd()), unix.TCSBRK, 0)
}

func (p *unixSerialPort) Close() error {
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.closed {
		return nil
	}
	p.closed = true
	if p.file != nil {
		return p.file.Close()
	}
	return nil
}

func baudRateToTermios(baud uint32) (uint32, error) {
	switch baud {
	case 50:
		return unix.B50, nil
	case 75:
		return unix.B75, nil
	case 110:
		return unix.B110, nil
	case 134:
		return unix.B134, nil
	case 150:
		return unix.B150, nil
	case 200:
		return unix.B200, nil
	case 300:
		return unix.B300, nil
	case 600:
		return unix.B600, nil
	case 1200:
		return unix.B1200, nil
	case 1800:
		return unix.B1800, nil
	case 2400:
		return unix.B2400, nil
	case 4800:
		return unix.B4800, nil
	case 9600:
		return unix.B9600, nil
	case 19200:
		return unix.B19200, nil
	case 38400:
		return unix.B38400, nil
	case 57600:
		return unix.B57600, nil
	case 115200:
		return unix.B115200, nil
	case 230400:
		return unix.B230400, nil
	case 460800:
		return unix.B460800, nil
	case 500000:
		return unix.B500000, nil
	case 576000:
		return unix.B576000, nil
	case 921600:
		return unix.B921600, nil
	case 1000000:
		return unix.B1000000, nil
	case 1152000:
		return unix.B1152000, nil
	case 1500000:
		return unix.B1500000, nil
	case 2000000:
		return unix.B2000000, nil
	default:
		return 0, fmt.Errorf("unsupported Linux serial baud rate %d", baud)
	}
}

func buildLinuxTermios(base *unix.Termios, cfg core.SerialConfig) (*unix.Termios, error) {
	baudConst, err := baudRateToTermios(cfg.BaudRate)
	if err != nil {
		return nil, err
	}

	t := *base

	// Raw mode flags
	t.Iflag &^= unix.IGNBRK | unix.BRKINT | unix.PARMRK | unix.ISTRIP | unix.INLCR | unix.IGNCR | unix.ICRNL | unix.IXON | unix.IXOFF | unix.IXANY
	t.Oflag &^= unix.OPOST
	t.Lflag &^= unix.ECHO | unix.ECHONL | unix.ICANON | unix.ISIG | unix.IEXTEN
	t.Cflag &^= unix.CSIZE | unix.PARENB | unix.PARODD | unix.CSTOPB | unix.CBAUD | unix.CRTSCTS
	t.Cflag |= unix.CREAD | unix.CLOCAL | baudConst

	switch cfg.DataBits {
	case 5:
		t.Cflag |= unix.CS5
	case 6:
		t.Cflag |= unix.CS6
	case 7:
		t.Cflag |= unix.CS7
	default:
		t.Cflag |= unix.CS8
	}

	switch cfg.Parity {
	case core.ParityOdd:
		t.Cflag |= unix.PARENB | unix.PARODD
	case core.ParityEven:
		t.Cflag |= unix.PARENB
	case core.ParityMark:
		t.Cflag |= unix.PARENB | unix.CMSPAR | unix.PARODD
	case core.ParitySpace:
		t.Cflag |= unix.PARENB | unix.CMSPAR
	}

	switch cfg.StopBits {
	case core.StopBits2:
		t.Cflag |= unix.CSTOPB
	}

	switch cfg.FlowControl {
	case core.FlowHardware:
		t.Cflag |= unix.CRTSCTS
	case core.FlowSoftware:
		t.Iflag |= unix.IXON | unix.IXOFF
	}

	t.Ispeed = baudConst
	t.Ospeed = baudConst
	// 100ms read timeout so Close() unblocks cleanly without leaking goroutines
	t.Cc[unix.VMIN] = 0
	t.Cc[unix.VTIME] = 1

	return &t, nil
}

func configureLinuxTermios(fd int, cfg core.SerialConfig) error {
	cur, err := unix.IoctlGetTermios(fd, unix.TCGETS)
	if err != nil {
		return err
	}
	next, err := buildLinuxTermios(cur, cfg)
	if err != nil {
		return err
	}
	return unix.IoctlSetTermios(fd, unix.TCSETS, next)
}

func readSysfsTrimmed(path string) string {
	raw, err := os.ReadFile(path)
	if err != nil {
		return ""
	}
	return strings.TrimSpace(string(raw))
}

// resolveLinuxSysfsUSB walks up from /sys/class/tty/<base>/device to locate USB VID/PID and descriptors.
func resolveLinuxSysfsUSB(ttyBase string) (hwID, manufacturer, product string) {
	devLink := filepath.Join("/sys/class/tty", ttyBase, "device")
	resolved, err := filepath.EvalSymlinks(devLink)
	if err != nil {
		return "", "", ""
	}
	dir := resolved
	for i := 0; i < 4; i++ {
		vid := readSysfsTrimmed(filepath.Join(dir, "idVendor"))
		pid := readSysfsTrimmed(filepath.Join(dir, "idProduct"))
		if vid != "" && pid != "" {
			hwID = fmt.Sprintf("USB\\VID_%s&PID_%s", strings.ToUpper(vid), strings.ToUpper(pid))
			manufacturer = readSysfsTrimmed(filepath.Join(dir, "manufacturer"))
			product = readSysfsTrimmed(filepath.Join(dir, "product"))
			return hwID, manufacturer, product
		}
		parent := filepath.Dir(dir)
		if parent == dir {
			break
		}
		dir = parent
	}
	return "", "", ""
}

// isLinuxSerialPortPresent returns false for unpopulated non-USB ttyS/ttyAMA slots
// (missing sysfs device link or serial8250 PORT_UNKNOWN type == "0").
func isLinuxSerialPortPresent(sysClassTTYRoot, ttyBase string, isUSB bool) bool {
	if isUSB {
		return true
	}
	devPath := filepath.Join(sysClassTTYRoot, ttyBase, "device")
	if _, err := os.Lstat(devPath); err != nil {
		return false
	}
	typePath := filepath.Join(sysClassTTYRoot, ttyBase, "type")
	if raw, err := os.ReadFile(typePath); err == nil && strings.TrimSpace(string(raw)) == "0" {
		return false
	}
	return true
}

func listPlatformPorts() ([]core.SerialPortInfo, error) {
	patterns := []struct {
		glob       string
		isUSB      bool
		deviceType string
	}{
		{"/dev/ttyUSB*", true, "USB-UART Adapter"},
		{"/dev/ttyACM*", true, "USB CDC Modem/ACM"},
		{"/dev/ttyS*", false, "Serial Port"},
		{"/dev/ttyAMA*", false, "Hardware UART"},
	}

	var ports []core.SerialPortInfo
	for _, p := range patterns {
		matches, err := filepath.Glob(p.glob)
		if err != nil {
			continue
		}
		for _, m := range matches {
			base := filepath.Base(m)
			if !isLinuxSerialPortPresent("/sys/class/tty", base, p.isUSB) {
				continue
			}
			desc := fmt.Sprintf("Serial Port (%s)", base)
			manufacturer := "System Device"
			devType := p.deviceType
			hwID := m
			if p.isUSB {
				desc = fmt.Sprintf("USB-Serial Device (%s)", base)
				sysHW, sysMfg, sysProd := resolveLinuxSysfsUSB(base)
				if sysHW != "" {
					hwID = sysHW
					chipName, identifiedType, identifiedVendor := identifyDeviceByHardwareID(sysHW)
					if chipName != "" {
						desc = chipName
					} else if sysProd != "" {
						desc = sysProd
					}
					if identifiedType != "" && identifiedType != "Serial Device" {
						devType = identifiedType
					}
					if identifiedVendor != "" {
						manufacturer = identifiedVendor
					} else if sysMfg != "" {
						manufacturer = sysMfg
					}
				}
			}
			ports = append(ports, core.SerialPortInfo{
				Port:         m,
				Description:  desc,
				Manufacturer: manufacturer,
				HardwareID:   hwID,
				DeviceType:   devType,
				IsUSB:        p.isUSB,
				IsConnected:  true,
			})
		}
	}

	sort.Slice(ports, func(i, j int) bool {
		if ports[i].IsUSB != ports[j].IsUSB {
			return ports[i].IsUSB
		}
		return comparePortNames(ports[i].Port, ports[j].Port)
	})

	return ports, nil
}

func openPlatformPort(_ context.Context, cfg core.SerialConfig) (Port, error) {
	f, err := os.OpenFile(cfg.Port, os.O_RDWR|syscall.O_NOCTTY, 0)
	if err != nil {
		return nil, fmt.Errorf("open serial port %s: %w", cfg.Port, err)
	}

	fd := int(f.Fd())
	if err := configureLinuxTermios(fd, cfg); err != nil {
		// Allow non-TTY pipes/files only in tests; real tty errors should propagate for baud errors
		if !errors.Is(err, unix.ENOTTY) && !errors.Is(err, unix.EINVAL) {
			_ = f.Close()
			return nil, fmt.Errorf("configure serial port %s: %w", cfg.Port, err)
		}
	}

	randBytes := make([]byte, 8)
	_, _ = rand.Read(randBytes)
	sessionID := "serial-" + hex.EncodeToString(randBytes)

	sp := &unixSerialPort{
		id:   sessionID,
		cfg:  cfg,
		file: f,
	}

	// Best-effort initial DTR/RTS pin state (ignored on virtual PTYs that don't support TIOCMSET)
	_ = sp.SetDTR(cfg.DTR)
	_ = sp.SetRTS(cfg.RTS)

	return sp, nil
}
