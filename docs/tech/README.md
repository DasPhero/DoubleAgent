# DoubleAgent — Technical Documentation

## Architecture Overview

DoubleAgent is structured as a Wails v2 application (see [ADR-0008](../adr/ADR-0008-wails-stack.md)):

1. **Entrypoint (`main.go`, `app.go`)**:
   - Embeds `frontend/dist` into the compiled Go binary.
   - Exposes a minimal, explicitly typed `App` struct to the frontend via Wails bindings.
2. **Core Boundary (`backend/core/`)**:
   - Defines pure domain models and the three core boundary interfaces:
     - `SshTransport` (see [ADR-0006](../adr/ADR-0006-ssh-transport.md) & [Spike S2](../spikes/S2-ssh-transport.md))
     - `TerminalEngine`
     - `SecretStore` (see [ADR-0007](../adr/ADR-0007-vault-crypto.md) & [Spike S3](../spikes/S3-vault-crypto.md))
   - Imports **zero** external SSH, PTY, or cryptography packages (enforced by `TestM0_0_CoreBoundaryNoForbiddenImports`).
3. **SSH Transport (`backend/ssh/`)**:
   - `Transport` implements `core.SshTransport` using `golang.org/x/crypto/ssh`.
   - `KnownHostsStore` enforces `F-06` (`SHA256` fingerprint TOFU via `KnownHostDecisionFunc` and hard block via `core.ErrHostKeyMismatch` when a known key changes).
   - Opens interactive `xterm-256color` PTY shells (`OpenShell`) and dynamic window resizing (`ResizeShell`).
4. **Encrypted Vault (`backend/vault/`)**:
   - `Store` implements `core.SecretStore` using `golang.org/x/crypto/argon2` (`IDKey`) and `golang.org/x/crypto/chacha20poly1305` (`NewX`).
   - Binds the versioned KDF header as AAD, writes atomically via `.tmp` + `Sync` + `Rename`, rotates `.bak.1`..`.bak.N` backups, and zeroes the master key in memory upon `Lock()` or inactivity auto-lock (`F-03`).
5. **Frontend (`frontend/`)**:
   - React 18 + TypeScript (`strict: true`) + Vite + Vitest + `xterm.js` (`@xterm/xterm`, `@xterm/addon-fit`, `@xterm/addon-search`, `@xterm/addon-unicode11`, `@xterm/addon-webgl`).
   - [`TerminalView.tsx`](../../frontend/src/components/TerminalView.tsx) renders terminal output strictly via `term.write()`, never `innerHTML`.

## Bound-Method Surface & Events (`app.go`)

