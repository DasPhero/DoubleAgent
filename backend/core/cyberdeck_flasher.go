package core

import (
	"context"
	"errors"
	"fmt"
	"path/filepath"
	"regexp"
	"strings"
)

// FirmwareImageInfo describes a locally available .bin or .uf2 firmware image for flashing (F-50).
type FirmwareImageInfo struct {
	ID          string `json:"id"`
	Name        string `json:"name"`
	BoardID     string `json:"boardId"` // "esp32" | "esp32c6" | "esp8266" | "pico" | "custom"
	Format      string `json:"format"`  // "bin" | "uf2"
	FilePath    string `json:"filePath"`
	SizeBytes   int64  `json:"sizeBytes"`
	Exists      bool   `json:"exists"`
	Version     string `json:"version,omitempty"`
	Description string `json:"description,omitempty"`
	OffsetHex   string `json:"offsetHex,omitempty"` // e.g., "0x10000" or "0x0"
}

// FlashTargetInfo describes a detected USB serial port (ESP SLIP) or mounted UF2 drive (RP2040).
type FlashTargetInfo struct {
	BoardID     string `json:"boardId"`
	Method      string `json:"method"` // "uf2" | "slip"
	PortOrMount string `json:"portOrMount"`
	Label       string `json:"label"`
	Ready       bool   `json:"ready"`
	Hint        string `json:"hint,omitempty"`
}

// FlashRequest configures a firmware flashing operation (F-50).
type FlashRequest struct {
	BoardID            string `json:"boardId"`
	Method             string `json:"method"` // "uf2" | "slip"
	PortOrMount        string `json:"portOrMount"`
	FirmwarePath       string `json:"firmwarePath"`
	BaudRate           uint32 `json:"baudRate,omitempty"`
	Offset             uint32 `json:"offset,omitempty"`
	UseEsptoolFallback bool   `json:"useEsptoolFallback,omitempty"`
}

// FlashProgressEvent streams real-time flashing status from Go to the frontend (F-50).
type FlashProgressEvent struct {
	Stage   string `json:"stage"` // "detect" | "sync" | "erase" | "write" | "verify" | "done" | "error"
	Percent int    `json:"percent"`
	Message string `json:"message"`
	Done    bool   `json:"done"`
	Error   string `json:"error,omitempty"`
}

// HardwareFlasher is the Golden Rule 4 interface implemented by backend/flasher.
type HardwareFlasher interface {
	DetectTargets() ([]FlashTargetInfo, error)
	ListFirmwareImages(dir string) ([]FirmwareImageInfo, error)
	Flash(ctx context.Context, req FlashRequest, onProgress func(FlashProgressEvent)) error
}

// MaxFirmwareImageBytes caps how much a firmware image may weigh before it is
// read into memory (largest supported flash is 16 MB).
const MaxFirmwareImageBytes = 16 << 20

var serialDevicePattern = regexp.MustCompile(
	`^(?i:COM[0-9]{1,3}|\\\\\.\\COM[0-9]{1,3})$` +
		`|^/dev/(tty|cu|rfcomm)[A-Za-z0-9._-]*$` +
		`|^/dev/serial/by-(id|path)/[A-Za-z0-9._:+@-]+$`)

// ValidateSerialDevicePath rejects anything that is not a serial device name
// (COMn on Windows, /dev/tty*, /dev/cu*, /dev/rfcomm*, /dev/serial/by-*/ on Unix).
// Bound methods that open ports read/write must call it so an arbitrary file
// path (e.g. ~/.bashrc) can never be opened through the Cyberdeck/flasher.
func ValidateSerialDevicePath(port string) error {
	p := strings.TrimSpace(port)
	if p == "" {
		return errors.New("serial port is required")
	}
	if !serialDevicePattern.MatchString(p) {
		return fmt.Errorf("%q is not a serial device (expected COMn, /dev/tty*, /dev/cu* or /dev/serial/by-id/...)", p)
	}
	return nil
}

// ValidateFlashRequest checks the parts of a flash request that do not need the
// file system: image type, method, flash offset alignment and the target port.
func ValidateFlashRequest(req FlashRequest) error {
	ext := strings.ToLower(filepath.Ext(strings.TrimSpace(req.FirmwarePath)))
	if ext != ".bin" && ext != ".uf2" {
		return fmt.Errorf("firmware image must be a .bin or .uf2 file, got %q", ext)
	}
	method := strings.ToLower(strings.TrimSpace(req.Method))
	if method == "" {
		method = "slip"
		if ext == ".uf2" || req.BoardID == "pico" {
			method = "uf2"
		}
	}
	switch method {
	case "uf2":
		if ext != ".uf2" {
			return errors.New("UF2 flashing needs a .uf2 image")
		}
		if strings.TrimSpace(req.PortOrMount) == "" {
			return errors.New("UF2 mount path is required")
		}
	case "slip":
		if ext != ".bin" {
			return errors.New("ESP serial flashing needs a .bin image")
		}
		if req.Offset%0x1000 != 0 {
			return fmt.Errorf("flash offset 0x%X is not 4 KB aligned", req.Offset)
		}
		if req.Offset >= MaxFirmwareImageBytes {
			return fmt.Errorf("flash offset 0x%X is beyond 16 MB", req.Offset)
		}
		if err := ValidateSerialDevicePath(req.PortOrMount); err != nil {
			return err
		}
	default:
		return fmt.Errorf("unsupported flash method %q", req.Method)
	}
	return nil
}
