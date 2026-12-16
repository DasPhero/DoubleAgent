package core

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"math/cmplx"
	"strconv"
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

// SdrToolStatus reports availability of external RTL-SDR helper binaries on the local or F-49 host.
type SdrToolStatus struct {
	Rtl433Found bool   `json:"rtl433Found"`
	Rtl433Path  string `json:"rtl433Path,omitempty"`
	RtlSdrFound bool   `json:"rtlSdrFound"`
	RtlSdrPath  string `json:"rtlSdrPath,omitempty"`
	RtlTcpFound bool   `json:"rtlTcpFound"`
	RtlTcpPath  string `json:"rtlTcpPath,omitempty"`
	SetupHint   string `json:"setupHint"`
}

// SdrSpectrumConfig configures live IQ spectrum/waterfall streaming (F-50).
type SdrSpectrumConfig struct {
	CenterFreqMHz float64 `json:"centerFreqMHz"`
	SampleRateHz  int     `json:"sampleRateHz"`
	GainDB        int     `json:"gainDb"`
	FFTSize       int     `json:"fftSize"`
	Source        string  `json:"source"` // "rtl_sdr" | "rtl_tcp" | "sim"
	TcpAddr       string  `json:"tcpAddr,omitempty"`
}

// SdrStatus reports live state of the Host/F-49 SDR engine.
type SdrStatus struct {
	SpectrumRunning bool              `json:"spectrumRunning"`
	Rtl433Running   bool              `json:"rtl433Running"`
	ActiveConfig    SdrSpectrumConfig `json:"activeConfig"`
	Rtl433FreqMHz   float64           `json:"rtl433FreqMHz,omitempty"`
	LastError       string            `json:"lastError,omitempty"`
}

// SdrSpectrumFrame carries one FFT power spectrum snapshot in dBFS (centered around CenterFreqMHz).
type SdrSpectrumFrame struct {
	Timestamp     string    `json:"timestamp"`
	CenterFreqMHz float64   `json:"centerFreqMHz"`
	SampleRateHz  int       `json:"sampleRateHz"`
	BinsDB        []float64 `json:"binsDb"`
	PeakFreqMHz   float64   `json:"peakFreqMHz"`
	PeakDB        float64   `json:"peakDb"`
	NoiseFloorDB  float64   `json:"noiseFloorDb"`
}

// SdrExtractRequest asks the SDR engine to isolate and demodulate OOK pulses at a specific target frequency.
type SdrExtractRequest struct {
	CenterFreqMHz float64 `json:"centerFreqMHz"`
	TargetFreqMHz float64 `json:"targetFreqMHz"`
	SampleRateHz  int     `json:"sampleRateHz"`
	BandwidthHz   float64 `json:"bandwidthHz,omitempty"`
	DurationMS    int     `json:"durationMs,omitempty"`
	Source        string  `json:"source"` // "rtl_sdr" | "rtl_tcp" | "sim"
	TcpAddr       string  `json:"tcpAddr,omitempty"`
}

// SdrDecodedPacket represents one decoded Sub-GHz transmission from rtl_433 JSON output.
type SdrDecodedPacket struct {
	ID           string            `json:"id"`
	Timestamp    string            `json:"timestamp"`
	Model        string            `json:"model"`
	Protocol     string            `json:"protocol,omitempty"`
	FrequencyMHz float64           `json:"frequencyMHz"`
	Modulation   string            `json:"modulation,omitempty"`
	RSSI         int               `json:"rssi,omitempty"`
	Summary      string            `json:"summary"`
	Fields       map[string]string `json:"fields,omitempty"`
	RawJSON      string            `json:"rawJson,omitempty"`
	Capture      *SignalCapture    `json:"capture,omitempty"`
}

// SdrEngine is the Golden Rule 4 interface implemented by backend/sdr.
type SdrEngine interface {
	DetectTools() SdrToolStatus
	Status() SdrStatus
	StartSpectrum(ctx context.Context, cfg SdrSpectrumConfig) error
	StopSpectrum() error
	StartRtl433(ctx context.Context, freqMHz float64) error
	StopRtl433() error
	ExtractChannelOOK(ctx context.Context, req SdrExtractRequest) (SignalCapture, error)
	ListDecodedPackets() []SdrDecodedPacket
}

