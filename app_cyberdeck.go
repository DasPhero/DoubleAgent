package main

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"

	"doubleagent/backend/core"
	"doubleagent/backend/cyberdeck"
	"doubleagent/backend/flasher"
	"doubleagent/backend/sdr"
	"doubleagent/backend/wireless"
)

func (a *App) ensureCyberdeck() *cyberdeck.Manager {
	a.mu.Lock()
	defer a.mu.Unlock()
	if a.cyberdeckMgr == nil {
		a.cyberdeckMgr = cyberdeck.NewManager(cyberdeck.EventCallbacks{
			OnStatus: func(info core.DeckDeviceInfo) {
				a.emit(a.ctx, "cyberdeck:status", info)
			},
			OnSignal: func(capture core.SignalCapture) {
				a.emit(a.ctx, "cyberdeck:signal", capture)
			},
		})
	}
	return a.cyberdeckMgr
}

func (a *App) getQuickhacksFilePath() string {
	a.mu.Lock()
	custom := a.quickhacksFilePath
	if custom == "" {
		custom = a.templatesDirPath
	}
	a.mu.Unlock()
	return core.ResolveManagedJSONFilePath(custom, core.QuickhacksFileName)
}

func randomQuickhackID(prefix string) string {
	b := make([]byte, 6)
	_, _ = rand.Read(b)
	return prefix + "-" + hex.EncodeToString(b)
}

// ListCyberdeckBoards returns the factual hardware specifications for all supported DA-Deck boards (F-50).
func (a *App) ListCyberdeckBoards() []core.BoardSpec {
	return core.ListCyberdeckBoards()
}

// GetCyberdeckStatus returns the active DA-BRIDGE deck connection state and slot inventory (F-50).
func (a *App) GetCyberdeckStatus() core.DeckDeviceInfo {
	return a.ensureCyberdeck().Status()
}

// ConnectCyberdeck opens a serial port running DA-BRIDGE v1 firmware and queries board capabilities (F-50).
func (a *App) ConnectCyberdeck(port string, baudRate uint32) (core.DeckDeviceInfo, error) {
	if err := core.ValidateSerialDevicePath(port); err != nil {
		return core.DeckDeviceInfo{}, err
	}
	ctx := a.ctx
	if ctx == nil {
		ctx = context.Background()
	}
	return a.ensureCyberdeck().Connect(ctx, port, baudRate)
}

// ConnectCyberdeckSimulator activates a simulated DA-Deck microcontroller for offline testing (F-50).
func (a *App) ConnectCyberdeckSimulator(boardID string) (core.DeckDeviceInfo, error) {
	return a.ensureCyberdeck().ConnectSimulator(boardID)
}

// DisconnectCyberdeck cleanly closes the active DA-BRIDGE deck connection (F-50).
func (a *App) DisconnectCyberdeck() error {
	return a.ensureCyberdeck().Disconnect()
}

// ValidateCyberdeckPinout checks a GPIO assignment map against board hardware rules (F-50).
func (a *App) ValidateCyberdeckPinout(boardID string, pins map[string]int) []core.PinValidationIssue {
	return core.ValidateBoardPinout(boardID, pins)
}

// ApplyCyberdeckPinout validates and persists a GPIO pinout to the connected board's NVS flash (F-50).
func (a *App) ApplyCyberdeckPinout(pins map[string]int) (core.DeckDeviceInfo, error) {
	ctx := a.ctx
	if ctx == nil {
		ctx = context.Background()
	}
	return a.ensureCyberdeck().ApplyPinout(ctx, pins)
}

// StartCyberdeckCapture arms signal capture on the connected DA-Deck microcontroller (F-50).
func (a *App) StartCyberdeckCapture(kind string, params map[string]string) error {
	ctx := a.ctx
	if ctx == nil {
		ctx = context.Background()
	}
	return a.ensureCyberdeck().StartCapture(ctx, core.SignalKind(strings.ToLower(strings.TrimSpace(kind))), params)
}

// StopCyberdeckCapture disarms active signal capture on the connected deck (F-50).
func (a *App) StopCyberdeckCapture() error {
	ctx := a.ctx
	if ctx == nil {
		ctx = context.Background()
	}
	return a.ensureCyberdeck().StopCapture(ctx)
}

// ReplayCyberdeckCapture transmits a captured IR or Sub-GHz signal through the connected deck (F-50).
func (a *App) ReplayCyberdeckCapture(capture core.SignalCapture, repeats int) error {
	ctx := a.ctx
	if ctx == nil {
		ctx = context.Background()
	}
	return a.ensureCyberdeck().ReplayCapture(ctx, capture, repeats)
}

// UploadCyberdeckSlot stores a quickhack in an onboard microcontroller flash slot (F-50).
func (a *App) UploadCyberdeckSlot(slot int, qh core.QuickhackItem) (core.DeckDeviceInfo, error) {
	ctx := a.ctx
	if ctx == nil {
		ctx = context.Background()
	}
	return a.ensureCyberdeck().UploadSlot(ctx, slot, qh)
}

// DeleteCyberdeckSlot clears an onboard microcontroller flash slot (F-50).
func (a *App) DeleteCyberdeckSlot(slot int) (core.DeckDeviceInfo, error) {
	ctx := a.ctx
	if ctx == nil {
		ctx = context.Background()
	}
	return a.ensureCyberdeck().DeleteSlot(ctx, slot)
}

// TriggerCyberdeckSlot triggers a quickhack stored in a microcontroller flash slot (F-50).
func (a *App) TriggerCyberdeckSlot(slot int) error {
	ctx := a.ctx
	if ctx == nil {
		ctx = context.Background()
	}
	return a.ensureCyberdeck().TriggerSlot(ctx, slot)
}

// ListCyberdeckRecentCaptures returns recent live captures received from the connected deck (F-50).
func (a *App) ListCyberdeckRecentCaptures() []core.SignalCapture {
	return a.ensureCyberdeck().ListRecentCaptures()
}

// DiffCyberdeckCaptures compares two raw timing captures for protocol and pulse similarity (F-50).
func (a *App) DiffCyberdeckCaptures(aCap, bCap core.SignalCapture) core.PulseDiffResult {
	return core.DiffSignalCaptures(aCap, bCap)
}

// GenerateCyberdeckCode deterministically generates DA-BRIDGE JSON, Arduino .ino, and Flipper exports (F-50).
func (a *App) GenerateCyberdeckCode(qh core.QuickhackItem, boardID string, pins map[string]int) core.QuickhackCodeBundle {
	return core.GenerateQuickhackCode(qh, boardID, pins)
}

