package main

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"log"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"github.com/gorilla/websocket"
)

const discoverEvery = 5 * time.Minute

type Agent struct {
	cfg  *Config
	api  *API
	wake chan struct{}

	mu       sync.Mutex
	statuses map[string]PrinterStatus
	printed  map[string]time.Time // job IDs already printed, so a retried job never prints twice
}

func NewAgent(c *Config) *Agent {
	a := &Agent{
		cfg:      c,
		api:      &API{Server: c.Server, Token: c.Token},
		wake:     make(chan struct{}, 1),
		statuses: map[string]PrinterStatus{},
		printed:  map[string]time.Time{},
	}
	a.loadPrinted()
	return a
}

func (a *Agent) poke() {
	select {
	case a.wake <- struct{}{}:
	default:
	}
}

// Run keeps going until ctx ends or the device is removed in the panel.
func (a *Agent) Run(ctx context.Context) error {
	ctx, cancel := context.WithCancel(ctx)
	defer cancel()
	fatal := make(chan error, 1)
	stop := func(err error) {
		select {
		case fatal <- err:
		default:
		}
		cancel()
	}

	go a.listen(ctx)

	poll := 20 * time.Second
	var lastDiscover time.Time
	heartbeat := func() {
		var found []Discovered
		if time.Since(lastDiscover) > discoverEvery {
			found = Discover(false)
			if found == nil {
				found = []Discovered{}
			}
			lastDiscover = time.Now()
		}
		res, err := a.api.Heartbeat(found, a.takeStatuses())
		if errors.Is(err, ErrUnpaired) {
			stop(err)
			return
		}
		if err != nil {
			log.Printf("heartbeat failed: %v", err)
			return
		}
		if res.PollSeconds > 0 {
			poll = time.Duration(res.PollSeconds) * time.Second
		}
	}
	heartbeat()
	a.poke()

	hb := time.NewTicker(20 * time.Second)
	defer hb.Stop()
	timer := time.NewTimer(poll)
	defer timer.Stop()
	for {
		select {
		case <-ctx.Done():
			select {
			case err := <-fatal:
				return err
			default:
				return nil
			}
		case <-hb.C:
			heartbeat()
		case <-a.wake:
			if err := a.process(); errors.Is(err, ErrUnpaired) {
				stop(err)
			}
		case <-timer.C:
			if err := a.process(); errors.Is(err, ErrUnpaired) {
				stop(err)
			}
			timer.Reset(poll)
		}
	}
}

func (a *Agent) process() error {
	for round := 0; round < 10; round++ {
		jobs, err := a.api.Jobs()
		if err != nil {
			if !errors.Is(err, ErrUnpaired) {
				log.Printf("could not fetch jobs: %v", err)
			}
			return err
		}
		if len(jobs) == 0 {
			return nil
		}
		for _, job := range jobs {
			a.printJob(job)
		}
	}
	return nil
}

func (a *Agent) printJob(job Job) {
	if a.alreadyPrinted(job.ID) {
		_ = a.api.Ack(job.ID, true, "")
		return
	}
	if job.Printer == nil {
		_ = a.api.Ack(job.ID, false, "printer was removed")
		return
	}
	data, err := base64.StdEncoding.DecodeString(job.PayloadB64)
	if err != nil {
		_ = a.api.Ack(job.ID, false, "damaged print data")
		return
	}
	target := TargetFromTransport(job.Printer.Transport)
	err = Send(target, data, job.Title)
	if u := (unreachable{}); errors.As(err, &u) {
		// The first connect often wakes a sleeping printer (or a Bluetooth COM port), and the second one
		// works. Try once more here instead of waiting for the server's retry.
		log.Printf("job %s (%s): %v; trying once more", job.ID, job.Title, err)
		time.Sleep(1500 * time.Millisecond)
		err = Send(target, data, job.Title)
	}
	if err != nil {
		log.Printf("job %s (%s) failed on %s: %v", job.ID, job.Title, job.Printer.Name, err)
		a.setStatus(job.Printer.ID, "error", err.Error())
		if ackErr := a.api.Ack(job.ID, false, err.Error()); ackErr != nil {
			log.Printf("could not report the failure: %v", ackErr)
		}
		return
	}
	a.markPrinted(job.ID)
	a.setStatus(job.Printer.ID, "online", "")
	log.Printf("printed %s on %s", job.Title, job.Printer.Name)
	for i := 0; i < 3; i++ { // the print happened; make sure the server hears about it
		if err := a.api.Ack(job.ID, true, ""); err == nil || errors.Is(err, ErrUnpaired) {
			return
		}
		time.Sleep(time.Duration(i+1) * time.Second)
	}
}

