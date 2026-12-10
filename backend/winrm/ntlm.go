package winrm

import (
	"bytes"
	"crypto/hmac"
	"crypto/md5"
	"crypto/rand"
	"crypto/rc4" //nolint:gosec // Required by MS-NLMP / MS-WSMV HTTP-SPNEGO-session-encrypted specification
	"encoding/base64"
	"encoding/binary"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strconv"
	"strings"
	"sync"
	"time"
	"unicode/utf16"

	"golang.org/x/crypto/md4" //nolint:staticcheck // Required by MS-NLMP (NTLMv2) specification
)

const (
	ntlmSignature = "NTLMSSP\x00"

	ntlmMsgNegotiate    uint32 = 1
	ntlmMsgChallenge    uint32 = 2
	ntlmMsgAuthenticate uint32 = 3

	flagNegotiateUnicode     uint32 = 0x00000001
	flagNegotiateOEM         uint32 = 0x00000002
	flagRequestTarget        uint32 = 0x00000004
	flagNegotiateSign        uint32 = 0x00000010
	flagNegotiateSeal        uint32 = 0x00000020
	flagNegotiateNTLM        uint32 = 0x00000200
	flagNegotiateAlwaysSign  uint32 = 0x00008000
	flagNegotiateExtendedSec uint32 = 0x00080000
	flagNegotiateTargetInfo  uint32 = 0x00800000
	flagNegotiateVersion     uint32 = 0x02000000
	flagNegotiate128         uint32 = 0x20000000
	flagNegotiateKeyExch     uint32 = 0x40000000
	flagNegotiate56          uint32 = 0x80000000

	ntlmClientSignMagic = "session key to client-to-server signing key magic constant\x00"
	ntlmServerSignMagic = "session key to server-to-client signing key magic constant\x00"
	ntlmClientSealMagic = "session key to client-to-server sealing key magic constant\x00"
	ntlmServerSealMagic = "session key to server-to-client sealing key magic constant\x00"

	wsmanEncBoundary = "Encrypted Boundary"
)

func encodeUTF16LE(s string) []byte {
	u := utf16.Encode([]rune(s))
	buf := make([]byte, len(u)*2)
	for i, c := range u {
		binary.LittleEndian.PutUint16(buf[i*2:], c)
	}
	return buf
}

// ntHashFromPassword computes the 16-byte MD4(UTF16LE(password)) NT hash.
func ntHashFromPassword(password string) []byte {
	h := md4.New()
	_, _ = h.Write(encodeUTF16LE(password))
	return h.Sum(nil)
}

func hmacMD5(key, data []byte) []byte {
	m := hmac.New(md5.New, key)
	_, _ = m.Write(data)
	return m.Sum(nil)
}

func md5Concat(a, b []byte) []byte {
	h := md5.New()
	_, _ = h.Write(a)
	_, _ = h.Write(b)
	return h.Sum(nil)
}

// buildNtlmNegotiateMessage constructs an MS-NLMP Type 1 NEGOTIATE_MESSAGE.
func buildNtlmNegotiateMessage() []byte {
	return buildNtlmNegotiateMessageWithSeal(false)
}

func buildNtlmNegotiateMessageWithSeal(requestSeal bool) []byte {
	flags := flagNegotiateUnicode |
		flagNegotiateOEM |
		flagRequestTarget |
		flagNegotiateNTLM |
		flagNegotiateAlwaysSign |
		flagNegotiateExtendedSec |
		flagNegotiate128 |
		flagNegotiate56
	if requestSeal {
		flags |= flagNegotiateSign | flagNegotiateSeal | flagNegotiateKeyExch
	}

	buf := make([]byte, 32)
	copy(buf[:8], ntlmSignature)
	binary.LittleEndian.PutUint32(buf[8:12], ntlmMsgNegotiate)
	binary.LittleEndian.PutUint32(buf[12:16], flags)
	// Empty DomainNameFields (16..24) and WorkstationFields (24..32)
	return buf
}

type ntlmChallenge struct {
	ServerChallenge [8]byte
	Flags           uint32
	TargetInfo      []byte
}

