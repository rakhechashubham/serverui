use std::{
    collections::{HashMap, VecDeque},
    fs,
    io::{BufRead, BufReader, Read, Write},
    net::TcpListener,
    path::{Path, PathBuf},
    process::{Child, Command, Stdio},
    sync::{Arc, Mutex},
    thread,
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};

use rand::RngCore;
use serde::Serialize;

const LOCAL_AUTH_HEADER: &str = "X-ServerUI-Local-Token";
const MAX_LOG_ENTRIES: usize = 1000;
#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum BackendStatus {
    Starting,
    Ready,
    Failed,
    Stopped,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RuntimeConfig {
    pub mode: String,
    pub api_origin: String,
    pub local_auth_token: String,
    pub status: BackendStatus,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BackendLogEntry {
    pub id: u64,
    pub stream: String,
    pub line: String,
    pub timestamp_ms: u64,
}

struct LogStore {
    next_id: u64,
    entries: VecDeque<BackendLogEntry>,
}

impl LogStore {
    fn new() -> Self {
        Self {
            next_id: 1,
            entries: VecDeque::with_capacity(256),
        }
    }

    fn push(&mut self, stream: &str, raw_line: &str) {
        let trimmed = raw_line.trim_end_matches(['\r', '\n']);
        if trimmed.is_empty() || is_secret_line(trimmed) {
            return;
        }
        let id = self.next_id;
        self.next_id += 1;
        let timestamp_ms = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_millis() as u64)
            .unwrap_or(0);
        if self.entries.len() >= MAX_LOG_ENTRIES {
            self.entries.pop_front();
        }
        self.entries.push_back(BackendLogEntry {
            id,
            stream: stream.to_string(),
            line: trimmed.to_string(),
            timestamp_ms,
        });
    }

    fn since(&self, after_id: Option<u64>) -> Vec<BackendLogEntry> {
        match after_id {
            Some(cursor) => self
                .entries
                .iter()
                .filter(|entry| entry.id > cursor)
                .cloned()
                .collect(),
            None => self.entries.iter().cloned().collect(),
        }
    }

    fn stderr_text(&self) -> String {
        self.entries
            .iter()
            .filter(|entry| entry.stream == "stderr")
            .map(|entry| entry.line.as_str())
            .collect::<Vec<_>>()
            .join("\n")
    }

    fn clear(&mut self) {
        self.entries.clear();
    }
}

pub struct BackendManager {
    inner: Mutex<BackendInner>,
    logs: Arc<Mutex<LogStore>>,
}

struct BackendInner {
    child: Option<Child>,
    config: RuntimeConfig,
}

impl BackendManager {
    pub fn new() -> Arc<Self> {
        Arc::new(Self {
            inner: Mutex::new(BackendInner {
                child: None,
                config: RuntimeConfig {
                    mode: "desktop".into(),
                    api_origin: String::new(),
                    local_auth_token: String::new(),
                    status: BackendStatus::Starting,
                    error: None,
                },
            }),
            logs: Arc::new(Mutex::new(LogStore::new())),
        })
    }

    pub fn config(&self) -> RuntimeConfig {
        self.inner.lock().expect("backend lock").config.clone()
    }

    pub fn logs_since(&self, after_id: Option<u64>) -> Vec<BackendLogEntry> {
        self.logs
            .lock()
            .map(|store| store.since(after_id))
            .unwrap_or_default()
    }

    pub fn clear_logs(&self) {
        if let Ok(mut store) = self.logs.lock() {
            store.clear();
        }
    }

    fn log_system(&self, line: &str) {
        if let Ok(mut store) = self.logs.lock() {
            store.push("system", line);
        }
    }

