package core

import (
	"errors"
	"fmt"
	"strings"
)

// SerialParity represents parity bit settings (None, Odd, Even, Mark, Space).
type SerialParity string

const (
	ParityNone  SerialParity = "none"
	ParityOdd   SerialParity = "odd"
	ParityEven  SerialParity = "even"
	ParityMark  SerialParity = "mark"
	ParitySpace SerialParity = "space"
)

// SerialStopBits represents stop bit settings (1, 1.5, 2).
type SerialStopBits string

const (
	StopBits1   SerialStopBits = "1"
	StopBits15  SerialStopBits = "1.5"
	StopBits2   SerialStopBits = "2"
)

// SerialFlowControl represents serial flow control modes (None, Hardware RTS/CTS, Software XON/XOFF).
type SerialFlowControl string

const (
	FlowNone     SerialFlowControl = "none"
	FlowHardware SerialFlowControl = "hardware"
	FlowSoftware SerialFlowControl = "software"
)

// SerialConfig contains all parameters to open and configure a Serial/UART/RS232 connection.
type SerialConfig struct {
	Port        string            `json:"port"`        // e.g. "COM1", "COM3", "/dev/ttyUSB0"
	BaudRate    uint32            `json:"baudRate"`    // 9600, 115200, 921600, etc.
	DataBits    uint8             `json:"dataBits"`    // 5, 6, 7, 8 (default 8)
	Parity      SerialParity      `json:"parity"`      // none, odd, even, mark, space
	StopBits    SerialStopBits    `json:"stopBits"`    // 1, 1.5, 2
	FlowControl SerialFlowControl `json:"flowControl"` // none, hardware, software
	DTR         bool              `json:"dtr"`
	RTS         bool              `json:"rts"`
	LocalEcho   bool              `json:"localEcho"`
	LineEnding  string            `json:"lineEnding"`  // "crlf", "lf", "cr"
}

// SerialPortInfo describes a detected serial/COM port on the operating system with rich hardware metadata.
type SerialPortInfo struct {
	Port         string `json:"port"`         // e.g. "COM3"
	Description  string `json:"description"`  // e.g. "Silicon Labs CP210x USB to UART Bridge"
	Manufacturer string `json:"manufacturer"` // e.g. "Silicon Laboratories", "wch.cn", "FTDI"
	HardwareID   string `json:"hardwareId"`   // e.g. "USB\VID_10C4&PID_EA60"
	DeviceType   string `json:"deviceType"`   // e.g. "USB-UART Adapter", "Microcontroller", "Motherboard Port"
	IsUSB        bool   `json:"isUsb"`        // True if connected via USB
	IsConnected  bool   `json:"isConnected"`  // True if a physical device is detected/accessible
}

// SerialAutoDetectResult represents the result of automatic serial port & baud rate probing.
type SerialAutoDetectResult struct {
	Port       string `json:"port"`
	BaudRate   uint32 `json:"baudRate"`
	Confidence string `json:"confidence"`
	Detected   bool   `json:"detected"`
	Message    string `json:"message"`
}

// DefaultSerialConfig returns standard 115200 8N1 serial configuration defaults.
func DefaultSerialConfig() SerialConfig {
	return SerialConfig{
		Port:        "COM1",
		BaudRate:    115200,
		DataBits:    8,
		Parity:      ParityNone,
		StopBits:    StopBits1,
		FlowControl: FlowNone,
		DTR:         true,
		RTS:         true,
		LocalEcho:   false,
		LineEnding:  "crlf",
	}
}

// ValidateSerialConfig verifies serial parameters before opening the device.
func ValidateSerialConfig(cfg SerialConfig) error {
	if strings.TrimSpace(cfg.Port) == "" {
		return errors.New("serial port name cannot be empty")
	}
	if cfg.BaudRate == 0 {
		return errors.New("baud rate must be greater than 0")
	}
	if cfg.DataBits < 5 || cfg.DataBits > 8 {
		return fmt.Errorf("invalid data bits %d (must be 5, 6, 7, or 8)", cfg.DataBits)
	}
	switch cfg.Parity {
	case ParityNone, ParityOdd, ParityEven, ParityMark, ParitySpace, "":
	default:
		return fmt.Errorf("invalid parity setting %q", cfg.Parity)
	}
	switch cfg.StopBits {
	case StopBits1, StopBits15, StopBits2, "":
	default:
		return fmt.Errorf("invalid stop bits setting %q", cfg.StopBits)
	}
	switch cfg.FlowControl {
	case FlowNone, FlowHardware, FlowSoftware, "":
	default:
		return fmt.Errorf("invalid flow control setting %q", cfg.FlowControl)
	}
	if err := ValidateSerialLineEnding(cfg.LineEnding); err != nil {
		return err
	}
	return nil
}

// NormalizeSerialLineEnding normalizes serial line-ending settings (defaulting empty to "crlf").
func NormalizeSerialLineEnding(lineEnding string) string {
	le := strings.ToLower(strings.TrimSpace(lineEnding))
	if le == "" {
		return "crlf"
	}
	return le
}

// ValidateSerialLineEnding accepts "", "crlf", "lf", "cr", or "none" (case-insensitive).
func ValidateSerialLineEnding(lineEnding string) error {
	switch NormalizeSerialLineEnding(lineEnding) {
	case "crlf", "lf", "cr", "none":
		return nil
	default:
		return fmt.Errorf("invalid line ending %q (expected crlf, lf, cr, or none)", lineEnding)
	}
}

// TranslateSerialLineEndings rewrites logical newlines (\r\n, \r, or \n) to the configured
// serial wire ending without doubling existing \r\n pairs (F-23).
func TranslateSerialLineEndings(data, lineEnding string) string {
	var target string
	switch NormalizeSerialLineEnding(lineEnding) {
	case "lf":
		target = "\n"
	case "cr":
		target = "\r"
	case "none":
		return data
	default:
		target = "\r\n"
	}
	if !strings.ContainsAny(data, "\r\n") {
		return data
	}
	var b strings.Builder
	b.Grow(len(data) + 4)
	for i := 0; i < len(data); i++ {
		switch data[i] {
		case '\r':
			if i+1 < len(data) && data[i+1] == '\n' {
				i++
			}
			b.WriteString(target)
		case '\n':
			b.WriteString(target)
		default:
			b.WriteByte(data[i])
		}
	}
	return b.String()
}

// FormatSerialLocalEcho prepares user input for local xterm.js display when LocalEcho is enabled (F-23).
// Newlines render as \r\n, DEL/BS as "\b \b", Ctrl+C as "^C\r\n", and ANSI CSI/SS3 escape sequences are skipped.
func FormatSerialLocalEcho(data string) string {
	var b strings.Builder
	b.Grow(len(data) + 4)
	for i := 0; i < len(data); i++ {
		c := data[i]
		switch c {
		case '\r':
			if i+1 < len(data) && data[i+1] == '\n' {
				i++
			}
			b.WriteString("\r\n")
		case '\n':
			b.WriteString("\r\n")
		case 0x7f, '\b':
			b.WriteString("\b \b")
		case 0x03:
			b.WriteString("^C\r\n")
		case 0x1b:
			if i+1 < len(data) && data[i+1] == '[' {
				i += 2
				for i < len(data) && !(data[i] >= 0x40 && data[i] <= 0x7e) {
					i++
				}
			} else if i+1 < len(data) && data[i+1] == 'O' {
				if i+2 < len(data) {
					i += 2
				} else {
					i++
				}
			}
		default:
			b.WriteByte(c)
		}
	}
	return b.String()
}