// parseNtlmChallenge decodes an MS-NLMP Type 2 CHALLENGE_MESSAGE (also unwrapping
// an outer SPNEGO token if the server embedded NTLMSSP inside Negotiate ASN.1).
func parseNtlmChallenge(raw []byte) (*ntlmChallenge, error) {
	if idx := bytes.Index(raw, []byte(ntlmSignature)); idx > 0 {
		raw = raw[idx:]
	}
	if len(raw) < 32 {
		return nil, fmt.Errorf("NTLM Type 2 challenge too short (%d bytes)", len(raw))
	}
	if string(raw[:8]) != ntlmSignature {
		return nil, errors.New("invalid NTLMSSP Type 2 signature")
	}
	msgType := binary.LittleEndian.Uint32(raw[8:12])
	if msgType != ntlmMsgChallenge {
		return nil, fmt.Errorf("expected NTLM Type 2 challenge, got type %d", msgType)
	}

	flags := binary.LittleEndian.Uint32(raw[20:24])
	var ch ntlmChallenge
	ch.Flags = flags
	copy(ch.ServerChallenge[:], raw[24:32])

	if (flags&flagNegotiateTargetInfo) != 0 && len(raw) >= 48 {
		tiLen := int(binary.LittleEndian.Uint16(raw[40:42]))
		tiOff := int(binary.LittleEndian.Uint32(raw[44:48]))
		if tiLen > 0 && tiOff >= 48 && tiOff+tiLen <= len(raw) {
			ch.TargetInfo = append([]byte(nil), raw[tiOff:tiOff+tiLen]...)
		}
	}
	return &ch, nil
}

// ntlmSession holds the negotiated MS-NLMP NTLM2 signing/sealing state for an authenticated
// HTTP keep-alive connection (required for HTTP 5985 WinRM when AllowUnencrypted=false).
type ntlmSession struct {
	scheme        string
	sealed        bool
	keyExch       bool
	clientSignKey []byte
	serverSignKey []byte
	clientSeal    *rc4.Cipher
	serverSeal    *rc4.Cipher
	clientSeq     uint32
	serverSeq     uint32
}

func newNtlmSession(scheme string, exportedSessionKey []byte, keyExch bool) (*ntlmSession, error) {
	cSign := md5Concat(exportedSessionKey, []byte(ntlmClientSignMagic))
	sSign := md5Concat(exportedSessionKey, []byte(ntlmServerSignMagic))
	cSealKey := md5Concat(exportedSessionKey, []byte(ntlmClientSealMagic))
	sSealKey := md5Concat(exportedSessionKey, []byte(ntlmServerSealMagic))

	cSeal, err := rc4.NewCipher(cSealKey)
	if err != nil {
		return nil, err
	}
	sSeal, err := rc4.NewCipher(sSealKey)
	if err != nil {
		return nil, err
	}
	return &ntlmSession{
		scheme:        scheme,
		sealed:        true,
		keyExch:       keyExch,
		clientSignKey: cSign,
		serverSignKey: sSign,
		clientSeal:    cSeal,
		serverSeal:    sSeal,
	}, nil
}

