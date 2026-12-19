import { describe, expect, it } from "vitest";
import type { FileEntry } from "@/src/lib/api/files";
import { processFileEntries, processFileEntriesSync } from "@/src/lib/files/entry-engine";

function makeEntry(name: string, type: "file" | "dir", size: number, modified: string): FileEntry {
  return {
    name,
    path: `/${name}`,
    type,
    size,
    mode: type === "dir" ? "drwxr-xr-x" : "-rw-r--r--",
    modified,
  };
}

describe("entry-engine", () => {
  const sample: FileEntry[] = [
    makeEntry("file10.txt", "file", 10, "2026-01-01T00:00:00Z"),
    makeEntry("file2.txt", "file", 200, "2026-01-03T00:00:00Z"),
    makeEntry("beta", "dir", 0, "2026-01-02T00:00:00Z"),
    makeEntry("Alpha", "dir", 0, "2026-01-04T00:00:00Z"),
    makeEntry("app.ts", "file", 50, "2026-01-02T00:00:00Z"),
  ];

  it("keeps folders first and sorts naturally by name", () => {
    const out = processFileEntriesSync(sample, { query: "", sortBy: "name", sortDir: "asc" });
    expect(out.map((e) => e.name)).toEqual(["Alpha", "beta", "app.ts", "file2.txt", "file10.txt"]);
  });

  it("filters case-insensitively and sorts files by size desc", () => {
    const out = processFileEntriesSync(sample, { query: "FILE", sortBy: "size", sortDir: "desc" });
    expect(out.map((e) => e.name)).toEqual(["file2.txt", "file10.txt"]);
  });

  it("sorts by modified date descending with folders still first", () => {
    const out = processFileEntriesSync(sample, { query: "", sortBy: "modified", sortDir: "desc" });
    expect(out.slice(0, 2).map((e) => e.name)).toEqual(["Alpha", "beta"]);
    expect(out.slice(2).map((e) => e.name)).toEqual(["file2.txt", "app.ts", "file10.txt"]);
  });

  it("runs async helper cleanly in web/test mode", async () => {
    const out = await processFileEntries(sample, { query: "", sortBy: "kind", sortDir: "asc" });
    expect(out).toHaveLength(sample.length);
    expect(out[0].type).toBe("dir");
    expect(out[1].type).toBe("dir");
  });
});
