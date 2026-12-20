package core

import (
	"strings"
	"testing"
)

func TestCyberdeck_PinoutValidation_F50(t *testing.T) {
	// Valid default ESP32 pinout has no blocking errors
	esp32, ok := FindCyberdeckBoard("esp32")
	if !ok {
		t.Fatal("expected esp32 board spec")
	}
	issues := ValidateBoardPinout("esp32", esp32.DefaultPins)
	if HasBlockingPinErrors(issues) {
		t.Fatalf("default esp32 pinout should have no blocking errors, got: %+v", issues)
	}

	// Input-only pin for IR TX + reserved flash pin + duplicate pin must all flag errors
	badPins := map[string]int{
		"ir_tx":     34, // input-only on ESP32
		"ir_rx":     6,  // reserved internal flash on ESP32
		"cc1101_cs": 6,  // duplicate + reserved
	}
	badIssues := ValidateBoardPinout("esp32", badPins)
	if !HasBlockingPinErrors(badIssues) {
		t.Fatalf("expected blocking pin errors for bad ESP32 pinout, got: %+v", badIssues)
	}

	// Pi Pico RFID RX should emit 3.3V safety info advisory without blocking
	pico, ok := FindCyberdeckBoard("pico")
	if !ok {
		t.Fatal("expected pico board spec")
	}
	picoIssues := ValidateBoardPinout("pico", pico.DefaultPins)
	if HasBlockingPinErrors(picoIssues) {
		t.Fatalf("default pico pinout should not have blocking errors, got: %+v", picoIssues)
	}
	foundVoltageInfo := false
	for _, it := range picoIssues {
		if it.Severity == "info" && strings.Contains(it.Message, "3.3V") {
			foundVoltageInfo = true
		}
	}
	if !foundVoltageInfo {
		t.Errorf("expected 3.3V advisory for pico rfid_rx pin")
	}
}

func TestCyberdeck_NECDecodeEncodeAndDiff_F50(t *testing.T) {
	pulses := EncodeNECPulseTimings(0x10, 0x45)
	proto, addr, cmd := DecodeIRPulseTimings(pulses)
	if proto != "NEC" || addr != "0x10" || cmd != "0x45" {
		t.Fatalf("expected NEC 0x10 0x45, got proto=%q addr=%q cmd=%q", proto, addr, cmd)
	}

	capA := NormalizeSignalCapture(SignalCapture{
		Kind:         SignalIR,
		RawTimingsUS: pulses,
	})
	if capA.Protocol != "NEC" || capA.Address != "0x10" || capA.Command != "0x45" {
		t.Fatalf("NormalizeSignalCapture failed auto NEC decode: %+v", capA)
	}
	if capA.PulseCount != 67 || capA.DurationMS <= 0 {
		t.Fatalf("unexpected pulse count / duration: %+v", capA)
	}

	// Slightly jittered capture (+20us per pulse) should still match ~100%
	jittered := make([]int, len(pulses))
	for i, v := range pulses {
		if v > 0 {
			jittered[i] = v + 20
		} else {
			jittered[i] = v - 20
		}
	}
	capB := NormalizeSignalCapture(SignalCapture{
		Kind:         SignalIR,
		RawTimingsUS: jittered,
	})
	diff := DiffSignalCaptures(capA, capB)
	if !diff.ProtocolMatches {
		t.Errorf("expected protocols to match for jittered capture")
	}
	if diff.MatchPercent < 95.0 {
		t.Errorf("expected >=95%% match for small jitter, got %.1f%%", diff.MatchPercent)
	}
}

func TestCyberdeck_DeterministicCodegen_F50(t *testing.T) {
	qhs := DefaultBuiltInQuickhacks()
	var irReplay QuickhackItem
	for _, q := range qhs {
		if q.ID == "qh-ir-replay-sample" {
			irReplay = q
			break
		}
	}
	if irReplay.ID == "" {
		t.Fatal("missing built-in IR replay sample quickhack")
	}

	bundle := GenerateQuickhackCode(irReplay, "esp32", map[string]int{"ir_tx": 13, "button": 0})
	if !strings.Contains(bundle.BridgeJSON, `"cmd": "ir.tx"`) {
		t.Errorf("expected ir.tx in BridgeJSON, got: %s", bundle.BridgeJSON)
	}
	if !strings.Contains(bundle.ArduinoINO, "constexpr uint8_t IR_TX_PIN = 13;") {
		t.Errorf("expected custom IR_TX_PIN=13 in Arduino sketch, got: %s", bundle.ArduinoINO)
	}
	if !strings.Contains(bundle.ArduinoINO, "IrSender.sendNEC(0x00, 0x45, 0);") {
		t.Errorf("expected deterministic NEC call in Arduino sketch, got: %s", bundle.ArduinoINO)
	}
	if bundle.FlipperExt != ".ir" || !strings.Contains(bundle.FlipperExport, "Filetype: IR signals file") {
		t.Errorf("expected valid Flipper .ir export, got ext=%q body=%s", bundle.FlipperExt, bundle.FlipperExport)
	}
}
