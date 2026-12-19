package api

import (
	"encoding/json"
	"fmt"
	"net"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"
)

func TestSearchFilesValidation(t *testing.T) {
	handler := testAPI(t)

	cases := []struct {
		name string
		url  string
	}{
		{"missing serverId", "/api/files/search?path=/etc&q=nginx"},
		{"missing q", "/api/files/search?serverId=srv1&path=/etc"},
		{"whitespace q", "/api/files/search?serverId=srv1&path=/etc&q=%20%20%20"},
		{"nul in q", "/api/files/search?serverId=srv1&path=/etc&q=abc%00def"},
		{"oversized q", "/api/files/search?serverId=srv1&path=/etc&q=" + strings.Repeat("a", 257)},
		{"invalid limit", "/api/files/search?serverId=srv1&path=/etc&q=test&limit=notanumber"},
		{"nul in path", "/api/files/search?serverId=srv1&path=/etc%00bad&q=test"},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			req := httptest.NewRequest(http.MethodGet, tc.url, nil)
			rec := httptest.NewRecorder()
			handler.ServeHTTP(rec, req)
			if rec.Code != http.StatusBadRequest {
				t.Fatalf("%s: status %d, want 400: %s", tc.name, rec.Code, rec.Body.String())
			}
		})
	}
}

func TestSearchFilesUnknownServerReturnsNotFound(t *testing.T) {
	handler := testAPI(t)
	cases := []string{
		"/api/files/search?serverId=missing&path=/etc&q=listen&limit=0&caseSensitive=true",
		"/api/files/search?serverId=missing&path=~&q=listen&limit=9999&caseSensitive=1",
		"/api/files/search?serverId=missing&q=" + url.QueryEscape(strings.Repeat("a", 256)),
	}
	for _, rawURL := range cases {
		req := httptest.NewRequest(http.MethodGet, rawURL, nil)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)
		if rec.Code != http.StatusNotFound {
			t.Fatalf("%s: status %d, want 404: %s", rawURL, rec.Code, rec.Body.String())
		}
	}
}

func TestSearchFilesKnownServerWithUnavailableSSHReturnsBadGateway(t *testing.T) {
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer ln.Close()
	go func() {
		for {
			conn, acceptErr := ln.Accept()
			if acceptErr != nil {
				return
			}
			_ = conn.Close()
		}
	}()
	port := ln.Addr().(*net.TCPAddr).Port

	handler := testAPI(t)
	createBody := fmt.Sprintf(`{
		"name":"SearchBox",
		"host":"127.0.0.1",
		"port":%d,
		"username":"deploy",
		"authType":"password",
		"password":"secret"
	}`, port)
	createReq := httptest.NewRequest(http.MethodPost, "/api/servers", strings.NewReader(createBody))
	createReq.Header.Set("Content-Type", "application/json")
	createRec := httptest.NewRecorder()
	handler.ServeHTTP(createRec, createReq)
	if createRec.Code != http.StatusCreated {
		t.Fatalf("create failed: %d %s", createRec.Code, createRec.Body.String())
	}
	var created struct {
		ID string `json:"id"`
	}
	if err := json.Unmarshal(createRec.Body.Bytes(), &created); err != nil || created.ID == "" {
		t.Fatalf("unexpected create response: %s", createRec.Body.String())
	}

	req := httptest.NewRequest(http.MethodGet, "/api/files/search?serverId="+url.QueryEscape(created.ID)+"&path=/etc&q=server_name&limit=50", nil)
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, req)
	if rec.Code != http.StatusBadGateway {
		t.Fatalf("status %d, want 502: %s", rec.Code, rec.Body.String())
	}
}
