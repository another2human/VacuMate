package main

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/coder/websocket"
	"github.com/coder/websocket/wsjson"
)

type uiSession struct {
	conn   *websocket.Conn
	active bool
	entry  *deviceEntry
}
type deviceEntry struct {
	token  string
	owner  *uiSession
	gate   sync.Mutex
	device *vendorDevice
}
type lifecycle struct {
	mu             sync.Mutex
	key            string
	sessions       map[*uiSession]bool
	devices        map[string]*deviceEntry
	startup, grace *time.Timer
	graceTime      time.Duration
	quitting       bool
	cleanup        sync.WaitGroup
	done           chan struct{}
	factory        func(string) *vendorDevice
}

func newLifecycle(startup, grace time.Duration) *lifecycle {
	key := make([]byte, 32)
	if _, err := rand.Read(key); err != nil {
		panic(err)
	}
	l := &lifecycle{key: hex.EncodeToString(key), sessions: map[*uiSession]bool{}, devices: map[string]*deviceEntry{}, graceTime: grace, done: make(chan struct{}), factory: newVendorDevice}
	l.startup = time.AfterFunc(startup, func() {
		l.stop(true)
	})
	return l
}
func (l *lifecycle) revokeLocked(s *uiSession) {
	e := s.entry
	s.entry = nil
	if e == nil || e.owner != s {
		return
	}
	e.owner = nil
	l.cleanup.Add(1)
	go func() {
		defer l.cleanup.Done()
		e.gate.Lock()
		defer e.gate.Unlock()
		results := []string{}
		for _, cmd := range []struct {
			method string
			args   []json.RawMessage
		}{{"stop", nil}, {"valve", []json.RawMessage{json.RawMessage(`"plus"`), json.RawMessage(`true`)}}, {"valve", []json.RawMessage{json.RawMessage(`"minus"`), json.RawMessage(`true`)}}} {
			_, err := e.device.call(cmd.method, cmd.args)
			status := "ok"
			if err != nil {
				status = "failed"
			}
			label := cmd.method
			if cmd.method == "valve" {
				var track string
				json.Unmarshal(cmd.args[0], &track)
				label += "-" + track
			}
			results = append(results, label+":"+status)
		}
		fmt.Println("VacuMate device cleanup:", strings.Join(results, ", "), "(physical state requires device confirmation).")
		e.device.token = ""
		l.mu.Lock()
		delete(l.devices, e.token)
		l.mu.Unlock()
	}()
}
func (l *lifecycle) detach(s *uiSession) {
	l.mu.Lock()
	defer l.mu.Unlock()
	if !s.active {
		return
	}
	s.active = false
	delete(l.sessions, s)
	l.revokeLocked(s)
	if len(l.sessions) == 0 && !l.quitting {
		if l.grace != nil {
			l.grace.Stop()
		}
		l.grace = time.AfterFunc(l.graceTime, func() {
			l.stop(true)
		})
	}
}
func (l *lifecycle) shutdown() { l.stop(false) }
func (l *lifecycle) stop(onlyIfEmpty bool) {
	l.mu.Lock()
	if l.quitting || (onlyIfEmpty && len(l.sessions) != 0) {
		l.mu.Unlock()
		return
	}
	l.quitting = true
	l.startup.Stop()
	if l.grace != nil {
		l.grace.Stop()
	}
	for s := range l.sessions {
		s.active = false
		l.revokeLocked(s)
		s.conn.CloseNow()
	}
	l.sessions = map[*uiSession]bool{}
	l.mu.Unlock()
	l.cleanup.Wait()
	close(l.done)
}
func (l *lifecycle) invoke(s *uiSession, method string, args []json.RawMessage) (any, error) {
	l.mu.Lock()
	if !s.active || l.quitting {
		l.mu.Unlock()
		return nil, errors.New("Session closed. Reconnect and restart manually.")
	}
	if method == "forget" {
		l.revokeLocked(s)
		l.mu.Unlock()
		return map[string]any{}, nil
	}
	e := s.entry
	if method == "connect" {
		var token string
		if len(args) != 1 || json.Unmarshal(args[0], &token) != nil || !validToken(token) {
			l.mu.Unlock()
			return nil, errors.New("Invalid connection code.")
		}
		if e != nil && e.token == token {
			method = "state"
			args = nil
		} else if e != nil || l.devices[token] != nil {
			l.mu.Unlock()
			return nil, errors.New("Device is controlled by another UI or cleanup is finishing. Wait, then reconnect.")
		}
		if e == nil {
			e = &deviceEntry{token: token, owner: s, device: l.factory(token)}
			l.devices[token] = e
			s.entry = e
		}
	}
	if e == nil {
		l.mu.Unlock()
		return nil, errors.New("Reconnect to your device before continuing.")
	}
	l.mu.Unlock()
	e.gate.Lock()
	defer e.gate.Unlock()
	l.mu.Lock()
	valid := s.active && e.owner == s && !l.quitting
	l.mu.Unlock()
	if !valid {
		return nil, errors.New("Control ended. Reconnect and restart manually.")
	}
	result, err := e.device.call(method, args)
	if err != nil {
		l.mu.Lock()
		l.revokeLocked(s)
		l.mu.Unlock()
		var remote *deviceError
		if errors.As(err, &remote) {
			return nil, remote
		}
		return nil, &deviceError{message: "Device request failed. Reconnect before restarting.", status: 502}
	}
	return result, nil
}
func (l *lifecycle) handler(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Host != "localhost:4174" && r.Host != "127.0.0.1:4174" {
			http.Error(w, "Invalid host", 403)
			return
		}
		if r.URL.Path == "/__vacumate/session" {
			l.mu.Lock()
			quitting := l.quitting
			l.mu.Unlock()
			if r.Method != "GET" || quitting {
				http.Error(w, "Unavailable", 403)
				return
			}
			w.Header().Set("Content-Type", "application/json")
			w.Header().Set("Cache-Control", "no-store")
			w.Header().Set("X-Content-Type-Options", "nosniff")
			json.NewEncoder(w).Encode(map[string]any{"protocol": 1, "key": l.key})
			return
		}
		if r.URL.Path != "/__vacumate/socket" {
			next.ServeHTTP(w, r)
			return
		}
		if r.Header.Get("Origin") != "http://"+r.Host {
			http.Error(w, "Invalid origin", 403)
			return
		}
		c, err := websocket.Accept(w, r, nil)
		if err != nil {
			return
		}
		defer c.CloseNow()
		c.SetReadLimit(4096)
		s := &uiSession{conn: c}
		defer l.detach(s)
		ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
		var auth struct{ Key string }
		err = wsjson.Read(ctx, c, &auth)
		cancel()
		if err != nil || auth.Key != l.key {
			return
		}
		l.mu.Lock()
		if l.quitting {
			l.mu.Unlock()
			return
		}
		s.active = true
		l.sessions[s] = true
		l.startup.Stop()
		if l.grace != nil {
			l.grace.Stop()
		}
		l.mu.Unlock()
		if wsjson.Write(context.Background(), c, map[string]any{"type": "ready", "protocol": 1}) != nil {
			return
		}
		pingCtx, stop := context.WithCancel(context.Background())
		defer stop()
		go func() {
			ticker := time.NewTicker(10 * time.Second)
			defer ticker.Stop()
			for {
				select {
				case <-pingCtx.Done():
					return
				case <-ticker.C:
					ctx, cancel := context.WithTimeout(pingCtx, 10*time.Second)
					err := c.Ping(ctx)
					cancel()
					if err != nil {
						c.CloseNow()
						return
					}
				}
			}
		}()

		type command struct {
			ID     int64             `json:"id"`
			Method string            `json:"method"`
			Args   []json.RawMessage `json:"args"`
		}
		commands := make(chan command, 32)
		defer close(commands)
		go func() {
			for msg := range commands {
				result, err := l.invoke(s, msg.Method, msg.Args)
				reply := map[string]any{"id": msg.ID, "result": result}
				if err != nil {
					status, retry := 409, int64(0)
					var remote *deviceError
					if errors.As(err, &remote) {
						status = remote.status
						retry = remote.retryAfter
					}
					reply = map[string]any{"id": msg.ID, "error": err.Error(), "status": status, "retryAfter": retry}
				}
				ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
				wsjson.Write(ctx, c, reply)
				cancel()
			}
		}()
		for {
			var msg command
			if wsjson.Read(context.Background(), c, &msg) != nil {
				return
			}
			if msg.ID <= 0 || len(msg.Args) > 2 {
				return
			}
			// A bounded queue keeps reading close frames while requests run.
			select {
			case commands <- msg:
			default:
				return
			}
		}
	})
}

