package filesystem

import (
	"bytes"
	"errors"
	"io"
	"os"
	"path"
	"strings"
	"testing"
	"time"
)

type fakeFileInfo struct {
	name    string
	size    int64
	mode    os.FileMode
	modTime time.Time
}

func (f fakeFileInfo) Name() string       { return f.name }
func (f fakeFileInfo) Size() int64        { return f.size }
func (f fakeFileInfo) Mode() os.FileMode  { return f.mode }
func (f fakeFileInfo) ModTime() time.Time { return f.modTime }
func (f fakeFileInfo) IsDir() bool        { return f.mode.IsDir() }
func (f fakeFileInfo) Sys() any           { return nil }

type fakeFSNode struct {
	data    []byte
	mode    os.FileMode
	symlink string
}

type fakeFSFile struct {
	client   *fakeFSClient
	path     string
	flags    int
	readBuf  *bytes.Reader
	writeBuf bytes.Buffer
	writeErr error
	closeErr error
	closed   bool
}

func (f *fakeFSFile) Read(p []byte) (int, error) {
	if f.readBuf == nil {
		return 0, io.EOF
	}
	return f.readBuf.Read(p)
}

func (f *fakeFSFile) Write(p []byte) (int, error) {
	if f.writeErr != nil {
		return 0, f.writeErr
	}
	return f.writeBuf.Write(p)
}

func (f *fakeFSFile) Close() error {
	if f.closed {
		return nil
	}
	f.closed = true
	if f.closeErr != nil {
		return f.closeErr
	}
	if f.flags&(os.O_WRONLY|os.O_RDWR) != 0 && !f.client.readOnlyProbe(f.flags) {
		target := f.client.resolveFollow(f.path)
		existing, ok := f.client.files[target]
		mode := os.FileMode(0o644)
		if ok {
			mode = existing.mode
		}
		f.client.files[target] = &fakeFSNode{
			data: append([]byte(nil), f.writeBuf.Bytes()...),
			mode: mode,
		}
	}
	return nil
}

type fakeFSClient struct {
	files          map[string]*fakeFSNode
	readOnlyDirs   map[string]bool
	noPosixRename  bool
	failRealPath   bool
	tmpWriteErr    error
	tmpCloseErr    error
	posixRenameErr error
	ops            []string
}

func newFakeFSClient() *fakeFSClient {
	return &fakeFSClient{
		files:        map[string]*fakeFSNode{},
		readOnlyDirs: map[string]bool{},
	}
}

func (c *fakeFSClient) readOnlyProbe(flags int) bool {
	return flags == os.O_WRONLY
}

func (c *fakeFSClient) resolveFollow(p string) string {
	seen := 0
	for seen < 8 {
		n, ok := c.files[p]
		if !ok || n.symlink == "" {
			return p
		}
		p = n.symlink
		seen++
	}
	return p
}

func (c *fakeFSClient) Stat(p string) (os.FileInfo, error) {
	target := c.resolveFollow(p)
	n, ok := c.files[target]
	if !ok {
		return nil, os.ErrNotExist
	}
	return fakeFileInfo{
		name: path.Base(target),
		size: int64(len(n.data)),
		mode: n.mode,
	}, nil
}

func (c *fakeFSClient) Lstat(p string) (os.FileInfo, error) {
	n, ok := c.files[p]
	if !ok {
		return nil, os.ErrNotExist
	}
	mode := n.mode
	if n.symlink != "" {
		mode |= os.ModeSymlink
	}
	return fakeFileInfo{
		name: path.Base(p),
		size: int64(len(n.data)),
		mode: mode,
	}, nil
}

func (c *fakeFSClient) RealPath(p string) (string, error) {
	if c.failRealPath {
		return "", errors.New("realpath unsupported")
	}
	return c.resolveFollow(p), nil
}

func (c *fakeFSClient) Open(p string) (fsFile, error) {
	target := c.resolveFollow(p)
	n, ok := c.files[target]
	if !ok {
		return nil, os.ErrNotExist
	}
	return &fakeFSFile{
		client:  c,
		path:    target,
		readBuf: bytes.NewReader(n.data),
	}, nil
}

func (c *fakeFSClient) OpenFile(p string, f int) (fsFile, error) {
	dir := path.Dir(p)
	isTemp := strings.HasPrefix(path.Base(p), ".serverui-tmp-")
	if f&os.O_CREATE != 0 && c.readOnlyDirs[dir] {
		if _, exists := c.files[c.resolveFollow(p)]; !exists || f&os.O_EXCL != 0 {
			return nil, os.ErrPermission
		}
	}
	if f == os.O_WRONLY {
		target := c.resolveFollow(p)
		if _, ok := c.files[target]; !ok {
			return nil, os.ErrNotExist
		}
		return &fakeFSFile{client: c, path: p, flags: f}, nil
	}
	if f&os.O_CREATE != 0 {
		target := c.resolveFollow(p)
		if _, exists := c.files[target]; !exists {
			c.files[target] = &fakeFSNode{mode: 0o644}
		}
	}
	file := &fakeFSFile{
		client: c,
		path:   p,
		flags:  f,
	}
	if isTemp {
		file.writeErr = c.tmpWriteErr
		file.closeErr = c.tmpCloseErr
	}
	c.ops = append(c.ops, "openfile:"+p)
	return file, nil
}

