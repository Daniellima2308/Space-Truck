import { FontAwesomeIcon, iconTruckMoving, iconRoute, iconOperacao, iconPlus, type IconDefinition } from "@/lib/icons";

export type HomeHeroScenario = "onboarding" | "active" | "ready-first" | "ready-return";

interface HomeHeroProps {
  scenario: HomeHeroScenario;
  activeTripsCount?: number;
  onCta: () => void;
}

interface HeroContent {
  icon: IconDefinition;
  title: string;
  subtitle: string;
  ctaLabel: string;
  ctaIcon: IconDefinition;
  variant: "default" | "active";
}

const HERO_CONTENT: Record<HomeHeroScenario, HeroContent> = {
  onboarding: {
    icon: iconTruckMoving,
    title: "Bem-vindo ao Space Truck",
    subtitle:
      "Cadastre seu veículo para começar a registrar viagens e controlar seus resultados financeiros.",
    ctaLabel: "Cadastrar Veículo",
    ctaIcon: iconTruckMoving,
    variant: "default",
  },
  active: {
    icon: iconOperacao,
    title: "Você está na estrada",
    subtitle:
      "Viagem em andamento. Acompanhe os detalhes abaixo e finalize quando chegar ao destino.",
    ctaLabel: "Continuar Operação",
    ctaIcon: iconOperacao,
    variant: "active",
  },
  "ready-first": {
    icon: iconRoute,
    title: "Tudo pronto para começar",
    subtitle:
      "Seu veículo está cadastrado. Inicie sua primeira viagem e comece a controlar seus resultados.",
    ctaLabel: "Nova Viagem",
    ctaIcon: iconPlus,
    variant: "default",
  },
  "ready-return": {
    icon: iconTruckMoving,
    title: "Pronto para nova viagem",
    subtitle: "Quando quiser, inicie uma nova operação e acompanhe seu desempenho em tempo real.",
    ctaLabel: "Nova Viagem",
    ctaIcon: iconPlus,
    variant: "default",
  },
};

export function HomeHero({
  scenario,
  activeTripsCount = 0,
  onCta,
}: HomeHeroProps) {
  const content = HERO_CONTENT[scenario];
  const isActive = content.variant === "active";

  return (
    <div className="space-y-4 rounded-[12px] border border-border bg-card p-5">
      <div className="flex items-start justify-between gap-3">
        <span className="relative inline-flex">
          <FontAwesomeIcon
            icon={content.icon}
            className={`h-7 w-7 ${isActive ? "text-profit" : "text-foreground"}`}
          />
          {isActive && (
            <span className="absolute -right-1.5 -top-1 h-2 w-2 rounded-full bg-profit animate-pulse-glow" />
          )}
        </span>
        {isActive && activeTripsCount > 0 && (
          <span className="tabular-nums rounded-full border border-profit/30 px-2.5 py-1 text-xs font-bold text-profit">
            {`${activeTripsCount} ${activeTripsCount === 1 ? "viagem ativa" : "viagens ativas"}`}
          </span>
        )}
      </div>

      <div>
        <h2 className="mb-1 text-2xl font-black tracking-tight">{content.title}</h2>
        <p className="text-sm leading-relaxed text-muted-foreground">{content.subtitle}</p>
      </div>

      {/* Deixa espaço para o atalho do Bino na posição inicial em telas estreitas. */}
      <button
        type="button"
        onClick={onCta}
        className="flex min-h-[52px] w-full max-w-[calc(100%-4rem)] items-center justify-center gap-2 rounded-[12px] bg-primary px-2 py-2 text-sm font-extrabold text-primary-foreground hover:bg-primary/90 motion-safe:transition-transform motion-safe:active:scale-[0.98] min-[370px]:text-base sm:max-w-none"
      >
        <FontAwesomeIcon icon={content.ctaIcon} className="h-4 w-4 shrink-0" />
        {content.ctaLabel}
      </button>
    </div>
  );
}
