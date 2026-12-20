//go:build !windows && !linux
// +build !windows,!linux

package serial

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"sort"
	"sync"

	"doubleagent/backend/core"
)

type otherSerialPort struct {
	id     string
	cfg    core.SerialConfig
	file   *os.File
	mu     sync.Mutex
	closed bool
}

func (p *otherSerialPort) ID() string               { return p.id }
func (p *otherSerialPort) Config() core.SerialConfig { return p.cfg }

func (p *otherSerialPort) Read(b []byte) (int, error) {
	p.mu.Lock()
	if p.closed {
		p.mu.Unlock()
		return 0, errors.New("serial port closed")
	}
	f := p.file
	p.mu.Unlock()
	return f.Read(b)
}

func (p *otherSerialPort) Write(b []byte) (int, error) {
	p.mu.Lock()
	if p.closed {
		p.mu.Unlock()
		return 0, errors.New("serial port closed")
	}
	f := p.file
	p.mu.Unlock()
	return f.Write(b)
}

func (p *otherSerialPort) SetDTR(_ bool) error { return nil }
func (p *otherSerialPort) SetRTS(_ bool) error { return nil }
func (p *otherSerialPort) SendBreak() error    { return nil }

func (p *otherSerialPort) Close() error {
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.closed {
		return nil
	}
	p.closed = true
	if p.file != nil {
		return p.file.Close()
	}
	return nil
}

func listPlatformPorts() ([]core.SerialPortInfo, error) {
	matches, _ := filepath.Glob("/dev/cu.*")
	var ports []core.SerialPortInfo
	for _, m := range matches {
		ports = append(ports, core.SerialPortInfo{
			Port:         m,
			Description:  fmt.Sprintf("Serial Device (%s)", filepath.Base(m)),
			Manufacturer: "System Device",
			HardwareID:   m,
			DeviceType:   "Serial Device",
			IsUSB:        true,
			IsConnected:  true,
		})
	}
	sort.Slice(ports, func(i, j int) bool { return ports[i].Port < ports[j].Port })
	return ports, nil
}

func openPlatformPort(_ context.Context, cfg core.SerialConfig) (Port, error) {
	f, err := os.OpenFile(cfg.Port, os.O_RDWR, 0)
	if err != nil {
		return nil, fmt.Errorf("open serial port %s: %w", cfg.Port, err)
	}
	randBytes := make([]byte, 8)
	_, _ = rand.Read(randBytes)
	return &otherSerialPort{
		id:   "serial-" + hex.EncodeToString(randBytes),
		cfg:  cfg,
		file: f,
	}, nil
}
