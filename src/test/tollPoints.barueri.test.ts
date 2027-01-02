import { describe, expect, it, vi } from "vitest";

vi.mock("../../data/tolls/app_ready_toll_points_active.json", () => ({
  default: [],
}));

describe("base de pedágios sem Barueri", () => {
  it("avisa e não cria pontos manuais", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    vi.resetModules();
    const { MANUAL_TOLL_POINTS } = await import("@/lib/tollPoints");
    expect(MANUAL_TOLL_POINTS).toEqual([]);
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining("base de Barueri"));
    warnSpy.mockRestore();
  });
});
