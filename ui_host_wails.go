//go:build !daemon

package main

import (
	"context"

	"github.com/wailsapp/wails/v2/pkg/runtime"
)

type wailsUIHost struct{}

func defaultUIHost() UIHost {
	return &wailsUIHost{}
}

func (wailsUIHost) EmitEvent(ctx context.Context, eventName string, optionalData ...interface{}) {
	runtime.EventsEmit(ctx, eventName, optionalData...)
}

func (wailsUIHost) ClipboardGetText(ctx context.Context) (string, error) {
	return runtime.ClipboardGetText(ctx)
}

func (wailsUIHost) OpenFileDialog(ctx context.Context, title string, filters []UIFileFilter) (string, error) {
	wf := make([]runtime.FileFilter, 0, len(filters))
	for _, f := range filters {
		wf = append(wf, runtime.FileFilter{DisplayName: f.DisplayName, Pattern: f.Pattern})
	}
	return runtime.OpenFileDialog(ctx, runtime.OpenDialogOptions{
		Title:   title,
		Filters: wf,
	})
}

func (wailsUIHost) OpenDirectoryDialog(ctx context.Context, title string) (string, error) {
	return runtime.OpenDirectoryDialog(ctx, runtime.OpenDialogOptions{
		Title: title,
	})
}

func (wailsUIHost) SaveFileDialog(ctx context.Context, title string, defaultFilename string, filters []UIFileFilter) (string, error) {
	wf := make([]runtime.FileFilter, 0, len(filters))
	for _, f := range filters {
		wf = append(wf, runtime.FileFilter{DisplayName: f.DisplayName, Pattern: f.Pattern})
	}
	return runtime.SaveFileDialog(ctx, runtime.SaveDialogOptions{
		Title:           title,
		DefaultFilename: defaultFilename,
		Filters:         wf,
	})
}
