package core

import (
	"bufio"
	"bytes"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"
)

var (
	// ansiEscapeRegex strips CSI, OSC, and 2-byte escape sequences so log files remain human-readable.
	ansiEscapeRegex = regexp.MustCompile(`\x1b\[[0-9;?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b[@-_]`)

	// passwordPromptRegex matches common password, passphrase, PIN, and 2FA prompts (case-insensitive)
	// so password-echo or credential input is never recorded (Spec Line 131 & 153, F-21).
	passwordPromptRegex = regexp.MustCompile(`(?i)(?:password|passphrase|passcode|pin|verification code|one-time code|totp code|enter secret|\[sudo\] password)[^:\r\n]*:\s*$`)

	logFileIDRegex         = regexp.MustCompile(`(?:^|_)(log-\d+-\d+)\.log$`)
	logHeaderRegex         = regexp.MustCompile(`^\[(\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2})(?:\.\d+)?\] --- Session Log Started: (.+) \(Session: ([^)]+)\) ---$`)
	logFooterRegex         = regexp.MustCompile(`^\[(\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2})(?:\.\d+)?\] --- Session Log Ended ---$`)
	logFilenamePrefixRegex = regexp.MustCompile(`^\d{8}_\d{6}_`)
)

// StripANSI removes terminal escape sequences and control characters (except \n and \t) from s.
func StripANSI(s string) string {
	cleaned := ansiEscapeRegex.ReplaceAllString(s, "")
	cleaned = strings.ReplaceAll(cleaned, "\r\n", "\n")
	cleaned = strings.ReplaceAll(cleaned, "\r", "")
	var b strings.Builder
	b.Grow(len(cleaned))
	for _, r := range cleaned {
		if r == '\n' || r == '\t' || r >= 0x20 {
			b.WriteRune(r)
		}
	}
	return b.String()
}

// IsPasswordPromptLine returns true if the terminal output tail looks like an interactive password/passphrase prompt.
func IsPasswordPromptLine(text string) bool {
	cleaned := StripANSI(text)
	lines := strings.Split(cleaned, "\n")
	lastLine := strings.TrimSpace(lines[len(lines)-1])
	if lastLine == "" && len(lines) > 1 {
		lastLine = strings.TrimSpace(lines[len(lines)-2])
	}
	return passwordPromptRegex.MatchString(lastLine)
}

type terminalLineBuffer struct {
	chars []rune
	col   int
}

type activeSessionLogger struct {
	record         SessionLogRecord
	file           *os.File
	writer         *bufio.Writer
	lineBuf        terminalLineBuffer
	echoSuppressed bool
	secrets        []string
	nowFunc        func() time.Time
}

func lineEndsWithColon(chars []rune) bool {
	for i := len(chars) - 1; i >= 0; i-- {
		if chars[i] == ' ' || chars[i] == '\t' {
			continue
		}
		return chars[i] == ':'
	}
	return false
}

func (l *activeSessionLogger) writeLine(line string, nowTs string) {
	line = redactSecrets(line, l.secrets)
	if strings.TrimSpace(line) == "" {
		return
	}
	formatted := fmt.Sprintf("[%s] %s\n", nowTs, line)
	n, _ := l.writer.WriteString(formatted)
	l.record.ByteCount += int64(n)
	l.record.LineCount++
}

