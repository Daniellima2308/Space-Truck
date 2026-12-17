// Bino — bolha de mensagem com o markdown dele desenhado.
//
// O texto vem da função `bino` e pode trazer **negrito**, *itálico*,
// `código` e listas. Aqui nada vira HTML: cada trecho vira um elemento
// React com a formatação dele, então asterisco e caminho de tela nunca
// aparecem crus na conversa.
//
// Termo do PX e da estrada (QAP, QTH, posi, tubarão…) aparece em
// azul clicável: quem não conhece toca e vê o significado num
// cartãozinho embaixo da mensagem, sem sair da conversa. Quem já
// conhece ignora e segue lendo — o azul é convite, não interrupção.
//
// Quando `animate` é verdadeiro, a resposta aparece letra por letra,
// como se o Bino estivesse digitando — é a fase "Digitando…" do
// indicador. Só a resposta que acabou de chegar anima; o histórico
// antigo aparece inteiro de uma vez.

import { Fragment, useEffect, useRef, useState } from "react";
import { parseBinoMarkdown, type BinoInlineSegment } from "@/lib/binoMarkdown";
import {
  separarTermosPx,
  type BinoGlossarioTermo,
} from "@/lib/binoGlossarioPx";

function TextoComGlossario({
  text,
  onTermo,
  termoAberto,
}: {
  text: string;
  onTermo: (termo: BinoGlossarioTermo) => void;
  termoAberto: BinoGlossarioTermo | null;
}) {
  return (
    <>
      {separarTermosPx(text).map((parte, index) =>
        parte.glossario ? (
          <button
            key={index}
            type="button"
            onClick={() => onTermo(parte.glossario as BinoGlossarioTermo)}
            aria-label={`${parte.texto}: ver significado`}
            aria-expanded={termoAberto?.termo === parte.glossario.termo}
            className="-mx-0.5 rounded-md px-0.5 py-1 font-semibold text-sky-700 underline decoration-sky-400/70 decoration-dotted underline-offset-4 transition-colors hover:bg-sky-500/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 active:bg-sky-500/20 dark:text-sky-300 dark:decoration-sky-300/60"
          >
            {parte.texto}
          </button>
        ) : (
          <Fragment key={index}>{parte.texto}</Fragment>
        ),
      )}
    </>
  );
}

function Inline({
  segments,
  onTermo,
  termoAberto,
}: {
  segments: BinoInlineSegment[];
  onTermo: (termo: BinoGlossarioTermo) => void;
  termoAberto: BinoGlossarioTermo | null;
}) {
  return (
    <>
      {segments.map((segment, index) => {
        if (segment.code) {
          return (
            <code
              key={index}
              className="rounded-md bg-black/15 px-1 py-0.5 font-mono text-[13px]"
            >
              {segment.text}
            </code>
          );
        }
        if (segment.bold) {
          return (
            <strong key={index} className="font-black">
              <TextoComGlossario text={segment.text} onTermo={onTermo} termoAberto={termoAberto} />
            </strong>
          );
        }
        if (segment.italic) {
          return (
            <em key={index}>
              <TextoComGlossario text={segment.text} onTermo={onTermo} termoAberto={termoAberto} />
            </em>
          );
        }
        return (
          <span key={index}>
            <TextoComGlossario text={segment.text} onTermo={onTermo} termoAberto={termoAberto} />
          </span>
        );
      })}
    </>
  );
}

export function BinoMessage({
  text,
  animate = false,
  onTypingDone,
  fecharGlossarioSinal = 0,
}: {
  text: string;
  animate?: boolean;
  onTypingDone?: () => void;
  // Quando muda (gravar/enviar), o cartãozinho do glossário fecha:
  // significado aberto não fica pendurado sobre a conversa nova.
  fecharGlossarioSinal?: number;
}) {
  // Quanto da resposta já foi digitado. O tamanho mostrado é derivado
  // na renderização: enquanto anima, é o quanto já foi digitado; quando
  // a fase vira para pronta, é o texto cheio — sem setState síncrono
  // dentro do efeito (que a Codacy aponta como performance) nem durante
  // a renderização. O texto de uma mensagem nunca muda depois de criada,
  // e a fase só vai de digitando para pronta, então nada aqui precisa
  // ser zerado depois da montagem.
  const [typedLength, setTypedLength] = useState(0);
  // O termo aberto guarda o sinal de quando abriu: se o sinal muda
  // (gravar/enviar), o cartãozinho some na renderização, sem efeito.
  const [termoAbertoEstado, setTermoAbertoEstado] = useState<{
    termo: BinoGlossarioTermo;
    sinal: number;
  } | null>(null);
  const termoAberto =
    termoAbertoEstado && termoAbertoEstado.sinal === fecharGlossarioSinal
      ? termoAbertoEstado.termo
      : null;
  const setTermoAberto = (termo: BinoGlossarioTermo | null) =>
    setTermoAbertoEstado(termo ? { termo, sinal: fecharGlossarioSinal } : null);
  const doneRef = useRef(false);
  const visibleLength = animate ? typedLength : text.length;

  useEffect(() => {
    if (!animate) return;
    // Revela em pedaços para qualquer resposta terminar em menos de 1s,
    // sem travar a tela: o intervalo só mexe no texto visível.
    const step = Math.max(4, Math.ceil(text.length / 25));
    const timer = window.setInterval(() => {
      setTypedLength((current) => {
        const next = Math.min(text.length, current + step);
        if (next >= text.length) {
          window.clearInterval(timer);
          if (!doneRef.current) {
            doneRef.current = true;
            window.setTimeout(() => onTypingDone?.(), 0);
          }
        }
        return next;
      });
    }, 10);
    return () => window.clearInterval(timer);
  }, [animate, text, onTypingDone]);

  const alternarTermo = (termo: BinoGlossarioTermo) =>
    setTermoAberto(termoAberto?.termo === termo.termo ? null : termo);

  const blocks = parseBinoMarkdown(text.slice(0, visibleLength));
  return (
    <div className="space-y-2 whitespace-pre-wrap break-words">
      {blocks.map((block, index) => {
        if (block.type === "list") {
          const ListTag = block.ordered ? "ol" : "ul";
          return (
            <ListTag
              key={index}
              className={
                block.ordered
                  ? "list-decimal space-y-1 pl-5"
                  : "list-disc space-y-1 pl-5"
              }
            >
              {block.items.map((item, itemIndex) => (
                <li key={itemIndex}>
                  <Inline segments={item} onTermo={alternarTermo} termoAberto={termoAberto} />
                </li>
              ))}
            </ListTag>
          );
        }
        return (
          <p key={index}>
            <Inline segments={block.segments} onTermo={alternarTermo} termoAberto={termoAberto} />
          </p>
        );
      })}
      {termoAberto && (
        <div
          role="note"
          aria-live="polite"
          aria-label={`Significado de ${termoAberto.termo}`}
          className="flex items-start gap-2 rounded-2xl border border-sky-500/30 bg-sky-500/10 px-3 py-2 text-[13px] leading-snug"
        >
          <p className="min-w-0 flex-1">
            <strong className="font-black text-sky-700 dark:text-sky-300">
              {termoAberto.termo}
            </strong>{" "}
            — {termoAberto.significado}
          </p>
          <button
            type="button"
            onClick={() => setTermoAberto(null)}
            aria-label="Fechar significado"
            className="-my-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-base leading-none opacity-70 transition-opacity hover:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
          >
            ×
          </button>
        </div>
      )}
    </div>
  );
}
