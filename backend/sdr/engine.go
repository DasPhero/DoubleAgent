package sdr

import (
	"bufio"
	"context"
	"crypto/rand"
	"encoding/binary"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"math"
	"net"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"

	"doubleagent/backend/core"
)

const (
	maxDecodedPackets = 100
	iqRingMaxBytes    = 512 * 1024 // ~125-250ms of 8-bit IQ for instant channel extraction
)

// Callbacks notifies the Wails/F-49 shell of spectrum frames, decoded rtl_433 packets, and status changes.
type Callbacks struct {
	OnSpectrum func(frame core.SdrSpectrumFrame)
	OnPacket   func(pkt core.SdrDecodedPacket)
	OnStatus   func(status core.SdrStatus)
}

// Engine implements core.SdrEngine using pure-Go DSP + rtl_tcp / rtl_sdr / rtl_433 (zero CGo, F-50).
type Engine struct {
	cb Callbacks

	// spectrumOp / rtl433Op serialise Start/Stop so concurrent calls cannot
	// overwrite a cancel func and leak a subprocess.
	spectrumOp sync.Mutex
	rtl433Op   sync.Mutex

	mu             sync.Mutex
	status         core.SdrStatus
	spectrumCancel context.CancelFunc
	rtl433Cancel   context.CancelFunc
	// Each run gets a generation; a finished run only clears the "running" flag
	// if no newer run has started in the meantime.
	spectrumGen uint64
	rtl433Gen   uint64
	decodedPackets []core.SdrDecodedPacket
	lastIQ         []byte
	lastIQCenter   float64
	lastIQRate     int
}

// NewEngine creates a pure-Go Host/F-49 RTL-SDR engine.
func NewEngine(cb Callbacks) *Engine {
	return &Engine{
		cb:             cb,
		decodedPackets: make([]core.SdrDecodedPacket, 0, 32),
	}
}

func randomPktID() string {
	b := make([]byte, 5)
	_, _ = rand.Read(b)
	return "sdr-" + hex.EncodeToString(b)
}

// findSdrBinary searches portable app/daemon tool folders before falling back to system PATH (F-50).
// Works locally on Windows/Linux and on F-49 Remote Daemon hosts (~/.doubleagent/tools/).
func findSdrBinary(name string) (string, bool) {
	fileName := name
	if runtime.GOOS == "windows" && !strings.HasSuffix(strings.ToLower(fileName), ".exe") {
		fileName += ".exe"
	}

	var dirs []string
	if exe, err := os.Executable(); err == nil {
		exeDir := filepath.Dir(exe)
		dirs = append(dirs,
			filepath.Join(exeDir, "tools"),
			filepath.Join(exeDir, "tools", "rtl_433"),
			exeDir,
		)
	}
	if cfgDir, err := os.UserConfigDir(); err == nil {
		dirs = append(dirs, filepath.Join(cfgDir, "DoubleAgent", "tools"))
	}
	if home, err := os.UserHomeDir(); err == nil {
		dirs = append(dirs, filepath.Join(home, ".doubleagent", "tools"))
	}
	// No paths relative to the current working directory: launching the app from
	// an attacker-writable folder must not let a planted ./build/bin/tools/rtl_433 run.

	for _, dir := range dirs {
		cand := filepath.Join(dir, fileName)
		if info, err := os.Stat(cand); err == nil && !info.IsDir() {
			return cand, true
		}
	}
	if p, err := exec.LookPath(name); err == nil {
		return p, true
	}
	return "", false
}

// DetectTools checks bundled tools/ directories and PATH for rtl_433, rtl_sdr, and rtl_tcp.
func (e *Engine) DetectTools() core.SdrToolStatus {
	var st core.SdrToolStatus
	if p, ok := findSdrBinary("rtl_433"); ok {
		st.Rtl433Found = true
		st.Rtl433Path = p
	}
	if p, ok := findSdrBinary("rtl_sdr"); ok {
		st.RtlSdrFound = true
		st.RtlSdrPath = p
	}
	if p, ok := findSdrBinary("rtl_tcp"); ok {
		st.RtlTcpFound = true
		st.RtlTcpPath = p
	}

	if runtime.GOOS == "windows" {
		st.SetupHint = "Windows: install WinUSB via Zadig and drop portable rtl_433.exe/rtl_sdr.exe into <AppDir>/tools/ (or PATH), connect via rtl_tcp / F-49 Remote Daemon, or use SIM mode offline."
	} else {
		st.SetupHint = "Linux: install via 'sudo apt install rtl-sdr rtl-433' or drop binaries in <AppDir>/tools/ or ~/.doubleagent/tools/ (works locally or on any F-49 Remote Daemon host)."
	}
	return st
}

