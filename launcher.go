package main

import (
	"context"
	"embed"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io/fs"
	"net"
	"net/http"
	"os"
	"os/exec"
	"os/signal"
	"path"
	"path/filepath"
	"runtime"
	"strings"
	"syscall"
	"time"
)

// Only the browser application is included; project files and credentials are not served.
//
//go:embed index.html styles.css package.json src/*.js
var assets embed.FS

const launcherID = "vacumate-standalone-v1"

func appVersion() string {
	data, _ := assets.ReadFile("package.json")
	var info struct{ Version string }
	if json.Unmarshal(data, &info) != nil || info.Version == "" {
		return "unknown"
	}
	return info.Version
}

func appHandler() http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		// Reject alternative hostnames, including DNS names pointing at loopback.
		if r.Host != "localhost:4174" && r.Host != "127.0.0.1:4174" {
			http.Error(w, "Invalid host", http.StatusForbidden)
			return
		}
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("Referrer-Policy", "no-referrer")
		w.Header().Set("Content-Security-Policy", "default-src 'self'; connect-src 'self' ws://localhost:* ws://127.0.0.1:*; script-src 'self'; style-src 'self'; img-src 'self' data:; media-src 'self' blob:; worker-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'")
		if r.Method != http.MethodGet && r.Method != http.MethodHead {
			w.Header().Set("Allow", "GET, HEAD")
			http.Error(w, "Method not allowed", http.StatusMethodNotAllowed)
			return
		}
		if r.URL.Path == "/__vacumate_launcher" {
			w.Header().Set("Content-Type", "application/json")
			if r.Method != http.MethodHead {
				json.NewEncoder(w).Encode(map[string]string{"launcher": launcherID, "version": appVersion()})
			}
			return
		}
		name := strings.TrimPrefix(r.URL.Path, "/")
		if name == "" {
			name = "index.html"
		}
		if !fs.ValidPath(name) || (name != "index.html" && name != "styles.css" && !(strings.HasPrefix(name, "src/") && path.Ext(name) == ".js")) {
			http.NotFound(w, r)
			return
		}
		body, err := assets.ReadFile(name)
		if err != nil {
			http.NotFound(w, r)
			return
		}
		mime := map[string]string{".html": "text/html", ".css": "text/css", ".js": "text/javascript"}[path.Ext(name)]
		w.Header().Set("Content-Type", mime+"; charset=utf-8")
		if r.Method != http.MethodHead {
			w.Write(body)
		}
	})
}

func browserCommands(goos, url string) [][]string {
	switch goos {
	case "windows":
		var commands [][]string
		for _, base := range []string{os.Getenv("PROGRAMFILES"), os.Getenv("PROGRAMFILES(X86)"), os.Getenv("LOCALAPPDATA")} {
			if base != "" {
				commands = append(commands, []string{filepath.Join(base, "Google", "Chrome", "Application", "chrome.exe"), "--new-window", url})
			}
		}
		return append(commands, []string{"chrome.exe", "--new-window", url}, []string{"chromium.exe", "--new-window", url})
	case "darwin":
		return [][]string{{"open", "-a", "Google Chrome", url}, {"open", "-a", "Chromium", url}}
	default:
		var commands [][]string
		for _, binary := range []string{"google-chrome", "google-chrome-stable", "chromium", "chromium-browser"} {
			commands = append(commands, []string{binary, "--new-window", url})
		}
		return commands
	}
}

func openBrowser(url string) error {
	for _, args := range browserCommands(runtime.GOOS, url) {
		cmd := exec.Command(args[0], args[1:]...)
		// Browser processes often stay alive. Reap them without blocking the server.
		if err := cmd.Start(); err == nil {
			go cmd.Wait()
			return nil
		}
	}
	return errors.New("Chrome/Chromium was not found. Open the address above in Chrome or Chromium")
}

func alreadyRunning() (bool, string) {
	client := &http.Client{Timeout: time.Second, Transport: &http.Transport{Proxy: nil}, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	response, err := client.Get("http://127.0.0.1:4174/__vacumate_launcher")
	if err != nil {
		return false, ""
	}
	defer response.Body.Close()
	return runningIdentity(response)
}

func runningIdentity(response *http.Response) (bool, string) {
	var info struct {
		Launcher string
		Version  string
	}
	known := response.StatusCode == http.StatusOK && json.NewDecoder(http.MaxBytesReader(nil, response.Body, 1024)).Decode(&info) == nil && info.Launcher == launcherID
	return known, info.Version
}

func run() error {
	noBrowser := flag.Bool("no-browser", false, "start the local server without opening Chrome/Chromium")
	flag.Parse()
	const url = "http://localhost:4174/"
	listener, err := net.Listen("tcp4", "127.0.0.1:4174")
	if err != nil {
		if !errors.Is(err, syscall.EADDRINUSE) {
			return fmt.Errorf("cannot start the local VacuMate server: %w", err)
		}
		if running, version := alreadyRunning(); running {
			if version != appVersion() {
				if version == "" {
					version = "an older, unversioned build"
				}
				return fmt.Errorf("VacuMate %s is already running. Stop playback inside the app, quit that launcher, then run version %s again", version, appVersion())
			}
			fmt.Println("VacuMate is already running:", url)
			if !*noBrowser {
				return openBrowser(url)
			}
			return nil
		}
		return fmt.Errorf("cannot start VacuMate: local port 4174 is in use. Close the other application using it and try again: %w", err)
	}
	lifecycle := newLifecycle(60*time.Second, 5*time.Second)
	server := &http.Server{Handler: lifecycle.handler(appHandler()), ReadHeaderTimeout: 5 * time.Second, IdleTimeout: 30 * time.Second}
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	go func() {
		select {
		case <-ctx.Done():
			lifecycle.shutdown()
		case <-lifecycle.done:
		}
		shutdown, cancel := context.WithTimeout(context.Background(), 3*time.Second)
		defer cancel()
		server.Shutdown(shutdown)
	}()
	fmt.Printf("VacuMate\n\nOpen: %s\n\nOpen within 60 seconds. Closing the last UI quits after about 5 seconds and device cleanup.\nKeep the computer awake during use. Ctrl+C also stops the app.\n\n", url)
	if !*noBrowser {
		if err := openBrowser(url); err != nil {
			fmt.Println(err)
		}
	}
	if err := server.Serve(listener); err != nil && !errors.Is(err, http.ErrServerClosed) {
		return err
	}
	return nil
}

func main() {
	if err := run(); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}
