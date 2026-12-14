import { useMemo, useState } from "react";
import { NavLink, Outlet } from "react-router-dom";
import { cn } from "@/lib/utils";
import { appPath } from "@/lib/routes";
import { SpacePXTabBarContext } from "./space-px-tab-bar";
import type { IconDefinition } from "@/lib/icons";
import {
  FontAwesomeIcon,
  iconAlertTriangle,
  iconDollarSign,
  iconHome,
  iconUser,
  iconUsers,
} from "@/lib/icons";

// Navegação interna do Space PX (cap. 15 da especificação): cinco abas
// grandes, pensadas para uso com uma mão só. A barra é INTERNA à área do
// PX — o BottomNav global não é tocado e continua visível abaixo dela.
// A barra fica presa 64px acima do rodapé da viewport (sticky bottom-16),
// exatamente sobre o BottomNav global (64px), sem sobrepor nada: como ela
// está no fluxo da página, o conteúdo rola por baixo dela e fica todo
// acessível no fim da rolagem.
const SPACE_PX_TABS: {
  path: string;
  label: string;
  icon: IconDefinition;
  id: string;
  end?: boolean;
}[] = [
  { path: appPath("/px"), label: "Início", icon: iconHome, id: "space-px-nav-home", end: true },
  { path: appPath("/px/avisos"), label: "Avisos", icon: iconAlertTriangle, id: "space-px-nav-notices" },
  { path: appPath("/px/comunidades"), label: "Comunidades", icon: iconUsers, id: "space-px-nav-communities" },
  { path: appPath("/px/mercado"), label: "Mercado", icon: iconDollarSign, id: "space-px-nav-market" },
  { path: appPath("/px/perfil"), label: "Perfil", icon: iconUser, id: "space-px-nav-profile" },
];

const SpacePXLayout = () => {
  const [tabBarVisible, setTabBarVisible] = useState(true);
  const contextValue = useMemo(() => ({ setTabBarVisible }), []);

  return (
    <SpacePXTabBarContext.Provider value={contextValue}>
      <div className="min-h-screen bg-background flex flex-col">
        <div className="flex-1 min-w-0">
          <Outlet />
        </div>
        {tabBarVisible && (
          <nav
            aria-label="Navegação do Space PX"
            className="sticky bottom-16 z-30 border-t border-border"
            style={{ background: "hsl(var(--card) / 0.97)", backdropFilter: "blur(20px)" }}
          >
            <div className="flex items-stretch justify-around h-[68px] max-w-lg mx-auto">
              {SPACE_PX_TABS.map((tab) => (
                <NavLink
                  key={tab.path}
                  id={tab.id}
                  to={tab.path}
                  end={tab.end}
                  className={({ isActive }) =>
                    cn(
                      "flex flex-col items-center justify-center gap-0.5 flex-1 px-1 py-2 transition-colors relative",
                      isActive
                        ? "text-primary-text"
                        : "text-muted-foreground hover:text-foreground",
                    )
                  }
                >
                  {({ isActive }) => (
                    <>
                      {isActive && (
                        <span className="absolute top-0 left-1/2 -translate-x-1/2 w-8 h-0.5 rounded-full bg-primary" />
                      )}
                      <FontAwesomeIcon
                        icon={tab.icon}
                        className={cn(
                          "w-[22px] h-[22px]",
                          isActive && "drop-shadow-[0_0_6px_hsl(var(--primary)/0.45)]",
                        )}
                      />
                      <span
                        className={cn(
                          "text-[11px] font-semibold leading-tight",
                          isActive ? "text-primary-text" : "",
                        )}
                      >
                        {tab.label}
                      </span>
                    </>
                  )}
                </NavLink>
              ))}
            </div>
          </nav>
        )}
      </div>
    </SpacePXTabBarContext.Provider>
  );
};

export default SpacePXLayout;
