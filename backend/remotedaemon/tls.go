package remotedaemon

import (
	"context"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"crypto/tls"
	"crypto/x509"
	"crypto/x509/pkix"
	"encoding/hex"
	"encoding/pem"
	"errors"
	"fmt"
	"math/big"
	"net"
	"os"
	"path/filepath"
	"strings"
	"time"

	"doubleagent/backend/core"
)

// FingerprintRequiredPrefix is returned when connecting via Direct TLS without a pinned fingerprint,
// carrying the server's observed SHA-256 fingerprint so the UI can prompt for explicit TOFU confirmation.
const FingerprintRequiredPrefix = "DAEMON_TLS_FINGERPRINT_REQUIRED:"

// GenerateAuthToken generates a 256-bit cryptographically random hex authentication token.
func GenerateAuthToken() (string, error) {
	buf := make([]byte, 32)
	if _, err := rand.Read(buf); err != nil {
		return "", err
	}
	return hex.EncodeToString(buf), nil
}

// ComputeCertFingerprint returns the uppercase colon-separated SHA-256 fingerprint of a DER-encoded X.509 certificate.
func ComputeCertFingerprint(der []byte) string {
	sum := sha256.Sum256(der)
	return core.NormalizeTLSFingerprint(hex.EncodeToString(sum[:]))
}

// LoadOrGenerateTLSConfig loads a persisted ECDSA P-256 certificate/key from certDir (mode 0600),
// or generates a fresh one when missing (or in-memory if certDir is empty). Enforces TLS 1.3.
func LoadOrGenerateTLSConfig(certDir string) (*tls.Config, string, error) {
	var certPEM, keyPEM []byte
	var certPath, keyPath string
	if strings.TrimSpace(certDir) != "" {
		if err := os.MkdirAll(certDir, 0o700); err != nil {
			return nil, "", fmt.Errorf("create cert dir: %w", err)
		}
		certPath = filepath.Join(certDir, "daemon-cert.pem")
		keyPath = filepath.Join(certDir, "daemon-key.pem")
		cBytes, cErr := os.ReadFile(certPath)
		kBytes, kErr := os.ReadFile(keyPath)
		if cErr == nil && kErr == nil && len(cBytes) > 0 && len(kBytes) > 0 {
			if pair, err := tls.X509KeyPair(cBytes, kBytes); err == nil && len(pair.Certificate) > 0 {
				if parsed, pErr := x509.ParseCertificate(pair.Certificate[0]); pErr == nil && time.Now().Before(parsed.NotAfter.Add(-24*time.Hour)) {
					certPEM = cBytes
					keyPEM = kBytes
				}
			}
		}
	}

	if len(certPEM) == 0 || len(keyPEM) == 0 {
		priv, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
		if err != nil {
			return nil, "", fmt.Errorf("generate ecdsa key: %w", err)
		}
		serialLimit := new(big.Int).Lsh(big.NewInt(1), 128)
		serial, err := rand.Int(rand.Reader, serialLimit)
		if err != nil {
			return nil, "", fmt.Errorf("generate cert serial: %w", err)
		}
		hostname, _ := os.Hostname()
		if hostname == "" {
			hostname = "doubleagent-daemon"
		}
		tmpl := &x509.Certificate{
			SerialNumber: serial,
			Subject: pkix.Name{
				CommonName:   hostname,
				Organization: []string{"DoubleAgent Remote Daemon"},
			},
			NotBefore:             time.Now().Add(-5 * time.Minute),
			NotAfter:              time.Now().Add(365 * 24 * time.Hour),
			KeyUsage:              x509.KeyUsageKeyEncipherment | x509.KeyUsageDigitalSignature,
			ExtKeyUsage:           []x509.ExtKeyUsage{x509.ExtKeyUsageServerAuth},
			BasicConstraintsValid: true,
			DNSNames:              []string{hostname, "localhost"},
			IPAddresses:           []net.IP{net.ParseIP("127.0.0.1"), net.ParseIP("::1")},
		}
		der, err := x509.CreateCertificate(rand.Reader, tmpl, tmpl, &priv.PublicKey, priv)
		if err != nil {
			return nil, "", fmt.Errorf("create certificate: %w", err)
		}
		keyDER, err := x509.MarshalECPrivateKey(priv)
		if err != nil {
			return nil, "", fmt.Errorf("marshal private key: %w", err)
		}
		certPEM = pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: der})
		keyPEM = pem.EncodeToMemory(&pem.Block{Type: "EC PRIVATE KEY", Bytes: keyDER})

		if certPath != "" && keyPath != "" {
			_ = os.WriteFile(certPath, certPEM, 0o600)
			_ = os.WriteFile(keyPath, keyPEM, 0o600)
		}
	}

	pair, err := tls.X509KeyPair(certPEM, keyPEM)
	if err != nil {
		return nil, "", fmt.Errorf("load tls keypair: %w", err)
	}
	if len(pair.Certificate) == 0 {
		return nil, "", errors.New("empty certificate chain")
	}
	fp := ComputeCertFingerprint(pair.Certificate[0])
	tlsCfg := &tls.Config{
		Certificates: []tls.Certificate{pair},
		MinVersion:   tls.VersionTLS13,
	}
	return tlsCfg, fp, nil
}

