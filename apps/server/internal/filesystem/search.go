package filesystem

import (
	"context"
	"errors"
	"fmt"
	"strconv"
	"strings"
	"time"
)

const (
	searchTimeout         = 15 * time.Second
	maxSearchStdoutBytes  = 1 << 20
	maxSearchMatchTextLen = 400
	defaultSearchLimit    = 100
	maxSearchLimit        = 500
	maxSearchQueryBytes   = 256
)

type SearchMatch struct {
	Path   string `json:"path"`
	Line   int    `json:"line"`
	Column int    `json:"column,omitempty"`
	Text   string `json:"text"`
}

type SearchResult struct {
	Path      string        `json:"path"`
	Query     string        `json:"query"`
	Matches   []SearchMatch `json:"matches"`
	Truncated bool          `json:"truncated"`
}

type exitStatusError interface {
	error
	ExitStatus() int
}

func (s *Service) stream(ctx context.Context, serverID, command string, onLine func(string)) ([]byte, error) {
	if s.streamFn != nil {
		return s.streamFn(ctx, serverID, command, onLine)
	}
	if strings.TrimSpace(serverID) == "" {
		return nil, fmt.Errorf("server id is required")
	}
	return s.pool.Stream(ctx, serverID, command, onLine)
}

func searchCommand(dir, query string, limit int, caseSensitive bool) string {
	if cleaned, err := CleanPath(dir); err == nil {
		dir = cleaned
	}
	if limit <= 0 {
		limit = defaultSearchLimit
	} else if limit > maxSearchLimit {
		limit = maxSearchLimit
	}
	perFileCap := limit + 1
	caseFlag := " -i"
	if caseSensitive {
		caseFlag = ""
	}
	q := shellQuote(query)
	d := shellQuote(dir)
	return fmt.Sprintf(
		"if command -v rg >/dev/null 2>&1; then "+
			"rg --vimgrep --no-heading --color=never --no-messages --max-columns 500 -F%s --max-count %d --glob '!.git' --glob '!node_modules' -- %s %s; "+
			"else "+
			"grep -rnIHFs%s --exclude-dir=.git --exclude-dir=node_modules -- %s %s; "+
			"fi",
		caseFlag, perFileCap, q, d,
		caseFlag, q, d,
	)
}

func portableGrepCommand(dir, query string, caseSensitive bool) string {
	if cleaned, err := CleanPath(dir); err == nil {
		dir = cleaned
	}
	caseFlag := " -i"
	if caseSensitive {
		caseFlag = ""
	}
	return fmt.Sprintf("grep -rnIHFs%s -- %s %s", caseFlag, shellQuote(query), shellQuote(dir))
}

func (s *Service) Search(ctx context.Context, serverID, rawPath, rawQuery string, limit int, caseSensitive bool) (SearchResult, error) {
	if strings.TrimSpace(serverID) == "" {
		return SearchResult{}, fmt.Errorf("server id is required")
	}
	cleaned, err := CleanPath(rawPath)
	if err != nil {
		return SearchResult{}, err
	}
	if strings.ContainsRune(rawQuery, 0) {
		return SearchResult{}, fmt.Errorf("invalid search query")
	}
	query := strings.TrimSpace(rawQuery)
	if query == "" || len(query) > maxSearchQueryBytes {
		return SearchResult{}, fmt.Errorf("invalid search query")
	}
	if limit <= 0 {
		limit = defaultSearchLimit
	} else if limit > maxSearchLimit {
		limit = maxSearchLimit
	}

	cmd := searchCommand(cleaned, query, limit, caseSensitive)
	matches, truncated, stderr, rawErr, err := s.runSearch(ctx, serverID, cmd, limit)
	if err != nil && len(matches) == 0 && isUnsupportedExcludeDir(rawErr, stderr) {
		fallbackCmd := portableGrepCommand(cleaned, query, caseSensitive)
		matches, truncated, _, _, err = s.runSearch(ctx, serverID, fallbackCmd, limit)
	}
	if err != nil {
		return SearchResult{}, err
	}
	if matches == nil {
		matches = []SearchMatch{}
	}
	return SearchResult{
		Path:      cleaned,
		Query:     query,
		Matches:   matches,
		Truncated: truncated,
	}, nil
}

