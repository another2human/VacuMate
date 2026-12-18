package main

import (
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"os"
	"strings"
	"testing"
	"time"
)

// Test-only subprocess entry point; production has no destination/timer overrides.
func TestLifecycleProcess(t *testing.T) {
	if os.Getenv("VACUMATE_TEST_PROCESS") != "1" {
		return
	}
	target, err := url.Parse(os.Getenv("VACUMATE_TEST_VENDOR"))
	if err != nil {
		panic(err)
	}
	l := newLifecycle(800*time.Millisecond, 150*time.Millisecond)
	l.factory = func(token string) *vendorDevice {
		d := newVendorDevice(token)
		d.client.Transport = roundTripFunc(func(r *http.Request) (*http.Response, error) {
			copy := r.Clone(r.Context())
			copy.URL.Scheme = target.Scheme
			copy.URL.Host = target.Host
			return http.DefaultTransport.RoundTrip(copy)
		})
		return d
	}
	listener, err := net.Listen("tcp4", "127.0.0.1:0")
	if err != nil {
		panic(err)
	}
	server := &http.Server{Handler: l.handler(appHandler())}
	go server.Serve(listener)
	fmt.Println("TEST_PORT", listener.Addr().(*net.TCPAddr).Port)
	<-l.done
	server.Close()
	os.Exit(0)
}

type roundTripFunc func(*http.Request) (*http.Response, error)

func (f roundTripFunc) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

func TestVendorRejectsInvalidCommands(t *testing.T) {
	d := newVendorDevice("test")
	for _, method := range []string{"arbitrary-path", "speed", "valve", "script"} {
		if _, err := d.call(method, nil); err == nil {
			t.Fatal("accepted", method)
		}
	}
	for _, token := range []string{"", "space token", "\"secret\"", "line\n"} {
		if validToken(token) {
			t.Fatal("accepted invalid token")
		}
	}
}

func TestDeviceErrorPreservesRateLimit(t *testing.T) {
	d := newVendorDevice("test")
	d.base = "https://eu-central-1.autoblowapi.com"
	d.client.Transport = roundTripFunc(func(r *http.Request) (*http.Response, error) {
		return &http.Response{StatusCode: 429, Header: http.Header{"Retry-After": []string{"8"}}, Body: io.NopCloser(strings.NewReader("{}"))}, nil
	})
	_, err := d.call("stop", nil)
	var remote *deviceError
	if !errors.As(err, &remote) || remote.status != 429 || remote.retryAfter != 8000 {
		t.Fatal("lost rate limit details", err)
	}
}
