import { ConnectionIndicator } from "@/components/ConnectionIndicator";
import { iconDollarSign } from "@/lib/icons";
import SpacePXEmptyState from "./SpacePXEmptyState";

// 16.7 — Tela Mercado: chega na próxima fase. Anúncios de veículos e
// produtos e o mural de frete ainda não existem; estado vazio honesto.
const SpacePXMarketPage = () => {
  return (
    <div className="min-h-screen bg-background pb-24">
      <header className="px-4 pt-6 pb-4">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-xl font-bold">Space PX</h1>
            <p className="text-xs text-muted-foreground">Veículos, produtos e frete</p>
          </div>
          <ConnectionIndicator />
        </div>
      </header>

      <SpacePXEmptyState
        icon={iconDollarSign}
        title="O Mercado ainda está em construção"
        description="Em construção — chega na próxima fase."
        next="Aqui você vai ver anúncios de veículos e produtos e o mural de frete, com busca por cidade, rota e preço."
      />
    </div>
  );
};

export default SpacePXMarketPage;
