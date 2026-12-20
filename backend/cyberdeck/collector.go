package cyberdeck

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"path"
	"sort"
	"strconv"
	"strings"
	"time"

	"doubleagent/backend/core"
)

const (
	sdReadChunkBytes = 2048
	sdMaxReadBytes   = 1024 * 1024 // 1 MiB safety ceiling per file
)

func (m *Manager) ensureSimSdLocked() {
	if len(m.simSdFiles) > 0 {
		return
	}
	evRaw := core.EncodeEV1527SubGHz(0x5A3C1, 0x2, 350)
	cameRaw := core.EncodeCameSubGHz(12, 0xA5C, 320)
	niceRaw := core.EncodeNiceFloSubGHz(12, 0x3E7, 700)
	necRaw := core.EncodeNECPulseTimings(0x00, 0x45)

	formatRaw := func(pulses []int) string {
		parts := make([]string, len(pulses))
		for i, v := range pulses {
			parts[i] = strconv.Itoa(v)
		}
		return strings.Join(parts, " ")
	}

	m.simSdFiles = map[string]string{
		"/captures/session_001/manifest.json": "{\n" +
			"  \"session\": \"/captures/session_001\",\n" +
			"  \"state\": \"stopped\",\n" +
			"  \"uptime_ms\": 184220,\n" +
			"  \"subghz\": 3,\n" +
			"  \"ir\": 1,\n" +
			"  \"lora\": 2,\n" +
			"  \"rfid\": 2,\n" +
			"  \"wifi\": 3\n" +
			"}\n",
		"/captures/session_001/subghz/433.92/0001_OOK_433920000_r-61.sub": "Filetype: Flipper SubGhz RAW File\n" +
			"Version: 1\n" +
			"Frequency: 433920000\n" +
			"Preset: FuriHalSubGhzPresetOok650Async\n" +
			"Protocol: RAW\n" +
			"# DA-Collector: uptime_ms=14200 rssi_dbm=-61\n" +
			"RAW_Data: " + formatRaw(evRaw) + "\n",
		"/captures/session_001/subghz/433.92/0002_OOK_433920000_r-59.sub": "Filetype: Flipper SubGhz RAW File\n" +
			"Version: 1\n" +
			"Frequency: 433920000\n" +
			"Preset: FuriHalSubGhzPresetOok650Async\n" +
			"Protocol: RAW\n" +
			"# DA-Collector: uptime_ms=42810 rssi_dbm=-59\n" +
			"RAW_Data: " + formatRaw(cameRaw) + "\n",
		"/captures/session_001/subghz/868.35/0003_OOK_868350000_r-68.sub": "Filetype: Flipper SubGhz RAW File\n" +
			"Version: 1\n" +
			"Frequency: 868350000\n" +
			"Preset: FuriHalSubGhzPresetOok650Async\n" +
			"Protocol: RAW\n" +
			"# DA-Collector: uptime_ms=79440 rssi_dbm=-68\n" +
			"RAW_Data: " + formatRaw(niceRaw) + "\n",
		"/captures/session_001/ir/0001_IR_38k.sub": "Filetype: Flipper SubGhz RAW File\n" +
			"Version: 1\n" +
			"Frequency: 38000\n" +
			"Preset: DA_IR_38K\n" +
			"Protocol: RAW\n" +
			"# DA-Collector: kind=ir proto=NEC uptime_ms=98110\n" +
			"RAW_Data: " + formatRaw(necRaw) + "\n",
		"/captures/session_001/lora/packets.jsonl": "" +
			"{\"uptime_ms\":110400,\"freq_mhz\":868.1,\"sf\":7,\"rssi\":-84,\"snr\":7.5,\"hex\":\"404B1A0126802A00017A9C3E11558899AABB\"}\n" +
			"{\"uptime_ms\":132900,\"freq_mhz\":869.525,\"sf\":11,\"rssi\":-79,\"snr\":9.0,\"hex\":\"FFFFFFFF78563412010203046308000048656C6C6F\"}\n",
		"/captures/session_001/rfid/tags.jsonl": "" +
			"{\"uptime_ms\":141020,\"kind\":\"nfc_13.56mhz\",\"uid\":\"04:A1:2B:9C:11:22:80\",\"atqa\":\"00:44\",\"sak\":\"00\"}\n" +
			"{\"uptime_ms\":155840,\"kind\":\"rfid_125khz\",\"uid\":\"0A:00:55:AA:33\"}\n",
		"/captures/session_001/wireless/wifi_aps.jsonl": "" +
			"{\"uptime_ms\":15000,\"bssid\":\"DE:AD:BE:EF:10:01\",\"ssid\":\"Corp-IoT-24\",\"channel\":6,\"rssi\":-58,\"security\":\"WPA2-PSK\",\"pmf\":\"Optional\"}\n" +
			"{\"uptime_ms\":15020,\"bssid\":\"DE:AD:BE:EF:10:02\",\"ssid\":\"Guest-Lobby\",\"channel\":11,\"rssi\":-67,\"security\":\"OPEN\",\"pmf\":\"Disabled\"}\n" +
			"{\"uptime_ms\":30040,\"bssid\":\"DE:AD:BE:EF:10:03\",\"ssid\":\"Lab-WPA3\",\"channel\":1,\"rssi\":-51,\"security\":\"WPA3-SAE\",\"pmf\":\"Required\"}\n",
	}
}

