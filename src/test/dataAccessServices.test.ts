import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  onAuthStateChange,
  requestPasswordReset,
  signInWithPassword,
  updatePassword,
} from "@/features/auth/authService";
import {
  deleteStationLocations,
  getProfileSettings,
  setStationMappingEnabled,
  uploadAvatar,
} from "@/features/profile/profileService";
import { loadUserTable } from "@/lib/appDataService";
import { addMuralLike, createMuralPost, setMuralPostLikes } from "@/lib/space-px/mural";

const mocks = vi.hoisted(() => {
  const calls: Array<{ op: string; args: unknown[] }> = [];
  const state = {
    result: { data: null as unknown, error: null as unknown },
    uploadError: null as unknown,
  };
  const record = (op: string) => (...args: unknown[]) => {
    calls.push({ op, args });
    return builder;
  };
  const builder: Record<string, unknown> = {
    select: record("select"),
    update: record("update"),
    insert: record("insert"),
    delete: record("delete"),
    eq: record("eq"),
    order: record("order"),
    range: record("range"),
    single: vi.fn(async () => state.result),
    then: (resolve: (value: unknown) => unknown) =>
      Promise.resolve(state.result).then(resolve),
  };
  const from = vi.fn((table: string) => {
    calls.push({ op: "from", args: [table] });
    return builder;
  });
  const rpc = vi.fn(async (name: string) => {
    calls.push({ op: "rpc", args: [name] });
    return { error: null };
  });
  const storageFrom = vi.fn((bucket: string) => {
    calls.push({ op: "storage.from", args: [bucket] });
    return {
      upload: vi.fn(async (...args: unknown[]) => {
        calls.push({ op: "storage.upload", args });
        return { error: state.uploadError };
      }),
      getPublicUrl: vi.fn((path: string) => {
        calls.push({ op: "storage.getPublicUrl", args: [path] });
        return { data: { publicUrl: `https://cdn.exemplo/${path}` } };
      }),
    };
  });
  const unsubscribe = vi.fn();
  const auth = {
    signInWithPassword: vi.fn(async () => ({ error: null })),
    resetPasswordForEmail: vi.fn(async () => ({ error: null })),
    updateUser: vi.fn(async () => ({ error: null })),
    onAuthStateChange: vi.fn(() => ({ data: { subscription: { unsubscribe } } })),
  };
  return { calls, state, from, rpc, storageFrom, auth, unsubscribe };
});

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: mocks.from,
    rpc: mocks.rpc,
    storage: { from: mocks.storageFrom },
    auth: mocks.auth,
  },
}));

beforeEach(() => {
  mocks.calls.length = 0;
  mocks.state.result = { data: null, error: null };
  mocks.state.uploadError = null;
  vi.clearAllMocks();
});

describe("authService", () => {
  it("preserva as chamadas de login, recuperação e troca de senha", async () => {
    await signInWithPassword("a@exemplo.com", "segredo1");
    expect(mocks.auth.signInWithPassword).toHaveBeenCalledWith({
      email: "a@exemplo.com",
      password: "segredo1",
    });

    await requestPasswordReset("a@exemplo.com", "https://app.exemplo/reset-password");
    expect(mocks.auth.resetPasswordForEmail).toHaveBeenCalledWith("a@exemplo.com", {
      redirectTo: "https://app.exemplo/reset-password",
    });

    await updatePassword("nova-senha");
    expect(mocks.auth.updateUser).toHaveBeenCalledWith({ password: "nova-senha" });
  });

  it("devolve o cancelamento da assinatura de sessão", () => {
    const callback = vi.fn();
    const unsubscribe = onAuthStateChange(callback);
    expect(mocks.auth.onAuthStateChange).toHaveBeenCalledWith(callback);
    unsubscribe();
    expect(mocks.unsubscribe).toHaveBeenCalledTimes(1);
  });
});