// ValidateSdrSpectrumConfig clamps and validates SDR spectrum configuration parameters.
func ValidateSdrSpectrumConfig(cfg SdrSpectrumConfig) (SdrSpectrumConfig, error) {
	if cfg.CenterFreqMHz <= 0 {
		cfg.CenterFreqMHz = 433.92
	}
	if cfg.CenterFreqMHz < 24.0 || cfg.CenterFreqMHz > 1766.0 {
		return cfg, fmt.Errorf("center frequency %.3f MHz outside RTL-SDR range (24..1766 MHz)", cfg.CenterFreqMHz)
	}
	if cfg.SampleRateHz <= 0 {
		cfg.SampleRateHz = 2048000
	}
	if cfg.SampleRateHz < 225001 || cfg.SampleRateHz > 3200000 {
		return cfg, fmt.Errorf("sample rate %d Hz outside RTL-SDR range (225001..3200000 Hz)", cfg.SampleRateHz)
	}
	switch cfg.FFTSize {
	case 256, 512, 1024, 2048:
	default:
		cfg.FFTSize = 512
	}
	cfg.Source = strings.ToLower(strings.TrimSpace(cfg.Source))
	switch cfg.Source {
	case "rtl_sdr", "rtl_tcp", "sim":
	case "":
		cfg.Source = "rtl_sdr"
	default:
		return cfg, fmt.Errorf("unsupported SDR source %q", cfg.Source)
	}
	if cfg.Source == "rtl_tcp" && strings.TrimSpace(cfg.TcpAddr) == "" {
		cfg.TcpAddr = "127.0.0.1:1234"
	}
	return cfg, nil
}

// ComputeIQPowerSpectrumDB computes a Hann-windowed, FFT-shifted power spectrum in dBFS
// from interleaved unsigned 8-bit RTL-SDR I/Q bytes (pure Go, zero external dependencies).
func ComputeIQPowerSpectrumDB(iqBytes []byte, fftSize int) (binsDB []float64, peakBin int, peakDB float64, noiseFloorDB float64) {
	if fftSize < 64 || (fftSize&(fftSize-1)) != 0 {
		fftSize = 512
	}
	if len(iqBytes) < fftSize*2 {
		return nil, 0, -120, -120
	}

	buf := make([]complex128, fftSize)
	for i := 0; i < fftSize; i++ {
		iVal := (float64(iqBytes[2*i]) - 127.5) / 127.5
		qVal := (float64(iqBytes[2*i+1]) - 127.5) / 127.5
		// Hann window reduces spectral leakage
		w := 0.5 * (1.0 - math.Cos(2.0*math.Pi*float64(i)/float64(fftSize-1)))
		buf[i] = complex(iVal*w, qVal*w)
	}

	fftRadix2InPlace(buf)

	binsDB = make([]float64, fftSize)
	half := fftSize / 2
	peakDB = -200.0
	peakBin = 0
	var sumDB float64

	scale := float64(fftSize) * 0.5
	for i := 0; i < fftSize; i++ {
		// FFT-shift: move DC to center index (fftSize/2)
		srcIdx := (i + half) % fftSize
		mag := cmplx.Abs(buf[srcIdx]) / scale
		db := 20.0 * math.Log10(mag+1e-9)
		if db < -120.0 {
			db = -120.0
		}
		db = math.Round(db*10) / 10
		binsDB[i] = db
		sumDB += db
		if db > peakDB {
			peakDB = db
			peakBin = i
		}
	}

	noiseFloorDB = math.Round((sumDB/float64(fftSize))*10) / 10
	return binsDB, peakBin, peakDB, noiseFloorDB
}

func fftRadix2InPlace(a []complex128) {
	n := len(a)
	// Bit-reversal permutation
	for i, j := 1, 0; i < n; i++ {
		bit := n >> 1
		for ; j&bit != 0; bit >>= 1 {
			j ^= bit
		}
		j ^= bit
		if i < j {
			a[i], a[j] = a[j], a[i]
		}
	}

	for length := 2; length <= n; length <<= 1 {
		ang := -2.0 * math.Pi / float64(length)
		wLen := complex(math.Cos(ang), math.Sin(ang))
		for i := 0; i < n; i += length {
			w := complex(1, 0)
			half := length >> 1
			for j := 0; j < half; j++ {
				u := a[i+j]
				v := a[i+j+half] * w
				a[i+j] = u + v
				a[i+j+half] = u - v
				w *= wLen
			}
		}
	}
}