func (m *Manager) simCollectorStatusLocked() core.CollectorStatus {
	m.ensureSimSdLocked()
	board := strings.ToLower(m.info.BoardID)
	supported := board == "esp32" || board == "esp32c6"
	sdCs := -1
	if v, ok := m.info.Pins["sd_cs"]; ok {
		sdCs = v
	} else if board == "esp32c6" {
		sdCs = 23
	}

	var cnt core.CollectorCounts
	for p, body := range m.simSdFiles {
		switch {
		case strings.Contains(p, "/subghz/"):
			cnt.SubGhz++
		case strings.Contains(p, "/ir/"):
			cnt.IR++
		case strings.Contains(p, "/lora/"):
			cnt.LoRa += countNonEmptyLines(body)
		case strings.Contains(p, "/rfid/"):
			cnt.RFID += countNonEmptyLines(body)
		case strings.Contains(p, "/wireless/"):
			cnt.Wifi += countNonEmptyLines(body)
		}
	}

	mode := "bridge"
	if m.simCollectorActive {
		mode = "collector"
	}
	return core.CollectorStatus{
		Supported:     supported,
		Active:        m.simCollectorActive && supported,
		Mode:          mode,
		SdMounted:     supported,
		SdCsPin:       sdCs,
		FreeMB:        14280,
		TotalMB:       15120,
		ActiveSession: "/captures/session_001",
		Counts:        cnt,
		Config:        core.NormalizeCollectorConfig(m.simCollectorCfg),
	}
}

func countNonEmptyLines(s string) int {
	n := 0
	for _, line := range strings.Split(s, "\n") {
		if strings.TrimSpace(line) != "" {
			n++
		}
	}
	return n
}

func statusFromBridgeResponse(resp bridgeResponse) core.CollectorStatus {
	cfg := core.DefaultCollectorConfig()
	if resp.Config != nil {
		cfg = core.NormalizeCollectorConfig(*resp.Config)
	}
	mode := resp.Mode
	if mode == "" {
		if resp.Active {
			mode = "collector"
		} else {
			mode = "bridge"
		}
	}
	return core.CollectorStatus{
		Supported:     resp.Supported,
		Active:        resp.Active,
		Mode:          mode,
		SdMounted:     resp.SdMounted,
		SdCsPin:       resp.SdCs,
		FreeMB:        resp.FreeMB,
		TotalMB:       resp.TotalMB,
		ActiveSession: resp.Session,
		Counts:        resp.Counts,
		Config:        cfg,
		LastError:     resp.LastErr,
	}
}

