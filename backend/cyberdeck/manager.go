package cyberdeck

import (
	"bufio"
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"math"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"doubleagent/backend/core"
	"doubleagent/backend/serial"
)

const (
	defaultBridgeBaud  uint32 = 115200
	defaultCmdTimeout         = 4 * time.Second
	maxRecentCaptures         = 64
	maxBridgeLineBytes        = 256 * 1024
)

// StreamOpener opens a raw serial/stream transport for DA-BRIDGE v1 NDJSON messaging.
type StreamOpener func(ctx context.Context, port string, baudRate uint32) (io.ReadWriteCloser, error)

// EventCallbacks notifies the application shell when deck status or captured signals arrive.
type EventCallbacks struct {
	OnStatus func(info core.DeckDeviceInfo)
	OnSignal func(capture core.SignalCapture)
}

type bridgeResponse struct {
	ID              uint64                 `json:"id,omitempty"`
	OK              bool                   `json:"ok,omitempty"`
	Error           string                 `json:"err,omitempty"`
	Event           string                 `json:"ev,omitempty"`
	Board           string                 `json:"board,omitempty"`
	FirmwareVersion string                 `json:"fw,omitempty"`
	Protocol        string                 `json:"proto,omitempty"`
	Modules         []string               `json:"mods,omitempty"`
	Pins            map[string]int         `json:"pins,omitempty"`
	SlotCapacity    int                    `json:"slot_cap,omitempty"`
	Slots           []core.DeckSlotSummary `json:"slots,omitempty"`
	// Signal event payload fields
	Kind         core.SignalKind   `json:"kind,omitempty"`
	Name         string            `json:"name,omitempty"`
	SignalProto  string            `json:"sig_proto,omitempty"`
	Address      string            `json:"addr,omitempty"`
	Command      string            `json:"cmd_hex,omitempty"`
	RawHex       string            `json:"raw_hex,omitempty"`
	CarrierHz    int               `json:"carrier_hz,omitempty"`
	FrequencyMHz float64           `json:"freq_mhz,omitempty"`
	Modulation   string            `json:"mod,omitempty"`
	RSSI         int               `json:"rssi,omitempty"`
	RawUS        []int             `json:"raw_us,omitempty"`
	Meta         map[string]string `json:"meta,omitempty"`
	// Phase 3: Logic analyzer & bus fields
	SamplesHex   string   `json:"samples_hex,omitempty"`
	SampleWidth  int      `json:"sample_width,omitempty"` // 1 (8ch) or 2 (16ch)
	TriggerIdx   int      `json:"trigger_idx,omitempty"`
	ActualRateHz int      `json:"actual_rate_hz,omitempty"` // measured by the firmware; may differ from the request
	Roms         []string `json:"roms,omitempty"`           // onewire.search ROM IDs (bus order hex)
	Pin          int      `json:"pin,omitempty"`
	Addrs        []int    `json:"addrs,omitempty"`
	RxHex        string   `json:"rx_hex,omitempty"`
	GpioValue    int      `json:"val,omitempty"`
	// Phase 4: RFID / NFC fields
	UIDHex        string                  `json:"uid_hex,omitempty"`
	ATQAHex       string                  `json:"atqa_hex,omitempty"`
	SAKHex        string                  `json:"sak_hex,omitempty"`
	PagesHex      []string                `json:"pages_hex,omitempty"`
	MifareSectors []core.MifareSectorDump `json:"mifare_sectors,omitempty"`
	// Phase 5: Wireless / BLE / 802.15.4 fields
	WifiAPs  []core.WifiAccessPoint       `json:"aps,omitempty"`
	BleDevs  []core.BleDeviceEntry        `json:"ble_devs,omitempty"`
	BleChars []core.BleGattCharacteristic `json:"gatt,omitempty"`
	ZigbeeCh []core.ZigbeeChannelReport   `json:"zigbee_ch,omitempty"`
	// Phase 6: Active Wi-Fi deauthentication field
	DeauthSent int `json:"deauth_sent,omitempty"`
	// Extended RF fields (LoRa / nRF24)
	Packets  json.RawMessage `json:"packets,omitempty"`
	Channels json.RawMessage `json:"channels,omitempty"`
	// Autonomous MicroSD Collector Mode fields (F-50)
	Supported bool                    `json:"supported,omitempty"`
	Active    bool                    `json:"active,omitempty"`
	Mode      string                  `json:"mode,omitempty"`
	SdMounted bool                    `json:"sd_mounted,omitempty"`
	SdCs      int                     `json:"sd_cs,omitempty"`
	FreeMB    int                     `json:"free_mb,omitempty"`
	TotalMB   int                     `json:"total_mb,omitempty"`
	Session   string                  `json:"session,omitempty"`
	LastErr   string                  `json:"last_err,omitempty"`
	Counts    core.CollectorCounts    `json:"counts,omitempty"`
	Config    *core.CollectorConfig   `json:"config,omitempty"`
	Entries   []core.CollectorSdEntry `json:"entries,omitempty"`
	Data      string                  `json:"data,omitempty"`
	EOF       bool                    `json:"eof,omitempty"`
}

