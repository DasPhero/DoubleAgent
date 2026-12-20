package cyberdeck

import (
	"context"
	"encoding/hex"
	"errors"
	"fmt"
	"math"
	"strings"
	"time"

	"doubleagent/backend/core"
)

// RunLogicCapture acquires multi-channel digital samples from a connected RP2040/DA-Deck board (or simulator) (F-50).
func (m *Manager) RunLogicCapture(ctx context.Context, rawReq core.LogicCaptureRequest) (core.LogicCaptureResult, error) {
	req, err := core.NormalizeLogicCaptureRequest(rawReq)
	if err != nil {
		return core.LogicCaptureResult{}, err
	}

	st := m.Status()
	if !st.Connected {
		return core.LogicCaptureResult{}, errors.New("cyberdeck is not connected")
	}

	if st.Simulated {
		demo := core.SynthesizeDemoLogicCapture(req.SampleRateHz, req.SampleCount)
		demo.ID = randomCaptureID()
		demo.CapturedAt = time.Now().UTC().Format(time.RFC3339)
		demo.BoardID = st.BoardID
		if req.Channels > 8 {
			demo.ChannelCount = req.Channels
			for ch := len(demo.ChannelNames); ch < req.Channels; ch++ {
				demo.ChannelNames = append(demo.ChannelNames, fmt.Sprintf("CH%d: DIO", ch))
			}
		}
		return demo, nil
	}

	resp, err := m.sendCommand(ctx, map[string]any{
		"cmd":            "logic.capture",
		"channels":       req.Channels,
		"sample_rate_hz": req.SampleRateHz,
		"sample_count":   req.SampleCount,
		"trigger_ch":     req.TriggerChannel,
		"trigger_edge":   req.TriggerEdge,
	})
	if err != nil {
		return core.LogicCaptureResult{}, err
	}

	rawBytes, err := hex.DecodeString(strings.TrimSpace(resp.SamplesHex))
	if err != nil || len(rawBytes) == 0 {
		return core.LogicCaptureResult{}, errors.New("invalid or empty samples_hex returned by logic analyzer")
	}

	width := resp.SampleWidth
	if width != 2 {
		width = 1
	}
	var samples []uint16
	if width == 1 {
		samples = make([]uint16, len(rawBytes))
		for i, b := range rawBytes {
			samples[i] = uint16(b)
		}
	} else {
		count := len(rawBytes) / 2
		samples = make([]uint16, count)
		for i := 0; i < count; i++ {
			samples[i] = uint16(rawBytes[2*i]) | (uint16(rawBytes[2*i+1]) << 8)
		}
	}

	// Use the sample rate the firmware actually achieved (older firmware does not
	// report it). Decoding UART/I2C/SPI on the requested rate gives wrong timings
	// whenever the capture loop cannot keep up.
	rate := req.SampleRateHz
	if resp.ActualRateHz > 0 {
		rate = resp.ActualRateHz
	}

	chNames := make([]string, req.Channels)
	for i := 0; i < req.Channels; i++ {
		chNames[i] = fmt.Sprintf("CH%d: GP%d", i, i+2)
	}

	return core.LogicCaptureResult{
		ID:           randomCaptureID(),
		CapturedAt:   time.Now().UTC().Format(time.RFC3339),
		BoardID:      st.BoardID,
		SampleRateHz: rate,
		ChannelCount: req.Channels,
		ChannelNames: chNames,
		TriggerIndex: resp.TriggerIdx,
		DurationUS:   math.Round((float64(len(samples))*1_000_000.0/float64(rate))*10) / 10,
		Samples:      samples,
	}, nil
}

