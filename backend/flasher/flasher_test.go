package flasher

import (
	"context"
	"crypto/md5"
	"encoding/binary"
	"encoding/hex"
	"io"
	"os"
	"path/filepath"
	"strings"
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

// fakeEspROM simulates an ESP32 ROM bootloader on the far end of a pipe. It
// ignores the first ignoreSyncs SYNC packets (to provoke host retries), stores
// FLASH_DATA payloads and answers SPI_FLASH_MD5 with the digest of what was
// written (optionally corrupted).
func fakeEspROM(t *testing.T, boot *pipeRW, ignoreSyncs int, corruptMD5 bool, ops *[]byte, blocks *int) {
	t.Helper()
	sr := newSlipReader(boot)
	defer sr.close()
	var image []byte
	for {
		pkt, err := sr.readPacket(3 * time.Second)
		if err != nil {
			return
		}
		if len(pkt) < 8 {
			continue
		}
		op := pkt[1]
		*ops = append(*ops, op)
		if op == espCmdSync && ignoreSyncs > 0 {
			ignoreSyncs--
			continue
		}
		body := []byte{0, 0, 0, 0} // status OK
		switch op {
		case espCmdFlashData:
			*blocks++
			image = append(image, pkt[8+16:]...)
		case espCmdSpiFlashMD5:
			size := binary.LittleEndian.Uint32(pkt[8+4 : 8+8])
			sum := md5.Sum(image[:size])
			if corruptMD5 {
				sum[0] ^= 0xFF
			}
			body = append([]byte(hex.EncodeToString(sum[:])), body...)
		}
		resp := make([]byte, 8+len(body))
		resp[0] = espDirResponse
		resp[1] = op
		binary.LittleEndian.PutUint16(resp[2:4], uint16(len(body)))
		copy(resp[8:], body)
		_, _ = boot.Write(slipEncode(resp))
		if op == espCmdFlashEnd {
			return
		}
	}
}

func newPipePair() (*pipeRW, *pipeRW, func()) {
	c2dR, c2dW := io.Pipe()
	d2cR, d2cW := io.Pipe()
	return &pipeRW{r: d2cR, w: c2dW}, &pipeRW{r: c2dR, w: d2cW}, func() {
		_ = c2dR.Close()
		_ = c2dW.Close()
		_ = d2cR.Close()
		_ = d2cW.Close()
	}
}

func TestFlasher_PureGoEspSLIPHandshakeAndBlocks_F50(t *testing.T) {
	hostSide, bootSide, closeAll := newPipePair()
	defer closeAll()

	var receivedOps []byte
	var receivedDataBlocks int
	done := make(chan struct{})
	// Two ignored SYNCs force retries: with the old per-packet reader goroutines
	// a stale reader swallowed the reply to the next command.
	go func() { fakeEspROM(t, bootSide, 2, false, &receivedOps, &receivedDataBlocks); close(done) }()

	fakeFirmware := make([]byte, 2500) // 3 blocks of 1024 bytes
	for i := range fakeFirmware {
		fakeFirmware[i] = byte(i & 0xFF)
	}

	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	var stages []string
	err := FlashStreamSLIP(ctx, hostSide, "esp32", fakeFirmware, 0x10000, func(stage string, _ int, _ string) {
		stages = append(stages, stage)
	})
	if err != nil {
		t.Fatalf("FlashStreamSLIP failed: %v", err)
	}
	<-done
	if receivedDataBlocks != 3 {
		t.Fatalf("expected 3 FLASH_DATA blocks for 2500B firmware, got %d", receivedDataBlocks)
	}
	sawMD5 := false
	for _, op := range receivedOps {
		sawMD5 = sawMD5 || op == espCmdSpiFlashMD5
	}
	if !sawMD5 {
		t.Fatal("expected an SPI_FLASH_MD5 verify before FLASH_END")
	}
	if len(stages) == 0 || stages[len(stages)-1] != "done" {
		t.Fatalf("expected final done stage, got %v", stages)
	}
}

func TestFlasher_EspSLIPDetectsMD5Mismatch_F50(t *testing.T) {
	hostSide, bootSide, closeAll := newPipePair()
	defer closeAll()
	var ops []byte
	var blocks int
	go fakeEspROM(t, bootSide, 0, true, &ops, &blocks)

	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	err := FlashStreamSLIP(ctx, hostSide, "esp32c6", make([]byte, 1500), 0x10000, nil)
	if err == nil || !strings.Contains(err.Error(), "verify failed") {
		t.Fatalf("expected an MD5 verify failure, got %v", err)
	}
}

func TestFlasher_DetectTargetsSkipsOfflinePorts_F50(t *testing.T) {
	mgr := NewManager()
	mgr.listPorts = func() ([]core.SerialPortInfo, error) {
		return []core.SerialPortInfo{
			{Port: "COM3", Description: "ESP32-C6", HardwareID: `USB\VID_303A&PID_4001`, IsUSB: true, IsConnected: true},
			{Port: "COM7", Description: "Old CH340", HardwareID: `USB\VID_1A86&PID_7523`, IsUSB: true, IsConnected: false},
			{Port: "COM9", Description: "Old FTDI", HardwareID: `USB\VID_0403&PID_6001`, IsUSB: true, IsConnected: false},
		}, nil
	}

	targets, err := mgr.DetectTargets()
	if err != nil {
		t.Fatalf("DetectTargets: %v", err)
	}
	found := make(map[string]bool)
	for _, tgt := range targets {
		found[tgt.PortOrMount] = true
	}
	if !found["COM3"] {
		t.Fatalf("expected connected COM3 in targets, got %+v", targets)
	}
	if found["COM7"] || found["COM9"] {
		t.Fatalf("expected offline COM7/COM9 to be excluded, got %+v", targets)
	}
}
