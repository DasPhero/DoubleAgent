package core

import (
	"context"
	"errors"
	"fmt"
	"math"
	"sort"
	"strings"
)

const (
	// CyberdeckProtocolVersion identifies the open DA-BRIDGE NDJSON-over-Serial protocol (F-50, ADR-0011).
	CyberdeckProtocolVersion = "da-bridge/1"

	// QuickhacksFileName is the managed external JSON file name for exported/shared quickhacks.
	QuickhacksFileName = "quickhacks.json"

	// MaxSignalRawPulses caps raw microsecond pulse arrays to prevent unbounded memory/UI growth.
	MaxSignalRawPulses = 4096
)

// SignalKind enumerates hardware & RF signal categories handled by Cyberdeck (F-50).
type SignalKind string

const (
	SignalIR     SignalKind = "ir"
	SignalSubGHz SignalKind = "subghz"
	SignalRFID   SignalKind = "rfid"
	SignalNFC    SignalKind = "nfc"
	SignalBLE    SignalKind = "ble"
	SignalWiFi   SignalKind = "wifi"
	SignalZigbee SignalKind = "zigbee"
	SignalLogic  SignalKind = "logic"
	SignalBus    SignalKind = "bus"
	SignalHID    SignalKind = "hid"
)

// BoardSpec describes hardware capabilities, GPIO constraints, and default pinouts for a supported microcontroller.
type BoardSpec struct {
	ID               string         `json:"id"` // "esp32" | "esp32c6" | "esp8266" | "pico"
	Name             string         `json:"name"`
	Architecture     string         `json:"architecture"`
	LogicVoltage     string         `json:"logicVoltage"`
	FlashSummary     string         `json:"flashSummary"`
	FlashMethod      string         `json:"flashMethod"` // "slip" | "uf2"
	FlashNotes       string         `json:"flashNotes"`
	SlotCapacity     int            `json:"slotCapacity"`
	MinGPIO          int            `json:"minGpio"`
	MaxGPIO          int            `json:"maxGpio"`
	InputOnlyPins    []int          `json:"inputOnlyPins,omitempty"`
	ReservedPins     []int          `json:"reservedPins,omitempty"`
	StrappingPins    []int          `json:"strappingPins,omitempty"`
	SupportedModules []string       `json:"supportedModules"`
	DefaultPins      map[string]int `json:"defaultPins"`
}

// BoardPinoutProfile stores a user-configurable GPIO mapping for a board.
type BoardPinoutProfile struct {
	ID        string         `json:"id"`
	Name      string         `json:"name"`
	BoardID   string         `json:"boardId"`
	Pins      map[string]int `json:"pins"`
	UpdatedAt string         `json:"updatedAt,omitempty"`
}

// PinValidationIssue reports an error, warning, or hardware safety advisory on a pin assignment.
type PinValidationIssue struct {
	Role     string `json:"role"`
	Pin      int    `json:"pin"`
	Severity string `json:"severity"` // "error" | "warning" | "info"
	Message  string `json:"message"`
}

// SignalCapture stores a normalized hardware or RF signal capture (F-50).
type SignalCapture struct {
	ID           string            `json:"id"`
	Kind         SignalKind        `json:"kind"`
	Name         string            `json:"name"`
	CapturedAt   string            `json:"capturedAt"`
	BoardID      string            `json:"boardId,omitempty"`
	Source       string            `json:"source,omitempty"` // "deck" | "rtl-sdr" | "manual" | "builtin"
	Protocol     string            `json:"protocol,omitempty"`
	Address      string            `json:"address,omitempty"`
	Command      string            `json:"command,omitempty"`
	RawHex       string            `json:"rawHex,omitempty"`
	CarrierHz    int               `json:"carrierHz,omitempty"`
	FrequencyMHz float64           `json:"frequencyMHz,omitempty"`
	Modulation   string            `json:"modulation,omitempty"`
	RSSI         int               `json:"rssi,omitempty"`
	RawTimingsUS []int             `json:"rawTimingsUs,omitempty"`
	DurationMS   float64           `json:"durationMs,omitempty"`
	PulseCount   int               `json:"pulseCount,omitempty"`
	Metadata     map[string]string `json:"metadata,omitempty"`
}

// PulseDiffResult compares two timing-based signal captures.
type PulseDiffResult struct {
	PulseCountA     int     `json:"pulseCountA"`
	PulseCountB     int     `json:"pulseCountB"`
	DurationDeltaMS float64 `json:"durationDeltaMs"`
	MaxDeviationUS  int     `json:"maxDeviationUs"`
	AvgDeviationUS  float64 `json:"avgDeviationUs"`
	MatchPercent    float64 `json:"matchPercent"`
	ProtocolMatches bool    `json:"protocolMatches"`
	Summary         string  `json:"summary"`
}

// QuickhackItem represents a saved or built-in hardware/signal quickhack in the Cyberdeck library (F-50).
type QuickhackItem struct {
	ID              string            `json:"id"`
	Name            string            `json:"name"`
	Kind            SignalKind        `json:"kind"`
	Category        string            `json:"category"`
	BuiltIn         bool              `json:"builtIn,omitempty"`
	Description     string            `json:"description"`
	HowItWorks      string            `json:"howItWorks"`
	SetupNotes      string            `json:"setupNotes,omitempty"`
	RequiredModules []string          `json:"requiredModules,omitempty"`
	RequiredPins    []string          `json:"requiredPins,omitempty"`
	Action          string            `json:"action"` // "capture" | "replay" | "scan" | "inspect" | "audit"
	ActiveTX        bool              `json:"activeTx,omitempty"`
	DeckSlot        int               `json:"deckSlot,omitempty"`    // 0 = not stored in deck flash, 1..N = flash slot
	TriggerMode     string            `json:"triggerMode,omitempty"` // "manual" | "button" | "boot" | "interval"
	IntervalSec     int               `json:"intervalSec,omitempty"` // standalone repeat interval when triggerMode == "interval"
	Capture         *SignalCapture    `json:"capture,omitempty"`
	Parameters      map[string]string `json:"parameters,omitempty"`
	Tags            []string          `json:"tags,omitempty"`
	UpdatedAt       string            `json:"updatedAt,omitempty"`
}