// Manager implements core.SignalBackend over DA-BRIDGE v1 NDJSON-over-Serial (F-50, ADR-0011).
type Manager struct {
	opener    StreamOpener
	callbacks EventCallbacks

	connectMu          sync.Mutex    // serialises Connect so a concurrent call cannot leak a stream
	cmdSlot            chan struct{} // one DA-BRIDGE command in flight at a time
	mu                 sync.Mutex
	stream             io.ReadWriteCloser
	writeMu            sync.Mutex
	info               core.DeckDeviceInfo
	pending            map[uint64]chan bridgeResponse
	recentCaptures     []core.SignalCapture
	simSlots           map[int]core.QuickhackItem
	simCollectorActive bool
	simCollectorCfg    core.CollectorConfig
	simSdFiles         map[string]string
	nextReqID          atomic.Uint64
}

// NewManager creates a Cyberdeck DA-BRIDGE manager backed by backend/serial.
func NewManager(callbacks EventCallbacks) *Manager {
	return NewManagerWithOpener(defaultSerialOpener, callbacks)
}

// NewManagerWithOpener creates a manager with a custom stream opener (used for unit testing).
func NewManagerWithOpener(opener StreamOpener, callbacks EventCallbacks) *Manager {
	if opener == nil {
		opener = defaultSerialOpener
	}
	return &Manager{
		opener:          opener,
		callbacks:       callbacks,
		pending:         make(map[uint64]chan bridgeResponse),
		recentCaptures:  make([]core.SignalCapture, 0, 16),
		simSlots:        make(map[int]core.QuickhackItem),
		simCollectorCfg: core.DefaultCollectorConfig(),
		cmdSlot:         make(chan struct{}, 1),
	}
}

func defaultSerialOpener(ctx context.Context, port string, baudRate uint32) (io.ReadWriteCloser, error) {
	cfg := core.DefaultSerialConfig()
	cfg.Port = strings.TrimSpace(port)
	if baudRate > 0 {
		cfg.BaudRate = baudRate
	} else {
		cfg.BaudRate = defaultBridgeBaud
	}
	cfg.DTR = false
	cfg.RTS = false
	return serial.Open(ctx, cfg)
}

func randomCaptureID() string {
	b := make([]byte, 6)
	_, _ = rand.Read(b)
	return "cap-" + hex.EncodeToString(b)
}

func cloneDeckInfo(in core.DeckDeviceInfo) core.DeckDeviceInfo {
	out := in
	if in.Modules != nil {
		out.Modules = append([]string(nil), in.Modules...)
	}
	if in.Pins != nil {
		out.Pins = make(map[string]int, len(in.Pins))
		for k, v := range in.Pins {
			out.Pins[k] = v
		}
	}
	if in.Slots != nil {
		out.Slots = append([]core.DeckSlotSummary(nil), in.Slots...)
	}
	return out
}

