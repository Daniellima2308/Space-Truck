// Bino — bolha de mensagem com o markdown dele desenhado.
//
// O texto vem da função `bino` e pode trazer **negrito**, *itálico*,
// `código` e listas. Aqui nada vira HTML: cada trecho vira um elemento
// React com a formatação dele, então asterisco e caminho de tela nunca
// aparecem crus na conversa.
//
// Quando `animate` é verdadeiro, a resposta aparece letra por letra,
// como se o Bino estivesse digitando — é a fase "Digitando…" do
// indicador. Só a resposta que acabou de chegar anima; o histórico
// antigo aparece inteiro de uma vez.

import { useEffect, useRef, useState } from "react";
import { parseBinoMarkdown, type BinoInlineSegment } from "@/lib/binoMarkdown";

function Inline({ segments }: { segments: BinoInlineSegment[] }) {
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
              {segment.text}
            </strong>
          );
        }
        if (segment.italic) {
          return <em key={index}>{segment.text}</em>;
        }
        return <span key={index}>{segment.text}</span>;
      })}
    </>
  );
}

export function BinoMessage({
  text,
  animate = false,
  onTypingDone,
}: {
  text: string;
  animate?: boolean;
  onTypingDone?: () => void;
}) {
  const [visibleLength, setVisibleLength] = useState(animate ? 0 : text.length);
  const doneRef = useRef(false);
  // Texto ou animação mudou: recomeça do zero (ajuste de estado durante
  // a renderização, padrão do React para "prop mudou" — sem setState
  // síncrono dentro do useEffect, que a Codacy aponta como performance).
  const [prevText, setPrevText] = useState(text);
  const [prevAnimate, setPrevAnimate] = useState(animate);
  if (prevText !== text || prevAnimate !== animate) {
    setPrevText(text);
    setPrevAnimate(animate);
    setVisibleLength(animate ? 0 : text.length);
    doneRef.current = false;
  }

  useEffect(() => {
    if (!animate) return;
    // Revela em pedaços para qualquer resposta terminar em menos de 1s,
    // sem travar a tela: o intervalo só mexe no texto visível.
    const step = Math.max(4, Math.ceil(text.length / 25));
    const timer = window.setInterval(() => {
      setVisibleLength((current) => {
        const next = Math.min(text.length, current + step);
        if (next >= text.length && !doneRef.current) {
          doneRef.current = true;
          window.clearInterval(timer);
          window.setTimeout(() => onTypingDone?.(), 0);
        }
        return next;
      });
    }, 10);
    return () => window.clearInterval(timer);
  }, [animate, text, onTypingDone]);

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
                  <Inline segments={item} />
                </li>
              ))}
            </ListTag>
          );
        }
        return (
          <p key={index}>
            <Inline segments={block.segments} />
          </p>
        );
      })}
    </div>
  );
}
