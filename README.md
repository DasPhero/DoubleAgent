<p align="center">
  <img src="./images/DoubleAgent_Logo_complete_with_text.png" alt="DoubleAgent — SSH Client" width="480">
</p>

# DoubleAgent

DoubleAgent is a modern, lean, cross-platform (Windows + Linux) native **SSH client** built with **Wails v2** (Go backend) and **React + TypeScript + xterm.js** (frontend in the system WebView), featuring an optional **pentesting module** and headless **remote Linux execution modes**.

- **Operating Manual**: [AGENTS.md](./AGENTS.md)
- **Canonical Specification**: [docs/SPEC.md](./docs/SPEC.md)
- **Current Project State**: [docs/tech/STATE.md](./docs/tech/STATE.md)
- **Technical Documentation**: [docs/tech/README.md](./docs/tech/README.md)
- **User Handbook**: [docs/handbook/README.md](./docs/handbook/README.md)
- **UI Styleguide**: [docs/styleguide.md](./docs/styleguide.md)
- **Architecture Decision Records**: [docs/adr/](./docs/adr/)

## Screenshots

> All hosts, addresses and terminal output below are dummy data.

![Split-pane SSH sessions](./images/screenshots/02-terminal-split.png)

| Hosts & launcher | Network topology map |
| --- | --- |
| ![Hosts sidebar and workspace launcher](./images/screenshots/01-hosts-launcher.png) | ![Interactive network topology map](./images/screenshots/04-network-map.png) |

| Docked sidebar snippet chains | Listener manager |
| --- | --- |
| ![Docked sidebar snippet chain playbook alongside a live terminal](./images/screenshots/05-exploit-chains.png) | ![Listener manager with active catchers](./images/screenshots/06-listener-manager.png) |

| API tester & HTTP repeater | Remote daemon & session tunnels |
| --- | --- |
| ![API tester and HTTP repeater routed through SOCKS5](./images/screenshots/07-api-tester.png) | ![Remote daemon mode with built-in SOCKS5 and forward session tunnels](./images/screenshots/08-remote-daemon.png) |

### Color themes

![The thirteen unlocked Dark HUD color themes](./images/screenshots/03-color-themes.png)

## Features

Feature IDs (F-xx) trace to [docs/SPEC.md](./docs/SPEC.md) and the pentest-module spec.

### SSH client