type deviceError struct {
	message    string
	status     int
	retryAfter int64
}

func (e *deviceError) Error() string { return e.message }

type vendorDevice struct {
	token, base, discovery string
	client                 *http.Client
}

func newVendorDevice(token string) *vendorDevice {
	return &vendorDevice{token: token, discovery: "https://latency.autoblowapi.com", client: &http.Client{Timeout: 8 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}}
}
func validToken(token string) bool {
	if len(token) < 1 || len(token) > 512 {
		return false
	}
	for _, c := range token {
		if c < 33 || c > 126 || c == '"' || c == '\'' {
			return false
		}
	}
	return true
}
func (d *vendorDevice) request(base, path, method string, body any) (map[string]any, error) {
	if base == "" {
		return nil, errors.New("not connected")
	}
	var reader io.Reader
	if body != nil {
		data, err := json.Marshal(body)
		if err != nil {
			return nil, err
		}
		reader = strings.NewReader(string(data))
	}
	ctx, cancel := context.WithTimeout(context.Background(), 8*time.Second)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, method, base+"/vacuglide/"+path, reader)
	if err != nil {
		return nil, err
	}
	req.Header.Set("x-device-token", d.token)
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	res, err := d.client.Do(req)
	if err != nil {
		return nil, err
	}
	defer res.Body.Close()
	if res.StatusCode < 200 || res.StatusCode >= 300 {
		retry := int64(0)
		if res.StatusCode == 429 {
			retry = 5000
			if seconds, err := strconv.ParseFloat(res.Header.Get("Retry-After"), 64); err == nil {
				retry = int64(seconds * 1000)
			} else if until, err := http.ParseTime(res.Header.Get("Retry-After")); err == nil {
				retry = time.Until(until).Milliseconds()
			}
			if retry < 0 {
				retry = 0
			}
		}
		message := "Device request failed. Reconnect before restarting."
		switch res.StatusCode {
		case 429:
			message = "Rate limit reached. Playback halted; wait before reconnecting."
		case 401, 403:
			message = "Device token was rejected."
		case 502:
			message = "Device is offline. Reconnect, then press Play yourself."
		}
		return nil, &deviceError{message: message, status: res.StatusCode, retryAfter: retry}
	}
	var state map[string]any
	err = json.NewDecoder(io.LimitReader(res.Body, 65536)).Decode(&state)
	return state, err
}
func (d *vendorDevice) call(method string, args []json.RawMessage) (any, error) {
	bad := errors.New("invalid command")
	switch method {
	case "connect":
		result, err := d.request(d.discovery, "connected", "GET", nil)
		if err != nil {
			return nil, err
		}
		cluster, _ := result["cluster"].(string)
		allowed := false
		for _, region := range []string{"us-east-1", "us-east-2", "us-west-1", "us-west-2", "ca-central-1", "ap-southeast-2", "eu-west-2", "eu-central-1"} {
			if cluster == region+".autoblowapi.com" {
				allowed = true
			}
		}
		if result["connected"] != true || !allowed || (result["deviceType"] != nil && result["deviceType"] != "vacuglide") {
			return nil, bad
		}
		d.base = "https://" + cluster
		return d.request(d.base, "state", "GET", nil)
	case "state":
		if len(args) != 0 {
			return nil, bad
		}
		return d.request(d.base, "state", "GET", nil)
	case "stop":
		if len(args) != 0 {
			return nil, bad
		}
		return d.request(d.base, "target-speed/stop", "PUT", nil)
	case "speed":
		var n float64
		if len(args) != 1 || string(args[0]) == "null" || json.Unmarshal(args[0], &n) != nil || n < 0 || n > 100 {
			return nil, bad
		}
		return d.request(d.base, "target-speed", "PUT", map[string]any{"targetSpeed": int(n + 0.5)})
	case "script":
		var n int
		if len(args) != 1 || string(args[0]) == "null" || json.Unmarshal(args[0], &n) != nil || n < 0 || n > 29 {
			return nil, bad
		}
		return d.request(d.base, "local-script", "PUT", map[string]any{"localScriptIndex": n})
	case "valve":
		var track string
		var open bool
		if len(args) != 2 || string(args[1]) == "null" || json.Unmarshal(args[0], &track) != nil || json.Unmarshal(args[1], &open) != nil || (track != "plus" && track != "minus") {
			return nil, bad
		}
		return d.request(d.base, "valve/stroke-"+track, "PUT", map[string]any{"valveState": open})
	}
	return nil, bad
}
