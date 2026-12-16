package core

import (
	"errors"
	"fmt"
	"math"
	"strings"
)

const (
	MaxLogicChannels = 16
	MaxLogicSamples  = 32768
)

// LogicCaptureRequest configures a multi-channel digital capture on RP2040 PIO or SUMP hardware (F-50).
type LogicCaptureRequest struct {
	Channels       int    `json:"channels"`       // 1..16 (default 8)
	SampleRateHz   int    `json:"sampleRateHz"`   // 10000..20000000 (default 1000000)
	SampleCount    int    `json:"sampleCount"`    // 64..32768 (default 2048)
	TriggerChannel int    `json:"triggerChannel"` // -1 = immediate, 0..15 = channel index
	TriggerEdge    string `json:"triggerEdge"`    // "none" | "rising" | "falling" | "any"
}

// DecodedBusFrame represents one protocol-decoded event overlaid onto a multi-channel logic capture.
type DecodedBusFrame struct {
	Protocol    string `json:"protocol"` // "UART" | "I2C" | "SPI"
	Channel     int    `json:"channel"`
	StartSample int    `json:"startSample"`
	EndSample   int    `json:"endSample"`
	Label       string `json:"label"`
	HexValue    string `json:"hexValue,omitempty"`
	Kind        string `json:"kind,omitempty"` // "start" | "addr" | "data" | "stop" | "byte" | "err"
}

// LogicCaptureResult stores packed multi-channel digital samples (bit i = channel i) and decoded frames.
type LogicCaptureResult struct {
	ID            string            `json:"id"`
	CapturedAt    string            `json:"capturedAt"`
	BoardID       string            `json:"boardId,omitempty"`
	SampleRateHz  int               `json:"sampleRateHz"`
	ChannelCount  int               `json:"channelCount"`
	ChannelNames  []string          `json:"channelNames,omitempty"`
	TriggerIndex  int               `json:"triggerIndex"`
	DurationUS    float64           `json:"durationUs"`
	Samples       []uint16          `json:"samples"`
	DecodedFrames []DecodedBusFrame `json:"decodedFrames,omitempty"`
}

// BusI2CDevice describes a responding 7-bit I2C slave address.
type BusI2CDevice struct {
	Address    uint8  `json:"address"`
	AddressHex string `json:"addressHex"`
	KnownChip  string `json:"knownChip,omitempty"`
}

// BusI2CScanResult holds the result of a 7-bit I2C bus sweep (0x08..0x77).
type BusI2CScanResult struct {
	BoardID   string         `json:"boardId,omitempty"`
	SdaPin    int            `json:"sdaPin"`
	SclPin    int            `json:"sclPin"`
	ClockHz   int            `json:"clockHz"`
	Devices   []BusI2CDevice `json:"devices"`
	ScannedAt string         `json:"scannedAt"`
}

// BusSpiTransferRequest sends raw hex bytes over SPI and reads simultaneous MISO bytes.
type BusSpiTransferRequest struct {
	TxHex   string `json:"txHex"` // e.g. "9F 00 00 00"
	ClockHz int    `json:"clockHz,omitempty"`
	Mode    int    `json:"mode,omitempty"` // 0..3
	CsPin   int    `json:"csPin,omitempty"`
}

// BusSpiTransferResult returns the simultaneous TX and RX hex frames from an SPI transfer.
type BusSpiTransferResult struct {
	TxHex   string `json:"txHex"`
	RxHex   string `json:"rxHex"`
	Length  int    `json:"length"`
	Summary string `json:"summary,omitempty"`
}

// GpioPinState represents a configured digital GPIO pin state on the connected deck.
type GpioPinState struct {
	Pin   int    `json:"pin"`
	Mode  string `json:"mode"`  // "input" | "input_pullup" | "output"
	Value int    `json:"value"` // 0 or 1
}

// PwmConfig sets a hardware PWM / servo output signal on a board GPIO pin.
type PwmConfig struct {
	Pin     int `json:"pin"`
	FreqHz  int `json:"freqHz"`  // e.g., 50 for servo, 1000..40000 for PWM
	DutyPct int `json:"dutyPct"` // 0..100
}

