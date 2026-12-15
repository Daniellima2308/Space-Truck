import { useState } from "react";
import { Link } from "react-router-dom";
import {
  COOKIE_CONSENT_KEY,
  readCookieConsent,
  type CookieConsent,
} from "@/lib/cookieConsent";

// Banner de cookies (issue #290): hoje o app só usa armazenamento
// essencial. Qualquer medição/publicidade futura só pode ligar se o
// consentimento gravado for "accepted".
export function CookieConsentBanner() {
  const [consent, setConsent] = useState<CookieConsent | null>(() =>
    typeof window === "undefined" ? null : readCookieConsent(),
  );

  if (consent) return null;

  const choose = (choice: CookieConsent) => {
    try {
      window.localStorage.setItem(COOKIE_CONSENT_KEY, choice);
    } catch {
      // Sem armazenamento, o banner volta na próxima visita; o app segue.
    }
    setConsent(choice);
  };

  return (
    <div
      role="region"
      aria-label="Aviso de cookies"
      className="fixed inset-x-3 bottom-24 z-50 mx-auto max-w-xl rounded-2xl border bg-background p-4 shadow-lg"
    >
      <p className="text-sm leading-relaxed">
        A gente usa só o essencial para o app funcionar e lembrar suas escolhas.
        Medição ou publicidade, se um dia entrar, só liga com seu aceite.{" "}
        <Link to="/cookies" className="underline">
          Política de Cookies
        </Link>
      </p>
      <div className="mt-3 flex gap-2">
        <button
          type="button"
          onClick={() => choose("rejected")}
          className="min-h-12 flex-1 rounded-xl border px-4 text-sm font-bold"
        >
          Recusar
        </button>
        <button
          type="button"
          onClick={() => choose("accepted")}
          className="min-h-12 flex-1 rounded-xl bg-primary px-4 text-sm font-bold text-primary-foreground"
        >
          Aceitar
        </button>
      </div>
    </div>
  );
}