    pub fn start(self: &Arc<Self>, app_dir: &Path, data_dir: &Path) -> Result<(), String> {
        {
            let mut guard = self.inner.lock().expect("backend lock");
            guard.config.status = BackendStatus::Starting;
            guard.config.error = None;
        }

        fs::create_dir_all(data_dir).map_err(|err| {
            format!("Unable to initialize local ServerUI storage (create data directory): {err}")
        })?;

        let token = random_token();
        let port = reserve_loopback_port()?;
        let origin = format!("http://127.0.0.1:{port}");
        let binary = resolve_backend_binary(app_dir)?;
        let env_map = load_workspace_env(app_dir);

        let env_key = env_map
            .get("SERVERUI_CREDENTIAL_ENCRYPTION_KEY")
            .cloned()
            .filter(|v| !v.trim().is_empty())
            .or_else(|| {
                std::env::var("SERVERUI_CREDENTIAL_ENCRYPTION_KEY")
                    .ok()
                    .filter(|v| !v.trim().is_empty())
            });
        let encryption_key = crate::keyvault::resolve_encryption_key(env_key.as_deref())?;

        let mut cmd = Command::new(&binary);
        cmd.stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .env("SERVERUI_DESKTOP", "1")
            .env("SERVERUI_LISTEN_HOST", "127.0.0.1")
            .env("HTTP_PORT", port.to_string())
            .env("SERVERUI_LOCAL_AUTH_TOKEN", &token)
            .env("SERVERUI_CREDENTIAL_ENCRYPTION_KEY", encryption_key);

        apply_storage_env(&mut cmd, data_dir, &env_map);

        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            // Run the Go backend without spawning a separate Windows console window.
            cmd.creation_flags(CREATE_NO_WINDOW);
        }

        #[cfg(unix)]
        {
            use std::os::unix::process::CommandExt;
            unsafe {
                cmd.pre_exec(|| {
                    // New session so closing the desktop app can signal the group.
                    if libc_setsid() == -1 {
                        return Err(std::io::Error::last_os_error());
                    }
                    Ok(())
                });
            }
        }

        self.log_system(&format!(
            "Starting backend ({}) on 127.0.0.1:{port}",
            binary
                .file_name()
                .map(|n| n.to_string_lossy().to_string())
                .unwrap_or_else(|| "serverui-server".into())
        ));

        let mut child = cmd.spawn().map_err(|err| {
            let msg = format!(
                "ServerUI backend failed to start (could not launch {}): {err}",
                binary.display()
            );
            self.log_system(&msg);
            msg
        })?;

        capture_stream(child.stdout.take(), "stdout", Arc::clone(&self.logs));
        capture_stream(child.stderr.take(), "stderr", Arc::clone(&self.logs));

        {
            let mut guard = self.inner.lock().expect("backend lock");
            guard.config.api_origin = origin.clone();
            guard.config.local_auth_token = token.clone();
        }

        // Keep the Child locally while waiting so we can detect early exit and
        // surface stderr (e.g. PostgreSQL not running) instead of spinning for
        // the full healthcheck timeout with status stuck on "starting".
        match wait_until_ready(&mut child, &origin, &token, Duration::from_secs(45), &self.logs) {
            Ok(()) => {
                let mut guard = self.inner.lock().expect("backend lock");
                guard.child = Some(child);
                guard.config.status = BackendStatus::Ready;
                guard.config.error = None;
                drop(guard);
                self.log_system(&format!("Backend ready at {origin}"));
            }
            Err(err) => {
                let _ = child.kill();
                let _ = child.wait();
                let mut guard = self.inner.lock().expect("backend lock");
                guard.child = None;
                guard.config.status = BackendStatus::Failed;
                guard.config.error = Some(err.clone());
                guard.config.local_auth_token.clear();
                drop(guard);
                self.log_system(&format!("Backend failed to start: {err}"));
                return Err(err);
            }
        }

        let watcher = Arc::clone(self);
        thread::spawn(move || watcher.watch_child());

