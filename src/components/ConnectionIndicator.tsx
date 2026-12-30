import { useActionConfirmation } from "@/hooks/useActionConfirmation";
import { useState, useEffect } from "react";
import { usePendingOfflineCount } from "@/hooks/usePendingOfflineCount";
import { useAuth } from "@/context/auth-context";
import { FontAwesomeIcon, iconCloudOff, iconRefreshCw } from "@/lib/icons";

export function ConnectionIndicator() {
  const [online, setOnline] = useState(navigator.onLine);
  const [recovering, setRecovering] = useState(false);
  const [recoveryMessage, setRecoveryMessage] = useState<string | null>(null);
  const { user } = useAuth();
  const { count: pendingCount, legacy, unreadable } = usePendingOfflineCount(user?.id);

  const { ask, dialog } = useActionConfirmation(user?.id, String(legacy));

  useEffect(() => {
    const handleOnline = () => setOnline(true);
    const handleOffline = () => setOnline(false);
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, []);

  if (online && pendingCount === 0 && !legacy && !unreadable && !recoveryMessage) return null;

  /**
   * Recuperação assistida (#245 fatia 5): só adota o que for comprovado
   * como desta conta no servidor, após a pessoa confirmar que esta é a
   * conta original do aparelho. O conteúdo antigo nunca é exibido e o
   * que não for comprovado continua preservado.
   */
  async function handleLegacyRecovery() {
    if (!user?.id || recovering) return;
    // Import dinâmico: o indicador não carrega o cliente Supabase à toa.
    const { adoptVerifiedLegacyActions, readLegacyRecoveryInventory, verifyLegacyReferences } =
      await import("@/lib/legacyOfflineRecovery");
    const inventory = readLegacyRecoveryInventory();
    if (inventory.unreadable || inventory.total === 0) {
      setRecoveryMessage("Os registros antigos estão ilegíveis e foram preservados. Procure o suporte sem limpar os dados.");
      return;
    }
    const confirmed = await ask({
      title: "Esta é a conta original?",
      description: "Há " + inventory.total + " registro(s) antigos sem conta identificada neste aparelho. " +
        "Continue só se foram criados nesta conta. Vamos conferir quais pertencem a ela e preservar os demais.",
      action: "Sim, conferir registros",
      kind: "recovery",
    });
    if (!confirmed) return;
    setRecovering(true);
    try {
      const verified = await verifyLegacyReferences(user.id, inventory.items);
      const result = await adoptVerifiedLegacyActions(user.id, verified, true);
      setRecoveryMessage(
        result.adopted > 0
          ? `${result.adopted} registro(s) comprovado(s) desta conta entraram na fila de sincronização.` +
            (result.preserved > 0 ? ` ${result.preserved} sem comprovação continuam preservados.` : "")
          : "Nenhum registro antigo pôde ser comprovado como desta conta. Todos continuam preservados, sem limpeza.",
      );
    } catch {
      setRecoveryMessage("Não foi possível conferir os registros antigos agora. Eles continuam preservados; tente de novo com conexão.");
    } finally {
      setRecovering(false);
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {dialog}
      {!online && (
        <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-warning/15 text-warning text-[10px] font-semibold">
          <FontAwesomeIcon icon={iconCloudOff} className="w-3.5 h-3.5" />
          <span>Offline</span>
          {pendingCount > 0 && (
            <span className="ml-0.5 bg-warning text-warning-foreground rounded-full w-4 h-4 flex items-center justify-center text-[8px] font-bold">
              {pendingCount}
            </span>
          )}
        </div>
      )}
      {online && pendingCount > 0 && (
        <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-primary/15 text-primary-text text-[10px] font-semibold">
          <FontAwesomeIcon icon={iconRefreshCw} className="w-3.5 h-3.5" />
          <span>Sincronização pendente ({pendingCount})</span>
        </div>
      )}
      {(legacy || unreadable) && (
        <output className="flex flex-wrap items-center gap-1.5 px-2.5 py-1 rounded-lg bg-warning/15 text-warning text-[10px] font-semibold">
          <FontAwesomeIcon icon={iconCloudOff} className="w-3.5 h-3.5" />
          {unreadable && <span>Fila offline ilegível. Não limpe os dados do aplicativo.</span>}
          {legacy && <span>Registros offline antigos preservados. Recuperação necessária. Não limpe os dados nem cadastre novamente os registros sem conferência.</span>}
          {legacy && online && user?.id && (
            <button
              type="button"
              onClick={handleLegacyRecovery}
              disabled={recovering}
              className="underline underline-offset-2 disabled:opacity-50"
            >
              {recovering ? "Conferindo…" : "Conferir recuperação"}
            </button>
          )}
        </output>
      )}
      {recoveryMessage && (
        <output className="flex flex-wrap items-center gap-1.5 px-2.5 py-1 rounded-lg bg-primary/15 text-primary-text text-[10px] font-semibold">
          <span>{recoveryMessage}</span>
        </output>
      )}
    </div>
  );
}
