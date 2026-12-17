import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const raiz = process.cwd();
const home = readFileSync(path.join(raiz, "index.html"), "utf8");
const naoEncontrada = readFileSync(path.join(raiz, "404.html"), "utf8");
const vercel = JSON.parse(readFileSync(path.join(raiz, "vercel.json"), "utf8"));

describe("home publica estatica", () => {
  it("nao carrega React nem Supabase", () => {
    expect(home).not.toContain("/src/main.tsx");
    expect(home.toLowerCase()).not.toContain("react");
    expect(home).not.toContain("@supabase");
  });

  it("script de sessao tem menos de 300 bytes e manda pro app", () => {
    const scripts = [...home.matchAll(/<script>([\s\S]*?)<\/script>/gi)].map((m) => m[0]);
    const sessao = scripts.find((s) => s.includes("auth-token"));
    expect(sessao).toBeTruthy();
    expect(new Blob([sessao as string]).size).toBeLessThan(300);
    expect(sessao).toContain("location.replace('/app')");
    expect(sessao).toContain("sb-");
  });

  it("conceito unico: fila do acesso antecipado, sem lista de espera", () => {
    expect(home.toLowerCase()).not.toContain("lista de espera");
    expect(home).toContain("Entrar na fila do acesso antecipado");
    expect(home).toContain("Sem pagar nada pra esperar");
  });

  it("sem travessao e sem selo de prova", () => {
    expect(home).not.toContain("\u2014");
    expect(home).not.toContain("\u2013");
    expect(home.toLowerCase()).not.toContain("prova do site");
    expect(home.toLowerCase()).not.toContain("em construção");
  });

  it("ponte so com consentimento e sessionStorage, nunca na URL", () => {
    expect(home).toContain("Levar esses números pra tua conta");
    expect(home).toContain("sessionStorage.setItem('space-truck:simulacao-ponte:v1'");
    expect(home).not.toContain("location.search =");
  });
});

describe("404 real e rotas da Vercel", () => {
  it("404 em pt-BR com Bino e volta pra home", () => {
    expect(naoEncontrada).toContain('lang="pt-BR"');
    expect(naoEncontrada).toContain("Essa página saiu da rota.");
    expect(naoEncontrada).toContain("/site/bino-fila-360.webp");
    expect(naoEncontrada).toContain('href="/"');
  });

  it("rewrites explicitos, sem catch-all soft-404", () => {
    const fontes = vercel.rewrites.map((r: { source: string }) => r.source);
    expect(fontes).not.toContain("/(.*)");
    expect(fontes).toEqual(
      expect.arrayContaining([
        "/app",
        "/app/:path*",
        "/login",
        "/register",
        "/forgot-password",
        "/reset-password",
        "/aguardando",
      ]),
    );
    for (const rewrite of vercel.rewrites) {
      expect(rewrite.destination).toBe("/app.html");
    }
  });

  it("redirects de /inicio e legadas pra /app", () => {
    const mapa = Object.fromEntries(
      vercel.redirects.map((r: { source: string; destination: string }) => [
        r.source,
        r.destination,
      ]),
    );
    expect(mapa["/inicio"]).toBe("/");
    expect(mapa["/vehicles"]).toBe("/app/vehicles");
    expect(mapa["/trip/:path*"]).toBe("/app/trip/:path*");
    expect(mapa["/px/:path*"]).toBe("/app/px/:path*");
  });
});
