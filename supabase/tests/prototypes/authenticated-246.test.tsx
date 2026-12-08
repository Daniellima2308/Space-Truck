// Ensaio descartável: hooks reais, Supabase Auth e PostgREST locais.
// Nunca executar com endpoint externo ou credenciais de produção.
import { renderHook, cleanup } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { createClient, type User } from "@supabase/supabase-js";
import type { AppData } from "@/types";
import type { Database } from "@/integrations/supabase/types";

vi.mock("@/hooks/use-toast", () => ({ toast: vi.fn() }));
vi.mock("@/lib/maintenance", () => ({
  getMaintenanceAlerts: () => [],
  checkAndNotifyMaintenance: vi.fn(),
}));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

test("PR 246: gravações autenticadas, CAS de KM, promoção e isolamento", async () => {
  const url = process.env.VITE_SUPABASE_URL;
  const key = process.env.VITE_SUPABASE_PUBLISHABLE_KEY;
  const adminKey = process.env.ST246_LOCAL_ADMIN_KEY;
  if (process.env.ST246_DISPOSABLE !== "1" || url !== "http://127.0.0.1:54321" || !key || !adminKey)
    throw new Error("Ambiente local descartável não confirmado");
  // O mock global de Web Locks aceita apenas (name, callback), mas Auth usa
  // (name, options, callback). Sem Web Locks, Auth usa seu fallback nativo.
  // Este ensaio não pretende testar concorrência de abas.
  Object.defineProperty(navigator, "locks", { configurable: true, value: undefined });
  const originalFetch = globalThis.fetch.bind(globalThis);
  vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) => {
    const target = new URL(typeof input === "string" ? input : "url" in input ? input.url : input.href);
    if (target.origin !== url) throw new Error("Rede externa bloqueada no laboratório");
    // PostgREST usa URL do jsdom; normalizar para string antes do fetch nativo.
    return originalFetch(target.href, { ...init, redirect: "error" });
  });
  const { supabase } = await import("@/integrations/supabase/client");
  const { useTripMutations } = await import("@/context/mutations/useTripMutations");
  const { useVehicleMutations } = await import("@/context/mutations/useVehicleMutations");
  const { useFreightMutations } = await import("@/context/mutations/useFreightMutations");
  const { confirmOperationalWrite, OPERATION_UNCONFIRMED } = await import("@/lib/operationalFeedback");
  const { toast } = await import("@/hooks/use-toast");
  const { mapVehicleRow, mapFreightRow } = await import("@/lib/mappers");
  const options = (storageKey: string) => ({ auth: { persistSession: false, autoRefreshToken: false, storageKey } });
  const admin = createClient<Database>(url, adminKey, options("st246-admin"));
  const other = createClient<Database>(url, key, options("st246-account-b"));
  const password = "Local-only-246!synthetic";
  async function account(label: string): Promise<User> {
    const { data, error } = await admin.auth.admin.createUser({
      email: "lab246-" + label + "@example.com", password, email_confirm: true,
    });
    if (error || !data.user) throw new Error("Não foi possível criar conta sintética");
    return data.user;
  }
  const a = await account("a");
  const b = await account("b");
  const login = await supabase.auth.signInWithPassword({ email: a.email!, password });
  const otherLogin = await other.auth.signInWithPassword({ email: b.email!, password });
  if (login.error || otherLogin.error || login.data.user?.id !== a.id || otherLogin.data.user?.id !== b.id)
    throw new Error("Auth local não confirmou as duas contas");
  const session = await supabase.auth.getSession();
  if (session.error || session.data.session?.user.id !== a.id) throw new Error("Sessão A não recuperada após login");
  console.log("PASS: duas contas sintéticas autenticadas com sessões independentes");
  const probe = await supabase.from("vehicles").select("id").limit(1);
  if (probe.error) throw new Error("REST local preflight: HTTP " + probe.status + " / " + probe.error.code + " / " + probe.error.message.replace(/eyJ[A-Za-z0-9_.-]+/g, "[redacted]").slice(0,250));
  const fetchData = async () => {};
  async function fixture(client: typeof supabase, user: User, n: number, planned = false) {
    const v = await client.from("vehicles").insert({ user_id: user.id, brand: "Teste", model: "Lab", year: 2020, plate: "TST00" + String(n).padStart(2, "0"), current_km: 1000 }).select("*").single();
    if (v.error || !v.data) throw new Error("Fixture de veículo falhou: HTTP " + v.status + " / " + v.error?.code + " / " + v.error?.message?.replace(/eyJ[A-Za-z0-9_.-]+/g, "[redacted]").slice(0,250));
    const t = await client.from("trips").insert({ user_id: user.id, vehicle_id: v.data.id, status: "open" }).select("*").single();
    if (t.error || !t.data) throw new Error("Fixture de viagem falhou: " + t.error?.code);
    const f = await client.from("freights").insert({ user_id: user.id, trip_id: t.data.id, origin: "A", destination: "B", status: "in_progress", km_initial: 1000 }).select("*").single();
    if (f.error || !f.data) throw new Error("Fixture de frete falhou: " + f.error?.code);
    const freights = [f.data];
    if (planned) {
      const next = await client.from("freights").insert({ user_id: user.id, trip_id: t.data.id, origin: "B", destination: "C", status: "planned", km_initial: 0 }).select("*").single();
      if (next.error || !next.data) throw new Error("Fixture de próximo frete falhou: " + next.error?.code);
      freights.push(next.data);
    }
    const data: AppData = { vehicles: [mapVehicleRow(v.data)], trips: [{
      id: t.data.id, vehicleId: v.data.id, status: "open", createdAt: t.data.created_at,
      finishedAt: null, estimatedDistance: 0, freights: freights.map(row => mapFreightRow(row as Parameters<typeof mapFreightRow>[0])),
      fuelings: [], expenses: [], personalExpenses: [],
    }], maintenanceServices: [] };
    return { v: v.data.id, t: t.data.id, f: f.data.id, next: freights[1]?.id, data };
  }
  async function state(client: typeof supabase, ids: { v: string; t: string; f: string }) {
    const [v,t,f] = await Promise.all([
      client.from("vehicles").select("current_km").eq("id",ids.v).single(),
      client.from("trips").select("status,estimated_distance").eq("id",ids.t).single(),
      client.from("freights").select("status").eq("id",ids.f).single(),
    ]);
    if (v.error || t.error || f.error) throw new Error("Leitura de estado não confirmada");
    return { km:v.data.current_km, status:t.data.status, distance:t.data.estimated_distance, freight:f.data.status };
  }
  try {
    const success = await fixture(supabase,a,1);
    const otherData = await fixture(other,b,2);
    const good = renderHook(() => {
      const vehicle = useVehicleMutations({ user:a, data:success.data, fetchData });
      return useTripMutations({user:a,data:success.data,fetchData,updateVehicleKm:vehicle.updateVehicleKm});
    });
    expect((await good.result.current.finishTrip(success.t,{arrivalKm:1400})).blocked).toBeUndefined();
    expect(await state(supabase,success)).toEqual({km:1400,status:"finished",distance:400,freight:"completed"});
    expect(vi.mocked(toast).mock.calls.some(([x])=>x.title==="Viagem finalizada")).toBe(true);
    console.log("PASS: encerramento autenticado confirma frete, viagem e KM");
    vi.mocked(toast).mockClear();
    // O hook ainda possui uma visão antiga. O filtro de status deve impedir repetição.
    expect((await good.result.current.finishTrip(success.t,{arrivalKm:1400})).blocked).toBe(true);
    expect(await state(supabase,success)).toEqual({km:1400,status:"finished",distance:400,freight:"completed"});
    expect(vi.mocked(toast).mock.calls.some(([x])=>x.title==="Viagem finalizada")).toBe(false);
    console.log("PASS: repetição de estado antigo não confirma sucesso falso");
    const stale = await fixture(supabase,a,3);
    const changed = await supabase.from("vehicles").update({current_km:1500}).eq("id",stale.v).select("id").single();
    expect(changed.error).toBeNull();
    const partial = renderHook(() => {
      const vehicle = useVehicleMutations({user:a,data:stale.data,fetchData});
      return useTripMutations({user:a,data:stale.data,fetchData,updateVehicleKm:vehicle.updateVehicleKm});
    });
    vi.mocked(toast).mockClear();
    expect(await partial.result.current.finishTrip(stale.t,{arrivalKm:1400})).toMatchObject({blocked:true,odometerUnconfirmed:true});
    expect(await state(supabase,stale)).toEqual({km:1500,status:"finished",distance:400,freight:"completed"});
    expect(vi.mocked(toast).mock.calls.some(([x])=>x.title==="Viagem encerrada, KM não confirmado")).toBe(true);
    expect(vi.mocked(toast).mock.calls.some(([x])=>x.title==="Viagem finalizada")).toBe(false);
    console.log("PASS: conflito de odômetro preserva leitura recente e informa resultado parcial");
    const promotion = await fixture(supabase,a,4,true);
    const handoff = renderHook(()=>useFreightMutations({user:a,data:promotion.data,fetchData}));
    expect(await handoff.result.current.completeFreight(promotion.t,promotion.f)).toEqual({promotedFreightId:promotion.next});
    const next = await supabase.from("freights").select("status").eq("id",promotion.next!).single();
    expect(next.error).toBeNull(); expect(next.data?.status).toBe("in_progress");
    expect((await state(supabase,promotion)).freight).toBe("completed");
    await expect(handoff.result.current.completeFreight(promotion.t,promotion.f)).rejects.toThrow(OPERATION_UNCONFIRMED);
    console.log("PASS: conclusão e promoção autenticadas; repetição rejeitada");
    const chosen = await fixture(supabase,a,5,true);
    const chosenHook = renderHook(()=>useFreightMutations({user:a,data:chosen.data,fetchData}));
    const staleStart = chosenHook.result.current.startFreight;
    await chosenHook.result.current.completeFreight(chosen.t,chosen.f,"complete_only",{expectedNextFreightId:chosen.next!});
    expect(await staleStart(chosen.t,chosen.next!,{afterConfirmedHandOff:true})).toEqual({status:"started"});
    const chosenRow = await supabase.from("freights").select("status").eq("id",chosen.next!).single();
    expect(chosenRow.error).toBeNull(); expect(chosenRow.data?.status).toBe("in_progress");
    expect((await state(supabase,chosen)).freight).toBe("completed");
    console.log("PASS: troca explícita usa estado remoto após conclusão mesmo com callback antigo");
    const invalid = await fixture(supabase,a,6,true);
    const invalidHook = renderHook(()=>useFreightMutations({user:a,data:invalid.data,fetchData}));
    const removed = await supabase.from("freights").delete().eq("id",invalid.next!).select("id").single();
    expect(removed.error).toBeNull();
    await expect(invalidHook.result.current.completeFreight(invalid.t,invalid.f,"complete_only",{expectedNextFreightId:invalid.next!})).rejects.toThrow(OPERATION_UNCONFIRMED);
    expect((await state(supabase,invalid)).freight).toBe("in_progress");
    console.log("PASS: trecho escolhido removido não encerra o trecho atual");
    await expect(confirmOperationalWrite(supabase.from("vehicles").update({current_km:9999}).eq("id",otherData.v).select("id"))).rejects.toThrow(OPERATION_UNCONFIRMED);
    expect(await state(other,otherData)).toEqual({km:1000,status:"open",distance:0,freight:"in_progress"});
    console.log("PASS: conta A não modifica veículo de B; zero linhas não vira sucesso");
  } finally {
    cleanup();
    await supabase.auth.signOut();
    await other.auth.signOut();
  }
}, 90000);
