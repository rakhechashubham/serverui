package filesystem

import (
	"context"
	"errors"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"testing"

	sshx "serverui/server/internal/ssh"
)

type fakeExitError struct {
	code int
}

func (e fakeExitError) Error() string   { return "exit status" }
func (e fakeExitError) ExitStatus() int { return e.code }

func TestSearchCommandQuotingAndStructure(t *testing.T) {
	cmd := searchCommand("/var/www/../etc", "-rf $(id); 'needle'", 50, false)

	if !strings.Contains(cmd, "if command -v rg >/dev/null 2>&1; then ") {
		t.Fatalf("missing explicit rg/grep if-else branch: %s", cmd)
	}
	if strings.Contains(cmd, "|| grep") {
		t.Fatalf("must not chain rg || grep: %s", cmd)
	}
	if !strings.Contains(cmd, "--no-messages --max-columns 500 -F -i --max-count 51 --glob '!.git' --glob '!node_modules' -- ") {
		t.Fatalf("unexpected rg flags: %s", cmd)
	}
	if !strings.Contains(cmd, "grep -rnIHFs -i --exclude-dir=.git --exclude-dir=node_modules -- ") {
		t.Fatalf("unexpected grep flags: %s", cmd)
	}
	wantQuotedQuery := `'-rf $(id); '\''needle'\'''`
	if !strings.Contains(cmd, wantQuotedQuery) {
		t.Fatalf("query not properly shell-quoted: %s", cmd)
	}
	if !strings.Contains(cmd, "'/var/etc'") {
		t.Fatalf("dir not cleaned and quoted: %s", cmd)
	}

	csCmd := searchCommand("/etc", "ServerName", 100, true)
	if strings.Contains(csCmd, " -i ") {
		t.Fatalf("case-sensitive command must not include -i: %s", csCmd)
	}
}

func TestParseSearchLineColonPaths(t *testing.T) {
	cases := []struct {
		name string
		line string
		want SearchMatch
	}{
		{
			name: "rg iso timestamp path",
			line: "/var/log/2026-01-01T12:00:00Z.log:42:7:error: db down",
			want: SearchMatch{
				Path:   "/var/log/2026-01-01T12:00:00Z.log",
				Line:   42,
				Column: 7,
				Text:   "error: db down",
			},
		},
		{
			name: "rg systemd unit path",
			line: "/etc/systemd/system/foo@bar:baz.service:12:5:ExecStart=/usr/bin/app",
			want: SearchMatch{
				Path:   "/etc/systemd/system/foo@bar:baz.service",
				Line:   12,
				Column: 5,
				Text:   "ExecStart=/usr/bin/app",
			},
		},
		{
			name: "grep iso timestamp path",
			line: "/var/log/2026-01-01T12:00:00Z.log:9:hello:world",
			want: SearchMatch{
				Path: "/var/log/2026-01-01T12:00:00Z.log",
				Line: 9,
				Text: "hello:world",
			},
		},
		{
			name: "grep port in text",
			line: "/etc/app.conf:15:port:8080:listen",
			want: SearchMatch{
				Path: "/etc/app.conf",
				Line: 15,
				Text: "port:8080:listen",
			},
		},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			got, ok := parseSearchLine(tc.line)
			if !ok {
				t.Fatalf("failed to parse %q", tc.line)
			}
			if got != tc.want {
				t.Fatalf("got %+v, want %+v", got, tc.want)
			}
		})
	}

	longText := strings.Repeat("x", 500)
	got, ok := parseSearchLine("/tmp/a.txt:1:1:" + longText)
	if !ok || len(got.Text) != maxSearchMatchTextLen {
		t.Fatalf("expected text truncated to %d, got ok=%v len=%d", maxSearchMatchTextLen, ok, len(got.Text))
	}
}

