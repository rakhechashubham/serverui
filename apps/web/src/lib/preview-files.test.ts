import { describe, expect, it } from "vitest";
import {
  createPreviewFile,
  listPreviewFiles,
  readPreviewFile,
  searchPreviewFiles,
  transferPreviewFile,
  writePreviewFile,
} from "@/src/lib/preview-files";

describe("preview files", () => {
  it("lists a home folder for a preview server", () => {
    const home = listPreviewFiles("sample_northwind", "~");
    expect(home.path).toBe("/home/deploy");
    expect(home.entries.map((entry) => entry.name)).toContain("northwind.txt");
  });

  it("copies a file from one preview server into another", () => {
    transferPreviewFile(
      "sample_northwind",
      "sample_harbor",
      "/home/deploy/northwind.txt",
      "/tmp",
      false,
      false,
    );
    const tmp = listPreviewFiles("sample_harbor", "/tmp");
    expect(tmp.entries.map((entry) => entry.name)).toContain("northwind.txt");
    expect(
      listPreviewFiles("sample_northwind", "/home/deploy").entries.map((entry) => entry.name),
    ).toContain("northwind.txt");
  });

  it("reads and writes preview files and updates entry metadata", () => {
    const initial = readPreviewFile("sample_northwind", "/etc/hostname");
    expect(initial.content).toBe("northwind\n");
    expect(initial.writable).toBe(true);
    expect(initial.binary).toBe(false);

    writePreviewFile("sample_northwind", "/etc/hostname", "northwind-prod\n");
    const updated = readPreviewFile("sample_northwind", "/etc/hostname");
    expect(updated.content).toBe("northwind-prod\n");
    expect(updated.size).toBe(Buffer.byteLength("northwind-prod\n", "utf8"));

    const etcEntries = listPreviewFiles("sample_northwind", "/etc").entries;
    const hostnameEntry = etcEntries.find((entry) => entry.name === "hostname");
    expect(hostnameEntry?.size).toBe(Buffer.byteLength("northwind-prod\n", "utf8"));

    createPreviewFile("sample_northwind", "/tmp/new-empty.txt");
    expect(readPreviewFile("sample_northwind", "/tmp/new-empty.txt").content).toBe("");
  });

  it("searches preview files recursively with limit and truncation", () => {
    writePreviewFile(
      "sample_lakeside",
      "/tmp/app.conf",
      "server_name lakeside.example;\nlisten 80;\nserver_name alias.lakeside.example;\n",
    );

    const all = searchPreviewFiles("sample_lakeside", "/", "server_name");
    expect(all.path).toBe("/");
    expect(all.query).toBe("server_name");
    expect(all.truncated).toBe(false);
    expect(all.matches).toEqual([
      {
        path: "/tmp/app.conf",
        line: 1,
        column: 1,
        text: "server_name lakeside.example;",
      },
      {
        path: "/tmp/app.conf",
        line: 3,
        column: 1,
        text: "server_name alias.lakeside.example;",
      },
    ]);

    const limited = searchPreviewFiles("sample_lakeside", "/tmp", "server_name", 1);
    expect(limited.matches).toHaveLength(1);
    expect(limited.truncated).toBe(true);
  });
});
