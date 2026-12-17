import { useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  apagarSimulacaoPonte,
  lerSimulacaoPonte,
  type SimulacaoPonte,
} from "@/lib/simulacaoPonte";
import { appPath } from "@/lib/routes";

const brl = (valor: number) =>
  valor.toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
    maximumFractionDigits: 0,
  });

// Oferta da ponte da simulação: aparece no primeiro acesso aprovado
// de quem ajustou os números na home e marcou levar pra conta.
// Confirmar apaga a chave e abre a criação de viagem; descartar só
// apaga. Nada é criado sozinho.
export function SimulacaoPonteCard() {
  const navigate = useNavigate();
  const [ponte, setPonte] = useState<SimulacaoPonte | null>(() => lerSimulacaoPonte());

  if (!ponte) return null;

  const fechar = () => {
    apagarSimulacaoPonte();
    setPonte(null);
  };

  return (
    <section
      aria-label="Números da tua simulação"
      className="mx-4 mt-4 rounded-2xl border border-border bg-card p-4 shadow-sm"
    >
      <h2 className="text-base font-bold text-foreground">
        Tu trouxe os números da simulação
      </h2>
      <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
        Carga de {brl(ponte.carga)}, diesel de {brl(ponte.diesel)}, pedágio de{" "}
        {brl(ponte.pedagio)}, comissão de {String(ponte.comissaoPct).replace(".", ",")}%,
        despesas de {brl(ponte.despesas)} em {ponte.km.toLocaleString("pt-BR")} km.
        Quer criar a viagem já com esses números na mão pra conferir?
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => {
            fechar();
            void navigate(appPath("/new-trip"));
          }}
          className="min-h-11 rounded-xl bg-primary px-4 text-sm font-bold text-primary-foreground"
        >
          Criar viagem com esses números
        </button>
        <button
          type="button"
          onClick={fechar}
          className="min-h-11 rounded-xl border border-border px-4 text-sm font-semibold text-foreground"
        >
          Descartar
        </button>
      </div>
    </section>
  );
}