// ExtractOOKPulsesFromIQ mixes a wideband 8-bit IQ stream to center on freqOffsetHz, applies
// a moving-average channel filter, and extracts signed microsecond mark (+us) / space (-us) timings.
func ExtractOOKPulsesFromIQ(iqBytes []byte, sampleRateHz int, freqOffsetHz float64, bandwidthHz float64) []int {
	numSamples := len(iqBytes) / 2
	if numSamples < 64 || sampleRateHz <= 0 {
		return nil
	}
	if bandwidthHz <= 0 {
		bandwidthHz = 25000
	}

	// Decimate to ~50 kHz envelope rate (20us resolution) for clean, fast OOK pulse extraction
	decim := sampleRateHz / 50000
	if decim < 1 {
		decim = 1
	}
	// Smooth filter window sized from target bandwidth
	winSamples := int(float64(sampleRateHz) / bandwidthHz)
	if winSamples < 4 {
		winSamples = 4
	}
	if winSamples > decim*4 {
		winSamples = decim * 4
	}

	envLen := numSamples / decim
	if envLen < 4 {
		return nil
	}
	env := make([]float64, envLen)

	omega := -2.0 * math.Pi * freqOffsetHz / float64(sampleRateHz)
	var minEnv = math.MaxFloat64
	var maxEnv = 0.0

	for outIdx := 0; outIdx < envLen; outIdx++ {
		start := outIdx * decim
		end := start + winSamples
		if end > numSamples {
			end = numSamples
		}
		var accI, accQ float64
		count := float64(end - start)
		for s := start; s < end; s++ {
			iVal := (float64(iqBytes[2*s]) - 127.5) / 127.5
			qVal := (float64(iqBytes[2*s+1]) - 127.5) / 127.5
			ph := omega * float64(s)
			cosP := math.Cos(ph)
			sinP := math.Sin(ph)
			// Complex multiply (iVal + j*qVal) * (cosP + j*sinP)
			accI += iVal*cosP - qVal*sinP
			accQ += iVal*sinP + qVal*cosP
		}
		mag := math.Hypot(accI/count, accQ/count)
		env[outIdx] = mag
		if mag < minEnv {
			minEnv = mag
		}
		if mag > maxEnv {
			maxEnv = mag
		}
	}

	// Reject flat noise (insufficient modulation depth)
	if maxEnv-minEnv < 0.08 {
		return nil
	}

	highThresh := minEnv + (maxEnv-minEnv)*0.55
	lowThresh := minEnv + (maxEnv-minEnv)*0.35
	stepUS := float64(decim) * 1_000_000.0 / float64(sampleRateHz)

	var pulses []int
	state := false
	runCount := 0
	seenFirstMark := false

	for _, v := range env {
		nextState := state
		if !state && v >= highThresh {
			nextState = true
		} else if state && v <= lowThresh {
			nextState = false
		}

		if nextState == state {
			if seenFirstMark {
				runCount++
			}
			continue
		}

		if seenFirstMark && runCount > 0 {
			durUS := int(math.Round(float64(runCount) * stepUS))
			if durUS >= 40 {
				if state {
					pulses = append(pulses, durUS)
				} else {
					pulses = append(pulses, -durUS)
				}
				if len(pulses) >= MaxSignalRawPulses {
					break
				}
			}
		}
		state = nextState
		if state {
			seenFirstMark = true
		}
		runCount = 1
	}

	if seenFirstMark && runCount > 0 && len(pulses) < MaxSignalRawPulses {
		durUS := int(math.Round(float64(runCount) * stepUS))
		if durUS >= 40 && state {
			pulses = append(pulses, durUS)
		}
	}
	return pulses
}

