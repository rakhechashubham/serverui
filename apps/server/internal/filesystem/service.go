package filesystem

import (
	"context"
	"errors"
	"fmt"
	"io"
	"os"
	"strings"
	"time"

	"github.com/pkg/sftp"
	sshx "serverui/server/internal/ssh"
)

const maxReadBytes = 2 << 20

var (
	ErrNotFound   = errors.New("file not found")
	ErrPermission = errors.New("permission denied")
)

type Preview struct {
	Path      string `json:"path"`
	Content   string `json:"content"`
	Size      int64  `json:"size"`
	Truncated bool   `json:"truncated"`
	Mime      string `json:"mime"`
	Binary    bool   `json:"binary"`
	Writable  bool   `json:"writable"`
}

type Entry struct {
	Name    string `json:"name"`
	Path    string `json:"path"`
	Type    string `json:"type"`
	Size    int64  `json:"size"`
	Mode    string `json:"mode"`
	ModTime string `json:"modified"`
	Mime    string `json:"mime,omitempty"`
}

type fsFile interface {
	io.Reader
	io.Writer
	io.Closer
}

type fsClient interface {
	Stat(p string) (os.FileInfo, error)
	Lstat(p string) (os.FileInfo, error)
	RealPath(p string) (string, error)
	Open(p string) (fsFile, error)
	OpenFile(p string, f int) (fsFile, error)
	Chmod(p string, mode os.FileMode) error
	PosixRename(oldname, newname string) error
	Rename(oldname, newname string) error
	Remove(p string) error
	Close() error
}

type sftpClientAdapter struct {
	*sftp.Client
}

func (a sftpClientAdapter) Open(p string) (fsFile, error) {
	f, err := a.Client.Open(p)
	if err != nil {
		return nil, err
	}
	return f, nil
}

func (a sftpClientAdapter) OpenFile(p string, flags int) (fsFile, error) {
	f, err := a.Client.OpenFile(p, flags)
	if err != nil {
		return nil, err
	}
	return f, nil
}

type Service struct {
	pool       *sshx.Pool
	openClient func(serverID string) (fsClient, error)
	streamFn   func(ctx context.Context, serverID, command string, onLine func(string)) ([]byte, error)
}

func New(pool *sshx.Pool) *Service {
	return &Service{pool: pool}
}

func (s *Service) fs(serverID string) (fsClient, error) {
	if s.openClient != nil {
		return s.openClient(serverID)
	}
	c, err := s.client(serverID)
	if err != nil {
		return nil, err
	}
	return sftpClientAdapter{c}, nil
}

func (s *Service) client(serverID string) (*sftp.Client, error) {
	if strings.TrimSpace(serverID) == "" {
		return nil, fmt.Errorf("server id is required")
	}
	conn, err := s.pool.Ensure(serverID)
	if err != nil {
		return nil, err
	}
	return sftp.NewClient(conn)
}

func (s *Service) List(serverID, rawPath string) ([]Entry, error) {
	cleaned, err := CleanPath(rawPath)
	if err != nil {
		return nil, err
	}
	client, err := s.client(serverID)
	if err != nil {
		return nil, err
	}
	defer client.Close()

	infos, err := client.ReadDir(cleaned)
	if err != nil {
		return nil, mapFSError(err)
	}
	entries := make([]Entry, 0, len(infos))
	for _, info := range infos {
		name := info.Name()
		entryPath := cleaned
		if cleaned == "/" {
			entryPath = "/" + name
		} else {
			entryPath = cleaned + "/" + name
		}
		kind := "file"
		mime := ""
		if info.IsDir() {
			kind = "dir"
		} else {
			mime = MIME(name)
		}
		entries = append(entries, Entry{
			Name:    name,
			Path:    entryPath,
			Type:    kind,
			Size:    info.Size(),
			Mode:    info.Mode().String(),
			ModTime: info.ModTime().UTC().Format(time.RFC3339),
			Mime:    mime,
		})
	}
	return entries, nil
}

// Home returns the SSH user's home directory (the SFTP session's starting
// directory), e.g. /root for root rather than /home/root.
func (s *Service) Home(serverID string) (string, error) {
	client, err := s.client(serverID)
	if err != nil {
		return "", err
	}
	defer client.Close()
	home, err := client.Getwd()
	if err != nil {
		return "", mapFSError(err)
	}
	return home, nil
}

func (s *Service) Read(serverID, rawPath string) (string, error) {
	preview, err := s.Preview(serverID, rawPath)
	if err != nil {
		return "", err
	}
	return preview.Content, nil
}

