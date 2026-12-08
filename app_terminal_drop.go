package main

import (
	"bytes"
	"context"
	"encoding/base64"
	"errors"
	"fmt"
	"net/url"
	"os"
	"path"
	"path/filepath"
	"strings"
	"time"

	"doubleagent/backend/core"
)

const maxDroppedFileBytes = 256 * 1024 * 1024 // 256 MiB safety cap per dropped file

type activeDroppedUpload struct {
	uploadID     string
	sessionID    string
	mode         string // "local" | "ssh" | "remote-pty"
	sftpOwnerID  string // session ID owning the SFTP transport (for ssh / remote-pty)
	destDir      string
	fileName     string
	tmpPath      string
	file         *os.File
	bytesWritten int64
}

func (u *activeDroppedUpload) cleanup() {
	if u == nil {
		return
	}
	if u.file != nil {
		_ = u.file.Close()
		u.file = nil
	}
	if u.tmpPath != "" {
		_ = os.Remove(u.tmpPath)
		u.tmpPath = ""
	}
}

func sanitizeDroppedFileName(raw string) (string, error) {
	normalized := strings.ReplaceAll(strings.TrimSpace(raw), "\\", "/")
	if normalized == "" {
		return "", errors.New("file name is required")
	}
	base := path.Base(normalized)
	if base == "" || base == "." || base == ".." || strings.ContainsAny(base, "/\\") {
		return "", fmt.Errorf("invalid file name %q", raw)
	}
	for _, r := range base {
		if r < 0x20 || r == 0x7f {
			return "", fmt.Errorf("file name %q contains control characters", raw)
		}
	}
	return base, nil
}

// extractLastOSC7Path scans raw terminal output for OSC 7 directory reports
// (`\x1b]7;file://host/path\x07` or `\x1b]7;file://host/path\x1b\\`) and returns
// the last valid decoded path seen in the chunk.
func extractLastOSC7Path(raw []byte) string {
	prefix := []byte("\x1b]7;")
	if !bytes.Contains(raw, prefix) {
		return ""
	}
	lastPath := ""
	idx := 0
	for idx < len(raw) {
		pos := bytes.Index(raw[idx:], prefix)
		if pos == -1 {
			break
		}
		start := idx + pos + len(prefix)
		end := -1
		advance := 0
		for j := start; j < len(raw); j++ {
			if raw[j] == 0x07 {
				end = j
				advance = 1
				break
			}
			if raw[j] == 0x1b && j+1 < len(raw) && raw[j+1] == '\\' {
				end = j
				advance = 2
				break
			}
		}
		if end == -1 {
			break
		}
		uriStr := strings.TrimSpace(string(raw[start:end]))
		if parsed := parseOSC7URI(uriStr); parsed != "" {
			lastPath = parsed
		}
		idx = end + advance
	}
	return lastPath
}

func parseOSC7URI(uriStr string) string {
	if uriStr == "" || strings.ContainsRune(uriStr, '\x00') {
		return ""
	}
	if strings.HasPrefix(uriStr, "file://") {
		u, err := url.Parse(uriStr)
		if err != nil {
			return ""
		}
		decoded, err := url.PathUnescape(u.Path)
		if err != nil {
			decoded = u.Path
		}
		decoded = strings.TrimSpace(decoded)
		if decoded == "" || strings.ContainsRune(decoded, '\x00') {
			return ""
		}
		return decoded
	}
	if strings.HasPrefix(uriStr, "/") {
		return uriStr
	}
	return ""
}

func (a *App) recordSessionOSC7(sessionID string, chunk []byte) {
	cwd := extractLastOSC7Path(chunk)
	if cwd == "" {
		return
	}
	a.mu.Lock()
	if a.sessionCwd == nil {
		a.sessionCwd = make(map[string]string)
	}
	a.sessionCwd[sessionID] = cwd
	a.mu.Unlock()
}