// DeckSlotSummary reports the state of a persistent quickhack flash slot on a connected microcontroller.
type DeckSlotSummary struct {
	Slot        int        `json:"slot"`
	Occupied    bool       `json:"occupied"`
	Name        string     `json:"name,omitempty"`
	Kind        SignalKind `json:"kind,omitempty"`
	TriggerMode string     `json:"triggerMode,omitempty"`
	IntervalSec int        `json:"intervalSec,omitempty"`
	SizeBytes   int        `json:"sizeBytes,omitempty"`
}

// DeckDeviceInfo describes the currently connected DA-BRIDGE microcontroller deck.
type DeckDeviceInfo struct {
	Connected       bool              `json:"connected"`
	Port            string            `json:"port,omitempty"`
	BaudRate        uint32            `json:"baudRate,omitempty"`
	BoardID         string            `json:"boardId,omitempty"`
	BoardName       string            `json:"boardName,omitempty"`
	FirmwareVersion string            `json:"firmwareVersion,omitempty"`
	ProtocolVersion string            `json:"protocolVersion,omitempty"`
	Modules         []string          `json:"modules,omitempty"`
	Pins            map[string]int    `json:"pins,omitempty"`
	SlotCapacity    int               `json:"slotCapacity"`
	Slots           []DeckSlotSummary `json:"slots,omitempty"`
	CaptureActive   bool              `json:"captureActive"`
	CaptureKind     SignalKind        `json:"captureKind,omitempty"`
	LastHeartbeat   string            `json:"lastHeartbeat,omitempty"`
	Simulated       bool              `json:"simulated,omitempty"`
}

// QuickhackCodeBundle holds deterministic generated representations of a quickhack (no AI required).
type QuickhackCodeBundle struct {
	BridgeJSON    string `json:"bridgeJson"`
	ArduinoINO    string `json:"arduinoIno"`
	FlipperExport string `json:"flipperExport"`
	FlipperExt    string `json:"flipperExt"` // ".ir" | ".sub" | ".txt"
	RawSummary    string `json:"rawSummary"`
}

// SignalBackend is the Golden Rule 4 interface implemented by backend/cyberdeck.
type SignalBackend interface {
	Status() DeckDeviceInfo
	Connect(ctx context.Context, port string, baudRate uint32) (DeckDeviceInfo, error)
	ConnectSimulator(boardID string) (DeckDeviceInfo, error)
	Disconnect() error
	ApplyPinout(ctx context.Context, pins map[string]int) (DeckDeviceInfo, error)
	StartCapture(ctx context.Context, kind SignalKind, params map[string]string) error
	StopCapture(ctx context.Context) error
	ReplayCapture(ctx context.Context, capture SignalCapture, repeats int) error
	UploadSlot(ctx context.Context, slot int, qh QuickhackItem) (DeckDeviceInfo, error)
	DeleteSlot(ctx context.Context, slot int) (DeckDeviceInfo, error)
	TriggerSlot(ctx context.Context, slot int) error
	ListRecentCaptures() []SignalCapture
	InjectSimulatedCapture(capture SignalCapture)
}

