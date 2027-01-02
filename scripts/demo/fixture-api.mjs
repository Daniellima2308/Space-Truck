// Exclusivo para captura automatizada local. Não é servidor Supabase real.
// Não importar a partir de src/ nem configurar em um deploy.
import { randomUUID } from "node:crypto";

export const DEMO_ORIGIN = "http://127.0.0.1:49199";
export const DEMO_EMAIL = "motorista.demo@example.invalid";
export const DEMO_USER_ID = "00000000-0000-4000-8000-000000000001";
const VEHICLE = "00000000-0000-4000-8000-000000000002";
const ACTIVE = "00000000-0000-4000-8000-000000000003";
const DONE = "00000000-0000-4000-8000-000000000004";
const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const response = (status, body) => ({ status, body });
const invalid = (message, status = 400) => response(status, { message, code: "demo_fixture_error" });

function initialRows(now) {
  const days = (n) => new Date(now.getTime() - n * 86400000).toISOString();
  const base = (n, ago) => ({ id: id(n), user_id: DEMO_USER_ID, created_at: days(ago) });
  const fuel = (n, trip, ago, km, liters, price, station) => ({
    ...base(n, ago), trip_id: trip, station, total_value: liters * price, liters,
    price_per_liter: price, km_current: km, full_tank: true, average: 3.1,
    date: days(ago), receipt_url: null, allocated_value: null, original_total_value: null,
  });
  const expense = (n, trip, ago, category, description, value) => ({
    ...base(n, ago), trip_id: trip, category, description, value, date: days(ago), receipt_url: null,
  });
  return {
    profiles: [{ user_id: DEMO_USER_ID, role: "user", access_status: "approved", access_status_reason: null, approved_at: days(20), approved_by: null,
      display_name: "Motorista Demo", avatar_url: null, phone: null, has_seen_tutorial: true, personal_expenses_enabled: false }],
    vehicles: [{ ...base(2, 20), id: VEHICLE, brand: "Mercedes-Benz", model: "Atego 2425", year: 2010,
      plate: "DEMO-000", is_fleet_owner: true, driver_name: "Motorista Demo", current_km: 572480,
      operation_profile: "driver_owner", driver_bond: null, default_commission_percent: 0, st245_revision: 0,
      axle_count: 3, tank_capacity: 350 }],
    trips: [
      { ...base(3, 2), id: ACTIVE, vehicle_id: VEHICLE, status: "open", estimated_distance: 1130, finished_at: null, st245_revision: 0 },
      { ...base(4, 11), id: DONE, vehicle_id: VEHICLE, status: "finished", estimated_distance: 890, finished_at: days(7), st245_revision: 0 },
    ],
    freights: [
      { ...base(5, 2), trip_id: ACTIVE, origin: "Porto Alegre - RS", destination: "São Paulo - SP", km_initial: 571650,
        gross_value: 6500, commission_percent: 0, commission_value: 0, status: "in_progress", estimated_distance: 1130, amount_received: 3500,
        advance_amount: 3500, payer_name: "Transportadora Demo", payment_due_date: days(-3).slice(0, 10),
        receivable_mode: "basic", delivery_proof_status: "not_required", balance_release_mode: "none", balance_adjustments: [] },
      { ...base(6, 11), trip_id: DONE, origin: "Curitiba - PR", destination: "Osório - RS", km_initial: 569800,
        gross_value: 4800, commission_percent: 0, commission_value: 0, status: "completed", estimated_distance: 890, amount_received: 4800,
        advance_amount: 0, payer_name: "Cliente Demo", payment_due_date: null, receivable_mode: "basic", delivery_proof_status: "not_required", balance_adjustments: [] },
    ],
    fuelings: [fuel(7, ACTIVE, 2, 571650, 220, 5.95, "Posto Horizonte"), fuel(8, ACTIVE, 1, 572480, 185, 5.89, "Posto Trevo"), fuel(9, DONE, 10, 570500, 240, 5.99, "Posto Rota Sul")],
    expenses: [expense(10, ACTIVE, 1, "pedagio", "Pedágios da viagem", 165), expense(11, ACTIVE, 1, "alimentacao", "Almoço", 38), expense(12, DONE, 8, "pedagio", "Pedágios", 149)],
    maintenance_services: [
      { ...base(13, 18), vehicle_id: VEHICLE, service_name: "Óleo de Motor", last_change_km: 562900, interval_km: 10000 },
      { ...base(14, 18), vehicle_id: VEHICLE, service_name: "Filtro de Óleo", last_change_km: 562900, interval_km: 10000 },
      { ...base(15, 16), vehicle_id: VEHICLE, service_name: "Filtro de Ar", last_change_km: 565000, interval_km: 15000 },
    ],
    personal_expenses: [],
  };
}

