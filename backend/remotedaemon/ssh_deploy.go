package remotedaemon

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path"
	"path/filepath"
	"strings"
	"time"

	"doubleagent/backend/core"
)

type streamRWC struct {
	r       io.Reader
	w       io.WriteCloser
	closeFn func() error
}

func (s *streamRWC) Read(p []byte) (int, error)  { return s.r.Read(p) }
func (s *streamRWC) Write(p []byte) (int, error) { return s.w.Write(p) }
func (s *streamRWC) Close() error {
	_ = s.w.Close()
	if s.closeFn != nil {
		return s.closeFn()
	}
	return nil
}

// FindLocalDaemonBinary locates the cross-compiled static doubleagent-daemon-linux-<arch> binary.
func FindLocalDaemonBinary(goArch string) (string, error) {
	filename := fmt.Sprintf("doubleagent-daemon-linux-%s", goArch)
	candidates := []string{}
	if envDir := strings.TrimSpace(os.Getenv("DOUBLEAGENT_DAEMON_DIR")); envDir != "" {
		candidates = append(candidates, filepath.Join(envDir, filename))
	}
	if exe, err := os.Executable(); err == nil && exe != "" {
		exeDir := filepath.Dir(exe)
		candidates = append(candidates,
			filepath.Join(exeDir, filename),
			filepath.Join(exeDir, "daemons", filename),
			filepath.Join(exeDir, "..", "bin", filename),
		)
	}
	if cwd, err := os.Getwd(); err == nil && cwd != "" {
		candidates = append(candidates,
			filepath.Join(cwd, "build", "bin", filename),
			filepath.Join(cwd, filename),
		)
	}
	for _, p := range candidates {
		if st, err := os.Stat(p); err == nil && !st.IsDir() {
			return p, nil
		}
	}
	return "", fmt.Errorf("local daemon binary %s not found; run `make build` to compile headless daemon binaries", filename)
}

func computeFileSHA256(p string) (string, error) {
	f, err := os.Open(p)
	if err != nil {
		return "", err
	}
	defer f.Close()
	h := sha256.New()
	if _, err := io.Copy(h, f); err != nil {
		return "", err
	}
	return hex.EncodeToString(h.Sum(nil)), nil
}

func shellSingleQuote(s string) string {
	return "'" + strings.ReplaceAll(s, "'", `'\''`) + "'"
}

