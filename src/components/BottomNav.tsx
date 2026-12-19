import { useLocation, useNavigate } from "react-router-dom";
import { cn } from "@/lib/utils";
import { appPath } from "@/lib/routes";
import type { IconDefinition } from "@/lib/icons";
import { FontAwesomeIcon, iconHome, iconOperacao, iconWrench, iconHistory, iconMoreHorizontal } from "@/lib/icons";

const NAV_ITEMS: { path: string; label: string; icon: IconDefinition; id: string }[] = [
  { path: appPath(), label: "Início", icon: iconHome, id: "nav-home" },
  { path: appPath("/operation"), label: "Operação", icon: iconOperacao, id: "nav-operation" },
  { path: appPath("/tools"), label: "Ferramentas", icon: iconWrench, id: "nav-tools" },
  { path: appPath("/history"), label: "Histórico", icon: iconHistory, id: "nav-history" },
  { path: appPath("/more"), label: "Mais", icon: iconMoreHorizontal, id: "nav-more" },
];

export function BottomNav() {
  const location = useLocation();
  const navigate = useNavigate();

  const hiddenPaths = [appPath("/new-trip"), appPath("/trip/")];
  const shouldHide = hiddenPaths.some((p) => location.pathname.startsWith(p));
  if (shouldHide) return null;

  return (
    <nav
      className="safe-area-bottom fixed bottom-0 left-0 right-0 z-40 border-t border-border bg-card"
    >
      <div className="flex items-stretch justify-around h-[64px] max-w-lg mx-auto">
        {NAV_ITEMS.map((item) => {
          const isActive =
            item.path === appPath()
              ? location.pathname === appPath()
              : location.pathname.startsWith(item.path);
          return (
            <button
              key={item.path}
              id={item.id}
              onClick={() => navigate(item.path)}
              aria-current={isActive ? "page" : undefined}
              className={cn(
                "relative flex min-h-[64px] flex-1 flex-col items-center justify-center gap-1 px-1 py-2 transition-colors",
                isActive ? "text-foreground" : "text-muted-foreground hover:text-foreground",
              )}
            >
              {isActive && (
                <span className="absolute left-1/2 top-0 h-[3px] w-8 -translate-x-1/2 rounded-full bg-foreground" />
              )}
              <FontAwesomeIcon icon={item.icon} className="h-[22px] w-[22px]" />
              <span
                className={cn(
                  "text-[11px] leading-tight",
                  isActive ? "font-extrabold" : "font-semibold",
                )}
              >
                {item.label}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