func (l *activeSessionLogger) feedChunk(chunk string) {
	runes := []rune(chunk)
	n := len(runes)
	i := 0
	nowTs := l.nowFunc().UTC().Format("2006-01-02 15:04:05.000")

	for i < n {
		r := runes[i]

		// 1. ANSI escape sequences
		if r == 0x1b {
			i++
			if i >= n {
				break
			}
			next := runes[i]
			if next == '[' {
				// CSI sequence: parse until final byte (0x40 - 0x7E)
				i++
				startParam := i
				for i < n && (runes[i] < 0x40 || runes[i] > 0x7E) {
					i++
				}
				if i < n {
					finalByte := runes[i]
					paramStr := string(runes[startParam:i])
					i++

					switch finalByte {
					case 'K':
						// Erase in line
						switch paramStr {
						case "", "0":
							// Erase from cursor to end of line
							if l.lineBuf.col < len(l.lineBuf.chars) {
								l.lineBuf.chars = l.lineBuf.chars[:l.lineBuf.col]
							}
						case "1":
							// Erase from start to cursor
							for k := 0; k < l.lineBuf.col && k < len(l.lineBuf.chars); k++ {
								l.lineBuf.chars[k] = ' '
							}
						case "2":
							// Erase entire line
							l.lineBuf.chars = l.lineBuf.chars[:0]
							l.lineBuf.col = 0
						}
					case 'D':
						count := 1
						if paramStr != "" {
							if c, err := strconv.Atoi(paramStr); err == nil && c > 0 {
								count = c
							}
						}
						l.lineBuf.col -= count
						if l.lineBuf.col < 0 {
							l.lineBuf.col = 0
						}
					case 'C':
						count := 1
						if paramStr != "" {
							if c, err := strconv.Atoi(paramStr); err == nil && c > 0 {
								count = c
							}
						}
						l.lineBuf.col += count
					case 'G':
						col := 1
						if paramStr != "" {
							if c, err := strconv.Atoi(paramStr); err == nil && c > 0 {
								col = c
							}
						}
						l.lineBuf.col = col - 1
						if l.lineBuf.col < 0 {
							l.lineBuf.col = 0
						}
					}
				}
				continue
			} else if next == ']' {
				// OSC sequence: consume until BEL (0x07) or ST (\x1b\)
				i++
				for i < n {
					if runes[i] == 0x07 {
						i++
						break
					}
					if runes[i] == 0x1b && i+1 < n && runes[i+1] == '\\' {
						i += 2
						break
					}
					i++
				}
				continue
			} else if next >= 0x40 && next <= 0x5F {
				i++
				continue
			}
			continue
		}

		// 2. Control characters
		if r == '\r' {
			i++
			if i < n && runes[i] == '\n' {
				i++
				if l.echoSuppressed {
					l.echoSuppressed = false
					l.lineBuf.chars = l.lineBuf.chars[:0]
					l.lineBuf.col = 0
				} else {
					line := strings.TrimRight(string(l.lineBuf.chars), " \t\r")
					l.writeLine(line, nowTs)
					l.lineBuf.chars = l.lineBuf.chars[:0]
					l.lineBuf.col = 0
				}
				continue
			}
			// Lone CR: return cursor to beginning of line (subsequent characters overwrite line)
			l.lineBuf.col = 0
			continue
		}

		if r == '\n' {
			i++
			if l.echoSuppressed {
				l.echoSuppressed = false
				l.lineBuf.chars = l.lineBuf.chars[:0]
				l.lineBuf.col = 0
			} else {
				line := strings.TrimRight(string(l.lineBuf.chars), " \t\r")
				l.writeLine(line, nowTs)
				l.lineBuf.chars = l.lineBuf.chars[:0]
				l.lineBuf.col = 0
			}
			continue
		}

		if r == 0x08 || r == 0x7F {
			// Backspace / DEL
			i++
			if l.lineBuf.col > 0 {
				l.lineBuf.col--
				if l.lineBuf.col < len(l.lineBuf.chars) {
					l.lineBuf.chars = append(l.lineBuf.chars[:l.lineBuf.col], l.lineBuf.chars[l.lineBuf.col+1:]...)
				}
			}
			continue
		}

		if r == '\t' {
			i++
			if !l.echoSuppressed {
				nextTab := (l.lineBuf.col/8 + 1) * 8
				for l.lineBuf.col < nextTab {
					if l.lineBuf.col < len(l.lineBuf.chars) {
						l.lineBuf.chars[l.lineBuf.col] = ' '
					} else {
						l.lineBuf.chars = append(l.lineBuf.chars, ' ')
					}
					l.lineBuf.col++
				}
			}
			continue
		}

		// Printable character
		i++
		if r >= 0x20 {
			if l.echoSuppressed {
				continue
			}
			wroteInsideLine := l.lineBuf.col < len(l.lineBuf.chars)
			for len(l.lineBuf.chars) < l.lineBuf.col {
				l.lineBuf.chars = append(l.lineBuf.chars, ' ')
			}
			if l.lineBuf.col < len(l.lineBuf.chars) {
				l.lineBuf.chars[l.lineBuf.col] = r
			} else {
				l.lineBuf.chars = append(l.lineBuf.chars, r)
			}
			l.lineBuf.col++

			if r == ':' || (wroteInsideLine && lineEndsWithColon(l.lineBuf.chars)) {
				tail := l.lineBuf.chars
				if len(tail) > 512 {
					tail = tail[len(tail)-512:]
				}
				if passwordPromptRegex.MatchString(strings.TrimSpace(string(tail))) {
					currText := strings.TrimSpace(string(l.lineBuf.chars))
					l.writeLine(currText+" [PASSWORD ECHO SUPPRESSED]", nowTs)
					l.echoSuppressed = true
					l.lineBuf.chars = l.lineBuf.chars[:0]
					l.lineBuf.col = 0
				}
			}
		}
	}
}