// GetCollectorStatus queries autonomous MicroSD Collector state and card health from the deck (F-50).
func (m *Manager) GetCollectorStatus(ctx context.Context) (core.CollectorStatus, error) {
	m.mu.Lock()
	connected := m.info.Connected
	simulated := m.info.Simulated
	if connected && simulated {
		st := m.simCollectorStatusLocked()
		m.mu.Unlock()
		return st, nil
	}
	m.mu.Unlock()

	if !connected {
		return core.CollectorStatus{Config: core.DefaultCollectorConfig()}, errors.New("no cyberdeck connected")
	}

	resp, err := m.sendCommand(ctx, map[string]interface{}{"cmd": "collector.status"})
	if err != nil {
		return core.CollectorStatus{Config: core.DefaultCollectorConfig()}, err
	}
	return statusFromBridgeResponse(resp), nil
}

// SetCollectorConfig persists /collector.json configuration to the deck MicroSD (F-50).
func (m *Manager) SetCollectorConfig(ctx context.Context, cfg core.CollectorConfig) (core.CollectorStatus, error) {
	norm := core.NormalizeCollectorConfig(cfg)

	m.mu.Lock()
	connected := m.info.Connected
	simulated := m.info.Simulated
	if connected && simulated {
		m.simCollectorCfg = norm
		st := m.simCollectorStatusLocked()
		m.mu.Unlock()
		return st, nil
	}
	m.mu.Unlock()

	if !connected {
		return core.CollectorStatus{Config: norm}, errors.New("no cyberdeck connected")
	}

	resp, err := m.sendCommand(ctx, map[string]interface{}{
		"cmd":    "collector.config.set",
		"config": norm,
	})
	if err != nil {
		return core.CollectorStatus{Config: norm}, err
	}
	return statusFromBridgeResponse(resp), nil
}

// StartCollector starts autonomous MicroSD signal collection on the connected deck (F-50).
func (m *Manager) StartCollector(ctx context.Context) (core.CollectorStatus, error) {
	m.mu.Lock()
	connected := m.info.Connected
	simulated := m.info.Simulated
	if connected && simulated {
		st := m.simCollectorStatusLocked()
		if !st.Supported {
			m.mu.Unlock()
			return st, errors.New("MicroSD Collector Mode requires ESP32 or ESP32-C6")
		}
		m.simCollectorActive = true
		st = m.simCollectorStatusLocked()
		m.mu.Unlock()
		return st, nil
	}
	m.mu.Unlock()

	if !connected {
		return core.CollectorStatus{Config: core.DefaultCollectorConfig()}, errors.New("no cyberdeck connected")
	}

	resp, err := m.sendCommand(ctx, map[string]interface{}{"cmd": "collector.start"})
	if err != nil {
		return core.CollectorStatus{Config: core.DefaultCollectorConfig()}, err
	}
	return statusFromBridgeResponse(resp), nil
}

// StopCollector stops autonomous MicroSD signal collection and returns to BRIDGE mode (F-50).
func (m *Manager) StopCollector(ctx context.Context) (core.CollectorStatus, error) {
	m.mu.Lock()
	connected := m.info.Connected
	simulated := m.info.Simulated
	if connected && simulated {
		m.simCollectorActive = false
		st := m.simCollectorStatusLocked()
		m.mu.Unlock()
		return st, nil
	}
	m.mu.Unlock()

	if !connected {
		return core.CollectorStatus{Config: core.DefaultCollectorConfig()}, errors.New("no cyberdeck connected")
	}

	resp, err := m.sendCommand(ctx, map[string]interface{}{"cmd": "collector.stop"})
	if err != nil {
		return core.CollectorStatus{Config: core.DefaultCollectorConfig()}, err
	}
	return statusFromBridgeResponse(resp), nil
}