func (m *Manager) emitStatus(info core.DeckDeviceInfo) {
	if m.callbacks.OnStatus != nil {
		m.callbacks.OnStatus(cloneDeckInfo(info))
	}
}

func (m *Manager) emitSignal(cap core.SignalCapture) {
	if m.callbacks.OnSignal != nil {
		m.callbacks.OnSignal(cap)
	}
}

// Status returns a snapshot of the active deck connection.
func (m *Manager) Status() core.DeckDeviceInfo {
	m.mu.Lock()
	defer m.mu.Unlock()
	return cloneDeckInfo(m.info)
}

// ListRecentCaptures returns recent captures in reverse chronological order.
func (m *Manager) ListRecentCaptures() []core.SignalCapture {
	m.mu.Lock()
	defer m.mu.Unlock()
	out := make([]core.SignalCapture, len(m.recentCaptures))
	copy(out, m.recentCaptures)
	return out
}

func (m *Manager) recordCaptureLocked(cap core.SignalCapture) core.SignalCapture {
	if cap.ID == "" {
		cap.ID = randomCaptureID()
	}
	if cap.CapturedAt == "" {
		cap.CapturedAt = time.Now().UTC().Format(time.RFC3339)
	}
	cap = core.NormalizeSignalCapture(cap)
	m.recentCaptures = append([]core.SignalCapture{cap}, m.recentCaptures...)
	if len(m.recentCaptures) > maxRecentCaptures {
		m.recentCaptures = m.recentCaptures[:maxRecentCaptures]
	}
	return cap
}

// Connect opens a DA-BRIDGE v1 serial connection and performs the capability handshake.
func (m *Manager) Connect(ctx context.Context, port string, baudRate uint32) (core.DeckDeviceInfo, error) {
	port = strings.TrimSpace(port)
	if port == "" {
		return core.DeckDeviceInfo{}, errors.New("serial port is required")
	}
	if baudRate == 0 {
		baudRate = defaultBridgeBaud
	}

	m.connectMu.Lock()
	defer m.connectMu.Unlock()
	_ = m.Disconnect()

	stream, err := m.opener(ctx, port, baudRate)
	if err != nil {
		return core.DeckDeviceInfo{}, fmt.Errorf("open cyberdeck port %s: %w", port, err)
	}

	m.mu.Lock()
	m.stream = stream
	m.info = core.DeckDeviceInfo{
		Connected:       true,
		Port:            port,
		BaudRate:        baudRate,
		ProtocolVersion: core.CyberdeckProtocolVersion,
		Pins:            map[string]int{},
	}
	m.pending = make(map[uint64]chan bridgeResponse)
	m.mu.Unlock()

	go m.readLoop(stream)

	resp, err := m.sendCommand(ctx, map[string]any{"cmd": "caps"})
	if err != nil {
		_ = m.Disconnect()
		return core.DeckDeviceInfo{}, fmt.Errorf("DA-BRIDGE handshake failed on %s: %w", port, err)
	}

	boardID := strings.ToLower(strings.TrimSpace(resp.Board))
	if boardID == "" {
		boardID = "esp32"
	}
	spec, hasSpec := core.FindCyberdeckBoard(boardID)
	boardName := boardID
	slotCap := resp.SlotCapacity
	if hasSpec {
		boardName = spec.Name
		if slotCap <= 0 {
			slotCap = spec.SlotCapacity
		}
	}
	if slotCap <= 0 {
		slotCap = 4
	}

	pins := make(map[string]int)
	if hasSpec {
		for k, v := range spec.DefaultPins {
			pins[k] = v
		}
	}
	for k, v := range resp.Pins {
		pins[k] = v
	}

	slots := resp.Slots
	if len(slots) == 0 {
		slots = makeEmptySlots(slotCap)
	}

	m.mu.Lock()
	m.info.BoardID = boardID
	m.info.BoardName = boardName
	m.info.FirmwareVersion = resp.FirmwareVersion
	if resp.Protocol != "" {
		m.info.ProtocolVersion = resp.Protocol
	}
	m.info.Modules = append([]string(nil), resp.Modules...)
	m.info.Pins = pins
	m.info.SlotCapacity = slotCap
	m.info.Slots = slots
	m.info.LastHeartbeat = time.Now().UTC().Format(time.RFC3339)
	snapshot := cloneDeckInfo(m.info)
	m.mu.Unlock()

	m.emitStatus(snapshot)
	return snapshot, nil
}