// sealWSManBody encrypts a SOAP XML payload into an MS-WSMV multipart/encrypted body
// using MS-NLMP §3.4.3 NTLM2 message sealing.
func (s *ntlmSession) sealWSManBody(plain []byte) ([]byte, string) {
	var seqBytes [4]byte
	binary.LittleEndian.PutUint32(seqBytes[:], s.clientSeq)

	// Step 1: HMAC-MD5(ClientSigningKey, LE32(SeqNum) || Plaintext)[:8]
	macInput := make([]byte, 4+len(plain))
	copy(macInput[:4], seqBytes[:])
	copy(macInput[4:], plain)
	checksum := hmacMD5(s.clientSignKey, macInput)[:8]

	// Step 2: Encrypt plaintext with ClientSealingKey RC4 stream
	encrypted := make([]byte, len(plain))
	s.clientSeal.XORKeyStream(encrypted, plain)

	// Step 3: Seal 8-byte checksum with same RC4 stream when KEY_EXCH was negotiated
	if s.keyExch {
		sealedMac := make([]byte, 8)
		s.clientSeal.XORKeyStream(sealedMac, checksum)
		checksum = sealedMac
	}

	// Step 4: 16-byte NTLM2 signature: Version(1) || Checksum(8) || SeqNum(4)
	var sig [16]byte
	binary.LittleEndian.PutUint32(sig[0:4], 1)
	copy(sig[4:12], checksum)
	binary.LittleEndian.PutUint32(sig[12:16], s.clientSeq)
	s.clientSeq++

	var lenPrefix [4]byte
	binary.LittleEndian.PutUint32(lenPrefix[:], uint32(len(sig)))

	var body bytes.Buffer
	body.WriteString("--" + wsmanEncBoundary + "\r\n")
	body.WriteString("\tContent-Type: application/HTTP-SPNEGO-session-encrypted\r\n")
	body.WriteString("\tOriginalContent: type=application/soap+xml;charset=UTF-8;Length=" + strconv.Itoa(len(plain)) + "\r\n")
	body.WriteString("--" + wsmanEncBoundary + "\r\n")
	body.WriteString("\tContent-Type: application/octet-stream\r\n")
	body.Write(lenPrefix[:])
	body.Write(sig[:])
	body.Write(encrypted)
	body.WriteString("--" + wsmanEncBoundary + "--\r\n")

	ct := `multipart/encrypted;protocol="application/HTTP-SPNEGO-session-encrypted";boundary="` + wsmanEncBoundary + `"`
	return body.Bytes(), ct
}

// parseOriginalContentLength extracts Length=<N> from an MS-WSMV OriginalContent header.
func parseOriginalContentLength(part []byte) int {
	lower := strings.ToLower(string(part))
	idx := strings.Index(lower, "length=")
	if idx == -1 {
		return -1
	}
	rest := lower[idx+len("length="):]
	end := 0
	for end < len(rest) && rest[end] >= '0' && rest[end] <= '9' {
		end++
	}
	if end == 0 {
		return -1
	}
	n, err := strconv.Atoi(rest[:end])
	if err != nil || n < 0 {
		return -1
	}
	return n
}

// unsealWSManBody decrypts a single- or multi-part MS-WSMV multipart/encrypted SOAP response.
func (s *ntlmSession) unsealWSManBody(contentType string, raw []byte) ([]byte, error) {
	boundary := wsmanEncBoundary
	lowerCT := strings.ToLower(contentType)
	if idx := strings.Index(lowerCT, "boundary="); idx != -1 {
		b := strings.TrimSpace(contentType[idx+len("boundary="):])
		if semi := strings.Index(b, ";"); semi != -1 {
			b = strings.TrimSpace(b[:semi])
		}
		b = strings.Trim(b, `"`)
		if b != "" {
			boundary = b
		}
	}

	delim := []byte("--" + boundary)
	segments := bytes.Split(raw, delim)
	var out bytes.Buffer
	pendingOrigLen := -1
	decryptedParts := 0

	for _, seg := range segments {
		if len(seg) == 0 || bytes.HasPrefix(seg, []byte("--")) {
			continue
		}
		lowerSeg := bytes.ToLower(seg)
		if bytes.Contains(lowerSeg, []byte("http-spnego-session-encrypted")) {
			pendingOrigLen = parseOriginalContentLength(seg)
			continue
		}
		marker := []byte("application/octet-stream")
		pos := bytes.Index(lowerSeg, marker)
		if pos == -1 {
			continue
		}
		rest := seg[pos+len(marker):]
		// Strip header line terminator (Windows WinRM omits blank line; proxies may add \r\n\r\n).
		if bytes.HasPrefix(rest, []byte("\r\n\r\n")) {
			rest = rest[4:]
		} else if bytes.HasPrefix(rest, []byte("\r\n")) {
			rest = rest[2:]
		} else if bytes.HasPrefix(rest, []byte("\n\n")) {
			rest = rest[2:]
		} else if bytes.HasPrefix(rest, []byte("\n")) {
			rest = rest[1:]
		}

		if len(rest) < 20 {
			return nil, fmt.Errorf("encrypted WinRM payload too short (%d bytes)", len(rest))
		}
		sigLen := int(binary.LittleEndian.Uint32(rest[:4]))
		if sigLen != 16 || 4+sigLen > len(rest) {
			return nil, fmt.Errorf("unexpected WinRM NTLM signature length %d", sigLen)
		}
		sig := rest[4 : 4+sigLen]
		ciphertext := rest[4+sigLen:]
		if pendingOrigLen >= 0 && pendingOrigLen <= len(ciphertext) {
			ciphertext = ciphertext[:pendingOrigLen]
		}
		pendingOrigLen = -1

		plaintext := make([]byte, len(ciphertext))
		s.serverSeal.XORKeyStream(plaintext, ciphertext)

		// Advance server RC4 stream over the 8-byte checksum when KEY_EXCH is enabled so
		// subsequent chunks/responses on the same keep-alive connection stay synchronized.
		gotMac := append([]byte(nil), sig[4:12]...)
		if s.keyExch {
			unsealedMac := make([]byte, 8)
			s.serverSeal.XORKeyStream(unsealedMac, gotMac)
			gotMac = unsealedMac
		}

		var seqBytes [4]byte
		binary.LittleEndian.PutUint32(seqBytes[:], s.serverSeq)
		macInput := make([]byte, 4+len(plaintext))
		copy(macInput[:4], seqBytes[:])
		copy(macInput[4:], plaintext)
		wantMac := hmacMD5(s.serverSignKey, macInput)[:8]
		s.serverSeq++

		if !hmac.Equal(gotMac, wantMac) {
			return nil, errors.New("WinRM encrypted response HMAC verification failed")
		}
		out.Write(plaintext)
		decryptedParts++
	}

	if decryptedParts == 0 {
		return nil, errors.New("encrypted WinRM response missing application/octet-stream part")
	}
	return out.Bytes(), nil
}

