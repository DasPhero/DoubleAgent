package remotedaemon

import (
	"context"
	"encoding/binary"
	"errors"
	"fmt"
	"io"
	"net"
	"strconv"
	"time"
)

// serveSocks5Conn handles a single RFC 1928 SOCKS5 CONNECT connection (IPv4, IPv6, and
// remote-resolved Domain ATYP=0x03) by dialing through dialRemote (the multiplexed daemon link).
func serveSocks5Conn(
	clientConn net.Conn,
	dialRemote func(ctx context.Context, addr string) (net.Conn, error),
	onBytes func(inBytes, outBytes int64),
) {
	defer clientConn.Close()
	_ = clientConn.SetDeadline(time.Now().Add(15 * time.Second))

	// 1. Greeting: VER(1) NMETHODS(1) METHODS(1..255)
	var greetHdr [2]byte
	if _, err := io.ReadFull(clientConn, greetHdr[:]); err != nil {
		return
	}
	if greetHdr[0] != 0x05 {
		return
	}
	nMethods := int(greetHdr[1])
	if nMethods <= 0 {
		return
	}
	methods := make([]byte, nMethods)
	if _, err := io.ReadFull(clientConn, methods); err != nil {
		return
	}
	noAuthSupported := false
	for _, m := range methods {
		if m == 0x00 {
			noAuthSupported = true
			break
		}
	}
	if !noAuthSupported {
		_, _ = clientConn.Write([]byte{0x05, 0xFF})
		return
	}
	if _, err := clientConn.Write([]byte{0x05, 0x00}); err != nil {
		return
	}

	// 2. Request: VER(1) CMD(1) RSV(1) ATYP(1) DST.ADDR DST.PORT(2)
	var reqHdr [4]byte
	if _, err := io.ReadFull(clientConn, reqHdr[:]); err != nil {
		return
	}
	if reqHdr[0] != 0x05 {
		return
	}
	if reqHdr[1] != 0x01 { // Only CONNECT supported
		writeSocks5Reply(clientConn, 0x07) // Command not supported
		return
	}

	var host string
	switch reqHdr[3] {
	case 0x01: // IPv4
		var ip [4]byte
		if _, err := io.ReadFull(clientConn, ip[:]); err != nil {
			return
		}
		host = net.IP(ip[:]).String()
	case 0x03: // Domain name (resolved remotely on the daemon host!)
		var dLen [1]byte
		if _, err := io.ReadFull(clientConn, dLen[:]); err != nil {
			return
		}
		domain := make([]byte, int(dLen[0]))
		if _, err := io.ReadFull(clientConn, domain); err != nil {
			return
		}
		host = string(domain)
	case 0x04: // IPv6
		var ip [16]byte
		if _, err := io.ReadFull(clientConn, ip[:]); err != nil {
			return
		}
		host = net.IP(ip[:]).String()
	default:
		writeSocks5Reply(clientConn, 0x08) // Address type not supported
		return
	}

	var portBuf [2]byte
	if _, err := io.ReadFull(clientConn, portBuf[:]); err != nil {
		return
	}
	port := binary.BigEndian.Uint16(portBuf[:])
	targetAddr := net.JoinHostPort(host, strconv.Itoa(int(port)))

	dialCtx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	remoteConn, err := dialRemote(dialCtx, targetAddr)
	cancel()
	if err != nil {
		writeSocks5Reply(clientConn, mapSocks5DialError(err))
		return
	}
	defer remoteConn.Close()

	// Clear handshake deadline for long-lived proxied streams.
	_ = clientConn.SetDeadline(time.Time{})

	if err := writeSocks5Reply(clientConn, 0x00); err != nil {
		return
	}

	pipeBidirectional(clientConn, remoteConn, onBytes)
}

func writeSocks5Reply(w io.Writer, rep byte) error {
	// VER=5, REP=rep, RSV=0, ATYP=IPv4, BND.ADDR=0.0.0.0, BND.PORT=0
	_, err := w.Write([]byte{0x05, rep, 0x00, 0x01, 0, 0, 0, 0, 0, 0})
	return err
}

func mapSocks5DialError(err error) byte {
	if err == nil {
		return 0x00
	}
	if errors.Is(err, context.DeadlineExceeded) {
		return 0x06 // TTL expired / timeout
	}
	return 0x05 // Connection refused / unreachable
}

type closeWriter interface {
	CloseWrite() error
}

func halfCloseWrite(c net.Conn) {
	if cw, ok := c.(closeWriter); ok {
		_ = cw.CloseWrite()
		return
	}
	_ = c.Close()
}

func pipeBidirectional(localConn, remoteConn net.Conn, onBytes func(inBytes, outBytes int64)) {
	done := make(chan struct{}, 2)
	go func() {
		n, _ := io.Copy(remoteConn, localConn)
		if onBytes != nil && n > 0 {
			onBytes(0, n)
		}
		halfCloseWrite(remoteConn)
		done <- struct{}{}
	}()
	go func() {
		n, _ := io.Copy(localConn, remoteConn)
		if onBytes != nil && n > 0 {
			onBytes(n, 0)
		}
		halfCloseWrite(localConn)
		done <- struct{}{}
	}()
	<-done
	<-done
	_ = localConn.Close()
	_ = remoteConn.Close()
}

// FormatSocks5Error helps surface human-readable SOCKS5 errors in tests/diagnostics.
func FormatSocks5Error(code byte) error {
	return fmt.Errorf("socks5 reply code 0x%02x", code)
}