// SimulateCyberdeckIRCapture injects a realistic decoded NEC IR capture when running in simulator mode (F-50).
func (a *App) SimulateCyberdeckIRCapture(addressHex, commandHex string) (core.SignalCapture, error) {
	mgr := a.ensureCyberdeck()
	st := mgr.Status()
	if !st.Connected || !st.Simulated {
		return core.SignalCapture{}, errors.New("simulator deck must be connected to inject simulated IR captures")
	}

	parseByte := func(s string, fallback uint8) uint8 {
		clean := strings.TrimPrefix(strings.TrimSpace(strings.ToLower(s)), "0x")
		if clean == "" {
			return fallback
		}
		v, err := strconv.ParseUint(clean, 16, 8)
		if err != nil {
			return fallback
		}
		return uint8(v)
	}

	addr := parseByte(addressHex, 0x00)
	cmd := parseByte(commandHex, 0x45)
	cap := core.NormalizeSignalCapture(core.SignalCapture{
		ID:           randomQuickhackID("cap"),
		Kind:         core.SignalIR,
		Name:         fmt.Sprintf("IR NEC 0x%02X / 0x%02X", addr, cmd),
		CapturedAt:   time.Now().UTC().Format(time.RFC3339),
		BoardID:      st.BoardID,
		Source:       "deck",
		CarrierHz:    38000,
		RawTimingsUS: core.EncodeNECPulseTimings(addr, cmd),
	})
	mgr.InjectSimulatedCapture(cap)
	return cap, nil
}

// ListQuickhacks returns built-in quickhacks merged with saved custom quickhacks from Vault (and external JSON) (F-50).
func (a *App) ListQuickhacks() ([]core.QuickhackItem, error) {
	builtins := core.DefaultBuiltInQuickhacks()
	byID := make(map[string]core.QuickhackItem, len(builtins)+16)
	order := make([]string, 0, len(builtins)+16)

	for _, b := range builtins {
		byID[b.ID] = b
		order = append(order, b.ID)
	}

	// Merge optional external JSON quickhacks first
	if extItems, err := core.LoadQuickhacksFromFile(a.getQuickhacksFilePath()); err == nil {
		for _, item := range extItems {
			if item.ID == "" {
				continue
			}
			if _, exists := byID[item.ID]; !exists {
				order = append(order, item.ID)
			}
			byID[item.ID] = item
		}
	}

	// Vault entries take precedence when unlocked
	if a.vaultStore != nil && !a.vaultStore.IsLocked() {
		if payload, err := a.vaultStore.GetPayload(); err == nil {
			for _, item := range payload.Quickhacks {
				if item.ID == "" {
					continue
				}
				if _, exists := byID[item.ID]; !exists {
					order = append(order, item.ID)
				}
				byID[item.ID] = item
			}
		}
	}

	out := make([]core.QuickhackItem, 0, len(order))
	for _, id := range order {
		out = append(out, byID[id])
	}
	return out, nil
}

// SaveQuickhack persists a custom quickhack into the encrypted Vault, or into the plaintext
// quickhacks.json buffer while the vault is locked (migrated on unlock) (F-50).
func (a *App) SaveQuickhack(qh core.QuickhackItem) (core.QuickhackItem, error) {
	if err := core.ValidateQuickhack(qh); err != nil {
		return core.QuickhackItem{}, err
	}
	if strings.TrimSpace(qh.ID) == "" {
		qh.ID = randomQuickhackID("qh")
	}
	qh.BuiltIn = false
	qh.UpdatedAt = time.Now().UTC().Format(time.RFC3339)
	if qh.Capture != nil {
		norm := core.NormalizeSignalCapture(*qh.Capture)
		qh.Capture = &norm
	}
	if qh.Category == "" {
		qh.Category = strings.ToUpper(string(qh.Kind))
	}

	ctx := a.ctx
	if ctx == nil {
		ctx = context.Background()
	}

	savedVault := false
	if a.vaultStore != nil && !a.vaultStore.IsLocked() {
		payload, err := a.vaultStore.GetPayload()
		if err != nil {
			return core.QuickhackItem{}, err
		}
		replaced := false
		for i := range payload.Quickhacks {
			if payload.Quickhacks[i].ID == qh.ID {
				payload.Quickhacks[i] = qh
				replaced = true
				break
			}
		}
		if !replaced {
			payload.Quickhacks = append(payload.Quickhacks, qh)
		}
		if err := a.vaultStore.SavePayload(ctx, payload); err != nil {
			return core.QuickhackItem{}, err
		}
		savedVault = true
	}

	// quickhacks.json is only a plaintext buffer while the vault is locked; it is
	// migrated into the vault on unlock (migrateQuickhacksIntoVault).
	if !savedVault {
		extPath := a.getQuickhacksFilePath()
		extItems, _ := core.LoadQuickhacksFromFile(extPath)
		replacedExt := false
		for i := range extItems {
			if extItems[i].ID == qh.ID {
				extItems[i] = qh
				replacedExt = true
				break
			}
		}
		if !replacedExt {
			extItems = append(extItems, qh)
		}
		if err := core.SaveQuickhacksToFile(extPath, extItems); err != nil {
			return core.QuickhackItem{}, err
		}
	}

	a.emit(a.ctx, "cyberdeck:quickhacks-updated", qh.ID)
	return qh, nil
}

// DeleteQuickhack removes a custom quickhack from the Vault and the locked-vault JSON buffer (F-50).
func (a *App) DeleteQuickhack(id string) error {
	id = strings.TrimSpace(id)
	if id == "" {
		return errors.New("quickhack id is required")
	}
	ctx := a.ctx
	if ctx == nil {
		ctx = context.Background()
	}

	if a.vaultStore != nil && !a.vaultStore.IsLocked() {
		payload, err := a.vaultStore.GetPayload()
		if err == nil {
			filtered := make([]core.QuickhackItem, 0, len(payload.Quickhacks))
			for _, item := range payload.Quickhacks {
				if item.ID != id {
					filtered = append(filtered, item)
				}
			}
			payload.Quickhacks = filtered
			if saveErr := a.vaultStore.SavePayload(ctx, payload); saveErr != nil {
				return saveErr
			}
		}
	}

	extPath := a.getQuickhacksFilePath()
	removedExt := false
	if extItems, err := core.LoadQuickhacksFromFile(extPath); err == nil {
		filtered := make([]core.QuickhackItem, 0, len(extItems))
		for _, item := range extItems {
			if item.ID != id {
				filtered = append(filtered, item)
			} else {
				removedExt = true
			}
		}
		if removedExt {
			if err := core.SaveQuickhacksToFile(extPath, filtered); err != nil {
				return err
			}
		}
	}
	// A vault entry cannot be removed while locked; pretending success made it
	// reappear on the next unlock.
	if !removedExt && (a.vaultStore == nil || a.vaultStore.IsLocked()) {
		return errors.New("unlock the vault to delete this quickhack")
	}

	a.emit(a.ctx, "cyberdeck:quickhacks-updated", id)
	return nil
}