// ConnectSimulator activates an in-memory simulated DA-Deck board for offline testing & validation (F-50).
func (m *Manager) ConnectSimulator(boardID string) (core.DeckDeviceInfo, error) {
	spec, ok := core.FindCyberdeckBoard(boardID)
	if !ok {
		spec, _ = core.FindCyberdeckBoard("esp32")
	}

	_ = m.Disconnect()

	pins := make(map[string]int, len(spec.DefaultPins))
	for k, v := range spec.DefaultPins {
		pins[k] = v
	}

	m.mu.Lock()
	m.simSlots = make(map[int]core.QuickhackItem)
	m.info = core.DeckDeviceInfo{
		Connected:       true,
		Port:            "SIM://" + spec.ID,
		BaudRate:        defaultBridgeBaud,
		BoardID:         spec.ID,
		BoardName:       spec.Name,
		FirmwareVersion: "da-deck-sim-1.0.0",
		ProtocolVersion: core.CyberdeckProtocolVersion,
		Modules:         append([]string(nil), spec.SupportedModules...),
		Pins:            pins,
		SlotCapacity:    spec.SlotCapacity,
		Slots:           makeEmptySlots(spec.SlotCapacity),
		LastHeartbeat:   time.Now().UTC().Format(time.RFC3339),
		Simulated:       true,
	}
	snapshot := cloneDeckInfo(m.info)
	m.mu.Unlock()

	m.emitStatus(snapshot)
	return snapshot, nil
}

// Disconnect closes the active serial stream or simulator session cleanly.
func (m *Manager) Disconnect() error {
	m.mu.Lock()
	stream := m.stream
	m.stream = nil
	pending := m.pending
	m.pending = make(map[uint64]chan bridgeResponse)
	wasConnected := m.info.Connected
	m.info = core.DeckDeviceInfo{}
	m.mu.Unlock()

	for _, ch := range pending {
		close(ch)
	}

	var closeErr error
	if stream != nil {
		closeErr = stream.Close()
	}

	if wasConnected {
		m.emitStatus(core.DeckDeviceInfo{})
	}
	return closeErr
}

func makeEmptySlots(cap int) []core.DeckSlotSummary {
	out := make([]core.DeckSlotSummary, cap)
	for i := 0; i < cap; i++ {
		out[i] = core.DeckSlotSummary{Slot: i + 1, Occupied: false}
	}
	return out
}

