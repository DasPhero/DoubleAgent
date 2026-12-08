package main

import (
	"context"
	"errors"
	"os"
	goruntime "runtime"
)

// isRemoteDisplayEnvironment detects remote desktop sessions (such as xrdp on Linux)
// or missing/unreadable DRI GPU render nodes where WebKit2GTK hardware compositing
// degrades to slow CPU software OpenGL.
// Set DOUBLEAGENT_RDP_MODE=1 to force-enable or DOUBLEAGENT_RDP_MODE=0 to force-disable.
func isRemoteDisplayEnvironment() bool {
	if v := os.Getenv("DOUBLEAGENT_RDP_MODE"); v != "" {
		return v == "1" || v == "true" || v == "TRUE"
	}
	if goruntime.GOOS != "linux" {
		return false
	}
	if os.Getenv("XRDP_SESSION") != "" || os.Getenv("XRDP_SOCKET_PATH") != "" {
		return true
	}
	f, err := os.OpenFile("/dev/dri/renderD128", os.O_RDWR, 0)
	if err != nil {
		return true
	}
	_ = f.Close()
	return false
}

// UIFileFilter describes a file dialog filter independently of Wails runtime types.
type UIFileFilter struct {
	DisplayName string
	Pattern     string
}

// UIHost abstracts the minimal OS GUI interactions used by App so the exact same
// App backend can run both inside the Wails desktop shell and inside the pure-Go
// headless remote daemon (-tags daemon, CGO_ENABLED=0) (F-49, ADR-0010).
type UIHost interface {
	EmitEvent(ctx context.Context, eventName string, optionalData ...interface{})
	ClipboardGetText(ctx context.Context) (string, error)
	OpenFileDialog(ctx context.Context, title string, filters []UIFileFilter) (string, error)
	OpenDirectoryDialog(ctx context.Context, title string) (string, error)
	SaveFileDialog(ctx context.Context, title string, defaultFilename string, filters []UIFileFilter) (string, error)
}

var errHeadlessDialogUnavailable = errors.New("native OS dialogs are unavailable in headless remote daemon mode")

type headlessUIHost struct {
	emit EventEmitter
}

func (h *headlessUIHost) EmitEvent(ctx context.Context, eventName string, optionalData ...interface{}) {
	if h.emit != nil {
		h.emit(ctx, eventName, optionalData...)
	}
}

func (h *headlessUIHost) ClipboardGetText(_ context.Context) (string, error) {
	return "", nil
}

func (h *headlessUIHost) OpenFileDialog(_ context.Context, _ string, _ []UIFileFilter) (string, error) {
	return "", errHeadlessDialogUnavailable
}

func (h *headlessUIHost) OpenDirectoryDialog(_ context.Context, _ string) (string, error) {
	return "", errHeadlessDialogUnavailable
}

func (h *headlessUIHost) SaveFileDialog(_ context.Context, _ string, _ string, _ []UIFileFilter) (string, error) {
	return "", errHeadlessDialogUnavailable
}
