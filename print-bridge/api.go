package main

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"time"
)

// API is the HelloTable backend as seen by a print device.
type API struct {
	Server string
	Token  string
	client *http.Client
}

type PairResult struct {
	AgentID string `json:"agent_id"`
	CafeID  string `json:"cafe_id"`
	Token   string `json:"token"`
}

type Transport struct {
	Type    string `json:"type"`
	Address string `json:"address,omitempty"`
	Port    int    `json:"port,omitempty"`
	Queue   string `json:"queue,omitempty"`
	Baud    int    `json:"baud,omitempty"`
}

type PrinterConfig struct {
	ID        string    `json:"id"`
	Name      string    `json:"name"`
	Enabled   bool      `json:"enabled"`
	Transport Transport `json:"transport"`
}

type HeartbeatResult struct {
	AgentID     string          `json:"agent_id"`
	Printers    []PrinterConfig `json:"printers"`
	PollSeconds int             `json:"poll_seconds"`
}

type Job struct {
	ID         string         `json:"id"`
	PrinterID  string         `json:"printer_id"`
	Printer    *PrinterConfig `json:"printer"`
	PayloadB64 string         `json:"payload_b64"`
	Kind       string         `json:"kind"`
	Title      string         `json:"title"`
}

type Discovered struct {
	Type    string `json:"type"`
	Name    string `json:"name,omitempty"`
	Address string `json:"address,omitempty"`
	Port    int    `json:"port,omitempty"`
	Queue   string `json:"queue,omitempty"`
}

type PrinterStatus struct {
	PrinterID string `json:"printer_id"`
	Status    string `json:"status"`
	Error     string `json:"error,omitempty"`
}

// ErrUnpaired means the panel removed this device; the bridge stops instead of hammering the server.
var ErrUnpaired = errors.New("this device was removed in the panel: pair it again")

func (a *API) http() *http.Client {
	if a.client == nil {
		a.client = &http.Client{Timeout: 20 * time.Second}
	}
	return a.client
}

func (a *API) do(method, path string, body any, out any) error {
	var rd io.Reader
	if body != nil {
		raw, _ := json.Marshal(body)
		rd = bytes.NewReader(raw)
	}
	req, err := http.NewRequest(method, a.Server+path, rd)
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("User-Agent", "HelloTable-PrintBridge/"+version)
	if a.Token != "" {
		req.Header.Set("Authorization", "Bearer "+a.Token)
	}
	res, err := a.http().Do(req)
	if err != nil {
		return err
	}
	defer res.Body.Close()
	raw, _ := io.ReadAll(io.LimitReader(res.Body, 32<<20))
	if res.StatusCode == http.StatusUnauthorized && a.Token != "" {
		return ErrUnpaired
	}
	if res.StatusCode >= 400 {
		var e struct {
			Detail any `json:"detail"`
		}
		_ = json.Unmarshal(raw, &e)
		if s, ok := e.Detail.(string); ok {
			return errors.New(s)
		}
		return fmt.Errorf("server error %d", res.StatusCode)
	}
	if out != nil {
		return json.Unmarshal(raw, out)
	}
	return nil
}

func (a *API) Pair(code, name, platform, ver string) (*PairResult, error) {
	var r PairResult
	err := a.do("POST", "/v1/print-agent/pair", map[string]string{"code": code, "name": name, "platform": platform, "version": ver}, &r)
	return &r, err
}

func (a *API) Heartbeat(discovered []Discovered, statuses []PrinterStatus) (*HeartbeatResult, error) {
	body := map[string]any{"version": version, "platform": platformName(), "statuses": statuses}
	if discovered != nil {
		body["discovered"] = discovered
	}
	var r HeartbeatResult
	err := a.do("POST", "/v1/print-agent/heartbeat", body, &r)
	return &r, err
}

func (a *API) Jobs() ([]Job, error) {
	var r []Job
	err := a.do("GET", "/v1/print-agent/jobs", nil, &r)
	return r, err
}

func (a *API) Ack(jobID string, ok bool, errText string) error {
	return a.do("POST", "/v1/print-agent/jobs/"+jobID+"/ack", map[string]any{"ok": ok, "error": errText}, nil)
}

func (a *API) WSTicket() (string, error) {
	var r struct {
		Ticket string `json:"ticket"`
	}
	err := a.do("POST", "/v1/print-agent/ws-ticket", nil, &r)
	return r.Ticket, err
}
