package flasher

import (
	"bytes"
	"context"
	"crypto/md5" //nolint:gosec // integrity check required by the ESP ROM protocol, not security
	"encoding/hex"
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
	espCmdSpiFlashMD5 byte = 0x13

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

// slipReader owns the only goroutine that reads the serial port during a flash.
// The previous design started one reader goroutine per packet; after a timeout
// that goroutine kept reading and swallowed the reply to the next command, so
// SYNC retries made flashing fail intermittently.
type slipReader struct {
	bytes chan byte
	errc  chan error
	done  chan struct{}
}

func newSlipReader(r io.Reader) *slipReader {
	sr := &slipReader{bytes: make(chan byte, 8192), errc: make(chan error, 1), done: make(chan struct{})}
	go func() {
		buf := make([]byte, 256)
		for {
			n, err := r.Read(buf)
			for i := 0; i < n; i++ {
				select {
				case sr.bytes <- buf[i]:
				case <-sr.done:
					return
				}
			}
			if err != nil {
				sr.errc <- err
				return
			}
		}
	}()
	return sr
}

// close stops forwarding; the reader goroutine exits once the port is closed.
func (sr *slipReader) close() { close(sr.done) }

// flush drops bytes that are already buffered (e.g. the extra SYNC replies).
func (sr *slipReader) flush() {
	for {
		select {
		case <-sr.bytes:
		default:
			return
		}
	}
}

// readPacket returns the next SLIP frame, discarding noise before the first 0xC0.
func (sr *slipReader) readPacket(timeout time.Duration) ([]byte, error) {
	timer := time.NewTimer(timeout)
	defer timer.Stop()
	var buf bytes.Buffer
	inPacket, escaped := false, false
	for {
		var v byte
		select {
		case v = <-sr.bytes:
		case err := <-sr.errc:
			sr.errc <- err // keep the error for later callers
			return nil, err
		case <-timer.C:
			return nil, errors.New("timed out awaiting ESP ROM bootloader SLIP response")
		}
		if !inPacket {
			inPacket = v == slipEnd
			continue
		}
		if v == slipEnd {
			if buf.Len() == 0 {
				continue // back-to-back 0xC0 delimiters
			}
			return buf.Bytes(), nil
		}
		if escaped {
			switch v {
			case slipEscEnd:
				buf.WriteByte(slipEnd)
			case slipEscEsc:
				buf.WriteByte(slipEsc)
			default:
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

func sendEspCommand(w io.Writer, sr *slipReader, op byte, payload []byte, chk uint32, timeout time.Duration) ([]byte, error) {
	wire := slipEncode(buildEspCommandPacket(op, payload, chk))
	if _, err := w.Write(wire); err != nil {
		return nil, err
	}

	deadline := time.Now().Add(timeout)
	for time.Now().Before(deadline) {
		rem := time.Until(deadline)
		if rem <= 0 {
			break
		}
		resp, err := sr.readPacket(rem)
		if err != nil {
			return nil, err
		}
		if len(resp) < 10 {
			continue
		}
		if resp[0] != espDirResponse || resp[1] != op {
			continue
		}
		// Status bytes are the LAST bytes of the body: ESP32-family ROMs send 4
		// (status, error, 0, 0), the ESP8266 ROM sends 2 (status, error).
		body := resp[8:]
		if len(body) > int(binary.LittleEndian.Uint16(resp[2:4])) {
			body = body[:binary.LittleEndian.Uint16(resp[2:4])]
		}
		st := len(body) - 4
		if len(body) == 2 || st < 0 {
			st = len(body) - 2
		}
		if st >= 0 && body[st] != 0 {
			return resp, fmt.Errorf("ESP bootloader rejected command 0x%02X (status=0x%02X err=0x%02X)", op, body[st], body[st+1])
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
	sr := newSlipReader(rw)
	defer sr.close()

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
		if _, err := sendEspCommand(rw, sr, espCmdSync, syncPayload, 0, 600*time.Millisecond); err == nil {
			synced = true
			break
		}
	}
	if !synced {
		return errors.New("failed to sync with ESP ROM bootloader (hold BOOT and tap RESET, then retry)")
	}
	// The ROM answers one SYNC with several replies; drop the rest.
	time.Sleep(50 * time.Millisecond)
	sr.flush()

	// 2. SPI_ATTACH on ESP32 / ESP32-C6 (default flash pins = 0,0)
	if boardID != "esp8266" {
		emit("erase", 12, "Attaching onboard SPI flash...")
		attachPayload := make([]byte, 8)
		if _, err := sendEspCommand(rw, sr, espCmdSpiAttach, attachPayload, 0, 2*time.Second); err != nil {
			return fmt.Errorf("SPI attach failed: %w", err)
		}
	}

	// 3. FLASH_BEGIN
	numBlocks := uint32((len(firmware) + espFlashBlockSize - 1) / espFlashBlockSize)
	eraseSize := numBlocks * espFlashBlockSize
	emit("erase", 18, fmt.Sprintf("Erasing %d bytes at 0x%X...", eraseSize, offset))

	// ROMs of chips with flash encryption support (ESP32-C3/C6/S2/S3/H2) expect
	// a fifth word ("encrypted" = 0); the classic ESP32 and ESP8266 take 16 bytes.
	beginLen := 16
	if boardID == "esp32c6" {
		beginLen = 20
	}
	beginPayload := make([]byte, beginLen)
	binary.LittleEndian.PutUint32(beginPayload[0:4], eraseSize)
	binary.LittleEndian.PutUint32(beginPayload[4:8], numBlocks)
	binary.LittleEndian.PutUint32(beginPayload[8:12], espFlashBlockSize)
	binary.LittleEndian.PutUint32(beginPayload[12:16], offset)

	if _, err := sendEspCommand(rw, sr, espCmdFlashBegin, beginPayload, 0, 12*time.Second); err != nil {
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
		if _, err := sendEspCommand(rw, sr, espCmdFlashData, blockBuf, chk, 3*time.Second); err != nil {
			return fmt.Errorf("FLASH_DATA block %d/%d failed: %w", seq+1, numBlocks, err)
		}

		pct := 20 + int((float64(seq+1)/float64(numBlocks))*74.0)
		if seq == 0 || seq+1 == numBlocks || seq%8 == 0 {
			emit("write", pct, fmt.Sprintf("Writing block %d/%d (%d%%)...", seq+1, numBlocks, pct))
		}
	}

	// 5. SPI_FLASH_MD5 verify (the ESP8266 ROM has no MD5 command)
	if boardID != "esp8266" {
		emit("verify", 95, "Verifying flash contents (MD5)...")
		md5Payload := make([]byte, 16)
		binary.LittleEndian.PutUint32(md5Payload[0:4], offset)
		binary.LittleEndian.PutUint32(md5Payload[4:8], uint32(len(firmware)))
		md5Timeout := 3*time.Second + time.Duration(len(firmware)/(1<<20)+1)*8*time.Second
		resp, err := sendEspCommand(rw, sr, espCmdSpiFlashMD5, md5Payload, 0, md5Timeout)
		if err != nil {
			return fmt.Errorf("SPI_FLASH_MD5 failed: %w", err)
		}
		want := md5.Sum(firmware)
		if got, ok := parseEspMD5(resp); !ok {
			return errors.New("SPI_FLASH_MD5 returned an unexpected payload")
		} else if !bytes.Equal(got, want[:]) {
			return fmt.Errorf("flash verify failed: MD5 %x != expected %x", got, want)
		}
	}

	// 6. FLASH_END (reboot = 0 -> exit bootloader and boot app)
	emit("verify", 97, "Finalizing flash and rebooting board...")
	endPayload := make([]byte, 4)
	binary.LittleEndian.PutUint32(endPayload[0:4], 0)
	if _, err := sendEspCommand(rw, sr, espCmdFlashEnd, endPayload, 0, 2*time.Second); err != nil {
		return fmt.Errorf("FLASH_END failed: %w", err)
	}

	emit("done", 100, fmt.Sprintf("Successfully flashed %d bytes to %s at 0x%X.", len(firmware), boardID, offset))
	return nil
}

// parseEspMD5 extracts the digest from a SPI_FLASH_MD5 response: the ROM sends
// 32 ASCII hex characters, the flasher stub 16 raw bytes, followed by status.
func parseEspMD5(resp []byte) ([]byte, bool) {
	if len(resp) < 8 {
		return nil, false
	}
	body := resp[8:]
	if len(body) >= 32+2 {
		if d, err := hex.DecodeString(string(body[:32])); err == nil {
			return d, true
		}
	}
	if len(body) >= 16+2 {
		return body[:16], true
	}
	return nil, false
}