        Ok(())
    }

    fn watch_child(self: Arc<Self>) {
        loop {
            thread::sleep(Duration::from_millis(500));
            let mut guard = match self.inner.lock() {
                Ok(g) => g,
                Err(_) => return,
            };
            let Some(child) = guard.child.as_mut() else {
                return;
            };
            match child.try_wait() {
                Ok(Some(status)) => {
                    guard.child = None;
                    let unexpected = guard.config.status == BackendStatus::Ready;
                    if unexpected {
                        guard.config.status = BackendStatus::Stopped;
                        guard.config.error =
                            Some("ServerUI backend stopped unexpectedly.".into());
                        guard.config.local_auth_token.clear();
                    }
                    drop(guard);
                    self.log_system(&format!("Backend exited ({status})"));
                    return;
                }
                Ok(None) => {}
                Err(_) => return,
            }
        }
    }

    pub fn stop(&self) {
        let mut guard = self.inner.lock().expect("backend lock");
        if let Some(mut child) = guard.child.take() {
            let _ = terminate_child(&mut child);
            let _ = child.wait();
        }
        if guard.config.status == BackendStatus::Ready {
            guard.config.status = BackendStatus::Stopped;
        }
        guard.config.local_auth_token.clear();
        drop(guard);
        self.log_system("Backend stopped.");
    }
}

fn terminate_child(child: &mut Child) -> std::io::Result<()> {
    #[cfg(unix)]
    {
        let pid = child.id() as i32;
        // Negative PID signals the process group created via setsid.
        let _ = unsafe { libc_kill(-pid, 15) };
        thread::sleep(Duration::from_millis(300));
        match child.try_wait() {
            Ok(Some(_)) => return Ok(()),
            _ => {
                let _ = unsafe { libc_kill(-pid, 9) };
                let _ = child.wait();
            }
        }
        return Ok(());
    }
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        // On Windows the Go process is a direct child; kill the tree via taskkill
        // when available, otherwise fall back to Child::kill.
        let pid = child.id();
        let _ = Command::new("taskkill")
            .args(["/PID", &pid.to_string(), "/T", "/F"])
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .creation_flags(CREATE_NO_WINDOW)
            .status();
        let _ = child.kill();
        let _ = child.wait();
        return Ok(());
    }
    #[cfg(not(any(unix, windows)))]
    {
        child.kill()?;
        let _ = child.wait();
        Ok(())
    }
}

#[cfg(unix)]
unsafe fn libc_setsid() -> i32 {
    // Avoid a hard libc dependency: use libc via raw syscall-like extern.
    extern "C" {
        fn setsid() -> i32;
    }
    setsid()
}

#[cfg(unix)]
unsafe fn libc_kill(pid: i32, sig: i32) -> i32 {
    extern "C" {
        fn kill(pid: i32, sig: i32) -> i32;
    }
    kill(pid, sig)
}

fn random_token() -> String {
    let mut bytes = [0u8; 32];
    rand::thread_rng().fill_bytes(&mut bytes);
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

fn reserve_loopback_port() -> Result<u16, String> {
    let listener = TcpListener::bind("127.0.0.1:0")
        .map_err(|err| format!("unable to reserve local port: {err}"))?;
    let port = listener
        .local_addr()
        .map_err(|err| format!("unable to read local port: {err}"))?
        .port();
    drop(listener);
    Ok(port)
}

fn resolve_backend_binary(app_dir: &Path) -> Result<PathBuf, String> {
    if let Ok(explicit) = std::env::var("SERVERUI_BACKEND_BIN") {
        let path = PathBuf::from(explicit);
        if path.is_file() {
            return Ok(path);
        }
        return Err(format!(
            "SERVERUI_BACKEND_BIN does not exist: {}",
            path.display()
        ));
    }

    let repo = workspace_root(app_dir);
    let mut candidates = Vec::new();

    // Bundled sidecar next to the Tauri executable / resource dir.
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            candidates.push(dir.join("serverui-server"));
            candidates.push(dir.join("serverui-server.exe"));
            candidates.push(dir.join("binaries").join("serverui-server"));
            candidates.push(dir.join("binaries").join(sidecar_name()));
        }
    }

    // Dev: repository bin/ from make build / make desktop-dev.
    candidates.push(repo.join("bin").join("serverui-server"));
    candidates.push(repo.join("bin").join("serverui-server.exe"));

    // Sidecar copy prepared for bundling.
    candidates.push(
        app_dir
            .join("binaries")
            .join(sidecar_name()),
    );

    for path in candidates {
        if path.is_file() {
            return Ok(path);
        }
    }

    Err(
        "Go backend binary not found. Run `make build-server` or `make desktop-dev` first."
            .into(),
    )
}

