import { ConnectionIndicator } from "@/components/ConnectionIndicator";
import { iconUser } from "@/lib/icons";
import SpacePXEmptyState from "./SpacePXEmptyState";

// 16.10 — Tela Perfil: chega na próxima fase. O perfil do Space PX, com
// salvos, seguidos e configurações, ainda não existe; estado vazio honesto.
const SpacePXProfilePage = () => {
  return (
    <div className="min-h-screen bg-background pb-24">
      <header className="px-4 pt-6 pb-4">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-xl font-bold">Space PX</h1>
            <p className="text-xs text-muted-foreground">Seu perfil no Space PX</p>
          </div>
          <ConnectionIndicator />
        </div>
      </header>

      <SpacePXEmptyState
        icon={iconUser}
        title="O perfil ainda está em construção"
        description="Em construção — chega na próxima fase."
        next="Aqui vão ficar sua foto, seu caminhão e sua rota, seus salvos, quem você segue e as configurações do Space PX."
      />
    </div>
  );
};

export default SpacePXProfilePage;
