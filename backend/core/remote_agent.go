package core

import (
	"context"
	"io"
)

// SshExecStream represents a live, non-PTY SSH exec channel with raw stdin/stdout/stderr
// streams used by the Remote Daemon SSH transport (F-49).
type SshExecStream struct {
	Stdin  io.WriteCloser
	Stdout io.Reader
	Stderr io.Reader
	Wait   func() error
	Close  func() error
}

// SshStreamStarter is an optional interface implemented by SshTransport backends
// that support long-lived non-PTY exec channels (F-49).
type SshStreamStarter interface {
	ExecStream(ctx context.Context, sessionID string, command string) (*SshExecStream, error)
}

// OpsHostSnapshot aggregates all active operational endpoints running on the active backend host.
type OpsHostSnapshot struct {
	Origin      string                   `json:"origin"` // "local"
	SessionID   string                   `json:"sessionId,omitempty"`
	Label       string                   `json:"label"`
	Hostname    string                   `json:"hostname,omitempty"`
	IP          string                   `json:"ip,omitempty"`
	Active      bool                     `json:"active"`
	Listeners   []ManagedListenerInfo    `json:"listeners"`
	FileServers []FileTransferServerInfo `json:"fileServers"`
	Pivots      []PivotInstanceInfo      `json:"pivots"`
}

// GlobalOpsOverview reports live operational services running on the active backend (Local Workstation or Remote Daemon).
type GlobalOpsOverview struct {
	ActiveMode      string            `json:"activeMode"`
	ActiveSessionID string            `json:"activeSessionId,omitempty"`
	Local           OpsHostSnapshot   `json:"local"`
	Agents          []OpsHostSnapshot `json:"agents"`
}
