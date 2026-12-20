package core

import "testing"

func TestF50_CollectorPathValidationSecurity(t *testing.T) {
	validRead := []struct {
		in   string
		want string
	}{
		{"", "/captures"},
		{"/", "/"},
		{"/collector.json", "/collector.json"},
		{"/captures", "/captures"},
		{"/captures/session_001/subghz/433.92/0001.sub", "/captures/session_001/subghz/433.92/0001.sub"},
	}
	for _, tc := range validRead {
		got, err := ValidateCollectorSdPath(tc.in, false)
		if err != nil || got != tc.want {
			t.Fatalf("ValidateCollectorSdPath(%q, false) = (%q, %v), want (%q, nil)", tc.in, got, err, tc.want)
		}
	}

	invalidRead := []string{
		"captures/session_001",
		"/captures/../etc/passwd",
		"/secret.txt",
		"/captures\\evil",
		"/captures/bad\x00file",
	}
	for _, p := range invalidRead {
		if _, err := ValidateCollectorSdPath(p, false); err == nil {
			t.Fatalf("expected error for forbidden read path %q", p)
		}
	}

	// Delete must ONLY allow paths strictly under /captures/
	forbiddenDelete := []string{"", "/", "/captures", "/collector.json", "/captures/../collector.json"}
	for _, p := range forbiddenDelete {
		if _, err := ValidateCollectorSdPath(p, true); err == nil {
			t.Fatalf("expected error for forbidden delete path %q", p)
		}
	}
	if got, err := ValidateCollectorSdPath("/captures/session_001", true); err != nil || got != "/captures/session_001" {
		t.Fatalf("expected /captures/session_001 delete to succeed, got (%q, %v)", got, err)
	}
}

func TestF50_CollectorConfigNormalizationAndClassification(t *testing.T) {
	cfg := NormalizeCollectorConfig(CollectorConfig{
		AutoStartNoUsbMs:  -5,
		SubGhzFreqsMHz:    []float64{100.0, 433.921, 868.349, 2500.0},
		SubGhzDwellMs:     50,
		SubGhzRssiSquelch: -150,
		SubGhzMinEdges:    2,
		SubGhzSilenceMs:   10,
		SubGhzModulation:  "2-fsk",
		LoRaFreqMHz:       100.0,
		LoRaSF:            15,
		WifiIntervalSec:   9999,
	})
	if cfg.AutoStartNoUsbMs != 0 {
		t.Fatalf("expected AutoStartNoUsbMs=0, got %d", cfg.AutoStartNoUsbMs)
	}
	if len(cfg.SubGhzFreqsMHz) != 2 || cfg.SubGhzFreqsMHz[0] != 433.92 || cfg.SubGhzFreqsMHz[1] != 868.35 {
		t.Fatalf("unexpected cleaned freqs: %+v", cfg.SubGhzFreqsMHz)
	}
	if cfg.SubGhzRssiSquelch != -105 || cfg.SubGhzModulation != "2-FSK" || cfg.LoRaSF != 7 || cfg.WifiIntervalSec != 600 {
		t.Fatalf("unexpected clamped config: %+v", cfg)
	}

	if c := ClassifyCollectorSdEntry("/captures/session_001", true); c != "session" {
		t.Fatalf("expected session category, got %q", c)
	}
	if c := ClassifyCollectorSdEntry("/captures/session_001/subghz/433.92/0001.sub", false); c != "subghz" {
		t.Fatalf("expected subghz category, got %q", c)
	}
	if c := ClassifyCollectorSdEntry("/captures/session_001/ir/0001_IR_38k.sub", false); c != "ir" {
		t.Fatalf("expected ir category, got %q", c)
	}
}
