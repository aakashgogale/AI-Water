//go:build !windows

package main

import "errors"

func isWindowsService() bool { return false }

func runService() {}

func installService() error {
	return errors.New("on Linux/macOS run `printbridge run` from systemd or launchd (see README)")
}

func uninstallService() error { return installService() }