// Status returns a snapshot of running SDR workers.
func (e *Engine) Status() core.SdrStatus {
	e.mu.Lock()
	defer e.mu.Unlock()
	return e.status
}

// ListDecodedPackets returns recent rtl_433 decoded packets (newest first).
func (e *Engine) ListDecodedPackets() []core.SdrDecodedPacket {
	e.mu.Lock()
	defer e.mu.Unlock()
	out := make([]core.SdrDecodedPacket, len(e.decodedPackets))
	copy(out, e.decodedPackets)
	return out
}

func (e *Engine) emitStatusLocked() {
	if e.cb.OnStatus != nil {
		st := e.status
		go e.cb.OnStatus(st)
	}
}

// StartSpectrum launches a live wideband FFT spectrum/waterfall stream (rtl_sdr, rtl_tcp, or sim).
func (e *Engine) StartSpectrum(ctx context.Context, rawCfg core.SdrSpectrumConfig) error {
	cfg, err := core.ValidateSdrSpectrumConfig(rawCfg)
	if err != nil {
		return err
	}

	e.spectrumOp.Lock()
	defer e.spectrumOp.Unlock()
	e.stopSpectrumLocked()

	if ctx == nil {
		ctx = context.Background()
	}
	runCtx, cancel := context.WithCancel(ctx)

	var stream io.ReadCloser
	switch cfg.Source {
	case "rtl_tcp":
		conn, dErr := dialRtlTcp(runCtx, cfg.TcpAddr, cfg)
		if dErr != nil {
			cancel()
			return dErr
		}
		stream = conn
	case "rtl_sdr":
		rc, sErr := startRtlSdrSubprocess(runCtx, cfg)
		if sErr != nil {
			cancel()
			return sErr
		}
		stream = rc
	case "sim":
		stream = nil
	}

	e.mu.Lock()
	e.spectrumGen++
	gen := e.spectrumGen
	e.spectrumCancel = cancel
	e.status.SpectrumRunning = true
	e.status.ActiveConfig = cfg
	e.status.LastError = ""
	e.lastIQ = nil
	e.lastIQCenter = cfg.CenterFreqMHz
	e.lastIQRate = cfg.SampleRateHz
	e.emitStatusLocked()
	e.mu.Unlock()

	if cfg.Source == "sim" {
		go e.runSimulatedSpectrumLoop(runCtx, cfg)
	} else {
		go e.runIQStreamLoop(runCtx, stream, cfg, gen)
	}
	return nil
}

// StopSpectrum halts any active spectrum stream cleanly.
func (e *Engine) StopSpectrum() error {
	e.spectrumOp.Lock()
	defer e.spectrumOp.Unlock()
	e.stopSpectrumLocked()
	return nil
}

func (e *Engine) stopSpectrumLocked() {
	e.mu.Lock()
	cancel := e.spectrumCancel
	e.spectrumCancel = nil
	wasRunning := e.status.SpectrumRunning
	e.status.SpectrumRunning = false
	if wasRunning {
		e.emitStatusLocked()
	}
	e.mu.Unlock()

	if cancel != nil {
		cancel()
	}
}

func writeRtlTcpCmd(w io.Writer, cmd byte, param uint32) error {
	var buf [5]byte
	buf[0] = cmd
	binary.BigEndian.PutUint32(buf[1:5], param)
	_, err := w.Write(buf[:])
	return err
}