// ListCyberdeckBoards returns the factual hardware specifications for all supported DA-Deck boards (F-50).
func ListCyberdeckBoards() []BoardSpec {
	return []BoardSpec{
		{
			ID:               "esp32",
			Name:             "ESP32 (Classic Dual-Core)",
			Architecture:     "Xtensa LX6 Dual-Core 240 MHz",
			LogicVoltage:     "3.3V",
			FlashSummary:     "520 KB SRAM / 4 MB Flash",
			FlashMethod:      "slip",
			FlashNotes:       "Auto-reset via DTR/RTS on most DevKits; hold BOOT if sync times out.",
			SlotCapacity:     8,
			MinGPIO:          0,
			MaxGPIO:          39,
			InputOnlyPins:    []int{34, 35, 36, 39},
			ReservedPins:     []int{6, 7, 8, 9, 10, 11},
			StrappingPins:    []int{0, 2, 12, 15},
			SupportedModules: []string{"ir", "subghz", "rfid", "nfc", "ble", "wifi", "bus", "lora", "nrf24", "wiegand", "sd", "collector"},
			DefaultPins: map[string]int{
				"ir_rx":       15,
				"ir_tx":       4,
				"cc1101_cs":   5,
				"cc1101_gdo0": 2,
				"spi_sck":     18,
				"spi_mosi":    23,
				"spi_miso":    19,
				"i2c_sda":     21,
				"i2c_scl":     22,
				"rfid_rx":     16,
				"rfid_tx":     17,
				"lora_cs":     26,
				"lora_rst":    27,
				"lora_dio0":   32,
				"nrf24_ce":    25,
				"nrf24_csn":   33,
				"wiegand_d0":  13,
				"wiegand_d1":  14,
				"sd_cs":       -1,
				"button":      0,
			},
		},
		{
			ID:               "esp32c6",
			Name:             "ESP32-C6 (Wi-Fi 6 / BLE 5 / 802.15.4)",
			Architecture:     "RISC-V 160 MHz",
			LogicVoltage:     "3.3V",
			FlashSummary:     "512 KB SRAM / 4 MB Flash",
			FlashMethod:      "slip",
			FlashNotes:       "Native USB-Serial/JTAG CDC. Hold BOOT + tap RESET if bootloader does not auto-enter.",
			SlotCapacity:     8,
			MinGPIO:          0,
			MaxGPIO:          23,
			ReservedPins:     []int{12, 13}, // Native USB D-/D+
			StrappingPins:    []int{4, 5, 8, 9, 15},
			SupportedModules: []string{"ir", "subghz", "rfid", "nfc", "ble", "wifi", "zigbee", "bus", "lora", "nrf24", "wiegand", "sd", "collector"},
			DefaultPins: map[string]int{
				"ir_rx":       2,
				"ir_tx":       3,
				"cc1101_cs":   18,
				"cc1101_gdo0": 10,
				"spi_sck":     21,
				"spi_mosi":    19,
				"spi_miso":    20,
				"i2c_sda":     6,
				"i2c_scl":     7,
				"rfid_rx":     4,
				"rfid_tx":     5,
				"lora_cs":     11,
				"lora_rst":    15, // GPIO14 is not broken out on the ESP32-C6-DevKitC-1
				"lora_dio0":   1,
				"nrf24_ce":    0,
				"nrf24_csn":   22,
				"wiegand_d0":  -1, // GPIO16/17 = UART0 of the DevKit USB-UART bridge
				"wiegand_d1":  -1,
				"sd_cs":       23,
				"button":      9,
			},
		},
		{
			ID:               "esp8266",
			Name:             "ESP8266 (Standalone Node)",
			Architecture:     "Xtensa L106 80/160 MHz",
			LogicVoltage:     "3.3V",
			FlashSummary:     "80 KB SRAM / 4 MB Flash",
			FlashMethod:      "slip",
			FlashNotes:       "Connect via USB-UART (CH340/CP2102). Hold FLASH (GPIO0) low during reset if needed.",
			SlotCapacity:     4,
			MinGPIO:          0,
			MaxGPIO:          16,
			ReservedPins:     []int{6, 7, 8, 9, 10, 11},
			StrappingPins:    []int{0, 2, 15},
			SupportedModules: []string{"ir", "subghz", "wifi"},
			DefaultPins: map[string]int{
				"ir_rx":       16, // D0 (IRremote samples by timer, no pin interrupt needed)
				"ir_tx":       4,  // D2
				"cc1101_cs":   15, // D8
				"cc1101_gdo0": 5,  // D1 (GPIO16 has no interrupt; GDO0 capture needs one)
				"spi_sck":     14, // D5
				"spi_mosi":    13, // D7
				"spi_miso":    12, // D6
				"button":      0,  // D3
			},
		},
		{
			ID:               "pico",
			Name:             "Raspberry Pi Pico (RP2040)",
			Architecture:     "Dual ARM Cortex-M0+ 133 MHz + 8 PIO",
			LogicVoltage:     "3.3V (strictly non-5V tolerant)",
			FlashSummary:     "264 KB SRAM / 2 MB Flash",
			FlashMethod:      "uf2",
			FlashNotes:       "Hold BOOTSEL while plugging in USB until RPI-RP2 drive mounts, then copy UF2 firmware.",
			SlotCapacity:     6,
			MinGPIO:          0,
			MaxGPIO:          28,
			ReservedPins:     []int{23, 24, 25}, // Internal SMPS/VBUS/LED
			SupportedModules: []string{"ir", "subghz", "rfid", "nfc", "logic", "bus", "hid", "lora", "nrf24", "wiegand"},
			DefaultPins: map[string]int{
				"ir_rx":       -1, // da-deck-pico has no IR driver
				"ir_tx":       -1,
				"cc1101_cs":   17,
				"cc1101_gdo0": 20,
				"spi_sck":     18,
				"spi_mosi":    19,
				"spi_miso":    16,
				"i2c_sda":     26, // EXT2; GP4/GP5 are logic CH2/CH3
				"i2c_scl":     27,
				"rfid_rx":     1,
				"rfid_tx":     0,
				"lora_cs":     10,
				"lora_rst":    11,
				"lora_dio0":   12,
				"nrf24_ce":    13,
				"nrf24_csn":   21,
				"wiegand_d0":  2,
				"wiegand_d1":  3,
				"button":      22,
				"onewire":     14, // EXT2 pin 12
			},
		},
	}
}

// FindCyberdeckBoard resolves a BoardSpec by its normalized ID.
func FindCyberdeckBoard(boardID string) (BoardSpec, bool) {
	norm := strings.ToLower(strings.TrimSpace(boardID))
	for _, b := range ListCyberdeckBoards() {
		if b.ID == norm {
			return b, true
		}
	}
	return BoardSpec{}, false
}

func containsInt(list []int, v int) bool {
	for _, x := range list {
		if x == v {
			return true
		}
	}
	return false
}

func isOutputPinRole(role string) bool {
	switch strings.ToLower(strings.TrimSpace(role)) {
	case "ir_tx", "cc1101_cs", "spi_sck", "spi_mosi", "i2c_sda", "i2c_scl", "rfid_tx", "pwm_out", "led_data", "onewire",
		"sd_cs", "lora_cs", "lora_rst", "nrf24_ce", "nrf24_csn":
		return true
	default:
		return false
	}
}

// ValidateBoardPinout verifies GPIO assignments against board hardware constraints (F-50).
func ValidateBoardPinout(boardID string, pins map[string]int) []PinValidationIssue {
	spec, ok := FindCyberdeckBoard(boardID)
	if !ok {
		return []PinValidationIssue{{
			Role:     "board",
			Pin:      -1,
			Severity: "error",
			Message:  fmt.Sprintf("Unknown board ID %q", boardID),
		}}
	}

	var issues []PinValidationIssue
	usedBy := make(map[int]string, len(pins))

	roles := make([]string, 0, len(pins))
	for r := range pins {
		roles = append(roles, r)
	}
	sort.Strings(roles)

	for _, role := range roles {
		pin := pins[role]
		if pin < 0 {
			continue // -1 = disabled / unassigned
		}
		if pin < spec.MinGPIO || pin > spec.MaxGPIO {
			issues = append(issues, PinValidationIssue{
				Role:     role,
				Pin:      pin,
				Severity: "error",
				Message:  fmt.Sprintf("GPIO %d is outside %s valid range (%d..%d)", pin, spec.Name, spec.MinGPIO, spec.MaxGPIO),
			})
			continue
		}
		if containsInt(spec.ReservedPins, pin) {
			issues = append(issues, PinValidationIssue{
				Role:     role,
				Pin:      pin,
				Severity: "error",
				Message:  fmt.Sprintf("GPIO %d is reserved on %s (internal flash/USB/system) and cannot be assigned to %s", pin, spec.ID, role),
			})
		}
		if isOutputPinRole(role) && containsInt(spec.InputOnlyPins, pin) {
			issues = append(issues, PinValidationIssue{
				Role:     role,
				Pin:      pin,
				Severity: "error",
				Message:  fmt.Sprintf("GPIO %d is input-only on %s and cannot drive output role %s", pin, spec.ID, role),
			})
		}
		if prevRole, dup := usedBy[pin]; dup {
			// On ESP8266 default templates SPI SCK and IR RX can collide if both active; warn/error clearly.
			issues = append(issues, PinValidationIssue{
				Role:     role,
				Pin:      pin,
				Severity: "error",
				Message:  fmt.Sprintf("GPIO %d conflict: already assigned to %s", pin, prevRole),
			})
		} else {
			usedBy[pin] = role
		}
		if containsInt(spec.StrappingPins, pin) && role != "button" {
			issues = append(issues, PinValidationIssue{
				Role:     role,
				Pin:      pin,
				Severity: "warning",
				Message:  fmt.Sprintf("GPIO %d is a boot strapping pin on %s; ensure external sensor does not pull it to an invalid boot level", pin, spec.ID),
			})
		}
		if spec.ID == "pico" && role == "rfid_rx" {
			issues = append(issues, PinValidationIssue{
				Role:     role,
				Pin:      pin,
				Severity: "info",
				Message:  "Pi Pico GPIOs are strictly 3.3V: use a 1k/2k voltage divider or level shifter if connecting a 5V UART reader such as RDM6300.",
			})
		}
	}

	return issues
}

