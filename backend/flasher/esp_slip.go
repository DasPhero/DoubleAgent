package flasher

import (
	"bytes"
	"context"
	"encoding/binary"
	"errors"
	"fmt"
	"io"
	"time"
)

const (
	slipEnd    byte = 0xC0
	slipEsc    byte = 0xDB
	slipEscEnd byte = 0xDC
	slipEscEsc byte = 0xDD

	espDirRequest  byte = 0x00
	espDirResponse byte = 0x01

	espCmdFlashBegin byte = 0x02
	espCmdFlashData  byte = 0x03
	espCmdFlashEnd   byte = 0x04
	espCmdSync       byte = 0x08
	espCmdSpiAttach  byte = 0x0D

	espFlashBlockSize = 1024
	espChecksumSeed   = 0xEF
)

// slipEncode frames a raw Espressif ROM bootloader packet using RFC 1055 SLIP delimiters.
func slipEncode(payload []byte) []byte {
	out := make([]byte, 0, len(payload)+8)
	out = append(out, slipEnd)
	for _, b := range payload {
		switch b {
		case slipEnd:
			out = append(out, slipEsc, slipEscEnd)
		case slipEsc:
			out = append(out, slipEsc, slipEscEsc)
		default:
			out = append(out, b)
		}
	}
	out = append(out, slipEnd)
	return out
}

// slipReadPacket reads one SLIP-framed packet from r, discarding leading noise.
func slipReadPacket(r io.Reader, timeout time.Duration) ([]byte, error) {
	type res struct {
		data []byte
		err  error
	}
	ch := make(chan res, 1)
	go func() {
		var buf bytes.Buffer
		inPacket := false
		escaped := false
		b := make([]byte, 1)
		for {
			n, err := r.Read(b)
			if err != nil {
				ch <- res{nil, err}
				return
			}
			if n == 0 {
				continue
			}
			v := b[0]
			if !inPacket {
				if v == slipEnd {
					inPacket = true
				}
				continue
			}
			if v == slipEnd {
				if buf.Len() == 0 {
					// Back-to-back 0xC0 sync delimiters
					continue
				}
				ch <- res{buf.Bytes(), nil}
				return
			}
			if escaped {
				if v == slipEscEnd {
					buf.WriteByte(slipEnd)
				} else if v == slipEscEsc {
					buf.WriteByte(slipEsc)
				} else {
					buf.WriteByte(v)
				}
				escaped = false
				continue
			}
			if v == slipEsc {
				escaped = true
				continue
			}
			buf.WriteByte(v)
		}
	}()

	select {
	case out := <-ch:
		return out.data, out.err
	case <-time.After(timeout):
		return nil, errors.New("timed out awaiting ESP ROM bootloader SLIP response")
	}
}

func espChecksum(data []byte) uint32 {
	var chk byte = espChecksumSeed
	for _, b := range data {
		chk ^= b
	}
	return uint32(chk)
}

func buildEspCommandPacket(op byte, payload []byte, chk uint32) []byte {
	pkt := make([]byte, 8+len(payload))
	pkt[0] = espDirRequest
	pkt[1] = op
	binary.LittleEndian.PutUint16(pkt[2:4], uint16(len(payload)))
	binary.LittleEndian.PutUint32(pkt[4:8], chk)
	copy(pkt[8:], payload)
	return pkt
}

func sendEspCommand(rw io.ReadWriter, op byte, payload []byte, chk uint32, timeout time.Duration) ([]byte, error) {
	wire := slipEncode(buildEspCommandPacket(op, payload, chk))
	if _, err := rw.Write(wire); err != nil {
		return nil, err
	}

	deadline := time.Now().Add(timeout)
	for time.Now().Before(deadline) {
		rem := time.Until(deadline)
		if rem <= 0 {
			break
		}
		resp, err := slipReadPacket(rw, rem)
		if err != nil {
			return nil, err
		}
		if len(resp) < 8 {
			continue
		}
		if resp[0] != espDirResponse || resp[1] != op {
			continue
		}
		// Status bytes sit at the end of the response body (ESP32: 4 bytes, ESP8266: 2 bytes)
		if len(resp) >= 10 && resp[8] != 0 {
			return resp, fmt.Errorf("ESP bootloader rejected command 0x%02X (status=0x%02X err=0x%02X)", op, resp[8], resp[9])
		}
		return resp, nil
	}
	return nil, fmt.Errorf("ESP bootloader command 0x%02X timed out", op)
}

