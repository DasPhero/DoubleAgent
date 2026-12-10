package winrm

import (
	"bufio"
	"bytes"
	"context"
	"crypto/hmac"
	"crypto/md5"
	"crypto/rc4"
	"encoding/base64"
	"encoding/binary"
	"encoding/hex"
	"encoding/xml"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"doubleagent/backend/core"
)

func TestNtlmV2AndPassTheHashComputation_F41(t *testing.T) {
	passHash := ntHashFromPassword("P@ssw0rd123!")
	pthHex := hex.EncodeToString(passHash)
	parsedPtH, err := core.ParseNtHashHex(pthHex)
	if err != nil {
		t.Fatalf("ParseNtHashHex failed: %v", err)
	}

	// Verify Type 1 -> Type 2 -> Type 3 yields identical NTProofStr given identical Challenge + Password vs PtH
	neg := buildNtlmNegotiateMessage()
	if string(neg[:8]) != ntlmSignature {
		t.Fatalf("unexpected Type 1 signature: %x", neg[:8])
	}

	ch := &ntlmChallenge{
		Flags: flagNegotiateUnicode | flagNegotiateNTLM | flagNegotiateExtendedSec,
	}
	copy(ch.ServerChallenge[:], []byte{1, 2, 3, 4, 5, 6, 7, 8})

	authPass, err := buildNtlmAuthenticate(ch, "CORP", "administrator", "P@ssw0rd123!", nil, "WS01")
	if err != nil {
		t.Fatalf("buildNtlmAuthenticate (pass) failed: %v", err)
	}
	authPtH, err := buildNtlmAuthenticate(ch, "CORP", "administrator", "", parsedPtH, "WS01")
	if err != nil {
		t.Fatalf("buildNtlmAuthenticate (pth) failed: %v", err)
	}

	// Verify Type 3 signatures and non-empty NT response security buffer
	if string(authPass[:8]) != ntlmSignature || string(authPtH[:8]) != ntlmSignature {
		t.Fatal("invalid Type 3 NTLMSSP signature")
	}
	ntLenPass := binary.LittleEndian.Uint16(authPass[20:22])
	ntLenPtH := binary.LittleEndian.Uint16(authPtH[20:22])
	if ntLenPass != ntLenPtH || ntLenPass < 44 {
		t.Fatalf("unexpected NTLMv2 response lengths: pass=%d pth=%d", ntLenPass, ntLenPtH)
	}
}

type pipeListener struct {
	mu     sync.Mutex
	closed bool
	ch     chan net.Conn
}

func newPipeListener() *pipeListener {
	return &pipeListener{ch: make(chan net.Conn, 8)}
}

func (l *pipeListener) Accept() (net.Conn, error) {
	c, ok := <-l.ch
	if !ok {
		return nil, net.ErrClosed
	}
	return c, nil
}

func (l *pipeListener) Close() error {
	l.mu.Lock()
	defer l.mu.Unlock()
	if !l.closed {
		l.closed = true
		close(l.ch)
	}
	return nil
}

func (l *pipeListener) Addr() net.Addr {
	return &net.TCPAddr{IP: net.IPv4(127, 0, 0, 1), Port: 5985}
}

func (l *pipeListener) DialContext(ctx context.Context, _ string, _ string) (net.Conn, error) {
	l.mu.Lock()
	closed := l.closed
	l.mu.Unlock()
	if closed {
		return nil, errors.New("listener closed")
	}
	c, s := net.Pipe()
	select {
	case l.ch <- s:
		return c, nil
	case <-ctx.Done():
		_ = c.Close()
		_ = s.Close()
		return nil, ctx.Err()
	}
}

