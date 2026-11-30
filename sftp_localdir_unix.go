//go:build !windows

package main

import (
	"os"
	"path/filepath"
)

// defaultSftpLocalDir returns the initial local directory for the SFTP browser (F-12):
// the user's Home directory on Unix/Linux/macOS.
func defaultSftpLocalDir() string {
	if home, err := os.UserHomeDir(); err == nil && home != "" {
		return home
	}
	if abs, err := filepath.Abs("."); err == nil && abs != "" {
		return abs
	}
	return "."
}