// AttachOverSSH attaches to a persistent remote doubleagent-daemon over an active Linux SSH session (Mode A).
// When autoDeploy is true, it uploads/updates ~/.doubleagent/doubleagent-daemon via SFTP (SHA-256 verified)
// and ensures the background daemon is listening on socketPath before opening a --bridge ExecStream.
func AttachOverSSH(
	ctx context.Context,
	transport core.SshTransport,
	sshSessionID string,
	socketPath string,
	autoDeploy bool,
	onProgress func(evt core.RemoteDaemonProgressEvent),
	onEvent func(name string, data []json.RawMessage),
	onDisconnect func(reason string),
	onTunnels func(),
) (*Client, core.RemoteDaemonInfo, error) {
	report := func(stage, msg string, sent, total int64, pct int) {
		if onProgress != nil {
			onProgress(core.RemoteDaemonProgressEvent{
				Stage:      stage,
				Message:    msg,
				BytesSent:  sent,
				BytesTotal: total,
				Percent:    pct,
			})
		}
	}

	runner, ok := transport.(core.SshBinaryRunner)
	if !ok {
		return nil, core.RemoteDaemonInfo{}, errors.New("ssh transport does not support ExecRaw")
	}
	streamer, ok := transport.(core.SshStreamStarter)
	if !ok {
		return nil, core.RemoteDaemonInfo{}, errors.New("ssh transport does not support ExecStream")
	}

	report("probing", "Probing remote Linux OS, architecture, and home directory...", 0, 0, -1)
	probeCtx, probeCancel := context.WithTimeout(ctx, 20*time.Second)
	out, errOut, code, err := runner.ExecRaw(probeCtx, sshSessionID, "uname -s; uname -m; printf '%s\\n' \"$HOME\"", nil, 8192)
	probeCancel()
	if err != nil || code != 0 {
		return nil, core.RemoteDaemonInfo{}, fmt.Errorf("probe remote host failed (exit %d): %v %s", code, err, strings.TrimSpace(string(errOut)))
	}
	lines := strings.Split(strings.TrimSpace(string(out)), "\n")
	if len(lines) < 3 {
		return nil, core.RemoteDaemonInfo{}, fmt.Errorf("unexpected remote probe output: %q", string(out))
	}
	remoteOS := strings.ToLower(strings.TrimSpace(lines[0]))
	remoteMachine := strings.ToLower(strings.TrimSpace(lines[1]))
	remoteHome := strings.TrimSpace(lines[2])

	if remoteOS != "linux" {
		return nil, core.RemoteDaemonInfo{}, fmt.Errorf("remote daemon currently requires a Linux host (detected: %s)", remoteOS)
	}
	var goArch string
	switch remoteMachine {
	case "x86_64", "amd64":
		goArch = "amd64"
	case "aarch64", "arm64":
		goArch = "arm64"
	default:
		return nil, core.RemoteDaemonInfo{}, fmt.Errorf("unsupported remote Linux architecture: %s", remoteMachine)
	}

	remoteDir := path.Join(remoteHome, ".doubleagent")
	remoteBin := path.Join(remoteDir, "doubleagent-daemon")
	remoteTmp := path.Join(remoteDir, "doubleagent-daemon.tmp")
	sock := strings.TrimSpace(socketPath)
	if sock == "" {
		sock = path.Join(remoteDir, "daemon.sock")
	} else if strings.HasPrefix(sock, "~/") {
		sock = path.Join(remoteHome, sock[2:])
	}

	if autoDeploy {
		localBin, findErr := FindLocalDaemonBinary(goArch)
		if findErr != nil {
			return nil, core.RemoteDaemonInfo{}, findErr
		}
		localHash, hErr := computeFileSHA256(localBin)
		if hErr != nil {
			return nil, core.RemoteDaemonInfo{}, fmt.Errorf("hash local daemon binary: %w", hErr)
		}

		report("checking", fmt.Sprintf("Checking remote doubleagent-daemon (%s) SHA-256...", goArch), 0, 0, -1)
		checkCmd := fmt.Sprintf(`mkdir -p %s && chmod 700 %s && (sha256sum %s 2>/dev/null | awk '{print $1}' || true)`,
			shellSingleQuote(remoteDir), shellSingleQuote(remoteDir), shellSingleQuote(remoteBin))
		checkCtx, checkCancel := context.WithTimeout(ctx, 20*time.Second)
		hashOut, _, _, _ := runner.ExecRaw(checkCtx, sshSessionID, checkCmd, nil, 4096)
		checkCancel()
		remoteHash := strings.TrimSpace(string(hashOut))

		binaryUpdated := false
		if !strings.EqualFold(remoteHash, localHash) {
			binName := filepath.Base(localBin)
			var totalSize int64
			if st, stErr := os.Stat(localBin); stErr == nil {
				totalSize = st.Size()
			}
			report("uploading", fmt.Sprintf("Uploading %s (0.0 / %.1f MiB)...", binName, float64(totalSize)/(1024*1024)), 0, totalSize, 0)

			uploadCtx, uploadCancel := context.WithTimeout(ctx, 5*time.Minute)
			sftpClient, sErr := transport.OpenSftp(uploadCtx, sshSessionID)
			if sErr != nil {
				uploadCancel()
				return nil, core.RemoteDaemonInfo{}, fmt.Errorf("open SFTP to deploy daemon: %w", sErr)
			}
			lastEmit := time.Time{}
			uploadErr := sftpClient.Upload(uploadCtx, localBin, remoteTmp, func(transferred, total int64) {
				if total <= 0 {
					total = totalSize
				}
				now := time.Now()
				if !lastEmit.IsZero() && now.Sub(lastEmit) < 120*time.Millisecond && transferred < total {
					return
				}
				lastEmit = now
				pct := 0
				if total > 0 {
					pct = int((transferred * 100) / total)
					if pct > 100 {
						pct = 100
					}
				}
				report(
					"uploading",
					fmt.Sprintf("Uploading %s (%.1f / %.1f MiB · %d%%)...", binName, float64(transferred)/(1024*1024), float64(total)/(1024*1024), pct),
					transferred,
					total,
					pct,
				)
			})
			_ = sftpClient.Close()
			uploadCancel()
			if uploadErr != nil {
				return nil, core.RemoteDaemonInfo{}, fmt.Errorf("upload remote daemon binary: %w", uploadErr)
			}
			report("installing", "Installing updated daemon binary (chmod 700 & atomic move)...", totalSize, totalSize, 100)
			installCmd := fmt.Sprintf(`chmod 700 %s && mv -f %s %s`,
				shellSingleQuote(remoteTmp), shellSingleQuote(remoteTmp), shellSingleQuote(remoteBin))
			installCtx, installCancel := context.WithTimeout(ctx, 20*time.Second)
			_, iErrOut, iCode, iErr := runner.ExecRaw(installCtx, sshSessionID, installCmd, nil, 4096)
			installCancel()
			if iErr != nil || iCode != 0 {
				return nil, core.RemoteDaemonInfo{}, fmt.Errorf("install remote daemon failed (exit %d): %v %s", iCode, iErr, strings.TrimSpace(string(iErrOut)))
			}
			binaryUpdated = true
		}

		// When a newer daemon binary was uploaded (SHA-256 mismatch), gracefully stop the
		// previously running daemon ONLY when it has zero active terminal sessions so live
		// background tasks (e.g. OpenVPN, upgrades, SSH shells) are never silently killed.
		if binaryUpdated {
			report("restarting", fmt.Sprintf("Checking active sessions on %s before activating update...", sock), 0, 0, -1)
			stopCmd := fmt.Sprintf(
				`if %s --check-socket %s >/dev/null 2>&1; then %s --stop-socket-if-idle %s; fi`,
				shellSingleQuote(remoteBin), shellSingleQuote(sock),
				shellSingleQuote(remoteBin), shellSingleQuote(sock),
			)
			stopCtx, stopCancel := context.WithTimeout(ctx, 15*time.Second)
			stopOut, _, _, _ := runner.ExecRaw(stopCtx, sshSessionID, stopCmd, nil, 4096)
			stopCancel()
			if strings.Contains(string(stopOut), "ACTIVE_SESSIONS=") {
				report(
					"restarting",
					fmt.Sprintf("Updated binary staged on host — keeping running daemon alive to preserve active sessions (%s).", strings.TrimSpace(string(stopOut))),
					0, 0, -1,
				)
			}
		}

		report("starting", fmt.Sprintf("Starting persistent daemon on %s...", sock), 0, 0, -1)
		// Ensure the persistent daemon is running in the background detached from the SSH session.
		ensureCmd := fmt.Sprintf(
			`if ! %s --check-socket %s >/dev/null 2>&1; then if command -v setsid >/dev/null 2>&1; then setsid %s -d --socket %s >%s 2>&1 </dev/null & else nohup %s -d --socket %s >%s 2>&1 </dev/null & fi; i=0; while [ $i -lt 60 ]; do if %s --check-socket %s >/dev/null 2>&1; then exit 0; fi; sleep 0.1; i=$((i+1)); done; tail -n 20 %s >&2; exit 1; fi`,
			shellSingleQuote(remoteBin),
			shellSingleQuote(sock),
			shellSingleQuote(remoteBin),
			shellSingleQuote(sock),
			shellSingleQuote(path.Join(remoteDir, "daemon.log")),
			shellSingleQuote(remoteBin),
			shellSingleQuote(sock),
			shellSingleQuote(path.Join(remoteDir, "daemon.log")),
			shellSingleQuote(remoteBin),
			shellSingleQuote(sock),
			shellSingleQuote(path.Join(remoteDir, "daemon.log")),
		)
		ensureCtx, ensureCancel := context.WithTimeout(ctx, 25*time.Second)
		_, eErrOut, eCode, eErr := runner.ExecRaw(ensureCtx, sshSessionID, ensureCmd, nil, 8192)
		ensureCancel()
		if eErr != nil || eCode != 0 {
			return nil, core.RemoteDaemonInfo{}, fmt.Errorf("start remote daemon failed (exit %d): %v %s", eCode, eErr, strings.TrimSpace(string(eErrOut)))
		}
	} else {
		// Resolve binary: either ~/.doubleagent/doubleagent-daemon or doubleagent-daemon / doubleagent in PATH.
		resolveCmd := fmt.Sprintf(
			`if [ -x %s ]; then printf '%%s' %s; elif command -v doubleagent-daemon >/dev/null 2>&1; then command -v doubleagent-daemon; elif command -v doubleagent >/dev/null 2>&1; then command -v doubleagent; else exit 1; fi`,
			shellSingleQuote(remoteBin), shellSingleQuote(remoteBin),
		)
		resolveCtx, resolveCancel := context.WithTimeout(ctx, 15*time.Second)
		binOut, _, rCode, rErr := runner.ExecRaw(resolveCtx, sshSessionID, resolveCmd, nil, 4096)
		resolveCancel()
		if rErr != nil || rCode != 0 || strings.TrimSpace(string(binOut)) == "" {
			return nil, core.RemoteDaemonInfo{}, errors.New("doubleagent-daemon not found on remote host (enable Auto-Deploy or start doubleagent-daemon -d first)")
		}
		remoteBin = strings.TrimSpace(string(binOut))
	}

	report("bridging", "Opening multiplexed SSH bridge & authenticating with remote daemon...", 0, 0, -1)
	bridgeCmd := fmt.Sprintf(`exec %s --bridge %s`, shellSingleQuote(remoteBin), shellSingleQuote(sock))
	stream, err := streamer.ExecStream(ctx, sshSessionID, bridgeCmd)
	if err != nil {
		return nil, core.RemoteDaemonInfo{}, fmt.Errorf("open daemon bridge stream: %w", err)
	}
	go func() {
		if stream.Stderr != nil {
			_, _ = io.Copy(io.Discard, stream.Stderr)
		}
	}()

	rwc := &streamRWC{
		r:       stream.Stdout,
		w:       stream.Stdin,
		closeFn: stream.Close,
	}
	client, info, err := ConnectViaConn(ctx, rwc, "", onEvent, onDisconnect, onTunnels)
	if err != nil {
		_ = rwc.Close()
		return nil, core.RemoteDaemonInfo{}, err
	}
	info.Mode = "ssh"
	info.SocketPath = sock
	return client, info, nil
}
