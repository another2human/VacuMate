package main

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestEmbeddedApp(t *testing.T) {
	for _, file := range []string{"/", "/styles.css", "/src/app.js", "/src/clock-worker.js", "/src/script-timeline.js", "/src/generator.js", "/src/generator-preview.js", "/src/funscript-importer.js", "/src/funscript-worker.js", "/src/funscript-project.js"} {
		r := httptest.NewRequest("GET", "http://localhost:4174"+file, nil)
		w := httptest.NewRecorder()
		appHandler().ServeHTTP(w, r)
		if w.Code != 200 || w.Body.Len() == 0 {
			t.Fatalf("%s: status=%d, bytes=%d", file, w.Code, w.Body.Len())
		}
		if w.Header().Get("Cache-Control") != "no-store" || !strings.Contains(w.Header().Get("Content-Security-Policy"), "frame-ancestors 'none'") {
			t.Fatalf("%s missing browser protection headers", file)
		}
		if strings.HasSuffix(file, ".js") && !strings.HasPrefix(w.Header().Get("Content-Type"), "text/javascript") {
			t.Fatalf("%s is not served as JavaScript", file)
		}
	}
}

func TestOnlyPublicAssetsServed(t *testing.T) {
	for _, file := range []string{"/.git/config", "/.env", "/launcher.go", "/server.mjs", "/README.md", "/package.json", "/src/../index.html", "/src/%2e%2e/index.html", "/src/not-present.js"} {
		w := httptest.NewRecorder()
		appHandler().ServeHTTP(w, httptest.NewRequest("GET", "http://localhost:4174"+file, nil))
		if w.Code != http.StatusNotFound {
			t.Fatalf("%s: status %d", file, w.Code)
		}
	}
}

func TestHostAndMethodGuards(t *testing.T) {
	for _, host := range []string{"attacker.example:4174", "localhost:4173", "192.168.1.1:4174"} {
		r := httptest.NewRequest("GET", "http://"+host+"/", nil)
		w := httptest.NewRecorder()
		appHandler().ServeHTTP(w, r)
		if w.Code != http.StatusForbidden {
			t.Fatalf("host %s accepted", host)
		}
	}
	w := httptest.NewRecorder()
	appHandler().ServeHTTP(w, httptest.NewRequest("POST", "http://localhost:4174/", nil))
	if w.Code != http.StatusMethodNotAllowed {
		t.Fatal("POST accepted")
	}
	w = httptest.NewRecorder()
	appHandler().ServeHTTP(w, httptest.NewRequest("HEAD", "http://localhost:4174/", nil))
	if w.Code != 200 || w.Body.Len() != 0 {
		t.Fatal("HEAD should return headers without body")
	}
}

func TestLauncherIdentity(t *testing.T) {
	w := httptest.NewRecorder()
	appHandler().ServeHTTP(w, httptest.NewRequest("GET", "http://127.0.0.1:4174/__vacumate_launcher", nil))
	var info map[string]string
	if w.Code != 200 || json.Unmarshal(w.Body.Bytes(), &info) != nil || info["launcher"] != launcherID || info["version"] != appVersion() || appVersion() == "unknown" {
		t.Fatal("missing standalone launcher identity/version")
	}
}

func TestRunningIdentity(t *testing.T) {
	for _, tc := range []struct {
		body    string
		known   bool
		version string
	}{
		{`{"launcher":"vacumate-standalone-v1","version":"0.1.0"}`, true, "0.1.0"},
		{`{"launcher":"vacumate-standalone-v1"}`, true, ""},
		{`{"launcher":"other"}`, false, ""},
		{`not json`, false, ""},
	} {
		w := httptest.NewRecorder()
		w.WriteString(tc.body)
		known, version := runningIdentity(w.Result())
		if known != tc.known || version != tc.version {
			t.Fatalf("%s: %v, %q", tc.body, known, version)
		}
	}
}