describe("profileService", () => {
  it("lê as configurações do perfil com as mesmas colunas e filtro", async () => {
    mocks.state.result = { data: { display_name: "Daniel" }, error: null };
    await expect(getProfileSettings("user-1")).resolves.toEqual({
      data: { display_name: "Daniel" },
      error: null,
    });
    expect(mocks.calls).toEqual([
      { op: "from", args: ["profiles"] },
      { op: "select", args: ["display_name, avatar_url, role"] },
      { op: "eq", args: ["user_id", "user-1"] },
    ]);
  });

  it("ligar mapeamento grava o opt-in e desligar revoga pela RPC", async () => {
    await setStationMappingEnabled("user-1", true);
    expect(mocks.calls).toEqual([
      { op: "from", args: ["profiles"] },
      { op: "update", args: [{ station_mapping_enabled: true }] },
      { op: "eq", args: ["user_id", "user-1"] },
    ]);

    mocks.calls.length = 0;
    await setStationMappingEnabled("user-1", false);
    expect(mocks.calls).toEqual([{ op: "rpc", args: ["bino_revoke_station_sharing"] }]);

    await deleteStationLocations();
    expect(mocks.rpc).toHaveBeenLastCalledWith("bino_delete_station_locations");
  });

  it("sobe o avatar, grava a URL pública e devolve com quebra de cache", async () => {
    const file = new File(["foto"], "foto.png", { type: "image/png" });
    const url = await uploadAvatar("user-1", file);
    expect(url).toMatch(/^https:\/\/cdn\.exemplo\/user-1\/avatar\.png\?t=\d+$/);
    expect(mocks.calls).toContainEqual({ op: "storage.from", args: ["avatars"] });
    expect(mocks.calls).toContainEqual({
      op: "storage.upload",
      args: ["user-1/avatar.png", file, { upsert: true }],
    });
    expect(mocks.calls).toContainEqual({
      op: "update",
      args: [{ avatar_url: url }],
    });
  });

  it("lança o erro de upload do avatar sem gravar no perfil", async () => {
    const failure = new Error("bucket indisponível");
    mocks.state.uploadError = failure;
    const file = new File(["foto"], "foto.jpg", { type: "image/jpeg" });
    await expect(uploadAvatar("user-1", file)).rejects.toBe(failure);
    expect(mocks.from).not.toHaveBeenCalled();
  });
});

describe("appDataService", () => {
  it("carrega a tabela do motorista paginada e ordenada como antes", async () => {
    mocks.state.result = { data: [{ id: "1" }], error: null };
    await expect(loadUserTable("trips", "user-1", false)).resolves.toEqual([{ id: "1" }]);
    expect(mocks.calls).toEqual([
      { op: "from", args: ["trips"] },
      { op: "select", args: ["*"] },
      { op: "eq", args: ["user_id", "user-1"] },
      { op: "order", args: ["created_at", { ascending: false }] },
      { op: "order", args: ["id", { ascending: true }] },
      { op: "range", args: [0, 999] },
    ]);
  });
});

describe("mural do trecho", () => {
  it("curtir grava a curtida e o contador nas mesmas tabelas", async () => {
    await addMuralLike("post-1", "user-1");
    await setMuralPostLikes("post-1", 3);
    expect(mocks.calls).toEqual([
      { op: "from", args: ["mural_likes"] },
      { op: "insert", args: [{ post_id: "post-1", user_id: "user-1" }] },
      { op: "from", args: ["mural_posts"] },
      { op: "update", args: [{ likes: 3 }] },
      { op: "eq", args: ["id", "post-1"] },
    ]);
  });

  it("publicar sobe a foto no px-media e cria o post com a URL pública", async () => {
    const post = { id: "post-9", user_id: "user-1" };
    mocks.state.result = { data: post, error: null };
    const file = new File(["foto"], "estrada.jpg", { type: "image/jpeg" });
    await expect(
      createMuralPost({ userId: "user-1", displayName: "Daniel", caption: "BR-101", file }),
    ).resolves.toEqual(post);
    expect(mocks.calls).toContainEqual({ op: "storage.from", args: ["px-media"] });
    const insert = mocks.calls.find((call) => call.op === "insert");
    expect(insert?.args[0]).toMatchObject({
      user_id: "user-1",
      display_name: "Daniel",
      caption: "BR-101",
    });
    expect(
      (insert?.args[0] as { image_url: string }).image_url,
    ).toMatch(/^https:\/\/cdn\.exemplo\/mural\/user-1\/\d+-estrada\.jpg$/);
  });
});