func (s *Service) runSearch(ctx context.Context, serverID, command string, limit int) ([]SearchMatch, bool, []byte, error, error) {
	timeoutCtx, timeoutCancel := context.WithTimeout(ctx, searchTimeout)
	defer timeoutCancel()
	streamCtx, limitCancel := context.WithCancel(timeoutCtx)
	defer limitCancel()

	capHint := limit
	if capHint > 64 {
		capHint = 64
	}
	matches := make([]SearchMatch, 0, capHint)
	var totalBytes int
	truncated := false
	limitReached := false

	stderr, err := s.stream(streamCtx, serverID, command, func(line string) {
		if limitReached {
			return
		}
		totalBytes += len(line) + 1
		if match, ok := parseSearchLine(line); ok {
			if len(matches) >= limit {
				truncated = true
				limitReached = true
				limitCancel()
				return
			}
			matches = append(matches, match)
		}
		if totalBytes >= maxSearchStdoutBytes {
			truncated = true
			limitReached = true
			limitCancel()
		}
	})

	if limitReached && timeoutCtx.Err() == nil {
		return matches, true, stderr, nil, nil
	}
	if tErr := timeoutCtx.Err(); tErr != nil {
		if errors.Is(tErr, context.DeadlineExceeded) {
			return nil, false, stderr, tErr, fmt.Errorf("search timed out")
		}
		return nil, false, stderr, tErr, fmt.Errorf("search cancelled")
	}
	if err == nil {
		return matches, truncated, stderr, nil, nil
	}

	var exitErr exitStatusError
	if errors.As(err, &exitErr) {
		switch exitErr.ExitStatus() {
		case 1:
			// rg and grep exit 1 when zero matches are found.
			return []SearchMatch{}, false, stderr, err, nil
		default:
			// Exit 2 (or other non-zero) can occur on partial unreadable directories while
			// still emitting valid matches; preserve partial results when present.
			if len(matches) > 0 {
				return matches, truncated, stderr, err, nil
			}
			return nil, false, stderr, err, commandError(err, string(stderr), "search")
		}
	}
	return nil, false, stderr, err, err
}

func isUnsupportedExcludeDir(err error, stderr []byte) bool {
	var exitErr exitStatusError
	if !errors.As(err, &exitErr) || exitErr.ExitStatus() != 2 {
		return false
	}
	msg := strings.ToLower(string(stderr))
	return strings.Contains(msg, "exclude-dir") ||
		strings.Contains(msg, "unrecognized option") ||
		strings.Contains(msg, "illegal option") ||
		strings.Contains(msg, "invalid option")
}

func parseSearchLine(line string) (SearchMatch, bool) {
	if line == "" {
		return SearchMatch{}, false
	}
	// Pass 1: rg --vimgrep format -> path:line:col:text
	for i := 1; i < len(line); i++ {
		if line[i] != ':' {
			continue
		}
		rest := line[i+1:]
		c2 := strings.IndexByte(rest, ':')
		if c2 <= 0 {
			continue
		}
		lineNum, ok := parsePositiveInt(rest[:c2])
		if !ok {
			continue
		}
		afterLine := rest[c2+1:]
		c3 := strings.IndexByte(afterLine, ':')
		if c3 <= 0 {
			continue
		}
		colNum, ok := parsePositiveInt(afterLine[:c3])
		if !ok {
			continue
		}
		return SearchMatch{
			Path:   line[:i],
			Line:   lineNum,
			Column: colNum,
			Text:   truncateSearchText(afterLine[c3+1:], maxSearchMatchTextLen),
		}, true
	}

	// Pass 2: grep format -> path:line:text
	for i := 1; i < len(line); i++ {
		if line[i] != ':' {
			continue
		}
		rest := line[i+1:]
		c2 := strings.IndexByte(rest, ':')
		if c2 <= 0 {
			continue
		}
		lineNum, ok := parsePositiveInt(rest[:c2])
		if !ok {
			continue
		}
		return SearchMatch{
			Path: line[:i],
			Line: lineNum,
			Text: truncateSearchText(rest[c2+1:], maxSearchMatchTextLen),
		}, true
	}
	return SearchMatch{}, false
}

func parsePositiveInt(s string) (int, bool) {
	if s == "" || s[0] == '0' {
		return 0, false
	}
	for i := 0; i < len(s); i++ {
		if s[i] < '0' || s[i] > '9' {
			return 0, false
		}
	}
	n, err := strconv.Atoi(s)
	if err != nil || n <= 0 {
		return 0, false
	}
	return n, true
}

func truncateSearchText(s string, maxChars int) string {
	if len(s) <= maxChars {
		return s
	}
	count := 0
	for i := range s {
		if count == maxChars {
			return s[:i]
		}
		count++
	}
	return s
}
