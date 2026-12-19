import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { FileExplorer } from "@/src/components/apps/editor/FileExplorer";

const { listFilesMock, createFileMock } = vi.hoisted(() => ({
  listFilesMock: vi.fn(),
  createFileMock: vi.fn(),
}));

vi.mock("@/src/lib/api/files", async () => {
  const actual = await vi.importActual<typeof import("@/src/lib/api/files")>("@/src/lib/api/files");
  return {
    ...actual,
    listFiles: (...args: unknown[]) => listFilesMock(...args),
    createFile: (...args: unknown[]) => createFileMock(...args),
  };
});

describe("FileExplorer", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("loads root directory, expands subfolder lazily, and opens a file", async () => {
    listFilesMock.mockImplementation(async (_serverId: string, path: string) => {
      if (path === "/app" || path === "~") {
        return {
          path: "/app",
          entries: [
            {
              name: "src",
              path: "/app/src",
              type: "dir",
              size: 0,
              mode: "drwxr-xr-x",
              modified: "2026-01-01T00:00:00Z",
            },
            {
              name: "README.md",
              path: "/app/README.md",
              type: "file",
              size: 120,
              mode: "-rw-r--r--",
              modified: "2026-01-01T00:00:00Z",
            },
          ],
        };
      }
      if (path === "/app/src") {
        return {
          path: "/app/src",
          entries: [
            {
              name: "index.ts",
              path: "/app/src/index.ts",
              type: "file",
              size: 40,
              mode: "-rw-r--r--",
              modified: "2026-01-01T00:00:00Z",
            },
          ],
        };
      }
      return { path, entries: [] };
    });

    const onOpenFile = vi.fn();
    render(
      <FileExplorer
        serverId="srv-1"
        rootPath="/app"
        activeFilePath={null}
        onChangeRoot={vi.fn()}
        onOpenFile={onOpenFile}
      />,
    );

    const srcBtn = await screen.findByRole("button", { name: "src" });
    expect(screen.getByRole("button", { name: "README.md" })).toBeInTheDocument();

    await userEvent.click(srcBtn);
    const indexBtn = await screen.findByRole("button", { name: "index.ts" });
    await userEvent.click(indexBtn);

    expect(onOpenFile).toHaveBeenCalledWith("/app/src/index.ts", "index.ts");
  });

  it("creates a new file inline and opens it", async () => {
    listFilesMock.mockResolvedValue({ path: "/app", entries: [] });
    createFileMock.mockResolvedValue({ status: "ok" });
    const onOpenFile = vi.fn();

    render(
      <FileExplorer
        serverId="srv-1"
        rootPath="/app"
        activeFilePath={null}
        onChangeRoot={vi.fn()}
        onOpenFile={onOpenFile}
      />,
    );

    await screen.findByRole("button", { name: "/app" });
    await userEvent.click(screen.getByRole("button", { name: "New file" }));
    const input = await screen.findByLabelText("New file name");
    await userEvent.type(input, "main.go{Enter}");

    await waitFor(() => expect(createFileMock).toHaveBeenCalledWith("srv-1", "/app/main.go"));
    expect(onOpenFile).toHaveBeenCalledWith("/app/main.go", "main.go");
  });
});