// HidMacroRequest defines a keyboard macro executed by a native-USB board (Raspberry Pi Pico RP2040).
type HidMacroRequest struct {
	Name         string `json:"name"`
	Script       string `json:"script"` // Simple line-oriented macro: STRING <text>, ENTER, TAB, DELAY <ms>
	KeyDelayMS   int    `json:"keyDelayMs,omitempty"`
	ConfirmArmed bool   `json:"confirmArmed"`
}

// NormalizeLogicCaptureRequest validates and clamps logic capture parameters.
func NormalizeLogicCaptureRequest(req LogicCaptureRequest) (LogicCaptureRequest, error) {
	if req.Channels <= 0 {
		req.Channels = 8
	}
	if req.Channels > MaxLogicChannels {
		return req, fmt.Errorf("channels %d exceeds max %d", req.Channels, MaxLogicChannels)
	}
	if req.SampleRateHz <= 0 {
		req.SampleRateHz = 1000000
	}
	if req.SampleRateHz < 10000 || req.SampleRateHz > 20000000 {
		return req, fmt.Errorf("sample rate %d Hz out of bounds (10 kHz..20 MHz)", req.SampleRateHz)
	}
	if req.SampleCount <= 0 {
		req.SampleCount = 2048
	}
	if req.SampleCount < 64 {
		req.SampleCount = 64
	}
	if req.SampleCount > MaxLogicSamples {
		req.SampleCount = MaxLogicSamples
	}
	req.TriggerEdge = strings.ToLower(strings.TrimSpace(req.TriggerEdge))
	switch req.TriggerEdge {
	case "", "none":
		req.TriggerEdge = "none"
		req.TriggerChannel = -1
	case "rising", "falling", "any":
		if req.TriggerChannel < 0 || req.TriggerChannel >= req.Channels {
			return req, fmt.Errorf("trigger channel %d out of range (0..%d)", req.TriggerChannel, req.Channels-1)
		}
	default:
		return req, fmt.Errorf("invalid trigger edge %q", req.TriggerEdge)
	}
	return req, nil
}

// ValidateHidMacro verifies safety gating and bounds before running a USB-HID macro on a Pi Pico.
func ValidateHidMacro(req HidMacroRequest) error {
	if !req.ConfirmArmed {
		return errors.New("USB-HID execution requires explicit armed confirmation (confirmArmed=true)")
	}
	script := strings.TrimSpace(req.Script)
	if script == "" {
		return errors.New("HID macro script cannot be empty")
	}
	if len(script) > 4096 {
		return errors.New("HID macro script exceeds 4096 byte limit")
	}
	return nil
}

// KnownI2CAddressLabel returns common hardware device names for standard 7-bit I2C addresses.
func KnownI2CAddressLabel(addr uint8) string {
	switch addr {
	case 0x20, 0x21, 0x22, 0x23, 0x27:
		return "PCF8574 / MCP23017 I/O Expander"
	case 0x24:
		return "PN532 NFC Transceiver"
	case 0x3C, 0x3D:
		return "SSD1306 / SH1106 OLED Display"
	case 0x40:
		return "INA219 / PCA9685 / HTU21D"
	case 0x48, 0x49, 0x4A, 0x4B:
		return "ADS1115 ADC / TMP102 Temp"
	case 0x50, 0x51, 0x52, 0x53, 0x54, 0x55, 0x56, 0x57:
		return "24Cxx I2C EEPROM"
	case 0x68:
		return "DS3231 RTC / MPU6050 IMU"
	case 0x76, 0x77:
		return "BME280 / BMP280 Env Sensor"
	default:
		return "Generic I2C Device"
	}
}