type diskLogMeta struct {
	size        int64
	modUnixNano int64
}

// SessionLogManager manages per-session timestamped log files and enforces password-echo redaction (F-21).
type SessionLogManager struct {
	mu          sync.Mutex
	logDir      string
	activeBySID map[string]*activeSessionLogger
	recordsByID map[string]SessionLogRecord
	diskMeta    map[string]diskLogMeta
	seq         int64
	nowFunc     func() time.Time
}

// NewSessionLogManager creates a SessionLogManager storing `.log` files in logDir and loads existing recordings from disk.
func NewSessionLogManager(logDir string) *SessionLogManager {
	if logDir == "" {
		logDir = filepath.Join(os.TempDir(), "doubleagent-logs")
	}
	_ = os.MkdirAll(logDir, 0o700)
	mgr := &SessionLogManager{
		logDir:      logDir,
		activeBySID: make(map[string]*activeSessionLogger),
		recordsByID: make(map[string]SessionLogRecord),
		diskMeta:    make(map[string]diskLogMeta),
		nowFunc:     time.Now,
	}
	mgr.syncFromDiskLocked()
	return mgr
}

func extractLogIDFromFilename(name string) string {
	if m := logFileIDRegex.FindStringSubmatch(strings.ToLower(name)); m != nil {
		return m[1]
	}
	return "file-" + strings.TrimSuffix(name, filepath.Ext(name))
}

func fallbackHostLabelFromFilename(name string) string {
	ext := filepath.Ext(name)
	base := strings.TrimSuffix(name, ext)
	if m := logFileIDRegex.FindStringSubmatchIndex(strings.ToLower(name)); m != nil {
		// Strip trailing _log-<ts>-<seq> (or exact log-<ts>-<seq>) before removing timestamp prefix.
		idStart := m[2]
		if idStart > 0 && name[idStart-1] == '_' {
			base = name[:idStart-1]
		} else {
			base = name[:idStart]
		}
	}
	base = logFilenamePrefixRegex.ReplaceAllString(base, "")
	if base == "" {
		return strings.TrimSuffix(name, ext)
	}
	return base
}

