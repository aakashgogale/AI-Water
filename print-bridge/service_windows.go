//go:build windows

package main

import (
	"context"
	"errors"
	"fmt"
	"log"
	"os"
	"path/filepath"
	"time"

	"golang.org/x/sys/windows/svc"
	"golang.org/x/sys/windows/svc/mgr"
)

const serviceName = "HelloTablePrintBridge"

func isWindowsService() bool {
	ok, err := svc.IsWindowsService()
	return err == nil && ok
}

type handler struct{}

func (handler) Execute(_ []string, req <-chan svc.ChangeRequest, status chan<- svc.Status) (bool, uint32) {
	status <- svc.Status{State: svc.StartPending}
	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan error, 1)
	go func() {
		c, err := loadConfig()
		if err != nil {
			done <- err
			return
		}
		done <- NewAgent(c).Run(ctx)
	}()
	status <- svc.Status{State: svc.Running, Accepts: svc.AcceptStop | svc.AcceptShutdown}
	for {
		select {
		case err := <-done:
			if err != nil {
				log.Printf("stopped: %v", err)
			}
			cancel()
			status <- svc.Status{State: svc.Stopped}
			return false, 0
		case c := <-req:
			switch c.Cmd {
			case svc.Interrogate:
				status <- c.CurrentStatus
			case svc.Stop, svc.Shutdown:
				status <- svc.Status{State: svc.StopPending}
				cancel()
				select {
				case <-done:
				case <-time.After(5 * time.Second):
				}
				status <- svc.Status{State: svc.Stopped}
				return false, 0
			}
		}
	}
}

func runService() {
	_ = os.MkdirAll(dataDir(), 0o700)
	if f, err := os.OpenFile(filepath.Join(dataDir(), "bridge.log"), os.O_CREATE|os.O_APPEND|os.O_WRONLY, 0o600); err == nil {
		log.SetOutput(f)
	}
	if err := svc.Run(serviceName, handler{}); err != nil {
		log.Printf("service failed: %v", err)
	}
}

func installService() error {
	if _, err := loadConfig(); err != nil {
		return err
	}
	exe, err := os.Executable()
	if err != nil {
		return err
	}
	// Run from a fixed place so moving the downloaded file later doesn't break the service.
	target := filepath.Join(dataDir(), "printbridge.exe")
	if !samePath(exe, target) {
		if err := copyFile(exe, target); err != nil {
			return fmt.Errorf("could not copy the program to %s: %w", target, err)
		}
	}
	m, err := mgr.Connect()
	if err != nil {
		return errors.New("run this command as Administrator (right-click > Run as administrator)")
	}
	defer m.Disconnect()
	if s, err := m.OpenService(serviceName); err == nil {
		s.Close()
		return errors.New("already installed: run `printbridge uninstall` first to reinstall")
	}
	s, err := m.CreateService(serviceName, target, mgr.Config{
		DisplayName: "HelloTable Print Bridge",
		Description: "Prints HelloTable kitchen order tickets (KOT) on this restaurant's printers.",
		StartType:   mgr.StartAutomatic,
	})
	if err != nil {
		return err
	}
	defer s.Close()
	_ = s.SetRecoveryActions([]mgr.RecoveryAction{
		{Type: mgr.ServiceRestart, Delay: 5 * time.Second},
		{Type: mgr.ServiceRestart, Delay: 30 * time.Second},
		{Type: mgr.ServiceRestart, Delay: time.Minute},
	}, 3600)
	if err := s.Start(); err != nil {
		return fmt.Errorf("installed but could not start: %w", err)
	}
	fmt.Printf("Installed and started. It starts with Windows. Log: %s\n", filepath.Join(dataDir(), "bridge.log"))
	return nil
}

func uninstallService() error {
	m, err := mgr.Connect()
	if err != nil {
		return errors.New("run this command as Administrator")
	}
	defer m.Disconnect()
	s, err := m.OpenService(serviceName)
	if err != nil {
		return errors.New("the service is not installed")
	}
	defer s.Close()
	_, _ = s.Control(svc.Stop)
	time.Sleep(2 * time.Second)
	if err := s.Delete(); err != nil {
		return err
	}
	fmt.Println("Removed.")
	return nil
}

func samePath(a, b string) bool {
	pa, _ := filepath.Abs(a)
	pb, _ := filepath.Abs(b)
	return filepath.Clean(pa) == filepath.Clean(pb)
}

func copyFile(src, dst string) error {
	raw, err := os.ReadFile(src)
	if err != nil {
		return err
	}
	if err := os.MkdirAll(filepath.Dir(dst), 0o755); err != nil {
		return err
	}
	return os.WriteFile(dst, raw, 0o755)
}
