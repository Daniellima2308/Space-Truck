import { supabase } from "@/integrations/supabase/client";
import { isRpcUnavailable } from "@/lib/freightCompletionRpc";

/**
 * Fatia 3 da #245: correção de odômetro como operação distinta e
 * versionada. A gravação só vale se revisão e KM ainda forem exatamente
 * os do snapshot que originou a correção; leitura antiga nunca
 * sobrescreve uma mais recente de outro dispositivo.
 */
export class OdometerRevisionConflictError extends Error {
  constructor() {
    super("O odômetro mudou em outro dispositivo. Atualize os dados e tente novamente.");
    this.name = "OdometerRevisionConflictError";
  }
}

export function isOdometerRevisionConflict(error: unknown): boolean {
  if (error instanceof OdometerRevisionConflictError) return true;
  const message = String((error as { message?: unknown } | null)?.message ?? "");
  return message.includes("revision_conflict") || message.includes("operation_conflict");
}

export async function correctVehicleOdometer(params: {
  vehicleId: string;
  expectedRevision: number;
  expectedKm: number;
  newKm: number;
  allowDecrease: boolean;
}): Promise<{ revision: number; currentKm: number }> {
  if (params.newKm === params.expectedKm) {
    return { revision: params.expectedRevision, currentKm: params.expectedKm };
  }
  const operationId = crypto.randomUUID();
  const { data, error } = await supabase.rpc("correct_vehicle_odometer", {
    p_operation_id: operationId,
    p_vehicle_id: params.vehicleId,
    p_expected_revision: params.expectedRevision,
    p_expected_km: params.expectedKm,
    p_new_km: params.newKm,
    p_allow_decrease: params.allowDecrease,
  } as never);

  if (!error) {
    const result = data as { status?: unknown; revision?: unknown; current_km?: unknown } | null;
    if (!result || result.status !== "applied" || typeof result.revision !== "number") {
      throw new Error("A correção do odômetro não foi confirmada pelo servidor.");
    }
    return { revision: result.revision, currentKm: params.newKm };
  }
  if (isOdometerRevisionConflict(error)) throw new OdometerRevisionConflictError();
  if (!isRpcUnavailable(error)) throw error;

  // Janela entre merge e migration: UPDATE condicional atômico com o
  // mesmo snapshot. Zero linhas = outra gravação venceu; nunca força.
  if (!params.allowDecrease && params.newKm < params.expectedKm) {
    return { revision: params.expectedRevision, currentKm: params.expectedKm };
  }
  const { data: updated, error: updateError } = await supabase
    .from("vehicles")
    .update({ current_km: params.newKm, st245_revision: params.expectedRevision + 1 })
    .eq("id", params.vehicleId)
    .eq("current_km", params.expectedKm)
    .eq("st245_revision", params.expectedRevision)
    .select("id");
  if (updateError) throw updateError;
  if (!updated || updated.length !== 1) throw new OdometerRevisionConflictError();
  return { revision: params.expectedRevision + 1, currentKm: params.newKm };
}
