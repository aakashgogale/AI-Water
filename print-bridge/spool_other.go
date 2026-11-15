//go:build !windows

package main

import (
	"bytes"
	"fmt"
	"os/exec"
	"strings"
)

// sendSpooler on Linux/macOS: a raw job through CUPS.
func sendSpooler(queue string, data []byte, title string) error {
	cmd := exec.Command("lp", "-d", queue, "-o", "raw", "-t", title)
	cmd.Stdin = bytes.NewReader(data)
	if out, err := cmd.CombinedOutput(); err != nil {
		return fmt.Errorf("lp failed: %v: %s", err, strings.TrimSpace(string(out)))
	}
	return nil
}

func windowsPrinters() []string {
	out, err := exec.Command("lpstat", "-e").Output()
	if err != nil {
		return nil
	}
	return strings.Fields(string(out))
}
