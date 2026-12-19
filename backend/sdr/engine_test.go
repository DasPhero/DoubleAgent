package sdr

import (
	"context"
	"math"
	"net"
	"sync"
	"testing"
	"time"

	"doubleagent/backend/core"
)

func TestSdrEngine_SimulatedSpectrumAndChannelExtraction_F50(t *testing.T) {
	var mu sync.Mutex
	var frames []core.SdrSpectrumFrame
	gotFrame := make(chan struct{}, 1)

	eng := NewEngine(Callbacks{
		OnSpectrum: func(f core.SdrSpectrumFrame) {
			mu.Lock()
			frames = append(frames, f)
			mu.Unlock()
			select {
			case gotFrame <- struct{}{}:
			default:
			}
		},
	})
	defer eng.Close()

	cfg := core.SdrSpectrumConfig{
		CenterFreqMHz: 433.92,
		SampleRateHz:  2048000,
		FFTSize:       512,
		Source:        "sim",
	}
	if err := eng.StartSpectrum(context.Background(), cfg); err != nil {
		t.Fatalf("StartSpectrum sim failed: %v", err)
	}

	select {
	case <-gotFrame:
	case <-time.After(2 * time.Second):
		t.Fatal("timed out waiting for simulated spectrum frame")
	}

	mu.Lock()
	f := frames[0]
	mu.Unlock()
	if len(f.BinsDB) != 512 {
		t.Fatalf("expected 512 FFT bins, got %d", len(f.BinsDB))
	}
	if f.PeakDB <= f.NoiseFloorDB {
		t.Fatalf("expected peak above noise floor, got peak=%.1f noise=%.1f", f.PeakDB, f.NoiseFloorDB)
	}

	// Extract targeted OOK channel at +80 kHz (434.00 MHz) where the sim burst carrier sits
	cap, err := eng.ExtractChannelOOK(context.Background(), core.SdrExtractRequest{
		CenterFreqMHz: 433.92,
		TargetFreqMHz: 434.00,
		SampleRateHz:  2048000,
		BandwidthHz:   35000,
		Source:        "sim",
	})
	if err != nil {
		t.Fatalf("ExtractChannelOOK failed: %v", err)
	}
	if cap.Kind != core.SignalSubGHz || cap.PulseCount < 2 {
		t.Fatalf("expected extracted Sub-GHz OOK pulses, got %+v", cap)
	}

	if err := eng.StopSpectrum(); err != nil {
		t.Fatalf("StopSpectrum failed: %v", err)
	}
}

func TestSdrEngine_RtlTcpWireStreaming_F50(t *testing.T) {
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatalf("listen: %v", err)
	}
	defer func() { _ = ln.Close() }()

	// Fake rtl_tcp server sending 12-byte RTL0 header + synthetic IQ stream
	go func() {
		conn, aErr := ln.Accept()
		if aErr != nil {
			return
		}
		defer func() { _ = conn.Close() }()
		_, _ = conn.Write([]byte("RTL0\x00\x00\x00\x05\x00\x00\x00\x1d"))
		iq := generateSimulatedIQ(16384, 1024000, 0, true)
		for i := 0; i < 4; i++ {
			if _, wErr := conn.Write(iq); wErr != nil {
				return
			}
			time.Sleep(30 * time.Millisecond)
		}
	}()

	gotFrame := make(chan core.SdrSpectrumFrame, 1)
	eng := NewEngine(Callbacks{
		OnSpectrum: func(f core.SdrSpectrumFrame) {
			select {
			case gotFrame <- f:
			default:
			}
		},
	})
	defer eng.Close()

	err = eng.StartSpectrum(context.Background(), core.SdrSpectrumConfig{
		CenterFreqMHz: 433.92,
		SampleRateHz:  1024000,
		FFTSize:       512,
		Source:        "rtl_tcp",
		TcpAddr:       ln.Addr().String(),
	})
	if err != nil {
		t.Fatalf("StartSpectrum rtl_tcp failed: %v", err)
	}

	select {
	case f := <-gotFrame:
		if math.Abs(f.CenterFreqMHz-433.92) > 0.001 || len(f.BinsDB) != 512 {
			t.Fatalf("unexpected rtl_tcp spectrum frame: %+v", f)
		}
	case <-time.After(3 * time.Second):
		t.Fatal("timed out waiting for rtl_tcp spectrum frame")
	}
}

func TestSdrEngine_SimulatedRtl433AndPortableToolSearch_F50(t *testing.T) {
	gotPkt := make(chan core.SdrDecodedPacket, 2)
	eng := NewEngine(Callbacks{
		OnPacket: func(pkt core.SdrDecodedPacket) {
			select {
			case gotPkt <- pkt:
			default:
			}
		},
	})
	defer eng.Close()

	if err := eng.StartRtl433WithSource(context.Background(), 868.35, "sim", ""); err != nil {
		t.Fatalf("StartRtl433WithSource(sim) failed: %v", err)
	}
	select {
	case pkt := <-gotPkt:
		if pkt.Model == "" || math.Abs(pkt.FrequencyMHz-868.35) > 0.01 {
			t.Fatalf("unexpected simulated rtl_433 packet: %+v", pkt)
		}
	case <-time.After(2 * time.Second):
		t.Fatal("timed out waiting for simulated rtl_433 packet")
	}
	if err := eng.StopRtl433(); err != nil {
		t.Fatalf("StopRtl433 failed: %v", err)
	}
}

func TestSdrEngine_RestartDoesNotClearNewRunState_F50(t *testing.T) {
	eng := NewEngine(Callbacks{})
	defer eng.Close()
	ctx := context.Background()
	for i := 0; i < 5; i++ {
		if err := eng.StartRtl433WithSource(ctx, 433.92, "sim", ""); err != nil {
			t.Fatalf("start %d: %v", i, err)
		}
	}
	// Let the cancelled runs finish; their cleanup must not flip the live run to stopped.
	time.Sleep(150 * time.Millisecond)
	if !eng.Status().Rtl433Running {
		t.Fatal("a finished older rtl_433 run cleared the running flag of the current run")
	}
	if err := eng.StopRtl433(); err != nil {
		t.Fatal(err)
	}
	if eng.Status().Rtl433Running {
		t.Fatal("expected rtl_433 to be stopped")
	}
}
