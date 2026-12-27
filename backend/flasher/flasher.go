package flasher

import (
	"context"
	"encoding/binary"
	"errors"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"sort"
	"strings"
	"time"

	"doubleagent/backend/core"
	"doubleagent/backend/serial"
)

const (
	uf2MagicStart0 uint32 = 0x0A324655
	uf2MagicStart1 uint32 = 0x9E5D5157
	uf2BlockSize          = 512
)

// Manager implements core.HardwareFlasher for RP2040 UF2 drives and ESP32/C6/8266 SLIP bootloaders (F-50).
type Manager struct {
	extraUF2SearchDirs []string
	listPorts          func() ([]core.SerialPortInfo, error)
}

// NewManager creates a pure-Go hardware firmware flasher.
func NewManager() *Manager {
	return &Manager{}
}

// DefaultFirmwareDir resolves the managed DoubleAgent firmware directory.
func DefaultFirmwareDir() string {
	cfgDir, err := os.UserConfigDir()
	if err == nil && cfgDir != "" {
		return filepath.Join(cfgDir, "DoubleAgent", "firmware")
	}
	return filepath.Join(os.TempDir(), "doubleagent", "firmware")
}

// DetectTargets scans for mounted RP2040 UF2 drives (RPI-RP2) and serial COM/TTY ports for ESP flashing.
func (m *Manager) DetectTargets() ([]core.FlashTargetInfo, error) {
	var targets []core.FlashTargetInfo

	// 1. RP2040 UF2 mount detection (INFO_UF2.TXT)
	for _, mount := range m.findUF2Mounts() {
		targets = append(targets, core.FlashTargetInfo{
			BoardID:     "pico",
			Method:      "uf2",
			PortOrMount: mount,
			Label:       fmt.Sprintf("RP2040 UF2 Drive (%s)", mount),
			Ready:       true,
			Hint:        "Ready for instant UF2 copy flash.",
		})
	}

	// 2. Serial ports for ESP32 / ESP32-C6 / ESP8266 SLIP flashing
	listFn := m.listPorts
	if listFn == nil {
		listFn = serial.ListPorts
	}
	if ports, err := listFn(); err == nil {
		for _, p := range ports {
			if !p.IsConnected {
				continue
			}
			boardGuess := "esp32"
			upper := strings.ToUpper(p.Description + " " + p.HardwareID)
			switch {
			case strings.Contains(upper, "ESP32-C6") || strings.Contains(upper, "PID_4001"):
				boardGuess = "esp32c6"
			case strings.Contains(upper, "PICO") || strings.Contains(upper, "RP2040") || strings.Contains(upper, "VID_2E8A"):
				boardGuess = "pico"
			case strings.Contains(upper, "CH340"):
				boardGuess = "esp8266"
			}
			method := "slip"
			hint := "ESP serial bootloader target (auto-reset via DTR/RTS; hold BOOT if needed)."
			if boardGuess == "pico" {
				hint = "Pi Pico detected in CDC mode. Hold BOOTSEL while replugging USB to mount RPI-RP2 UF2 drive."
			}
			targets = append(targets, core.FlashTargetInfo{
				BoardID:     boardGuess,
				Method:      method,
				PortOrMount: p.Port,
				Label:       fmt.Sprintf("%s — %s", p.Port, p.Description),
				Ready:       boardGuess != "pico",
				Hint:        hint,
			})
		}
	}

	return targets, nil
}

func (m *Manager) findUF2Mounts() []string {
	var candidates []string
	candidates = append(candidates, m.extraUF2SearchDirs...)

	if runtime.GOOS == "windows" {
		for ch := 'D'; ch <= 'Z'; ch++ {
			candidates = append(candidates, fmt.Sprintf("%c:\\", ch))
		}
	} else {
		globs := []string{
			"/media/*/*",
			"/run/media/*/*",
			"/mnt/*",
			"/Volumes/*",
		}
		for _, g := range globs {
			if matches, err := filepath.Glob(g); err == nil {
				candidates = append(candidates, matches...)
			}
		}
	}

	seen := make(map[string]bool)
	var mounts []string
	for _, dir := range candidates {
		clean := filepath.Clean(dir)
		if seen[clean] {
			continue
		}
		infoPath := filepath.Join(clean, "INFO_UF2.TXT")
		if fi, err := os.Stat(infoPath); err == nil && !fi.IsDir() {
			seen[clean] = true
			mounts = append(mounts, clean)
		}
	}
	sort.Strings(mounts)
	return mounts
}