### Bound Methods
- `App.HealthCheck() core.AppStatus`
- `App.InitializeVault(masterPassword string) error`
- `App.InitializeVaultWithHello() error`
- `App.UnlockVault(masterPassword string) error`
- `App.ChangeVaultPassword(currentPassword, newPassword string) error`
- `App.EnableQuickUnlock() error`
- `App.UnlockVaultWithHello() error`
- `App.ResetVault() error`
- `App.LockVault() error`
- `App.GetVaultSummary() (core.VaultSummary, error)`
- `App.SearchCommandPalette(query string) (core.CommandPaletteResponse, error)`
- `App.SaveGroup(group core.GroupRecord) error`
- `App.DeleteGroup(groupID string) error`
- `App.SaveIdentity(identity core.IdentityRecord) error`
- `App.SaveHost(host core.HostRecord) error`
- `App.DeleteHost(hostID string) error`
- `App.GenerateSSHKey(label, keyType, passphrase string) (core.SshKeySummary, error)`
- `App.ImportSSHKey(label, rawPrivateKey, passphrase string) (core.SshKeySummary, error)`
- `App.DeleteSSHKey(keyID string) error`
- `App.ImportSSHConfig(configContent string) (core.SSHConfigParseResult, error)`
- `App.ConnectSavedHost(hostID string, size core.TerminalSize) (string, error)`
- `App.ConnectSSH(req core.ConnectRequest) (string, error)`
- `App.OpenTerminalWithOptions(req core.OpenTerminalOptions) (string, error)`
- `App.OpenLocalTerminal(shellType string, initialDir string, size core.TerminalSize) (string, error)`
- `App.OpenSerialTerminal(portName string, baudRate int, dataBits int, stopBits int, parity string, size core.TerminalSize) (string, error)`
- `App.ListSerialPorts() ([]core.SerialPortInfo, error)`
- `App.SetSerialSessionOptions(sessionID string, localEcho bool, lineEnding string) error`
- `App.DetectSerialPort() (*core.SerialPortInfo, error)`
- `App.DuplicateSession(sessionID string, size core.TerminalSize) (string, error)`
- `App.InjectSessionPassword(sessionID string) error`
- `App.ResolveHostKeyPrompt(host string, port uint16, trust bool) error`
- `App.WriteTerminal(sessionID string, data string) error`
- `App.ResizeTerminal(sessionID string, cols uint16, rows uint16) error`
- `App.DisconnectSession(sessionID string) error`
- `App.SaveForwardRule(rule core.ForwardRule) error`
- `App.DeleteForwardRule(ruleID string) error`
- `App.StartForwardRule(ruleID string) (string, error)`
- `App.StopForwardRule(tunnelID string) error`
- `App.ListActiveTunnels() []core.ActiveTunnelSummary`
- `App.SaveProxyProfile(profile core.ProxyProfile) error`
- `App.DeleteProxyProfile(profileID string) error`
- `App.ListProxyProfiles() ([]core.ProxyProfileSummary, error)`
- `App.GetDefaultProxychainsOptions() core.ProxychainsConfigOptions`
- `App.GenerateProxychainsConfig(opts core.ProxychainsConfigOptions) (string, error)`
- `App.ExportProxychainsConfig(opts core.ProxychainsConfigOptions) (string, error)`
- `App.SaveProxychainsFile(filePath string, content string) error`
- `App.SaveSnippet(snippet core.Snippet) error`
- `App.DeleteSnippet(snippetID string) error`
- `App.ListSnippets() ([]core.Snippet, error)`
- `App.GetSnippetContext(sessionID string) (*core.SnippetContext, error)`
- `App.ResolveSnippetTemplate(body string, sessionID string, userValues map[string]string) (string, error)`
- `App.ExecuteSnippet(sessionID string, snippetID string, userValues map[string]string) error`
- `App.OpenSFTP(sessionID string) (string, error)`
- `App.ListSFTPDir(sftpSessionID string, path string) ([]core.SFTPFileEntry, error)`
- `App.CreateSFTPDir(sftpSessionID string, path string) error`
- `App.DeleteSFTPItem(sftpSessionID string, path string) error`
- `App.UploadSFTPFile(sftpSessionID string, localPath string, remotePath string) error`
- `App.DownloadSFTPFile(sftpSessionID string, remotePath string, localPath string) error`
- `App.CloseSFTP(sftpSessionID string) error`

### Backend → Frontend Events
- `vault:locked` (`bool`): Emitted when the vault is unlocked (`false`), manually locked (`true`), or auto-locked on inactivity (`true`).
- `ssh:hostkey-prompt` (`core.HostKeyInfo`): Emitted when connecting to an unknown host key (TOFU).
- `terminal:data` (`core.TerminalDataEvent`): Emitted with 32 KB sanitized chunks (`StripOSC52Sequences`) from the remote PTY.
- `terminal:exit` (`core.TerminalExitEvent`): Emitted when the remote shell closes.

## How to Run & Test

See the full AI agent & developer instructions in [BUILD_AND_TEST_GUIDE.md](BUILD_AND_TEST_GUIDE.md) and UI/HUD tokens in [styleguide.md](../styleguide.md).

```bash
# Backend tests & static analysis
go vet ./backend/... .
go test -v ./backend/... .

# Frontend tests & build
cd frontend
npm run lint
npm run test
npm run build

# Standalone binary build
wails build
```
