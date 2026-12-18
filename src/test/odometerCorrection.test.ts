import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  rpc: vi.fn(),
  from: vi.fn(),
}));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: { rpc: mocks.rpc, from: mocks.from },
}));

import {
  correctVehicleOdometer,
  isOdometerRevisionConflict,
  OdometerRevisionConflictError,
} from "@/lib/odometerCorrection";

const base = {
  vehicleId: "vehicle-1",
  expectedRevision: 2,
  expectedKm: 100,
  newKm: 500,
  allowDecrease: true,
};

describe("correctVehicleOdometer", () => {
  beforeEach(() => {
    mocks.rpc.mockReset();
    mocks.from.mockReset();
  });

  it("mesmo KM não grava nem sobe revisão", async () => {
    await expect(correctVehicleOdometer({ ...base, newKm: 100 })).resolves.toEqual({
      revision: 2,
      currentKm: 100,
    });
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it("RPC aplicada devolve revisão nova", async () => {
    mocks.rpc.mockResolvedValue({
      data: { status: "applied", revision: 3, current_km: 500 },
      error: null,
    });
    await expect(correctVehicleOdometer(base)).resolves.toEqual({
      revision: 3,
      currentKm: 500,
    });
    expect(mocks.rpc).toHaveBeenCalledWith(
      "correct_vehicle_odometer",
      expect.objectContaining({
        p_vehicle_id: "vehicle-1",
        p_expected_revision: 2,
        p_expected_km: 100,
        p_new_km: 500,
        p_allow_decrease: true,
      }),
    );
  });

  it("resposta sem confirmação falha", async () => {
    mocks.rpc.mockResolvedValue({ data: { status: "conflict" }, error: null });
    await expect(correctVehicleOdometer(base)).rejects.toThrow("não foi confirmada");
  });

  it("conflito de revisão vira erro próprio", async () => {
    mocks.rpc.mockResolvedValue({
      data: null,
      error: { code: "P0001", message: "revision_conflict" },
    });
    const error = await correctVehicleOdometer(base).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(OdometerRevisionConflictError);
    expect(isOdometerRevisionConflict(error)).toBe(true);
    expect(isOdometerRevisionConflict({ message: "operation_conflict" })).toBe(true);
    expect(isOdometerRevisionConflict(new Error("outro"))).toBe(false);
  });

  it("erro real da RPC sobe sem fallback", async () => {
    mocks.rpc.mockResolvedValue({
      data: null,
      error: { code: "42501", message: "unauthorized" },
    });
    await expect(correctVehicleOdometer(base)).rejects.toMatchObject({
      message: "unauthorized",
    });
    expect(mocks.from).not.toHaveBeenCalled();
  });

  it("sem RPC, UPDATE condicional atômico aplica", async () => {
    mocks.rpc.mockResolvedValue({
      data: null,
      error: { code: "PGRST202", message: "not found" },
    });
    const builder: Record<string, unknown> = {};
    builder.update = vi.fn(() => builder);
    builder.eq = vi.fn(() => builder);
    builder.select = vi.fn(async () => ({ data: [{ id: "vehicle-1" }], error: null }));
    mocks.from.mockReturnValue(builder);
    await expect(correctVehicleOdometer(base)).resolves.toEqual({
      revision: 3,
      currentKm: 500,
    });
    expect(builder.update).toHaveBeenCalledWith({
      current_km: 500,
      st245_revision: 3,
    });
  });

  it("sem RPC e zero linhas é conflito, nunca força", async () => {
    mocks.rpc.mockResolvedValue({
      data: null,
      error: { code: "42883", message: "undefined function" },
    });
    const builder: Record<string, unknown> = {};
    builder.update = vi.fn(() => builder);
    builder.eq = vi.fn(() => builder);
    builder.select = vi.fn(async () => ({ data: [], error: null }));
    mocks.from.mockReturnValue(builder);
    await expect(correctVehicleOdometer(base)).rejects.toBeInstanceOf(
      OdometerRevisionConflictError,
    );
  });

  it("sem RPC, redução proibida preserva leitura", async () => {
    mocks.rpc.mockResolvedValue({
      data: null,
      error: { code: "PGRST202", message: "not found" },
    });
    await expect(
      correctVehicleOdometer({ ...base, newKm: 50, allowDecrease: false }),
    ).resolves.toEqual({ revision: 2, currentKm: 100 });
    expect(mocks.from).not.toHaveBeenCalled();
  });
});