// RunBusI2CScan sweeps 7-bit I2C addresses (0x08..0x77) on the connected deck (F-50).
func (m *Manager) RunBusI2CScan(ctx context.Context) (core.BusI2CScanResult, error) {
	st := m.Status()
	if !st.Connected {
		return core.BusI2CScanResult{}, errors.New("cyberdeck is not connected")
	}

	res := core.BusI2CScanResult{
		BoardID:   st.BoardID,
		SdaPin:    st.Pins["i2c_sda"],
		SclPin:    st.Pins["i2c_scl"],
		ClockHz:   100000,
		Devices:   []core.BusI2CDevice{},
		ScannedAt: time.Now().UTC().Format(time.RFC3339),
	}

	if st.Simulated {
		for _, addr := range []uint8{0x24, 0x3C, 0x50, 0x76} {
			res.Devices = append(res.Devices, core.BusI2CDevice{
				Address:    addr,
				AddressHex: fmt.Sprintf("0x%02X", addr),
				KnownChip:  core.KnownI2CAddressLabel(addr),
			})
		}
		return res, nil
	}

	resp, err := m.sendCommand(ctx, map[string]any{
		"cmd":      "bus.i2c.scan",
		"clock_hz": 100000,
	})
	if err != nil {
		return core.BusI2CScanResult{}, err
	}

	for _, a := range resp.Addrs {
		if a < 0 || a > 0x7F {
			continue
		}
		u := uint8(a)
		res.Devices = append(res.Devices, core.BusI2CDevice{
			Address:    u,
			AddressHex: fmt.Sprintf("0x%02X", u),
			KnownChip:  core.KnownI2CAddressLabel(u),
		})
	}
	return res, nil
}

// RunBusSpiTransfer executes a full-duplex SPI byte transfer on the connected deck (F-50).
func (m *Manager) RunBusSpiTransfer(ctx context.Context, req core.BusSpiTransferRequest) (core.BusSpiTransferResult, error) {
	st := m.Status()
	if !st.Connected {
		return core.BusSpiTransferResult{}, errors.New("cyberdeck is not connected")
	}

	cleanHex := strings.ToUpper(strings.ReplaceAll(strings.TrimSpace(req.TxHex), " ", ""))
	cleanHex = strings.ReplaceAll(cleanHex, "0X", "")
	if cleanHex == "" {
		return core.BusSpiTransferResult{}, errors.New("txHex is required")
	}
	txBytes, err := hex.DecodeString(cleanHex)
	if err != nil || len(txBytes) == 0 {
		return core.BusSpiTransferResult{}, fmt.Errorf("invalid hex bytes %q", req.TxHex)
	}
	if len(txBytes) > 256 {
		return core.BusSpiTransferResult{}, errors.New("SPI transfer capped at 256 bytes per frame")
	}

	clockHz := req.ClockHz
	if clockHz <= 0 {
		clockHz = 1000000
	}

	if st.Simulated {
		rxBytes := make([]byte, len(txBytes))
		// Respond with a realistic Winbond W25Q32 JEDEC ID when queried with 0x9F
		if txBytes[0] == 0x9F && len(txBytes) >= 4 {
			rxBytes[0] = 0xFF
			rxBytes[1] = 0xEF // Winbond
			rxBytes[2] = 0x40 // SPI NOR
			rxBytes[3] = 0x16 // 32 Mbit
		}
		rxHex := formatSpacedHex(rxBytes)
		summary := ""
		if txBytes[0] == 0x9F && len(rxBytes) >= 4 && rxBytes[1] == 0xEF {
			summary = "Detected Winbond W25Q32 SPI Flash (JEDEC EF 40 16)"
		}
		return core.BusSpiTransferResult{
			TxHex:   formatSpacedHex(txBytes),
			RxHex:   rxHex,
			Length:  len(txBytes),
			Summary: summary,
		}, nil
	}

	resp, err := m.sendCommand(ctx, map[string]any{
		"cmd":      "bus.spi.xfer",
		"tx_hex":   strings.ToUpper(hex.EncodeToString(txBytes)),
		"clock_hz": clockHz,
		"mode":     req.Mode,
		"cs_pin":   req.CsPin,
	})
	if err != nil {
		return core.BusSpiTransferResult{}, err
	}

	rxClean := strings.ReplaceAll(strings.TrimSpace(resp.RxHex), " ", "")
	rxBytes, _ := hex.DecodeString(rxClean)
	return core.BusSpiTransferResult{
		TxHex:  formatSpacedHex(txBytes),
		RxHex:  formatSpacedHex(rxBytes),
		Length: len(txBytes),
	}, nil
}

