package main

import (
	"context"
	"crypto/tls"
	"flag"
	"fmt"
	"log"
	"net"
	"os"
	"os/signal"
	"path/filepath"
	goruntime "runtime"
	"strings"
	"sync"
	"syscall"

	"doubleagent/backend/remotedaemon"
)

// remoteDaemonRPCBlocklist lists client-local lifecycle/UI methods that must never be
// dispatched recursively over the remote daemon RPC boundary (F-49).
var remoteDaemonRPCBlocklist = map[string]bool{
	"GetRemoteDaemonStatus":         true,
	"ListLocalDaemonSshTargets":     true,
	"AttachRemoteDaemonSSH":         true,
	"AttachRemoteDaemonTLS":         true,
	"DetachRemoteDaemon":            true,
	"StopRemoteDaemon":              true,
	"InvokeRemoteDaemonRPC":         true,
	"StartRemoteDaemonTunnel":       true,
	"StopRemoteDaemonTunnel":        true,
	"ListRemoteDaemonTunnels":       true,
	"ReadClipboard":                 true,
	"IsRemoteDisplayEnvironment":    true,
	"SelectImageFileForVault":       true,
}

func defaultDaemonDir() string {
	home, err := os.UserHomeDir()
	if err != nil || home == "" {
		return ".doubleagent"
	}
	return filepath.Join(home, ".doubleagent")
}

func defaultDaemonSocketPath() string {
	if goruntime.GOOS == "windows" {
		return ""
	}
	return filepath.Join(defaultDaemonDir(), "daemon.sock")
}

func hasDaemonCLIFlag(args []string) bool {
	for _, a := range args {
		switch {
		case a == "-d" || a == "--daemon" || a == "-daemon":
			return true
		case a == "--bridge" || a == "-bridge" || strings.HasPrefix(a, "--bridge=") || strings.HasPrefix(a, "-bridge="):
			return true
		case a == "--check-socket" || a == "-check-socket" || strings.HasPrefix(a, "--check-socket=") || strings.HasPrefix(a, "-check-socket="):
			return true
		case a == "--stop-socket" || a == "-stop-socket" || strings.HasPrefix(a, "--stop-socket=") || strings.HasPrefix(a, "-stop-socket="):
			return true
		case a == "--stop-socket-if-idle" || a == "-stop-socket-if-idle" || strings.HasPrefix(a, "--stop-socket-if-idle=") || strings.HasPrefix(a, "-stop-socket-if-idle="):
			return true
		}
	}
	return false
}