fn sidecar_name() -> String {
    let triple = current_target_triple();
    if cfg!(windows) {
        format!("serverui-server-{triple}.exe")
    } else {
        format!("serverui-server-{triple}")
    }
}

fn current_target_triple() -> String {
    // Best-effort host triple for locating prepared sidecars.
    let arch = std::env::consts::ARCH;
    let os = std::env::consts::OS;
    match (arch, os) {
        ("aarch64", "macos") => "aarch64-apple-darwin".into(),
        ("x86_64", "macos") => "x86_64-apple-darwin".into(),
        ("x86_64", "linux") => "x86_64-unknown-linux-gnu".into(),
        ("aarch64", "linux") => "aarch64-unknown-linux-gnu".into(),
        ("x86_64", "windows") => "x86_64-pc-windows-msvc".into(),
        ("aarch64", "windows") => "aarch64-pc-windows-msvc".into(),
        _ => format!("{arch}-unknown-{os}"),
    }
}

fn workspace_root(app_dir: &Path) -> PathBuf {
    // app_dir is typically .../apps/desktop/src-tauri
    app_dir
        .parent()
        .and_then(|p| p.parent())
        .and_then(|p| p.parent())
        .map(|p| p.to_path_buf())
        .unwrap_or_else(|| app_dir.to_path_buf())
}

fn load_workspace_env(app_dir: &Path) -> HashMap<String, String> {
    let root = workspace_root(app_dir);
    let mut map = HashMap::new();
    for name in [".env", "deploy/docker/.env"] {
        let path = root.join(name);
        if let Ok(text) = fs::read_to_string(&path) {
            for line in text.lines() {
                let line = line.trim();
                if line.is_empty() || line.starts_with('#') {
                    continue;
                }
                if let Some((k, v)) = line.split_once('=') {
                    let key = k.trim();
                    let mut val = v.trim().to_string();
                    if (val.starts_with('"') && val.ends_with('"'))
                        || (val.starts_with('\'') && val.ends_with('\''))
                    {
                        val = val[1..val.len() - 1].to_string();
                    }
                    map.entry(key.to_string()).or_insert(val);
                }
            }
        }
    }
    map
}

fn apply_storage_env(cmd: &mut Command, data_dir: &Path, env_map: &HashMap<String, String>) {
    // Explicit developer override: SERVERUI_STORAGE=postgres keeps optional
    // Postgres-based desktop testing (make desktop-db). Packaged and default
    // desktop mode always use local SQLite under the app data directory.
    let override_storage = std::env::var("SERVERUI_STORAGE")
        .ok()
        .map(|v| v.trim().to_ascii_lowercase())
        .filter(|v| !v.is_empty());
    let use_postgres = matches!(
        override_storage.as_deref(),
        Some("postgres") | Some("postgresql")
    );

    if use_postgres {
        apply_postgres_env(cmd, env_map);
        cmd.env("SERVERUI_STORAGE", "postgres");
        return;
    }

    let db_path = data_dir.join("serverui.db");
    cmd.env("SERVERUI_STORAGE", "sqlite");
    cmd.env(
        "SERVERUI_DATABASE_PATH",
        db_path.to_string_lossy().to_string(),
    );
    // Ensure Postgres env from a developer .env cannot accidentally win.
    cmd.env_remove("DATABASE_URL");
    cmd.env_remove("POSTGRES_HOST");
    cmd.env_remove("POSTGRES_PORT");
    cmd.env_remove("POSTGRES_USER");
    cmd.env_remove("POSTGRES_PASSWORD");
    cmd.env_remove("POSTGRES_DB");
}