// SetGpioPin configures a GPIO pin mode and reads/writes its digital level on the connected deck (F-50).
func (m *Manager) SetGpioPin(ctx context.Context, pin int, mode string, value int) (core.GpioPinState, error) {
	st := m.Status()
	if !st.Connected {
		return core.GpioPinState{}, errors.New("cyberdeck is not connected")
	}
	mode = strings.ToLower(strings.TrimSpace(mode))
	switch mode {
	case "input", "input_pullup", "output":
	default:
		return core.GpioPinState{}, fmt.Errorf("invalid GPIO mode %q", mode)
	}
	if value != 0 {
		value = 1
	}

	if st.Simulated {
		return core.GpioPinState{Pin: pin, Mode: mode, Value: value}, nil
	}

	resp, err := m.sendCommand(ctx, map[string]any{
		"cmd":  "gpio.set",
		"pin":  pin,
		"mode": mode,
		"val":  value,
	})
	if err != nil {
		return core.GpioPinState{}, err
	}
	outVal := value
	if mode != "output" {
		outVal = resp.GpioValue
	}
	return core.GpioPinState{Pin: pin, Mode: mode, Value: outVal}, nil
}

// SetPwmOutput configures a hardware PWM / servo signal on a board GPIO pin (F-50).
func (m *Manager) SetPwmOutput(ctx context.Context, cfg core.PwmConfig) error {
	st := m.Status()
	if !st.Connected {
		return errors.New("cyberdeck is not connected")
	}
	if cfg.FreqHz < 1 || cfg.FreqHz > 1000000 {
		return fmt.Errorf("PWM frequency %d Hz out of range (1..1000000)", cfg.FreqHz)
	}
	if cfg.DutyPct < 0 || cfg.DutyPct > 100 {
		return fmt.Errorf("PWM duty cycle %d%% out of range (0..100)", cfg.DutyPct)
	}
	if st.Simulated {
		return nil
	}
	_, err := m.sendCommand(ctx, map[string]any{
		"cmd":      "pwm.set",
		"pin":      cfg.Pin,
		"freq_hz":  cfg.FreqHz,
		"duty_pct": cfg.DutyPct,
	})
	return err
}

// ExecuteHidMacro runs an authorized keyboard macro on a native-USB board (Raspberry Pi Pico RP2040) (F-50).
func (m *Manager) ExecuteHidMacro(ctx context.Context, req core.HidMacroRequest) error {
	if err := core.ValidateHidMacro(req); err != nil {
		return err
	}
	st := m.Status()
	if !st.Connected {
		return errors.New("cyberdeck is not connected")
	}
	hasHid := false
	for _, mod := range st.Modules {
		if mod == "hid" {
			hasHid = true
			break
		}
	}
	if !hasHid {
		return fmt.Errorf("connected board %q does not support native USB-HID (requires Raspberry Pi Pico)", st.BoardID)
	}

	delayMS := req.KeyDelayMS
	if delayMS <= 0 {
		delayMS = 15
	}
	if st.Simulated {
		return nil
	}
	_, err := m.sendCommand(ctx, map[string]any{
		"cmd":          "hid.run",
		"script":       req.Script,
		"key_delay_ms": delayMS,
	})
	return err
}

func formatSpacedHex(b []byte) string {
	if len(b) == 0 {
		return ""
	}
	parts := make([]string, len(b))
	for i, v := range b {
		parts[i] = fmt.Sprintf("%02X", v)
	}
	return strings.Join(parts, " ")
}

func formatPrintableASCII(b []byte) string {
	if len(b) == 0 {
		return ""
	}
	var sb strings.Builder
	for _, c := range b {
		if c >= 32 && c <= 126 {
			sb.WriteByte(c)
		} else {
			sb.WriteByte('.')
		}
	}
	return sb.String()
}