// ListFirmwareImages returns discovered .bin and .uf2 images from the managed firmware directory and repo build outputs.
func (m *Manager) ListFirmwareImages(dir string) ([]core.FirmwareImageInfo, error) {
	if strings.TrimSpace(dir) == "" {
		dir = DefaultFirmwareDir()
	}

	searchRoots := []string{
		dir,
		filepath.Join("build", "firmware"),
		filepath.Join("firmware", "dist"),
		filepath.Join("firmware", "da-deck", ".pio", "build"),
		filepath.Join("firmware", "da-deck-pico", ".pio", "build"),
		filepath.Join("firmware", "da-deck-pico", "build"),
	}
	if exePath, exeErr := os.Executable(); exeErr == nil && exePath != "" {
		exeDir := filepath.Dir(exePath)
		searchRoots = append(searchRoots,
			filepath.Join(exeDir, "firmware"),
			filepath.Join(exeDir, "..", "firmware"),
		)
	}

	seenPaths := make(map[string]bool)
	var images []core.FirmwareImageInfo

	for _, root := range searchRoots {
		_ = filepath.WalkDir(root, func(path string, d os.DirEntry, err error) error {
			if err != nil || d == nil || d.IsDir() {
				return nil
			}
			ext := strings.ToLower(filepath.Ext(d.Name()))
			if ext != ".bin" && ext != ".uf2" {
				return nil
			}
			clean := filepath.Clean(path)
			if seenPaths[clean] {
				return nil
			}
			seenPaths[clean] = true

			info, statErr := d.Info()
			var sz int64
			if statErr == nil {
				sz = info.Size()
			}
			boardID := inferBoardFromFilename(clean)
			format := strings.TrimPrefix(ext, ".")
			offsetHex := "0x10000"
			if boardID == "esp8266" || strings.Contains(strings.ToLower(d.Name()), "merged") {
				offsetHex = "0x0"
			}
			if format == "uf2" {
				offsetHex = ""
			}

			images = append(images, core.FirmwareImageInfo{
				ID:          fmt.Sprintf("fw-%d", len(images)+1),
				Name:        d.Name(),
				BoardID:     boardID,
				Format:      format,
				FilePath:    clean,
				SizeBytes:   sz,
				Exists:      true,
				OffsetHex:   offsetHex,
				Description: fmt.Sprintf("Local %s firmware image (%s)", strings.ToUpper(format), boardID),
			})
			return nil
		})
	}

	sort.Slice(images, func(i, j int) bool {
		return images[i].Name < images[j].Name
	})
	return images, nil
}

func inferBoardFromFilename(path string) string {
	lower := strings.ToLower(path)
	switch {
	case strings.HasSuffix(lower, ".uf2") || strings.Contains(lower, "pico") || strings.Contains(lower, "rp2040"):
		return "pico"
	case strings.Contains(lower, "esp32c6") || strings.Contains(lower, "esp32-c6"):
		return "esp32c6"
	case strings.Contains(lower, "esp8266") || strings.Contains(lower, "nodemcu"):
		return "esp8266"
	case strings.Contains(lower, "esp32"):
		return "esp32"
	default:
		return "custom"
	}
}

// ValidateUF2Header checks the 8-byte UF2 block magic signature before writing to an RP2040 drive.
func ValidateUF2Header(data []byte) error {
	if len(data) < uf2BlockSize {
		return fmt.Errorf("file too small for UF2 firmware (%d bytes, need >= %d)", len(data), uf2BlockSize)
	}
	m0 := binary.LittleEndian.Uint32(data[0:4])
	m1 := binary.LittleEndian.Uint32(data[4:8])
	if m0 != uf2MagicStart0 || m1 != uf2MagicStart1 {
		return fmt.Errorf("invalid UF2 magic header (got 0x%08X 0x%08X)", m0, m1)
	}
	return nil
}