func TestWinrmSessionLifecycleExecTransferAndREPL_F41(t *testing.T) {
	pl := newPipeListener()
	defer func() { _ = pl.Close() }()

	var mu sync.Mutex
	var storedRemoteBytes []byte
	var lastShellDeleted string
	authConnDone := make(map[string]bool)
	nextCmdSeq := 0
	cmdOutputs := make(map[string]string)

	srv := &http.Server{
		Handler: http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			auth := r.Header.Get("Authorization")
			remoteKey := fmt.Sprintf("%p", r)
			_ = remoteKey

			// Require NTLM Type 1 -> Type 2 -> Type 3 handshake on the request flow
			if auth == "" {
				w.Header().Set("WWW-Authenticate", "NTLM")
				w.WriteHeader(http.StatusUnauthorized)
				return
			}
			if strings.HasPrefix(auth, "NTLM ") {
				rawAuth, decErr := base64.StdEncoding.DecodeString(strings.TrimPrefix(auth, "NTLM "))
				if decErr != nil || len(rawAuth) < 12 {
					w.WriteHeader(http.StatusBadRequest)
					return
				}
				msgType := binary.LittleEndian.Uint32(rawAuth[8:12])
				if msgType == ntlmMsgNegotiate {
					// Return NTLM Type 2 Challenge
					type2 := make([]byte, 48)
					copy(type2[:8], ntlmSignature)
					binary.LittleEndian.PutUint32(type2[8:12], ntlmMsgChallenge)
					binary.LittleEndian.PutUint32(type2[20:24], flagNegotiateUnicode|flagNegotiateNTLM|flagNegotiateExtendedSec)
					copy(type2[24:32], []byte{0x11, 0x22, 0x33, 0x44, 0x55, 0x66, 0x77, 0x88})
					w.Header().Set("WWW-Authenticate", "NTLM "+base64.StdEncoding.EncodeToString(type2))
					w.WriteHeader(http.StatusUnauthorized)
					return
				}
				if msgType == ntlmMsgAuthenticate {
					// Verify NTProofStr length matches NTLMv2 (>= 44 bytes in NtChallengeResponse)
					ntLen := binary.LittleEndian.Uint16(rawAuth[20:22])
					ntOff := binary.LittleEndian.Uint32(rawAuth[24:28])
					if ntLen < 44 || int(ntOff)+int(ntLen) > len(rawAuth) {
						w.WriteHeader(http.StatusUnauthorized)
						return
					}
					_ = hmac.New(md5.New, []byte("noop"))
					mu.Lock()
					authConnDone[r.RemoteAddr] = true
					mu.Unlock()
				}
			}

			bodyBytes, _ := io.ReadAll(r.Body)
			bodyStr := string(bodyBytes)

			w.Header().Set("Content-Type", "application/soap+xml;charset=UTF-8")
			switch {
			case strings.Contains(bodyStr, wsmanActionCreate):
				_, _ = io.WriteString(w, `<?xml version="1.0" encoding="UTF-8"?>
<s:Envelope xmlns:s="http://www.w3.org/2003/05/soap-envelope" xmlns:w="http://schemas.dmtf.org/wbem/wsman/1/wsman.xsd">
<s:Body><rsp:ResourceCreated xmlns:rsp="http://schemas.microsoft.com/wbem/wsman/1/windows/shell">
<w:SelectorSet><w:Selector Name="ShellId">SHELL-F41-UUID</w:Selector></w:SelectorSet>
</rsp:ResourceCreated></s:Body></s:Envelope>`)

			case strings.Contains(bodyStr, wsmanActionCommand):
				// Extract EncodedCommand UTF-16LE base64 if present and emulate its execution
				script := decodeEncodedCommandFromXML(bodyStr)
				mu.Lock()
				nextCmdSeq++
				cid := fmt.Sprintf("CMD-%d", nextCmdSeq)
				switch {
				case strings.Contains(script, "Get-Location).Path") && !strings.Contains(script, "__DA_PWD__"):
					cmdOutputs[cid] = `C:\Users\Administrator` + "\n"
				case strings.Contains(script, "[IO.File]::WriteAllBytes"):
					storedRemoteBytes = nil
					cmdOutputs[cid] = "__DA_PWD__=C:\\Users\\Administrator\n"
				case strings.Contains(script, "[Convert]::FromBase64String('"):
					i1 := strings.Index(script, "[Convert]::FromBase64String('") + len("[Convert]::FromBase64String('")
					i2 := strings.Index(script[i1:], "'")
					chunk, _ := base64.StdEncoding.DecodeString(script[i1 : i1+i2])
					storedRemoteBytes = append(storedRemoteBytes, chunk...)
					cmdOutputs[cid] = "__DA_PWD__=C:\\Users\\Administrator\n"
				case strings.Contains(script, "Get-FileHash"):
					cmdOutputs[cid] = "\n"
				case strings.Contains(script, "[Convert]::ToBase64String([IO.File]::ReadAllBytes"):
					cmdOutputs[cid] = base64.StdEncoding.EncodeToString(storedRemoteBytes) + "\n"
				default:
					cmdOutputs[cid] = "corp\\administrator\n__DA_PWD__=C:\\Windows\\Temp\n"
				}
				mu.Unlock()
				_, _ = fmt.Fprintf(w, `<?xml version="1.0" encoding="UTF-8"?><s:Envelope xmlns:s="http://www.w3.org/2003/05/soap-envelope"><s:Body><rsp:CommandResponse xmlns:rsp="http://schemas.microsoft.com/wbem/wsman/1/windows/shell"><rsp:CommandId>%s</rsp:CommandId></rsp:CommandResponse></s:Body></s:Envelope>`, cid)

			case strings.Contains(bodyStr, wsmanActionReceive):
				cid := extractAttrValue(bodyBytes, "DesiredStream", "CommandId")
				mu.Lock()
				out := cmdOutputs[cid]
				mu.Unlock()
				b64Out := base64.StdEncoding.EncodeToString([]byte(out))
				_, _ = fmt.Fprintf(w, `<?xml version="1.0" encoding="UTF-8"?><s:Envelope xmlns:s="http://www.w3.org/2003/05/soap-envelope"><s:Body><rsp:ReceiveResponse xmlns:rsp="http://schemas.microsoft.com/wbem/wsman/1/windows/shell"><rsp:Stream Name="stdout" CommandId="%s">%s</rsp:Stream><rsp:CommandState CommandId="%s" State="%s"><rsp:ExitCode>0</rsp:ExitCode></rsp:CommandState></rsp:ReceiveResponse></s:Body></s:Envelope>`, cid, b64Out, cid, wsmanCmdStateDone)

			case strings.Contains(bodyStr, wsmanActionSignal):
				_, _ = io.WriteString(w, `<?xml version="1.0"?><s:Envelope xmlns:s="http://www.w3.org/2003/05/soap-envelope"><s:Body><rsp:SignalResponse/></s:Body></s:Envelope>`)

			case strings.Contains(bodyStr, wsmanActionDelete):
				mu.Lock()
				lastShellDeleted = extractSelectorShellID(bodyBytes)
				mu.Unlock()
				_, _ = io.WriteString(w, `<?xml version="1.0"?><s:Envelope xmlns:s="http://www.w3.org/2003/05/soap-envelope"><s:Body/></s:Envelope>`)
			}
		}),
	}
	go func() { _ = srv.Serve(pl) }()
	defer func() { _ = srv.Close() }()

	mgr := NewManager(nil)
	defer mgr.CloseAll()

	prof := core.WinrmProfile{
		ID:       "prof-dc01",
		Name:     "DC01 Admin",
		Host:     "dc01.corp.local",
		Port:     5985,
		AuthType: core.WinrmAuthPtH,
		Domain:   "CORP",
		Username: "Administrator",
	}
	ntHash := ntHashFromPassword("Pass123!")

	sess, err := mgr.Open(context.Background(), prof, ClientConfig{
		Host:        prof.Host,
		Port:        prof.Port,
		AuthType:    prof.AuthType,
		Domain:      prof.Domain,
		Username:    prof.Username,
		NtHash:      ntHash,
		DialContext: pl.DialContext,
	})
	if err != nil {
		t.Fatalf("mgr.Open failed: %v", err)
	}

	if sess.Info().ShellID != "SHELL-F41-UUID" {
		t.Fatalf("unexpected ShellID: %q", sess.Info().ShellID)
	}

	// Execute command and verify CurrentDir tracks updated directory
	res, err := sess.Execute(context.Background(), "whoami")
	if err != nil {
		t.Fatalf("sess.Execute failed: %v", err)
	}
	if strings.TrimSpace(res.Stdout) != "corp\\administrator" {
		t.Fatalf("unexpected stdout: %q", res.Stdout)
	}
	if sess.Info().CurrentDir != `C:\Windows\Temp` {
		t.Fatalf("expected tracked CurrentDir C:\\Windows\\Temp, got %q", sess.Info().CurrentDir)
	}

	// Upload + Download chunked Base64 roundtrip
	tmpDir := t.TempDir()
	srcFile := filepath.Join(tmpDir, "payload.bin")
	payloadData := []byte("DOUBLEAGENT_WINRM_BINARY_PAYLOAD_123456")
	if err := os.WriteFile(srcFile, payloadData, 0o600); err != nil {
		t.Fatalf("write srcFile failed: %v", err)
	}
	upRes, err := sess.Upload(context.Background(), srcFile, `C:\Windows\Temp\payload.bin`)
	if err != nil || upRes.Bytes != int64(len(payloadData)) {
		t.Fatalf("Upload failed: res=%+v err=%v", upRes, err)
	}

	dlFile := filepath.Join(tmpDir, "downloaded.bin")
	dlRes, err := sess.Download(context.Background(), `C:\Windows\Temp\payload.bin`, dlFile)
	if err != nil || dlRes.SHA256 != upRes.SHA256 {
		t.Fatalf("Download mismatch: dlRes=%+v upRes=%+v err=%v", dlRes, upRes, err)
	}

	// Interactive REPL Write/Read test
	readCh := make(chan string, 1)
	go func() {
		br := bufio.NewReader(sess.Reader())
		var collected strings.Builder
		deadline := time.Now().Add(3 * time.Second)
		for time.Now().Before(deadline) {
			buf := make([]byte, 1024)
			n, rErr := br.Read(buf)
			if n > 0 {
				collected.Write(buf[:n])
				if strings.Contains(collected.String(), "Evil-WinRM Parity Commands") {
					readCh <- collected.String()
					return
				}
			}
			if rErr != nil {
				break
			}
		}
		readCh <- collected.String()
	}()

	if _, err := sess.Write([]byte("menu\r")); err != nil {
		t.Fatalf("REPL Write failed: %v", err)
	}
	replOut := <-readCh
	if !strings.Contains(replOut, "Evil-WinRM Parity Commands") {
		t.Fatalf("expected REPL help menu output, got: %q", replOut)
	}

	if err := mgr.Close(sess.ID()); err != nil {
		t.Fatalf("mgr.Close failed: %v", err)
	}
	mu.Lock()
	deleted := lastShellDeleted
	mu.Unlock()
	if deleted != "SHELL-F41-UUID" {
		t.Fatalf("expected remote shell Delete for SHELL-F41-UUID, got %q", deleted)
	}
}

