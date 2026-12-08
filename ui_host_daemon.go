//go:build daemon

package main

func defaultUIHost() UIHost {
	return &headlessUIHost{}
}