- **Hosts & groups** (F-01) — host address, port and identity; groups inherit port, user and keepalive, and per-host values override the group.
- **Command Palette / Quick Connect** (F-02) — `Ctrl+K` fuzzy search over name, address, tags and actions; connect to `user@host:port` directly.
- **Encrypted vault** (F-03) — Argon2id + XChaCha20-Poly1305 encrypted on disk; app starts locked; auto-lock after a configurable idle time; optional Windows Hello / Quick Unlock.
- **Keychain** (F-04) — generate Ed25519/RSA keys; import OpenSSH and PuTTY `.ppk`; copy the public key with one click.
- **Agent integration** (F-05) — authenticate via the Windows OpenSSH agent, Pageant, or Unix `SSH_AUTH_SOCK` without keeping the key in the vault.
- **Known hosts** (F-06) — first connection shows the SHA-256 fingerprint (TOFU); a changed host key blocks with a clear warning.
- **Terminal** (F-07) — xterm.js; `vim`, `tmux`, `htop` and `mc` work cleanly; truecolor; 13 Dark HUD color themes with translucent glass HUD backgrounds; auto-detected low-latency RDP mode; resize and large output never freeze the UI.
- **Tabs & split panes** (F-08) — split horizontally/vertically, reorder tabs by drag, dock Notes / Network Map / tools into split panes, and move focus by keyboard.
- **Tab groups by host** (F-09) — a host's sessions in one collapsible, color-coded group.
- **New terminal in a directory** (F-10) — open in the default/home directory, the current directory, or as root in the current directory.
- **Scrollback & search** (F-11) — 10,000+ configurable lines; regex search with highlighting.
- **SFTP browser** (F-12) — dual-pane local/remote (starting in Home on Linux/macOS and Desktop on Windows), drag-and-drop, and a transfer queue with progress and cancel.
- **Port forwarding** (F-13) — save `-L`, `-R` and `-D` rules; status visible; optionally start with the host.
- **Proxy profiles** (F-14) — `ProxyJump` / `ProxyCommand` per host; export a `proxychains` config.
- **Snippets** (F-15) — externalized JSON command snippets with `#tag` filtering and `{{VAR}}` variables prompted before sending.
- **Host & workspace notes** (F-17) — folders and sub-pages per host or engagement, Markdown, searchable, plus a right-side Notes drawer available on both SSH and local shells.
- **TOTP generator** (F-20) — a TOTP secret per host/service, live code with countdown, insert at a 2FA prompt.
- **Session logging** (F-21) — per-session transcript with timestamps, toggled per host; password echo is never recorded.
- **`ssh_config` import** (F-22) — `Host`, `HostName`, `User`, `Port`, `IdentityFile` and `ProxyJump` imported; unknown directives reported.
- **Local & serial terminals** (F-23) — PowerShell, cmd, WSL/bash/zsh over a PTY, plus hardware serial/UART port detection and consoles.
- **Jump chains** (F-25) — chains of 3+ hops, each hop with its own identity.
- **Broadcast input** (F-26) — type into several selected sessions at once, clearly marked in the status bar.
- **Auto-reconnect & restore** (F-27) — reconnect with backoff; tabs and split layout restored after restart.
- **Remote edit** (F-28) — edit a remote file in a local editor; save uploads it; concurrent edits are detected.
- **Vault file sync** (F-29) — sync the encrypted vault over cloud/file sync (e.g., Syncthing / Google Drive) with 3-way conflict detection and merge.
- **PuTTY / Termius import** (F-30) — import hosts, keys, groups and tunnels from PuTTY and Termius.
- **Network map** (F-37) — interactive react-flow graph of hosts, subnets, configured tunnels/jumps, and live local + remote services.
- **Centralized template & file management** — all 6 JSON template stores (snippets, chains, payloads, findings, evidence, reports) configurable individually or from one shared templates folder persisted across restarts.

### Pentesting module

> Built on top of the core client; general-purpose SSH use never requires it.

