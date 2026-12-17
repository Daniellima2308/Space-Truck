import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it } from "vitest";
import LegalPage from "@/pages/LegalPage";
import { CookieConsentBanner } from "@/components/CookieConsentBanner";
import { COOKIE_CONSENT_KEY, readCookieConsent } from "@/lib/cookieConsent";
import { getLegalDocument, legalDocuments } from "@/lib/legalContent";
import { helpTopics } from "@/features/help/helpTopics";

describe("documentos legais (rascunho #290)", () => {
  it("tem termos, privacidade e cookies com marcadores visíveis", () => {
    expect(legalDocuments.map((doc) => doc.slug)).toEqual([
      "termos",
      "privacidade",
      "cookies",
    ]);
    const all = legalDocuments
      .flatMap((doc) => doc.sections.flatMap((s) => s.paragraphs))
      .join(" ");
    expect(all).toContain("[PREENCHER:");
    expect(all).toContain("contato@spacetruckapp.com");
    expect(all).toContain("privacidade@spacetruckapp.com");
  });

  it("termos trazem preços travados, renovação, cancelamento e reembolso", () => {
    const text = getLegalDocument("termos")!
      .sections.flatMap((s) => s.paragraphs)
      .join(" ");
    expect(text).toContain("R$ 9,90/mês");
    expect(text).toContain("R$ 99,90/ano");
    expect(text).toContain("R$ 249,90");
    expect(text).toContain("R$ 19,90/mês");
    expect(text).toContain("R$ 199,90/ano");
    expect(text).toContain("R$ 499,90");
    expect(text).toContain("renova automaticamente");
    expect(text).toContain("Cancelar assinatura");
    expect(text).toContain("reembolso total em até 7 dias");
  });

  it("renderiza a página como rascunho", () => {
    render(
      <MemoryRouter>
        <LegalPage slug="privacidade" />
      </MemoryRouter>,
    );
    expect(screen.getByText("Política de Privacidade")).toBeInTheDocument();
    expect(screen.getByText(/Rascunho para revisão/)).toBeInTheDocument();
  });

  it("FAQ da ajuda explica preços, cancelar e reembolso", () => {
    const ids = helpTopics.map((topic) => topic.id);
    expect(ids).toContain("planos-precos");
    expect(ids).toContain("cancelar-assinatura");
    expect(ids).toContain("reembolso");
  });
});

describe("banner de cookies", () => {
  beforeEach(() => window.localStorage.clear());

  it("aceitar e recusar gravam a escolha e somem com o banner", () => {
    const { unmount } = render(
      <MemoryRouter>
        <CookieConsentBanner />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByText("Recusar"));
    expect(readCookieConsent()).toBe("rejected");
    expect(screen.queryByText("Aceitar")).not.toBeInTheDocument();
    unmount();

    window.localStorage.removeItem(COOKIE_CONSENT_KEY);
    render(
      <MemoryRouter>
        <CookieConsentBanner />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByText("Aceitar"));
    expect(readCookieConsent()).toBe("accepted");
  });

  it("não aparece de novo depois da escolha", () => {
    window.localStorage.setItem(COOKIE_CONSENT_KEY, "accepted");
    render(
      <MemoryRouter>
        <CookieConsentBanner />
      </MemoryRouter>,
    );
    expect(screen.queryByLabelText("Aviso de cookies")).not.toBeInTheDocument();
  });
});
