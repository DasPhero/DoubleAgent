package cyberdeck

import (
	"bufio"
	"context"
	"encoding/json"
	"io"
	"strings"
	"sync"
	"testing"
	"time"

	"doubleagent/backend/core"
)

type duplexPipe struct {
	r *io.PipeReader
	w *io.PipeWriter
}

func (d *duplexPipe) Read(p []byte) (int, error)  { return d.r.Read(p) }
func (d *duplexPipe) Write(p []byte) (int, error) { return d.w.Write(p) }
func (d *duplexPipe) Close() error {
	_ = d.r.Close()
	return d.w.Close()
}

func newPipePair() (client io.ReadWriteCloser, device io.ReadWriteCloser) {
	c2dR, c2dW := io.Pipe()
	d2cR, d2cW := io.Pipe()
	return &duplexPipe{r: d2cR, w: c2dW}, &duplexPipe{r: c2dR, w: d2cW}
}

func TestCyberdeck_BridgeWireProtocolEndToEnd_F50(t *testing.T) {
	clientStream, devStream := newPipePair()
	defer func() { _ = devStream.Close() }()

	var mu sync.Mutex
	var receivedSignals []core.SignalCapture
	signalDone := make(chan struct{}, 1)

	// Fake DA-Deck microcontroller speaking DA-BRIDGE v1 NDJSON over duplex pipe
	go func() {
		sc := bufio.NewScanner(devStream)
		enc := json.NewEncoder(devStream)
		for sc.Scan() {
			var req map[string]any
			if err := json.Unmarshal(sc.Bytes(), &req); err != nil {
				continue
			}
			id, _ := req["id"].(float64)
			cmd, _ := req["cmd"].(string)
			switch cmd {
			case "caps":
				_ = enc.Encode(map[string]any{
					"id":       uint64(id),
					"ok":       true,
					"board":    "esp32",
					"fw":       "da-deck-1.0.0",
					"proto":    core.CyberdeckProtocolVersion,
					"mods":     []string{"ir", "subghz", "ble", "wifi"},
					"pins":     map[string]int{"ir_rx": 15, "ir_tx": 4},
					"slot_cap": 8,
				})
			case "config.set", "ir.rx.stop", "ir.tx", "slot.save", "slot.delete", "slot.run":
				_ = enc.Encode(map[string]any{"id": uint64(id), "ok": true})
			case "ir.rx.start":
				_ = enc.Encode(map[string]any{"id": uint64(id), "ok": true})
				// Immediately emit an async captured NEC IR frame
				_ = enc.Encode(map[string]any{
					"ev":         "signal",
					"kind":       "ir",
					"name":       "IR NEC Frame",
					"carrier_hz": 38000,
					"raw_us":     core.EncodeNECPulseTimings(0x00, 0x45),
				})
			}
		}
	}()

	mgr := NewManagerWithOpener(
		func(_ context.Context, _ string, _ uint32) (io.ReadWriteCloser, error) {
			return clientStream, nil
		},
		EventCallbacks{
			OnSignal: func(cap core.SignalCapture) {
				mu.Lock()
				receivedSignals = append(receivedSignals, cap)
				mu.Unlock()
				select {
				case signalDone <- struct{}{}:
				default:
				}
			},
		},
	)

	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()

	info, err := mgr.Connect(ctx, "/dev/ttyUSB0", 115200)
	if err != nil {
		t.Fatalf("Connect failed: %v", err)
	}
	if !info.Connected || info.BoardID != "esp32" || info.SlotCapacity != 8 {
		t.Fatalf("unexpected deck info after handshake: %+v", info)
	}

	// Valid pinout update succeeds
	info, err = mgr.ApplyPinout(ctx, map[string]int{"ir_rx": 15, "ir_tx": 13})
	if err != nil {
		t.Fatalf("ApplyPinout failed: %v", err)
	}
	if info.Pins["ir_tx"] != 13 {
		t.Fatalf("expected updated ir_tx=13, got %d", info.Pins["ir_tx"])
	}

	// Unsafe pinout (input-only GPIO 34 for IR TX) must be blocked before hitting wire
	if _, err := mgr.ApplyPinout(ctx, map[string]int{"ir_tx": 34}); err == nil {
		t.Fatal("expected ApplyPinout to reject ESP32 input-only GPIO 34 for ir_tx")
	}

	// Start IR capture and receive decoded NEC signal event
	if err := mgr.StartCapture(ctx, core.SignalIR, nil); err != nil {
		t.Fatalf("StartCapture failed: %v", err)
	}
	select {
	case <-signalDone:
	case <-time.After(2 * time.Second):
		t.Fatal("timed out waiting for async IR signal event")
	}

	mu.Lock()
	if len(receivedSignals) != 1 {
		t.Fatalf("expected 1 signal, got %d", len(receivedSignals))
	}
	cap := receivedSignals[0]
	mu.Unlock()

	if cap.Protocol != "NEC" || cap.Address != "0x00" || cap.Command != "0x45" {
		t.Fatalf("expected auto-decoded NEC 0x00/0x45, got %+v", cap)
	}

	// Replay captured signal and upload into Flash Slot #1
	if err := mgr.ReplayCapture(ctx, cap, 2); err != nil {
		t.Fatalf("ReplayCapture failed: %v", err)
	}

	qh := core.QuickhackItem{
		ID:          "qh-test-1",
		Name:        "IR Test Replay",
		Kind:        core.SignalIR,
		Action:      "replay",
		TriggerMode: "button",
		Capture:     &cap,
	}
	info, err = mgr.UploadSlot(ctx, 1, qh)
	if err != nil {
		t.Fatalf("UploadSlot failed: %v", err)
	}
	if !info.Slots[0].Occupied || info.Slots[0].Name != "IR Test Replay" {
		t.Fatalf("expected slot 1 occupied, got %+v", info.Slots[0])
	}

	if err := mgr.TriggerSlot(ctx, 1); err != nil {
		t.Fatalf("TriggerSlot failed: %v", err)
	}

	if err := mgr.StopCapture(ctx); err != nil {
		t.Fatalf("StopCapture failed: %v", err)
	}

	if err := mgr.Disconnect(); err != nil {
		t.Fatalf("Disconnect failed: %v", err)
	}
	if mgr.Status().Connected {
		t.Fatal("expected deck status disconnected after Disconnect")
	}
}