func TestSearchExitStatusesAndLimitCancellation(t *testing.T) {
	t.Run("exit 1 returns empty matches without error", func(t *testing.T) {
		svc := &Service{
			streamFn: func(ctx context.Context, serverID, command string, onLine func(string)) ([]byte, error) {
				return nil, fakeExitError{code: 1}
			},
		}
		res, err := svc.Search(context.Background(), "srv1", "/etc", "missing", 100, false)
		if err != nil {
			t.Fatalf("unexpected error: %v", err)
		}
		if len(res.Matches) != 0 || res.Truncated {
			t.Fatalf("unexpected result: %+v", res)
		}
	})

	t.Run("exit 2 with matches returns partial results", func(t *testing.T) {
		svc := &Service{
			streamFn: func(ctx context.Context, serverID, command string, onLine func(string)) ([]byte, error) {
				onLine("/etc/nginx/nginx.conf:5:2:worker_processes 1;")
				return []byte("permission denied"), fakeExitError{code: 2}
			},
		}
		res, err := svc.Search(context.Background(), "srv1", "/etc", "worker_processes", 100, false)
		if err != nil {
			t.Fatalf("unexpected error: %v", err)
		}
		if len(res.Matches) != 1 || res.Matches[0].Line != 5 {
			t.Fatalf("unexpected matches: %+v", res.Matches)
		}
	})

	t.Run("exit 2 without matches returns error", func(t *testing.T) {
		svc := &Service{
			streamFn: func(ctx context.Context, serverID, command string, onLine func(string)) ([]byte, error) {
				return []byte("grep: /root: Permission denied"), fakeExitError{code: 2}
			},
		}
		if _, err := svc.Search(context.Background(), "srv1", "/root", "secret", 100, false); err == nil {
			t.Fatal("expected error for exit 2 with 0 matches")
		}
	})

	t.Run("busybox exclude-dir fallback", func(t *testing.T) {
		calls := 0
		svc := &Service{
			streamFn: func(ctx context.Context, serverID, command string, onLine func(string)) ([]byte, error) {
				calls++
				if calls == 1 {
					return []byte("grep: unrecognized option '--exclude-dir=.git'"), fakeExitError{code: 2}
				}
				if strings.Contains(command, "--exclude-dir") {
					t.Fatalf("fallback command still had --exclude-dir: %s", command)
				}
				onLine("/etc/hosts:1:127.0.0.1 localhost")
				return nil, nil
			},
		}
		res, err := svc.Search(context.Background(), "srv1", "/etc", "localhost", 100, false)
		if err != nil {
			t.Fatalf("unexpected error: %v", err)
		}
		if calls != 2 || len(res.Matches) != 1 {
			t.Fatalf("calls=%d matches=%+v", calls, res.Matches)
		}
	})

	t.Run("limit reached cancels stream cleanly", func(t *testing.T) {
		svc := &Service{
			streamFn: func(ctx context.Context, serverID, command string, onLine func(string)) ([]byte, error) {
				onLine("/a.txt:1:1:m1")
				onLine("/a.txt:2:1:m2")
				onLine("/a.txt:3:1:m3")
				return nil, ctx.Err()
			},
		}
		res, err := svc.Search(context.Background(), "srv1", "/", "m", 2, false)
		if err != nil {
			t.Fatalf("unexpected error: %v", err)
		}
		if !res.Truncated || len(res.Matches) != 2 {
			t.Fatalf("expected 2 truncated matches, got %+v", res)
		}
	})

	t.Run("exact limit is not truncated", func(t *testing.T) {
		svc := &Service{
			streamFn: func(ctx context.Context, serverID, command string, onLine func(string)) ([]byte, error) {
				onLine("/a.txt:1:1:m1")
				onLine("/a.txt:2:1:m2")
				return nil, nil
			},
		}
		res, err := svc.Search(context.Background(), "srv1", "/", "m", 2, false)
		if err != nil {
			t.Fatalf("unexpected error: %v", err)
		}
		if res.Truncated || len(res.Matches) != 2 {
			t.Fatalf("expected 2 non-truncated matches, got %+v", res)
		}
	})

	t.Run("stdout 1 MiB cap truncates cleanly", func(t *testing.T) {
		svc := &Service{
			streamFn: func(ctx context.Context, serverID, command string, onLine func(string)) ([]byte, error) {
				chunk := strings.Repeat("a", 500)
				for i := 1; i <= 3000; i++ {
					if ctx.Err() != nil {
						return nil, ctx.Err()
					}
					onLine("/big.txt:1:1:" + chunk)
				}
				return nil, nil
			},
		}
		res, err := svc.Search(context.Background(), "srv1", "/", "a", 500, false)
		if err != nil {
			t.Fatalf("unexpected error: %v", err)
		}
		if !res.Truncated {
			t.Fatal("expected stdout cap to mark result truncated")
		}
	})

	t.Run("parent context cancellation returns error", func(t *testing.T) {
		ctx, cancel := context.WithCancel(context.Background())
		cancel()
		svc := &Service{
			streamFn: func(ctx context.Context, serverID, command string, onLine func(string)) ([]byte, error) {
				return nil, errors.New("killed")
			},
		}
		if _, err := svc.Search(ctx, "srv1", "/", "x", 10, false); err == nil {
			t.Fatal("expected error on cancelled parent ctx")
		}
	})
}