func expandLocalDropDir(dir string) string {
	trimmed := strings.TrimSpace(dir)
	if trimmed == "" || trimmed == "~" {
		if home, err := os.UserHomeDir(); err == nil && home != "" {
			return home
		}
		return "."
	}
	if strings.HasPrefix(trimmed, "~/") || strings.HasPrefix(trimmed, `~\`) {
		if home, err := os.UserHomeDir(); err == nil && home != "" {
			return filepath.Join(home, trimmed[2:])
		}
	}
	return trimmed
}

func joinRemoteDropPath(destDir, safeName string) string {
	d := strings.TrimSpace(destDir)
	if d == "" || d == "~" || d == "." {
		return safeName
	}
	if strings.HasPrefix(d, "~/") {
		rel := strings.TrimPrefix(d, "~/")
		if rel == "" {
			return safeName
		}
		return path.Join(rel, safeName)
	}
	return path.Join(d, safeName)
}

func (a *App) lookupSavedHostInitialDir(hostID string) string {
	if hostID == "" || a.vaultStore == nil {
		return ""
	}
	payload, err := a.vaultStore.GetPayload()
	if err != nil {
		return ""
	}
	resolved, err := core.ResolveEffectiveHost(hostID, payload)
	if err != nil {
		return ""
	}
	return strings.TrimSpace(resolved.InitialDir)
}

// GetSessionWorkingDir resolves the live destination directory for dropping files directly
// onto a terminal pane: /proc/<pid>/cwd for local/remote-daemon Linux PTYs, OSC-7 CWD or
// SFTP home for SSH sessions, and owning-SSH SFTP for F-46 remote companion PTYs.
func (a *App) GetSessionWorkingDir(sessionID string, fallbackCwd string) core.SessionWorkingDirInfo {
	sessionID = strings.TrimSpace(sessionID)
	fallbackCwd = strings.TrimSpace(fallbackCwd)

	a.mu.Lock()
	locSess, isLocal := a.localSessions[sessionID]
	_, isSSH := a.activeStreams[sessionID]
	remoteOwner, isRemotePty := a.remotePtys[sessionID]
	var remoteAgentHome string
	if isRemotePty {
		if info, ok := a.remoteAgentInfos[remoteOwner]; ok {
			remoteAgentHome = info.HomeDir
		}
	}
	osc7Cwd := a.sessionCwd[sessionID]
	hostID := a.sessionHostID[sessionID]
	a.mu.Unlock()

	if isLocal && locSess != nil {
		if cwd, err := locSess.CurrentWorkingDir(); err == nil && strings.TrimSpace(cwd) != "" {
			return core.SessionWorkingDirInfo{
				Path:    cwd,
				Source:  "proc",
				CanDrop: true,
				Exact:   true,
			}
		}
		if osc7Cwd != "" {
			return core.SessionWorkingDirInfo{
				Path:    osc7Cwd,
				Source:  "osc7",
				CanDrop: true,
				Exact:   true,
			}
		}
		if fallbackCwd != "" {
			return core.SessionWorkingDirInfo{
				Path:    expandLocalDropDir(fallbackCwd),
				Source:  "terminal-cwd",
				CanDrop: true,
				Exact:   true,
			}
		}
		return core.SessionWorkingDirInfo{
			Path:    expandLocalDropDir("~"),
			Source:  "home",
			CanDrop: true,
			Exact:   false,
		}
	}

	if isSSH {
		if osc7Cwd != "" {
			return core.SessionWorkingDirInfo{
				Path:    osc7Cwd,
				Source:  "osc7",
				CanDrop: true,
				Exact:   true,
			}
		}
		if fallbackCwd != "" && (strings.HasPrefix(fallbackCwd, "/") || strings.HasPrefix(fallbackCwd, "~")) {
			return core.SessionWorkingDirInfo{
				Path:    fallbackCwd,
				Source:  "terminal-cwd",
				CanDrop: true,
				Exact:   true,
			}
		}
		if initDir := a.lookupSavedHostInitialDir(hostID); initDir != "" {
			return core.SessionWorkingDirInfo{
				Path:    initDir,
				Source:  "initial-dir",
				CanDrop: true,
				Exact:   false,
			}
		}
		return core.SessionWorkingDirInfo{
			Path:    "~",
			Source:  "sftp-home",
			CanDrop: true,
			Exact:   false,
		}
	}

	if isRemotePty && remoteOwner != "" {
		if osc7Cwd != "" {
			return core.SessionWorkingDirInfo{
				Path:    osc7Cwd,
				Source:  "osc7",
				CanDrop: true,
				Exact:   true,
			}
		}
		if fallbackCwd != "" && (strings.HasPrefix(fallbackCwd, "/") || strings.HasPrefix(fallbackCwd, "~")) {
			return core.SessionWorkingDirInfo{
				Path:    fallbackCwd,
				Source:  "terminal-cwd",
				CanDrop: true,
				Exact:   true,
			}
		}
		if remoteAgentHome != "" {
			return core.SessionWorkingDirInfo{
				Path:    remoteAgentHome,
				Source:  "home",
				CanDrop: true,
				Exact:   false,
			}
		}
		return core.SessionWorkingDirInfo{
			Path:    "~",
			Source:  "sftp-home",
			CanDrop: true,
			Exact:   false,
		}
	}

	return core.SessionWorkingDirInfo{
		Path:    "",
		Source:  "unsupported",
		CanDrop: false,
		Exact:   false,
	}
}

// UploadDroppedFileChunkToSession receives base64-encoded chunks of a file dragged onto a
// terminal pane and atomically places the completed file into that session's live working
// directory (direct filesystem on local/remote-daemon PTYs, or SFTP for SSH / F-46 sessions).
func (a *App) UploadDroppedFileChunkToSession(
	uploadID string,
	sessionID string,
	fileName string,
	fallbackCwd string,
	dataBase64 string,
	chunkIndex int,
	isFinal bool,
) (core.TerminalFileDropResult, error) {
	uploadID = strings.TrimSpace(uploadID)
	sessionID = strings.TrimSpace(sessionID)
	if uploadID == "" {
		return core.TerminalFileDropResult{}, errors.New("uploadId is required")
	}
	if sessionID == "" {
		return core.TerminalFileDropResult{}, errors.New("sessionId is required")
	}

	var chunkBytes []byte
	if dataBase64 != "" {
		decoded, err := base64.StdEncoding.DecodeString(dataBase64)
		if err != nil {
			a.abortDroppedUpload(uploadID)
			return core.TerminalFileDropResult{}, fmt.Errorf("decode chunk %d: %w", chunkIndex, err)
		}
		chunkBytes = decoded
	}

	a.mu.Lock()
	if a.droppedUploads == nil {
		a.droppedUploads = make(map[string]*activeDroppedUpload)
	}
	upload := a.droppedUploads[uploadID]
	a.mu.Unlock()

	if chunkIndex == 0 {
		if upload != nil {
			a.abortDroppedUpload(uploadID)
		}
		safeName, err := sanitizeDroppedFileName(fileName)
		if err != nil {
			return core.TerminalFileDropResult{}, err
		}
		cwdInfo := a.GetSessionWorkingDir(sessionID, fallbackCwd)
		if !cwdInfo.CanDrop {
			return core.TerminalFileDropResult{}, errors.New("drag-and-drop file upload is only supported on shell and SSH terminal panes")
		}

		a.mu.Lock()
		_, isLocal := a.localSessions[sessionID]
		_, isSSH := a.activeStreams[sessionID]
		remoteOwner, isRemotePty := a.remotePtys[sessionID]
		a.mu.Unlock()

		var mode string
		var sftpOwner string
		var destDir string
		var tmpFile *os.File

		switch {
		case isLocal:
			mode = "local"
			destDir = expandLocalDropDir(cwdInfo.Path)
			info, statErr := os.Stat(destDir)
			if statErr != nil || !info.IsDir() {
				return core.TerminalFileDropResult{}, fmt.Errorf("destination directory %q is not accessible", destDir)
			}
			tmpFile, err = os.CreateTemp(destDir, ".da-drop-*.tmp")
			if err != nil {
				return core.TerminalFileDropResult{}, fmt.Errorf("cannot write to %q: %w", destDir, err)
			}
		case isSSH:
			mode = "ssh"
			sftpOwner = sessionID
			destDir = cwdInfo.Path
			tmpFile, err = os.CreateTemp("", "da-ssh-drop-*.tmp")
			if err != nil {
				return core.TerminalFileDropResult{}, fmt.Errorf("create staging temp file: %w", err)
			}
		case isRemotePty && remoteOwner != "":
			mode = "remote-pty"
			sftpOwner = remoteOwner
			destDir = cwdInfo.Path
			tmpFile, err = os.CreateTemp("", "da-agent-drop-*.tmp")
			if err != nil {
				return core.TerminalFileDropResult{}, fmt.Errorf("create staging temp file: %w", err)
			}
		default:
			return core.TerminalFileDropResult{}, core.ErrSessionNotFound
		}

		upload = &activeDroppedUpload{
			uploadID:    uploadID,
			sessionID:   sessionID,
			mode:        mode,
			sftpOwnerID: sftpOwner,
			destDir:     destDir,
			fileName:    safeName,
			tmpPath:     tmpFile.Name(),
			file:        tmpFile,
		}
		a.mu.Lock()
		a.droppedUploads[uploadID] = upload
		a.mu.Unlock()
	} else if upload == nil {
		return core.TerminalFileDropResult{}, fmt.Errorf("upload %q not initialized", uploadID)
	}

	if upload.bytesWritten+int64(len(chunkBytes)) > maxDroppedFileBytes {
		a.abortDroppedUpload(uploadID)
		return core.TerminalFileDropResult{}, fmt.Errorf("file exceeds maximum drop size of %d MiB", maxDroppedFileBytes/(1024*1024))
	}

	if len(chunkBytes) > 0 {
		n, err := upload.file.Write(chunkBytes)
		if err != nil {
			a.abortDroppedUpload(uploadID)
			return core.TerminalFileDropResult{}, fmt.Errorf("write chunk %d: %w", chunkIndex, err)
		}
		upload.bytesWritten += int64(n)
	}

	if !isFinal {
		return core.TerminalFileDropResult{
			UploadID:     upload.uploadID,
			DestDir:      upload.destDir,
			FileName:     upload.fileName,
			BytesWritten: upload.bytesWritten,
			Done:         false,
		}, nil
	}

	// Finalize upload cleanly
	a.mu.Lock()
	delete(a.droppedUploads, uploadID)
	a.mu.Unlock()

	if err := upload.file.Close(); err != nil {
		upload.file = nil
		upload.cleanup()
		return core.TerminalFileDropResult{}, fmt.Errorf("close temp file: %w", err)
	}
	upload.file = nil

	if upload.mode == "local" {
		_ = os.Chmod(upload.tmpPath, 0o644)
		finalPath := filepath.Join(upload.destDir, upload.fileName)
		if err := os.Rename(upload.tmpPath, finalPath); err != nil {
			upload.cleanup()
			return core.TerminalFileDropResult{}, fmt.Errorf("place file at %q: %w", finalPath, err)
		}
		upload.tmpPath = ""
		return core.TerminalFileDropResult{
			UploadID:     upload.uploadID,
			DestPath:     finalPath,
			DestDir:      upload.destDir,
			FileName:     upload.fileName,
			BytesWritten: upload.bytesWritten,
			Done:         true,
		}, nil
	}

	// SSH or F-46 remote-pty: stream staged temp file via SFTP on the owning SSH session
	defer upload.cleanup()
	sftpClient, err := a.getOrOpenSftp(upload.sftpOwnerID)
	if err != nil {
		return core.TerminalFileDropResult{}, fmt.Errorf("open SFTP channel for drop upload: %w", err)
	}
	remoteDest := joinRemoteDropPath(upload.destDir, upload.fileName)
	baseCtx := a.ctx
	if baseCtx == nil {
		baseCtx = context.Background()
	}
	uploadCtx, cancel := context.WithTimeout(baseCtx, 5*time.Minute)
	defer cancel()
	if err := sftpClient.Upload(uploadCtx, upload.tmpPath, remoteDest, nil); err != nil {
		return core.TerminalFileDropResult{}, fmt.Errorf("upload %q to %q via SFTP: %w", upload.fileName, remoteDest, err)
	}

	displayDest := remoteDest
	if upload.destDir == "~" || upload.destDir == "" {
		displayDest = "~/" + upload.fileName
	}
	return core.TerminalFileDropResult{
		UploadID:     upload.uploadID,
		DestPath:     displayDest,
		DestDir:      upload.destDir,
		FileName:     upload.fileName,
		BytesWritten: upload.bytesWritten,
		Done:         true,
	}, nil
}

func (a *App) abortDroppedUpload(uploadID string) {
	a.mu.Lock()
	u := a.droppedUploads[uploadID]
	delete(a.droppedUploads, uploadID)
	a.mu.Unlock()
	u.cleanup()
}