- **Engagements, scope ranges & local-shell target context** (F-36) — single-target and multi-target engagements with structured in-scope / out-of-scope IP ranges, a top-bar target/range switcher, quick-insert `IP`/`DOM` controls, and automatic `{{IP}}` / `{{TARGET_RANGE}}` / `{{DOMAIN}}` resolution from local and remote-agent shells.
- **Docked snippet / exploit chains** (F-16) — multi-stage command chains running in a docked left-sidebar playbook alongside the live terminal, with single-step or sequential execution, `#tag` filtering, interactive `sudo` prompt detection & Go-side elevation handling, stop-on-error, and host scoping.
- **Evidence vault & findings** (F-18) — structured findings and evidence categories with free-text or table entries, customizable templates, and SHA-256 provenance digests.
- **Save selection** (F-19) — send a terminal selection to the vault as a note, credential, evidence, or finding, auto-assigned to the active session's host or engagement target.
- **Credential store & spray lists** (F-36) — engagement-wide credential pool; export as user list, password list, `user:pass` or cross-product; single-password-many-users mode.
- **Lockout protection** (F-40) — lockout policy per engagement with warnings before a spray or replay action would breach it.
- **Shell stabilization** (F-34) — one-click upgrade of a raw shell: PTY (`python`/`script`/`socat`), `stty raw`/echo, `TERM` and window size; Windows via ConPtyShell.
- **File transfer helper** (F-31) — start a quick staging server (built-in Go HTTP, Python 3, Updog, Impacket SMB, PHP) from the sidebar or modal, browse/hash files, and generate per-OS download commands (`curl`, `wget`, `certutil`, SMB) with hash checks.
- **Raw TCP client & listener** — line-buffered raw-TCP client with local echo plus an inbound TCP listener to catch reverse shells into a terminal tab.
- **nmap import** (F-39) — import and parse nmap XML (`-oX`); map hosts, ports, services, versions and NSE results into per-port note pages.
- **Pivoting** (F-24) — start/stop `ligolo-ng`, `chisel`, `sshuttle`, and native two-step SSH forwards from the sidebar or modal with routes, listeners and live status.
- **Route health check & global ops overview** (F-38) — throttled, OPSEC-aware probes plus an always-on multi-host overview aggregating active listeners, staging servers, pivots, and tunnels across local and attached remote agents.
- **Listener manager** (F-32) — start and manage reverse/bind listeners (`nc`, `rlwrap`, `ncat --ssl`, `socat` PTY) with status, port, incoming sessions, and automatic privileged-port (`< 1024`) elevation via `SCM_RIGHTS` on remote agents.
- **Payload generator** (F-33) — reverse/bind payloads from customizable JSON templates (bash, python, PowerShell, socat); fill `LHOST`/`LPORT`; copy or save as a snippet.
- **API tester & HTTP repeater** (F-42) — Go-backed structured/raw HTTP client with SOCKS5/pivot routing, vault secret injection, environments, multipart file upload, hex body mode, inspector/diff, throttled parameter replay, evidence export, and an AI chat mode.
- **Binary / hex payload runner** (F-43) — non-PTY `os/exec` / SSH-exec raw-byte runner for arbitrary hex payloads, with a hex/ASCII/Base64 dump viewer and an API/raw-TCP bridge.
- **WebSocket client** (F-44) — persistent `ws://`/`wss://` sessions with SOCKS5/pivot routing, vault secrets, text and binary/hex frames, and a live frame log.
- **Remote socket discovery & 1-click `-L` tunnel** (F-45) — on-demand non-PTY discovery of listening sockets (Linux + Windows), loopback highlighting, and one-click `-L` forwarding into the API tester.
- **Ephemeral Remote Companion Agent** (F-46) — auto-deployed, zero-port headless Linux Go worker (`doubleagent-agent`) over SSH `stdin`/`stdout` so you can run the native desktop UI (keeping Vault, Notes, and Evidence strictly local) while executing Linux PTY shells, directories, `LHOST`, listeners (with `< 1024` privileged-port elevation), HTTP staging servers, pivots, context-routed SSH, and context-bound port forwards on a remote Linux host.
- **Full Remote Daemon Mode & Session Tunnels** (F-49) — pure-Go static headless daemon (`doubleagent-daemon`, zero GTK/WebKit2GTK dependencies) that runs the entire backend persistently on a trusted remote Linux host while the local desktop app acts as a native thin-client GUI. Supports zero-port SSH Unix-socket attach (with SFTP auto-deploy) or Direct TLS 1.3 (SHA-256 fingerprint pinning + 256-bit token auth), detach/re-attach persistence, and built-in multiplexed Local (`-L`), Reverse (`-R`), and RFC 1928 SOCKS5 (remote DNS) session tunnels.
- **WinRM / PowerShell remoting** (F-41) — direct pure-Go WinRM execution (HTTP 5985 / HTTPS 5986; NTLMv2, Pass-the-Hash, Basic; dockable interactive tab with Evil-WinRM parity) with command execution and chunked SHA-256 file transfer.
- **Reporting export** — deterministic per-host or single-file report export from the evidence vault as editable Word (`.docx`), Markdown (`.md`), or XSS-safe HTML5 (`.html`) with customizable report templates and SHA-256 provenance manifests.
- **Cyberdeck — Signal & Hardware Ops** (F-50) — hardware-agnostic signal capture, wideband RTL-SDR spectrum/range sweep, multi-protocol IR/Sub-GHz/Logic/RFID/NFC/MIFARE Classic/BLE/802.15.4 analysis & replay over the open `DA-BRIDGE v1` NDJSON-over-Serial protocol with prebuilt `.bin`/`.uf2` flashing (`make firmware`), runtime-configurable board pinouts, onboard standalone flash slots (button/boot/interval), deterministic `.ino`/`.ir`/`.sub` code generation, and full `F-49` Remote Daemon parity. See [F50-CYBERDECK-GUIDE.md](docs/handbook/F50-CYBERDECK-GUIDE.md) and [F50-CYBERDECK-ARCHITECTURE.md](docs/tech/F50-CYBERDECK-ARCHITECTURE.md).

