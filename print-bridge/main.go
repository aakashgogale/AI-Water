// HelloTable Print Bridge: runs on the restaurant's PC, receives KOT print jobs from the
// HelloTable backend and sends them to the kitchen printers (LAN, Windows/USB, COM/Bluetooth).
package main

import (
	"context"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"log"
	"os"
	"os/signal"
	"path/filepath"
	"runtime"
	"strings"
	"syscall"
)

const version = "1.0.1"

type Config struct {
	Server  string `json:"server"`
	Token   string `json:"token"`
	AgentID string `json:"agent_id"`
	CafeID  string `json:"cafe_id"`
}

func dataDir() string {
	if d := os.Getenv("PRINTBRIDGE_DIR"); d != "" { // for testing several bridges on one PC
		return d
	}
	if runtime.GOOS == "windows" {
		if pd := os.Getenv("ProgramData"); pd != "" {
			return filepath.Join(pd, "HelloTablePrintBridge")
		}
	}
	if home, err := os.UserHomeDir(); err == nil {
		return filepath.Join(home, ".hellotable-print-bridge")
	}
	return "."
}

func configPath() string { return filepath.Join(dataDir(), "config.json") }

func loadConfig() (*Config, error) {
	raw, err := os.ReadFile(configPath())
	if err != nil {
		return nil, errors.New("this PC is not paired yet: run `printbridge pair <code> --server <url>` first")
	}
	var c Config
	if err := json.Unmarshal(raw, &c); err != nil {
		return nil, fmt.Errorf("config file is damaged (%s): pair again", configPath())
	}
	return &c, nil
}

func saveConfig(c *Config) error {
	if err := os.MkdirAll(dataDir(), 0o700); err != nil {
		return err
	}
	raw, _ := json.MarshalIndent(c, "", "  ")
	return os.WriteFile(configPath(), raw, 0o600)
}

func usage() {
	fmt.Fprintf(os.Stderr, `HelloTable Print Bridge %s

Usage:
  printbridge pair <6-digit code> --server https://api.example.com [--name "Counter PC"]
  printbridge run                 run in this window (Ctrl+C to stop)
  printbridge install             install and start as a Windows service (run as Administrator)
  printbridge uninstall           stop and remove the Windows service
  printbridge discover            list the printers this PC can see
  printbridge test <target>       print a test slip: tcp:192.168.1.50[:9100] | windows:"Printer name" | com:COM3[:9600]
  printbridge status              show the pairing
`, version)
}

func main() {
	log.SetFlags(log.LstdFlags)
	if isWindowsService() {
		runService()
		return
	}
	if len(os.Args) < 2 {
		usage()
		os.Exit(2)
	}
	cmd, args := os.Args[1], os.Args[2:]
	var err error
	switch cmd {
	case "pair":
		err = cmdPair(args)
	case "run":
		err = cmdRun()
	case "install":
		err = installService()
	case "uninstall":
		err = uninstallService()
	case "discover":
		err = cmdDiscover()
	case "test":
		err = cmdTest(args)
	case "status":
		err = cmdStatus()
	case "version", "--version", "-v":
		fmt.Println(version)
	default:
		usage()
		os.Exit(2)
	}
	if err != nil {
		fmt.Fprintln(os.Stderr, "Error:", err)
		os.Exit(1)
	}
}

func cmdPair(args []string) error {
	fs := flag.NewFlagSet("pair", flag.ExitOnError)
	server := fs.String("server", "", "HelloTable API address, e.g. https://api.hellotable.in")
	host, _ := os.Hostname()
	name := fs.String("name", host, "name shown in the panel")
	var code string
	// Accept the code before or after the flags.
	if len(args) > 0 && !strings.HasPrefix(args[0], "-") {
		code, args = args[0], args[1:]
	}
	_ = fs.Parse(args)
	if code == "" && fs.NArg() > 0 {
		code = fs.Arg(0)
	}
	if code == "" || *server == "" {
		return errors.New("usage: printbridge pair <code> --server <url>")
	}
	api := &API{Server: strings.TrimRight(*server, "/")}
	res, err := api.Pair(code, *name, platformName(), version)
	if err != nil {
		return err
	}
	if err := saveConfig(&Config{Server: api.Server, Token: res.Token, AgentID: res.AgentID, CafeID: res.CafeID}); err != nil {
		return err
	}
	fmt.Printf("Paired as %q. Now add printers in the panel (Printers page), then run `printbridge install`.\n", *name)
	return nil
}

func cmdStatus() error {
	c, err := loadConfig()
	if err != nil {
		return err
	}
	fmt.Printf("Server:  %s\nDevice:  %s\nConfig:  %s\nVersion: %s\n", c.Server, c.AgentID, configPath(), version)
	return nil
}

func cmdRun() error {
	c, err := loadConfig()
	if err != nil {
		return err
	}
	ctx, cancel := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer cancel()
	log.Printf("Print Bridge %s running for %s (Ctrl+C to stop)", version, c.Server)
	return NewAgent(c).Run(ctx)
}

func cmdDiscover() error {
	for _, d := range Discover(true) {
		switch d.Type {
		case "tcp":
			fmt.Printf("LAN       %s:%d\n", d.Address, d.Port)
		case "windows":
			fmt.Printf("Windows   %q\n", d.Queue)
		default:
			fmt.Printf("%-9s %s  %s\n", strings.ToUpper(d.Type), d.Address, d.Name)
		}
	}
	return nil
}

func cmdTest(args []string) error {
	if len(args) == 0 {
		return errors.New(`usage: printbridge test tcp:192.168.1.50 | windows:"Printer name" | com:COM3`)
	}
	t, err := ParseTarget(args[0])
	if err != nil {
		return err
	}
	if err := Send(t, TestSlip(), "HelloTable test"); err != nil {
		return err
	}
	fmt.Println("Sent. If nothing printed, check the address and that the printer is on and has paper.")
	return nil
}

func platformName() string {
	switch runtime.GOOS {
	case "windows":
		return "windows"
	case "linux":
		return "linux"
	case "darwin":
		return "mac"
	}
	return "other"
}
