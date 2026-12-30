import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "@/context/auth-context";
import { Skeleton } from "@/components/ui/skeleton";
import {
  FontAwesomeIcon,
  iconArrowLeft,
  iconClock3,
  iconHelpCircle,
  iconMessageCircle,
  iconRefreshCw,
} from "@/lib/icons";
import { cn } from "@/lib/utils";
import { listSupportTickets, type SupportTicketListItem } from "@/features/help/supportTicketService";
import {
  formatSupportTicketDate,
  getSupportTicketStatusLabel,
  getSupportTicketStatusTone,
} from "@/features/help/supportTicketPresentation";

export default function SupportTicketsPage() {
  const { user, loading: authLoading } = useAuth();
  const userId = authLoading ? undefined : user?.id;
  // Reinicia a lista antes de pintar a próxima conta, inclusive durante uma troca de sessão.
  return <TicketHistory key={userId ?? "signed-out"} userId={userId} authLoading={authLoading} />;
}

function TicketHistory({ userId, authLoading }: { userId?: string; authLoading: boolean }) {
  const navigate = useNavigate();
  const [tickets, setTickets] = useState<SupportTicketListItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const latestRequestIdRef = useRef(0);

  const loadTickets = useCallback(
    async (mode: "initial" | "refresh" = "initial") => {
      if (authLoading) return;

      const requestId = ++latestRequestIdRef.current;

      if (!userId) {
        setTickets([]);
        setIsLoading(false);
        setIsRefreshing(false);
        return;
      }

      setLoadFailed(false);
      if (mode === "refresh") setIsRefreshing(true);
      else setIsLoading(true);

      try {
        const result = await listSupportTickets(userId);
        if (requestId === latestRequestIdRef.current) {
          setTickets(result);
        }
      } catch {
        if (requestId === latestRequestIdRef.current) {
          setLoadFailed(true);
        }
      } finally {
        if (requestId === latestRequestIdRef.current) {
          setIsLoading(false);
          setIsRefreshing(false);
        }
      }
    },
    [authLoading, userId],
  );

  useEffect(() => {
    void loadTickets();
    return () => { latestRequestIdRef.current += 1; };
  }, [loadTickets]);

  const waiting = authLoading || isLoading;

  function handleRefresh() {
    void loadTickets(tickets.length ? "refresh" : "initial");
  }

  return (
    <div className="min-h-screen bg-background pb-44">
      <header className="px-4 pt-6 pb-3 space-y-4">
        <button
          type="button"
          onClick={() => navigate("/help")}
          className="inline-flex min-h-11 items-center gap-2 text-sm text-muted-foreground hover:text-foreground motion-safe:transition-colors"
        >
          <FontAwesomeIcon icon={iconArrowLeft} className="w-4 h-4" />
          Voltar para ajuda
        </button>

        <div className="space-y-1">
          <h1 className="text-2xl font-black tracking-tight">Minhas solicitações</h1>
          <p className="text-sm leading-relaxed text-muted-foreground">
            Veja o andamento dos seus pedidos de ajuda.
          </p>
        </div>
      </header>

      <main className="px-4 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2 px-1">
          <h2 className="text-xs font-semibold text-muted-foreground uppercase tracking-widest">
            Histórico
          </h2>
          <button
            type="button"
            onClick={handleRefresh}
            disabled={isRefreshing || waiting || !userId}
            aria-busy={isRefreshing}
            className="inline-flex min-h-11 items-center gap-2 rounded-full border border-border bg-card px-4 py-2 text-sm font-bold text-primary-text disabled:opacity-60"
          >
            <FontAwesomeIcon icon={iconRefreshCw} className={cn("w-3 h-3", isRefreshing && "motion-safe:animate-spin")} />
            {isRefreshing ? "Atualizando…" : "Atualizar"}
          </button>
        </div>

        {loadFailed && !waiting && (
          <div role="alert" className="rounded-2xl border border-border bg-muted/30 p-4 text-sm">
            <p className="font-semibold">
              {tickets.length ? "Mostrando a última consulta desta conta." : "Não foi possível consultar o histórico."}
            </p>
            <p className="mt-1 text-muted-foreground">Confira a conexão e toque em Atualizar.</p>
          </div>
        )}

        {waiting && <TicketListLoading />}
        {!waiting && !loadFailed && tickets.length === 0 && (
          <section className="rounded-2xl border border-dashed border-border bg-muted/30 p-5 text-center">
            <div className="mx-auto w-12 h-12 rounded-2xl bg-primary/10 flex items-center justify-center mb-3">
              <FontAwesomeIcon icon={iconHelpCircle} className="w-5 h-5 text-primary-text" />
            </div>
            <h2 className="font-bold text-sm">Nenhuma solicitação ainda</h2>
            <p className="text-xs text-muted-foreground mt-1 leading-relaxed">
              Quando você abrir uma solicitação, ela vai aparecer aqui.
            </p>
          </section>
        )}
        {!waiting && tickets.length > 0 && (
          <section aria-busy={isRefreshing} className="space-y-3 motion-safe:animate-in motion-safe:fade-in motion-safe:duration-150">
            {tickets.map((ticket) => (
              <TicketCard key={ticket.id} ticket={ticket} />
            ))}
          </section>
        )}
      </main>
    </div>
  );
}

function TicketListLoading() {
  return (
    <section role="status" className="space-y-3 text-sm text-muted-foreground">
      <p>Carregando suas solicitações...</p>
      <div aria-hidden="true" className="space-y-3">
        {[0, 1].map(index => (
          <div key={index} className="flex gap-3 rounded-2xl border border-border bg-card p-4">
            <Skeleton className="h-10 w-10 shrink-0 rounded-2xl motion-reduce:animate-none" />
            <div className="flex-1 space-y-3">
              <Skeleton className="h-4 w-1/2 motion-reduce:animate-none" />
              <Skeleton className="h-4 w-full motion-reduce:animate-none" />
              <Skeleton className="h-3 w-2/3 motion-reduce:animate-none" />
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

function TicketCard({ ticket }: { ticket: SupportTicketListItem }) {
  const statusLabel = getSupportTicketStatusLabel(ticket.status);
  const statusTone = getSupportTicketStatusTone(ticket.status);

  return (
    <article className="rounded-2xl border border-border bg-card p-4 shadow-sm">
      <div className="flex items-start gap-3">
        <div className="w-10 h-10 rounded-2xl bg-primary/10 flex items-center justify-center shrink-0">
          <FontAwesomeIcon icon={iconMessageCircle} className="w-4 h-4 text-primary-text" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-xs font-black text-primary-text">{ticket.ticket_number}</span>
            <span className={cn("rounded-full border px-2 py-0.5 text-[10px] font-bold", statusTone)}>
              {statusLabel}
            </span>
          </div>
          <h3 className="mt-1 break-words text-base font-bold">{ticket.title}</h3>
          <p className="mt-1 break-words text-sm leading-relaxed text-muted-foreground">{ticket.message}</p>
          <div className="flex items-center gap-2 text-[11px] text-muted-foreground mt-3">
            <FontAwesomeIcon icon={iconClock3} className="w-3 h-3" />
            {formatSupportTicketDate(ticket.created_at)}
          </div>
        </div>
      </div>
    </article>
  );
}