func TestF50TypedParamSendsNumbersAsJSONNumbers(t *testing.T) {
	cases := map[string]any{"868.35": 868.35, "433": int64(433), " 15 ": int64(15), "OOK": "OOK", "0x45": "0x45", "NaN": "NaN", "": ""}
	for in, want := range cases {
		if got := typedParam(in); got != want {
			t.Errorf("typedParam(%q) = %#v, want %#v", in, got, want)
		}
	}
}

func TestF50CommandTimeoutCoversLongRunningCommands(t *testing.T) {
	if d := commandTimeout(map[string]any{"cmd": "caps"}); d != defaultCmdTimeout {
		t.Fatalf("caps: %v", d)
	}
	if d := commandTimeout(map[string]any{"cmd": "nfc.read", "timeout_ms": 5000}); d < 8*time.Second {
		t.Fatalf("nfc.read with a 5 s device timeout must wait longer than 5 s, got %v", d)
	}
	if d := commandTimeout(map[string]any{"cmd": "nfc.mifare.read"}); d < 30*time.Second {
		t.Fatalf("MIFARE dump: %v", d)
	}
	if d := commandTimeout(map[string]any{"cmd": "lora.tx"}); d < 10*time.Second {
		t.Fatalf("lora.tx: %v", d)
	}
	long := commandTimeout(map[string]any{"cmd": "hid.run", "script": strings.Repeat("STRING hello world\n", 200), "key_delay_ms": int64(15)})
	if long <= commandTimeout(map[string]any{"cmd": "hid.run", "script": "ENTER"}) {
		t.Fatalf("longer HID scripts need longer timeouts, got %v", long)
	}
}
