// Situação e indicador de resposta do Bino (extraídos de BinoChat.tsx).

/**
 * Indicador do Bino respondendo, com duas fases bem diferentes:
 * - "Pensando…": a pergunta foi, a resposta ainda não voltou. O avatar
 *   pulsa devagar e os pontinhos balançam devagar. Se demorar mais de
 *   6 segundos, o texto muda e avisa que está tentando por outro caminho
 *   (é a troca de provedor do fallback).
 * - "Digitando…": a resposta já chegou e está aparecendo letra por letra
 *   na bolha. O avatar balança e os pontinhos são rápidos.
 * O indicador nunca bloqueia nada: fica fora da lista de mensagens e o
 * campo de pergunta continua livre para digitar.
 */
export function BinoStatusIndicator({
  phase,
}: {
  phase: "thinking" | "thinking-long" | "typing";
}) {
  const isTyping = phase === "typing";
  const label =
    phase === "typing"
      ? "Digitando…"
      : phase === "thinking-long"
        ? "Pensando… tá demorando — tentando por outro caminho"
        : "Pensando…";
  return (
    <div className="flex items-center gap-2.5">
      <span className="flex items-center gap-2 py-2">
        <span className="text-sm font-medium text-muted-foreground">{label}</span>
        <span className="flex items-center gap-1" aria-hidden="true">
          {[0, 1, 2].map((dot) => (
            <span
              key={dot}
              className="h-1.5 w-1.5 animate-bounce rounded-full bg-primary"
              style={{ animationDelay: `${dot * (isTyping ? 0.12 : 0.25)}s` }}
            />
          ))}
        </span>
      </span>
    </div>
  );
}