// HasBlockingPinErrors returns true if any PinValidationIssue has severity "error".
func HasBlockingPinErrors(issues []PinValidationIssue) bool {
	for _, it := range issues {
		if it.Severity == "error" {
			return true
		}
	}
	return false
}

// NormalizeSignalCapture computes pulse count, duration, and attempts NEC IR decoding if protocol is unset.
func NormalizeSignalCapture(c SignalCapture) SignalCapture {
	if len(c.RawTimingsUS) > MaxSignalRawPulses {
		c.RawTimingsUS = c.RawTimingsUS[:MaxSignalRawPulses]
	}
	c.PulseCount = len(c.RawTimingsUS)
	totalUS := 0
	for _, v := range c.RawTimingsUS {
		if v < 0 {
			totalUS += -v
		} else {
			totalUS += v
		}
	}
	if totalUS > 0 {
		c.DurationMS = math.Round((float64(totalUS)/1000.0)*100) / 100
	}
	if c.Kind == SignalIR {
		if c.CarrierHz <= 0 {
			c.CarrierHz = 38000
		}
		if (c.Protocol == "" || strings.EqualFold(c.Protocol, "RAW")) && len(c.RawTimingsUS) >= 16 {
			proto, addr, cmd := DecodeIRMultiProtocol(c.RawTimingsUS)
			if proto != "RAW" {
				c.Protocol = proto
				if c.Address == "" {
					c.Address = addr
				}
				if c.Command == "" {
					c.Command = cmd
				}
			}
		}
	}
	if c.Kind == SignalSubGHz {
		if (c.Protocol == "" || strings.EqualFold(c.Protocol, "RAW") || strings.EqualFold(c.Protocol, "OOK") || strings.EqualFold(c.Protocol, "OOK_RAW")) && len(c.RawTimingsUS) >= 25 {
			if kf, ok := DecodeKeeLoqSubGHz(c.RawTimingsUS); ok {
				c.Protocol = "KEELOQ"
				if c.Address == "" {
					c.Address = kf.SerialHex
				}
				if c.Command == "" {
					c.Command = kf.ButtonHex
				}
				if c.RawHex == "" {
					c.RawHex = kf.HoppingCodeHex
				}
			} else if proto, addr, cmd := DecodeCameOrNiceFloSubGHz(c.RawTimingsUS); proto != "RAW" {
				c.Protocol = proto
				if c.Address == "" {
					c.Address = addr
				}
				if c.Command == "" {
					c.Command = cmd
				}
			} else if len(c.RawTimingsUS) >= 48 {
				proto, addr, cmd := DecodeEV1527SubGHz(c.RawTimingsUS)
				if proto != "RAW" {
					c.Protocol = proto
					if c.Address == "" {
						c.Address = addr
					}
					if c.Command == "" {
						c.Command = cmd
					}
				}
			}
		}
	}
	if c.Protocol == "" {
		c.Protocol = "RAW"
	}
	return c
}

func absInt(v int) int {
	if v < 0 {
		return -v
	}
	return v
}

func withinTolerance(actual, target, tolPct int) bool {
	a := absInt(actual)
	diff := absInt(a - target)
	maxDiff := (target * tolPct) / 100
	return diff <= maxDiff
}

// DecodeIRPulseTimings decodes standard 32-bit NEC IR pulse sequences from signed or unsigned microsecond durations.
// Positive entries represent marks (carrier ON), negative entries represent spaces (carrier OFF).
func DecodeIRPulseTimings(rawUS []int) (protocol, address, command string) {
	if len(rawUS) < 66 {
		return "RAW", "", ""
	}
	// NEC header: ~9000us mark followed by ~4500us space
	if !withinTolerance(rawUS[0], 9000, 22) || !withinTolerance(rawUS[1], 4500, 22) {
		return "RAW", "", ""
	}

	var bits uint32
	for i := 0; i < 32; i++ {
		mark := rawUS[2+i*2]
		space := rawUS[3+i*2]
		if !withinTolerance(mark, 562, 35) {
			return "RAW", "", ""
		}
		if withinTolerance(space, 1687, 30) {
			bits |= (1 << uint(i)) // NEC sends LSB first
		} else if !withinTolerance(space, 562, 35) {
			return "RAW", "", ""
		}
	}

	addr := uint8(bits & 0xFF)
	addrInv := uint8((bits >> 8) & 0xFF)
	cmd := uint8((bits >> 16) & 0xFF)
	cmdInv := uint8((bits >> 24) & 0xFF)

	if (cmd ^ cmdInv) != 0xFF {
		return "RAW", "", ""
	}
	if (addr ^ addrInv) == 0xFF {
		return "NEC", fmt.Sprintf("0x%02X", addr), fmt.Sprintf("0x%02X", cmd)
	}
	// Extended 16-bit NEC address
	extAddr := uint16(bits & 0xFFFF)
	return "NEC_EXT", fmt.Sprintf("0x%04X", extAddr), fmt.Sprintf("0x%02X", cmd)
}

