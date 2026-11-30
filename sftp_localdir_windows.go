//go:build windows

package main

import (
	"os"
	"path/filepath"
	"strings"

	"golang.org/x/sys/windows"
)

func isExistingDir(p string) bool {
	if strings.TrimSpace(p) == "" {
		return false
	}
	info, err := os.Stat(p)
	return err == nil && info.IsDir()
}

// defaultSftpLocalDir returns the initial local directory for the SFTP browser (F-12):
// on Windows, the user's Desktop (resolving FOLDERID_Desktop so OneDrive / custom
// Desktop redirection works cleanly), falling back to OneDrive/Desktop, Home/Desktop, then Home.
func defaultSftpLocalDir() string {
	if desktop, err := windows.KnownFolderPath(windows.FOLDERID_Desktop, 0); err == nil && isExistingDir(desktop) {
		return desktop
	}
	if oneDrive := strings.TrimSpace(os.Getenv("OneDrive")); oneDrive != "" {
		if candidate := filepath.Join(oneDrive, "Desktop"); isExistingDir(candidate) {
			return candidate
		}
	}
	if home, err := os.UserHomeDir(); err == nil && home != "" {
		if candidate := filepath.Join(home, "OneDrive", "Desktop"); isExistingDir(candidate) {
			return candidate
		}
		if candidate := filepath.Join(home, "Desktop"); isExistingDir(candidate) {
			return candidate
		}
		return home
	}
	if abs, err := filepath.Abs("."); err == nil && abs != "" {
		return abs
	}
	return "."
}