func dialRtlTcp(ctx context.Context, addr string, cfg core.SdrSpectrumConfig) (net.Conn, error) {
	dialer := &net.Dialer{Timeout: 4 * time.Second}
	conn, err := dialer.DialContext(ctx, "tcp", addr)
	if err != nil {
		return nil, fmt.Errorf("connect rtl_tcp %s: %w", addr, err)
	}
	// Read 12-byte RTL0 dongle header
	_ = conn.SetReadDeadline(time.Now().Add(3 * time.Second))
	hdr := make([]byte, 12)
	if _, err := io.ReadFull(conn, hdr); err != nil {
		_ = conn.Close()
		return nil, fmt.Errorf("read rtl_tcp header: %w", err)
	}
	_ = conn.SetReadDeadline(time.Time{})

	freqHz := uint32(math.Round(cfg.CenterFreqMHz * 1_000_000))
	if err := writeRtlTcpCmd(conn, 0x01, freqHz); err != nil {
		_ = conn.Close()
		return nil, err
	}
	if err := writeRtlTcpCmd(conn, 0x02, uint32(cfg.SampleRateHz)); err != nil {
		_ = conn.Close()
		return nil, err
	}
	if cfg.GainDB > 0 {
		_ = writeRtlTcpCmd(conn, 0x03, 1) // manual gain
		_ = writeRtlTcpCmd(conn, 0x04, uint32(cfg.GainDB*10))
	} else {
		_ = writeRtlTcpCmd(conn, 0x03, 0) // auto gain
	}
	return conn, nil
}

func startRtlSdrSubprocess(ctx context.Context, cfg core.SdrSpectrumConfig) (io.ReadCloser, error) {
	bin, ok := findSdrBinary("rtl_sdr")
	if !ok {
		return nil, errors.New("rtl_sdr not found in <AppDir>/tools/ or PATH (install rtl-sdr, attach a Linux Remote Daemon, or use rtl_tcp / SIM source)")
	}
	freqHz := strconv.FormatInt(int64(math.Round(cfg.CenterFreqMHz*1_000_000)), 10)
	args := []string{"-f", freqHz, "-s", strconv.Itoa(cfg.SampleRateHz)}
	if cfg.GainDB > 0 {
		args = append(args, "-g", strconv.Itoa(cfg.GainDB))
	}
	args = append(args, "-")

	cmd := exec.CommandContext(ctx, bin, args...)
	stdout, err := cmd.StdoutPipe()
	if err != nil {
		return nil, err
	}
	if err := cmd.Start(); err != nil {
		return nil, fmt.Errorf("start rtl_sdr: %w", err)
	}
	// Wait only after the reader is done: os/exec forbids Wait concurrently with
	// reads from StdoutPipe (Wait closes the pipe and samples get lost).
	return &cmdStream{ReadCloser: stdout, cmd: cmd}, nil
}

// cmdStream closes the stdout pipe and then reaps the subprocess.
type cmdStream struct {
	io.ReadCloser
	cmd  *exec.Cmd
	once sync.Once
}

func (c *cmdStream) Close() error {
	var err error
	c.once.Do(func() {
		err = c.ReadCloser.Close()
		if c.cmd.Process != nil {
			_ = c.cmd.Process.Kill()
		}
		_ = c.cmd.Wait()
	})
	return err
}

func (e *Engine) pushIQBuffer(chunk []byte, centerMHz float64, sampleRate int) {
	e.mu.Lock()
	defer e.mu.Unlock()
	e.lastIQCenter = centerMHz
	e.lastIQRate = sampleRate
	e.lastIQ = append(e.lastIQ, chunk...)
	if len(e.lastIQ) > iqRingMaxBytes {
		e.lastIQ = append([]byte(nil), e.lastIQ[len(e.lastIQ)-iqRingMaxBytes:]...)
	}
}

func (e *Engine) runIQStreamLoop(ctx context.Context, stream io.ReadCloser, cfg core.SdrSpectrumConfig, gen uint64) {
	defer func() {
		_ = stream.Close()
		e.mu.Lock()
		if e.spectrumGen == gen {
			e.status.SpectrumRunning = false
			e.emitStatusLocked()
		}
		e.mu.Unlock()
	}()

	chunkSize := 16384
	if cfg.FFTSize*2 > chunkSize {
		chunkSize = cfg.FFTSize * 2
	}
	buf := make([]byte, chunkSize)
	lastEmit := time.Time{}

	for {
		if ctx.Err() != nil {
			return
		}
		n, err := io.ReadFull(stream, buf)
		if err != nil {
			if ctx.Err() == nil {
				e.mu.Lock()
				e.status.LastError = fmt.Sprintf("IQ stream ended: %v", err)
				e.mu.Unlock()
			}
			return
		}
		if n < cfg.FFTSize*2 {
			continue
		}
		e.pushIQBuffer(buf[:n], cfg.CenterFreqMHz, cfg.SampleRateHz)

		// Throttle UI FFT frames to ~10 FPS
		if time.Since(lastEmit) < 95*time.Millisecond {
			continue
		}
		lastEmit = time.Now()
		e.emitSpectrumFrame(buf[:cfg.FFTSize*2], cfg)
	}
}