func (s *Service) Preview(serverID, rawPath string) (Preview, error) {
	cleaned, err := CleanPath(rawPath)
	if err != nil {
		return Preview{}, err
	}
	client, err := s.fs(serverID)
	if err != nil {
		return Preview{}, err
	}
	defer client.Close()

	info, err := client.Stat(cleaned)
	if err != nil {
		return Preview{}, mapFSError(err)
	}
	if info.IsDir() {
		return Preview{}, fmt.Errorf("not a file")
	}
	file, err := client.Open(cleaned)
	if err != nil {
		return Preview{}, mapFSError(err)
	}
	defer file.Close()
	data, err := io.ReadAll(io.LimitReader(file, maxReadBytes+1))
	if err != nil {
		return Preview{}, err
	}
	truncated := int64(len(data)) > maxReadBytes
	if truncated {
		data = data[:maxReadBytes]
	}
	mime := DetectMIME(info.Name(), data)
	binary := !LooksLikeText(data)
	content := ""
	if !binary {
		content = string(data)
	}
	// Opening for write without O_TRUNC or O_CREATE touches nothing, and answers with the
	// server's real permission check (owner, group, ACLs, read-only mounts) for this SSH user.
	writable := false
	if probe, err := client.OpenFile(cleaned, os.O_WRONLY); err == nil {
		writable = true
		_ = probe.Close()
	}
	return Preview{
		Path:      cleaned,
		Content:   content,
		Size:      info.Size(),
		Truncated: truncated,
		Mime:      mime,
		Binary:    binary,
		Writable:  writable,
	}, nil
}

func (s *Service) Write(serverID, rawPath string, content []byte) error {
	cleaned, err := CleanPath(rawPath)
	if err != nil {
		return err
	}
	if cleaned == "/" {
		return fmt.Errorf("not a file")
	}
	if len(content) > 32<<20 {
		return fmt.Errorf("file too large")
	}
	client, err := s.fs(serverID)
	if err != nil {
		return err
	}
	defer client.Close()

	info, statErr := client.Lstat(cleaned)
	if statErr != nil && !isNotExistErr(statErr) {
		return mapFSError(statErr)
	}
	if statErr == nil && info.IsDir() {
		return fmt.Errorf("not a file")
	}

	writeTarget := cleaned
	targetInfo := info
	targetErr := statErr

	if statErr == nil && info.Mode()&os.ModeSymlink != 0 {
		resolved, rpErr := client.RealPath(cleaned)
		if rpErr != nil {
			return s.directWrite(client, cleaned, content)
		}
		resolvedClean, cErr := CleanPath(resolved)
		if cErr != nil || resolvedClean == "/" {
			return s.directWrite(client, cleaned, content)
		}
		tInfo, tErr := client.Stat(resolvedClean)
		if tErr != nil && !isNotExistErr(tErr) {
			return s.directWrite(client, cleaned, content)
		}
		if tErr == nil && tInfo.IsDir() {
			return fmt.Errorf("not a file")
		}
		writeTarget = resolvedClean
		targetInfo = tInfo
		targetErr = tErr
	}

	tmpPath := tempName(writeTarget)
	tmpFile, tmpOpenErr := client.OpenFile(tmpPath, os.O_WRONLY|os.O_CREATE|os.O_EXCL)
	if tmpOpenErr != nil {
		return s.directWrite(client, cleaned, content)
	}

	if targetErr == nil && targetInfo != nil {
		_ = client.Chmod(tmpPath, targetInfo.Mode().Perm())
	}

	if err := writeAll(tmpFile, content); err != nil {
		_ = tmpFile.Close()
		_ = client.Remove(tmpPath)
		return mapFSError(err)
	}
	if err := tmpFile.Close(); err != nil {
		_ = client.Remove(tmpPath)
		return mapFSError(err)
	}

	renameErr := client.PosixRename(tmpPath, writeTarget)
	if renameErr != nil && targetErr != nil {
		// Non-OpenSSH servers may not support posix-rename; Rename is safe when target does not exist.
		renameErr = client.Rename(tmpPath, writeTarget)
	}
	if renameErr != nil {
		_ = client.Remove(tmpPath)
		return s.directWrite(client, cleaned, content)
	}
	return nil
}