fn apply_postgres_env(cmd: &mut Command, env_map: &HashMap<String, String>) {
    // Prefer explicit DATABASE_URL when it targets loopback; otherwise POSTGRES_*.
    if let Some(url) = env_map.get("DATABASE_URL").filter(|v| !v.trim().is_empty()) {
        // Docker-compose DSN uses host "postgres"; rewrite for desktop loopback.
        let rewritten = url.replace("@postgres:", "@127.0.0.1:");
        cmd.env("DATABASE_URL", rewritten);
        return;
    }

    let user = env_map
        .get("POSTGRES_USER")
        .cloned()
        .unwrap_or_else(|| "serverui".into());
    let pass = env_map
        .get("POSTGRES_PASSWORD")
        .cloned()
        .unwrap_or_else(|| "example_password".into());
    let db = env_map
        .get("POSTGRES_DB")
        .cloned()
        .unwrap_or_else(|| "serverui".into());
    let host = env_map
        .get("POSTGRES_HOST")
        .cloned()
        .map(|h| if h == "postgres" { "127.0.0.1".into() } else { h })
        .unwrap_or_else(|| "127.0.0.1".into());
    let port = env_map
        .get("POSTGRES_PORT")
        .cloned()
        .unwrap_or_else(|| "5432".into());

    cmd.env("POSTGRES_USER", user)
        .env("POSTGRES_PASSWORD", pass)
        .env("POSTGRES_DB", db)
        .env("POSTGRES_HOST", host)
        .env("POSTGRES_PORT", port);
}

fn capture_stream<R: Read + Send + 'static>(
    stream: Option<R>,
    stream_name: &'static str,
    logs: Arc<Mutex<LogStore>>,
) {
    if let Some(reader) = stream {
        thread::spawn(move || {
            let buf_reader = BufReader::new(reader);
            for line in buf_reader.lines() {
                let Ok(text) = line else {
                    break;
                };
                if let Ok(mut store) = logs.lock() {
                    store.push(stream_name, &text);
                }
            }
        });
    }
}

fn stderr_snapshot(logs: &Arc<Mutex<LogStore>>) -> String {
    // Give the reader thread a brief moment after process exit.
    thread::sleep(Duration::from_millis(50));
    logs.lock()
        .map(|store| store.stderr_text())
        .unwrap_or_default()
}

fn is_secret_line(line: &str) -> bool {
    let lower = line.to_ascii_lowercase();
    lower.contains("credential_encryption_key")
        || lower.contains("local_auth_token")
        || lower.contains("password=")
}

fn format_backend_exit_error(stderr: &str, last_health_err: &str) -> String {
    let detail = sanitize_backend_stderr(stderr);
    if !detail.is_empty() {
        return detail;
    }
    if !last_health_err.is_empty() {
        return format!("ServerUI backend failed to start: {last_health_err}");
    }
    "ServerUI backend exited before becoming ready.".into()
}

fn sanitize_backend_stderr(raw: &str) -> String {
    let mut lines: Vec<&str> = raw
        .lines()
        .map(str::trim)
        .filter(|line| !line.is_empty())
        .filter(|line| !is_secret_line(line))
        .collect();
    // Keep the most relevant tail (Go log.Fatal message is usually last).
    if lines.len() > 6 {
        lines = lines[lines.len() - 6..].to_vec();
    }
    lines.join("\n")
}

fn wait_until_ready(
    child: &mut Child,
    origin: &str,
    token: &str,
    timeout: Duration,
    logs: &Arc<Mutex<LogStore>>,
) -> Result<(), String> {
    let started = Instant::now();
    let mut last_err = "backend did not become ready".to_string();
    while started.elapsed() < timeout {
        match child.try_wait() {
            Ok(Some(_status)) => {
                let stderr = stderr_snapshot(logs);
                return Err(format_backend_exit_error(&stderr, &last_err));
            }
            Ok(None) => {}
            Err(err) => {
                return Err(format!("ServerUI backend process error: {err}"));
            }
        }

        match healthcheck(origin, token) {
            Ok(()) => return Ok(()),
            Err(err) => last_err = err,
        }
        thread::sleep(Duration::from_millis(200));
    }

    match child.try_wait() {
        Ok(Some(_)) => {
            let stderr = stderr_snapshot(logs);
            Err(format_backend_exit_error(&stderr, &last_err))
        }
        _ => Err(format!("ServerUI backend failed to start: {last_err}")),
    }
}

