package main

import (
	"context"
	"flag"
	"fmt"
	"log"
	"os"
	"os/signal"
	"syscall"

	"doubleagent/backend/remoteagent"
)

func main() {
	// Never write logs to stdout; stdout is strictly reserved for framed NDJSON-RPC messages.
	log.SetOutput(os.Stderr)

	bindFD := flag.String("bind-fd", "", "Unix socket path to send a bound TCP listener FD via SCM_RIGHTS")
	bindAddr := flag.String("addr", "", "TCP host:port to bind when using --bind-fd")
	flag.Parse()

	if *bindFD != "" {
		if *bindAddr == "" {
			fmt.Fprintln(os.Stderr, "--addr is required with --bind-fd")
			os.Exit(2)
		}
		if err := remoteagent.SendBoundTCPListener(*bindFD, *bindAddr); err != nil {
			fmt.Fprintf(os.Stderr, "bind-fd helper failed: %v\n", err)
			os.Exit(1)
		}
		return
	}

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	srv := remoteagent.NewServer(os.Stdin, os.Stdout)
	if err := srv.Serve(ctx); err != nil {
		log.Printf("doubleagent-agent exited with error: %v", err)
		os.Exit(1)
	}
}