// migrateQuickhacksIntoVault moves quickhacks saved while the vault was locked
// from the plaintext buffer into the vault (newer UpdatedAt wins) and empties
// the buffer. Called after every successful unlock (F-50).
func (a *App) migrateQuickhacksIntoVault(ctx context.Context) error {
	if a.vaultStore == nil || a.vaultStore.IsLocked() {
		return nil
	}
	extPath := a.getQuickhacksFilePath()
	extItems, err := core.LoadQuickhacksFromFile(extPath)
	if err != nil || len(extItems) == 0 {
		return nil
	}
	payload, err := a.vaultStore.GetPayload()
	if err != nil {
		return err
	}
	index := make(map[string]int, len(payload.Quickhacks))
	for i, item := range payload.Quickhacks {
		index[item.ID] = i
	}
	for _, item := range extItems {
		if strings.TrimSpace(item.ID) == "" || item.BuiltIn {
			continue
		}
		if i, ok := index[item.ID]; ok {
			if item.UpdatedAt > payload.Quickhacks[i].UpdatedAt { // RFC3339 UTC sorts lexically
				payload.Quickhacks[i] = item
			}
			continue
		}
		index[item.ID] = len(payload.Quickhacks)
		payload.Quickhacks = append(payload.Quickhacks, item)
	}
	if err := a.vaultStore.SavePayload(ctx, payload); err != nil {
		return err
	}
	if err := core.SaveQuickhacksToFile(extPath, []core.QuickhackItem{}); err != nil {
		return err
	}
	a.emit(a.ctx, "cyberdeck:quickhacks-updated", "")
	return nil
}

// ListDeckPinoutProfiles returns saved board pinout profiles from the encrypted Vault (F-50).
func (a *App) ListDeckPinoutProfiles() ([]core.BoardPinoutProfile, error) {
	if a.vaultStore == nil || a.vaultStore.IsLocked() {
		return []core.BoardPinoutProfile{}, nil
	}
	payload, err := a.vaultStore.GetPayload()
	if err != nil {
		return nil, err
	}
	out := make([]core.BoardPinoutProfile, len(payload.DeckPinouts))
	copy(out, payload.DeckPinouts)
	return out, nil
}

// SaveDeckPinoutProfile validates and saves a custom GPIO pinout profile in the encrypted Vault (F-50).
func (a *App) SaveDeckPinoutProfile(profile core.BoardPinoutProfile) (core.BoardPinoutProfile, error) {
	if strings.TrimSpace(profile.Name) == "" {
		return core.BoardPinoutProfile{}, errors.New("pinout profile name is required")
	}
	issues := core.ValidateBoardPinout(profile.BoardID, profile.Pins)
	if core.HasBlockingPinErrors(issues) {
		return core.BoardPinoutProfile{}, fmt.Errorf("pinout validation failed: %s", issues[0].Message)
	}
	if a.vaultStore == nil || a.vaultStore.IsLocked() {
		return core.BoardPinoutProfile{}, core.ErrVaultLocked
	}
	if strings.TrimSpace(profile.ID) == "" {
		profile.ID = randomQuickhackID("pin")
	}
	profile.UpdatedAt = time.Now().UTC().Format(time.RFC3339)

	ctx := a.ctx
	if ctx == nil {
		ctx = context.Background()
	}
	payload, err := a.vaultStore.GetPayload()
	if err != nil {
		return core.BoardPinoutProfile{}, err
	}
	replaced := false
	for i := range payload.DeckPinouts {
		if payload.DeckPinouts[i].ID == profile.ID {
			payload.DeckPinouts[i] = profile
			replaced = true
			break
		}
	}
	if !replaced {
		payload.DeckPinouts = append(payload.DeckPinouts, profile)
	}
	if err := a.vaultStore.SavePayload(ctx, payload); err != nil {
		return core.BoardPinoutProfile{}, err
	}
	return profile, nil
}

// DeleteDeckPinoutProfile removes a saved pinout profile from the encrypted Vault (F-50).
func (a *App) DeleteDeckPinoutProfile(id string) error {
	if a.vaultStore == nil || a.vaultStore.IsLocked() {
		return core.ErrVaultLocked
	}
	ctx := a.ctx
	if ctx == nil {
		ctx = context.Background()
	}
	payload, err := a.vaultStore.GetPayload()
	if err != nil {
		return err
	}
	filtered := make([]core.BoardPinoutProfile, 0, len(payload.DeckPinouts))
	for _, p := range payload.DeckPinouts {
		if p.ID != id {
			filtered = append(filtered, p)
		}
	}
	payload.DeckPinouts = filtered
	return a.vaultStore.SavePayload(ctx, payload)
}

// ExportQuickhackCodeToFile prompts for a save path and writes generated code/export content to disk (F-50).
func (a *App) ExportQuickhackCodeToFile(defaultName, content string) (string, error) {
	defaultName = strings.TrimSpace(defaultName)
	if defaultName == "" {
		defaultName = "quickhack.ino"
	}
	ext := strings.ToLower(filepath.Ext(defaultName))
	var filters []UIFileFilter
	switch ext {
	case ".ino":
		filters = []UIFileFilter{{DisplayName: "Arduino Sketch (*.ino)", Pattern: "*.ino"}}
	case ".ir":
		filters = []UIFileFilter{{DisplayName: "Infrared Signal (*.ir)", Pattern: "*.ir"}}
	case ".sub":
		filters = []UIFileFilter{{DisplayName: "Sub-GHz Signal (*.sub)", Pattern: "*.sub"}}
	case ".json":
		filters = []UIFileFilter{{DisplayName: "DA-BRIDGE JSON (*.json)", Pattern: "*.json"}}
	default:
		filters = []UIFileFilter{{DisplayName: "All Files (*.*)", Pattern: "*.*"}}
	}

	targetPath, err := a.getUIHost().SaveFileDialog(a.ctx, "Export Cyberdeck Quickhack", defaultName, filters)
	if err != nil {
		return "", err
	}
	if strings.TrimSpace(targetPath) == "" {
		return "", nil
	}
	if err := os.WriteFile(targetPath, []byte(content), 0o600); err != nil {
		return "", fmt.Errorf("write exported file: %w", err)
	}
	return targetPath, nil
}

// --- Phase 2: Pure-Go Flasher & Host/F-49 RTL-SDR Engine (F-50) ---

func (a *App) ensureFlasher() *flasher.Manager {
	a.mu.Lock()
	defer a.mu.Unlock()
	if a.flasherMgr == nil {
		a.flasherMgr = flasher.NewManager()
	}
	return a.flasherMgr
}

func (a *App) ensureSdrEngine() *sdr.Engine {
	a.mu.Lock()
	defer a.mu.Unlock()
	if a.sdrEngine == nil {
		a.sdrEngine = sdr.NewEngine(sdr.Callbacks{
			OnSpectrum: func(frame core.SdrSpectrumFrame) {
				a.emit(a.ctx, "cyberdeck:sdr-spectrum", frame)
			},
			OnPacket: func(pkt core.SdrDecodedPacket) {
				a.emit(a.ctx, "cyberdeck:sdr-packet", pkt)
			},
			OnStatus: func(st core.SdrStatus) {
				a.emit(a.ctx, "cyberdeck:sdr-status", st)
			},
		})
	}
	return a.sdrEngine
}

// DetectFlashTargets lists mounted RP2040 UF2 drives (RPI-RP2) and serial COM/TTY ports for flashing (F-50).
func (a *App) DetectFlashTargets() ([]core.FlashTargetInfo, error) {
	return a.ensureFlasher().DetectTargets()
}