func (s *Service) directWrite(client fsClient, target string, content []byte) error {
	file, err := client.OpenFile(target, os.O_WRONLY|os.O_CREATE|os.O_TRUNC)
	if err != nil {
		return mapFSError(err)
	}
	if err := writeAll(file, content); err != nil {
		_ = file.Close()
		return mapFSError(err)
	}
	if err := file.Close(); err != nil {
		return mapFSError(err)
	}
	return nil
}

func writeAll(w io.Writer, data []byte) error {
	for len(data) > 0 {
		n, err := w.Write(data)
		if err != nil {
			return err
		}
		if n <= 0 {
			return io.ErrShortWrite
		}
		data = data[n:]
	}
	return nil
}

func (s *Service) Create(serverID, rawPath string) error {
	cleaned, err := CleanPath(rawPath)
	if err != nil {
		return err
	}
	if cleaned == "/" {
		return fmt.Errorf("not a file")
	}
	client, err := s.client(serverID)
	if err != nil {
		return err
	}
	defer client.Close()
	file, err := client.OpenFile(cleaned, os.O_WRONLY|os.O_CREATE|os.O_EXCL)
	if err != nil {
		return mapFSError(err)
	}
	return file.Close()
}

func (s *Service) Mkdir(serverID, rawPath string) error {
	cleaned, err := CleanPath(rawPath)
	if err != nil {
		return err
	}
	client, err := s.client(serverID)
	if err != nil {
		return err
	}
	defer client.Close()
	if err := client.Mkdir(cleaned); err != nil {
		return mapFSError(err)
	}
	return nil
}

func (s *Service) Rename(serverID, fromRaw, toRaw string) error {
	from, err := CleanPath(fromRaw)
	if err != nil {
		return err
	}
	to, err := CleanPath(toRaw)
	if err != nil {
		return err
	}
	if from == "/" || to == "/" {
		return fmt.Errorf("invalid path")
	}
	client, err := s.client(serverID)
	if err != nil {
		return err
	}
	defer client.Close()
	if err := client.Rename(from, to); err != nil {
		return mapFSError(err)
	}
	return nil
}

func (s *Service) Delete(serverID, rawPath string) error {
	cleaned, err := CleanPath(rawPath)
	if err != nil {
		return err
	}
	if cleaned == "/" {
		return fmt.Errorf("refusing to delete root")
	}
	client, err := s.client(serverID)
	if err != nil {
		return err
	}
	defer client.Close()
	info, err := client.Stat(cleaned)
	if err != nil {
		return mapFSError(err)
	}
	if info.IsDir() {
		if err := client.RemoveDirectory(cleaned); err != nil {
			return mapFSError(err)
		}
		return nil
	}
	if err := client.Remove(cleaned); err != nil {
		return mapFSError(err)
	}
	return nil
}

func (s *Service) Download(serverID, rawPath string) (*sftp.File, os.FileInfo, *sftp.Client, error) {
	cleaned, err := CleanPath(rawPath)
	if err != nil {
		return nil, nil, nil, err
	}
	client, err := s.client(serverID)
	if err != nil {
		return nil, nil, nil, err
	}
	info, err := client.Stat(cleaned)
	if err != nil {
		_ = client.Close()
		return nil, nil, nil, mapFSError(err)
	}
	if info.IsDir() {
		_ = client.Close()
		return nil, nil, nil, fmt.Errorf("not a file")
	}
	file, err := client.Open(cleaned)
	if err != nil {
		_ = client.Close()
		return nil, nil, nil, mapFSError(err)
	}
	return file, info, client, nil
}

func isNotExistErr(err error) bool {
	if err == nil {
		return false
	}
	if errors.Is(err, ErrNotFound) || errors.Is(err, os.ErrNotExist) || os.IsNotExist(err) {
		return true
	}
	msg := strings.ToLower(err.Error())
	return strings.Contains(msg, "not exist") || strings.Contains(msg, "no such file")
}

func mapFSError(err error) error {
	if err == nil {
		return nil
	}
	if errors.Is(err, ErrNotFound) || errors.Is(err, os.ErrNotExist) || os.IsNotExist(err) {
		return ErrNotFound
	}
	if errors.Is(err, ErrPermission) || errors.Is(err, os.ErrPermission) || os.IsPermission(err) {
		return ErrPermission
	}
	msg := strings.ToLower(err.Error())
	switch {
	case strings.Contains(msg, "not exist"), strings.Contains(msg, "no such file"):
		return ErrNotFound
	case strings.Contains(msg, "permission denied"):
		return ErrPermission
	default:
		return fmt.Errorf("filesystem operation failed")
	}
}
