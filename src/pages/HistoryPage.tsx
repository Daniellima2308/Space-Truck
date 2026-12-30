import { useActionConfirmation } from "@/hooks/useActionConfirmation";
import { useMemo } from "react";
import { useApp } from "@/context/app-context";
import { TripHistoryList } from "@/components/TripHistoryList";
import { FontAwesomeIcon, iconTrash2 } from "@/lib/icons";

const HistoryPage = () => {
  const { data, clearHistory } = useApp();
  const finishedTrips = useMemo(() => data.trips.filter((t) => t.status === "finished"), [data.trips]);

  const { ask, dialog } = useActionConfirmation(finishedTrips.map(t => t.id).sort().join(","));

  return (
    <div className="min-h-screen bg-background pb-44">
      {dialog}
      <header className="px-4 pt-6 pb-4">
        <div className="flex items-center justify-between">
          <h1 className="text-xl font-bold">Histórico</h1>
          {finishedTrips.length > 0 && (
            <button
              onClick={async () => {
                if (await ask({
                  title: "Limpar o histórico?",
                  description: "Todas as viagens finalizadas serão apagadas do histórico. Essa ação não pode ser desfeita.",
                  action: "Apagar histórico",
                })) await clearHistory();
              }}
              className="flex items-center gap-1 text-xs text-expense hover:text-expense/80 transition-colors"
            >
              <FontAwesomeIcon icon={iconTrash2} className="w-3.5 h-3.5" /> Limpar
            </button>
          )}
        </div>
      </header>
      <div className="px-4">
        <TripHistoryList trips={finishedTrips} />
      </div>
    </div>
  );
};

export default HistoryPage;
