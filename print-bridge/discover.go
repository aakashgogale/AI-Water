package main

import (
	"net"
	"sort"
	"strings"
	"sync"
	"time"

	"go.bug.st/serial"
)

// Discover lists printers this PC can reach: installed printers, COM ports (USB-serial and
// paired Bluetooth printers) and devices answering on port 9100 in the local network.
func Discover(verbose bool) []Discovered {
	var out []Discovered
	for _, q := range windowsPrinters() {
		out = append(out, Discovered{Type: "windows", Name: q, Queue: q})
	}
	if ports, err := serial.GetPortsList(); err == nil {
		for _, p := range ports {
			out = append(out, Discovered{Type: "com", Name: p, Address: p})
		}
	}
	for _, ip := range scanLAN(9100) {
		out = append(out, Discovered{Type: "tcp", Name: "Network printer " + ip, Address: ip, Port: 9100})
	}
	return out
}

// scanLAN tries port 9100 on every address of this PC's local /24 networks.
func scanLAN(port int) []string {
	var subnets []net.IP
	addrs, _ := net.InterfaceAddrs()
	for _, a := range addrs {
		ipnet, ok := a.(*net.IPNet)
		if !ok {
			continue
		}
		ip4 := ipnet.IP.To4()
		if ip4 == nil || ip4.IsLoopback() || ip4.IsLinkLocalUnicast() || !ip4.IsPrivate() {
			continue
		}
		subnets = append(subnets, ip4)
	}
	var (
		mu    sync.Mutex
		found []string
		wg    sync.WaitGroup
		sem   = make(chan struct{}, 128)
		seen  = map[string]bool{}
	)
	for _, base := range subnets {
		prefix := strings.Join(strings.Split(base.String(), ".")[:3], ".")
		if seen[prefix] {
			continue
		}
		seen[prefix] = true
		for i := 1; i < 255; i++ {
			ip := prefix + "." + itoa(i)
			wg.Add(1)
			sem <- struct{}{}
			go func(ip string) {
				defer wg.Done()
				defer func() { <-sem }()
				conn, err := net.DialTimeout("tcp", net.JoinHostPort(ip, itoa(port)), 400*time.Millisecond)
				if err != nil {
					return
				}
				conn.Close()
				mu.Lock()
				found = append(found, ip)
				mu.Unlock()
			}(ip)
		}
	}
	wg.Wait()
	sort.Strings(found)
	return found
}

func itoa(i int) string {
	if i == 0 {
		return "0"
	}
	var b [12]byte
	n := len(b)
	for i > 0 {
		n--
		b[n] = byte('0' + i%10)
		i /= 10
	}
	return string(b[n:])
}
