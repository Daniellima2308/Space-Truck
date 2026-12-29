import assert from "node:assert/strict";
import test from "node:test";
import { createFixtureApi, DEMO_ORIGIN, DEMO_EMAIL, DEMO_USER_ID } from "./fixture-api.mjs";

function request(api, path, options = {}) {
  return api({ url: DEMO_ORIGIN + path, method: "GET", headers: {}, ...options });
}
const password = "fixture-run-only";
const start = () => createFixtureApi({ password, now: new Date("2026-12-29T12:00:00Z") });
const login = (api, pass = password) => request(api, "/auth/v1/token?grant_type=password", {
  method: "POST", body: { email: DEMO_EMAIL, password: pass },
});
test("rejects production and any other origin", () => {
  const api = start();
  assert.equal(api({ url: "https://spacetruckapp.com/rest/v1/vehicles", method: "GET", headers: {} }), null);
});
test("demo login rejects wrong credentials and unauthenticated reads", () => {
  const api = start();
  assert.equal(login(api, "wrong").status, 400);
  assert.equal(request(api, "/rest/v1/vehicles").status, 401);
});
test("fixture account is a normal non-admin user with demo maintenance and no cross-account reads", () => {
  const api = start();
  const session = login(api);
  assert.equal(session.status, 200);
  assert.equal(session.body.user.id, DEMO_USER_ID);
  const headers = { authorization: "Bearer " + session.body.access_token, accept: "application/json" };
  const vehicles = request(api, "/rest/v1/vehicles?user_id=eq." + DEMO_USER_ID, { headers });
  assert.ok(vehicles.body.length > 0);
  assert.equal(vehicles.body[0].user_id, DEMO_USER_ID);
  const profile = request(api, "/rest/v1/profiles?user_id=eq." + DEMO_USER_ID, { headers: { ...headers, accept: "application/vnd.pgrst.object+json" } });
  assert.equal(profile.body.role, "user");
  assert.equal(profile.body.access_status, "approved");
  assert.deepEqual(request(api, "/rest/v1/vehicles?user_id=eq.other", { headers }).body, []);
});
test("maintenance changes are memory-only, and other writes are rejected", () => {
  const api = start();
  const headers = { authorization: "Bearer " + login(api).body.access_token };
  const path = "/rest/v1/maintenance_services?user_id=eq." + DEMO_USER_ID;
  const before = request(api, path, { headers }).body.length;
  assert.equal(request(api, "/rest/v1/maintenance_services", { method: "POST", headers, body: { user_id: DEMO_USER_ID, vehicle_id: "foreign", service_name: "Outro", last_change_km: 1, interval_km: 10 } }).status, 400);
  const vehicle = request(api, "/rest/v1/vehicles", { headers }).body[0];
  assert.equal(request(api, "/rest/v1/maintenance_services", { method: "POST", headers, body: { user_id: DEMO_USER_ID, vehicle_id: vehicle.id, service_name: "Filtro separador", last_change_km: 572000, interval_km: 10000 } }).status, 201);
  assert.equal(request(api, path, { headers }).body.length, before + 1);
  assert.equal(request(api, "/rest/v1/vehicles", { method: "DELETE", headers }).status, 405);
  const reset = start();
  const resetHeaders = { authorization: "Bearer " + login(reset).body.access_token };
  assert.equal(request(reset, path, { headers: resetHeaders }).body.length, before);
});
