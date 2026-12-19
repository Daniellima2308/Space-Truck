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

      <button
        onClick={onCta}
        className="flex h-[52px] w-full items-center justify-center gap-2 rounded-[12px] bg-primary text-base font-extrabold text-primary-foreground transition-transform hover:bg-primary/90 active:scale-[0.98]"
      >
        <FontAwesomeIcon icon={content.ctaIcon} className="w-4 h-4" />
        {content.ctaLabel}
      </button>
    </div>
  );
}