// ListFirmwareImages lists local .bin and .uf2 firmware images from the managed firmware folder and build outputs (F-50).
func (a *App) ListFirmwareImages() ([]core.FirmwareImageInfo, error) {
	return a.ensureFlasher().ListFirmwareImages("")
}

// BrowseFirmwareFile opens a native file picker for .bin or .uf2 microcontroller firmware images (F-50).
func (a *App) BrowseFirmwareFile() (string, error) {
	return a.getUIHost().OpenFileDialog(a.ctx, "Select Microcontroller Firmware (.bin / .uf2)", []UIFileFilter{
		{DisplayName: "Microcontroller Firmware (*.bin;*.uf2)", Pattern: "*.bin;*.uf2"},
		{DisplayName: "All Files (*.*)", Pattern: "*.*"},
	})
}

// FlashCyberdeckFirmware flashes a .uf2 (RP2040) or .bin (ESP32/ESP32-C6/ESP8266) image and streams progress events (F-50).
func (a *App) FlashCyberdeckFirmware(req core.FlashRequest) error {
	// Release active deck serial connection if flashing the same port
	st := a.ensureCyberdeck().Status()
	if st.Connected && !st.Simulated && strings.EqualFold(st.Port, strings.TrimSpace(req.PortOrMount)) {
		_ = a.ensureCyberdeck().Disconnect()
	}

	ctx := a.ctx
	if ctx == nil {
		ctx = context.Background()
	}
	return a.ensureFlasher().Flash(ctx, req, func(ev core.FlashProgressEvent) {
		a.emit(a.ctx, "cyberdeck:flash-progress", ev)
	})
}

// DetectSdrTools checks for rtl_433, rtl_sdr, and rtl_tcp on the local host or F-49 Remote Daemon (F-50).
func (a *App) DetectSdrTools() core.SdrToolStatus {
	return a.ensureSdrEngine().DetectTools()
}

// GetSdrStatus returns current spectrum and rtl_433 streaming state (F-50).
func (a *App) GetSdrStatus() core.SdrStatus {
	return a.ensureSdrEngine().Status()
}

// StartSdrSpectrum starts live wideband IQ FFT spectrum/waterfall streaming (rtl_sdr, rtl_tcp, or sim) (F-50).
func (a *App) StartSdrSpectrum(cfg core.SdrSpectrumConfig) error {
	ctx := a.ctx
	if ctx == nil {
		ctx = context.Background()
	}
	return a.ensureSdrEngine().StartSpectrum(ctx, cfg)
}

// StopSdrSpectrum stops any running SDR spectrum stream (F-50).
func (a *App) StopSdrSpectrum() error {
	return a.ensureSdrEngine().StopSpectrum()
}

// ExtractSdrChannelOOK isolates a specific frequency from the wideband IQ stream, extracts OOK pulses,
// and forwards the normalized Sub-GHz capture into Cyberdeck's Pulse Analyzer (F-50).
func (a *App) ExtractSdrChannelOOK(req core.SdrExtractRequest) (core.SignalCapture, error) {
	ctx := a.ctx
	if ctx == nil {
		ctx = context.Background()
	}
	cap, err := a.ensureSdrEngine().ExtractChannelOOK(ctx, req)
	if err != nil {
		return core.SignalCapture{}, err
	}
	a.ensureCyberdeck().InjectSimulatedCapture(cap)
	return cap, nil
}

// StartSdrRtl433 launches a supervised rtl_433 JSON auto-decoder on the requested frequency (F-50).
func (a *App) StartSdrRtl433(freqMHz float64) error {
	ctx := a.ctx
	if ctx == nil {
		ctx = context.Background()
	}
	return a.ensureSdrEngine().StartRtl433(ctx, freqMHz)
}

// StartSdrRtl433WithSource launches rtl_433 on the selected source ("sim", "rtl_tcp", or "rtl_sdr") (F-50).
func (a *App) StartSdrRtl433WithSource(freqMHz float64, source string, tcpAddr string) error {
	ctx := a.ctx
	if ctx == nil {
		ctx = context.Background()
	}
	return a.ensureSdrEngine().StartRtl433WithSource(ctx, freqMHz, source, tcpAddr)
}

// StopSdrRtl433 stops the running rtl_433 auto-decoder subprocess (F-50).
func (a *App) StopSdrRtl433() error {
	return a.ensureSdrEngine().StopRtl433()
}

// ListSdrDecodedPackets returns recent packets decoded by rtl_433 (F-50).
func (a *App) ListSdrDecodedPackets() []core.SdrDecodedPacket {
	return a.ensureSdrEngine().ListDecodedPackets()
}

// ImportFlipperSubFile parses a Flipper SubGhz RAW (.sub) string and loads it into Cyberdeck captures (F-50).
func (a *App) ImportFlipperSubFile(raw string) (core.SignalCapture, error) {
	cap, err := core.ParseFlipperSubFile(raw)
	if err != nil {
		return core.SignalCapture{}, err
	}
	cap.ID = randomQuickhackID("cap")
	cap.CapturedAt = time.Now().UTC().Format(time.RFC3339)
	a.ensureCyberdeck().InjectSimulatedCapture(cap)
	return cap, nil
}

// --- Phase 3: Multi-Channel Logic Analyzer, Hardware Buses & USB-HID (F-50) ---

// RunCyberdeckLogicCapture acquires 8-16 channel digital logic samples from RP2040/DA-Deck hardware (F-50).
func (a *App) RunCyberdeckLogicCapture(req core.LogicCaptureRequest) (core.LogicCaptureResult, error) {
	ctx := a.ctx
	if ctx == nil {
		ctx = context.Background()
	}
	return a.ensureCyberdeck().RunLogicCapture(ctx, req)
}

// DecodeCyberdeckLogic applies a pure-Go protocol decoder (UART, I2C, SPI) over captured digital logic samples (F-50).
func (a *App) DecodeCyberdeckLogic(res core.LogicCaptureResult, proto string, chA, chB, chC, baudRate int) []core.DecodedBusFrame {
	switch strings.ToUpper(strings.TrimSpace(proto)) {
	case "UART":
		return core.DecodeLogicUART(res.Samples, res.SampleRateHz, chA, baudRate)
	case "I2C":
		return core.DecodeLogicI2C(res.Samples, chA, chB)
	case "SPI":
		return core.DecodeLogicSPI(res.Samples, chA, chB, chC)
	case "WIEGAND":
		return core.DecodeLogicWiegand(res.Samples, res.SampleRateHz, chA, chB)
	default:
		return nil
	}
}

// RunCyberdeckOneWireScan lists 1-Wire ROM IDs (iButtons, DS18B20, ...) on the deck's onewire pin (F-50).
func (a *App) RunCyberdeckOneWireScan() (core.BusOneWireScanResult, error) {
	ctx := a.ctx
	if ctx == nil {
		ctx = context.Background()
	}
	return a.ensureCyberdeck().RunBusOneWireScan(ctx)
}