// ListSdFiles enumerates files and directories under /captures on the deck MicroSD (F-50).
func (m *Manager) ListSdFiles(ctx context.Context, dirPath string) ([]core.CollectorSdEntry, error) {
	cleaned, err := core.ValidateCollectorSdPath(dirPath, false)
	if err != nil {
		return nil, err
	}

	m.mu.Lock()
	connected := m.info.Connected
	simulated := m.info.Simulated
	if connected && simulated {
		m.ensureSimSdLocked()
		entries := m.listSimSdLocked(cleaned)
		m.mu.Unlock()
		return entries, nil
	}
	m.mu.Unlock()

	if !connected {
		return nil, errors.New("no cyberdeck connected")
	}

	resp, err := m.sendCommand(ctx, map[string]interface{}{
		"cmd":  "sd.list",
		"path": cleaned,
	})
	if err != nil {
		return nil, err
	}
	entries := make([]core.CollectorSdEntry, 0, len(resp.Entries))
	for _, e := range resp.Entries {
		e.Category = core.ClassifyCollectorSdEntry(e.Path, e.IsDir)
		entries = append(entries, e)
	}
	sortSdEntries(entries)
	return entries, nil
}

func (m *Manager) listSimSdLocked(dirPath string) []core.CollectorSdEntry {
	prefix := dirPath
	if !strings.HasSuffix(prefix, "/") {
		prefix += "/"
	}
	seen := make(map[string]core.CollectorSdEntry)
	for fullPath, body := range m.simSdFiles {
		if !strings.HasPrefix(fullPath, prefix) {
			continue
		}
		rest := strings.TrimPrefix(fullPath, prefix)
		if rest == "" {
			continue
		}
		if slash := strings.IndexByte(rest, '/'); slash >= 0 {
			name := rest[:slash]
			childPath := path.Join(dirPath, name)
			if _, exists := seen[childPath]; !exists {
				seen[childPath] = core.CollectorSdEntry{
					Name:     name,
					Path:     childPath,
					Size:     0,
					IsDir:    true,
					Category: core.ClassifyCollectorSdEntry(childPath, true),
				}
			}
		} else {
			seen[fullPath] = core.CollectorSdEntry{
				Name:     rest,
				Path:     fullPath,
				Size:     int64(len(body)),
				IsDir:    false,
				Category: core.ClassifyCollectorSdEntry(fullPath, false),
			}
		}
	}
	out := make([]core.CollectorSdEntry, 0, len(seen))
	for _, e := range seen {
		out = append(out, e)
	}
	sortSdEntries(out)
	return out
}

func sortSdEntries(entries []core.CollectorSdEntry) {
	sort.Slice(entries, func(i, j int) bool {
		if entries[i].IsDir != entries[j].IsDir {
			return entries[i].IsDir
		}
		return entries[i].Name < entries[j].Name
	})
}

// ReadSdFile downloads a file from the deck MicroSD via chunked sd.read requests (F-50).
func (m *Manager) ReadSdFile(ctx context.Context, filePath string) (string, error) {
	cleaned, err := core.ValidateCollectorSdPath(filePath, false)
	if err != nil {
		return "", err
	}

	m.mu.Lock()
	connected := m.info.Connected
	simulated := m.info.Simulated
	if connected && simulated {
		m.ensureSimSdLocked()
		body, ok := m.simSdFiles[cleaned]
		m.mu.Unlock()
		if !ok {
			return "", fmt.Errorf("file %q not found on simulated MicroSD", cleaned)
		}
		return body, nil
	}
	m.mu.Unlock()

	if !connected {
		return "", errors.New("no cyberdeck connected")
	}

	var b strings.Builder
	offset := 0
	for offset < sdMaxReadBytes {
		resp, err := m.sendCommand(ctx, map[string]interface{}{
			"cmd":       "sd.read",
			"path":      cleaned,
			"offset":    offset,
			"max_bytes": sdReadChunkBytes,
		})
		if err != nil {
			return "", err
		}
		b.WriteString(resp.Data)
		offset += len(resp.Data)
		if resp.EOF || len(resp.Data) == 0 {
			break
		}
	}
	return b.String(), nil
}

