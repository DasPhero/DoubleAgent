package core

import (
	"errors"
	"fmt"
	"strings"
)

// DaemonTunnelKind enumerates built-in multiplexed tunnel types carried over a Remote Daemon link (F-49).
const (
	DaemonTunnelForward = "forward" // Remote host:port -> Local 127.0.0.1:localPort
	DaemonTunnelReverse = "reverse" // Local host:port -> Remote bindAddr:remotePort
	DaemonTunnelSocks5  = "socks5"  // Local SOCKS5 proxy -> exits via Remote Daemon network stack
)

// RemoteDaemonInfo describes the connected persistent headless DoubleAgent daemon (F-49).
type RemoteDaemonInfo struct {
	Hostname    string `json:"hostname"`
	OS          string `json:"os"`
	Arch        string `json:"arch"`
	PID         int    `json:"pid"`
	HomeDir     string `json:"homeDir"`
	StartedAt   string `json:"startedAt"`
	ConnectedAt string `json:"connectedAt"`
	Mode        string `json:"mode"` // "ssh" | "tls"
	Target      string `json:"target"`
	Label       string `json:"label"`
	SocketPath  string `json:"socketPath,omitempty"`
	ListenAddr  string `json:"listenAddr,omitempty"`
	Fingerprint string `json:"fingerprint,omitempty"`
	Version     string `json:"version"`
}

// RemoteDaemonStatus is emitted to the frontend whenever the daemon attachment or tunnel state changes (F-49).
type RemoteDaemonStatus struct {
	Attached bool               `json:"attached"`
	Mode     string             `json:"mode"` // "local" | "ssh" | "tls"
	Info     *RemoteDaemonInfo  `json:"info,omitempty"`
	Tunnels  []DaemonTunnelInfo `json:"tunnels"`
}

// DaemonTunnelSpec configures a forward, reverse, or SOCKS5 tunnel over the active Remote Daemon connection (F-49).
type DaemonTunnelSpec struct {
	ID         string `json:"id,omitempty"`
	Label      string `json:"label,omitempty"`
	Kind       string `json:"kind"` // "forward" | "reverse" | "socks5"
	LocalAddr  string `json:"localAddr,omitempty"`
	LocalPort  uint16 `json:"localPort"`
	RemoteAddr string `json:"remoteAddr,omitempty"`
	RemotePort uint16 `json:"remotePort,omitempty"`
}

// DaemonTunnelInfo reports live status and traffic telemetry for a Remote Daemon tunnel (F-49).
type DaemonTunnelInfo struct {
	ID          string `json:"id"`
	Label       string `json:"label"`
	Kind        string `json:"kind"`
	LocalAddr   string `json:"localAddr"`
	LocalPort   uint16 `json:"localPort"`
	RemoteAddr  string `json:"remoteAddr,omitempty"`
	RemotePort  uint16 `json:"remotePort,omitempty"`
	Status      string `json:"status"` // "active" | "error"
	ActiveConns int    `json:"activeConns"`
	BytesIn     int64  `json:"bytesIn"`
	BytesOut    int64  `json:"bytesOut"`
	StartedAt   string `json:"startedAt"`
	ErrorMsg    string `json:"errorMsg,omitempty"`
}

// RemoteDaemonSSHRequest attaches the local GUI to a remote daemon over SSH (Mode A, zero exposed ports) (F-49).
type RemoteDaemonSSHRequest struct {
	SessionID  string `json:"sessionId,omitempty"`
	HostID     string `json:"hostId,omitempty"`
	Address    string `json:"address,omitempty"`
	Port       uint16 `json:"port,omitempty"`
	Username   string `json:"username,omitempty"`
	Password   string `json:"password,omitempty"`
	PrivateKey string `json:"privateKey,omitempty"`
	Passphrase string `json:"passphrase,omitempty"`
	SocketPath string `json:"socketPath,omitempty"`
	AutoDeploy bool   `json:"autoDeploy"`
	Label      string `json:"label,omitempty"`
}

// RemoteDaemonTLSRequest attaches the local GUI directly to a remote daemon over TLS 1.3 + Token (Mode B) (F-49).
type RemoteDaemonTLSRequest struct {
	Address     string `json:"address"`
	Token       string `json:"token"`
	Fingerprint string `json:"fingerprint"`
	Label       string `json:"label,omitempty"`
}

// DaemonSshTargetSummary lists local active SSH sessions and saved local Vault hosts available to attach to (F-49).
type DaemonSshTargetSummary struct {
	Kind     string `json:"kind"` // "session" | "host"
	ID       string `json:"id"`
	Label    string `json:"label"`
	Address  string `json:"address"`
	Port     uint16 `json:"port"`
	Username string `json:"username"`
}

// RemoteDaemonProgressEvent reports live attachment/deployment phase and SFTP upload progress to the GUI (F-49).
type RemoteDaemonProgressEvent struct {
	Stage      string `json:"stage"`
	Message    string `json:"message"`
	BytesSent  int64  `json:"bytesSent,omitempty"`
	BytesTotal int64  `json:"bytesTotal,omitempty"`
	Percent    int    `json:"percent"` // 0..100, or -1 for indeterminate
}