// DecodeLogicUART decodes 8N1 asynchronous UART frames directly from sampled digital logic bits (F-50).
func DecodeLogicUART(samples []uint16, sampleRateHz int, channel int, baudRate int) []DecodedBusFrame {
	if len(samples) < 16 || sampleRateHz <= 0 || channel < 0 || channel >= MaxLogicChannels {
		return nil
	}
	if baudRate <= 0 {
		baudRate = 115200
	}
	samplesPerBit := float64(sampleRateHz) / float64(baudRate)
	if samplesPerBit < 2.0 {
		return nil
	}

	bitAt := func(idx int) int {
		if idx < 0 || idx >= len(samples) {
			return 1
		}
		return int((samples[idx] >> uint(channel)) & 1)
	}

	var frames []DecodedBusFrame
	i := 1
	for i < len(samples) {
		// Detect falling edge of START bit (1 -> 0)
		if bitAt(i-1) == 1 && bitAt(i) == 0 {
			startSample := i
			// Confirm start bit is still LOW at its midpoint
			midStart := startSample + int(math.Round(samplesPerBit*0.5))
			if midStart >= len(samples) || bitAt(midStart) != 0 {
				i++
				continue
			}

			var b uint8
			valid := true
			for bitIdx := 0; bitIdx < 8; bitIdx++ {
				samplePos := startSample + int(math.Round(samplesPerBit*(1.5+float64(bitIdx))))
				if samplePos >= len(samples) {
					valid = false
					break
				}
				if bitAt(samplePos) == 1 {
					b |= (1 << uint(bitIdx))
				}
			}
			stopPos := startSample + int(math.Round(samplesPerBit*9.5))
			if !valid || stopPos >= len(samples) {
				break
			}
			endSample := startSample + int(math.Round(samplesPerBit*10.0))
			if endSample >= len(samples) {
				endSample = len(samples) - 1
			}

			kind := "byte"
			label := fmt.Sprintf("0x%02X", b)
			if b >= 32 && b <= 126 {
				label = fmt.Sprintf("'%c' 0x%02X", b, b)
			}
			if bitAt(stopPos) != 1 {
				kind = "err"
				label += " !STOP"
			}

			frames = append(frames, DecodedBusFrame{
				Protocol:    "UART",
				Channel:     channel,
				StartSample: startSample,
				EndSample:   endSample,
				Label:       label,
				HexValue:    fmt.Sprintf("0x%02X", b),
				Kind:        kind,
			})
			i = stopPos + 1
			continue
		}
		i++
	}
	return frames
}

// DecodeLogicI2C decodes I2C START, 7-bit address + R/W, data bytes + ACK/NACK, and STOP conditions (F-50).
func DecodeLogicI2C(samples []uint16, sdaCh int, sclCh int) []DecodedBusFrame {
	if len(samples) < 8 || sdaCh < 0 || sclCh < 0 || sdaCh >= MaxLogicChannels || sclCh >= MaxLogicChannels || sdaCh == sclCh {
		return nil
	}
	bitAt := func(idx, ch int) int {
		return int((samples[idx] >> uint(ch)) & 1)
	}

	var frames []DecodedBusFrame
	inTransaction := false
	expectAddr := false
	bitCount := 0
	var curByte uint8
	byteStart := 0

	for i := 1; i < len(samples); i++ {
		prevSDA, curSDA := bitAt(i-1, sdaCh), bitAt(i, sdaCh)
		prevSCL, curSCL := bitAt(i-1, sclCh), bitAt(i, sclCh)

		// START condition: SDA falls while SCL is HIGH
		if prevSCL == 1 && curSCL == 1 && prevSDA == 1 && curSDA == 0 {
			inTransaction = true
			expectAddr = true
			bitCount = 0
			curByte = 0
			frames = append(frames, DecodedBusFrame{
				Protocol:    "I2C",
				Channel:     sdaCh,
				StartSample: i,
				EndSample:   i + 1,
				Label:       "START",
				Kind:        "start",
			})
			continue
		}

		// STOP condition: SDA rises while SCL is HIGH
		if inTransaction && prevSCL == 1 && curSCL == 1 && prevSDA == 0 && curSDA == 1 {
			inTransaction = false
			frames = append(frames, DecodedBusFrame{
				Protocol:    "I2C",
				Channel:     sdaCh,
				StartSample: i,
				EndSample:   i + 1,
				Label:       "STOP",
				Kind:        "stop",
			})
			continue
		}

		// Sample bit on SCL rising edge inside transaction
		if inTransaction && prevSCL == 0 && curSCL == 1 {
			if bitCount == 0 {
				byteStart = i
				curByte = 0
			}
			if bitCount < 8 {
				curByte = (curByte << 1) | uint8(curSDA)
				bitCount++
			} else {
				// 9th clock = ACK (0) / NACK (1)
				ackStr := "ACK"
				if curSDA == 1 {
					ackStr = "NACK"
				}
				if expectAddr {
					addr7 := curByte >> 1
					rw := "W"
					if (curByte & 1) == 1 {
						rw = "R"
					}
					frames = append(frames, DecodedBusFrame{
						Protocol:    "I2C",
						Channel:     sdaCh,
						StartSample: byteStart,
						EndSample:   i,
						Label:       fmt.Sprintf("0x%02X %s %s", addr7, rw, ackStr),
						HexValue:    fmt.Sprintf("0x%02X", addr7),
						Kind:        "addr",
					})
					expectAddr = false
				} else {
					frames = append(frames, DecodedBusFrame{
						Protocol:    "I2C",
						Channel:     sdaCh,
						StartSample: byteStart,
						EndSample:   i,
						Label:       fmt.Sprintf("0x%02X %s", curByte, ackStr),
						HexValue:    fmt.Sprintf("0x%02X", curByte),
						Kind:        "data",
					})
				}
				bitCount = 0
			}
		}
	}
	return frames
}