// RunCyberdeckI2CScan sweeps 7-bit I2C addresses (0x08..0x77) on the connected deck (F-50).
func (a *App) RunCyberdeckI2CScan() (core.BusI2CScanResult, error) {
	ctx := a.ctx
	if ctx == nil {
		ctx = context.Background()
	}
	return a.ensureCyberdeck().RunBusI2CScan(ctx)
}

// RunCyberdeckSpiTransfer executes a full-duplex SPI hex byte transfer on the connected deck (F-50).
func (a *App) RunCyberdeckSpiTransfer(req core.BusSpiTransferRequest) (core.BusSpiTransferResult, error) {
	ctx := a.ctx
	if ctx == nil {
		ctx = context.Background()
	}
	return a.ensureCyberdeck().RunBusSpiTransfer(ctx, req)
}

// SetCyberdeckGpio configures a board GPIO pin as input/output and returns its live level (F-50).
func (a *App) SetCyberdeckGpio(pin int, mode string, value int) (core.GpioPinState, error) {
	ctx := a.ctx
	if ctx == nil {
		ctx = context.Background()
	}
	return a.ensureCyberdeck().SetGpioPin(ctx, pin, mode, value)
}

// SetCyberdeckPwm configures a hardware PWM / servo signal on a board GPIO pin (F-50).
func (a *App) SetCyberdeckPwm(cfg core.PwmConfig) error {
	ctx := a.ctx
	if ctx == nil {
		ctx = context.Background()
	}
	return a.ensureCyberdeck().SetPwmOutput(ctx, cfg)
}

// ExecuteCyberdeckHidMacro runs an armed USB-HID macro on a connected Raspberry Pi Pico (F-50).
func (a *App) ExecuteCyberdeckHidMacro(req core.HidMacroRequest) error {
	ctx := a.ctx
	if ctx == nil {
		ctx = context.Background()
	}
	return a.ensureCyberdeck().ExecuteHidMacro(ctx, req)
}

// --- Phase 4: 125 kHz LF-RFID & 13.56 MHz HF-NFC Read/Write Inspector (F-50) ---

// ReadCyberdeckRfid125k reads one 125 kHz EM4100 tag (e.g., RDM6300 UART) and verifies its XOR checksum (F-50).
func (a *App) ReadCyberdeckRfid125k() (core.RfidNfcTag, error) {
	ctx := a.ctx
	if ctx == nil {
		ctx = context.Background()
	}
	return a.ensureCyberdeck().ReadRfid125k(ctx)
}

// WriteCyberdeckRfid125k writes a 5-byte EM4100 UID to a writable 125 kHz T5577 blank tag (F-50).
func (a *App) WriteCyberdeckRfid125k(req core.RfidWriteRequest) (core.RfidNfcTag, error) {
	ctx := a.ctx
	if ctx == nil {
		ctx = context.Background()
	}
	return a.ensureCyberdeck().WriteRfid125k(ctx, req)
}

// ReadCyberdeckNfcTag reads a 13.56 MHz ISO 14443A / NTAG / MIFARE tag via PN532 and decodes NDEF (F-50).
func (a *App) ReadCyberdeckNfcTag() (core.RfidNfcTag, error) {
	ctx := a.ctx
	if ctx == nil {
		ctx = context.Background()
	}
	return a.ensureCyberdeck().ReadNfcTag(ctx)
}

// WriteCyberdeckNfcNdef encodes and writes a verified NDEF URI/Text/Raw record via PN532 (F-50).
func (a *App) WriteCyberdeckNfcNdef(req core.NfcWriteNdefRequest) (core.RfidNfcTag, error) {
	ctx := a.ctx
	if ctx == nil {
		ctx = context.Background()
	}
	return a.ensureCyberdeck().WriteNfcNdef(ctx, req)
}

// ParseRdm6300RawFrame parses and checksum-validates a raw RDM6300 125 kHz frame string (F-50).
func (a *App) ParseRdm6300RawFrame(raw string) (core.RfidNfcTag, error) {
	return core.ParseRdm6300Frame(raw)
}

// --- Phase 5: Bluetooth/BLE GATT, ESP32-C6 802.15.4 & Dual-Band Wi-Fi Posture Audit (F-50) ---

// DetectWirelessHostTools lists available Linux wireless/Bluetooth interfaces locally or over F-49 (F-50).
func (a *App) DetectWirelessHostTools() core.WirelessHostStatus {
	return wireless.DetectHostTools()
}

// RunCyberdeckWifiAudit executes a read-only Wi-Fi security posture survey via "deck", "host" (Linux/F-49), or "sim" (F-50).
func (a *App) RunCyberdeckWifiAudit(source string, iface string) (core.WifiAuditSummary, error) {
	ctx := a.ctx
	if ctx == nil {
		ctx = context.Background()
	}
	switch strings.ToLower(strings.TrimSpace(source)) {
	case "host", "linux", "linux-iw":
		return wireless.ScanHostWifi(ctx, iface)
	case "sim":
		return cyberdeck.SimulatedWifiAudit("host"), nil
	default:
		return a.ensureCyberdeck().ScanDeckWifi(ctx)
	}
}

// FormatCyberdeckWifiReport renders a Wi-Fi posture audit summary as Markdown for Evidence/Notes export (F-50).
func (a *App) FormatCyberdeckWifiReport(summary core.WifiAuditSummary) string {
	return core.FormatWifiAuditReportMarkdown(summary)
}

// RunCyberdeckWifiDeauth transmits authorized, confirmation-gated 802.11 deauthentication frames
// against a target AP via a connected ESP32 / ESP32-C6 / ESP8266 deck (F-50 Phase 6). Because it is
// bound on *App it is automatically available over the F-49 Remote Daemon RPC against USB hardware
// attached to a remote Linux host.
func (a *App) RunCyberdeckWifiDeauth(req core.WifiDeauthRequest) (core.WifiDeauthResult, error) {
	ctx := a.ctx
	if ctx == nil {
		ctx = context.Background()
	}
	return a.ensureCyberdeck().DeauthDeckWifi(ctx, req)
}

// RunCyberdeckBleScan scans nearby BLE peripherals via connected ESP32/C6 deck or host Linux HCI (F-50).
func (a *App) RunCyberdeckBleScan(source string, durationS int) ([]core.BleDeviceEntry, error) {
	ctx := a.ctx
	if ctx == nil {
		ctx = context.Background()
	}
	if strings.EqualFold(strings.TrimSpace(source), "host") {
		return wireless.ScanHostBluetooth(ctx)
	}
	return a.ensureCyberdeck().ScanDeckBle(ctx, durationS)
}

// InspectCyberdeckBleGatt enumerates GATT services/characteristics on an authorized BLE device (F-50).
func (a *App) InspectCyberdeckBleGatt(address string) ([]core.BleGattCharacteristic, error) {
	ctx := a.ctx
	if ctx == nil {
		ctx = context.Background()
	}
	return a.ensureCyberdeck().InspectDeckBleGatt(ctx, address)
}

// WriteCyberdeckBleGatt writes verified hex bytes to a writable BLE GATT characteristic (F-50).
func (a *App) WriteCyberdeckBleGatt(req core.BleGattWriteRequest) error {
	ctx := a.ctx
	if ctx == nil {
		ctx = context.Background()
	}
	return a.ensureCyberdeck().WriteDeckBleGatt(ctx, req)
}