// NormalizeTLSFingerprint normalizes a SHA-256 hex certificate fingerprint to uppercase colon-separated form.
func NormalizeTLSFingerprint(fp string) string {
	cleaned := strings.ToUpper(strings.TrimSpace(fp))
	cleaned = strings.TrimPrefix(cleaned, "SHA256:")
	cleaned = strings.ReplaceAll(cleaned, ":", "")
	cleaned = strings.ReplaceAll(cleaned, " ", "")
	cleaned = strings.ReplaceAll(cleaned, "-", "")
	if len(cleaned) != 64 {
		return ""
	}
	for i := 0; i < len(cleaned); i++ {
		c := cleaned[i]
		if !((c >= '0' && c <= '9') || (c >= 'A' && c <= 'F')) {
			return ""
		}
	}
	var b strings.Builder
	b.Grow(64 + 31)
	for i := 0; i < 64; i += 2 {
		if i > 0 {
			b.WriteByte(':')
		}
		b.WriteString(cleaned[i : i+2])
	}
	return b.String()
}

// ValidateDaemonTunnelSpec normalizes defaults and validates a Remote Daemon session tunnel spec (F-49).
func ValidateDaemonTunnelSpec(spec DaemonTunnelSpec) (DaemonTunnelSpec, error) {
	spec.Kind = strings.ToLower(strings.TrimSpace(spec.Kind))
	spec.Label = strings.TrimSpace(spec.Label)
	spec.LocalAddr = strings.TrimSpace(spec.LocalAddr)
	spec.RemoteAddr = strings.TrimSpace(spec.RemoteAddr)

	switch spec.Kind {
	case DaemonTunnelForward:
		if spec.LocalAddr == "" {
			spec.LocalAddr = "127.0.0.1"
		}
		if spec.RemoteAddr == "" {
			spec.RemoteAddr = "127.0.0.1"
		}
		if spec.RemotePort == 0 {
			return spec, errors.New("remote port is required for forward tunnel")
		}
		if spec.LocalPort == 0 {
			spec.LocalPort = spec.RemotePort
		}
		if spec.Label == "" {
			spec.Label = fmt.Sprintf("Forward :%d -> %s:%d", spec.LocalPort, spec.RemoteAddr, spec.RemotePort)
		}
	case DaemonTunnelReverse:
		if spec.LocalAddr == "" {
			spec.LocalAddr = "127.0.0.1"
		}
		if spec.RemoteAddr == "" {
			spec.RemoteAddr = "127.0.0.1"
		}
		if spec.LocalPort == 0 {
			return spec, errors.New("local port is required for reverse tunnel")
		}
		if spec.RemotePort == 0 {
			spec.RemotePort = spec.LocalPort
		}
		if spec.Label == "" {
			spec.Label = fmt.Sprintf("Reverse %s:%d -> :%d", spec.RemoteAddr, spec.RemotePort, spec.LocalPort)
		}
	case DaemonTunnelSocks5:
		if spec.LocalAddr == "" {
			spec.LocalAddr = "127.0.0.1"
		}
		if spec.LocalPort == 0 {
			spec.LocalPort = 1080
		}
		spec.RemoteAddr = ""
		spec.RemotePort = 0
		if spec.Label == "" {
			spec.Label = fmt.Sprintf("SOCKS5 %s:%d", spec.LocalAddr, spec.LocalPort)
		}
	default:
		return spec, fmt.Errorf("unsupported tunnel kind %q (expected forward, reverse, or socks5)", spec.Kind)
	}

	if strings.ContainsAny(spec.LocalAddr, " \t\r\n;|$`") || strings.ContainsAny(spec.RemoteAddr, " \t\r\n;|$`") {
		return spec, errors.New("tunnel address contains invalid characters")
	}
	return spec, nil
}

// ActiveTerminalSessionSummary describes a live terminal session running in the backend
// (Local PTY, SSH, Raw TCP, Serial, WinRM) so thin clients can inspect, re-attach with
// scrollback replay, or cleanly terminate persistent background tasks on a Remote Daemon (F-49).
type ActiveTerminalSessionSummary struct {
	SessionID     string `json:"sessionId"`
	Kind          string `json:"kind"` // "local" | "ssh" | "rawtcp" | "serial" | "winrm"
	Title         string `json:"title"`
	HostID        string `json:"hostId,omitempty"`
	StartedAt     string `json:"startedAt"`
	BufferedBytes int    `json:"bufferedBytes"`
	LastLine      string `json:"lastLine,omitempty"`
}

// SessionWorkingDirInfo describes the resolved live working directory for terminal file drops.
type SessionWorkingDirInfo struct {
	Path    string `json:"path"`
	Source  string `json:"source"` // "proc" | "osc7" | "terminal-cwd" | "initial-dir" | "sftp-home" | "home" | "unsupported"
	CanDrop bool   `json:"canDrop"`
	Exact   bool   `json:"exact"`
}

// TerminalFileDropResult reports the outcome of a chunked drag-and-drop upload onto a terminal pane.
type TerminalFileDropResult struct {
	UploadID     string `json:"uploadId"`
	DestPath     string `json:"destPath"`
	DestDir      string `json:"destDir"`
	FileName     string `json:"fileName"`
	BytesWritten int64  `json:"bytesWritten"`
	Done         bool   `json:"done"`
}