func inspectDiskLogFile(filePath, fileName string, info os.FileInfo, logID string) (SessionLogRecord, error) {
	f, err := os.Open(filePath)
	if err != nil {
		return SessionLogRecord{}, err
	}
	defer f.Close()

	const (
		readBufSize    = 32 * 1024
		maxFirstLine   = 4096
		maxTailBufSize = 256
	)
	buf := make([]byte, readBufSize)
	var firstLine []byte
	gotFirstLine := false
	var tail []byte
	lineCount := 0
	var lastByte byte
	hasBytes := false

	for {
		n, readErr := f.Read(buf)
		if n > 0 {
			chunk := buf[:n]
			if !gotFirstLine {
				if nl := bytes.IndexByte(chunk, '\n'); nl >= 0 {
					take := nl
					if len(firstLine)+take > maxFirstLine {
						take = maxFirstLine - len(firstLine)
					}
					firstLine = append(firstLine, chunk[:take]...)
					gotFirstLine = true
				} else {
					take := len(chunk)
					if len(firstLine)+take > maxFirstLine {
						take = maxFirstLine - len(firstLine)
						gotFirstLine = true
					}
					firstLine = append(firstLine, chunk[:take]...)
				}
			}

			lineCount += bytes.Count(chunk, []byte{'\n'})
			lastByte = chunk[n-1]
			hasBytes = true

			if len(chunk) >= maxTailBufSize {
				tail = append(tail[:0], chunk[len(chunk)-maxTailBufSize:]...)
			} else {
				tail = append(tail, chunk...)
				if len(tail) > maxTailBufSize {
					copy(tail, tail[len(tail)-maxTailBufSize:])
					tail = tail[:maxTailBufSize]
				}
			}
		}
		if readErr == io.EOF {
			break
		}
		if readErr != nil {
			return SessionLogRecord{}, readErr
		}
	}

	if hasBytes && lastByte != '\n' {
		lineCount++
	}

	startedAt := info.ModTime().UTC().Format("2006-01-02 15:04:05 UTC")
	hostLabel := fallbackHostLabelFromFilename(fileName)
	sessionID := ""
	endedAt := ""

	firstLineStr := strings.TrimRight(string(firstLine), "\r\n")
	if m := logHeaderRegex.FindStringSubmatch(firstLineStr); m != nil {
		startedAt = m[1] + " UTC"
		hostLabel = m[2]
		sessionID = m[3]
	}

	trimmedTail := bytes.TrimRight(tail, "\r\n")
	if len(trimmedTail) > 0 {
		lastLineBytes := trimmedTail
		if nl := bytes.LastIndexByte(trimmedTail, '\n'); nl >= 0 {
			lastLineBytes = trimmedTail[nl+1:]
		}
		lastLine := strings.TrimRight(string(lastLineBytes), "\r")
		if m := logFooterRegex.FindStringSubmatch(lastLine); m != nil {
			endedAt = m[1] + " UTC"
		}
	}

	return SessionLogRecord{
		ID:        logID,
		SessionID: sessionID,
		HostLabel: hostLabel,
		StartedAt: startedAt,
		EndedAt:   endedAt,
		FilePath:  filePath,
		ByteCount: info.Size(),
		LineCount: lineCount,
		Active:    false,
	}, nil
}

func (m *SessionLogManager) syncFromDiskLocked() {
	entries, err := os.ReadDir(m.logDir)
	if err != nil {
		return
	}

	activeIDs := make(map[string]struct{}, len(m.activeBySID))
	for _, logger := range m.activeBySID {
		activeIDs[logger.record.ID] = struct{}{}
	}
	seenIDs := make(map[string]struct{}, len(entries))

	for _, entry := range entries {
		if entry.IsDir() || entry.Type()&os.ModeSymlink != 0 {
			continue
		}
		name := entry.Name()
		if !strings.EqualFold(filepath.Ext(name), ".log") {
			continue
		}
		info, err := entry.Info()
		if err != nil || !info.Mode().IsRegular() {
			continue
		}

		logID := extractLogIDFromFilename(name)
		seenIDs[logID] = struct{}{}
		if _, isActive := activeIDs[logID]; isActive {
			continue
		}

		modNano := info.ModTime().UnixNano()
		if meta, hasMeta := m.diskMeta[logID]; hasMeta && meta.size == info.Size() && meta.modUnixNano == modNano {
			if _, hasRec := m.recordsByID[logID]; hasRec {
				continue
			}
		}

		rec, err := inspectDiskLogFile(filepath.Join(m.logDir, name), name, info, logID)
		if err != nil {
			continue
		}
		m.recordsByID[logID] = rec
		m.diskMeta[logID] = diskLogMeta{
			size:        info.Size(),
			modUnixNano: modNano,
		}
	}

	for id := range m.recordsByID {
		if _, isActive := activeIDs[id]; isActive {
			continue
		}
		if _, seen := seenIDs[id]; !seen {
			delete(m.recordsByID, id)
			delete(m.diskMeta, id)
		}
	}
}