// DialPinnedTLS dials a remote daemon over TLS 1.3 and strictly pins its leaf certificate SHA-256 fingerprint.
// If expectedFingerprint is empty, DialPinnedTLS aborts before sending any token and returns
// FingerprintRequiredPrefix + observedFingerprint so the caller can prompt for explicit trust confirmation.
func DialPinnedTLS(ctx context.Context, addr string, expectedFingerprint string) (*tls.Conn, string, error) {
	if ctx == nil {
		ctx = context.Background()
	}
	addr = strings.TrimSpace(addr)
	if addr == "" {
		return nil, "", errors.New("remote daemon address is required")
	}
	wantFP := ""
	if strings.TrimSpace(expectedFingerprint) != "" {
		wantFP = core.NormalizeTLSFingerprint(expectedFingerprint)
		if wantFP == "" {
			return nil, "", errors.New("invalid TLS SHA-256 fingerprint format (expected 64 hex characters)")
		}
	}

	var observedFP string
	tlsCfg := &tls.Config{
		MinVersion: tls.VersionTLS13,
		// Self-signed daemon certs are authenticated strictly via SHA-256 pin in VerifyPeerCertificate below.
		InsecureSkipVerify: true, //nolint:gosec // strict SHA-256 certificate pinning in VerifyPeerCertificate
		VerifyPeerCertificate: func(rawCerts [][]byte, _ [][]*x509.Certificate) error {
			if len(rawCerts) == 0 {
				return errors.New("remote daemon presented no TLS certificate")
			}
			observedFP = ComputeCertFingerprint(rawCerts[0])
			if wantFP == "" {
				return fmt.Errorf("%s%s", FingerprintRequiredPrefix, observedFP)
			}
			if subtle.ConstantTimeCompare([]byte(observedFP), []byte(wantFP)) != 1 {
				return fmt.Errorf("TLS certificate fingerprint mismatch: expected %s, got %s", wantFP, observedFP)
			}
			return nil
		},
	}

	dialer := &tls.Dialer{
		NetDialer: &net.Dialer{Timeout: 10 * time.Second},
		Config:    tlsCfg,
	}
	conn, err := dialer.DialContext(ctx, "tcp", addr)
	if err != nil {
		return nil, observedFP, err
	}
	tc, ok := conn.(*tls.Conn)
	if !ok {
		_ = conn.Close()
		return nil, observedFP, errors.New("unexpected non-TLS connection")
	}
	return tc, observedFP, nil
}
