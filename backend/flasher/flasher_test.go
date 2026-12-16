package flasher

import (
	"context"
	"encoding/binary"
	"io"
	"os"
	"path/filepath"
	"testing"
	"time"

	"doubleagent/backend/core"
)

type pipeRW struct {
	r *io.PipeReader
	w *io.PipeWriter
}

func (p *pipeRW) Read(b []byte) (int, error)  { return p.r.Read(b) }
func (p *pipeRW) Write(b []byte) (int, error) { return p.w.Write(b) }

func TestFlasher_UF2ValidationAndCopy_F50(t *testing.T) {
	tmpDir := t.TempDir()
	mountDir := filepath.Join(tmpDir, "RPI-RP2")
	if err := os.MkdirAll(mountDir, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(mountDir, "INFO_UF2.TXT"), []byte("UF2 Bootloader v3.0\nModel: Raspberry Pi RP2\n"), 0o644); err != nil {
		t.Fatal(err)
	}

	// Build a valid 512-byte UF2 block
	uf2Bytes := make([]byte, uf2BlockSize)
	binary.LittleEndian.PutUint32(uf2Bytes[0:4], uf2MagicStart0)
	binary.LittleEndian.PutUint32(uf2Bytes[4:8], uf2MagicStart1)
	uf2Path := filepath.Join(tmpDir, "da-deck-pico.uf2")
	if err := os.WriteFile(uf2Path, uf2Bytes, 0o644); err != nil {
		t.Fatal(err)
	}

	mgr := NewManager()
	mgr.extraUF2SearchDirs = []string{mountDir}

	targets, err := mgr.DetectTargets()
	if err != nil {
		t.Fatalf("DetectTargets: %v", err)
	}
	foundMount := false
	for _, tgt := range targets {
		if tgt.Method == "uf2" && tgt.PortOrMount == mountDir {
			foundMount = true
		}
	}
	if !foundMount {
		t.Fatalf("expected fake RPI-RP2 mount %s in DetectTargets, got: %+v", mountDir, targets)
	}

	var sawDone bool
	err = mgr.Flash(context.Background(), core.FlashRequest{
		BoardID:      "pico",
		Method:       "uf2",
		PortOrMount:  mountDir,
		FirmwarePath: uf2Path,
	}, func(ev core.FlashProgressEvent) {
		if ev.Stage == "done" && ev.Done {
			sawDone = true
		}
	})
	if err != nil {
		t.Fatalf("UF2 Flash failed: %v", err)
	}
	if !sawDone {
		t.Fatal("expected done progress event")
	}

	copied, err := os.ReadFile(filepath.Join(mountDir, "da-deck-pico.uf2"))
	if err != nil || len(copied) != uf2BlockSize {
		t.Fatalf("expected copied UF2 image on mount, err=%v len=%d", err, len(copied))
	}

	// Invalid UF2 file must be rejected before touching mount
	badPath := filepath.Join(tmpDir, "bad.uf2")
	_ = os.WriteFile(badPath, []byte("not a valid uf2 file"), 0o644)
	if err := mgr.Flash(context.Background(), core.FlashRequest{
		BoardID:      "pico",
		Method:       "uf2",
		PortOrMount:  mountDir,
		FirmwarePath: badPath,
	}, nil); err == nil {
		t.Fatal("expected invalid UF2 file to be rejected")
	}
}

func TestFlasher_PureGoEspSLIPHandshakeAndBlocks_F50(t *testing.T) {
	c2dR, c2dW := io.Pipe()
	d2cR, d2cW := io.Pipe()
	defer func() {
		_ = c2dR.Close()
		_ = c2dW.Close()
		_ = d2cR.Close()
		_ = d2cW.Close()
	}()

	hostSide := &pipeRW{r: d2cR, w: c2dW}
	bootSide := &pipeRW{r: c2dR, w: d2cW}

	var receivedOps []byte
	var receivedDataBlocks int

	// Simulated ESP32 ROM bootloader responding to SLIP commands
	go func() {
		for {
			pkt, err := slipReadPacket(bootSide, 3*time.Second)
			if err != nil {
				return
			}
			if len(pkt) < 8 {
				continue
			}
			op := pkt[1]
			receivedOps = append(receivedOps, op)
			if op == espCmdFlashData {
				receivedDataBlocks++
			}
			// Build OK response packet (dir=0x01, op, len=4, val=0, status=0,0,0,0)
			resp := make([]byte, 12)
			resp[0] = espDirResponse
			resp[1] = op
			binary.LittleEndian.PutUint16(resp[2:4], 4)
			_, _ = bootSide.Write(slipEncode(resp))
			if op == espCmdFlashEnd {
				return
			}
		}
	}()

	fakeFirmware := make([]byte, 2500) // 3 blocks of 1024 bytes
	for i := range fakeFirmware {
		fakeFirmware[i] = byte(i & 0xFF)
	}

	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()

	var stages []string
	err := FlashStreamSLIP(ctx, hostSide, "esp32", fakeFirmware, 0x10000, func(stage string, _ int, _ string) {
		stages = append(stages, stage)
	})
	if err != nil {
		t.Fatalf("FlashStreamSLIP failed: %v", err)
	}
	if receivedDataBlocks != 3 {
		t.Fatalf("expected 3 FLASH_DATA blocks for 2500B firmware, got %d", receivedDataBlocks)
	}
	if len(stages) == 0 || stages[len(stages)-1] != "done" {
		t.Fatalf("expected final done stage, got %v", stages)
	}
}