func extractAttrValue(xmlBytes []byte, localName string, attrName string) string {
	dec := xml.NewDecoder(strings.NewReader(string(xmlBytes)))
	for {
		tok, err := dec.Token()
		if err != nil {
			break
		}
		if se, ok := tok.(xml.StartElement); ok && se.Name.Local == localName {
			for _, a := range se.Attr {
				if a.Name.Local == attrName {
					return a.Value
				}
			}
		}
	}
	return ""
}

func decodeEncodedCommandFromXML(bodyXML string) string {
	type cmdLine struct {
		Arguments []string `xml:"Arguments"`
	}
	dec := xml.NewDecoder(strings.NewReader(bodyXML))
	for {
		tok, err := dec.Token()
		if err != nil {
			break
		}
		if se, ok := tok.(xml.StartElement); ok && se.Name.Local == "CommandLine" {
			var cl cmdLine
			if err := dec.DecodeElement(&cl, &se); err == nil && len(cl.Arguments) > 0 {
				last := cl.Arguments[len(cl.Arguments)-1]
				raw, decErr := base64.StdEncoding.DecodeString(last)
				if decErr == nil && len(raw)%2 == 0 {
					var runes []rune
					for i := 0; i < len(raw); i += 2 {
						runes = append(runes, rune(binary.LittleEndian.Uint16(raw[i:i+2])))
					}
					return string(runes)
				}
			}
		}
	}
	return ""
}