func generateSimulatedIQ(sampleCount int, sampleRate int, phaseBase int, burstActive bool) []byte {
	out := make([]byte, sampleCount*2)
	const primaryOffset = 80000.0   // +80 kHz OOK burst target
	const secondaryOffset = -220000.0 // -220 kHz steady narrowband beacon

	// Deterministic pseudo-random PRNG for realistic noise floor
	var lcg uint32 = uint32(phaseBase*1664525 + 1013904223)
	for i := 0; i < sampleCount; i++ {
		idx := phaseBase + i
		lcg = lcg*1664525 + 1013904223
		nI := (float64(int32(lcg>>16)&0xFF)/255.0 - 0.5) * 8.0
		lcg = lcg*1664525 + 1013904223
		nQ := (float64(int32(lcg>>16)&0xFF)/255.0 - 0.5) * 8.0

		ph2 := 2.0 * math.Pi * secondaryOffset * float64(idx) / float64(sampleRate)
		sigI := 22.0 * math.Cos(ph2)
		sigQ := 22.0 * math.Sin(ph2)

		if burstActive {
			// Modulate OOK pulse train (alternating 600us / 1200us marks & spaces)
			tUS := (i * 1_000_000) / sampleRate
			slot := (tUS / 600) % 6
			if slot == 0 || slot == 2 || slot == 3 {
				ph1 := 2.0 * math.Pi * primaryOffset * float64(idx) / float64(sampleRate)
				sigI += 82.0 * math.Cos(ph1)
				sigQ += 82.0 * math.Sin(ph1)
			}
		}

		vi := math.Max(0, math.Min(255, 127.5+sigI+nI))
		vq := math.Max(0, math.Min(255, 127.5+sigQ+nQ))
		out[2*i] = byte(vi)
		out[2*i+1] = byte(vq)
	}
	return out
}

func (e *Engine) runSimulatedSpectrumLoop(ctx context.Context, cfg core.SdrSpectrumConfig) {
	ticker := time.NewTicker(110 * time.Millisecond)
	defer ticker.Stop()

	tickNum := 0
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			tickNum++
			// Generate ~15ms of simulated IQ so ExtractChannelOOK always has crisp OOK pulses ready
			samples := cfg.SampleRateHz / 65
			if samples < cfg.FFTSize {
				samples = cfg.FFTSize
			}
			burstOn := (tickNum % 3) != 0
			iq := generateSimulatedIQ(samples, cfg.SampleRateHz, tickNum*samples, burstOn)
			e.pushIQBuffer(iq, cfg.CenterFreqMHz, cfg.SampleRateHz)
			e.emitSpectrumFrame(iq[:cfg.FFTSize*2], cfg)
		}
	}
}

func (e *Engine) emitSpectrumFrame(iqSlice []byte, cfg core.SdrSpectrumConfig) {
	if e.cb.OnSpectrum == nil {
		return
	}
	bins, peakBin, peakDB, noiseDB := core.ComputeIQPowerSpectrumDB(iqSlice, cfg.FFTSize)
	if len(bins) == 0 {
		return
	}
	binHz := float64(cfg.SampleRateHz) / float64(len(bins))
	offsetHz := (float64(peakBin) - float64(len(bins))/2.0) * binHz
	peakFreqMHz := math.Round((cfg.CenterFreqMHz+offsetHz/1_000_000.0)*10000) / 10000

	e.cb.OnSpectrum(core.SdrSpectrumFrame{
		Timestamp:     time.Now().UTC().Format(time.RFC3339Nano),
		CenterFreqMHz: cfg.CenterFreqMHz,
		SampleRateHz:  cfg.SampleRateHz,
		BinsDB:        bins,
		PeakFreqMHz:   peakFreqMHz,
		PeakDB:        peakDB,
		NoiseFloorDB:  noiseDB,
	})
}

