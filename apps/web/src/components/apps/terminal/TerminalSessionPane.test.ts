import { describe, expect, it } from "vitest";
import { formatCdCommand, quotePath } from "@/src/components/apps/terminal/TerminalSessionPane";

describe("TerminalSessionPane path helpers", () => {
  it("quotes POSIX paths safely", () => {
    expect(quotePath("/var/www/my app")).toBe("'/var/www/my app'");
    expect(quotePath("/tmp/it's")).toBe("'/tmp/it'\\''s'");
  });

  it("skips cd for home directory shorthand instead of quoting tilde", () => {
    expect(formatCdCommand("")).toBeNull();
    expect(formatCdCommand("   ")).toBeNull();
    expect(formatCdCommand("~")).toBeNull();
    expect(formatCdCommand("~/")).toBeNull();
  });

  it("keeps tilde unquoted for ~/subpath while quoting the remainder", () => {
    expect(formatCdCommand("~/projects/my app")).toBe("cd -- ~/'projects/my app'\n");
    expect(formatCdCommand("~/it's")).toBe("cd -- ~/'it'\\''s'\n");
  });

  it("uses cd -- for absolute and dash-prefixed paths", () => {
    expect(formatCdCommand("/var/www")).toBe("cd -- '/var/www'\n");
    expect(formatCdCommand("-weird")).toBe("cd -- '-weird'\n");
  });
});