// RunBusI2CXfer executes a combined I2C write-then-read register transaction (0x08..0x77) (F-50).
func (m *Manager) RunBusI2CXfer(ctx context.Context, req core.BusI2CXferRequest) (core.BusI2CXferResult, error) {
	st := m.Status()
	if !st.Connected {
		return core.BusI2CXferResult{}, errors.New("cyberdeck is not connected")
	}
	if req.Address < 0x08 || req.Address > 0x77 {
		return core.BusI2CXferResult{}, fmt.Errorf("7-bit I2C address 0x%02X out of range (0x08..0x77)", req.Address)
	}
	if req.ReadLen < 0 || req.ReadLen > 128 {
		return core.BusI2CXferResult{}, fmt.Errorf("read length %d out of range (0..128)", req.ReadLen)
	}

	var txBytes []byte
	cleanHex := strings.ToUpper(strings.ReplaceAll(strings.TrimSpace(req.WriteHex), " ", ""))
	cleanHex = strings.ReplaceAll(cleanHex, "0X", "")
	if cleanHex != "" {
		b, err := hex.DecodeString(cleanHex)
		if err != nil {
			return core.BusI2CXferResult{}, fmt.Errorf("invalid I2C write hex %q", req.WriteHex)
		}
		if len(b) > 128 {
			return core.BusI2CXferResult{}, errors.New("I2C write payload capped at 128 bytes")
		}
		txBytes = b
	}
	if len(txBytes) == 0 && req.ReadLen == 0 {
		return core.BusI2CXferResult{}, errors.New("specify writeHex bytes, readLen > 0, or both")
	}

	clockHz := req.ClockHz
	if clockHz <= 0 {
		clockHz = 100000
	}

	if st.Simulated {
		rxBytes := make([]byte, req.ReadLen)
		if req.ReadLen > 0 {
			switch req.Address {
			case 0x76, 0x77:
				// BME280 / BMP280 WHO_AM_I register 0xD0 -> 0x60
				rxBytes[0] = 0x60
				for i := 1; i < len(rxBytes); i++ {
					rxBytes[i] = byte(0x20 + i)
				}
			case 0x50:
				demo := []byte("DA-EEPROM-CFG\x00\x01\x02")
				for i := range rxBytes {
					rxBytes[i] = demo[i%len(demo)]
				}
			case 0x24:
				// PN532 firmware version response stub
				demo := []byte{0x32, 0x01, 0x06, 0x07}
				for i := range rxBytes {
					rxBytes[i] = demo[i%len(demo)]
				}
			default:
				for i := range rxBytes {
					rxBytes[i] = byte(0xA0 + (i & 0x0F))
				}
			}
		}
		chip := core.KnownI2CAddressLabel(req.Address)
		return core.BusI2CXferResult{
			AddressHex: fmt.Sprintf("0x%02X", req.Address),
			TxHex:      formatSpacedHex(txBytes),
			RxHex:      formatSpacedHex(rxBytes),
			RxAscii:    formatPrintableASCII(rxBytes),
			Summary:    fmt.Sprintf("I2C 0x%02X (%s): wrote %dB, read %dB", req.Address, chip, len(txBytes), len(rxBytes)),
		}, nil
	}

	resp, err := m.sendCommand(ctx, map[string]any{
		"cmd":       "bus.i2c.xfer",
		"addr":      int(req.Address),
		"write_hex": strings.ToUpper(hex.EncodeToString(txBytes)),
		"read_len":  req.ReadLen,
		"clock_hz":  clockHz,
	})
	if err != nil {
		return core.BusI2CXferResult{}, err
	}
	rxClean := strings.ReplaceAll(strings.TrimSpace(resp.RxHex), " ", "")
	rxBytes, _ := hex.DecodeString(rxClean)
	chip := core.KnownI2CAddressLabel(req.Address)
	return core.BusI2CXferResult{
		AddressHex: fmt.Sprintf("0x%02X", req.Address),
		TxHex:      formatSpacedHex(txBytes),
		RxHex:      formatSpacedHex(rxBytes),
		RxAscii:    formatPrintableASCII(rxBytes),
		Summary:    fmt.Sprintf("I2C 0x%02X (%s): wrote %dB, read %dB", req.Address, chip, len(txBytes), len(rxBytes)),
	}, nil
}