// ExtractChannelOOK isolates a targeted frequency inside the captured wideband IQ buffer
// and extracts microsecond OOK mark/space pulses for SignalAnalyzer & CC1101 replay (F-50).
func (e *Engine) ExtractChannelOOK(ctx context.Context, req core.SdrExtractRequest) (core.SignalCapture, error) {
	if req.CenterFreqMHz <= 0 {
		req.CenterFreqMHz = 433.92
	}
	if req.TargetFreqMHz <= 0 {
		req.TargetFreqMHz = req.CenterFreqMHz
	}
	if req.SampleRateHz <= 0 {
		req.SampleRateHz = 2048000
	}
	if req.BandwidthHz <= 0 {
		req.BandwidthHz = 30000
	}

	freqOffsetHz := (req.TargetFreqMHz - req.CenterFreqMHz) * 1_000_000.0
	maxOffset := float64(req.SampleRateHz) * 0.48
	if math.Abs(freqOffsetHz) > maxOffset {
		return core.SignalCapture{}, fmt.Errorf(
			"target frequency %.4f MHz is outside current capture bandwidth around %.4f MHz (+/- %.2f MHz)",
			req.TargetFreqMHz, req.CenterFreqMHz, maxOffset/1_000_000.0,
		)
	}

	// Grab buffered IQ from active spectrum stream if available & tuned nearby
	e.mu.Lock()
	var iqData []byte
	if len(e.lastIQ) > 0 && math.Abs(e.lastIQCenter-req.CenterFreqMHz) < 0.01 && e.lastIQRate == req.SampleRateHz {
		iqData = append([]byte(nil), e.lastIQ...)
	}
	e.mu.Unlock()

	// If no live buffer is available yet, synthesize in sim mode or run a short one-shot capture
	if len(iqData) == 0 {
		if strings.EqualFold(req.Source, "sim") {
			samples := req.SampleRateHz / 40 // 25ms
			iqData = generateSimulatedIQ(samples, req.SampleRateHz, 0, true)
		} else {
			cfg, err := core.ValidateSdrSpectrumConfig(core.SdrSpectrumConfig{
				CenterFreqMHz: req.CenterFreqMHz,
				SampleRateHz:  req.SampleRateHz,
				Source:        req.Source,
				TcpAddr:       req.TcpAddr,
			})
			if err != nil {
				return core.SignalCapture{}, err
			}
			shortCtx, cancel := context.WithTimeout(ctx, 3*time.Second)
			defer cancel()
			var rc io.ReadCloser
			if cfg.Source == "rtl_tcp" {
				rc, err = dialRtlTcp(shortCtx, cfg.TcpAddr, cfg)
			} else {
				rc, err = startRtlSdrSubprocess(shortCtx, cfg)
			}
			if err != nil {
				return core.SignalCapture{}, err
			}
			durMS := req.DurationMS
			if durMS <= 0 {
				durMS = 80
			}
			if durMS > 250 {
				durMS = 250
			}
			wantBytes := ((req.SampleRateHz * durMS) / 1000) * 2
			if wantBytes > iqRingMaxBytes {
				wantBytes = iqRingMaxBytes
			}
			iqData = make([]byte, wantBytes)
			_, _ = io.ReadFull(rc, iqData)
			_ = rc.Close()
		}
	}

	pulses := core.ExtractOOKPulsesFromIQ(iqData, req.SampleRateHz, freqOffsetHz, req.BandwidthHz)
	if len(pulses) == 0 {
		return core.SignalCapture{}, fmt.Errorf(
			"no OOK pulse modulation detected at %.4f MHz (try clicking directly on an active peak)",
			req.TargetFreqMHz,
		)
	}

	return core.NormalizeSignalCapture(core.SignalCapture{
		ID:           randomPktID(),
		Kind:         core.SignalSubGHz,
		Name:         fmt.Sprintf("SDR OOK %.4f MHz", req.TargetFreqMHz),
		CapturedAt:   time.Now().UTC().Format(time.RFC3339),
		Source:       "rtl-sdr",
		Protocol:     "RAW",
		FrequencyMHz: math.Round(req.TargetFreqMHz*10000) / 10000,
		Modulation:   "OOK",
		RawTimingsUS: pulses,
		Metadata: map[string]string{
			"center_mhz":   fmt.Sprintf("%.4f", req.CenterFreqMHz),
			"offset_khz":   fmt.Sprintf("%.1f", freqOffsetHz/1000.0),
			"bandwidth_hz": fmt.Sprintf("%.0f", req.BandwidthHz),
		},
	}), nil
}

