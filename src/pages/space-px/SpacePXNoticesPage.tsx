import { useCallback, useEffect, useRef, useState } from "react";
import { SpacePXLoading } from "./SpacePXLoading";
import { useAuth } from "@/context/auth-context";
import { ConnectionIndicator } from "@/components/ConnectionIndicator";
import { toast } from "@/hooks/use-toast";
import {
  ALERT_TYPES,
  alertTypeLabel,
  createAlert,
  deleteOwnAlert,
  fetchActiveAlerts,
  setAlertVerdict,
  validateAlertInput,
  type RoadAlert,
} from "@/lib/space-px/alerts-data";
import { createCommunityRequestId } from "@/lib/space-px/communities";
import { timeAgoLabel } from "@/lib/space-px/posts";
import type { SpacePxAlertType, SpacePxAlertVerdict } from "@/lib/space-px/types";
import { FontAwesomeIcon, iconAlertTriangle, iconTrash } from "@/lib/icons";
import SpacePXEmptyState from "./SpacePXEmptyState";

/**
 * Aba Avisos do Space PX — Fase 5 (issue #273, cap. 6 e 16.2).
 * Avisar em poucos toques (tipo + onde), lista dos avisos vivos e
 * confirmação da galera: "Ainda tá lá" renova o relógio, 2 "Já saiu"
 * encerram (no banco). Expiração sem confirmação: polícia 2h,
 * fila 1h, buraco 12h, assalto 6h. Mapa entra quando houver
 * localização no aviso; hoje o local é texto, como se fala no PX.
 */
const primaryButtonClass = "bg-lime-400 text-black";

function alertPlace(alert: RoadAlert): string {
  return [alert.route, alert.city, alert.location_label].filter(Boolean).join(" · ");
}