// RunCyberdeckZigbeeScan sweeps IEEE 802.15.4 channels 11..26 on a connected ESP32-C6 deck (F-50).
func (a *App) RunCyberdeckZigbeeScan() (core.ZigbeeScanResult, error) {
	ctx := a.ctx
	if ctx == nil {
		ctx = context.Background()
	}
	return a.ensureCyberdeck().ScanDeckZigbee(ctx)
}

// --- UX & Firmware Polish: Pulse Trim, Wideband SDR Sweep & PN532 MIFARE Classic / Magic Cards (F-50) ---

// TrimCyberdeckCapture crops a raw microsecond pulse capture to [startIdx..endIdx] and re-decodes protocols (F-50).
func (a *App) TrimCyberdeckCapture(cap core.SignalCapture, startIdx, endIdx int) (core.SignalCapture, error) {
	trimmed, err := core.TrimSignalCapture(cap, startIdx, endIdx)
	if err != nil {
		return core.SignalCapture{}, err
	}
	trimmed.ID = randomQuickhackID("cap")
	trimmed.CapturedAt = time.Now().UTC().Format(time.RFC3339)
	a.ensureCyberdeck().InjectSimulatedCapture(trimmed)
	return trimmed, nil
}

// AutoTrimCyberdeckCapture strips leading/trailing idle noise gaps and glitches from a pulse capture (F-50).
func (a *App) AutoTrimCyberdeckCapture(cap core.SignalCapture) (core.SignalCapture, error) {
	trimmed, err := core.AutoTrimSignalCapture(cap)
	if err != nil {
		return core.SignalCapture{}, err
	}
	trimmed.ID = randomQuickhackID("cap")
	trimmed.CapturedAt = time.Now().UTC().Format(time.RFC3339)
	a.ensureCyberdeck().InjectSimulatedCapture(trimmed)
	return trimmed, nil
}

// RunSdrSweep executes a stepped RTL-SDR wideband range sweep across arbitrary start..stop MHz (F-50).
func (a *App) RunSdrSweep(cfg core.SdrSweepConfig) (core.SdrSweepResult, error) {
	ctx := a.ctx
	if ctx == nil {
		ctx = context.Background()
	}
	return a.ensureSdrEngine().RunSweep(ctx, cfg)
}

// ReadCyberdeckMifareClassic probes MIFARE Classic 1K/4K sectors via PN532 using default + custom 6-byte keys (F-50).
func (a *App) ReadCyberdeckMifareClassic(customKeys []string) (core.MifareDumpResult, error) {
	ctx := a.ctx
	if ctx == nil {
		ctx = context.Background()
	}
	return a.ensureCyberdeck().ReadMifareClassic(ctx, customKeys)
}

// WriteCyberdeckMifareMagic writes a BCC-validated Block 0 (and optional sector blocks) to a Magic Card via PN532 (F-50).
func (a *App) WriteCyberdeckMifareMagic(req core.MifareWriteMagicRequest) error {
	ctx := a.ctx
	if ctx == nil {
		ctx = context.Background()
	}
	return a.ensureCyberdeck().WriteMifareMagic(ctx, req)
}

// FormatCyberdeckMifareDump formats a MIFARE Classic sector dump into readable annotated text for Vault/Evidence export (F-50).
func (a *App) FormatCyberdeckMifareDump(dump core.MifareDumpResult) string {
	return core.FormatMifareDumpHex(dump)
}

// --- Phase V2-2: Blind Pin Probe Fingerprinting, Logic Crop & Channel-to-TX Extraction (F-50) ---

// AnalyzeCyberdeckLogicChannels classifies every digital channel in a logic capture (clocks, UART, 38 kHz carriers, OOK/IR bursts) (F-50).
func (a *App) AnalyzeCyberdeckLogicChannels(res core.LogicCaptureResult) []core.LogicChannelFingerprint {
	return core.AnalyzeLogicChannels(res)
}

// CropCyberdeckLogicCapture slices a multi-channel logic capture to [startSample..endSample] and adjusts decoded frame offsets (F-50).
func (a *App) CropCyberdeckLogicCapture(res core.LogicCaptureResult, startSample, endSample int) (core.LogicCaptureResult, error) {
	return core.CropLogicCapture(res, startSample, endSample)
}

// ExtractCyberdeckLogicChannelToSignal converts one logic analyzer channel (with optional 38 kHz wired-IR demodulation) into a TX-ready SignalCapture (F-50).
func (a *App) ExtractCyberdeckLogicChannelToSignal(
	res core.LogicCaptureResult,
	channel int,
	startSample, endSample int,
	targetKind string,
	demodulate38kHz bool,
	name string,
) (core.SignalCapture, error) {
	cap, err := core.ExtractLogicChannelToPulseCapture(
		res,
		channel,
		startSample,
		endSample,
		core.SignalKind(strings.ToLower(strings.TrimSpace(targetKind))),
		demodulate38kHz,
		name,
	)
	if err != nil {
		return core.SignalCapture{}, err
	}
	cap.ID = randomQuickhackID("cap")
	cap.CapturedAt = time.Now().UTC().Format(time.RFC3339)
	a.ensureCyberdeck().InjectSimulatedCapture(cap)
	return cap, nil
}

// --- Phase V2-3: Signal Forge, Multi-Carrier Message Encoder, MIFARE BCC & Unified Bus R/W (F-50) ---

// ForgeCyberdeckProtocolSignal builds a decoded, TX-ready IR or Sub-GHz SignalCapture from protocol fields (F-50).
func (a *App) ForgeCyberdeckProtocolSignal(req core.ForgeProtocolRequest) (core.SignalCapture, error) {
	cap, err := core.ForgeProtocolSignal(req)
	if err != nil {
		return core.SignalCapture{}, err
	}
	cap.ID = randomQuickhackID("cap")
	cap.CapturedAt = time.Now().UTC().Format(time.RFC3339)
	a.ensureCyberdeck().InjectSimulatedCapture(cap)
	return cap, nil
}

// EncodeCyberdeckMessage encodes arbitrary text or hex bytes for Sub-GHz OOK, IR NEC stream, UART, SPI, or NFC NDEF (F-50).
func (a *App) EncodeCyberdeckMessage(req core.EncodeMessageRequest) (core.EncodeMessageResult, error) {
	res, err := core.EncodeMessageForCarrier(req)
	if err != nil {
		return core.EncodeMessageResult{}, err
	}
	if res.Capture != nil {
		res.Capture.ID = randomQuickhackID("cap")
		res.Capture.CapturedAt = time.Now().UTC().Format(time.RFC3339)
		a.ensureCyberdeck().InjectSimulatedCapture(*res.Capture)
	}
	return res, nil
}

// BuildCyberdeckMifareBlock0 computes XOR BCC and builds a validated 16-byte MIFARE Classic Block 0 hex string (F-50).
func (a *App) BuildCyberdeckMifareBlock0(uidHex, sakHex, atqaHex, mfgHex string) (core.MifareBlock0Result, error) {
	return core.BuildMifareBlock0WithBCC(uidHex, sakHex, atqaHex, mfgHex)
}

