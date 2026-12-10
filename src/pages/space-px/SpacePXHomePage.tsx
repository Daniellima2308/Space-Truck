import { ConnectionIndicator } from "@/components/ConnectionIndicator";
import { iconHome } from "@/lib/icons";
import SpacePXEmptyState from "./SpacePXEmptyState";

// 16.1 — Tela Início (feed): chega na próxima fase. O feed por rota e
// região e as comunidades seguidas ainda não existem; estado vazio honesto.
const SpacePXHomePage = () => {
  return (
    <div className="min-h-screen bg-background pb-24">
      <header className="px-4 pt-6 pb-4">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-xl font-bold">Space PX</h1>
            <p className="text-xs text-muted-foreground">Feed da sua rota</p>
          </div>
          <ConnectionIndicator />
        </div>
      </header>

      <SpacePXEmptyState
        icon={iconHome}
        title="O feed ainda está em construção"
        description="Em construção — chega na próxima fase."
        next="Aqui você vai ver os avisos urgentes da sua rota e os posts das comunidades que você segue, do mais novo para o mais velho."
      />
    </div>
  );
};

export default SpacePXHomePage;
