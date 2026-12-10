import { ConnectionIndicator } from "@/components/ConnectionIndicator";
import { iconAlertTriangle } from "@/lib/icons";
import SpacePXEmptyState from "./SpacePXEmptyState";

// 16.2 — Tela Avisos (mapa e lista): chega na próxima fase. Os avisos em
// tempo real da rota ainda não existem; estado vazio honesto.
const SpacePXNoticesPage = () => {
  return (
    <div className="min-h-screen bg-background pb-24">
      <header className="px-4 pt-6 pb-4">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-xl font-bold">Space PX</h1>
            <p className="text-xs text-muted-foreground">Avisos da sua rota</p>
          </div>
          <ConnectionIndicator />
        </div>
      </header>

      <SpacePXEmptyState
        icon={iconAlertTriangle}
        title="Os avisos ainda estão em construção"
        description="Em construção — chega na próxima fase."
        next="Aqui você vai ver polícia, fila, buraco e assalto na sua rota, no mapa e na lista, e vai poder avisar em poucos toques."
      />
    </div>
  );
};

export default SpacePXNoticesPage;