// StartRtl433 launches a supervised `rtl_433 -F json` auto-decoder on freqMHz (or simulated packets when in SIM mode) (F-50).
func (e *Engine) StartRtl433(ctx context.Context, freqMHz float64) error {
	e.mu.Lock()
	src := e.status.ActiveConfig.Source
	tcpAddr := e.status.ActiveConfig.TcpAddr
	e.mu.Unlock()
	return e.StartRtl433WithSource(ctx, freqMHz, src, tcpAddr)
}

// StartRtl433WithSource starts rtl_433 on the selected source ("sim", "rtl_tcp", or "rtl_sdr") (F-50).
func (e *Engine) StartRtl433WithSource(ctx context.Context, freqMHz float64, source string, tcpAddr string) error {
	if freqMHz <= 0 {
		freqMHz = 433.92
	}
	if freqMHz < 24.0 || freqMHz > 1766.0 {
		return fmt.Errorf("frequency %.3f MHz outside RTL-SDR range", freqMHz)
	}

	e.rtl433Op.Lock()
	defer e.rtl433Op.Unlock()
	e.stopRtl433Locked()
	if ctx == nil {
		ctx = context.Background()
	}

	src := strings.ToLower(strings.TrimSpace(source))
	if src == "sim" {
		runCtx, cancel := context.WithCancel(ctx)
		e.mu.Lock()
		e.rtl433Gen++
		gen := e.rtl433Gen
		e.rtl433Cancel = cancel
		e.status.Rtl433Running = true
		e.status.Rtl433FreqMHz = freqMHz
		e.status.LastError = ""
		e.emitStatusLocked()
		e.mu.Unlock()

		go e.runSimulatedRtl433Loop(runCtx, freqMHz, gen)
		return nil
	}

	bin, ok := findSdrBinary("rtl_433")
	if !ok {
		return errors.New("rtl_433 not found in <AppDir>/tools/ or PATH (place portable rtl_433 in tools/, install 'rtl-433' locally or on your F-49 Remote Daemon host, or switch Source to SIM)")
	}

	runCtx, cancel := context.WithCancel(ctx)
	args := []string{"-f", fmt.Sprintf("%.3fM", freqMHz), "-F", "json"}
	if src == "rtl_tcp" {
		addr := strings.TrimSpace(tcpAddr)
		if addr == "" {
			addr = "127.0.0.1:1234"
		}
		args = append([]string{"-d", "rtl_tcp:" + addr}, args...)
	}
	cmd := exec.CommandContext(runCtx, bin, args...)
	stdout, err := cmd.StdoutPipe()
	if err != nil {
		cancel()
		return err
	}
	if err := cmd.Start(); err != nil {
		cancel()
		return fmt.Errorf("start rtl_433: %w", err)
	}

	e.mu.Lock()
	e.rtl433Gen++
	gen := e.rtl433Gen
	e.rtl433Cancel = cancel
	e.status.Rtl433Running = true
	e.status.Rtl433FreqMHz = freqMHz
	e.status.LastError = ""
	e.emitStatusLocked()
	e.mu.Unlock()

	go func() {
		defer func() {
			_ = cmd.Wait() // all pipe reads are finished here
			e.mu.Lock()
			if e.rtl433Gen == gen {
				e.status.Rtl433Running = false
				e.emitStatusLocked()
			}
			e.mu.Unlock()
		}()
		sc := bufio.NewScanner(stdout)
		sc.Buffer(make([]byte, 4096), 128*1024)
		for sc.Scan() {
			e.ingestRtl433JSONLine(sc.Text())
		}
	}()

	return nil
}

