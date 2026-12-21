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
    expect(home).toContain("Esperar na fila não custa nada");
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
    const spa = vercel.rewrites.filter((r: { source: string }) =>
      ["/app", "/app/:path*", "/login", "/register", "/forgot-password", "/reset-password", "/aguardando"].includes(r.source),
    );
    expect(spa).toHaveLength(7);
    for (const rewrite of spa) {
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

describe("paginas publicas restantes (PR-A4)", () => {
  const ler = (p: string) => readFileSync(path.join(raiz, p), "utf8");
  const paginas: Record<string, string> = {
    custoKm: ler("ferramentas/custo-km.html"),
    historia: ler("historia.html"),
    termos: ler("termos.html"),
    privacidade: ler("privacidade.html"),
    cookies: ler("cookies.html"),
  };

  it("todas estaticas, sem React/Supabase, conceito unico e sem travessao", () => {
    for (const html of Object.values(paginas)) {
      expect(html).not.toContain("/src/main.tsx");
      expect(html).not.toContain("@supabase");
      expect(html.toLowerCase()).not.toContain("lista de espera");
      expect(html).toContain("fila do acesso antecipado");
      expect(html).toContain('rel="canonical"');
      expect(html).toContain("/site/og.jpg");
    }
  });

  it("custo-km usa a mesma conta testada da home", () => {
    expect(paginas.custoKm).toContain('from "../site/conta.js"');
    expect(paginas.custoKm).toContain("ContaViagem.calcular");
    expect(paginas.custoKm).toContain("EXEMPLO");
    expect(paginas.custoKm).toContain("Cálculo feito direto no seu aparelho");
  });

  it("legais sem CNPJ inventado nem placeholder, com versao do aceite", () => {
    for (const html of [paginas.termos, paginas.privacidade, paginas.cookies]) {
      expect(html).not.toMatch(/\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}/);
      expect(html.toLowerCase()).not.toContain("placeholder");
      // Blocos comerciais ocultos guardam placeholders até o CNPJ existir.
      expect(html).not.toContain("[NOME DO RESPONSÁVEL]");
    }
    expect(paginas.termos).toContain("Versão 1.2");
    expect(paginas.privacidade).toContain("Versão 1.2");
    expect(paginas.cookies).toContain("Versão 1.2");
    expect(paginas.termos).toContain("em lotes, por ordem de chegada");
    expect(paginas.termos).toContain("Daniel Inácio de Lima");
    expect(paginas.termos).toContain("BILLING_ENABLED = false");
    expect(paginas.termos).toContain("3 parceiros = 1 mês grátis do Command");
    expect(paginas.privacidade).toContain("Daniel Inácio de Lima");
    expect(paginas.privacidade).toContain("privacidade@spacetruckapp.com");
    expect(paginas.cookies).toContain("Não usamos cookies de publicidade.");
  });

  it("home linka legais reais e tem schema sem avaliacao inventada", () => {
    expect(home).toContain('href="/termos"');
    expect(home).toContain('href="/privacidade"');
    expect(home).toContain('href="/cookies"');
    expect(home).toContain("SoftwareApplication");
    expect(home).not.toContain("aggregateRating");
  });

  it("SEO: sitemap, robots, llms e manifest coerentes", () => {
    const sitemap = ler("public/sitemap.xml");
    for (const rota of ["/", "/ferramentas/custo-km", "/historia", "/termos", "/privacidade", "/cookies"]) {
      expect(sitemap).toContain(`https://spacetruckapp.com${rota}<`);
    }
    expect(sitemap).not.toContain("/app");
    const robots = ler("public/robots.txt");
    expect(robots).toContain("Disallow: /app");
    expect(robots).toContain("Sitemap: https://spacetruckapp.com/sitemap.xml");
    expect(ler("public/llms.txt")).toContain("fila do acesso antecipado");
    expect(JSON.parse(ler("public/manifest.webmanifest")).name).toBe("Space Truck");
  });

  it("headers de seguranca, CSP report-only e cache", () => {
    expect(vercel.cleanUrls).toBeUndefined();
    const destinos = Object.fromEntries(vercel.rewrites.map((r: { source: string; destination: string }) => [r.source, r.destination]));
    expect(destinos["/termos"]).toBe("/termos.html");
    expect(destinos["/ferramentas/custo-km"]).toBe("/ferramentas/custo-km.html");
    expect(destinos["/login"]).toBe("/app.html");
    const todas = vercel.headers.flatMap((h: { headers: { key: string; value: string }[] }) => h.headers);
    const mapa = Object.fromEntries(todas.map((h: { key: string; value: string }) => [h.key, h.value]));
    expect(mapa["X-Content-Type-Options"]).toBe("nosniff");
    expect(mapa["Content-Security-Policy-Report-Only"]).toContain("frame-ancestors 'none'");
    expect(mapa["Content-Security-Policy"]).toBeUndefined();
    const fontes = vercel.headers.map((h: { source: string }) => h.source);
    expect(fontes).toContain("/assets/(.*)");
    expect(fontes).toContain("/sw.js");
  });
});