// espSLIPFlash writes a firmware image over an open serial stream speaking the Espressif ROM bootloader protocol.
func espSLIPFlash(
	ctx context.Context,
	rw io.ReadWriter,
	boardID string,
	firmware []byte,
	offset uint32,
	onProgress func(stage string, pct int, msg string),
) error {
	if len(firmware) == 0 {
		return errors.New("firmware binary is empty")
	}

	emit := func(stage string, pct int, msg string) {
		if onProgress != nil {
			onProgress(stage, pct, msg)
		}
	}

	// 1. SYNC (36 bytes: 0x07 0x07 0x12 0x20 + 32x 0x55)
	emit("sync", 5, "Syncing with ESP ROM bootloader...")
	syncPayload := make([]byte, 36)
	syncPayload[0] = 0x07
	syncPayload[1] = 0x07
	syncPayload[2] = 0x12
	syncPayload[3] = 0x20
	for i := 4; i < 36; i++ {
		syncPayload[i] = 0x55
	}

	synced := false
	for attempt := 0; attempt < 5; attempt++ {
		if ctx.Err() != nil {
			return ctx.Err()
		}
		if _, err := sendEspCommand(rw, espCmdSync, syncPayload, 0, 600*time.Millisecond); err == nil {
			synced = true
			break
		}
	}
	if !synced {
		return errors.New("failed to sync with ESP ROM bootloader (hold BOOT and tap RESET, then retry)")
	}

	// 2. SPI_ATTACH on ESP32 / ESP32-C6 (default flash pins = 0,0)
	if boardID != "esp8266" {
		emit("erase", 12, "Attaching onboard SPI flash...")
		attachPayload := make([]byte, 8)
		if _, err := sendEspCommand(rw, espCmdSpiAttach, attachPayload, 0, 2*time.Second); err != nil {
			return fmt.Errorf("SPI attach failed: %w", err)
		}
	}

	// 3. FLASH_BEGIN
	numBlocks := uint32((len(firmware) + espFlashBlockSize - 1) / espFlashBlockSize)
	eraseSize := numBlocks * espFlashBlockSize
	emit("erase", 18, fmt.Sprintf("Erasing %d bytes at 0x%X...", eraseSize, offset))

	beginPayload := make([]byte, 16)
	binary.LittleEndian.PutUint32(beginPayload[0:4], eraseSize)
	binary.LittleEndian.PutUint32(beginPayload[4:8], numBlocks)
	binary.LittleEndian.PutUint32(beginPayload[8:12], espFlashBlockSize)
	binary.LittleEndian.PutUint32(beginPayload[12:16], offset)

	if _, err := sendEspCommand(rw, espCmdFlashBegin, beginPayload, 0, 12*time.Second); err != nil {
		return fmt.Errorf("FLASH_BEGIN failed: %w", err)
	}

	// 4. FLASH_DATA blocks
	blockBuf := make([]byte, 16+espFlashBlockSize)
	for seq := uint32(0); seq < numBlocks; seq++ {
		if ctx.Err() != nil {
			return ctx.Err()
		}
		start := int(seq) * espFlashBlockSize
		end := start + espFlashBlockSize
		if end > len(firmware) {
			end = len(firmware)
		}
		// Pad tail of final block with 0xFF
		for i := 16; i < len(blockBuf); i++ {
			blockBuf[i] = 0xFF
		}
		copy(blockBuf[16:], firmware[start:end])

		binary.LittleEndian.PutUint32(blockBuf[0:4], espFlashBlockSize)
		binary.LittleEndian.PutUint32(blockBuf[4:8], seq)
		binary.LittleEndian.PutUint32(blockBuf[8:12], 0)
		binary.LittleEndian.PutUint32(blockBuf[12:16], 0)

		chk := espChecksum(blockBuf[16:])
		if _, err := sendEspCommand(rw, espCmdFlashData, blockBuf, chk, 3*time.Second); err != nil {
			return fmt.Errorf("FLASH_DATA block %d/%d failed: %w", seq+1, numBlocks, err)
		}

		pct := 20 + int((float64(seq+1)/float64(numBlocks))*74.0)
		if seq == 0 || seq+1 == numBlocks || seq%8 == 0 {
			emit("write", pct, fmt.Sprintf("Writing block %d/%d (%d%%)...", seq+1, numBlocks, pct))
		}
	}

	// 5. FLASH_END (reboot = 0 -> exit bootloader and boot app)
	emit("verify", 96, "Finalizing flash and rebooting board...")
	endPayload := make([]byte, 4)
	binary.LittleEndian.PutUint32(endPayload[0:4], 0)
	if _, err := sendEspCommand(rw, espCmdFlashEnd, endPayload, 0, 2*time.Second); err != nil {
		return fmt.Errorf("FLASH_END failed: %w", err)
	}

	emit("done", 100, fmt.Sprintf("Successfully flashed %d bytes to %s at 0x%X.", len(firmware), boardID, offset))
	return nil
}
