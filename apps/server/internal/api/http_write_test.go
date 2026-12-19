package api

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestDecodeJSONDefaultLimitRemains2MiB(t *testing.T) {
	handler := testAPI(t)
	oversized := `{"serverId":"srv1","path":"/` + strings.Repeat("a", (2<<20)+1024) + `"}`
	req := httptest.NewRequest(http.MethodPost, "/api/files/create", strings.NewReader(oversized))
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, req)
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("status %d, want 400: %s", rec.Code, rec.Body.String())
	}
	if !strings.Contains(rec.Body.String(), "invalid request") {
		t.Fatalf("unexpected body: %s", rec.Body.String())
	}
}

func TestWriteFileAcceptsUpTo8MiBJSONPayload(t *testing.T) {
	handler := testAPI(t)

	// 3 MiB content exceeds the default 2 MiB decodeJSON limit but fits within writeFile's 8 MiB limit.
	body3MiB := `{"serverId":"missing","path":"/tmp/large.txt","content":"` + strings.Repeat("x", 3<<20) + `"}`
	for _, method := range []string{http.MethodPut, http.MethodPost} {
		req := httptest.NewRequest(method, "/api/files/write", strings.NewReader(body3MiB))
		req.Header.Set("Content-Type", "application/json")
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)
		// Passes JSON decoding and fails only on unknown server lookup (404), not 400 invalid request.
		if rec.Code != http.StatusNotFound {
			t.Fatalf("%s 3 MiB payload: status %d, want 404: %s", method, rec.Code, rec.Body.String())
		}
	}

	// > 8 MiB payload must still be rejected by decodeJSONWithLimit.
	body9MiB := `{"serverId":"missing","path":"/tmp/huge.txt","content":"` + strings.Repeat("x", (8<<20)+1024) + `"}`
	req := httptest.NewRequest(http.MethodPut, "/api/files/write", strings.NewReader(body9MiB))
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	handler.ServeHTTP(rec, req)
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("9 MiB payload: status %d, want 400: %s", rec.Code, rec.Body.String())
	}
	var errResp map[string]string
	if err := json.Unmarshal(rec.Body.Bytes(), &errResp); err != nil || errResp["error"] != "invalid request" {
		t.Fatalf("unexpected error response: %s", rec.Body.String())
	}
}

func TestWriteFileValidation(t *testing.T) {
	handler := testAPI(t)

	cases := []struct {
		name string
		body string
	}{
		{"missing serverId", `{"path":"/tmp/a.txt","content":"hi"}`},
		{"blank path", `{"serverId":"srv1","path":"   ","content":"hi"}`},
		{"malformed json", `{`},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			req := httptest.NewRequest(http.MethodPut, "/api/files/write", strings.NewReader(tc.body))
			req.Header.Set("Content-Type", "application/json")
			rec := httptest.NewRecorder()
			handler.ServeHTTP(rec, req)
			if rec.Code != http.StatusBadRequest {
				t.Fatalf("status %d, want 400: %s", rec.Code, rec.Body.String())
			}
		})
	}
}