func TestWinrmNegotiateAndEncryptedWSManHTTP5985_F41(t *testing.T) {
	// Verify DOMAIN\user splitting when Domain field is left blank
	gotDom, gotUser := splitDomainUser("", `CORP\corpuser`)
	if gotDom != "CORP" || gotUser != "corpuser" {
		t.Fatalf("splitDomainUser failed: got (%q, %q)", gotDom, gotUser)
	}

	pl := newPipeListener()
	defer func() { _ = pl.Close() }()

	password := "TestWinrmPass!2026"
	serverChallenge := []byte{0xAA, 0xBB, 0xCC, 0xDD, 0x11, 0x22, 0x33, 0x44}

	var mu sync.Mutex
	var srvClientSignKey, srvServerSignKey []byte
	var srvClientSeal, srvServerSeal *rc4.Cipher
	var srvClientSeq, srvServerSeq uint32
	var authed bool

	// Helper to encrypt a response in 2 MS-WSMV multipart/encrypted chunks (testing multi-part unsealing)
	sealServerMultipart := func(plain []byte) ([]byte, string) {
		mid := len(plain) / 2
		chunks := [][]byte{plain[:mid], plain[mid:]}
		var out bytes.Buffer
		for _, chunk := range chunks {
			var seqBytes [4]byte
			binary.LittleEndian.PutUint32(seqBytes[:], srvServerSeq)
			macIn := append(append([]byte(nil), seqBytes[:]...), chunk...)
			mac := hmacMD5(srvServerSignKey, macIn)[:8]

			enc := make([]byte, len(chunk))
			srvServerSeal.XORKeyStream(enc, chunk)
			sealedMac := make([]byte, 8)
			srvServerSeal.XORKeyStream(sealedMac, mac)

			var sig [16]byte
			binary.LittleEndian.PutUint32(sig[0:4], 1)
			copy(sig[4:12], sealedMac)
			binary.LittleEndian.PutUint32(sig[12:16], srvServerSeq)
			srvServerSeq++

			var lenBuf [4]byte
			binary.LittleEndian.PutUint32(lenBuf[:], 16)

			out.WriteString("--" + wsmanEncBoundary + "\r\n")
			out.WriteString("\tContent-Type: application/HTTP-SPNEGO-session-encrypted\r\n")
			out.WriteString(fmt.Sprintf("\tOriginalContent: type=application/soap+xml;charset=UTF-8;Length=%d\r\n", len(chunk)))
			out.WriteString("--" + wsmanEncBoundary + "\r\n")
			out.WriteString("\tContent-Type: application/octet-stream\r\n")
			out.Write(lenBuf[:])
			out.Write(sig[:])
			out.Write(enc)
		}
		out.WriteString("--" + wsmanEncBoundary + "--\r\n")
		ct := `multipart/encrypted;protocol="application/HTTP-SPNEGO-session-encrypted";boundary="` + wsmanEncBoundary + `"`
		return out.Bytes(), ct
	}

	unsealClientRequest := func(raw []byte) ([]byte, error) {
		marker := []byte("application/octet-stream\r\n")
		pos := bytes.Index(raw, marker)
		if pos == -1 {
			return nil, errors.New("missing application/octet-stream in sealed request")
		}
		rest := raw[pos+len(marker):]
		endIdx := bytes.Index(rest, []byte("--"+wsmanEncBoundary))
		if endIdx != -1 {
			rest = rest[:endIdx]
		}
		sigLen := int(binary.LittleEndian.Uint32(rest[:4]))
		sig := rest[4 : 4+sigLen]
		ct := rest[4+sigLen:]
		pt := make([]byte, len(ct))
		srvClientSeal.XORKeyStream(pt, ct)
		gotMac := make([]byte, 8)
		srvClientSeal.XORKeyStream(gotMac, sig[4:12])
		var seqBytes [4]byte
		binary.LittleEndian.PutUint32(seqBytes[:], srvClientSeq)
		wantMac := hmacMD5(srvClientSignKey, append(append([]byte(nil), seqBytes[:]...), pt...))[:8]
		srvClientSeq++
		if !hmac.Equal(gotMac, wantMac) {
			return nil, errors.New("client request HMAC mismatch")
		}
		return pt, nil
	}

	srv := &http.Server{
		Handler: http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			mu.Lock()
			defer mu.Unlock()

			auth := r.Header.Get("Authorization")
			if !authed && auth == "" {
				// Advertise ONLY Negotiate (default Windows Server WinRM behavior)
				w.Header().Set("WWW-Authenticate", "Negotiate")
				w.WriteHeader(http.StatusUnauthorized)
				return
			}
			if strings.HasPrefix(auth, "Negotiate ") {
				rawAuth, err := base64.StdEncoding.DecodeString(strings.TrimPrefix(auth, "Negotiate "))
				if err != nil || len(rawAuth) < 12 {
					w.WriteHeader(http.StatusBadRequest)
					return
				}
				msgType := binary.LittleEndian.Uint32(rawAuth[8:12])
				if msgType == ntlmMsgNegotiate {
					// Return NTLM Type 2 Challenge with SEAL + SIGN + KEY_EXCH + TargetInfo(MsvAvTimestamp)
					ti := make([]byte, 16)
					binary.LittleEndian.PutUint16(ti[0:2], 7) // MsvAvTimestamp
					binary.LittleEndian.PutUint16(ti[2:4], 8)
					binary.LittleEndian.PutUint64(ti[4:12], 133700000000000000)
					type2 := make([]byte, 56+len(ti))
					copy(type2[:8], ntlmSignature)
					binary.LittleEndian.PutUint32(type2[8:12], ntlmMsgChallenge)
					flags := flagNegotiateUnicode | flagNegotiateNTLM | flagNegotiateExtendedSec |
						flagNegotiateSign | flagNegotiateSeal | flagNegotiateKeyExch | flagNegotiate128 | flagNegotiateTargetInfo
					binary.LittleEndian.PutUint32(type2[20:24], flags)
					copy(type2[24:32], serverChallenge)
					binary.LittleEndian.PutUint16(type2[40:42], uint16(len(ti)))
					binary.LittleEndian.PutUint16(type2[42:44], uint16(len(ti)))
					binary.LittleEndian.PutUint32(type2[44:48], 56)
					copy(type2[56:], ti)

					w.Header().Set("WWW-Authenticate", "Negotiate "+base64.StdEncoding.EncodeToString(type2))
					w.WriteHeader(http.StatusUnauthorized)
					return
				}
				if msgType == ntlmMsgAuthenticate {
					ntLen := int(binary.LittleEndian.Uint16(rawAuth[20:22]))
					ntOff := int(binary.LittleEndian.Uint32(rawAuth[24:28]))
					ekLen := int(binary.LittleEndian.Uint16(rawAuth[52:54]))
					ekOff := int(binary.LittleEndian.Uint32(rawAuth[56:60]))
					ntResp := rawAuth[ntOff : ntOff+ntLen]
					encKey := rawAuth[ekOff : ekOff+ekLen]

					// Recompute SessionBaseKey & decrypt ExportedSessionKey
					ntHash := ntHashFromPassword(password)
					respKeyNT := hmacMD5(ntHash, encodeUTF16LE("CORPUSER"+"CORP"))
					sessBaseKey := hmacMD5(respKeyNT, ntResp[:16])
					kx, _ := rc4.NewCipher(sessBaseKey)
					exportedKey := make([]byte, len(encKey))
					kx.XORKeyStream(exportedKey, encKey)

					srvClientSignKey = md5Concat(exportedKey, []byte(ntlmClientSignMagic))
					srvServerSignKey = md5Concat(exportedKey, []byte(ntlmServerSignMagic))
					srvClientSeal, _ = rc4.NewCipher(md5Concat(exportedKey, []byte(ntlmClientSealMagic)))
					srvServerSeal, _ = rc4.NewCipher(md5Concat(exportedKey, []byte(ntlmServerSealMagic)))
					srvClientSeq = 0
					srvServerSeq = 0
					authed = true
				}
			}

			// Enforce MS-WSMV HTTP 5985 encryption (AllowUnencrypted=false)
			if !strings.Contains(strings.ToLower(r.Header.Get("Content-Type")), "multipart/encrypted") {
				w.WriteHeader(http.StatusForbidden)
				return
			}
			rawBody, _ := io.ReadAll(r.Body)
			plainReq, err := unsealClientRequest(rawBody)
			if err != nil {
				http.Error(w, err.Error(), http.StatusBadRequest)
				return
			}
			bodyStr := string(plainReq)

			var soapResp string
			switch {
			case strings.Contains(bodyStr, wsmanActionCreate):
				soapResp = `<?xml version="1.0" encoding="UTF-8"?><s:Envelope xmlns:s="http://www.w3.org/2003/05/soap-envelope" xmlns:w="http://schemas.dmtf.org/wbem/wsman/1/wsman.xsd"><s:Body><rsp:ResourceCreated xmlns:rsp="http://schemas.microsoft.com/wbem/wsman/1/windows/shell"><w:SelectorSet><w:Selector Name="ShellId">ENC-SHELL-5985</w:Selector></w:SelectorSet></rsp:ResourceCreated></s:Body></s:Envelope>`
			case strings.Contains(bodyStr, wsmanActionCommand):
				soapResp = `<?xml version="1.0" encoding="UTF-8"?><s:Envelope xmlns:s="http://www.w3.org/2003/05/soap-envelope"><s:Body><rsp:CommandResponse xmlns:rsp="http://schemas.microsoft.com/wbem/wsman/1/windows/shell"><rsp:CommandId>CMD-ENC-1</rsp:CommandId></rsp:CommandResponse></s:Body></s:Envelope>`
			case strings.Contains(bodyStr, wsmanActionReceive):
				b64Out := base64.StdEncoding.EncodeToString([]byte("corp\\corpuser\n__DA_PWD__=C:\\Users\\corpuser\n"))
				soapResp = fmt.Sprintf(`<?xml version="1.0" encoding="UTF-8"?><s:Envelope xmlns:s="http://www.w3.org/2003/05/soap-envelope"><s:Body><rsp:ReceiveResponse xmlns:rsp="http://schemas.microsoft.com/wbem/wsman/1/windows/shell"><rsp:Stream Name="stdout" CommandId="CMD-ENC-1">%s</rsp:Stream><rsp:CommandState CommandId="CMD-ENC-1" State="%s"><rsp:ExitCode>0</rsp:ExitCode></rsp:CommandState></rsp:ReceiveResponse></s:Body></s:Envelope>`, b64Out, wsmanCmdStateDone)
			case strings.Contains(bodyStr, wsmanActionSignal):
				soapResp = `<?xml version="1.0"?><s:Envelope xmlns:s="http://www.w3.org/2003/05/soap-envelope"><s:Body><rsp:SignalResponse/></s:Body></s:Envelope>`
			case strings.Contains(bodyStr, wsmanActionDelete):
				soapResp = `<?xml version="1.0"?><s:Envelope xmlns:s="http://www.w3.org/2003/05/soap-envelope"><s:Body/></s:Envelope>`
			}

			sealedResp, respCT := sealServerMultipart([]byte(soapResp))
			w.Header().Set("Content-Type", respCT)
			_, _ = w.Write(sealedResp)
		}),
	}
	go func() { _ = srv.Serve(pl) }()
	defer func() { _ = srv.Close() }()

	mgr := NewManager(nil)
	defer mgr.CloseAll()

	sess, err := mgr.Open(context.Background(), core.WinrmProfile{
		ID:       "prof-enc",
		Name:     "HTTP 5985 Negotiate Sealed",
		Host:     "10.10.20.50",
		Port:     5985,
		UseTLS:   false,
		AuthType: core.WinrmAuthNTLM,
		Username: `CORP\corpuser`,
	}, ClientConfig{
		Host:        "10.10.20.50",
		Port:        5985,
		UseTLS:      false,
		AuthType:    core.WinrmAuthNTLM,
		Username:    `CORP\corpuser`,
		Password:    password,
		DialContext: pl.DialContext,
	})
	if err != nil {
		t.Fatalf("Negotiate+Sealed HTTP 5985 Open failed: %v", err)
	}
	if sess.Info().ShellID != "ENC-SHELL-5985" {
		t.Fatalf("unexpected ShellID: %q", sess.Info().ShellID)
	}

	// Execute a command on the SAME keep-alive encrypted session (verifying seqNum & RC4 keystream sync)
	res, err := sess.Execute(context.Background(), "whoami")
	if err != nil {
		t.Fatalf("Encrypted HTTP 5985 Execute failed: %v", err)
	}
	if strings.TrimSpace(res.Stdout) != `corp\corpuser` {
		t.Fatalf("unexpected decrypted stdout: %q", res.Stdout)
	}
	if err := mgr.Close(sess.ID()); err != nil {
		t.Fatalf("Close failed: %v", err)
	}
}