func sanitizeFilenamePart(s string) string {
	s = strings.TrimSpace(s)
	if s == "" {
		return "session"
	}
	var b strings.Builder
	for _, r := range s {
		if (r >= 'a' && r <= 'z') || (r >= 'A' && r <= 'Z') || (r >= '0' && r <= '9') || r == '-' || r == '_' || r == '.' {
			b.WriteRune(r)
		} else {
			b.WriteByte('_')
		}
	}
	res := strings.Trim(b.String(), "_")
	if res == "" {
		return "session"
	}
	return res
}

// StartSession begins recording timestamped output for sessionID (or returns the existing active status).
func (m *SessionLogManager) StartSession(sessionID, hostID, hostLabel string) (SessionLogStatus, error) {
	m.mu.Lock()
	defer m.mu.Unlock()

	if existing, ok := m.activeBySID[sessionID]; ok {
		return SessionLogStatus{
			SessionID: sessionID,
			LogID:     existing.record.ID,
			Active:    true,
			FilePath:  existing.record.FilePath,
			ByteCount: existing.record.ByteCount,
			LineCount: existing.record.LineCount,
		}, nil
	}

	if err := os.MkdirAll(m.logDir, 0o700); err != nil {
		return SessionLogStatus{}, fmt.Errorf("create log dir: %w", err)
	}

	now := m.nowFunc().UTC()
	var logID string
	for {
		m.seq++
		candidate := fmt.Sprintf("log-%d-%d", now.UnixMilli(), m.seq)
		if _, exists := m.recordsByID[candidate]; !exists {
			logID = candidate
			break
		}
	}
	if hostLabel == "" {
		hostLabel = sessionID
	}
	fileName := fmt.Sprintf("%s_%s_%s.log", now.Format("20060102_150405"), sanitizeFilenamePart(hostLabel), logID)
	filePath := filepath.Join(m.logDir, fileName)

	f, err := os.OpenFile(filePath, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0o600)
	if err != nil {
		return SessionLogStatus{}, fmt.Errorf("open session log file: %w", err)
	}

	rec := SessionLogRecord{
		ID:        logID,
		SessionID: sessionID,
		HostID:    hostID,
		HostLabel: hostLabel,
		StartedAt: now.Format("2006-01-02 15:04:05 UTC"),
		FilePath:  filePath,
		Active:    true,
	}

	bw := bufio.NewWriterSize(f, 32*1024)
	header := fmt.Sprintf("[%s] --- Session Log Started: %s (Session: %s) ---\n", now.Format("2006-01-02 15:04:05.000"), hostLabel, sessionID)
	n, _ := bw.WriteString(header)
	_ = bw.Flush()
	rec.ByteCount += int64(n)
	rec.LineCount++

	logger := &activeSessionLogger{
		record:  rec,
		file:    f,
		writer:  bw,
		nowFunc: m.nowFunc,
	}
	m.activeBySID[sessionID] = logger
	m.recordsByID[logID] = rec

	return SessionLogStatus{
		SessionID: sessionID,
		LogID:     rec.ID,
		Active:    true,
		FilePath:  rec.FilePath,
		ByteCount: rec.ByteCount,
		LineCount: rec.LineCount,
	}, nil
}