// splitDomainUser supports both explicit domain field and DOMAIN\user format in username.
func splitDomainUser(domain, user string) (string, string) {
	d := strings.TrimSpace(domain)
	u := strings.TrimSpace(user)
	if d == "" {
		if idx := strings.Index(u, `\`); idx > 0 {
			d = u[:idx]
			u = u[idx+1:]
		}
	}
	return d, u
}

// extractTargetInfoTimestamp reads MsvAvTimestamp (AvId == 7, AvLen == 8) from NTLM Type 2 TargetInfo.
func extractTargetInfoTimestamp(targetInfo []byte) (uint64, bool) {
	off := 0
	for off+4 <= len(targetInfo) {
		avID := binary.LittleEndian.Uint16(targetInfo[off : off+2])
		avLen := int(binary.LittleEndian.Uint16(targetInfo[off+2 : off+4]))
		off += 4
		if avID == 0 {
			break // MsvAvEOL
		}
		if off+avLen > len(targetInfo) {
			break
		}
		if avID == 7 && avLen == 8 {
			return binary.LittleEndian.Uint64(targetInfo[off : off+8]), true
		}
		off += avLen
	}
	return 0, false
}

// buildNtlmAuthenticate computes an MS-NLMP Type 3 NTLMv2 AUTHENTICATE_MESSAGE.
// Supports both plaintext password and direct 16-byte NT hash (Pass-the-Hash).
func buildNtlmAuthenticate(ch *ntlmChallenge, domain, user, password string, rawNtHash []byte, workstation string) ([]byte, error) {
	msg, _, err := buildNtlmAuthenticateWithSession(ch, domain, user, password, rawNtHash, workstation, "", false)
	return msg, err
}

func buildNtlmAuthenticateWithSession(
	ch *ntlmChallenge,
	domain, user, password string,
	rawNtHash []byte,
	workstation string,
	scheme string,
	requestSeal bool,
) ([]byte, *ntlmSession, error) {
	domain, user = splitDomainUser(domain, user)

	var ntHash []byte
	if len(rawNtHash) == 16 {
		ntHash = rawNtHash
	} else {
		ntHash = ntHashFromPassword(password)
	}

	// ResponseKeyNT = HMAC_MD5(ntHash, UNICODE(UPPER(user) + domain))
	identity := encodeUTF16LE(strings.ToUpper(user) + domain)
	responseKeyNT := hmacMD5(ntHash, identity)

	var clientChallenge [8]byte
	if _, err := rand.Read(clientChallenge[:]); err != nil {
		return nil, nil, err
	}

	// Windows FILETIME: prefer server's MsvAvTimestamp from TargetInfo (avoids DC clock-skew 401s)
	winEpochDiff := uint64(116444736000000000)
	fileTime := uint64(time.Now().UTC().UnixNano()/100) + winEpochDiff
	if srvTS, ok := extractTargetInfoTimestamp(ch.TargetInfo); ok {
		fileTime = srvTS
	}

	targetInfo := ch.TargetInfo
	if len(targetInfo) == 0 {
		// Minimal MsvAvEOL terminator
		targetInfo = []byte{0, 0, 0, 0}
	}

	// NTLMv2 Temp Blob per MS-NLMP 3.3.2
	tempLen := 28 + len(targetInfo)
	temp := make([]byte, tempLen)
	temp[0] = 0x01 // RespType
	temp[1] = 0x01 // HiRespType
	binary.LittleEndian.PutUint64(temp[8:16], fileTime)
	copy(temp[16:24], clientChallenge[:])
	copy(temp[28:], targetInfo)

	// NTProofStr = HMAC_MD5(ResponseKeyNT, ServerChallenge + Temp)
	proofInput := make([]byte, 8+len(temp))
	copy(proofInput[:8], ch.ServerChallenge[:])
	copy(proofInput[8:], temp)
	ntProofStr := hmacMD5(responseKeyNT, proofInput)

	ntChallengeResp := make([]byte, len(ntProofStr)+len(temp))
	copy(ntChallengeResp[:16], ntProofStr)
	copy(ntChallengeResp[16:], temp)

	// LMv2 response (minimal 24 bytes: HMAC(ResponseKeyNT, ServerChallenge + ClientChallenge) + ClientChallenge)
	lmInput := make([]byte, 16)
	copy(lmInput[:8], ch.ServerChallenge[:])
	copy(lmInput[8:], clientChallenge[:])
	lmChallengeResp := append(hmacMD5(responseKeyNT, lmInput), clientChallenge[:]...)

	// Derive NTLMv2 SessionBaseKey & optional ExportedSessionKey for HTTP 5985 SEAL
	sessionBaseKey := hmacMD5(responseKeyNT, ntProofStr)
	var encryptedRandomSessionKey []byte
	var sess *ntlmSession

	authFlags := (ch.Flags & flagNegotiateUnicode) |
		flagNegotiateNTLM |
		flagNegotiateExtendedSec |
		flagNegotiateAlwaysSign |
		flagNegotiate128 |
		flagNegotiate56

	if requestSeal && (ch.Flags&flagNegotiateSeal) != 0 {
		authFlags |= flagNegotiateSign | flagNegotiateSeal
		useKeyExch := (ch.Flags & flagNegotiateKeyExch) != 0
		exportedKey := sessionBaseKey
		if useKeyExch {
			authFlags |= flagNegotiateKeyExch
			exportedKey = make([]byte, 16)
			if _, err := rand.Read(exportedKey); err != nil {
				return nil, nil, err
			}
			kxCipher, err := rc4.NewCipher(sessionBaseKey)
			if err != nil {
				return nil, nil, err
			}
			encryptedRandomSessionKey = make([]byte, 16)
			kxCipher.XORKeyStream(encryptedRandomSessionKey, exportedKey)
		}
		var sErr error
		sess, sErr = newNtlmSession(scheme, exportedKey, useKeyExch)
		if sErr != nil {
			return nil, nil, sErr
		}
	}

	domainBytes := encodeUTF16LE(domain)
	userBytes := encodeUTF16LE(user)
	wsBytes := encodeUTF16LE(workstation)

	headerLen := 64
	var payload bytes.Buffer

	writeSecBuf := func(hdr []byte, hdrOffset int, data []byte) {
		l := uint16(len(data))
		off := uint32(headerLen + payload.Len())
		binary.LittleEndian.PutUint16(hdr[hdrOffset:], l)
		binary.LittleEndian.PutUint16(hdr[hdrOffset+2:], l)
		binary.LittleEndian.PutUint32(hdr[hdrOffset+4:], off)
		payload.Write(data)
	}

	hdr := make([]byte, headerLen)
	copy(hdr[:8], ntlmSignature)
	binary.LittleEndian.PutUint32(hdr[8:12], ntlmMsgAuthenticate)

	writeSecBuf(hdr, 12, lmChallengeResp)
	writeSecBuf(hdr, 20, ntChallengeResp)
	writeSecBuf(hdr, 28, domainBytes)
	writeSecBuf(hdr, 36, userBytes)
	writeSecBuf(hdr, 44, wsBytes)
	writeSecBuf(hdr, 52, encryptedRandomSessionKey)
	binary.LittleEndian.PutUint32(hdr[60:64], authFlags)

	out := make([]byte, headerLen+payload.Len())
	copy(out[:headerLen], hdr)
	copy(out[headerLen:], payload.Bytes())
	return out, sess, nil
}

// ntlmTransport wraps a base http.RoundTripper (requiring keep-alive connection pooling)
// and transparently negotiates 3-step MS-NLMP HTTP authentication (both Negotiate & NTLM)
// plus MS-WSMV HTTP-SPNEGO-session-encrypted message sealing for HTTP 5985.
type ntlmTransport struct {
	mu       sync.Mutex
	base     http.RoundTripper
	domain   string
	username string
	password string
	ntHash   []byte
	useTLS   bool
	session  *ntlmSession
}

func selectWinrmAuthScheme(authHeaders []string) string {
	hasNegotiate := false
	hasNTLM := false
	for _, h := range authHeaders {
		for _, tok := range strings.FieldsFunc(h, func(r rune) bool { return r == ',' || r == ' ' || r == '\t' }) {
			switch strings.ToLower(strings.TrimSpace(tok)) {
			case "negotiate":
				hasNegotiate = true
			case "ntlm":
				hasNTLM = true
			}
		}
	}
	// Windows WinRM defaults to WWW-Authenticate: Negotiate (rejecting plain "Authorization: NTLM").
	if hasNegotiate {
		return "Negotiate"
	}
	if hasNTLM {
		return "NTLM"
	}
	return ""
}

func extractNtlmChallengeToken(authHeaders []string, preferredScheme string) string {
	var fallback string
	for _, h := range authHeaders {
		// Headers may contain comma-separated schemes or a single "<Scheme> <base64>"
		for _, part := range strings.Split(h, ",") {
			fields := strings.Fields(strings.TrimSpace(part))
			if len(fields) < 2 {
				continue
			}
			scheme := fields[0]
			if strings.EqualFold(scheme, preferredScheme) {
				return fields[1]
			}
			if (strings.EqualFold(scheme, "Negotiate") || strings.EqualFold(scheme, "NTLM")) && fallback == "" {
				fallback = fields[1]
			}
		}
	}
	return fallback
}

func (t *ntlmTransport) RoundTrip(req *http.Request) (*http.Response, error) {
	t.mu.Lock()
	defer t.mu.Unlock()

	var bodyBytes []byte
	if req.Body != nil {
		var err error
		bodyBytes, err = io.ReadAll(req.Body)
		_ = req.Body.Close()
		if err != nil {
			return nil, err
		}
	}

	buildRequest := func(payload []byte, contentTypeOverride string, authHeader string) *http.Request {
		r := req.Clone(req.Context())
		if contentTypeOverride != "" {
			r.Header.Set("Content-Type", contentTypeOverride)
		}
		if authHeader != "" {
			r.Header.Set("Authorization", authHeader)
		} else {
			r.Header.Del("Authorization")
		}
		if len(payload) > 0 {
			r.Body = io.NopCloser(bytes.NewReader(payload))
			r.ContentLength = int64(len(payload))
		} else {
			r.Body = http.NoBody
			r.ContentLength = 0
		}
		return r
	}

	maybeUnsealResponse := func(resp *http.Response, sess *ntlmSession) (*http.Response, error) {
		if resp == nil || sess == nil || !sess.sealed {
			return resp, nil
		}
		ct := resp.Header.Get("Content-Type")
		if !strings.Contains(strings.ToLower(ct), "multipart/encrypted") {
			return resp, nil
		}
		raw, err := io.ReadAll(resp.Body)
		_ = resp.Body.Close()
		if err != nil {
			return nil, err
		}
		plain, err := sess.unsealWSManBody(ct, raw)
		if err != nil {
			return nil, err
		}
		resp.Body = io.NopCloser(bytes.NewReader(plain))
		resp.ContentLength = int64(len(plain))
		resp.Header.Set("Content-Type", "application/soap+xml;charset=UTF-8")
		return resp, nil
	}

	// Fast path: reuse authenticated keep-alive NTLM/Negotiate session (sealing on HTTP 5985).
	if t.session != nil {
		payload := bodyBytes
		ctOverride := ""
		if t.session.sealed && !t.useTLS && len(bodyBytes) > 0 {
			payload, ctOverride = t.session.sealWSManBody(bodyBytes)
		}
		resp, err := t.base.RoundTrip(buildRequest(payload, ctOverride, ""))
		if err != nil {
			t.session = nil
			return nil, err
		}
		if resp.StatusCode != http.StatusUnauthorized {
			return maybeUnsealResponse(resp, t.session)
		}
		// Keep-alive TCP connection rotated/dropped — reset session and re-authenticate cleanly below.
		_, _ = io.Copy(io.Discard, resp.Body)
		_ = resp.Body.Close()
		t.session = nil
	}

	// Step 1: Probe WWW-Authenticate schemes (Negotiate vs NTLM).
	// On HTTP (non-TLS), probe with empty body first so WinRM never rejects plaintext SOAP before auth.
	probeBody := bodyBytes
	if !t.useTLS {
		probeBody = nil
	}
	resp, err := t.base.RoundTrip(buildRequest(probeBody, "", ""))
	if err != nil {
		return nil, err
	}
	if resp.StatusCode != http.StatusUnauthorized {
		if probeBody == nil && len(bodyBytes) > 0 {
			_, _ = io.Copy(io.Discard, resp.Body)
			_ = resp.Body.Close()
			return t.base.RoundTrip(buildRequest(bodyBytes, "", ""))
		}
		return resp, nil
	}

	scheme := selectWinrmAuthScheme(resp.Header.Values("WWW-Authenticate"))
	if scheme == "" {
		return resp, nil
	}
	_, _ = io.Copy(io.Discard, resp.Body)
	_ = resp.Body.Close()

	// Step 2: Send NTLM Type 1 NEGOTIATE_MESSAGE using the server's advertised scheme (Negotiate or NTLM)
	// with an empty body so Windows WinRM returns the Type 2 challenge cleanly.
	wantSeal := !t.useTLS
	negMsg := base64.StdEncoding.EncodeToString(buildNtlmNegotiateMessageWithSeal(wantSeal))
	negResp, err := t.base.RoundTrip(buildRequest(nil, "", scheme+" "+negMsg))
	if err != nil {
		return nil, err
	}
	if negResp.StatusCode != http.StatusUnauthorized {
		return negResp, nil
	}

	challengeB64 := extractNtlmChallengeToken(negResp.Header.Values("WWW-Authenticate"), scheme)
	_, _ = io.Copy(io.Discard, negResp.Body)
	_ = negResp.Body.Close()

	if challengeB64 == "" {
		return nil, fmt.Errorf("server rejected %s Type 1 without returning Type 2 challenge", scheme)
	}
	challengeRaw, err := base64.StdEncoding.DecodeString(challengeB64)
	if err != nil {
		return nil, fmt.Errorf("invalid base64 NTLM challenge: %w", err)
	}
	ch, err := parseNtlmChallenge(challengeRaw)
	if err != nil {
		return nil, err
	}

	// Step 3: Compute NTLMv2 Type 3 Authenticate (and session sealing state if negotiated on HTTP 5985)
	authRaw, sess, err := buildNtlmAuthenticateWithSession(
		ch, t.domain, t.username, t.password, t.ntHash, "DOUBLEAGENT", scheme, wantSeal,
	)
	if err != nil {
		return nil, err
	}

	payload := bodyBytes
	ctOverride := ""
	if sess != nil && sess.sealed && !t.useTLS && len(bodyBytes) > 0 {
		payload, ctOverride = sess.sealWSManBody(bodyBytes)
	}

	finalResp, err := t.base.RoundTrip(buildRequest(payload, ctOverride, scheme+" "+base64.StdEncoding.EncodeToString(authRaw)))
	if err != nil {
		return nil, err
	}
	if finalResp.StatusCode == http.StatusUnauthorized {
		return finalResp, nil
	}
	if sess != nil {
		t.session = sess
	}
	return maybeUnsealResponse(finalResp, sess)
}