### Supported Hardware (Cyberdeck / Signal & Hardware Ops, `F-50`)

DoubleAgent supports local USB-attached hardware as well as hardware connected to a remote Linux host via `F-49` Remote Daemon Mode:

| Category | Hardware | Capabilities & Protocol Role |
| --- | --- | --- |
| **Wireless & RF Microcontrollers** | ESP32, ESP32-C6, ESP8266 | `DA-BRIDGE v1` serial bridge with runtime NVS pinouts and standalone flash quickhack slots; IR (RMT/timer), Sub-GHz (via CC1101), RFID/NFC (via external modules), BLE/Bluetooth (ESP32 / ESP32-C6), 2.4 GHz Wi-Fi recon, and IEEE 802.15.4 / Zigbee / Thread (ESP32-C6) |
| **Logic, Bus & USB Microcontroller** | Raspberry Pi Pico (RP2040) | `DA-BRIDGE v1` + UF2 flashing; PIO-based multi-channel digital logic analyzer (SUMP), hardware bus protocols (UART, I2C, SPI, 1-Wire, GPIO, PWM), IR/CC1101/NFC/RFID bridging, and native USB-HID / USB-CDC |
| **Infrared (IR)** | 38 kHz IR receiver (e.g., VS1838B / TSOP4838) & 940 nm IR LED emitter | Microsecond pulse capture, protocol decoding (NEC, RC5, Samsung, Sony, Raw), live replay, and deterministic code export |
| **Sub-GHz Transceiver** | CC1101 (315 / 433 / 868 / 915 MHz, SPI) | OOK/ASK/2-FSK receive and transmit, RSSI telemetry, EV1527 / KeeLoq 66-bit rolling-code detection, raw timing capture/replay, and `.sub` / Saleae CSV import |
| **LoRa Transceiver** | SX1276 / RFM95 / SX1262 (433 / 868 / 915 MHz, SPI) | LoRa / LoRaWAN 1.0 & 1.1 PHYPayload dissection (Join-Request, DevAddr, FCnt, FPort, MIC), Meshtastic header inspection, SF7–SF12 airtime calculation, RX/TX via `DA-BRIDGE` |
| **2.4 GHz ShockBurst Transceiver** | nRF24L01+ (2400 – 2525 MHz, SPI) | 126-channel RPD carrier sweep, Nordic Enhanced ShockBurst (ESB) packet dissection with CRC-16-CCITT and Logitech/Microsoft 2.4 GHz HID classification, ESB TX |
| **Access Control (Wiegand)** | Any 2-wire Wiegand reader (`D0`/`D1` + 3.3V divider on Pico/ESP) | Multi-channel `BLIND PROBE` Wiegand 26/34/37-bit decoding (Facility Code, Card Number, Even/Odd parity) plus 2-GPIO Wiegand emulation (`wiegand.tx`) |
| **Software-Defined Radio (SDR)** | RTL-SDR (RTL2832U, USB) | Wideband spectrum & waterfall analysis (24 MHz – 1.7 GHz, pure-Go FFT via `rtl_tcp`/`rtl_sdr`), targeted channel OOK extraction, Wireless M-Bus (868.95 MHz) Smart-Meter dissection, and automatic protocol decoding via `rtl_433` |
| **LF-RFID (125 kHz)** | RDM6300 (EM4100 UART read), 125 kHz T5577 R/W modules | 125 kHz tag reading, checksum validation, Vault storage, and T5577 read/write support |
| **HF-NFC (13.56 MHz)** | PN532 (I2C / SPI) | ISO 14443A / NTAG213/215/216 / MIFARE Classic read & write, NDEF parsing/writing, and tag dump backup |
| **Dual-Band Wi-Fi & Bluetooth** | Linux-compatible USB Wi-Fi adapters with Monitor Mode (e.g., ALFA AWUS036ACHM / MT7610U, 2.4 + 5 GHz), USB Bluetooth HCI dongles | Authorized dual-band Wi-Fi auditing (AP/client discovery, WPA2/WPA3/PMF checks, handshake/PMKID capture) and Bluetooth/BLE GATT & HCI inspection (locally on Linux or via `F-49` on a Linux VM / Raspberry Pi) |
| **Remote Drop-In Host** | Linux VM or Raspberry Pi (e.g., Pi 3B+) running `doubleagent-daemon` (`F-49`) | Headless remote execution node for attached USB wireless, SDR, Bluetooth, or serial hardware over SSH or Direct TLS 1.3 |