// ImportSdCapture downloads a MicroSD file and parses .sub files into Analyze-ready SignalCaptures (F-50).
func (m *Manager) ImportSdCapture(ctx context.Context, filePath string) (core.CollectorImportResult, error) {
	cleaned, err := core.ValidateCollectorSdPath(filePath, false)
	if err != nil {
		return core.CollectorImportResult{}, err
	}
	raw, err := m.ReadSdFile(ctx, cleaned)
	if err != nil {
		return core.CollectorImportResult{}, err
	}

	lower := strings.ToLower(cleaned)
	base := path.Base(cleaned)

	if strings.HasSuffix(lower, ".sub") {
		defaultKind := core.SignalSubGHz
		if strings.Contains(lower, "/ir/") || strings.Contains(raw, "kind=ir") || strings.Contains(raw, "DA_IR_38K") {
			defaultKind = core.SignalIR
		}
		res, perr := core.ParseUniversalSignalFile(raw, core.SignalImportOptions{
			Name:       base,
			Kind:       defaultKind,
			AutoSplit:  true,
			Modulation: "OOK",
		})
		if perr != nil {
			return core.CollectorImportResult{}, perr
		}
		now := time.Now().UTC().Format(time.RFC3339)
		for i := range res.Captures {
			res.Captures[i].Source = "sd:" + cleaned
			if res.Captures[i].CapturedAt == "" {
				res.Captures[i].CapturedAt = now
			}
			if defaultKind == core.SignalIR {
				res.Captures[i].Kind = core.SignalIR
				res.Captures[i].CarrierHz = 38000
				res.Captures[i] = core.NormalizeSignalCapture(res.Captures[i])
			}
			m.InjectSimulatedCapture(res.Captures[i])
		}
		return core.CollectorImportResult{
			Path:     cleaned,
			Kind:     "signal",
			Captures: res.Captures,
			RawText:  raw,
			Records:  len(res.Captures),
			Summary:  fmt.Sprintf("Imported %d signal capture(s) from %s (%s)", len(res.Captures), base, res.Summary),
		}, nil
	}

	if strings.HasSuffix(lower, ".jsonl") {
		lines := countNonEmptyLines(raw)
		return core.CollectorImportResult{
			Path:    cleaned,
			Kind:    "jsonl",
			RawText: raw,
			Records: lines,
			Summary: fmt.Sprintf("Loaded %d JSONL telemetry record(s) from %s", lines, base),
		}, nil
	}

	// JSON / manifest / plain text
	pretty := raw
	var parsed interface{}
	if json.Unmarshal([]byte(raw), &parsed) == nil {
		if formatted, merr := json.MarshalIndent(parsed, "", "  "); merr == nil {
			pretty = string(formatted)
		}
	}
	return core.CollectorImportResult{
		Path:    cleaned,
		Kind:    "text",
		RawText: pretty,
		Records: 1,
		Summary: fmt.Sprintf("Loaded %s (%d bytes)", base, len(raw)),
	}, nil
}

// DeleteSdPath deletes a file or session directory strictly under /captures/ on the deck MicroSD (F-50).
func (m *Manager) DeleteSdPath(ctx context.Context, targetPath string) error {
	cleaned, err := core.ValidateCollectorSdPath(targetPath, true)
	if err != nil {
		return err
	}

	m.mu.Lock()
	connected := m.info.Connected
	simulated := m.info.Simulated
	if connected && simulated {
		m.ensureSimSdLocked()
		prefix := cleaned + "/"
		deleted := false
		for k := range m.simSdFiles {
			if k == cleaned || strings.HasPrefix(k, prefix) {
				delete(m.simSdFiles, k)
				deleted = true
			}
		}
		m.mu.Unlock()
		if !deleted {
			return fmt.Errorf("path %q not found on simulated MicroSD", cleaned)
		}
		return nil
	}
	m.mu.Unlock()

	if !connected {
		return errors.New("no cyberdeck connected")
	}

	_, err = m.sendCommand(ctx, map[string]interface{}{
		"cmd":  "sd.delete",
		"path": cleaned,
	})
	return err
}