func (c *fakeFSClient) Chmod(p string, mode os.FileMode) error {
	c.ops = append(c.ops, "chmod:"+p)
	n, ok := c.files[p]
	if !ok {
		return os.ErrNotExist
	}
	n.mode = mode
	return nil
}

func (c *fakeFSClient) PosixRename(oldname, newname string) error {
	c.ops = append(c.ops, "posix_rename:"+oldname+"->"+newname)
	if c.posixRenameErr != nil {
		return c.posixRenameErr
	}
	if c.noPosixRename {
		return errors.New("posix-rename unsupported")
	}
	n, ok := c.files[oldname]
	if !ok {
		return os.ErrNotExist
	}
	delete(c.files, oldname)
	c.files[newname] = n
	return nil
}

func (c *fakeFSClient) Rename(oldname, newname string) error {
	c.ops = append(c.ops, "rename:"+oldname+"->"+newname)
	n, ok := c.files[oldname]
	if !ok {
		return os.ErrNotExist
	}
	if _, exists := c.files[newname]; exists {
		return errors.New("file already exists")
	}
	delete(c.files, oldname)
	c.files[newname] = n
	return nil
}

func (c *fakeFSClient) Remove(p string) error {
	c.ops = append(c.ops, "remove:"+p)
	delete(c.files, p)
	return nil
}

func (c *fakeFSClient) Close() error { return nil }

func newTestFSService(client *fakeFSClient) *Service {
	return &Service{
		openClient: func(serverID string) (fsClient, error) {
			return client, nil
		},
	}
}

func TestPreviewReadLimit2MiB(t *testing.T) {
	if maxReadBytes != 2<<20 {
		t.Fatalf("maxReadBytes = %d, want %d", maxReadBytes, 2<<20)
	}
	client := newFakeFSClient()
	exact := bytes.Repeat([]byte("a"), 2<<20)
	over := bytes.Repeat([]byte("b"), (2<<20)+1)
	client.files["/tmp/exact.txt"] = &fakeFSNode{data: exact, mode: 0o644}
	client.files["/tmp/over.txt"] = &fakeFSNode{data: over, mode: 0o644}

	svc := newTestFSService(client)

	pExact, err := svc.Preview("srv1", "/tmp/exact.txt")
	if err != nil {
		t.Fatalf("Preview exact failed: %v", err)
	}
	if pExact.Truncated {
		t.Fatal("expected exact 2 MiB file not to be truncated")
	}
	if len(pExact.Content) != 2<<20 {
		t.Fatalf("got len %d, want %d", len(pExact.Content), 2<<20)
	}

	pOver, err := svc.Preview("srv1", "/tmp/over.txt")
	if err != nil {
		t.Fatalf("Preview over failed: %v", err)
	}
	if !pOver.Truncated {
		t.Fatal("expected 2 MiB + 1 file to be truncated")
	}
	if len(pOver.Content) != 2<<20 || pOver.Size != (2<<20)+1 {
		t.Fatalf("got len=%d size=%d", len(pOver.Content), pOver.Size)
	}
}

func TestWriteAtomicPreservesPermissions(t *testing.T) {
	client := newFakeFSClient()
	client.files["/etc/app.conf"] = &fakeFSNode{data: []byte("old"), mode: 0o640}
	svc := newTestFSService(client)

	if err := svc.Write("srv1", "/etc/app.conf", []byte("new-config")); err != nil {
		t.Fatalf("Write failed: %v", err)
	}
	got := client.files["/etc/app.conf"]
	if got == nil || string(got.data) != "new-config" {
		t.Fatalf("unexpected content: %+v", got)
	}
	if got.mode.Perm() != 0o640 {
		t.Fatalf("mode = %o, want 0640", got.mode.Perm())
	}
	var sawPosixRename bool
	for _, op := range client.ops {
		if strings.HasPrefix(op, "posix_rename:") && strings.HasSuffix(op, "->/etc/app.conf") {
			sawPosixRename = true
		}
	}
	if !sawPosixRename {
		t.Fatalf("expected atomic posix_rename, ops=%v", client.ops)
	}
}

func TestWriteNewFileFallsBackToStandardRename(t *testing.T) {
	client := newFakeFSClient()
	client.noPosixRename = true
	svc := newTestFSService(client)

	if err := svc.Write("srv1", "/tmp/new.txt", []byte("hello")); err != nil {
		t.Fatalf("Write failed: %v", err)
	}
	if string(client.files["/tmp/new.txt"].data) != "hello" {
		t.Fatalf("got %q", string(client.files["/tmp/new.txt"].data))
	}
}