func (m *Manager) readLoop(stream io.ReadWriteCloser) {
	scanner := bufio.NewScanner(stream)
	scanner.Buffer(make([]byte, 4096), maxBridgeLineBytes)
	for scanner.Scan() {
		line := strings.TrimSpace(scanner.Text())
		if line == "" || !strings.HasPrefix(line, "{") {
			continue
		}
		var msg bridgeResponse
		if err := json.Unmarshal([]byte(line), &msg); err != nil {
			continue
		}

		if msg.ID > 0 {
			m.mu.Lock()
			ch, ok := m.pending[msg.ID]
			if ok {
				delete(m.pending, msg.ID)
			}
			m.info.LastHeartbeat = time.Now().UTC().Format(time.RFC3339)
			m.mu.Unlock()
			if ok {
				ch <- msg
				close(ch)
			}
			continue
		}

		if msg.Event == "signal" {
			m.mu.Lock()
			boardID := m.info.BoardID
			cap := core.SignalCapture{
				Kind:         msg.Kind,
				Name:         msg.Name,
				BoardID:      boardID,
				Source:       "deck",
				Protocol:     msg.SignalProto,
				Address:      msg.Address,
				Command:      msg.Command,
				RawHex:       msg.RawHex,
				CarrierHz:    msg.CarrierHz,
				FrequencyMHz: msg.FrequencyMHz,
				Modulation:   msg.Modulation,
				RSSI:         msg.RSSI,
				RawTimingsUS: msg.RawUS,
				Metadata:     msg.Meta,
			}
			if cap.Kind == "" {
				cap.Kind = core.SignalIR
			}
			if cap.Name == "" {
				cap.Name = fmt.Sprintf("Captured %s Signal", strings.ToUpper(string(cap.Kind)))
			}
			saved := m.recordCaptureLocked(cap)
			m.info.LastHeartbeat = time.Now().UTC().Format(time.RFC3339)
			m.mu.Unlock()
			m.emitSignal(saved)
		}
	}

	// Stream ended (EOF, read error, or a line above maxBridgeLineBytes): always
	// release the OS handle, otherwise the port stays busy and reconnects fail.
	_ = stream.Close()
	m.mu.Lock()
	if m.stream == stream {
		m.stream = nil
		pending := m.pending
		m.pending = make(map[uint64]chan bridgeResponse)
		m.info = core.DeckDeviceInfo{}
		m.mu.Unlock()
		for _, ch := range pending {
			close(ch)
		}
		m.emitStatus(core.DeckDeviceInfo{})
		return
	}
	m.mu.Unlock()
}

func (m *Manager) sendCommand(ctx context.Context, payload map[string]any) (bridgeResponse, error) {
	m.mu.Lock()
	stream := m.stream
	connected := m.info.Connected
	simulated := m.info.Simulated
	if !connected {
		m.mu.Unlock()
		return bridgeResponse{}, errors.New("cyberdeck is not connected")
	}
	if simulated || stream == nil {
		m.mu.Unlock()
		return bridgeResponse{OK: true}, nil
	}

	m.mu.Unlock()
	// The firmware handles one command at a time with a small RX buffer; queueing
	// a second request while it blocks (lora.rx, MIFARE dump) overflowed it.
	slotCtx := ctx
	if slotCtx == nil {
		slotCtx = context.Background()
	}
	select {
	case m.cmdSlot <- struct{}{}:
		defer func() { <-m.cmdSlot }()
	case <-slotCtx.Done():
		return bridgeResponse{}, fmt.Errorf("cyberdeck busy: %w", slotCtx.Err())
	case <-time.After(60 * time.Second):
		return bridgeResponse{}, errors.New("cyberdeck busy with a previous command")
	}
	m.mu.Lock()
	if m.stream != stream {
		m.mu.Unlock()
		return bridgeResponse{}, errors.New("cyberdeck disconnected while awaiting the command slot")
	}

	reqID := m.nextReqID.Add(1)
	payload["id"] = reqID
	ch := make(chan bridgeResponse, 1)
	m.pending[reqID] = ch
	m.mu.Unlock()

	raw, err := json.Marshal(payload)
	if err != nil {
		m.mu.Lock()
		delete(m.pending, reqID)
		m.mu.Unlock()
		return bridgeResponse{}, err
	}
	raw = append(raw, '\n')

	m.writeMu.Lock()
	_, wErr := stream.Write(raw)
	m.writeMu.Unlock()
	if wErr != nil {
		m.mu.Lock()
		delete(m.pending, reqID)
		m.mu.Unlock()
		return bridgeResponse{}, wErr
	}

	waitCtx := ctx
	if waitCtx == nil {
		waitCtx = context.Background()
	}
	var cancel context.CancelFunc
	if _, hasDeadline := waitCtx.Deadline(); !hasDeadline {
		waitCtx, cancel = context.WithTimeout(waitCtx, commandTimeout(payload))
		defer cancel()
	}

	select {
	case resp, ok := <-ch:
		if !ok {
			return bridgeResponse{}, errors.New("cyberdeck disconnected while awaiting response")
		}
		if !resp.OK && resp.Error != "" {
			return resp, errors.New(resp.Error)
		}
		if !resp.OK {
			return resp, errors.New("cyberdeck command rejected")
		}
		return resp, nil
	case <-waitCtx.Done():
		m.mu.Lock()
		delete(m.pending, reqID)
		m.mu.Unlock()
		return bridgeResponse{}, fmt.Errorf("cyberdeck command timed out: %w", waitCtx.Err())
	}
}