// DecodeLogicSPI decodes Mode 0 SPI bytes (MOSI sampled on SCK rising edge while CS is LOW) (F-50).
func DecodeLogicSPI(samples []uint16, sckCh int, mosiCh int, csCh int) []DecodedBusFrame {
	if len(samples) < 8 || sckCh < 0 || mosiCh < 0 || sckCh >= MaxLogicChannels || mosiCh >= MaxLogicChannels || sckCh == mosiCh {
		return nil
	}
	bitAt := func(idx, ch int) int {
		if ch < 0 || ch >= MaxLogicChannels {
			return 0
		}
		return int((samples[idx] >> uint(ch)) & 1)
	}

	var frames []DecodedBusFrame
	bitCount := 0
	var curByte uint8
	byteStart := 0

	for i := 1; i < len(samples); i++ {
		if csCh >= 0 && bitAt(i, csCh) == 1 {
			bitCount = 0
			curByte = 0
			continue
		}
		prevSCK, curSCK := bitAt(i-1, sckCh), bitAt(i, sckCh)
		if prevSCK == 0 && curSCK == 1 {
			if bitCount == 0 {
				byteStart = i
				curByte = 0
			}
			curByte = (curByte << 1) | uint8(bitAt(i, mosiCh))
			bitCount++
			if bitCount == 8 {
				frames = append(frames, DecodedBusFrame{
					Protocol:    "SPI",
					Channel:     mosiCh,
					StartSample: byteStart,
					EndSample:   i,
					Label:       fmt.Sprintf("0x%02X", curByte),
					HexValue:    fmt.Sprintf("0x%02X", curByte),
					Kind:        "byte",
				})
				bitCount = 0
			}
		}
	}
	return frames
}