### Remote Linux Execution Modes (`F-46` vs. `F-49`)

| Mode | Binary | Where Vault, Notes & Evidence Live | Persistence on GUI Close | Transport & Tunnels |
| --- | --- | --- | --- | --- |
| **Remote Companion Agent** (`F-46`) | `doubleagent-agent-linux-{amd64,arm64}` | Strictly on the local workstation | Ephemeral (exits on SSH detach) | Zero-port NDJSON-RPC over SSH stdio; routes PTYs, listeners, staging, pivots, SSH & forwards |
| **Full Remote Daemon** (`F-49`) | `doubleagent-daemon-linux-{amd64,arm64}` | On the trusted remote Linux host | Persistent (detach & re-attach anytime) | Zero-port SSH Unix socket (`0600`) or Direct TLS 1.3 + built-in multiplexed `-L`, `-R`, & SOCKS5 tunnels |

## Repository Layout

```text
.
├── main.go                     # Wails desktop entrypoint & embedded frontend assets
├── main_daemon.go              # Headless daemon entrypoint (-tags daemon, CGO_ENABLED=0)
├── daemon_cli.go               # Daemon CLI flags (-d, --listen, --socket, --bridge)
├── ui_host*.go                 # Minimal UIHost abstraction decoupling Wails runtime from App
├── app.go                      # Bound Go application struct (minimal frontend-facing surface)
├── app_ops_overview.go         # Global multi-host ops overview & remote port elevation bindings
├── app_remote_agent.go         # F-46 Ephemeral Remote Companion Agent bindings
├── app_remote_daemon.go        # F-49 Remote Daemon attach, RPC proxy & session tunnel bindings
├── wails.json                  # Wails v2 project configuration
├── Makefile                    # Devcontainer-aware build, test, dev and publish targets
├── .devcontainer/              # Pre-configured Go + Node 22 + Wails + WebKit2GTK 4.1 container
├── cmd/
│   └── doubleagent-agent/      # Headless F-46 Remote Companion Agent binary entrypoint
├── backend/
│   ├── core/                   # Domain models & strict boundary interfaces (zero ssh/pty/crypto imports)
│   ├── ssh/                    # SSH transport, SFTP, port forwarding & remote socket discovery
│   ├── pty/                    # Local PTY implementation (ConPTY on Windows, creack/pty on Unix)
│   ├── vault/                  # Encrypted vault (Argon2id + XChaCha20-Poly1305) & 3-way sync merge
│   ├── data/                   # Non-secret settings, workspace state & pure-Go SQLite history
│   ├── apiclient/              # HTTP/1.1 repeater, WebSocket client & AI chat streaming
│   ├── hexrunner/              # Non-PTY raw binary/hex payload compiler & runner
│   ├── pivot/                  # Supervised pivot manager (ligolo-ng, chisel, sshuttle)
│   ├── health/                 # OPSEC-throttled route health & live service probe engine
│   ├── rawtcp/                 # Raw TCP client & reverse-shell listener manager
│   ├── transfer/               # File staging servers & hash/one-liner generator
│   ├── serial/                 # Serial/UART port discovery & terminal engine (Windows Win32 + Linux termios)
│   ├── cyberdeck/              # F-50 DA-BRIDGE v1 NDJSON hardware bridge, quickhack store & session manager
│   ├── flasher/                # F-50 Pure-Go ESP32/C6/8266 SLIP & RP2040 UF2 firmware flasher
│   ├── sdr/                    # F-50 Pure-Go RTL-SDR spectrum/waterfall FFT, OOK extractor & rtl_433 engine
│   ├── wireless/               # F-50 Host & F-49 Linux Wi-Fi security posture & Bluetooth HCI scanner
│   ├── winrm/                  # Pure-Go NTLMv2/PtH WS-Man WinRM & PowerShell remoting client
│   ├── report/                 # Deterministic .docx, Markdown & HTML5 report exporter
│   ├── remoteagent/            # F-46 NDJSON-RPC client/server & SCM_RIGHTS port elevation
│   └── remotedaemon/           # F-49 multiplexed RPC/event transport, TLS 1.3 & SOCKS5/forward tunnels
├── frontend/                   # React + TypeScript + Vite + xterm.js UI
├── firmware/                   # Modular DA-Deck companion firmware (PlatformIO: ESP32/C6/8266 + Pi Pico RP2040 UF2)
├── scripts/                    # Cross-platform build scripts (build-all.sh/.ps1) & Linux installer
├── build/                      # Packaging config & compiled standalone binaries (build/bin/)
└── docs/
    ├── SPEC.md                 # Canonical Core Specification
    ├── styleguide.md           # Cyberpunk Tactical HUD design tokens & icon conventions
    ├── adr/                    # Architecture Decision Records
    ├── handbook/               # User-facing documentation
    ├── spikes/                 # Technical spike reports
    └── tech/                   # Developer & architectural documentation (including STATE.md)
```