const SpacePXNoticesPage = () => {
  const { user } = useAuth();
  const userId = user?.id ?? null;
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [alerts, setAlerts] = useState<RoadAlert[]>([]);
  const [type, setType] = useState<SpacePxAlertType>("policia");
  const [route, setRoute] = useState("");
  const [city, setCity] = useState("");
  const [label, setLabel] = useState("");
  const [posting, setPosting] = useState(false);
  const postingRef = useRef(false);
  const pendingRef = useRef<{ id: string; fingerprint: string } | null>(null);
  const [busyIds, setBusyIds] = useState<Set<string>>(new Set());
  const loadSeqRef = useRef(0);
  const activeUserRef = useRef(userId);

  useEffect(() => {
    activeUserRef.current = userId;
    setAlerts([]);
    pendingRef.current = null;
  }, [userId]);

  const load = useCallback(async () => {
    if (!userId) return;
    const seq = ++loadSeqRef.current;
    setLoading(true);
    setLoadError(false);
    try {
      const loaded = await fetchActiveAlerts(userId);
      if (activeUserRef.current !== userId || loadSeqRef.current !== seq) return;
      setAlerts(loaded);
    } catch {
      if (activeUserRef.current === userId && loadSeqRef.current === seq) setLoadError(true);
    } finally {
      if (activeUserRef.current === userId && loadSeqRef.current === seq) setLoading(false);
    }
  }, [userId]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleCreate = async () => {
    if (!userId || postingRef.current) return;
    const input = { type, route, city, locationLabel: label };
    const invalid = validateAlertInput(input);
    if (invalid) {
      toast({ title: invalid });
      return;
    }
    postingRef.current = true;
    setPosting(true);
    const fingerprint = `${type}|${route.trim()}|${city.trim()}|${label.trim()}`;
    if (pendingRef.current?.fingerprint !== fingerprint) {
      pendingRef.current = { id: createCommunityRequestId(), fingerprint };
    }
    try {
      await createAlert(userId, input, pendingRef.current.id);
      pendingRef.current = null;
      setRoute("");
      setCity("");
      setLabel("");
      toast({ title: "Aviso publicado. A galera confirma aí." });
      await load();
    } catch {
      toast({
        title: "Não consegui publicar o aviso agora.",
        description: "Confere o sinal e tenta de novo — o que tu escreveu continua aqui.",
      });
    } finally {
      postingRef.current = false;
      setPosting(false);
    }
  };

  const withBusy = async (alert: RoadAlert, action: () => Promise<void>) => {
    if (!userId || busyIds.has(alert.id)) return;
    setBusyIds((cur) => new Set(cur).add(alert.id));
    try {
      await action();
    } finally {
      setBusyIds((cur) => {
        const next = new Set(cur);
        next.delete(alert.id);
        return next;
      });
    }
  };

  const handleVerdict = (alert: RoadAlert, verdict: SpacePxAlertVerdict) =>
    withBusy(alert, async () => {
      try {
        await setAlertVerdict(userId as string, alert.id, verdict, alert.myVerdict);
        await load();
      } catch {
        toast({ title: "Não consegui registrar tua confirmação. Tenta de novo." });
      }
    });

  const handleDelete = (alert: RoadAlert) =>
    withBusy(alert, async () => {
      try {
        await deleteOwnAlert(userId as string, alert.id);
        setAlerts((current) => current.filter((item) => item.id !== alert.id));
        toast({ title: "Aviso apagado." });
      } catch {
        toast({ title: "Não consegui apagar agora. Tenta de novo." });
      }
    });

  return (
    <div className="min-h-screen bg-background pb-44">
      <header className="px-4 pt-6 pb-4">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-xl font-bold">Space PX</h1>
            <p className="text-xs text-muted-foreground">Avisos da estrada, confirmados pela galera</p>
          </div>
          <ConnectionIndicator />
        </div>
      </header>

      <section aria-label="Informar um aviso" className="mx-4 rounded-2xl border border-border bg-card p-4">
        <p className="text-sm font-bold">Viu alguma coisa na estrada?</p>
        <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="Tipo do aviso">
          {ALERT_TYPES.map((item) => (
            <button
              key={item.type}
              type="button"
              aria-pressed={type === item.type}
              onClick={() => setType(item.type)}
              className={`min-h-11 rounded-full border px-4 text-sm font-bold ${
                type === item.type
                  ? `${primaryButtonClass} border-transparent`
                  : "border-border bg-background text-muted-foreground"
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
        <div className="mt-3 grid grid-cols-2 gap-2">
          <label className="sr-only" htmlFor="space-px-alert-route">Rodovia</label>
          <input
            id="space-px-alert-route"
            value={route}
            onChange={(event) => setRoute(event.target.value)}
            placeholder="Rodovia (BR-101)"
            className="min-h-11 rounded-xl border border-border bg-background px-3 text-base"
          />
          <label className="sr-only" htmlFor="space-px-alert-city">Cidade</label>
          <input
            id="space-px-alert-city"
            value={city}
            onChange={(event) => setCity(event.target.value)}
            placeholder="Cidade"
            className="min-h-11 rounded-xl border border-border bg-background px-3 text-base"
          />
        </div>
        <label className="sr-only" htmlFor="space-px-alert-label">Ponto de referência</label>
        <input
          id="space-px-alert-label"
          value={label}
          onChange={(event) => setLabel(event.target.value)}
          placeholder="Referência (km 120, posto, ponte…)"
          className="mt-2 min-h-11 w-full rounded-xl border border-border bg-background px-3 text-base"
        />
        <button
          type="button"
          onClick={() => void handleCreate()}
          disabled={posting}
          className={`mt-3 min-h-12 w-full rounded-xl text-base font-bold disabled:opacity-60 ${primaryButtonClass}`}
        >
          {posting ? "Publicando…" : "Avisar a galera"}
        </button>
      </section>

      {loading ? (
        <SpacePXLoading list="notices" />
      ) : loadError ? (
        <div className="px-4 py-10 text-center">
          <p className="text-sm text-muted-foreground">
            Não consegui carregar os avisos agora. Confere o sinal e tenta de novo.
          </p>
          <button
            type="button"
            onClick={() => void load()}
            className={`mt-4 min-h-11 rounded-xl px-5 font-bold ${primaryButtonClass}`}
          >
            Tentar de novo
          </button>
        </div>
      ) : alerts.length === 0 ? (
        <SpacePXEmptyState
          icon={iconAlertTriangle}
          title="Nenhum aviso vivo agora"
          description="Estrada limpa por aqui, ou ninguém avisou ainda. Viu polícia, fila, buraco ou perigo? Avisa aí em cima."
          next="Aviso sem confirmação expira sozinho: polícia 2h, fila 1h, buraco 12h, assalto 6h."
        />
      ) : (
        <ul className="mx-4 mt-4 space-y-3 motion-safe:animate-in motion-safe:fade-in motion-safe:duration-150">
          {alerts.map((alert) => (
            <li key={alert.id} className="rounded-2xl border border-border bg-card p-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="font-bold">{alertTypeLabel(alert.type)}</p>
                  <p className="text-sm">{alertPlace(alert)}</p>
                  <p className="text-xs text-muted-foreground">
                    {alert.authorName} · {timeAgoLabel(alert.created_at)}
                  </p>
                </div>
                {alert.author_id === userId && (
                  <button
                    type="button"
                    aria-label="Apagar meu aviso"
                    disabled={busyIds.has(alert.id)}
                    onClick={() => void handleDelete(alert)}
                    className="min-h-11 min-w-11 rounded-xl text-muted-foreground"
                  >
                    <FontAwesomeIcon icon={iconTrash} className="h-4 w-4" />
                  </button>
                )}
              </div>
              <div className="mt-3 flex flex-wrap gap-2">
                <button
                  type="button"
                  aria-pressed={alert.myVerdict === "ainda_la"}
                  disabled={busyIds.has(alert.id)}
                  onClick={() => void handleVerdict(alert, "ainda_la")}
                  className={`min-h-11 rounded-full border px-4 text-sm font-bold ${
                    alert.myVerdict === "ainda_la"
                      ? `${primaryButtonClass} border-transparent`
                      : "border-border bg-background"
                  }`}
                >
                  Ainda tá lá · {alert.stillThereCount}
                </button>
                <button
                  type="button"
                  aria-pressed={alert.myVerdict === "ja_saiu"}
                  disabled={busyIds.has(alert.id)}
                  onClick={() => void handleVerdict(alert, "ja_saiu")}
                  className={`min-h-11 rounded-full border px-4 text-sm font-bold ${
                    alert.myVerdict === "ja_saiu"
                      ? `${primaryButtonClass} border-transparent`
                      : "border-border bg-background"
                  }`}
                >
                  Já saiu · {alert.goneCount}
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};

export default SpacePXNoticesPage;