fn healthcheck(origin: &str, token: &str) -> Result<(), String> {
    // origin is http://127.0.0.1:PORT
    let port: u16 = origin
        .rsplit(':')
        .next()
        .and_then(|p| p.parse().ok())
        .ok_or_else(|| "invalid backend origin".to_string())?;

    let mut stream = std::net::TcpStream::connect(("127.0.0.1", port))
        .map_err(|err| format!("connect: {err}"))?;
    stream
        .set_read_timeout(Some(Duration::from_secs(2)))
        .ok();
    stream
        .set_write_timeout(Some(Duration::from_secs(2)))
        .ok();

    let req = format!(
        "GET /healthz HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\n{LOCAL_AUTH_HEADER}: {token}\r\nConnection: close\r\n\r\n"
    );
    stream
        .write_all(req.as_bytes())
        .map_err(|err| format!("write: {err}"))?;

    let mut buf = String::new();
    stream
        .read_to_string(&mut buf)
        .map_err(|err| format!("read: {err}"))?;
    if buf.starts_with("HTTP/1.1 200") || buf.starts_with("HTTP/1.0 200") {
        return Ok(());
    }
    if buf.starts_with("HTTP/1.1 401") || buf.starts_with("HTTP/1.0 401") {
        return Err("local authentication rejected".into());
    }
    Err(format!("unexpected health response"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reserves_loopback_port() {
        let port = reserve_loopback_port().expect("port");
        assert!(port > 0);
    }

    #[test]
    fn token_is_hex_64() {
        let token = random_token();
        assert_eq!(token.len(), 64);
        assert!(token.chars().all(|c| c.is_ascii_hexdigit()));
    }

    #[test]
    fn sanitize_keeps_postgres_hint() {
        let raw = "2026/09/19 database: dial tcp 127.0.0.1:5432: connect: connection refused\n\nPostgreSQL is required for ServerUI desktop and is not bundled. Start PostgreSQL on 127.0.0.1:5432 (for development: make desktop-db)\n";
        let cleaned = sanitize_backend_stderr(raw);
        assert!(cleaned.contains("PostgreSQL is required"));
        assert!(cleaned.contains("make desktop-db"));
    }

    #[test]
    fn sanitize_drops_secretish_lines() {
        let raw = "ok line\nSERVERUI_CREDENTIAL_ENCRYPTION_KEY=abcd\nPOSTGRES_PASSWORD=secret\nfinal useful line\n";
        let cleaned = sanitize_backend_stderr(raw);
        assert!(cleaned.contains("ok line"));
        assert!(cleaned.contains("final useful line"));
        assert!(!cleaned.to_ascii_lowercase().contains("credential_encryption_key"));
        assert!(!cleaned.to_ascii_lowercase().contains("password="));
    }

    #[test]
    fn log_store_filters_secrets_and_supports_incremental_reads() {
        let mut store = LogStore::new();
        store.push("stdout", "server listening");
        store.push("stderr", "LOCAL_AUTH_TOKEN=secret");
        store.push("stderr", "warn: slow query");
        let all = store.since(None);
        assert_eq!(all.len(), 2);
        assert_eq!(all[0].stream, "stdout");
        assert_eq!(all[1].stream, "stderr");

        let newer = store.since(Some(all[0].id));
        assert_eq!(newer.len(), 1);
        assert_eq!(newer[0].line, "warn: slow query");

        store.clear();
        assert!(store.since(None).is_empty());
    }

    #[test]
    fn log_store_caps_ring_buffer() {
        let mut store = LogStore::new();
        for i in 0..(MAX_LOG_ENTRIES + 25) {
            store.push("stdout", &format!("line {i}"));
        }
        let all = store.since(None);
        assert_eq!(all.len(), MAX_LOG_ENTRIES);
        assert_eq!(all[0].line, "line 25");
        assert_eq!(all[all.len() - 1].line, format!("line {}", MAX_LOG_ENTRIES + 24));
    }
}