func (e *Engine) ingestRtl433JSONLine(line string) {
	pkt, ok := core.ParseRtl433JSONLine(line)
	if !ok {
		return
	}
	pkt.ID = randomPktID()
	if pkt.Capture != nil {
		pkt.Capture.ID = pkt.ID
		pkt.Capture.CapturedAt = time.Now().UTC().Format(time.RFC3339)
	}
	e.mu.Lock()
	e.decodedPackets = append([]core.SdrDecodedPacket{pkt}, e.decodedPackets...)
	if len(e.decodedPackets) > maxDecodedPackets {
		e.decodedPackets = e.decodedPackets[:maxDecodedPackets]
	}
	e.mu.Unlock()
	if e.cb.OnPacket != nil {
		e.cb.OnPacket(pkt)
	}
}

func (e *Engine) runSimulatedRtl433Loop(ctx context.Context, freqMHz float64, gen uint64) {
	defer func() {
		e.mu.Lock()
		if e.rtl433Gen == gen {
			e.status.Rtl433Running = false
			e.emitStatusLocked()
		}
		e.mu.Unlock()
	}()

	samples := []string{
		fmt.Sprintf(`{"time":"%s","model":"Generic-Remote","id":10597059,"cmd":3,"tristate":"010101010101","freq":%.3f,"mod":"OOK","rssi":-28}`, time.Now().UTC().Format("2006-01-02 15:04:05"), freqMHz),
		fmt.Sprintf(`{"time":"%s","model":"Acurite-Tower","id":4812,"channel":"A","temperature_C":21.6,"humidity":48,"battery_ok":1,"freq":%.3f,"mod":"OOK","rssi":-34}`, time.Now().UTC().Format("2006-01-02 15:04:05"), freqMHz),
		fmt.Sprintf(`{"time":"%s","model":"Nexus-TH","id":119,"channel":2,"temperature_C":19.2,"humidity":55,"battery_ok":1,"freq":%.3f,"mod":"OOK","rssi":-41}`, time.Now().UTC().Format("2006-01-02 15:04:05"), freqMHz),
	}

	e.ingestRtl433JSONLine(samples[0])
	ticker := time.NewTicker(2200 * time.Millisecond)
	defer ticker.Stop()
	idx := 1
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			e.ingestRtl433JSONLine(samples[idx%len(samples)])
			idx++
		}
	}
}

// StopRtl433 stops the running rtl_433 decoder subprocess.
func (e *Engine) StopRtl433() error {
	e.rtl433Op.Lock()
	defer e.rtl433Op.Unlock()
	e.stopRtl433Locked()
	return nil
}

func (e *Engine) stopRtl433Locked() {
	e.mu.Lock()
	cancel := e.rtl433Cancel
	e.rtl433Cancel = nil
	wasRunning := e.status.Rtl433Running
	e.status.Rtl433Running = false
	if wasRunning {
		e.emitStatusLocked()
	}
	e.mu.Unlock()
	if cancel != nil {
		cancel()
	}
}

