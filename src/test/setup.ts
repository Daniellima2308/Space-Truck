import "@testing-library/jest-dom/vitest";
import type {} from "vitest/jsdom";
import { vi, beforeEach } from "vitest";
import { mockOfflineQueueWebLocks } from "./mockOfflineQueueWebLocks";

beforeEach(() => { mockOfflineQueueWebLocks(); });

// Os testes do navegador usam o armazenamento isolado do jsdom no Node 26.
vi.stubGlobal("localStorage", jsdom.window.localStorage);
vi.stubGlobal("sessionStorage", jsdom.window.sessionStorage);

Object.defineProperty(window, "matchMedia", {
  writable: true,
  value: (query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: () => { /* mock sem listener real */ },
    removeListener: () => { /* mock sem listener real */ },
    addEventListener: () => { /* mock sem listener real */ },
    removeEventListener: () => { /* mock sem listener real */ },
    dispatchEvent: () => { /* mock sem evento real */ },
  }),
});

// Aviso legal v1.2 antes de foto/áudio pro Bino: aceito por padrão nos
// testes; o teste do aviso limpa a flag explicitamente.
beforeEach(() => {
  try {
    localStorage.setItem("space-truck:bino-media-legal-v12", "1");
  } catch {
    // ambiente sem storage
  }
});

// jsdom não toca mídia: play/pause limpos, sem warning, pro
// <video> do BinoAvatar (dual-video crossfade) nos testes.
Object.defineProperty(window.HTMLMediaElement.prototype, "play", {
  configurable: true,
  writable: true,
  value: () => Promise.resolve(),
});
Object.defineProperty(window.HTMLMediaElement.prototype, "pause", {
  configurable: true,
  writable: true,
  value: () => { /* jsdom não toca mídia */ },
});
Object.defineProperty(window.HTMLMediaElement.prototype, "load", {
  configurable: true,
  writable: true,
  value: () => { /* jsdom não toca mídia */ },
});