// SynthesizeDemoLogicCapture builds a realistic 8-channel capture containing genuine UART, I2C, and SPI frames
// so logic analysis, cursor timing, and protocol decoders can be verified offline without physical hardware.
func SynthesizeDemoLogicCapture(sampleRateHz int, sampleCount int) LogicCaptureResult {
	if sampleRateHz <= 0 {
		sampleRateHz = 1000000 // 1 MHz (1 us/sample)
	}
	if sampleCount < 512 {
		sampleCount = 1024
	}
	samples := make([]uint16, sampleCount)
	// Idle state: CH0(UART)=1, CH1(SDA)=1, CH2(SCL)=1, CH3(SCK)=0, CH4(MOSI)=0, CH5(CS)=1, CH6/7=0
	const idleMask uint16 = (1 << 0) | (1 << 1) | (1 << 2) | (1 << 5)
	for i := range samples {
		samples[i] = idleMask
	}

	setBitRange := func(ch, start, length, val int) {
		for k := start; k < start+length && k < sampleCount; k++ {
			if k < 0 {
				continue
			}
			if val == 1 {
				samples[k] |= (1 << uint(ch))
			} else {
				samples[k] &^= (1 << uint(ch))
			}
		}
	}

	// 1. CH0: Real 8N1 UART bytes "DA" at 115200 baud (~8.68 us/bit)
	bitSamples := int(math.Round(float64(sampleRateHz) / 115200.0))
	if bitSamples < 4 {
		bitSamples = 4
	}
	writeUART := func(start int, b byte) int {
		setBitRange(0, start, bitSamples, 0) // start bit
		for bit := 0; bit < 8; bit++ {
			v := int((b >> uint(bit)) & 1)
			setBitRange(0, start+(1+bit)*bitSamples, bitSamples, v)
		}
		setBitRange(0, start+9*bitSamples, bitSamples, 1) // stop bit
		return start + 11*bitSamples
	}
	pos := 40
	pos = writeUART(pos, 'D')
	_ = writeUART(pos, 'A')

	// 2. CH1(SDA) + CH2(SCL): Real I2C transaction START -> 0x3C W ACK -> 0xAE ACK -> STOP
	halfClk := 8
	i2cPos := 60
	// START: SDA falls while SCL HIGH
	setBitRange(1, i2cPos, halfClk, 0)
	i2cPos += halfClk
	setBitRange(2, i2cPos, halfClk, 0)
	i2cPos += halfClk

	writeI2CByte := func(b byte, ack int) {
		for bit := 7; bit >= 0; bit-- {
			v := int((b >> uint(bit)) & 1)
			setBitRange(1, i2cPos, halfClk*2, v)
			setBitRange(2, i2cPos, halfClk, 0)
			setBitRange(2, i2cPos+halfClk, halfClk, 1)
			i2cPos += halfClk * 2
		}
		// ACK bit
		setBitRange(1, i2cPos, halfClk*2, ack)
		setBitRange(2, i2cPos, halfClk, 0)
		setBitRange(2, i2cPos+halfClk, halfClk, 1)
		i2cPos += halfClk * 2
	}
	writeI2CByte((0x3C<<1)|0, 0) // 0x3C Write ACK
	writeI2CByte(0xAE, 0)        // Command 0xAE ACK
	// STOP: SCL rises then SDA rises
	setBitRange(1, i2cPos, halfClk, 0)
	setBitRange(2, i2cPos, halfClk, 0)
	i2cPos += halfClk
	setBitRange(2, i2cPos, halfClk*2, 1)
	setBitRange(1, i2cPos, halfClk, 0)
	setBitRange(1, i2cPos+halfClk, halfClk, 1)

	// 3. CH3(SCK) + CH4(MOSI) + CH5(CS): Real SPI JEDEC ID request 0x9F 0xEF
	spiHalf := 6
	spiPos := 100
	spiTotal := 2 * 8 * spiHalf * 2
	setBitRange(5, spiPos-4, spiTotal+12, 0) // CS LOW
	writeSPIByte := func(b byte) {
		for bit := 7; bit >= 0; bit-- {
			v := int((b >> uint(bit)) & 1)
			setBitRange(4, spiPos, spiHalf*2, v)
			setBitRange(3, spiPos, spiHalf, 0)
			setBitRange(3, spiPos+spiHalf, spiHalf, 1)
			spiPos += spiHalf * 2
		}
	}
	writeSPIByte(0x9F)
	writeSPIByte(0xEF)

	// 4. CH6: 50 kHz square clock & CH7: 25 kHz pulse train
	for i := 0; i < sampleCount; i++ {
		if (i/10)%2 == 0 {
			samples[i] |= (1 << 6)
		}
		if (i/20)%2 == 0 {
			samples[i] |= (1 << 7)
		}
	}

	uartFrames := DecodeLogicUART(samples, sampleRateHz, 0, 115200)
	i2cFrames := DecodeLogicI2C(samples, 1, 2)
	spiFrames := DecodeLogicSPI(samples, 3, 4, 5)
	allFrames := append(append(uartFrames, i2cFrames...), spiFrames...)

	return LogicCaptureResult{
		SampleRateHz: sampleRateHz,
		ChannelCount: 8,
		ChannelNames: []string{
			"CH0: UART", "CH1: SDA", "CH2: SCL", "CH3: SCK",
			"CH4: MOSI", "CH5: CS", "CH6: CLK", "CH7: DIO",
		},
		TriggerIndex:  40,
		DurationUS:    math.Round((float64(sampleCount)*1_000_000.0/float64(sampleRateHz))*10) / 10,
		Samples:       samples,
		DecodedFrames: allFrames,
	}
}