// Flash writes a .uf2 (Pi Pico) or .bin (ESP32/ESP32-C6/ESP8266) firmware image to the selected target (F-50).
func (m *Manager) Flash(ctx context.Context, req core.FlashRequest, onProgress func(core.FlashProgressEvent)) error {
	emit := func(stage string, pct int, msg string, done bool, errStr string) {
		if onProgress != nil {
			onProgress(core.FlashProgressEvent{
				Stage:   stage,
				Percent: pct,
				Message: msg,
				Done:    done,
				Error:   errStr,
			})
		}
	}

	req.FirmwarePath = strings.TrimSpace(req.FirmwarePath)
	req.PortOrMount = strings.TrimSpace(req.PortOrMount)
	if req.FirmwarePath == "" {
		err := errors.New("firmware file path is required")
		emit("error", 0, err.Error(), true, err.Error())
		return err
	}
	if req.PortOrMount == "" {
		err := errors.New("target serial port or UF2 mount path is required")
		emit("error", 0, err.Error(), true, err.Error())
		return err
	}

	if err := core.ValidateFlashRequest(req); err != nil {
		emit("error", 0, err.Error(), true, err.Error())
		return err
	}

	method := strings.ToLower(strings.TrimSpace(req.Method))
	if method == "" {
		if strings.EqualFold(filepath.Ext(req.FirmwarePath), ".uf2") || req.BoardID == "pico" {
			method = "uf2"
		} else {
			method = "slip"
		}
	}

	var err error
	switch method {
	case "uf2":
		err = m.flashUF2(ctx, req, emit)
	case "slip":
		if req.UseEsptoolFallback {
			err = m.flashViaEsptool(ctx, req, emit)
		} else {
			err = m.flashEspSerialSLIP(ctx, req, emit)
		}
	default:
		err = fmt.Errorf("unsupported flash method %q", method)
	}

	if err != nil {
		emit("error", 0, err.Error(), true, err.Error())
		return err
	}
	return nil
}

func (m *Manager) flashUF2(
	ctx context.Context,
	req core.FlashRequest,
	emit func(stage string, pct int, msg string, done bool, errStr string),
) error {
	emit("detect", 10, fmt.Sprintf("Validating UF2 image %s...", filepath.Base(req.FirmwarePath)), false, "")
	data, err := readFirmwareImage(req.FirmwarePath)
	if err != nil {
		return fmt.Errorf("read UF2 firmware: %w", err)
	}
	if err := ValidateUF2Header(data); err != nil {
		return err
	}

	infoPath := filepath.Join(req.PortOrMount, "INFO_UF2.TXT")
	if _, err := os.Stat(infoPath); err != nil {
		return fmt.Errorf("UF2 drive not detected at %s (hold BOOTSEL while plugging in Pi Pico)", req.PortOrMount)
	}

	destPath := filepath.Join(req.PortOrMount, filepath.Base(req.FirmwarePath))
	emit("write", 35, fmt.Sprintf("Copying %d bytes to %s...", len(data), destPath), false, "")

	outFile, err := os.OpenFile(destPath, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0o644)
	if err != nil {
		return fmt.Errorf("open UF2 destination %s: %w", destPath, err)
	}
	defer func() { _ = outFile.Close() }()

	chunk := 32 * 1024
	written := 0
	for written < len(data) {
		if ctx.Err() != nil {
			return ctx.Err()
		}
		end := written + chunk
		if end > len(data) {
			end = len(data)
		}
		n, wErr := outFile.Write(data[written:end])
		if wErr != nil {
			return fmt.Errorf("write UF2 firmware: %w", wErr)
		}
		written += n
		pct := 35 + int((float64(written)/float64(len(data)))*60.0)
		emit("write", pct, fmt.Sprintf("Writing UF2 (%d / %d bytes)...", written, len(data)), false, "")
	}
	_ = outFile.Sync()

	emit("done", 100, fmt.Sprintf("UF2 firmware flashed to %s. Pi Pico will reboot automatically.", req.PortOrMount), true, "")
	return nil
}

