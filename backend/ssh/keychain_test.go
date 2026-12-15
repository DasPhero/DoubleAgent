package ssh

import (
	"bytes"
	"crypto/ed25519"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha1"
	"encoding/base64"
	"encoding/hex"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"

	gossh "golang.org/x/crypto/ssh"
)

func TestM1_3_GenerateAndImportOpenSSHandPuTTYPPK_F04(t *testing.T) {
	// 1. Generate Ed25519 keypair
	edKey, err := GenerateKeyPair("ops-ed25519", "ed25519", "")
	if err != nil {
		t.Fatalf("GenerateKeyPair ed25519: %v", err)
	}
	if edKey.Type != "ed25519" || !strings.HasPrefix(edKey.PublicKey, "ssh-ed25519 ") || !strings.HasPrefix(edKey.Fingerprint, "SHA256:") {
		t.Fatalf("unexpected generated ed25519 key record: %+v", edKey)
	}

	// 2. Generate RSA keypair with passphrase
	rsaKey, err := GenerateKeyPair("ops-rsa", "rsa", "KeyPass!123")
	if err != nil {
		t.Fatalf("GenerateKeyPair rsa: %v", err)
	}
	if rsaKey.Type != "rsa" || !strings.HasPrefix(rsaKey.PublicKey, "ssh-rsa ") || !strings.HasPrefix(rsaKey.Fingerprint, "SHA256:") {
		t.Fatalf("unexpected generated rsa key record: %+v", rsaKey)
	}

	// 3. Re-import OpenSSH PEM key with passphrase
	importedOpenSSH, err := ImportPrivateKey("reimported-rsa", rsaKey.PrivateKey, "KeyPass!123")
	if err != nil {
		t.Fatalf("ImportPrivateKey OpenSSH: %v", err)
	}
	if importedOpenSSH.Fingerprint != rsaKey.Fingerprint {
		t.Fatalf("fingerprint mismatch on OpenSSH import: got %s, want %s", importedOpenSSH.Fingerprint, rsaKey.Fingerprint)
	}

	// 4. Build a valid PuTTY .ppk v2 (ssh-ed25519, Encryption: none) and import it (F-04)
	pubRaw, privRaw, err := ed25519.GenerateKey(rand.Reader)
	if err != nil {
		t.Fatalf("ed25519.GenerateKey: %v", err)
	}
	var pubBuf, privBuf bytes.Buffer
	writeSSHString(&pubBuf, []byte("ssh-ed25519"))
	writeSSHString(&pubBuf, pubRaw)
	writeSSHString(&privBuf, privRaw.Seed())

	macKeyHash := sha1.Sum([]byte("putty-private-key-file-mac-key"))
	macData := buildPPKMacData("ssh-ed25519", "none", "putty-ed25519-test", pubBuf.Bytes(), privBuf.Bytes())
	mac := hmac.New(sha1.New, macKeyHash[:])
	_, _ = mac.Write(macData)
	macHex := hex.EncodeToString(mac.Sum(nil))

	ppkContent := fmt.Sprintf(`PuTTY-User-Key-File-2: ssh-ed25519
Encryption: none
Comment: putty-ed25519-test
Public-Lines: 1
%s
Private-Lines: 1
%s
Private-MAC: %s
`, base64.StdEncoding.EncodeToString(pubBuf.Bytes()), base64.StdEncoding.EncodeToString(privBuf.Bytes()), macHex)

	importedPPK, err := ImportPrivateKey("", ppkContent, "")
	if err != nil {
		t.Fatalf("ImportPrivateKey PuTTY .ppk: %v", err)
	}
	sshPub, err := gossh.NewPublicKey(pubRaw)
	if err != nil {
		t.Fatalf("gossh.NewPublicKey: %v", err)
	}
	wantFP := gossh.FingerprintSHA256(sshPub)
	if importedPPK.Fingerprint != wantFP || importedPPK.Label != "putty-ed25519-test" {
		t.Fatalf("imported .ppk record mismatch: got %+v, want fingerprint %s", importedPPK, wantFP)
	}
}

func TestImportPrivateKey_RejectsPublicKeyAndPassphrase_F04(t *testing.T) {
	edKey, err := GenerateKeyPair("sample-ed25519", "ed25519", "")
	if err != nil {
		t.Fatalf("GenerateKeyPair: %v", err)
	}

	// Pasting a .pub public key should return an explicit, actionable error instead of generic "ssh: no key found"
	_, err = ImportPrivateKey("wrong-pub", edKey.PublicKey, "")
	if err == nil {
		t.Fatal("expected error when importing public key")
	}
	if !strings.Contains(strings.ToLower(err.Error()), "public key") {
		t.Fatalf("expected public key hint in error, got: %v", err)
	}

	// Passphrase-protected key without passphrase should return clear passphrase guidance
	encKey, err := GenerateKeyPair("enc-ed25519", "ed25519", "SuperSecret!99")
	if err != nil {
		t.Fatalf("GenerateKeyPair encrypted: %v", err)
	}
	_, err = ImportPrivateKey("enc-no-pass", encKey.PrivateKey, "")
	if err == nil {
		t.Fatal("expected passphrase error")
	}
	if !strings.Contains(strings.ToLower(err.Error()), "passphrase") {
		t.Fatalf("expected passphrase hint in error, got: %v", err)
	}
}

func TestDiscoverLocalKeyFiles_F04(t *testing.T) {
	tmpDir := t.TempDir()
	plainKey, err := GenerateKeyPair("plain", "ed25519", "")
	if err != nil {
		t.Fatalf("GenerateKeyPair plain: %v", err)
	}
	encKey, err := GenerateKeyPair("enc", "ed25519", "Pass123!")
	if err != nil {
		t.Fatalf("GenerateKeyPair enc: %v", err)
	}

	if err := os.WriteFile(filepath.Join(tmpDir, "id_ed25519"), []byte(plainKey.PrivateKey), 0600); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(tmpDir, "id_ed25519.pub"), []byte(plainKey.PublicKey), 0644); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(tmpDir, "id_enc"), []byte(encKey.PrivateKey), 0600); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(tmpDir, "config"), []byte("Host foo\n  User bar\n"), 0644); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(tmpDir, "known_hosts"), []byte("10.0.0.1 ssh-ed25519 AAAA\n"), 0644); err != nil {
		t.Fatal(err)
	}

	files := DiscoverLocalKeyFiles(tmpDir)
	if len(files) != 2 {
		t.Fatalf("expected 2 discovered private keys, got %d: %+v", len(files), files)
	}
	if files[0].Name != "id_ed25519" || files[0].Format != "openssh" || files[0].Encrypted {
		t.Fatalf("unexpected first discovered key: %+v", files[0])
	}
	if files[1].Name != "id_enc" || files[1].Format != "openssh" || !files[1].Encrypted {
		t.Fatalf("unexpected second discovered key: %+v", files[1])
	}
}