// ApplyPinout validates and applies a new GPIO pin map to the connected deck (persisted in board NVS).
func (m *Manager) ApplyPinout(ctx context.Context, pins map[string]int) (core.DeckDeviceInfo, error) {
	m.mu.Lock()
	if !m.info.Connected {
		m.mu.Unlock()
		return core.DeckDeviceInfo{}, errors.New("cyberdeck is not connected")
	}
	boardID := m.info.BoardID
	m.mu.Unlock()

	issues := core.ValidateBoardPinout(boardID, pins)
	if core.HasBlockingPinErrors(issues) {
		return core.DeckDeviceInfo{}, fmt.Errorf("pinout validation failed: %s", issues[0].Message)
	}

	if _, err := m.sendCommand(ctx, map[string]any{
		"cmd":  "config.set",
		"pins": pins,
	}); err != nil {
		return core.DeckDeviceInfo{}, err
	}

	m.mu.Lock()
	if m.info.Pins == nil {
		m.info.Pins = make(map[string]int, len(pins))
	}
	for k, v := range pins {
		m.info.Pins[k] = v
	}
	m.info.LastHeartbeat = time.Now().UTC().Format(time.RFC3339)
	snapshot := cloneDeckInfo(m.info)
	m.mu.Unlock()

	m.emitStatus(snapshot)
	return snapshot, nil
}

// StartCapture arms the connected deck to capture signals of the requested kind.
func (m *Manager) StartCapture(ctx context.Context, kind core.SignalKind, params map[string]string) error {
	cmdName := fmt.Sprintf("%s.rx.start", kind)
	payload := map[string]any{"cmd": cmdName}
	for k, v := range params {
		payload[k] = typedParam(v)
	}
	if _, err := m.sendCommand(ctx, payload); err != nil {
		return err
	}

	m.mu.Lock()
	m.info.CaptureActive = true
	m.info.CaptureKind = kind
	snapshot := cloneDeckInfo(m.info)
	m.mu.Unlock()

	m.emitStatus(snapshot)
	return nil
}

// StopCapture disarms active signal capture on the deck.
func (m *Manager) StopCapture(ctx context.Context) error {
	m.mu.Lock()
	kind := m.info.CaptureKind
	if kind == "" {
		kind = core.SignalIR
	}
	m.mu.Unlock()

	if _, err := m.sendCommand(ctx, map[string]any{
		"cmd": fmt.Sprintf("%s.rx.stop", kind),
	}); err != nil {
		return err
	}

	m.mu.Lock()
	m.info.CaptureActive = false
	m.info.CaptureKind = ""
	snapshot := cloneDeckInfo(m.info)
	m.mu.Unlock()

	m.emitStatus(snapshot)
	return nil
}

// ReplayCapture transmits a normalized IR or Sub-GHz capture through the connected deck.
func (m *Manager) ReplayCapture(ctx context.Context, capture core.SignalCapture, repeats int) error {
	norm := core.NormalizeSignalCapture(capture)
	if norm.Kind != core.SignalIR && norm.Kind != core.SignalSubGHz {
		return fmt.Errorf("replay is only supported for IR and Sub-GHz captures, not %q", norm.Kind)
	}
	if repeats < 1 {
		repeats = 1
	}
	if repeats > 10 {
		repeats = 10
	}

	payload := map[string]any{
		"cmd":        fmt.Sprintf("%s.tx", norm.Kind),
		"protocol":   norm.Protocol,
		"address":    norm.Address,
		"command":    norm.Command,
		"carrier_hz": norm.CarrierHz,
		"freq_mhz":   norm.FrequencyMHz,
		"modulation": norm.Modulation,
		"repeats":    repeats,
		"raw_us":     norm.RawTimingsUS,
	}
	_, err := m.sendCommand(ctx, payload)
	return err
}