Dependencies point **downwards only**:
- `frontend` → explicitly bound Go methods on `App` (never opens network sockets or holds secrets)
- `backend/*` → `backend/core` (the interfaces)
- `backend/core` imports no external SSH, PTY, or crypto packages and is unit-testable in isolation.

## Commands

### Recommended: Devcontainer + `Makefile`

The repository ships a complete `.devcontainer/` (Go, Node 22, Wails CLI, GTK3 / WebKit2GTK 4.1). Running `make` from the host automatically forwards commands into the devcontainer via `devcontainer exec`:

```bash
make build          # Build Linux + Windows desktop apps, F-46 agents & F-49 daemons -> build/bin/
make test           # Frontend lint, Vitest, Vite build, go vet, and go test -count=1 ./...
make dev            # Run wails dev (serves frontend on :34115)
make publish        # Build everything and copy build/bin/* to ~/dist/DoubleAgent/
```

Individual build targets are also available: `make build-linux`, `make build-windows`, `make build-agent`, `make build-daemon`.

### Direct Local Toolchain Commands

```bash
wails dev                         # Renderer + native app window with hot reload
./scripts/build-all.ps1           # Windows host: verify, test, build Windows + agents/daemons + Linux (via Docker/WSL)
./scripts/build-all.sh            # Linux host: verify, test, build Linux + agents/daemons + cross-build Windows
wails build                       # Single-OS standalone binary -> build/bin/
go test -count=1 ./...            # Run backend unit tests
go vet ./... && golangci-lint run
cd frontend && npm run lint       # Lint frontend
cd frontend && npm run test       # Run frontend unit tests (Vitest)
cd frontend && npm run build      # Typecheck and bundle frontend assets
```

