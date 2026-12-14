import type { IconDefinition } from "@/lib/icons";
import { FontAwesomeIcon } from "@/lib/icons";

interface SpacePXEmptyStateProps {
  icon: IconDefinition;
  title: string;
  // Mensagem honesta: a aba ainda não existe, sem dado falso nem botão falso.
  description: string;
  // Uma frase do que vai ter ali, conforme a especificação (cap. 16).
  next: string;
}

// Estado vazio das abas do Space PX que chegam nas próximas fases
// (Início, Avisos, Mercado e Perfil): nada simulado, nada clicável que não
// faça nada — só o aviso honesto e o que vem por aí.
const SpacePXEmptyState = ({ icon, title, description, next }: SpacePXEmptyStateProps) => {
  return (
    <div className="text-center py-12 px-4">
      <div className="w-16 h-16 rounded-2xl bg-primary/10 flex items-center justify-center mx-auto mb-4">
        <FontAwesomeIcon icon={icon} className="w-8 h-8 text-primary-text" />
      </div>
      <h2 className="text-lg font-bold mb-2">{title}</h2>
      <p className="text-sm text-muted-foreground">{description}</p>
      <p className="text-sm text-muted-foreground mt-2">{next}</p>
    </div>
  );
};

export default SpacePXEmptyState;