// RegisterSensitiveValue registers a secret string (e.g. password or 2FA token) for redaction on sessionID.
func (m *SessionLogManager) RegisterSensitiveValue(sessionID, secret string) {
	secret = strings.TrimSpace(secret)
	if secret == "" {
		return
	}
	m.mu.Lock()
	defer m.mu.Unlock()
	if logger, ok := m.activeBySID[sessionID]; ok {
		for _, s := range logger.secrets {
			if s == secret {
				return
			}
		}
		logger.secrets = append(logger.secrets, secret)
	}
}

// SuppressNextEcho arms password-echo suppression on sessionID (e.g. when injecting a password or 2FA code).
func (m *SessionLogManager) SuppressNextEcho(sessionID string) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if logger, ok := m.activeBySID[sessionID]; ok {
		logger.echoSuppressed = true
	}
}

// NotifyInput inspects terminal input for newline completion to disarm password-echo suppression after a prompt.
func (m *SessionLogManager) NotifyInput(sessionID, input string) {
	m.mu.Lock()
	defer m.mu.Unlock()
	logger, ok := m.activeBySID[sessionID]
	if !ok {
		return
	}
	if logger.echoSuppressed && (strings.Contains(input, "\r") || strings.Contains(input, "\n")) {
		// Discard any buffered echo characters accumulated during the password prompt
		logger.lineBuf.chars = logger.lineBuf.chars[:0]
		logger.lineBuf.col = 0
		logger.echoSuppressed = false
	}
}

func redactSecrets(line string, secrets []string) string {
	out := line
	for _, sec := range secrets {
		if sec != "" && strings.Contains(out, sec) {
			out = strings.ReplaceAll(out, sec, "[REDACTED]")
		}
	}
	return out
}

// WriteOutput processes a chunk of terminal output, redacting any password-echo or secrets and writing timestamped lines.
func (m *SessionLogManager) WriteOutput(sessionID, chunk string) {
	if chunk == "" {
		return
	}
	m.mu.Lock()
	defer m.mu.Unlock()

	logger, ok := m.activeBySID[sessionID]
	if !ok || logger.file == nil {
		return
	}

	logger.feedChunk(chunk)
	if logger.writer != nil {
		_ = logger.writer.Flush()
	}
	m.recordsByID[logger.record.ID] = logger.record
}

// StopSession flushes any remaining partial line and closes the log file for sessionID.
func (m *SessionLogManager) StopSession(sessionID string) (SessionLogStatus, error) {
	m.mu.Lock()
	defer m.mu.Unlock()

	logger, ok := m.activeBySID[sessionID]
	if !ok {
		return SessionLogStatus{SessionID: sessionID, Active: false}, nil
	}

	now := logger.nowFunc().UTC()
	nowTs := now.Format("2006-01-02 15:04:05.000")
	if !logger.echoSuppressed && len(logger.lineBuf.chars) > 0 {
		line := strings.TrimRight(string(logger.lineBuf.chars), " \t\r")
		if strings.TrimSpace(line) != "" {
			logger.writeLine(line, nowTs)
		}
		logger.lineBuf.chars = logger.lineBuf.chars[:0]
		logger.lineBuf.col = 0
	}

	footer := fmt.Sprintf("[%s] --- Session Log Ended ---\n", nowTs)
	if logger.writer != nil {
		n, _ := logger.writer.WriteString(footer)
		logger.record.ByteCount += int64(n)
		logger.record.LineCount++
		_ = logger.writer.Flush()
		logger.writer = nil
	} else if logger.file != nil {
		n, _ := logger.file.WriteString(footer)
		logger.record.ByteCount += int64(n)
		logger.record.LineCount++
	}

	_ = logger.file.Close()
	logger.file = nil
	logger.record.Active = false
	logger.record.EndedAt = now.Format("2006-01-02 15:04:05 UTC")

	m.recordsByID[logger.record.ID] = logger.record
	if st, err := os.Stat(logger.record.FilePath); err == nil {
		m.diskMeta[logger.record.ID] = diskLogMeta{
			size:        st.Size(),
			modUnixNano: st.ModTime().UnixNano(),
		}
	}
	delete(m.activeBySID, sessionID)

	return SessionLogStatus{
		SessionID: sessionID,
		LogID:     logger.record.ID,
		Active:    false,
		FilePath:  logger.record.FilePath,
		ByteCount: logger.record.ByteCount,
		LineCount: logger.record.LineCount,
	}, nil
}