// RunCyberdeckI2CXfer executes a combined I2C register write-then-read transaction on the connected deck (F-50).
func (a *App) RunCyberdeckI2CXfer(req core.BusI2CXferRequest) (core.BusI2CXferResult, error) {
	ctx := a.ctx
	if ctx == nil {
		ctx = context.Background()
	}
	return a.ensureCyberdeck().RunBusI2CXfer(ctx, req)
}

// RunCyberdeckUartXfer sends raw hex or text bytes over the connected deck's hardware UART and returns any reply (F-50).
func (a *App) RunCyberdeckUartXfer(req core.BusUartXferRequest) (core.BusUartXferResult, error) {
	ctx := a.ctx
	if ctx == nil {
		ctx = context.Background()
	}
	return a.ensureCyberdeck().RunBusUartXfer(ctx, req)
}

// AnalyzeCyberdeckSignalStats computes mark/space timing statistics, duty cycle, and carrier hints for 2 · ANALYZE (F-50).
func (a *App) AnalyzeCyberdeckSignalStats(cap core.SignalCapture) core.SignalTimingStats {
	return core.ComputeSignalTimingStats(cap)
}

// DecodeCyberdeckSignalData translates known IR/Sub-GHz protocols or raw pulses into bits, hex, decimal, and ASCII (F-50).
func (a *App) DecodeCyberdeckSignalData(cap core.SignalCapture, lsbFirst bool, invertBits bool) core.SignalDecodedData {
	return core.DecodeSignalToData(cap, lsbFirst, invertBits)
}

// TransformCyberdeckSignal applies post-processing (invert, demod38k, retarget, redecode) and stores the updated capture (F-50).
func (a *App) TransformCyberdeckSignal(
	cap core.SignalCapture,
	action string,
	targetKind string,
	freqMHz float64,
	modulation string,
) (core.SignalCapture, error) {
	res, err := core.TransformSignalCapture(
		cap,
		action,
		core.SignalKind(strings.ToLower(strings.TrimSpace(targetKind))),
		freqMHz,
		modulation,
	)
	if err != nil {
		return core.SignalCapture{}, err
	}
	res.ID = randomQuickhackID("cap")
	res.CapturedAt = time.Now().UTC().Format(time.RFC3339)
	a.ensureCyberdeck().InjectSimulatedCapture(res)
	return res, nil
}

// AnalyzeCyberdeckSignalStructure detects bursts, repeating frames, preambles, sync gaps, and Te (F-50).
func (a *App) AnalyzeCyberdeckSignalStructure(cap core.SignalCapture, lsbFirst bool, invertBits bool) core.SignalStructureAnalysis {
	return core.AnalyzeSignalStructure(cap, lsbFirst, invertBits)
}

// IsolateCyberdeckSignalFrame crops a capture down to a single clean detected frame and stores it in recent captures (F-50).
func (a *App) IsolateCyberdeckSignalFrame(cap core.SignalCapture, frameIdx int, lsbFirst bool, invertBits bool) (core.SignalCapture, error) {
	iso, err := core.IsolateSignalFrame(cap, frameIdx, lsbFirst, invertBits)
	if err != nil {
		return core.SignalCapture{}, err
	}
	iso.ID = randomQuickhackID("cap")
	iso.CapturedAt = time.Now().UTC().Format(time.RFC3339)
	a.ensureCyberdeck().InjectSimulatedCapture(iso)
	return iso, nil
}

// ExtractCyberdeckUniqueFrames splits a multi-frame or multi-button capture into one capture per unique frame (F-50).
func (a *App) ExtractCyberdeckUniqueFrames(cap core.SignalCapture, lsbFirst bool, invertBits bool) ([]core.SignalCapture, error) {
	frames, err := core.ExtractUniqueSignalFrames(cap, lsbFirst, invertBits)
	if err != nil {
		return nil, err
	}
	now := time.Now().UTC().Format(time.RFC3339)
	for i := range frames {
		frames[i].ID = randomQuickhackID("cap")
		frames[i].CapturedAt = now
		a.ensureCyberdeck().InjectSimulatedCapture(frames[i])
	}
	return frames, nil
}

// DiffCyberdeckSignalBits compares two captures at the bit level, highlighting constant ID bits vs changing key/counter bits (F-50).
func (a *App) DiffCyberdeckSignalBits(capA, capB core.SignalCapture, lsbFirst bool, invertBits bool) core.SignalBitDiffResult {
	return core.ComputeSignalBitDiff(capA, capB, lsbFirst, invertBits)
}

// BuildCyberdeckBitMatrix aligns multiple equal-width captures to show constant columns vs dynamic columns (F-50).
func (a *App) BuildCyberdeckBitMatrix(captures []core.SignalCapture, lsbFirst bool, invertBits bool) core.MultiSignalBitMatrix {
	return core.ComputeMultiSignalBitMatrix(captures, lsbFirst, invertBits)
}

// ImportCyberdeckSignalFile imports Saleae CSV, PulseView CSV, Flipper .sub, or raw microsecond pulse text (F-50).
func (a *App) ImportCyberdeckSignalFile(raw string, opts core.SignalImportOptions) (core.SignalImportResult, error) {
	res, err := core.ParseUniversalSignalFile(raw, opts)
	if err != nil {
		return core.SignalImportResult{}, err
	}
	now := time.Now().UTC().Format(time.RFC3339)
	for i := range res.Captures {
		res.Captures[i].ID = randomQuickhackID("cap")
		res.Captures[i].CapturedAt = now
		a.ensureCyberdeck().InjectSimulatedCapture(res.Captures[i])
	}
	if len(res.Captures) > 0 {
		res.PrimaryCapture = res.Captures[0]
	}
	return res, nil
}

// LoadCyberdeckDemoSignal loads a built-in synthetic multi-variant Saleae CSV demo bundle for workflow testing (F-50).
func (a *App) LoadCyberdeckDemoSignal(preset string) (core.SignalImportResult, error) {
	res, _, err := core.GenerateDemoSignalBundle(preset)
	if err != nil {
		return core.SignalImportResult{}, err
	}
	now := time.Now().UTC().Format(time.RFC3339)
	for i := range res.Captures {
		res.Captures[i].ID = randomQuickhackID("cap")
		res.Captures[i].CapturedAt = now
		a.ensureCyberdeck().InjectSimulatedCapture(res.Captures[i])
	}
	if len(res.Captures) > 0 {
		res.PrimaryCapture = res.Captures[0]
	}
	return res, nil
}

// --- Wiegand, Smart-Meter (wM-Bus), LoRa, nRF24 ShockBurst & Passive IoT Discovery (F-50) ---

// EncodeCyberdeckWiegand builds a parity-valid 26-bit or 34-bit Wiegand access-control frame (F-50).
func (a *App) EncodeCyberdeckWiegand(bitLen int, facilityCode uint32, cardNumber uint32) (core.WiegandFrame, error) {
	return core.EncodeWiegandFrame(bitLen, facilityCode, cardNumber)
}