// RunBusUartXfer sends raw hex or text bytes over the deck's secondary hardware UART and reads any reply (F-50).
func (m *Manager) RunBusUartXfer(ctx context.Context, req core.BusUartXferRequest) (core.BusUartXferResult, error) {
	st := m.Status()
	if !st.Connected {
		return core.BusUartXferResult{}, errors.New("cyberdeck is not connected")
	}

	var txBytes []byte
	if strings.TrimSpace(req.TxHex) != "" {
		clean := strings.ToUpper(strings.ReplaceAll(strings.TrimSpace(req.TxHex), " ", ""))
		clean = strings.ReplaceAll(clean, "0X", "")
		b, err := hex.DecodeString(clean)
		if err != nil || len(b) == 0 {
			return core.BusUartXferResult{}, fmt.Errorf("invalid UART hex payload %q", req.TxHex)
		}
		txBytes = b
	} else if req.TxText != "" {
		txBytes = []byte(req.TxText)
	} else {
		return core.BusUartXferResult{}, errors.New("provide txText or txHex for UART transfer")
	}
	if len(txBytes) > 256 {
		return core.BusUartXferResult{}, errors.New("UART payload capped at 256 bytes")
	}
	baud := req.BaudRate
	if baud <= 0 {
		baud = 115200
	}
	timeoutMS := req.TimeoutMS
	if timeoutMS <= 0 || timeoutMS > 3000 {
		timeoutMS = 250
	}

	if st.Simulated {
		rxBytes := append([]byte("OK: "), txBytes...)
		return core.BusUartXferResult{
			BaudRate: baud,
			TxHex:    formatSpacedHex(txBytes),
			RxHex:    formatSpacedHex(rxBytes),
			RxAscii:  formatPrintableASCII(rxBytes),
			Summary:  fmt.Sprintf("UART @ %d baud: sent %dB, received %dB", baud, len(txBytes), len(rxBytes)),
		}, nil
	}

	resp, err := m.sendCommand(ctx, map[string]any{
		"cmd":        "bus.uart.xfer",
		"tx_hex":     strings.ToUpper(hex.EncodeToString(txBytes)),
		"baud_rate":  baud,
		"timeout_ms": timeoutMS,
	})
	if err != nil {
		return core.BusUartXferResult{}, err
	}
	rxClean := strings.ReplaceAll(strings.TrimSpace(resp.RxHex), " ", "")
	rxBytes, _ := hex.DecodeString(rxClean)
	return core.BusUartXferResult{
		BaudRate: baud,
		TxHex:    formatSpacedHex(txBytes),
		RxHex:    formatSpacedHex(rxBytes),
		RxAscii:  formatPrintableASCII(rxBytes),
		Summary:  fmt.Sprintf("UART @ %d baud: sent %dB, received %dB", baud, len(txBytes), len(rxBytes)),
	}, nil
}

// RunBusOneWireScan runs a 1-Wire SEARCH ROM on the deck's onewire pin (Pico, EXT2 pin 12) (F-50).
func (m *Manager) RunBusOneWireScan(ctx context.Context) (core.BusOneWireScanResult, error) {
	st := m.Status()
	if !st.Connected {
		return core.BusOneWireScanResult{}, errors.New("cyberdeck is not connected")
	}
	res := core.BusOneWireScanResult{
		BoardID:   st.BoardID,
		Pin:       st.Pins["onewire"],
		Devices:   []core.BusOneWireDevice{},
		ScannedAt: time.Now().UTC().Format(time.RFC3339),
	}
	if st.Simulated {
		// AN27 iButton example + a DS18B20 (valid CRCs)
		for _, rom := range []string{"021CB801000000A2", simulatedDS18B20ROM()} {
			if dev, err := core.DecodeOneWireROM(rom); err == nil {
				res.Devices = append(res.Devices, dev)
			}
		}
		if res.Pin == 0 {
			res.Pin = 14
		}
		return res, nil
	}
	resp, err := m.sendCommand(ctx, map[string]any{"cmd": "onewire.search"})
	if err != nil {
		return core.BusOneWireScanResult{}, err
	}
	if resp.Pin > 0 {
		res.Pin = resp.Pin
	}
	for _, rom := range resp.Roms {
		if dev, err := core.DecodeOneWireROM(rom); err == nil {
			res.Devices = append(res.Devices, dev)
		}
	}
	return res, nil
}

func simulatedDS18B20ROM() string {
	rom := []byte{0x28, 0xFF, 0x4C, 0x60, 0x91, 0x16, 0x04}
	rom = append(rom, core.OneWireCRC8(rom))
	return strings.ToUpper(hex.EncodeToString(rom))
}