// ParseRtl433JSONLine parses a single NDJSON line emitted by `rtl_433 -F json` (F-50).
func ParseRtl433JSONLine(line string) (SdrDecodedPacket, bool) {
	trimmed := strings.TrimSpace(line)
	if trimmed == "" || !strings.HasPrefix(trimmed, "{") {
		return SdrDecodedPacket{}, false
	}

	var obj map[string]any
	if err := json.Unmarshal([]byte(trimmed), &obj); err != nil {
		return SdrDecodedPacket{}, false
	}

	model, _ := obj["model"].(string)
	if model == "" {
		return SdrDecodedPacket{}, false
	}

	pkt := SdrDecodedPacket{
		Timestamp: fmt.Sprintf("%v", obj["time"]),
		Model:     model,
		Modulation: "OOK",
		Fields:    make(map[string]string),
		RawJSON:   trimmed,
	}
	if freq, ok := obj["freq"].(float64); ok && freq > 0 {
		pkt.FrequencyMHz = math.Round(freq*1000) / 1000
	} else {
		pkt.FrequencyMHz = 433.92
	}
	if mod, ok := obj["mod"].(string); ok && mod != "" {
		pkt.Modulation = mod
	}
	if rssi, ok := obj["rssi"].(float64); ok {
		pkt.RSSI = int(math.Round(rssi))
	}
	if proto, ok := obj["protocol"].(float64); ok {
		pkt.Protocol = fmt.Sprintf("rtl433-%d", int(proto))
	}

	var summaryParts []string
	for k, v := range obj {
		switch k {
		case "time", "model", "freq", "mod", "rssi", "snr", "noise":
			continue
		}
		valStr := fmt.Sprintf("%v", v)
		pkt.Fields[k] = valStr
		if len(summaryParts) < 4 {
			summaryParts = append(summaryParts, fmt.Sprintf("%s=%s", k, valStr))
		}
	}
	pkt.Summary = strings.Join(summaryParts, " · ")

	cap := SignalCapture{
		Kind:         SignalSubGHz,
		Name:         model,
		Source:       "rtl-sdr",
		Protocol:     model,
		FrequencyMHz: pkt.FrequencyMHz,
		Modulation:   pkt.Modulation,
		RSSI:         pkt.RSSI,
		Metadata:     pkt.Fields,
	}
	if code, ok := pkt.Fields["code"]; ok {
		cap.RawHex = code
	} else if idVal, ok := pkt.Fields["id"]; ok {
		cap.Address = idVal
	}
	pkt.Capture = &cap
	return pkt, true
}

// ParseFlipperSubFile imports a Flipper Zero SubGhz RAW (.sub) file into a normalized SignalCapture (F-50).
func ParseFlipperSubFile(raw string) (SignalCapture, error) {
	lines := strings.Split(strings.ReplaceAll(raw, "\r\n", "\n"), "\n")
	var freqHz int64 = 433920000
	protocol := "RAW"
	modulation := "OOK"
	var timings []int

	for _, line := range lines {
		line = strings.TrimSpace(line)
		if line == "" || strings.HasPrefix(line, "#") {
			continue
		}
		idx := strings.Index(line, ":")
		if idx <= 0 {
			continue
		}
		key := strings.TrimSpace(line[:idx])
		val := strings.TrimSpace(line[idx+1:])
		switch key {
		case "Frequency":
			if parsed, err := strconv.ParseInt(val, 10, 64); err == nil && parsed > 0 {
				freqHz = parsed
			}
		case "Protocol":
			if val != "" {
				protocol = val
			}
		case "Preset":
			if strings.Contains(strings.ToUpper(val), "FSK") {
				modulation = "2-FSK"
			}
		case "RAW_Data":
			for _, tok := range strings.Fields(val) {
				if v, err := strconv.Atoi(tok); err == nil && v != 0 {
					timings = append(timings, v)
					if len(timings) >= MaxSignalRawPulses {
						break
					}
				}
			}
		}
	}

	if len(timings) == 0 {
		return SignalCapture{}, errors.New("no RAW_Data timings found in .sub file")
	}

	return NormalizeSignalCapture(SignalCapture{
		Kind:         SignalSubGHz,
		Name:         fmt.Sprintf("Sub-GHz %.2f MHz (%s)", float64(freqHz)/1_000_000.0, protocol),
		Source:       "manual",
		Protocol:     protocol,
		FrequencyMHz: math.Round((float64(freqHz)/1_000_000.0)*1000) / 1000,
		Modulation:   modulation,
		RawTimingsUS: timings,
	}), nil
}
