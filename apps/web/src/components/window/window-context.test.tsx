import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import {
  WindowManagerProvider,
  createWindowId,
  useWindowManager,
} from "@/src/components/window/window-context";

describe("server-scoped windows", () => {
  it("gives each server its own files window and keeps terminal tabs in one window", () => {
    expect(createWindowId("files", { serverId: "prod" })).toBe("files:prod");
    expect(createWindowId("files", { serverId: "home" })).toBe("files:home");
    expect(createWindowId("terminal", { serverId: "gpu" })).toBe("terminal");
    expect(createWindowId("terminal", { serverId: "home" })).toBe("terminal");
    expect(createWindowId("editor", { serverId: "prod", filePath: "/etc/hosts" })).not.toBe(
      createWindowId("editor", { serverId: "home", filePath: "/etc/hosts" }),
    );
  });

  it("keeps two file windows when they target different servers", async () => {
    const user = userEvent.setup();

    function Harness() {
      const { windows, openWindow } = useWindowManager();
      return (
        <>
          <button
            type="button"
            onClick={() => openWindow("files", { serverId: "prod", serverName: "Production" })}
          >
            Production
          </button>
          <button
            type="button"
            onClick={() => openWindow("files", { serverId: "home", serverName: "Homelab" })}
          >
            Homelab
          </button>
          <ul>
            {windows.map((item) => (
              <li key={item.id}>
                {item.id}:{item.serverId}
              </li>
            ))}
          </ul>
        </>
      );
    }

    render(
      <WindowManagerProvider>
        <Harness />
      </WindowManagerProvider>,
    );

    await user.click(screen.getByRole("button", { name: "Production" }));
    await user.click(screen.getByRole("button", { name: "Homelab" }));

    expect(screen.getByText("files:prod:prod")).toBeInTheDocument();
    expect(screen.getByText("files:home:home")).toBeInTheDocument();
  });

  it("keeps the Servers window inside narrow and short viewports when opened or resized", async () => {
    const user = userEvent.setup();
    vi.stubGlobal("innerWidth", 393);
    vi.stubGlobal("innerHeight", 852);
    function Harness() {
      const { windows, openWindow, updateWindowPosition, updateWindowSize } = useWindowManager();
      const item = windows.find((win) => win.app === "servers");
      return (
        <>
          <button onClick={() => openWindow("servers")}>Open Servers</button>
          <button onClick={() => item && updateWindowPosition(item.id, 900, 900)}>Move</button>
          <button onClick={() => item && updateWindowSize(item.id, 1000, 900, -20, -20)}>
            Resize
          </button>
          <output aria-label="Window bounds">
            {item && [item.x, item.y, item.width, item.height].join(",")}
          </output>
        </>
      );
    }
    const { unmount } = render(
      <WindowManagerProvider>
        <Harness />
      </WindowManagerProvider>,
    );
    const bounds = () => screen.getByLabelText("Window bounds").textContent!.split(",").map(Number);
    const expectInside = (width: number, height: number) => {
      const [x, y, w, h] = bounds();
      expect(x).toBeGreaterThanOrEqual(0);
      expect(y).toBeGreaterThanOrEqual(0);
      expect(x + w).toBeLessThanOrEqual(width);
      expect(y + h).toBeLessThanOrEqual(height - 32 - 108);
    };
    try {
      await user.click(screen.getByRole("button", { name: "Open Servers" }));
      expectInside(393, 852);
      await user.click(screen.getByRole("button", { name: "Move" }));
      expectInside(393, 852);
      await user.click(screen.getByRole("button", { name: "Resize" }));
      expectInside(393, 852);
      vi.stubGlobal("innerWidth", 852);
      vi.stubGlobal("innerHeight", 393);
      act(() => window.dispatchEvent(new Event("resize")));
      expectInside(852, 393);
      vi.stubGlobal("innerWidth", 1440);
      vi.stubGlobal("innerHeight", 1100);
      act(() => window.dispatchEvent(new Event("resize")));
      expectInside(1440, 1100);
      expect(bounds().slice(2)).toEqual([1000, 900]);
    } finally {
      unmount();
      vi.unstubAllGlobals();
    }
  });
});
