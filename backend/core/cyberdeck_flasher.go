package core

import "context"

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
