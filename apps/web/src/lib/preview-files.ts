import {
  baseName,
  joinPath,
  parentPath,
  type FileContent,
  type FileEntry,
  type FileList,
  type SearchMatch,
  type SearchResult,
} from "@/src/lib/api/files";

const HOME = "/home/deploy";

const trees = new Map<string, Map<string, FileEntry[]>>();
const fileContents = new Map<string, Map<string, string>>();

/** In-memory folders for preview servers, so Files can be tried without an SSH session. */
export function listPreviewFiles(serverId: string, path: string): FileList {
  const dir = resolvePath(path);
  const entries = tree(serverId).get(dir);
  if (!entries) throw new Error("no such file or directory");
  return { path: dir, entries: entries.map((entry) => ({ ...entry })) };
}

export function readPreviewFile(serverId: string, path: string): FileContent {
  const store = tree(serverId);
  const target = resolvePath(path);
  const item = find(store, target);
  if (!item) throw new Error("no such file or directory");
  if (item.type === "dir") throw new Error("not a file");
  const content = contents(serverId).get(target) ?? "";
  return {
    path: target,
    content,
    size: byteLength(content),
    truncated: false,
    binary: false,
    writable: true,
  };
}

export function writePreviewFile(serverId: string, path: string, content: string): void {
  const store = tree(serverId);
  const target = resolvePath(path);
  const item = find(store, target);
  if (item?.type === "dir") throw new Error("not a file");
  const size = byteLength(content);
  const modified = new Date().toISOString();
  if (!item) {
    insert(store, target, "file", size, false);
  } else {
    item.size = size;
    item.modified = modified;
  }
  contents(serverId).set(target, content);
}

export function searchPreviewFiles(
  serverId: string,
  path: string,
  query: string,
  limit = 100,
  caseSensitive = false,
): SearchResult {
  const store = tree(serverId);
  const root = resolvePath(path);
  const rootItem = find(store, root);
  if (!rootItem) throw new Error("no such file or directory");

  const trimmed = query;
  if (!trimmed) {
    return { path: root, query, matches: [], truncated: false };
  }

  const maxMatches = Math.min(500, Math.max(1, Math.floor(limit) || 100));
  const needle = caseSensitive ? trimmed : trimmed.toLowerCase();
  const contentStore = contents(serverId);

  const files: string[] = [];
  if (rootItem.type === "file") {
    files.push(root);
  } else {
    const prefix = root === "/" ? "/" : `${root}/`;
    for (const [dir, entries] of store.entries()) {
      if (dir !== root && !dir.startsWith(prefix)) continue;
      for (const item of entries) {
        if (item.type === "file") files.push(item.path);
      }
    }
    files.sort();
  }

  const matches: SearchMatch[] = [];
  let truncated = false;

  outer: for (const filePath of files) {
    const text = contentStore.get(filePath) ?? "";
    const lines = text.split(/\r?\n/);
    for (let i = 0; i < lines.length; i += 1) {
      const lineText = lines[i];
      const haystack = caseSensitive ? lineText : lineText.toLowerCase();
      const idx = haystack.indexOf(needle);
      if (idx >= 0) {
        if (matches.length >= maxMatches) {
          truncated = true;
          break outer;
        }
        matches.push({
          path: filePath,
          line: i + 1,
          column: idx + 1,
          text: lineText.slice(0, 400),
        });
      }
    }
  }

  return { path: root, query, matches, truncated };
}

export function createPreviewFile(serverId: string, path: string) {
  const target = clean(path);
  insert(tree(serverId), target, "file", 0, false);
  contents(serverId).set(target, "");
}

export function createPreviewDirectory(serverId: string, path: string) {
  insert(tree(serverId), clean(path), "dir", 0, false);
}

export function renamePreviewFile(serverId: string, from: string, to: string) {
  const src = clean(from);
  const dst = clean(to);
  const store = tree(serverId);
  const contentStore = contents(serverId);
  place(store, store, contentStore, contentStore, src, dst, false);
  remove(store, contentStore, src);
}

