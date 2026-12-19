import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { APP_META } from "@/src/data/apps";
import { EditorApp } from "@/src/components/apps/EditorApp";
import { WindowManagerProvider } from "@/src/components/window/window-context";

const { listFilesMock, readFileMock } = vi.hoisted(() => ({
  listFilesMock: vi.fn(),
  readFileMock: vi.fn(),
}));

vi.mock("@/src/lib/api/files", async () => {
  const actual = await vi.importActual<typeof import("@/src/lib/api/files")>("@/src/lib/api/files");
  return {
    ...actual,
    listFiles: (...args: unknown[]) => listFilesMock(...args),
    readFile: (...args: unknown[]) => readFileMock(...args),
  };
});

vi.mock("@/src/lib/session", () => ({
  useSelectedServer: () => null,
  useSession: () => ({
    servers: [
      {
        id: "srv-1",
        name: "Prod Web",
        hostname: "prod.example.com",
        address: "10.0.0.10",
        status: "online",
        connected: true,
        username: "deploy",
      },
    ],
    connectServer: vi.fn(),
  }),
}));

vi.mock("@/src/lib/theme", () => ({
  useTheme: () => ({ theme: "dark", toggleTheme: vi.fn() }),
}));

vi.mock("@/src/lib/appearance", () => ({
  useAppearance: () => ({ appearance: "macos", prefs: { clock12: false } }),
}));

describe("EditorApp & IdeWorkspace", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    listFilesMock.mockResolvedValue({
      path: "/home/deploy",
      entries: [
        {
          name: "server.ts",
          path: "/home/deploy/server.ts",
          type: "file",
          size: 20,
          mode: "-rw-r--r--",
          modified: "2026-01-01T00:00:00Z",
        },
        {
          name: "notes.txt",
          path: "/home/deploy/notes.txt",
          type: "file",
          size: 12,
          mode: "-rw-r--r--",
          modified: "2026-01-01T00:00:00Z",
        },
      ],
    });
    readFileMock.mockImplementation(async (_srv: string, path: string) => ({
      path,
      content: path.endsWith(".ts") ? "const ok = true;\n" : "hello world\n",
      writable: true,
    }));
  });

  it("marks editor as available and removes Px0Placeholder", () => {
    expect(APP_META.editor.available).toBe(true);
    render(
      <WindowManagerProvider>
        <EditorApp windowId="editor" />
      </WindowManagerProvider>,
    );
    expect(screen.queryByText(/px0/i)).not.toBeInTheDocument();
    expect(screen.getByText("ServerUI Code IDE")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Prod Web/ })).toBeInTheDocument();
    expect(screen.getByText("10.0.0.10")).toBeInTheDocument();
  });

  it("opens multiple file tabs and switches between them", async () => {
    render(
      <WindowManagerProvider>
        <EditorApp windowId="editor" />
      </WindowManagerProvider>,
    );

    const serverFile = await screen.findByRole("button", { name: "server.ts" });
    await userEvent.click(serverFile);
    await waitFor(() =>
      expect(screen.getByLabelText("Contents of server.ts").textContent).toContain(
        "const ok = true;",
      ),
    );

    const notesFile = await screen.findByRole("button", { name: "notes.txt" });
    await userEvent.click(notesFile);
    await waitFor(() =>
      expect(screen.getByLabelText("Contents of notes.txt").textContent).toContain("hello world"),
    );

    expect(screen.getByRole("tab", { name: "server.ts" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "notes.txt" })).toHaveAttribute("aria-selected", "true");
  });
});
