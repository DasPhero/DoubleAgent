# ADR-0010: Full Remote Daemon Mode (Thin-Client GUI + Built-in Session Tunnels)

- **Status:** Accepted (Experimental on branch `feat/remote-daemon-mode`, coexists with `F-46`)
- **Date:** 2026-12-08
- **Feature IDs:** `F-49` (Remote Daemon Mode & Multiplexed Session Tunnels)

## Context

`F-46` (Ephemeral Remote Companion Agent) routes selected execution primitives (PTY, listeners, file servers, pivots, raw TCP, hex runner, SSH ProxyJump) over an SSH session while keeping the rest of the backend (Vault, API Tester, WinRM, Notes, Evidence, Templates) local. While useful for untrusted/shared jump hosts, operators working from a dedicated remote Linux host find the split execution model cognitively heavy and want a clean "Thin-Client GUI + Full Remote Backend" mode where **everything** runs on the remote Linux host and nothing runs locally, with zero manual per-feature parity maintenance.

Operators also need easy, built-in access from their local workstation (e.g., local browser) to web services and proxies running on the remote host (such as local web proxies, dashboards, or arbitrary internal web apps) without falling back to laggy RDP.

## Decision

1. **Full Headless Daemon Binary (`doubleagent-daemon`, `CGO_ENABLED=0`):**
   - Abstract the 5 Wails runtime UI calls (`EventsEmit`, `OpenFileDialog`, `SaveFileDialog`, `OpenDirectoryDialog`, `ClipboardGetText`) behind a minimal `UIHost` interface (`ui_host.go`, `ui_host_wails.go`, `ui_host_daemon.go`).
   - Build a static pure-Go headless daemon binary (`go build -tags daemon .` → `build/bin/doubleagent-daemon-linux-{amd64,arm64}`) with zero GTK/WebKit2GTK/CGO dependencies that runs the full `App` backend headlessly, plus `-d` support in the desktop binary.
   - All backend state (Vault, Notes, Evidence, Templates, SSH, SFTP, PTYs, Listeners, Pivots, File Transfer, API Tester, WebSockets, WinRM, Hex Runner, Route Health) lives on the daemon host. This mode is intended for **trusted remote operator hosts** (dedicated Linux VM / jump host). `F-46` remains intact alongside it for evaluation.

2. **Two Authenticated Transport Modes (Zero New Dependencies):**
   - **Mode A — SSH Attach (Zero Open Ports, Default):** The daemon listens strictly on a `0600` Unix domain socket (`~/.doubleagent/daemon.sock`) on the remote host. The local DoubleAgent client attaches over SSH (`--bridge <socket>` over SSH stdio, optionally auto-deploying/auto-starting the daemon via SFTP) so SSH provides transport encryption and authentication with no exposed TCP port.
   - **Mode B — Direct TLS 1.3 (`--listen <addr>`):** For direct attachment without SSH (e.g., over WireGuard/Lab LAN), the daemon generates/persists an ECDSA P-256 certificate (`0600` permissions) and a 256-bit cryptographically random auth token, enforces TLS 1.3, prints the SHA-256 certificate fingerprint and token on startup, and authenticates handshakes with `crypto/subtle.ConstantTimeCompare`. The client strictly pins the SHA-256 certificate fingerprint via `VerifyPeerCertificate`.

3. **Generic RPC + Event Multiplexer (`backend/remotedaemon`):**
   - A binary framed multiplexer with credit-based flow control (`mux.go`) carries both control frames (`StreamID = 0`: JSON-RPC requests/responses + real-time backend events) and multiplexed TCP tunnel streams (`StreamID > 0`) over the single SSH or TLS connection.
   - Server-side reflection RPC dispatcher (`rpc.go`) exposes exported `App` methods automatically (with an explicit blocklist for local-only lifecycle/UI methods), giving 100% feature parity automatically.
   - Frontend JS `Proxy` (`remoteDaemonBridge.ts`) transparently routes all non-local `window.go.main.App.*` calls through a single bound Go method (`InvokeRemoteDaemonRPC`) — preserving Golden Rule 2 (the frontend never opens network sockets or holds daemon credentials).
   - Detaching the GUI leaves the daemon and all active PTYs, SSH sessions, listeners, pivots, and staging servers running persistently; re-attaching resumes live state.

4. **Built-in Multiplexed Session Tunnels:**
   - **Local Forward Tunnels (`-L`, This PC → Remote):** Open a listening port on local `127.0.0.1:<localPort>` and forward traffic to any remote `host:port` (default `127.0.0.1:<port>`) via the daemon host.
   - **Reverse Forward Tunnels (`-R`, Remote → This PC):** Open a listening port on the daemon host (`<bindAddr>:<remotePort>`) and forward connections back to local `127.0.0.1:<localPort>`.
   - **Built-in SOCKS5 Proxy (`127.0.0.1:<localPort>` → Remote Exit):** RFC 1928 SOCKS5 server (IPv4, IPv6, and domain remote DNS resolution `ATYP=0x03`) exiting directly from the daemon host so a local browser can browse internal/VPN/pivoted targets at native frame rates.
   - All three tunnel types run over the same multiplexed connection and work identically in Mode A (SSH) and Mode B (Direct TLS).

5. **File Transfer:**
   - Operators use the existing SFTP file browser for browsing and transferring files; the standalone blind-path upload/download panel was intentionally omitted from the Remote Daemon UI to keep the bound surface minimal and ergonomic.

## Consequences

- Zero new external Go or npm dependencies (`go.mod` unchanged).
- `backend/core` maintains zero forbidden crypto/ssh/pty imports.
- Existing `F-46` Remote Companion Agent continues to work unchanged on this branch for side-by-side comparison.
- Reverse-connect daemon mode (Mode C) was intentionally omitted because target networks generally reach the remote host, not the operator's laptop, and full vault data belongs strictly on trusted operator infrastructure.