// EncodeNECPulseTimings builds canonical 38 kHz NEC microsecond pulse/space timings for a given 8-bit address and command.
func EncodeNECPulseTimings(addr, cmd uint8) []int {
	frame := uint32(addr) | (uint32(^addr) << 8) | (uint32(cmd) << 16) | (uint32(^cmd) << 24)
	pulses := make([]int, 0, 67)
	pulses = append(pulses, 9000, -4500)
	for i := 0; i < 32; i++ {
		pulses = append(pulses, 562)
		if (frame>>uint(i))&1 == 1 {
			pulses = append(pulses, -1687)
		} else {
			pulses = append(pulses, -562)
		}
	}
	pulses = append(pulses, 562)
	return pulses
}

// DiffSignalCaptures compares two raw timing captures for protocol & pulse similarity (F-50).
func DiffSignalCaptures(a, b SignalCapture) PulseDiffResult {
	na := NormalizeSignalCapture(a)
	nb := NormalizeSignalCapture(b)

	res := PulseDiffResult{
		PulseCountA:     na.PulseCount,
		PulseCountB:     nb.PulseCount,
		DurationDeltaMS: math.Round((nb.DurationMS-na.DurationMS)*100) / 100,
		ProtocolMatches: strings.EqualFold(na.Protocol, nb.Protocol) && strings.EqualFold(na.Address, nb.Address) && strings.EqualFold(na.Command, nb.Command),
	}

	minLen := len(na.RawTimingsUS)
	maxLen := len(nb.RawTimingsUS)
	if maxLen < minLen {
		minLen, maxLen = maxLen, minLen
	}
	if maxLen == 0 {
		res.Summary = "No raw timing data available for comparison."
		return res
	}

	var totalDev int
	var matched int
	for i := 0; i < minLen; i++ {
		va := absInt(na.RawTimingsUS[i])
		vb := absInt(nb.RawTimingsUS[i])
		dev := absInt(va - vb)
		totalDev += dev
		if dev > res.MaxDeviationUS {
			res.MaxDeviationUS = dev
		}
		ref := va
		if ref < 200 {
			ref = 200
		}
		if float64(dev)/float64(ref) <= 0.15 {
			matched++
		}
	}

	if minLen > 0 {
		res.AvgDeviationUS = math.Round((float64(totalDev)/float64(minLen))*10) / 10
	}
	res.MatchPercent = math.Round((float64(matched)/float64(maxLen))*1000) / 10
	res.Summary = fmt.Sprintf(
		"Pulses %d vs %d · Match %.1f%% · Avg delta %.1f us (max %d us)",
		res.PulseCountA, res.PulseCountB, res.MatchPercent, res.AvgDeviationUS, res.MaxDeviationUS,
	)
	return res
}

// ValidateQuickhack verifies required fields before saving a custom quickhack.
func ValidateQuickhack(qh QuickhackItem) error {
	if strings.TrimSpace(qh.Name) == "" {
		return errors.New("quickhack name is required")
	}
	switch qh.Kind {
	case SignalIR, SignalSubGHz, SignalRFID, SignalNFC, SignalBLE, SignalWiFi, SignalZigbee, SignalLogic, SignalBus, SignalHID:
	default:
		return fmt.Errorf("unsupported quickhack signal kind %q", qh.Kind)
	}
	if qh.DeckSlot < 0 || qh.DeckSlot > 16 {
		return fmt.Errorf("invalid deck slot %d (must be 0..16)", qh.DeckSlot)
	}
	return nil
}

