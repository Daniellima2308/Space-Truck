import { createContext, useContext } from "react";

// Contexto da barra interna de abas do Space PX, compartilhado entre o
// layout (que renderiza a barra) e a aba Comunidades (que a oculta dentro
// da conversa de uma comunidade, para preservar a correção B3).
export const SpacePXTabBarContext = createContext<{
  setTabBarVisible: (visible: boolean) => void;
} | null>(null);

// Fora do layout, não faz nada — a página continua testável sozinha.
export function useSpacePXTabBar() {
  const ctx = useContext(SpacePXTabBarContext);
  return (
    ctx ?? {
      setTabBarVisible: (_visible: boolean) => {},
    }
  );
}