// listen holds a WebSocket open so new KOTs print within a second instead of at the next poll.
func (a *Agent) listen(ctx context.Context) {
	backoff := time.Second
	for ctx.Err() == nil {
		err := a.listenOnce(ctx)
		if errors.Is(err, ErrUnpaired) || ctx.Err() != nil {
			return
		}
		if err != nil {
			log.Printf("live connection dropped: %v (retrying in %s)", err, backoff)
		}
		select {
		case <-ctx.Done():
			return
		case <-time.After(backoff):
		}
		if backoff < time.Minute {
			backoff *= 2
		}
	}
}

func (a *Agent) listenOnce(ctx context.Context) error {
	ticket, err := a.api.WSTicket()
	if err != nil {
		return err
	}
	u, err := url.Parse(a.cfg.Server)
	if err != nil {
		return err
	}
	if u.Scheme == "https" {
		u.Scheme = "wss"
	} else {
		u.Scheme = "ws"
	}
	u.Path = strings.TrimRight(u.Path, "/") + "/v1/ws"
	u.RawQuery = url.Values{"ticket": {ticket}}.Encode()
	conn, _, err := websocket.DefaultDialer.DialContext(ctx, u.String(), nil)
	if err != nil {
		return err
	}
	defer conn.Close()
	log.Printf("live connection open")
	a.poke() // catch up on anything queued while disconnected

	done := make(chan struct{})
	defer close(done)
	go func() {
		t := time.NewTicker(25 * time.Second)
		defer t.Stop()
		for {
			select {
			case <-done:
				return
			case <-ctx.Done():
				_ = conn.Close()
				return
			case <-t.C:
				if conn.WriteMessage(websocket.TextMessage, []byte(`{"type":"ping"}`)) != nil {
					return
				}
			}
		}
	}()
	for {
		_ = conn.SetReadDeadline(time.Now().Add(70 * time.Second))
		_, msg, err := conn.ReadMessage()
		if err != nil {
			return err
		}
		var evt struct {
			Type string `json:"type"`
		}
		if json.Unmarshal(msg, &evt) == nil && evt.Type == "print.job" {
			a.poke()
		}
	}
}

func (a *Agent) setStatus(printerID, status, errText string) {
	a.mu.Lock()
	defer a.mu.Unlock()
	if len(errText) > 190 {
		errText = errText[:190]
	}
	a.statuses[printerID] = PrinterStatus{PrinterID: printerID, Status: status, Error: errText}
}

func (a *Agent) takeStatuses() []PrinterStatus {
	a.mu.Lock()
	defer a.mu.Unlock()
	out := make([]PrinterStatus, 0, len(a.statuses))
	for _, s := range a.statuses {
		out = append(out, s)
	}
	a.statuses = map[string]PrinterStatus{}
	return out
}

func printedPath() string { return filepath.Join(dataDir(), "printed.json") }

func (a *Agent) loadPrinted() {
	raw, err := os.ReadFile(printedPath())
	if err == nil {
		_ = json.Unmarshal(raw, &a.printed)
	}
}

func (a *Agent) alreadyPrinted(id string) bool {
	a.mu.Lock()
	defer a.mu.Unlock()
	_, ok := a.printed[id]
	return ok
}

func (a *Agent) markPrinted(id string) {
	a.mu.Lock()
	defer a.mu.Unlock()
	a.printed[id] = time.Now()
	cutoff := time.Now().Add(-48 * time.Hour)
	for k, t := range a.printed {
		if t.Before(cutoff) {
			delete(a.printed, k)
		}
	}
	raw, _ := json.Marshal(a.printed)
	_ = os.MkdirAll(dataDir(), 0o700)
	_ = os.WriteFile(printedPath(), raw, 0o600)
}