func TestWritePreservesSymlink(t *testing.T) {
	client := newFakeFSClient()
	client.files["/var/releases/v1.conf"] = &fakeFSNode{data: []byte("v1"), mode: 0o600}
	client.files["/etc/current.conf"] = &fakeFSNode{symlink: "/var/releases/v1.conf", mode: 0o777}
	svc := newTestFSService(client)

	if err := svc.Write("srv1", "/etc/current.conf", []byte("v2")); err != nil {
		t.Fatalf("Write failed: %v", err)
	}
	link := client.files["/etc/current.conf"]
	if link == nil || link.symlink != "/var/releases/v1.conf" {
		t.Fatalf("symlink was overwritten: %+v", link)
	}
	target := client.files["/var/releases/v1.conf"]
	if target == nil || string(target.data) != "v2" || target.mode.Perm() != 0o600 {
		t.Fatalf("target not updated properly: %+v", target)
	}
}

func TestWriteCloseErrorDoesNotMaskOrFallback(t *testing.T) {
	client := newFakeFSClient()
	client.files["/etc/app.conf"] = &fakeFSNode{data: []byte("original"), mode: 0o644}
	client.tmpCloseErr = errors.New("disk full on close")
	svc := newTestFSService(client)

	err := svc.Write("srv1", "/etc/app.conf", []byte("corrupted"))
	if err == nil {
		t.Fatal("expected error when tmpFile.Close fails")
	}
	if string(client.files["/etc/app.conf"].data) != "original" {
		t.Fatalf("original file was modified: %q", string(client.files["/etc/app.conf"].data))
	}
	for _, op := range client.ops {
		if strings.HasPrefix(op, "posix_rename:") || strings.HasPrefix(op, "rename:") {
			t.Fatalf("should not rename after Close failure: %v", client.ops)
		}
		if op == "openfile:/etc/app.conf" {
			t.Fatalf("should not fall back to direct write after Close failure: %v", client.ops)
		}
	}
}

func TestWriteDataErrorDoesNotMaskOrFallback(t *testing.T) {
	client := newFakeFSClient()
	client.files["/etc/app.conf"] = &fakeFSNode{data: []byte("original"), mode: 0o644}
	client.tmpWriteErr = errors.New("ssh stream broken")
	svc := newTestFSService(client)

	err := svc.Write("srv1", "/etc/app.conf", []byte("partial"))
	if err == nil {
		t.Fatal("expected error when writeAll fails")
	}
	if string(client.files["/etc/app.conf"].data) != "original" {
		t.Fatalf("original file was modified: %q", string(client.files["/etc/app.conf"].data))
	}
	for _, op := range client.ops {
		if strings.HasPrefix(op, "posix_rename:") || strings.HasPrefix(op, "rename:") || op == "openfile:/etc/app.conf" {
			t.Fatalf("unexpected rename/fallback after write failure: %v", client.ops)
		}
	}
}

func TestWritePermissionDeniedTempFallsBackToDirectWrite(t *testing.T) {
	client := newFakeFSClient()
	client.files["/etc/ro-dir/writable.conf"] = &fakeFSNode{data: []byte("before"), mode: 0o644}
	client.readOnlyDirs["/etc/ro-dir"] = true
	svc := newTestFSService(client)

	if err := svc.Write("srv1", "/etc/ro-dir/writable.conf", []byte("after")); err != nil {
		t.Fatalf("Write fallback failed: %v", err)
	}
	if string(client.files["/etc/ro-dir/writable.conf"].data) != "after" {
		t.Fatalf("got %q, want after", string(client.files["/etc/ro-dir/writable.conf"].data))
	}
}

func TestWriteRenameFailureFallsBackToDirectWriteAndCleansTemp(t *testing.T) {
	client := newFakeFSClient()
	client.files["/etc/app.conf"] = &fakeFSNode{data: []byte("before"), mode: 0o644}
	client.posixRenameErr = os.ErrPermission
	svc := newTestFSService(client)

	if err := svc.Write("srv1", "/etc/app.conf", []byte("after")); err != nil {
		t.Fatalf("Write fallback failed: %v", err)
	}
	if string(client.files["/etc/app.conf"].data) != "after" {
		t.Fatalf("got %q, want after", string(client.files["/etc/app.conf"].data))
	}
	var removedTemp bool
	for _, op := range client.ops {
		if strings.HasPrefix(op, "remove:/etc/.serverui-tmp-") {
			removedTemp = true
		}
	}
	if !removedTemp {
		t.Fatalf("expected temp file cleanup, ops=%v", client.ops)
	}
}

func TestWriteRejectsRootAndOversized(t *testing.T) {
	svc := newTestFSService(newFakeFSClient())
	if err := svc.Write("srv1", "/", []byte("x")); err == nil {
		t.Fatal("expected error for root path")
	}
	if err := svc.Write("srv1", "/tmp/big", make([]byte, (32<<20)+1)); err == nil {
		t.Fatal("expected error for >32 MiB payload")
	}
}