// SendCyberdeckWiegand transmits a Wiegand bit sequence over D0/D1 GPIOs on the connected deck (F-50).
func (a *App) SendCyberdeckWiegand(req core.WiegandTxRequest) (core.WiegandFrame, error) {
	ctx := a.ctx
	if ctx == nil {
		ctx = context.Background()
	}
	return a.ensureCyberdeck().SendWiegandFrame(ctx, req)
}

// ParseCyberdeckWMBusFrame decodes a Wireless M-Bus (EN 13757-4) Smart-Meter hex frame (F-50).
func (a *App) ParseCyberdeckWMBusFrame(hexStr string) (core.SmartMeterReading, error) {
	return core.ParseWMBusFrame(hexStr)
}

// ListCyberdeckSampleSmartMeters returns synthetic Wireless M-Bus 868 MHz demo meter frames (F-50).
func (a *App) ListCyberdeckSampleSmartMeters() []core.SmartMeterReading {
	return core.SampleWMBusFrames()
}

// ComputeCyberdeckLoRaAirtime calculates Semtech LoRa symbol duration and time-on-air (F-50).
func (a *App) ComputeCyberdeckLoRaAirtime(cfg core.LoRaConfig, payloadBytes int) (core.LoRaAirtimeResult, error) {
	return core.ComputeLoRaAirtime(cfg, payloadBytes)
}

// ParseCyberdeckLoRaFrame dissects a raw LoRa / LoRaWAN / Meshtastic hex frame (F-50).
func (a *App) ParseCyberdeckLoRaFrame(hexStr string, freqMHz float64, rssi int, snr float64, syncWordHex string) (core.LoRaPacket, error) {
	return core.ParseLoRaFrame(hexStr, freqMHz, rssi, snr, syncWordHex)
}

// RunCyberdeckLoRaScan listens for LoRa / LoRaWAN / Meshtastic packets on the connected deck (F-50).
func (a *App) RunCyberdeckLoRaScan(cfg core.LoRaConfig) ([]core.LoRaPacket, error) {
	ctx := a.ctx
	if ctx == nil {
		ctx = context.Background()
	}
	return a.ensureCyberdeck().RunLoRaReceive(ctx, cfg)
}

// SendCyberdeckLoRaPacket transmits a LoRa frame via an attached SX1276/SX1262 module (F-50).
func (a *App) SendCyberdeckLoRaPacket(req core.LoRaTxRequest) (core.LoRaPacket, error) {
	ctx := a.ctx
	if ctx == nil {
		ctx = context.Background()
	}
	return a.ensureCyberdeck().SendLoRaPacket(ctx, req)
}

// RunCyberdeckNrf24Scan sweeps all 126 nRF24L01+ channels (2400..2525 MHz) for active ShockBurst devices (F-50).
func (a *App) RunCyberdeckNrf24Scan() (core.Nrf24ScanResult, error) {
	ctx := a.ctx
	if ctx == nil {
		ctx = context.Background()
	}
	return a.ensureCyberdeck().RunNrf24Scan(ctx)
}

// ParseCyberdeckNrf24Packet dissects an Enhanced ShockBurst address + payload with CRC-16 and HID classification (F-50).
func (a *App) ParseCyberdeckNrf24Packet(addrHex string, payloadHex string, channel int, dataRate string) (core.Nrf24Packet, error) {
	return core.ParseNrf24ShockBurstPacket(addrHex, payloadHex, channel, dataRate)
}

// SendCyberdeckNrf24Packet transmits a 2.4 GHz Enhanced ShockBurst frame via nRF24L01+ (F-50).
func (a *App) SendCyberdeckNrf24Packet(req core.Nrf24TxRequest) (core.Nrf24Packet, error) {
	ctx := a.ctx
	if ctx == nil {
		ctx = context.Background()
	}
	return a.ensureCyberdeck().SendNrf24Packet(ctx, req)
}

// RunCyberdeckPassiveIotDiscovery runs pure-Go mDNS, SSDP/UPnP & ONVIF WS-Discovery on the active host (or F-49 Remote Daemon) (F-50).
func (a *App) RunCyberdeckPassiveIotDiscovery(timeoutSec int, simulate bool) core.PassiveIotDiscoveryResult {
	ctx := a.ctx
	if ctx == nil {
		ctx = context.Background()
	}
	return wireless.RunPassiveIotDiscovery(ctx, timeoutSec, simulate)
}

// GetCyberdeckCollectorStatus queries MicroSD health, autonomous field-recorder state, and profile config (F-50).
func (a *App) GetCyberdeckCollectorStatus() (core.CollectorStatus, error) {
	ctx := a.ctx
	if ctx == nil {
		ctx = context.Background()
	}
	return a.ensureCyberdeck().GetCollectorStatus(ctx)
}

// SetCyberdeckCollectorConfig saves /collector.json autonomous capture settings to the deck MicroSD (F-50).
func (a *App) SetCyberdeckCollectorConfig(cfg core.CollectorConfig) (core.CollectorStatus, error) {
	ctx := a.ctx
	if ctx == nil {
		ctx = context.Background()
	}
	return a.ensureCyberdeck().SetCollectorConfig(ctx, cfg)
}

// StartCyberdeckCollector enters autonomous MicroSD Collector Mode on the connected ESP32 / ESP32-C6 deck (F-50).
func (a *App) StartCyberdeckCollector() (core.CollectorStatus, error) {
	ctx := a.ctx
	if ctx == nil {
		ctx = context.Background()
	}
	return a.ensureCyberdeck().StartCollector(ctx)
}

// StopCyberdeckCollector exits autonomous Collector Mode and returns to BRIDGE mode (F-50).
func (a *App) StopCyberdeckCollector() (core.CollectorStatus, error) {
	ctx := a.ctx
	if ctx == nil {
		ctx = context.Background()
	}
	return a.ensureCyberdeck().StopCollector(ctx)
}

// ListCyberdeckSdFiles enumerates files and directories under /captures on the deck MicroSD (F-50).
func (a *App) ListCyberdeckSdFiles(dirPath string) ([]core.CollectorSdEntry, error) {
	ctx := a.ctx
	if ctx == nil {
		ctx = context.Background()
	}
	return a.ensureCyberdeck().ListSdFiles(ctx, dirPath)
}

// ImportCyberdeckSdCapture downloads a file from the deck MicroSD and decodes .sub captures into Analyze (F-50).
func (a *App) ImportCyberdeckSdCapture(filePath string) (core.CollectorImportResult, error) {
	ctx := a.ctx
	if ctx == nil {
		ctx = context.Background()
	}
	return a.ensureCyberdeck().ImportSdCapture(ctx, filePath)
}

// DeleteCyberdeckSdPath deletes a capture file or session folder strictly inside /captures/ on MicroSD (F-50).
func (a *App) DeleteCyberdeckSdPath(targetPath string) error {
	ctx := a.ctx
	if ctx == nil {
		ctx = context.Background()
	}
	return a.ensureCyberdeck().DeleteSdPath(ctx, targetPath)
}