export function deletePreviewFile(serverId: string, path: string) {
  remove(tree(serverId), contents(serverId), clean(path));
}

export function copyPreviewFile(serverId: string, from: string, to: string, overwrite = false) {
  const contentStore = contents(serverId);
  place(
    tree(serverId),
    tree(serverId),
    contentStore,
    contentStore,
    clean(from),
    clean(to),
    overwrite,
  );
}

export function movePreviewFile(serverId: string, from: string, to: string, overwrite = false) {
  const store = tree(serverId);
  const contentStore = contents(serverId);
  place(store, store, contentStore, contentStore, clean(from), clean(to), overwrite);
  remove(store, contentStore, clean(from));
}

export function uploadPreviewFile(serverId: string, directory: string, name: string, size: number) {
  const target = joinPath(resolvePath(directory), name);
  insert(tree(serverId), target, "file", size, true);
  contents(serverId).set(target, "");
}

export function transferPreviewFile(
  fromId: string,
  toId: string,
  from: string,
  toDir: string,
  overwrite = false,
  removeSource = false,
  toName = "",
) {
  const source = clean(from);
  const name = toName || baseName(source);
  const destDir = toDir ? resolvePath(toDir) : HOME;
  place(
    tree(fromId),
    tree(toId),
    contents(fromId),
    contents(toId),
    source,
    joinPath(destDir, name),
    overwrite,
  );
  if (removeSource) remove(tree(fromId), contents(fromId), source);
}

function byteLength(text: string) {
  return new TextEncoder().encode(text).length;
}

function tree(serverId: string) {
  let store = trees.get(serverId);
  if (!store) {
    store = seed(serverId);
    trees.set(serverId, store);
  }
  return store;
}

function contents(serverId: string) {
  tree(serverId);
  let store = fileContents.get(serverId);
  if (!store) {
    store = seedContents(serverId);
    fileContents.set(serverId, store);
  }
  return store;
}

function seed(serverId: string) {
  const store = new Map<string, FileEntry[]>();
  const label = serverId.replace(/^sample_/, "");
  const initialContents = seedContents(serverId);
  fileContents.set(serverId, initialContents);

  const dirs = ["/", "/home", HOME, "/tmp", "/etc", "/var", "/var/log"];
  for (const dir of dirs) store.set(dir, []);
  link(store, "/", "home", "/home", "dir");
  link(store, "/", "tmp", "/tmp", "dir");
  link(store, "/", "etc", "/etc", "dir");
  link(store, "/", "var", "/var", "dir");
  link(store, "/home", "deploy", HOME, "dir");

  const homeFile = `${HOME}/${label}.txt`;
  link(
    store,
    HOME,
    `${label}.txt`,
    homeFile,
    "file",
    byteLength(initialContents.get(homeFile) ?? ""),
  );
  link(
    store,
    "/etc",
    "hostname",
    "/etc/hostname",
    "file",
    byteLength(initialContents.get("/etc/hostname") ?? ""),
  );
  link(store, "/var", "log", "/var/log", "dir");
  link(
    store,
    "/var/log",
    "syslog",
    "/var/log/syslog",
    "file",
    byteLength(initialContents.get("/var/log/syslog") ?? ""),
  );
  link(
    store,
    "/tmp",
    "scratch.txt",
    "/tmp/scratch.txt",
    "file",
    byteLength(initialContents.get("/tmp/scratch.txt") ?? ""),
  );
  return store;
}

function seedContents(serverId: string) {
  const label = serverId.replace(/^sample_/, "");
  const map = new Map<string, string>();
  map.set(
    `${HOME}/${label}.txt`,
    `# ${label} deployment notes\nHOST=${label}.internal\nPORT=8080\nSTATUS=healthy\n`,
  );
  map.set("/etc/hostname", `${label}\n`);
  map.set(
    "/var/log/syslog",
    `2026-10-15T09:00:00Z ${label} systemd[1]: Started ServerUI Preview Agent.\n` +
      `2026-10-15T09:00:02Z ${label} nginx[412]: listening on 0.0.0.0:80\n` +
      `2026-10-15T09:00:05Z ${label} sshd[610]: Server listening on :: port 22.\n`,
  );
  map.set("/tmp/scratch.txt", "temporary scratch notes\n");
  return map;
}