// DefaultBuiltInQuickhacks returns the factual, general-purpose Cyberdeck quickhack library (F-50).
func DefaultBuiltInQuickhacks() []QuickhackItem {
	sampleIR := NormalizeSignalCapture(SignalCapture{
		ID:           "cap-builtin-ir-nec-0045",
		Kind:         SignalIR,
		Name:         "NEC Standard Test Frame (0x00 / 0x45)",
		Source:       "builtin",
		Protocol:     "NEC",
		Address:      "0x00",
		Command:      "0x45",
		CarrierHz:    38000,
		RawTimingsUS: EncodeNECPulseTimings(0x00, 0x45),
	})

	sampleSubGhz := NormalizeSignalCapture(SignalCapture{
		ID:           "cap-builtin-subghz-ev1527",
		Kind:         SignalSubGHz,
		Name:         "EV1527 Test Frame (0xABCDE / 0x5)",
		Source:       "builtin",
		Protocol:     "EV1527",
		Address:      "0xABCDE",
		Command:      "0x5",
		FrequencyMHz: 433.92,
		Modulation:   "OOK",
		RawTimingsUS: EncodeEV1527SubGHz(0xABCDE, 0x5, 350),
	})

	return []QuickhackItem{
		{
			ID:              "qh-ir-capture",
			Name:            "IR: CAPTURE RAW & DECODE",
			Kind:            SignalIR,
			Category:        "INFRARED",
			BuiltIn:         true,
			Description:     "Capture 38 kHz infrared pulse timings and decode standard NEC/RC5/Samsung frames.",
			HowItWorks:      "Arms the microcontroller IR receiver (ESP32 RMT hardware or RP2040 PIO) to record exact mark/space microsecond timings. DoubleAgent renders the live pulse train, decodes NEC frames automatically, and lets you store the capture as a reusable replay quickhack.",
			SetupNotes:      "Wire a 38 kHz demodulating IR receiver (e.g., VS1838B / TSOP4838) to 3.3V, GND, and OUT -> configured IR_RX GPIO. Aim the remote at the receiver and press a key.",
			RequiredModules: []string{"ir"},
			RequiredPins:    []string{"ir_rx"},
			Action:          "capture",
			Parameters:      map[string]string{"carrier_hz": "38000", "timeout_ms": "15000"},
			Tags:            []string{"ir", "capture", "nec", "raw"},
		},
		{
			ID:              "qh-ir-replay-sample",
			Name:            "IR: NEC STANDARD REPLAY",
			Kind:            SignalIR,
			Category:        "INFRARED",
			BuiltIn:         true,
			Description:     "Transmit a 38 kHz NEC infrared frame (Address 0x00, Command 0x45) or load to an onboard flash slot.",
			HowItWorks:      "Modulates the configured IR_TX GPIO at 38 kHz with exact microsecond mark/space intervals. Can be executed live over USB-Serial or uploaded into a persistent deck flash slot for standalone replay.",
			SetupNotes:      "Connect a 940 nm IR LED (with resistor / NPN transistor driver or IR TX module) to the configured IR_TX GPIO and GND.",
			RequiredModules: []string{"ir"},
			RequiredPins:    []string{"ir_tx"},
			Action:          "replay",
			ActiveTX:        true,
			TriggerMode:     "button",
			Capture:         &sampleIR,
			Parameters:      map[string]string{"carrier_hz": "38000", "repeats": "1"},
			Tags:            []string{"ir", "replay", "nec"},
		},
		{
			ID:              "qh-subghz-sniff",
			Name:            "SUB-GHZ: 433.92 MHZ OOK SNIFF",
			Kind:            SignalSubGHz,
			Category:        "SUB-GHZ RF",
			BuiltIn:         true,
			Description:     "Listen on 433.92 MHz (OOK/ASK) via CC1101 or decode automatically with RTL-SDR.",
			HowItWorks:      "Tunes the CC1101 transceiver (or host/Remote Daemon RTL-SDR) to 433.92 MHz and captures OOK envelope pulse timings plus RSSI telemetry for static-code RF analysis.",
			SetupNotes:      "Wire CC1101 via SPI (CS, SCK, MOSI, MISO) + GDO0 + 3.3V ONLY (never 5V). Attach a 17.3 cm wire antenna for 433.92 MHz.",
			RequiredModules: []string{"subghz"},
			RequiredPins:    []string{"cc1101_cs", "cc1101_gdo0", "spi_sck", "spi_mosi", "spi_miso"},
			Action:          "capture",
			Parameters:      map[string]string{"freq_mhz": "433.92", "modulation": "OOK"},
			Tags:            []string{"subghz", "433mhz", "cc1101", "rtl-sdr"},
		},
		{
			ID:              "qh-subghz-868-sniff",
			Name:            "SUB-GHZ: 868.35 MHZ EU-ISM SNIFF",
			Kind:            SignalSubGHz,
			Category:        "SUB-GHZ RF",
			BuiltIn:         true,
			Description:     "Listen on European 868.35 MHz ISM band (OOK/ASK) via CC1101.",
			HowItWorks:      "Tunes CC1101 to 868.35 MHz for European sensors, actuators, and remotes, recording GDO0 pulse timings and RSSI.",
			SetupNotes:      "CC1101 strictly on 3.3V (never 5V). Use an 8.6 cm quarter-wave wire antenna for 868.35 MHz.",
			RequiredModules: []string{"subghz"},
			RequiredPins:    []string{"cc1101_cs", "cc1101_gdo0", "spi_sck", "spi_mosi", "spi_miso"},
			Action:          "capture",
			Parameters:      map[string]string{"freq_mhz": "868.35", "modulation": "OOK"},
			Tags:            []string{"subghz", "868mhz", "cc1101", "ism"},
		},
		{
			ID:              "qh-subghz-2fsk-sniff",
			Name:            "SUB-GHZ: 433.92 MHZ 2-FSK SNIFF",
			Kind:            SignalSubGHz,
			Category:        "SUB-GHZ RF",
			BuiltIn:         true,
			Description:     "Listen on 433.92 MHz using 2-FSK modulation via CC1101.",
			HowItWorks:      "Configures CC1101 MDMCFG2 for 2-FSK (~47 kHz deviation) to capture frequency-shift keyed telemetry and modern remotes.",
			SetupNotes:      "CC1101 strictly on 3.3V with SPI + GDO0 wired per PINS tab.",
			RequiredModules: []string{"subghz"},
			RequiredPins:    []string{"cc1101_cs", "cc1101_gdo0", "spi_sck", "spi_mosi", "spi_miso"},
			Action:          "capture",
			Parameters:      map[string]string{"freq_mhz": "433.92", "modulation": "2-FSK"},
			Tags:            []string{"subghz", "433mhz", "2-fsk", "cc1101"},
		},
		{
			ID:              "qh-subghz-ev1527-tx",
			Name:            "SUB-GHZ: EV1527 TEST TX (433.92 MHZ)",
			Kind:            SignalSubGHz,
			Category:        "SUB-GHZ RF",
			BuiltIn:         true,
			Description:     "Transmit a 24-bit EV1527/PT2262 OOK test frame (0xABCDE / Key 0x5) on 433.92 MHz.",
			HowItWorks:      "Verifies CC1101 TX wiring and antenna output by keying a canonical 24-bit EV1527 fixed-code burst (ideal to verify on RTL-SDR).",
			SetupNotes:      "Attach 17.3 cm antenna to CC1101 before transmitting. Power strictly from 3.3V.",
			RequiredModules: []string{"subghz"},
			RequiredPins:    []string{"cc1101_cs", "cc1101_gdo0", "spi_sck", "spi_mosi", "spi_miso"},
			Action:          "replay",
			ActiveTX:        true,
			TriggerMode:     "button",
			Capture:         &sampleSubGhz,
			Parameters:      map[string]string{"freq_mhz": "433.92", "modulation": "OOK", "repeats": "2"},
			Tags:            []string{"subghz", "433mhz", "ev1527", "tx"},
		},
		{
			ID:              "qh-logic-uart-boot",
			Name:            "LOGIC: UART 115200 BOOTLOG CAPTURE",
			Kind:            SignalLogic,
			Category:        "LOGIC ANALYZER",
			BuiltIn:         true,
			Description:     "Capture 115200 baud UART serial boot output on CH0 (GP2) using Pi Pico.",
			HowItWorks:      "Arms RP2040 logic capture at 1 MHz on falling edge (UART start bit) and prepares the pure-Go UART decoder at 115200 8N1.",
			SetupNotes:      "Connect target UART TX -> Pico GP2 (CH0) and share GND. Strictly 3.3V logic.",
			RequiredModules: []string{"logic"},
			Action:          "capture",
			Parameters:      map[string]string{"channels": "8", "sample_rate_hz": "1000000", "protocol": "UART", "baud": "115200"},
			Tags:            []string{"logic", "uart", "115200", "pico"},
		},
		{
			ID:              "qh-bus-spi-read",
			Name:            "BUS: SPI FLASH STATUS & READ (0x05 / 0x03)",
			Kind:            SignalBus,
			Category:        "HARDWARE BUS",
			BuiltIn:         true,
			Description:     "Read SPI NOR flash status register (0x05) or initial header bytes (0x03 00 00 00).",
			HowItWorks:      "Transfers 0x03 + 24-bit start address 0x000000 followed by dummy clocks to inspect flash header bytes and write-protect status.",
			SetupNotes:      "Connect 3.3V SPI NOR flash to configured SPI_SCK, SPI_MOSI, SPI_MISO, CS, and GND.",
			RequiredModules: []string{"bus"},
			RequiredPins:    []string{"spi_sck", "spi_mosi", "spi_miso"},
			Action:          "inspect",
			Parameters:      map[string]string{"tx_hex": "03 00 00 00 00 00 00 00", "clock_hz": "1000000"},
			Tags:            []string{"bus", "spi", "flash", "read"},
		},
		{
			ID:              "qh-nfc-mifare-dump",
			Name:            "NFC: MIFARE CLASSIC 1K/4K KEY DUMP",
			Kind:            SignalNFC,
			Category:        "HF-NFC 13.56 MHZ",
			BuiltIn:         true,
			Description:     "Probe MIFARE Classic 1K/4K sectors via PN532 default/custom keys and clone Gen2 CUID Block 0.",
			HowItWorks:      "Authenticates each sector with factory and user-supplied 6-byte keys over PN532 I2C (0x24), dumps all readable blocks, and validates 4-byte UID XOR BCC before Magic Card writes.",
			SetupNotes:      "Set PN532 DIP switches to I2C (SEL0=1, SEL1=0). Writing Block 0 requires a Gen2 CUID or Gen1A Magic Card.",
			RequiredModules: []string{"nfc"},
			RequiredPins:    []string{"i2c_sda", "i2c_scl"},
			Action:          "inspect",
			Parameters:      map[string]string{"interface": "i2c", "standard": "MIFARE_CLASSIC"},
			Tags:            []string{"nfc", "mifare", "pn532", "magic"},
		},
		{
			ID:              "qh-logic-8ch",
			Name:            "LOGIC: 8-CHANNEL DIGITAL CAPTURE",
			Kind:            SignalLogic,
			Category:        "LOGIC ANALYZER",
			BuiltIn:         true,
			Description:     "Sample 8 digital lines simultaneously using RP2040 PIO + DMA.",
			HowItWorks:      "Uses the Raspberry Pi Pico PIO state machines to capture deterministic microsecond/nanosecond edge transitions across 8 channels and stream them into the multi-channel Signal Analyzer (Phase 3 firmware).",
			SetupNotes:      "Flash DA-Deck Pico (.uf2) via BOOTSEL drive. Strictly 3.3V logic on RP2040 GPIOs; use a level shifter for 5V target buses.",
			RequiredModules: []string{"logic"},
			Action:          "capture",
			Parameters:      map[string]string{"channels": "8", "sample_rate_hz": "1000000"},
			Tags:            []string{"logic", "pico", "rp2040", "pio"},
		},
		{
			ID:              "qh-bus-i2c-scan",
			Name:            "BUS: I2C ADDRESS SCANNER",
			Kind:            SignalBus,
			Category:        "HARDWARE BUS",
			BuiltIn:         true,
			Description:     "Probe 7-bit I2C addresses (0x08..0x77) to discover connected sensors and EEPROMs.",
			HowItWorks:      "Sends I2C START + address frames across the configured SDA/SCL bus and lists every responding slave device along with common chip identifications.",
			SetupNotes:      "Connect target SDA, SCL, and common GND to the configured I2C pins (with 4.7k pull-ups if the target breakout lacks them).",
			RequiredModules: []string{"bus"},
			RequiredPins:    []string{"i2c_sda", "i2c_scl"},
			Action:          "scan",
			Parameters:      map[string]string{"clock_hz": "100000"},
			Tags:            []string{"bus", "i2c", "scan"},
		},
		{
			ID:              "qh-bus-spi-jedec",
			Name:            "BUS: SPI FLASH JEDEC ID (0x9F)",
			Kind:            SignalBus,
			Category:        "HARDWARE BUS",
			BuiltIn:         true,
			Description:     "Read SPI NOR flash manufacturer and capacity JEDEC ID bytes via 0x9F command.",
			HowItWorks:      "Asserts CS low, shifts 0x9F followed by three dummy bytes over SPI Mode 0, and returns the chip manufacturer, memory type, and capacity bytes.",
			SetupNotes:      "Connect target SPI flash (3.3V only!) to configured SPI_SCK, SPI_MOSI, SPI_MISO, CS, and GND.",
			RequiredModules: []string{"bus"},
			RequiredPins:    []string{"spi_sck", "spi_mosi", "spi_miso"},
			Action:          "inspect",
			Parameters:      map[string]string{"tx_hex": "9F 00 00 00", "clock_hz": "1000000"},
			Tags:            []string{"bus", "spi", "flash", "jedec"},
		},
		{
			ID:              "qh-pico-usb-hid",
			Name:            "HID: USB KEYBOARD MACRO (PICO)",
			Kind:            SignalHID,
			Category:        "USB-HID (RP2040)",
			BuiltIn:         true,
			Description:     "Execute authorized USB-HID keystroke automation macros from a Raspberry Pi Pico.",
			HowItWorks:      "Uses the RP2040 native TinyUSB HID stack to emit deterministic keyboard sequences (STRING, ENTER, TAB, DELAY) for endpoint resilience testing or lab automation.",
			SetupNotes:      "Requires Raspberry Pi Pico (RP2040) flashed with DA-Deck Pico UF2. Requires explicit Armed confirmation before keystrokes are sent.",
			RequiredModules: []string{"hid"},
			Action:          "replay",
			ActiveTX:        true,
			Parameters:      map[string]string{"key_delay_ms": "15"},
			Tags:            []string{"hid", "usb", "pico", "rp2040"},
		},
		{
			ID:              "qh-rfid-125k-read",
			Name:            "RFID: 125 KHZ EM4100 READ",
			Kind:            SignalRFID,
			Category:        "LF-RFID 125 KHZ",
			BuiltIn:         true,
			Description:     "Read 125 kHz EM4100 tags via UART (RDM6300) and verify XOR frame checksums.",
			HowItWorks:      "Parses 14-byte 9600-baud UART frames emitted by 125 kHz readers, validates the checksum byte, extracts Facility/Card IDs, and stores backups in the encrypted Vault.",
			SetupNotes:      "Connect RDM6300 TX -> RFID_RX (9600 baud). Power RDM6300 with 5V and use a 1k/2k voltage divider on TX when wiring to 3.3V ESP32 or Pi Pico inputs.",
			RequiredModules: []string{"rfid"},
			RequiredPins:    []string{"rfid_rx"},
			Action:          "capture",
			Parameters:      map[string]string{"baud": "9600", "standard": "EM4100"},
			Tags:            []string{"rfid", "125khz", "rdm6300"},
		},
		{
			ID:              "qh-nfc-pn532-inspect",
			Name:            "NFC: 13.56 MHZ PN532 READ/WRITE",
			Kind:            SignalNFC,
			Category:        "HF-NFC 13.56 MHZ",
			BuiltIn:         true,
			Description:     "Inspect ISO 14443A / NTAG / MIFARE tags and read or write NDEF payloads.",
			HowItWorks:      "Communicates with an attached PN532 transceiver over I2C or SPI to read UID, ATQA, SAK, NDEF records, and page dumps, or write verified NDEF records to writable tags.",
			SetupNotes:      "Set PN532 DIP switches to I2C (or SPI) mode, connect to 3.3V/GND and the configured I2C/SPI pins.",
			RequiredModules: []string{"nfc"},
			RequiredPins:    []string{"i2c_sda", "i2c_scl"},
			Action:          "inspect",
			Parameters:      map[string]string{"interface": "i2c"},
			Tags:            []string{"nfc", "pn532", "13.56mhz"},
		},
		{
			ID:              "qh-ble-gatt-scan",
			Name:            "BLE: ADVERTISEMENT & GATT SCAN",
			Kind:            SignalBLE,
			Category:        "BLUETOOTH / BLE",
			BuiltIn:         true,
			Description:     "Discover nearby BLE peripherals, RSSI, manufacturer data, and inspect GATT services.",
			HowItWorks:      "Performs passive/active BLE scanning on ESP32 / ESP32-C6 (or Linux USB-BT HCI via Remote Daemon) and enumerates readable/writable GATT characteristics on authorized devices.",
			SetupNotes:      "No external wiring required on ESP32 or ESP32-C6. For Linux HCI inspection, attach a USB Bluetooth dongle locally or via Remote Daemon.",
			RequiredModules: []string{"ble"},
			Action:          "scan",
			Parameters:      map[string]string{"duration_s": "8"},
			Tags:            []string{"ble", "bluetooth", "gatt"},
		},
		{
			ID:              "qh-wifi-audit",
			Name:            "WIFI: 2.4 / 5 GHZ SECURITY AUDIT",
			Kind:            SignalWiFi,
			Category:        "WI-FI AUDIT",
			BuiltIn:         true,
			Description:     "Survey authorized wireless networks, security modes (WPA2/WPA3/PMF), and channel load.",
			HowItWorks:      "Uses ESP32/ESP32-C6 for quick 2.4 GHz AP telemetry directly over USB, or orchestrates standard Linux wireless tools on a dual-band monitor-mode USB adapter (e.g., ALFA AWUS036ACHM) locally or via Remote Daemon.",
			SetupNotes:      "2.4 GHz scan works out-of-the-box on ESP32/C6. For 5 GHz + monitor-mode audits, pass a Linux-compatible USB Wi-Fi adapter to a Linux host or VM running doubleagent-daemon.",
			RequiredModules: []string{"wifi"},
			Action:          "audit",
			Parameters:      map[string]string{"band": "2.4+5ghz"},
			Tags:            []string{"wifi", "audit", "pmf", "wpa3"},
		},
		{
			ID:              "qh-zigbee-scan",
			Name:            "802.15.4: ZIGBEE / THREAD RECON",
			Kind:            SignalZigbee,
			Category:        "802.15.4 IOT",
			BuiltIn:         true,
			Description:     "Scan IEEE 802.15.4 channels (11..26) for Zigbee and Thread PAN activity on ESP32-C6.",
			HowItWorks:      "Leverages the ESP32-C6 native 802.15.4 radio to survey channel energy, PAN IDs, and coordinator beacons across authorized smart-home deployments.",
			SetupNotes:      "Requires an ESP32-C6 board (native 802.15.4 radio; no external transceiver wiring required).",
			RequiredModules: []string{"zigbee"},
			Action:          "scan",
			Parameters:      map[string]string{"channels": "11-26"},
			Tags:            []string{"zigbee", "thread", "802.15.4", "esp32c6"},
		},
	}
}

// LoadQuickhacksFromFile reads external quickhacks JSON, returning an empty slice if missing.
func LoadQuickhacksFromFile(customPath string) ([]QuickhackItem, error) {
	return loadJSONTemplateList(customPath, QuickhacksFileName, func() []QuickhackItem {
		return []QuickhackItem{}
	})
}

// SaveQuickhacksToFile atomically persists custom quickhacks to an external JSON store.
func SaveQuickhacksToFile(customPath string, items []QuickhackItem) error {
	target := ResolveManagedJSONFilePath(customPath, QuickhacksFileName)
	return saveJSONFileAtomic(target, items)
}