// GetStatus returns the current SessionLogStatus for sessionID.
func (m *SessionLogManager) GetStatus(sessionID string) SessionLogStatus {
	m.mu.Lock()
	defer m.mu.Unlock()

	if logger, ok := m.activeBySID[sessionID]; ok {
		return SessionLogStatus{
			SessionID: sessionID,
			LogID:     logger.record.ID,
			Active:    true,
			FilePath:  logger.record.FilePath,
			ByteCount: logger.record.ByteCount,
			LineCount: logger.record.LineCount,
		}
	}
	return SessionLogStatus{
		SessionID: sessionID,
		Active:    false,
	}
}

// ListRecords returns all SessionLogRecords ordered newest-first.
func (m *SessionLogManager) ListRecords() []SessionLogRecord {
	m.mu.Lock()
	defer m.mu.Unlock()

	m.syncFromDiskLocked()

	out := make([]SessionLogRecord, 0, len(m.recordsByID))
	for _, rec := range m.recordsByID {
		out = append(out, rec)
	}
	sort.Slice(out, func(i, j int) bool {
		if out[i].StartedAt != out[j].StartedAt {
			return out[i].StartedAt > out[j].StartedAt
		}
		return out[i].ID > out[j].ID
	})
	return out
}

// ReadLog returns the full text contents of a recorded session log by logID.
func (m *SessionLogManager) ReadLog(logID string) (string, error) {
	m.mu.Lock()
	rec, ok := m.recordsByID[logID]
	if ok {
		if logger, active := m.activeBySID[rec.SessionID]; active && logger.record.ID == logID && logger.writer != nil {
			_ = logger.writer.Flush()
		}
	}
	m.mu.Unlock()
	if !ok {
		return "", fmt.Errorf("session log not found: %s", logID)
	}
	data, err := os.ReadFile(rec.FilePath)
	if err != nil {
		return "", fmt.Errorf("read session log: %w", err)
	}
	return string(data), nil
}

// DeleteLog stops the session log if active, removes the file from disk, and deletes the record.
func (m *SessionLogManager) DeleteLog(logID string) error {
	m.mu.Lock()
	rec, ok := m.recordsByID[logID]
	if !ok {
		m.mu.Unlock()
		return fmt.Errorf("session log not found: %s", logID)
	}
	if logger, active := m.activeBySID[rec.SessionID]; active && logger.record.ID == logID {
		if logger.writer != nil {
			_ = logger.writer.Flush()
			logger.writer = nil
		}
		if logger.file != nil {
			_ = logger.file.Close()
			logger.file = nil
		}
		delete(m.activeBySID, rec.SessionID)
	}
	delete(m.recordsByID, logID)
	delete(m.diskMeta, logID)
	m.mu.Unlock()

	_ = os.Remove(rec.FilePath)
	return nil
}

// ExportLog copies a recorded session log to targetPath on disk.
func (m *SessionLogManager) ExportLog(logID, targetPath string) error {
	content, err := m.ReadLog(logID)
	if err != nil {
		return err
	}
	targetPath = strings.TrimSpace(targetPath)
	if targetPath == "" {
		return fmt.Errorf("target path is required")
	}
	if dir := filepath.Dir(targetPath); dir != "" && dir != "." {
		_ = os.MkdirAll(dir, 0o755)
	}
	return os.WriteFile(targetPath, []byte(content), 0o600)
}