function link(
  store: Map<string, FileEntry[]>,
  parent: string,
  name: string,
  path: string,
  type: "file" | "dir",
  size = 0,
) {
  store.get(parent)?.push(entry(name, path, type, size));
  if (type === "dir" && !store.has(path)) store.set(path, []);
}

function entry(name: string, path: string, type: "file" | "dir", size: number): FileEntry {
  return {
    name,
    path,
    type,
    size,
    mode: type === "dir" ? "drwxr-xr-x" : "-rw-r--r--",
    modified: "2026-10-15T09:00:00.000Z",
  };
}

function resolvePath(path: string) {
  if (!path || path === "~" || path === "~/") return HOME;
  if (path.startsWith("~/")) return joinPath(HOME, path.slice(2));
  return clean(path);
}

function clean(path: string) {
  const parts = path.split("/").filter((part) => part && part !== ".");
  const out: string[] = [];
  for (const part of parts) {
    if (part === "..") out.pop();
    else out.push(part);
  }
  return `/${out.join("/")}`;
}

function find(store: Map<string, FileEntry[]>, path: string) {
  if (path === "/") return entry("/", "/", "dir", 0);
  return store.get(parentPath(path))?.find((item) => item.path === path);
}

function insert(
  store: Map<string, FileEntry[]>,
  path: string,
  type: "file" | "dir",
  size: number,
  overwrite: boolean,
) {
  if (path === "/") throw new Error("invalid path");
  const parent = parentPath(path);
  const siblings = store.get(parent);
  if (!siblings) throw new Error("no such file or directory");
  const name = baseName(path);
  const existing = siblings.find((item) => item.name === name);
  if (existing) {
    if (!overwrite) throw new Error("file exists");
    remove(store, undefined, existing.path);
  }
  siblings.push(entry(name, path, type, size));
  if (type === "dir") store.set(path, store.get(path) ?? []);
}

function place(
  fromStore: Map<string, FileEntry[]>,
  toStore: Map<string, FileEntry[]>,
  fromContents: Map<string, string>,
  toContents: Map<string, string>,
  from: string,
  to: string,
  overwrite: boolean,
) {
  if (from === "/" || to === "/" || from === to || to.startsWith(`${from}/`)) {
    throw new Error("invalid path");
  }
  const source = find(fromStore, from);
  if (!source) throw new Error("no such file or directory");
  const parent = parentPath(to);
  if (!toStore.get(parent)) throw new Error("no such file or directory");
  const children = source.type === "dir" ? [...(fromStore.get(from) ?? [])] : [];
  insert(toStore, to, source.type, source.size, overwrite);
  if (source.type === "file") {
    toContents.set(to, fromContents.get(from) ?? "");
  }
  for (const child of children) {
    place(
      fromStore,
      toStore,
      fromContents,
      toContents,
      child.path,
      joinPath(to, child.name),
      overwrite,
    );
  }
}

function remove(
  store: Map<string, FileEntry[]>,
  contentStore: Map<string, string> | undefined,
  path: string,
) {
  if (path === "/") throw new Error("invalid path");
  const siblings = store.get(parentPath(path));
  const index = siblings?.findIndex((item) => item.path === path) ?? -1;
  if (!siblings || index < 0) throw new Error("no such file or directory");
  const [removed] = siblings.splice(index, 1);
  if (removed.type === "file") {
    contentStore?.delete(path);
  } else {
    for (const key of [...store.keys()]) {
      if (key === path || key.startsWith(`${path}/`)) store.delete(key);
    }
    if (contentStore) {
      for (const key of [...contentStore.keys()]) {
        if (key === path || key.startsWith(`${path}/`)) contentStore.delete(key);
      }
    }
  }
}