func runDaemonCLI(args []string, headlessDefault bool) {
	log.SetOutput(os.Stderr)

	fs := flag.NewFlagSet("doubleagent-daemon", flag.ExitOnError)
	daemonFlag := fs.Bool("d", headlessDefault, "Run persistent headless DoubleAgent backend daemon")
	daemonLong := fs.Bool("daemon", headlessDefault, "Run persistent headless DoubleAgent backend daemon")
	socketPath := fs.String("socket", defaultDaemonSocketPath(), "Unix domain socket path for SSH-bridged Mode A (empty to disable)")
	listenAddr := fs.String("listen", "", "Optional direct TLS 1.3 TCP listen address for Mode B (e.g. 0.0.0.0:7443)")
	authToken := fs.String("token", "", "Authentication token for --listen Mode B (auto-generated if empty)")
	certDir := fs.String("cert-dir", defaultDaemonDir(), "Directory to persist TLS certificate/key for --listen Mode B")
	bridgeSock := fs.String("bridge", "", "Bridge stdin/stdout to a running daemon Unix socket (used by SSH attach)")
	checkSock := fs.String("check-socket", "", "Check whether a daemon is accepting connections on the given Unix socket")
	stopSock := fs.String("stop-socket", "", "Gracefully stop a running daemon listening on the given Unix socket")
	stopSockIfIdle := fs.String("stop-socket-if-idle", "", "Gracefully stop a running daemon on the Unix socket only when zero live terminal sessions exist")
	_ = fs.Parse(args)

	if strings.TrimSpace(*checkSock) != "" {
		if remotedaemon.CheckUnixSocketAlive(strings.TrimSpace(*checkSock)) {
			os.Exit(0)
		}
		os.Exit(1)
	}

	if strings.TrimSpace(*stopSock) != "" {
		ctx, cancel := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
		defer cancel()
		if err := remotedaemon.StopUnixSocket(ctx, strings.TrimSpace(*stopSock)); err != nil {
			fmt.Fprintf(os.Stderr, "doubleagent-daemon stop-socket failed: %v\n", err)
			os.Exit(1)
		}
		return
	}

	if strings.TrimSpace(*stopSockIfIdle) != "" {
		ctx, cancel := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
		defer cancel()
		activeCount, err := remotedaemon.StopUnixSocketIfIdle(ctx, strings.TrimSpace(*stopSockIfIdle))
		if err != nil {
			fmt.Fprintf(os.Stderr, "doubleagent-daemon stop-socket-if-idle failed: %v\n", err)
			os.Exit(1)
		}
		if activeCount > 0 {
			fmt.Printf("ACTIVE_SESSIONS=%d\n", activeCount)
		}
		return
	}

	if strings.TrimSpace(*bridgeSock) != "" {
		ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
		defer stop()
		if err := remotedaemon.BridgeUnixSocket(ctx, strings.TrimSpace(*bridgeSock), os.Stdin, os.Stdout); err != nil {
			fmt.Fprintf(os.Stderr, "doubleagent-daemon bridge failed: %v\n", err)
			os.Exit(1)
		}
		return
	}

	if !*daemonFlag && !*daemonLong && !headlessDefault {
		fmt.Fprintln(os.Stderr, "Pass -d / --daemon to start the headless DoubleAgent daemon.")
		os.Exit(2)
	}

	sock := strings.TrimSpace(*socketPath)
	tcpAddr := strings.TrimSpace(*listenAddr)
	if sock == "" && tcpAddr == "" {
		fmt.Fprintln(os.Stderr, "At least one of --socket or --listen must be set.")
		os.Exit(2)
	}

	ctx, cancel := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer cancel()

	var unixLn net.Listener
	if sock != "" {
		ln, err := remotedaemon.ListenUnixSocket(sock)
		if err != nil {
			fmt.Fprintf(os.Stderr, "failed to open daemon Unix socket %s: %v\n", sock, err)
			os.Exit(1)
		}
		unixLn = ln
		defer func() {
			_ = unixLn.Close()
			_ = os.Remove(sock)
		}()
	}

	var tlsLn net.Listener
	var tlsFingerprint string
	token := strings.TrimSpace(*authToken)
	if tcpAddr != "" {
		if token == "" {
			var err error
			token, err = remotedaemon.GenerateAuthToken()
			if err != nil {
				fmt.Fprintf(os.Stderr, "failed to generate auth token: %v\n", err)
				os.Exit(1)
			}
		}
		tlsCfg, fp, err := remotedaemon.LoadOrGenerateTLSConfig(strings.TrimSpace(*certDir))
		if err != nil {
			fmt.Fprintf(os.Stderr, "failed to prepare TLS config: %v\n", err)
			os.Exit(1)
		}
		ln, err := tls.Listen("tcp", tcpAddr, tlsCfg)
		if err != nil {
			fmt.Fprintf(os.Stderr, "failed to listen TLS on %s: %v\n", tcpAddr, err)
			os.Exit(1)
		}
		tlsLn = ln
		tlsFingerprint = fp
		defer tlsLn.Close()
	}

	var srv *remotedaemon.DaemonServer
	app := NewHeadlessApp(func(evCtx context.Context, eventName string, optionalData ...interface{}) {
		if srv != nil {
			srv.EmitEvent(evCtx, eventName, optionalData...)
		}
	})
	app.startup(ctx)
	defer app.shutdown(context.Background())

	srv = remotedaemon.NewDaemonServer(remotedaemon.ServerOptions{
		Target:      app,
		Blocklist:   remoteDaemonRPCBlocklist,
		AuthToken:   token,
		SocketPath:  sock,
		ListenAddr:  tcpAddr,
		Fingerprint: tlsFingerprint,
		Version:     "0.1.0",
		OnShutdown:  cancel,
	})

	host, _ := os.Hostname()
	fmt.Fprintf(os.Stderr, "[DoubleAgent Daemon] Started (host=%s pid=%d os=%s/%s)\n", host, os.Getpid(), goruntime.GOOS, goruntime.GOARCH)
	if unixLn != nil {
		fmt.Fprintf(os.Stderr, "[DoubleAgent Daemon] Mode A (SSH Unix Socket): %s (mode 0600)\n", sock)
	}
	if tlsLn != nil {
		fmt.Fprintf(os.Stderr, "[DoubleAgent Daemon] Mode B (Direct TLS 1.3):  %s\n", tlsLn.Addr().String())
		fmt.Fprintf(os.Stderr, "[DoubleAgent Daemon] TLS SHA-256 Fingerprint:  %s\n", tlsFingerprint)
		fmt.Fprintf(os.Stderr, "[DoubleAgent Daemon] Auth Token:               %s\n", token)
	}

	var wg sync.WaitGroup
	if unixLn != nil {
		wg.Add(1)
		go func() {
			defer wg.Done()
			if err := srv.ServeListener(ctx, unixLn, false); err != nil {
				log.Printf("unix daemon listener exited: %v", err)
			}
		}()
	}
	if tlsLn != nil {
		wg.Add(1)
		go func() {
			defer wg.Done()
			if err := srv.ServeListener(ctx, tlsLn, true); err != nil {
				log.Printf("tls daemon listener exited: %v", err)
			}
		}()
	}

	<-ctx.Done()
	fmt.Fprintln(os.Stderr, "[DoubleAgent Daemon] Shutting down cleanly...")
	wg.Wait()
}
