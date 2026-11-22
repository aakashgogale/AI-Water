package main

import (
	"errors"
	"fmt"
	"net"
	"strconv"
	"strings"
	"time"

	"go.bug.st/serial"
)

// unreachable marks a printer that couldn't be reached at all: nothing was sent, so trying again can't
// print a ticket twice.
type unreachable struct{ error }

func (u unreachable) Unwrap() error { return u.error }

// Target is one printer connection: a LAN socket, a Windows print queue, or a COM port
// (USB-serial printers and Bluetooth printers paired with Windows both appear as COM ports).
type Target struct {
	Type    string
	Address string
	Port    int
	Queue   string
	Baud    int
}

func TargetFromTransport(t Transport) Target {
	tt := Target{Type: t.Type, Address: t.Address, Port: t.Port, Queue: t.Queue, Baud: t.Baud}
	if tt.Type == "bluetooth" {
		tt.Type = "com" // on a PC a paired Bluetooth printer is an outgoing COM port
	}
	return tt
}

// ParseTarget reads the command-line form: tcp:IP[:port], windows:Name, com:COM3[:baud].
func ParseTarget(s string) (Target, error) {
	kind, rest, ok := strings.Cut(s, ":")
	if !ok || rest == "" {
		return Target{}, fmt.Errorf("unrecognised target %q", s)
	}
	switch strings.ToLower(kind) {
	case "tcp", "lan":
		host, port := rest, 9100
		if h, p, err := net.SplitHostPort(rest); err == nil {
			host = h
			port, _ = strconv.Atoi(p)
		}
		return Target{Type: "tcp", Address: host, Port: port}, nil
	case "windows", "usb":
		return Target{Type: "windows", Queue: strings.Trim(rest, `"`)}, nil
	case "com", "serial", "bluetooth":
		name, baud := rest, 0
		if i := strings.LastIndex(rest, ":"); i > 0 {
			if b, err := strconv.Atoi(rest[i+1:]); err == nil {
				name, baud = rest[:i], b
			}
		}
		return Target{Type: "com", Address: name, Baud: baud}, nil
	}
	return Target{}, fmt.Errorf("unknown kind %q (use tcp, windows or com)", kind)
}

// Send writes raw ESC/POS bytes to the printer.
func Send(t Target, data []byte, title string) error {
	switch t.Type {
	case "tcp":
		return sendTCP(t, data)
	case "windows", "usb":
		if t.Queue == "" {
			return errors.New("no Windows printer name set")
		}
		return sendSpooler(t.Queue, data, title)
	case "com":
		return sendSerial(t, data)
	}
	return fmt.Errorf("this device can't print over %q", t.Type)
}

func sendTCP(t Target, data []byte) error {
	port := t.Port
	if port == 0 {
		port = 9100
	}
	addr := net.JoinHostPort(t.Address, strconv.Itoa(port))
	conn, err := net.DialTimeout("tcp", addr, 5*time.Second)
	if err != nil {
		return unreachable{fmt.Errorf("printer at %s is not reachable: %w", addr, err)}
	}
	defer conn.Close()
	_ = conn.SetWriteDeadline(time.Now().Add(20 * time.Second))
	if _, err := conn.Write(data); err != nil {
		return fmt.Errorf("sending to %s failed: %w", addr, err)
	}
	// Give the printer a moment to drain its buffer before the socket closes (some clones drop the tail).
	time.Sleep(300 * time.Millisecond)
	return nil
}

func sendSerial(t Target, data []byte) error {
	baud := t.Baud
	if baud == 0 {
		baud = 9600
	}
	port, err := serial.Open(t.Address, &serial.Mode{BaudRate: baud})
	if err != nil {
		return unreachable{fmt.Errorf("could not open %s: %w (is the printer on and paired?)", t.Address, err)}
	}
	defer port.Close()
	for off := 0; off < len(data); off += 4096 { // chunks, so Bluetooth links keep up
		end := off + 4096
		if end > len(data) {
			end = len(data)
		}
		if _, err := port.Write(data[off:end]); err != nil {
			return fmt.Errorf("sending to %s failed: %w", t.Address, err)
		}
	}
	_ = port.Drain()
	return nil
}

// TestSlip is a small ESC/POS test print, used before the printer is added in the panel.
func TestSlip() []byte {
	b := []byte("\x1b@\x1ba\x01\x1d!\x11HelloTable\n\x1d!\x00Print Bridge test\n\n\x1ba\x00")
	b = append(b, []byte("If you can read this, the PC can reach\nthis printer. Add it in the panel under\nPrinters, then press Test print there.\n")...)
	b = append(b, []byte(time.Now().Format("02 Jan 2006 15:04")+"\n")...)
	return append(b, []byte("\x1bd\x03\x1dVB0")...)
}