### Building for Both Windows & Linux

- **Output binaries** (written to `build/bin/`):
  - Windows (`amd64`): `build/bin/DoubleAgent.exe`
  - Linux (`amd64`): `build/bin/DoubleAgent-linux-amd64` (desktop entry in `build/linux/doubleagent.desktop`)
  - Headless Remote Companion Agent (`F-46`, keep alongside desktop binaries for auto-deploy):
    - `build/bin/doubleagent-agent-linux-amd64`
    - `build/bin/doubleagent-agent-linux-arm64`
  - Headless Full Remote Daemon (`F-49`, static pure-Go with zero GTK/WebKit2GTK dependencies):
    - `build/bin/doubleagent-daemon-linux-amd64`
    - `build/bin/doubleagent-daemon-linux-arm64`
  - To cross-build only the pure-Go Linux companion agents and remote daemons from any OS (`CGO_ENABLED=0`, no Docker/WSL needed):
    ```bash
    CGO_ENABLED=0 GOOS=linux GOARCH=amd64 go build -o build/bin/doubleagent-agent-linux-amd64 ./cmd/doubleagent-agent
    CGO_ENABLED=0 GOOS=linux GOARCH=arm64 go build -o build/bin/doubleagent-agent-linux-arm64 ./cmd/doubleagent-agent
    CGO_ENABLED=0 GOOS=linux GOARCH=amd64 go build -tags daemon -ldflags="-s -w" -o build/bin/doubleagent-daemon-linux-amd64 .
    CGO_ENABLED=0 GOOS=linux GOARCH=arm64 go build -tags daemon -ldflags="-s -w" -o build/bin/doubleagent-daemon-linux-arm64 .
    ```
    *(Built automatically by `make build`, `./scripts/build-all.sh`, and `./scripts/build-all.ps1`.)*
- **On Linux (Ubuntu 24.04+ / Debian 12+ / Arch / Fedora):**
  ```bash
  sudo apt-get update && sudo apt-get install -y build-essential pkg-config libgtk-3-dev libwebkit2gtk-4.1-dev
  ./scripts/build-all.sh
  ./scripts/install-linux.sh        # Installs global `doubleagent` command + app launcher icon (or `--user` for ~/.local/bin)
  ```
  `scripts/build-all.sh` auto-detects `webkit2gtk-4.1` (`-tags webkit2_41`) vs `webkit2gtk-4.0`, builds `DoubleAgent-linux-amd64`, builds the headless Linux agents and daemons, and cross-compiles `DoubleAgent.exe` in one step (pass `--linux-only` to skip Windows). After installing, launch from any terminal via `doubleagent` (remove anytime with `./scripts/install-linux.sh --uninstall`).
- **On Windows:**
  ```powershell
  ./scripts/build-all.ps1
  ```
  Cross-checks `GOOS=linux GOARCH=amd64` Go vet/build, builds `DoubleAgent.exe` plus the headless Linux agents and daemons, and builds `DoubleAgent-linux-amd64` automatically when **Docker Desktop** (`Dockerfile.linux-build`) or **WSL2** (with GTK3 + WebKit2GTK) is installed. *(Wails v2 Linux GUI binaries link against GTK3/WebKit2GTK via CGo, so a Linux userspace via Docker, WSL2, a Linux host, or GitHub Actions CI is required for linking the Linux binary.)*
- **GitHub Actions CI (`.github/workflows/ci.yml`):** Automatically tests and builds `DoubleAgent-Windows` and `DoubleAgent-Linux` (including the headless Linux companion agents) on every push and pull request.
