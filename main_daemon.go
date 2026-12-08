//go:build daemon

package main

import "os"

func main() {
	runDaemonCLI(os.Args[1:], true)
}