func (m *Manager) flashEspSerialSLIP(
	ctx context.Context,
	req core.FlashRequest,
	emit func(stage string, pct int, msg string, done bool, errStr string),
) error {
	firmware, err := readFirmwareImage(req.FirmwarePath)
	if err != nil {
		return fmt.Errorf("read ESP firmware: %w", err)
	}

	baud := req.BaudRate
	if baud == 0 {
		baud = 115200
	}
	offset := req.Offset
	if offset == 0 && req.BoardID != "esp8266" && !strings.Contains(strings.ToLower(filepath.Base(req.FirmwarePath)), "merged") {
		offset = 0x10000
	}

	cfg := core.DefaultSerialConfig()
	cfg.Port = req.PortOrMount
	cfg.BaudRate = baud
	cfg.DTR = false
	cfg.RTS = false

	emit("detect", 2, fmt.Sprintf("Opening %s @ %d baud...", cfg.Port, cfg.BaudRate), false, "")
	port, err := serial.Open(ctx, cfg)
	if err != nil {
		return fmt.Errorf("open serial port %s: %w", cfg.Port, err)
	}
	defer func() { _ = port.Close() }()

	// Standard Espressif auto-bootloader sequence (IO0 LOW, EN pulse)
	_ = port.SetDTR(false)
	_ = port.SetRTS(true)
	time.Sleep(100 * time.Millisecond)
	_ = port.SetDTR(true)
	_ = port.SetRTS(false)
	time.Sleep(50 * time.Millisecond)
	_ = port.SetDTR(false)

	err = espSLIPFlash(ctx, port, req.BoardID, firmware, offset, func(stage string, pct int, msg string) {
		emit(stage, pct, msg, stage == "done", "")
	})
	return err
}

func (m *Manager) flashViaEsptool(
	ctx context.Context,
	req core.FlashRequest,
	emit func(stage string, pct int, msg string, done bool, errStr string),
) error {
	binPath, err := exec.LookPath("esptool")
	if err != nil {
		binPath, err = exec.LookPath("esptool.py")
		if err != nil {
			return errors.New("esptool not found in PATH; disable fallback to use built-in pure-Go SLIP flasher")
		}
	}

	baud := req.BaudRate
	if baud == 0 {
		baud = 460800
	}
	offsetHex := fmt.Sprintf("0x%X", req.Offset)
	chip := req.BoardID
	if chip == "" || chip == "custom" {
		chip = "auto"
	}

	args := []string{
		"--chip", chip,
		"--port", req.PortOrMount,
		"--baud", fmt.Sprintf("%d", baud),
		"write_flash", offsetHex, req.FirmwarePath,
	}

	emit("write", 25, fmt.Sprintf("Running %s on %s...", filepath.Base(binPath), req.PortOrMount), false, "")
	cmd := exec.CommandContext(ctx, binPath, args...)
	out, runErr := cmd.CombinedOutput()
	if runErr != nil {
		msg := strings.TrimSpace(string(out))
		if len(msg) > 280 {
			msg = msg[len(msg)-280:]
		}
		return fmt.Errorf("esptool failed: %v (%s)", runErr, msg)
	}
	emit("done", 100, fmt.Sprintf("esptool flashed %s cleanly.", filepath.Base(req.FirmwarePath)), true, "")
	return nil
}

// FlashStreamSLIP exposes the pure-Go SLIP engine over an arbitrary ReadWriter (used for unit testing).
func FlashStreamSLIP(
	ctx context.Context,
	rw io.ReadWriter,
	boardID string,
	firmware []byte,
	offset uint32,
	onProgress func(stage string, pct int, msg string),
) error {
	return espSLIPFlash(ctx, rw, boardID, firmware, offset, onProgress)
}

// readFirmwareImage reads a regular file of at most core.MaxFirmwareImageBytes
// (refuses devices/FIFOs such as /dev/zero and oversized files).
func readFirmwareImage(path string) ([]byte, error) {
	st, err := os.Stat(path)
	if err != nil {
		return nil, err
	}
	if !st.Mode().IsRegular() {
		return nil, fmt.Errorf("%s is not a regular file", path)
	}
	if st.Size() > core.MaxFirmwareImageBytes {
		return nil, fmt.Errorf("%s is %d bytes, larger than the %d byte limit", path, st.Size(), core.MaxFirmwareImageBytes)
	}
	f, err := os.Open(path)
	if err != nil {
		return nil, err
	}
	defer func() { _ = f.Close() }()
	return io.ReadAll(io.LimitReader(f, core.MaxFirmwareImageBytes+1))
}