func TestSearchValidation(t *testing.T) {
	svc := &Service{
		streamFn: func(ctx context.Context, serverID, command string, onLine func(string)) ([]byte, error) {
			t.Fatal("stream should not be called on invalid input")
			return nil, nil
		},
	}
	if _, err := svc.Search(context.Background(), "srv1", "/", "   ", 10, false); err == nil {
		t.Fatal("expected error for blank query")
	}
	if _, err := svc.Search(context.Background(), "srv1", "/", "a\x00b", 10, false); err == nil {
		t.Fatal("expected error for NUL byte in query")
	}
	if _, err := svc.Search(context.Background(), "srv1", "/", strings.Repeat("a", 257), 10, false); err == nil {
		t.Fatal("expected error for >256 byte query")
	}
}

func TestReadBoundedLinesSurvivesOversizedLine(t *testing.T) {
	hugeLine := strings.Repeat("m", (1<<20)+128*1024)
	input := hugeLine + "\n/app/ok.ts:12:3:needle\n"
	var lines []string
	sshx.ReadBoundedLines(strings.NewReader(input), 1<<20, func(line string) {
		lines = append(lines, line)
	})
	if len(lines) != 2 {
		t.Fatalf("expected 2 lines, got %d", len(lines))
	}
	if len(lines[0]) != 1<<20 {
		t.Fatalf("first line len = %d, want %d", len(lines[0]), 1<<20)
	}
	if lines[1] != "/app/ok.ts:12:3:needle" {
		t.Fatalf("second line = %q", lines[1])
	}
}

func TestSearchCommandUnixFixture(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("unix shell fixtures require a non-Windows host")
	}
	if _, err := exec.LookPath("sh"); err != nil {
		t.Skip("sh not available")
	}
	dir := t.TempDir()
	write(t, filepath.Join(dir, "it's.conf"), "hello needle\n")
	write(t, filepath.Join(dir, ".git", "config"), "needle\n")
	out, err := exec.Command("sh", "-c", searchCommand(dir, "needle", 10, false)).Output()
	if err != nil {
		t.Fatalf("search command failed: %v", err)
	}
	lines := strings.Split(strings.TrimSpace(string(out)), "\n")
	if len(lines) != 1 {
		t.Fatalf("expected 1 match excluding .git, got %v", lines)
	}
	match, ok := parseSearchLine(lines[0])
	if !ok || !strings.HasSuffix(match.Path, "it's.conf") || match.Line != 1 {
		t.Fatalf("unexpected match: %+v (%v)", match, ok)
	}
}