// UploadSlot writes a quickhack payload into a persistent flash slot on the microcontroller.
func (m *Manager) UploadSlot(ctx context.Context, slot int, qh core.QuickhackItem) (core.DeckDeviceInfo, error) {
	m.mu.Lock()
	if !m.info.Connected {
		m.mu.Unlock()
		return core.DeckDeviceInfo{}, errors.New("cyberdeck is not connected")
	}
	slotCap := m.info.SlotCapacity
	m.mu.Unlock()

	if slot < 1 || slot > slotCap {
		return core.DeckDeviceInfo{}, fmt.Errorf("slot %d out of range (1..%d)", slot, slotCap)
	}
	if err := core.ValidateQuickhack(qh); err != nil {
		return core.DeckDeviceInfo{}, err
	}
	trigger := qh.TriggerMode
	if trigger == "" {
		trigger = "button"
	}
	intervalSec := qh.IntervalSec
	if trigger == "interval" && intervalSec < 1 {
		intervalSec = 30
	}

	payload := map[string]any{
		"cmd":        "slot.save",
		"slot":       slot,
		"name":       qh.Name,
		"kind":       qh.Kind,
		"trigger":    trigger,
		"interval_s": intervalSec,
	}
	sizeBytes := len(qh.Name) + 32
	if qh.Capture != nil {
		norm := core.NormalizeSignalCapture(*qh.Capture)
		payload["protocol"] = norm.Protocol
		payload["address"] = norm.Address
		payload["command"] = norm.Command
		payload["carrier_hz"] = norm.CarrierHz
		payload["freq_mhz"] = norm.FrequencyMHz
		payload["raw_us"] = norm.RawTimingsUS
		sizeBytes += len(norm.RawTimingsUS) * 2
	}
	if script := strings.TrimSpace(qh.Parameters["script"]); script != "" {
		payload["script"] = script
		sizeBytes += len(script)
	}
	if keyDelay := strings.TrimSpace(qh.Parameters["key_delay_ms"]); keyDelay != "" {
		payload["key_delay_ms"] = typedParam(keyDelay)
	}
	if mod := strings.TrimSpace(qh.Parameters["modulation"]); mod != "" {
		payload["modulation"] = mod
	} else if qh.Capture != nil && qh.Capture.Modulation != "" {
		payload["modulation"] = qh.Capture.Modulation
	}

	if _, err := m.sendCommand(ctx, payload); err != nil {
		return core.DeckDeviceInfo{}, err
	}

	m.mu.Lock()
	if m.info.Simulated {
		qh.DeckSlot = slot
		qh.TriggerMode = trigger
		m.simSlots[slot] = qh
	}
	if len(m.info.Slots) < slotCap {
		m.info.Slots = makeEmptySlots(slotCap)
	}
	m.info.Slots[slot-1] = core.DeckSlotSummary{
		Slot:        slot,
		Occupied:    true,
		Name:        qh.Name,
		Kind:        qh.Kind,
		TriggerMode: trigger,
		IntervalSec: intervalSec,
		SizeBytes:   sizeBytes,
	}
	snapshot := cloneDeckInfo(m.info)
	m.mu.Unlock()

	m.emitStatus(snapshot)
	return snapshot, nil
}

// DeleteSlot clears a persistent quickhack flash slot on the microcontroller.
func (m *Manager) DeleteSlot(ctx context.Context, slot int) (core.DeckDeviceInfo, error) {
	m.mu.Lock()
	if !m.info.Connected {
		m.mu.Unlock()
		return core.DeckDeviceInfo{}, errors.New("cyberdeck is not connected")
	}
	slotCap := m.info.SlotCapacity
	m.mu.Unlock()

	if slot < 1 || slot > slotCap {
		return core.DeckDeviceInfo{}, fmt.Errorf("slot %d out of range (1..%d)", slot, slotCap)
	}

	if _, err := m.sendCommand(ctx, map[string]any{
		"cmd":  "slot.delete",
		"slot": slot,
	}); err != nil {
		return core.DeckDeviceInfo{}, err
	}

	m.mu.Lock()
	delete(m.simSlots, slot)
	if slot-1 < len(m.info.Slots) {
		m.info.Slots[slot-1] = core.DeckSlotSummary{Slot: slot, Occupied: false}
	}
	snapshot := cloneDeckInfo(m.info)
	m.mu.Unlock()

	m.emitStatus(snapshot)
	return snapshot, nil
}