function filterRows(rows, searchParams) {
  // Somente filtros usados nas leituras reais desta demonstração.
  for (const [key, value] of searchParams) {
    if (value.startsWith("eq.")) rows = rows.filter((row) => String(row[key]) === value.slice(3));
    if (value.startsWith("in.(") && value.endsWith(")")) {
      const ids = value.slice(4, -1).split(",").map((v) => v.replace(/^"|"$/g, ""));
      rows = rows.filter((row) => ids.includes(String(row[key])));
    }
  }
  const offset = Number(searchParams.get("offset") ?? 0);
  const limit = Number(searchParams.get("limit") ?? 1000);
  return rows.slice(offset, offset + limit);
}

export function createFixtureApi({ password, now = new Date() }) {
  if (typeof password !== "string" || password.length < 1) throw new Error("Senha efêmera de demonstração obrigatória.");
  const data = initialRows(now);
  const user = { id: DEMO_USER_ID, aud: "authenticated", role: "authenticated", email: DEMO_EMAIL, app_metadata: { provider: "email", providers: ["email"] }, user_metadata: { display_name: "Motorista Demo" }, created_at: now.toISOString(), email_confirmed_at: now.toISOString() };
  const encode = (v) => Buffer.from(JSON.stringify(v)).toString("base64url");
  const expires = Math.floor(Date.now() / 1000) + 7200;
  // Token intencionalmente inválido para qualquer serviço externo.
  const token = `${encode({ alg: "HS256", typ: "JWT" })}.${encode({ sub: DEMO_USER_ID, aud: "authenticated", role: "authenticated", exp: expires, iss: DEMO_ORIGIN + "/auth/v1" })}.${Buffer.from(randomUUID()).toString("base64url")}`;
  const session = { access_token: token, refresh_token: "demo-local-" + randomUUID(), expires_in: 7200, expires_at: expires, token_type: "bearer", user };
  return ({ url, method = "GET", headers = {}, body }) => {
    const u = new URL(url);
    if (u.origin !== DEMO_ORIGIN) return null;
    if (method === "OPTIONS") return response(204, null);
    if (u.pathname === "/auth/v1/token" && method === "POST" && u.searchParams.get("grant_type") === "password") {
      return body?.email === DEMO_EMAIL && body?.password === password
        ? response(200, session) : invalid("Invalid login credentials");
    }
    if (headers.authorization !== "Bearer " + token) return invalid("Sessão demo necessária", 401);
    if (u.pathname === "/auth/v1/user" && method === "GET") return response(200, user);
    if (u.pathname === "/auth/v1/logout" && method === "POST") return response(204, null);
    const table = u.pathname.match(/^\/rest\/v1\/([a-z_]+)$/)?.[1];
    if (!table || !Object.hasOwn(data, table)) return invalid("Endpoint fora da demonstração", 404);
    const rows = filterRows(data[table], u.searchParams);
    if (method === "GET") {
      const single = headers.accept?.includes("application/vnd.pgrst.object+json");
      if (single && rows.length !== 1) return invalid("Registro não encontrado", 406);
      return response(200, structuredClone(single ? rows[0] : rows));
    }
    if (method === "POST" && table === "maintenance_services") {
      if (body?.user_id !== DEMO_USER_ID || !data.vehicles.some((v) => v.id === body.vehicle_id) ||
        typeof body.service_name !== "string" || !body.service_name.trim() ||
        !Number.isFinite(body.last_change_km) || body.last_change_km < 0 ||
        !Number.isFinite(body.interval_km) || body.interval_km <= 0) return invalid("Manutenção inválida");
      data.maintenance_services.push({ id: randomUUID(), user_id: DEMO_USER_ID, vehicle_id: body.vehicle_id,
        service_name: body.service_name, last_change_km: body.last_change_km, interval_km: body.interval_km, created_at: now.toISOString() });
      return response(201, null);
    }
    if (method === "DELETE" && table === "maintenance_services" && u.searchParams.has("id") && u.searchParams.has("user_id")) {
      data.maintenance_services = data.maintenance_services.filter((row) => !rows.some((match) => match.id === row.id));
      return response(200, rows.map(({ id }) => ({ id })));
    }
    return invalid("Operação não simulada; nenhuma escrita externa", 405);
  };
}