// RunSweep steps an RTL-SDR (or rtl_tcp / sim source) across [StartFreqMHz..StopFreqMHz] to discover active carriers (F-50).
func (e *Engine) RunSweep(ctx context.Context, rawCfg core.SdrSweepConfig) (core.SdrSweepResult, error) {
	cfg, err := core.ValidateSdrSweepConfig(rawCfg)
	if err != nil {
		return core.SdrSweepResult{}, err
	}
	if ctx == nil {
		ctx = context.Background()
	}

	var points []core.SdrSweepPoint
	var tcpConn net.Conn
	if cfg.Source == "rtl_tcp" {
		c, dErr := dialRtlTcp(ctx, cfg.TcpAddr, core.SdrSpectrumConfig{
			CenterFreqMHz: cfg.StartFreqMHz,
			SampleRateHz:  cfg.SampleRateHz,
			FFTSize:       512,
			Source:        "rtl_tcp",
			TcpAddr:       cfg.TcpAddr,
		})
		if dErr != nil {
			return core.SdrSweepResult{}, dErr
		}
		tcpConn = c
		defer tcpConn.Close()
	}

	stepCount := 0
	for f := cfg.StartFreqMHz; f <= cfg.StopFreqMHz+0.001 && stepCount < 80; f += cfg.StepMHz {
		stepCount++
		center := math.Round(f*1000) / 1000
		var iq []byte

		switch cfg.Source {
		case "sim":
			// Deterministic synthetic RF carriers around 433.92, 434.42, 868.35, 315.00 MHz
			iq = make([]byte, 1024*2)
			for i := 0; i < 1024; i++ {
				phase := float64(i)
				iVal := 127.5 + 2.2*math.Sin(phase*0.73+center)
				qVal := 127.5 + 2.2*math.Cos(phase*0.61+center)
				for _, carrier := range []float64{315.00, 433.92, 434.42, 868.35, 915.00} {
					offHz := (carrier - center) * 1_000_000.0
					if math.Abs(offHz) < float64(cfg.SampleRateHz)*0.45 {
						rad := 2 * math.Pi * offHz * (phase / float64(cfg.SampleRateHz))
						iVal += 54.0 * math.Cos(rad)
						qVal += 54.0 * math.Sin(rad)
					}
				}
				iq[i*2] = byte(math.Max(0, math.Min(255, iVal)))
				iq[i*2+1] = byte(math.Max(0, math.Min(255, qVal)))
			}
		case "rtl_tcp":
			_ = writeRtlTcpCmd(tcpConn, 0x01, uint32(math.Round(center*1_000_000)))
			iq = make([]byte, 1024*2)
			_ = tcpConn.SetReadDeadline(time.Now().Add(2 * time.Second))
			if _, rErr := io.ReadFull(tcpConn, iq); rErr != nil {
				return core.SdrSweepResult{}, fmt.Errorf("rtl_tcp sweep read at %.2f MHz: %w", center, rErr)
			}
		case "rtl_sdr":
			bin, lErr := exec.LookPath("rtl_sdr")
			if lErr != nil {
				return core.SdrSweepResult{}, errors.New("rtl_sdr not found in PATH (install rtl-sdr or use rtl_tcp / SIM source)")
			}
			runCtx, cancel := context.WithTimeout(ctx, 2*time.Second)
			cmd := exec.CommandContext(runCtx, bin,
				"-f", strconv.FormatInt(int64(math.Round(center*1_000_000)), 10),
				"-s", strconv.Itoa(cfg.SampleRateHz),
				"-n", "2048",
				"-",
			)
			out, rErr := cmd.Output()
			cancel()
			if rErr != nil || len(out) < 1024 {
				return core.SdrSweepResult{}, fmt.Errorf("rtl_sdr sweep at %.2f MHz failed: %v", center, rErr)
			}
			iq = out
		}

		bins, peakBin, peakDB, noiseDB := core.ComputeIQPowerSpectrumDB(iq, 512)
		if len(bins) > 0 {
			binHz := float64(cfg.SampleRateHz) / float64(len(bins))
			offsetHz := (float64(peakBin) - float64(len(bins))/2.0) * binHz
			peakFreq := center + offsetHz/1_000_000.0
			points = append(points, core.SdrSweepPoint{
				FreqMHz: math.Round(peakFreq*10000) / 10000,
				PeakDB:  math.Round(peakDB*10) / 10,
				NoiseDB: math.Round(noiseDB*10) / 10,
				SnrDB:   math.Round((peakDB-noiseDB)*10) / 10,
			})
		}
	}

	top := make([]core.SdrSweepPoint, len(points))
	copy(top, points)
	sort.Slice(top, func(i, j int) bool {
		return top[i].SnrDB > top[j].SnrDB
	})
	if len(top) > 5 {
		top = top[:5]
	}

	summary := fmt.Sprintf("Swept %.2f..%.2f MHz (%d windows) via %s.", cfg.StartFreqMHz, cfg.StopFreqMHz, len(points), cfg.Source)
	if len(top) > 0 {
		summary = fmt.Sprintf("Swept %.2f..%.2f MHz (%d windows) — strongest carrier at %.4f MHz (%.1f dB, SNR %.1f dB).",
			cfg.StartFreqMHz, cfg.StopFreqMHz, len(points), top[0].FreqMHz, top[0].PeakDB, top[0].SnrDB)
	}

	return core.SdrSweepResult{
		StartFreqMHz: cfg.StartFreqMHz,
		StopFreqMHz:  cfg.StopFreqMHz,
		StepMHz:      cfg.StepMHz,
		Source:       cfg.Source,
		Points:       points,
		TopPeaks:     top,
		Summary:      summary,
	}, nil
}

// Close tears down all running SDR workers cleanly.
func (e *Engine) Close() {
	_ = e.StopSpectrum()
	_ = e.StopRtl433()
}