// TriggerSlot executes a quickhack stored in a microcontroller flash slot.
func (m *Manager) TriggerSlot(ctx context.Context, slot int) error {
	if slot < 1 {
		return errors.New("slot must be >= 1")
	}
	_, err := m.sendCommand(ctx, map[string]any{
		"cmd":  "slot.run",
		"slot": slot,
	})
	return err
}

// InjectSimulatedCapture records and emits a signal capture when running in simulator mode.
func (m *Manager) InjectSimulatedCapture(capture core.SignalCapture) {
	m.mu.Lock()
	if capture.BoardID == "" {
		capture.BoardID = m.info.BoardID
	}
	if capture.Source == "" {
		capture.Source = "deck"
	}
	saved := m.recordCaptureLocked(capture)
	m.mu.Unlock()
	m.emitSignal(saved)
}

// typedParam sends numeric UI parameters as JSON numbers. The firmware reads
// e.g. `req["freq_mhz"] | 433.92f`, and ArduinoJson only accepts real numbers
// there: a string "868.35" silently fell back to the default 433.92 MHz.
func typedParam(v string) any {
	t := strings.TrimSpace(v)
	if t == "" {
		return v
	}
	if i, err := strconv.ParseInt(t, 10, 64); err == nil {
		return i
	}
	if f, err := strconv.ParseFloat(t, 64); err == nil && !math.IsNaN(f) && !math.IsInf(f, 0) {
		return f
	}
	return v
}

// commandTimeout returns how long to wait for a reply. Several commands run far
// longer on the device than the 4 s default (MIFARE dumps, logic triggers, LoRa
// at SF12, HID macros), which used to surface as "timed out" instead of the
// real result.
func commandTimeout(payload map[string]any) time.Duration {
	num := func(key string) int {
		switch v := payload[key].(type) {
		case int:
			return v
		case int64:
			return int(v)
		case float64:
			return int(v)
		case string:
			n, _ := strconv.Atoi(strings.TrimSpace(v))
			return n
		}
		return 0
	}
	withDeviceTimeout := func(def time.Duration) time.Duration {
		if ms := num("timeout_ms"); ms > 0 {
			return time.Duration(ms)*time.Millisecond + 3*time.Second
		}
		return def
	}
	cmd, _ := payload["cmd"].(string)
	switch {
	case cmd == "nfc.mifare.read":
		return 45 * time.Second
	case cmd == "rfid.read" || cmd == "nfc.read" || cmd == "lora.rx":
		return withDeviceTimeout(10 * time.Second)
	case cmd == "hid.run":
		script, _ := payload["script"].(string)
		delay := num("key_delay_ms")
		if delay <= 0 {
			delay = 15
		}
		d := 5*time.Second + time.Duration(len(script)*(delay*2+2))*time.Millisecond
		if d > 3*time.Minute {
			d = 3 * time.Minute
		}
		return d
	case cmd == "logic.capture" || cmd == "nrf24.scan" || cmd == "nfc.mifare.write_magic":
		return 12 * time.Second
	case cmd == "lora.tx":
		return 15 * time.Second // SF12 / 250 B is ~8 s of airtime
	case cmd == "wifi.scan" || cmd == "ble.scan" || cmd == "zigbee.scan" || cmd == "ble.gatt.list":
		return 20 * time.Second
	case strings.HasSuffix(cmd, ".tx") || cmd == "slot.run" || strings.HasPrefix(cmd, "sd.") || strings.HasPrefix(cmd, "collector."):
		return 15 * time.Second
	}
	return defaultCmdTimeout
}
