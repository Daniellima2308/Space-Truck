import { useActionConfirmation } from "@/hooks/useActionConfirmation";
import { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { useTheme } from "next-themes";
import { useAuth } from "@/context/auth-context";
import { supabase } from "@/integrations/supabase/client";
import { SupportModal } from "@/components/SupportModals";
import { toast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";
import { CommandFreeMonthCard } from "@/components/CommandFreeMonthCard";
import { WhatsAppLinkCard } from "@/components/WhatsAppLinkCard";
import { Switch } from "@/components/ui/switch";
import { FontAwesomeIcon, IconDefinition, iconUser, iconLock, iconBell, iconMessageCircle, iconLightbulb, iconLogOut, iconSun, iconMoon, iconMonitor, iconChevronRight, iconShield, iconHelpCircle, iconFileText, iconInfo, iconBug } from "@/lib/icons";

export default function MorePage() {
  const navigate = useNavigate();
  const { theme, setTheme } = useTheme();
  const { user, signOut } = useAuth();
  const { ask, dialog } = useActionConfirmation(user?.id);

  const [profile, setProfile] = useState<{
    display_name: string | null;
    avatar_url: string | null;
    role: string | null;
    station_mapping_enabled: boolean;
  }>({ display_name: null, avatar_url: null, role: null, station_mapping_enabled: false });

  const [showPassword, setShowPassword] = useState(false);
  const [showSupport, setShowSupport] = useState(false);
  const [showSuggestion, setShowSuggestion] = useState(false);
  const [newPassword, setNewPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!user) return;
    supabase
      .from("profiles")
      .select("display_name, avatar_url, role")
      .eq("user_id", user.id)
      .single()
      .then(({ data }) => {
        if (data) {
          setProfile((current) => ({ ...current, ...data }));
        }
      });
    // Consulta separada: antes da migration da coluna, a falha aqui
    // não derruba o restante das Configurações.
    supabase
      .from("profiles")
      .select("station_mapping_enabled")
      .eq("user_id", user.id)
      .single()
      .then(({ data }) => {
        if (data) {
          setProfile((current) => ({
            ...current,
            station_mapping_enabled: data.station_mapping_enabled,
          }));
        }
      });
  }, [user]);

  const [stationActionBusy, setStationActionBusy] = useState(false);

  const handleStationMappingToggle = async (enabled: boolean) => {
    if (!user || stationActionBusy) return;
    setStationActionBusy(true);
    setProfile((current) => ({ ...current, station_mapping_enabled: enabled }));
    let error: unknown = null;
    try {
      // Desligar revoga o compartilhamento no servidor: interrompe
      // os próximos registros e tira os anteriores da base de
      // postos. Ligar é só o opt-in no perfil.
      const result = enabled
        ? await supabase
          .from("profiles")
          .update({ station_mapping_enabled: true })
          .eq("user_id", user.id)
        : await supabase.rpc("bino_revoke_station_sharing");
      error = result.error;
    } catch (caught) {
      error = caught;
    } finally {
      setStationActionBusy(false);
    }
    if (error) {
      setProfile((current) => ({ ...current, station_mapping_enabled: !enabled }));
      toast({
        title: "Não consegui salvar agora",
        description: "Você pode tentar de novo em alguns minutos.",
        variant: "destructive",
      });
    }
  };

  const handleDeleteStationLocations = async () => {
    if (!user || stationActionBusy) return;
    if (!await ask({
      title: "Apagar localizações?",
      description: "Isso apaga as localizações guardadas de todos os postos da sua conta.",
      action: "Apagar localizações",
    })) return;
    setStationActionBusy(true);
    let error: unknown = null;
    try {
      const result = await supabase.rpc("bino_delete_station_locations");
      error = result.error;
    } catch (caught) {
      error = caught;
    } finally {
      setStationActionBusy(false);
    }
    toast(
      error
        ? {
          title: "Não consegui apagar agora",
          description: "Você pode tentar de novo em alguns minutos.",
          variant: "destructive" as const,
        }
        : {
          title: "Localização apagada",
          description:
            "Você apagou a localização guardada dos postos. Os seus abastecimentos continuam como estavam.",
        },
    );
  };

  const handleChangePassword = async () => {
    if (!newPassword || newPassword.length < 6) {
      toast({
        title: "Erro",
        description: "A senha deve ter pelo menos 6 caracteres.",
        variant: "destructive",
      });
      return;
    }
    setSubmitting(true);
    const { error } = await supabase.auth.updateUser({ password: newPassword });
    if (error) {
      toast({ title: "Erro", description: error.message, variant: "destructive" });
    } else {
      toast({ title: "Senha alterada com sucesso!" });
      setNewPassword("");
      setShowPassword(false);
    }
    setSubmitting(false);
  };


  const getInitials = () => {
    if (profile.display_name) return profile.display_name.slice(0, 2).toUpperCase();
    if (user?.email) return user.email.split("@")[0].slice(0, 2).toUpperCase();
    return "U";
  };
  const initials = getInitials();

  return (
    <div className="min-h-screen bg-background pb-44">
      {dialog}
      <header className="px-4 pt-6 pb-2">
        <h1 className="text-2xl font-black tracking-tight">Configurações</h1>
      </header>

      <div className="px-4 space-y-6 pt-3">
        {/* Identity Block — single entry to profile */}
        <button
          onClick={() => navigate("/perfil")}
          className="w-full bg-card border border-border rounded-2xl p-5 flex items-center gap-4 hover:bg-accent/40 transition-colors text-left"
        >
          <div className="w-14 h-14 rounded-full bg-primary/15 flex items-center justify-center text-primary-text text-xl font-black shrink-0 overflow-hidden">
            {profile.avatar_url ? (
              <img src={profile.avatar_url} alt="Avatar" className="w-full h-full object-cover" />
            ) : (
              initials
            )}
          </div>
          <div className="flex-1 min-w-0">
            <p className="font-bold truncate">{profile.display_name || "Motorista"}</p>
            <p className="text-sm text-muted-foreground truncate">{user?.email}</p>
            <p className="text-xs text-primary-text mt-0.5 font-medium">Ver perfil completo</p>
          </div>
          <FontAwesomeIcon icon={iconChevronRight} className="w-5 h-5 text-muted-foreground shrink-0" />
        </button>

        <CommandFreeMonthCard />

        <WhatsAppLinkCard />

        {profile.role === "admin" && (
          <SectionBlock title="Fila do acesso antecipado">
            <MenuItem
              icon={iconBell}
              label="Lotes da fila"
              subtitle="Gerenciar convites da fila"
              onClick={() => navigate("/admin/lotes")}
            />
          </SectionBlock>
        )}

        {/* Conta e Segurança */}
        <SectionBlock title="Conta e Segurança">
          <MenuItem icon={iconUser} label="Dados do Perfil" onClick={() => navigate("/perfil")} />
          <MenuItem icon={iconLock} label="Alterar Senha" onClick={() => setShowPassword(true)} />
          <MenuItem icon={iconShield} label="Privacidade" subtitle="Seus dados estão protegidos" disabled />
        </SectionBlock>

        {/* Aparência */}
        <section>
          <h2 className="text-xs font-semibold text-muted-foreground uppercase tracking-widest mb-2 px-1">
            Aparência
          </h2>
          <div className="bg-card border border-border rounded-2xl p-4">
            <p className="text-sm font-semibold mb-3">Tema</p>
            <div className="flex gap-2">
              {(
                [
                  { value: "light", label: "Claro", icon: iconSun },
                  { value: "dark", label: "Escuro", icon: iconMoon },
                  { value: "system", label: "Auto", icon: iconMonitor },
                ] as const
              ).map(({ value, label, icon }) => (
                <button
                  key={value}
                  onClick={() => setTheme(value)}
                  className={cn(
                    "flex-1 flex flex-col items-center gap-1.5 py-3 px-2 rounded-xl border text-xs font-semibold transition-colors",
                    theme === value
                      ? "bg-primary/10 border-primary/30 text-primary-text"
                      : "border-border text-muted-foreground hover:bg-accent/40"
                  )}
                >
                  <FontAwesomeIcon icon={icon} className="w-4 h-4" />
                  {label}
                </button>
              ))}
            </div>
          </div>
        </section>

        {/* Preferências */}
        <SectionBlock title="Preferências">
          <MenuItem icon={iconBell} label="Notificações" subtitle="Gerencie seus alertas" disabled />
          <div className="px-4 py-3.5 flex items-center gap-3">
            <div className="flex-1 min-w-0">
              <p className="text-sm font-medium">Ajudar a mapear postos e preços de forma anônima</p>
              <p className="text-[10px] text-muted-foreground/70 mt-0.5 leading-tight">
                Quando você confirma um abastecimento, o aplicativo guarda o CNPJ do comprovante e a localização aproximada do posto na sua conta, para você poder apagar ou revogar depois. A base de postos usa esses registros de forma agregada, sem identificar você.
              </p>
            </div>
            <Switch
              checked={profile.station_mapping_enabled}
              onCheckedChange={handleStationMappingToggle}
              disabled={stationActionBusy}
              aria-label="Ajudar a mapear postos e preços de forma anônima"
            />
          </div>
          <div className="px-4 pb-3.5">
            <p className="text-[10px] text-muted-foreground/70 leading-tight">
              Você pode apagar a localização que já foi guardada quando quiser. Desligar a chave também tira os registros anteriores da base de postos.
            </p>
            <button
              type="button"
              onClick={handleDeleteStationLocations}
              disabled={stationActionBusy}
              className="mt-2 min-h-11 rounded-xl border border-border px-3 text-xs font-semibold disabled:opacity-50"
            >
              Apagar localização guardada dos postos
            </button>
          </div>
        </SectionBlock>

        {/* Suporte e Ajuda */}
        <SectionBlock title="Suporte e Ajuda">
          <MenuItem
            icon={iconHelpCircle}
            label="Central de Ajuda"
            subtitle="Ajuda rápida, Bino e atendimento"
            onClick={() => navigate("/help")}
          />
          <MenuItem
            icon={iconMessageCircle}
            label="Falar com Suporte"
            onClick={() => setShowSupport(true)}
          />
          <MenuItem
            icon={iconLightbulb}
            label="Enviar Sugestão"
            onClick={() => setShowSuggestion(true)}
          />
          <MenuItem icon={iconBug} label="Reportar Problema" subtitle="Em breve" disabled />
        </SectionBlock>

        {/* Sobre */}
        <SectionBlock title="Sobre">
          <MenuItem icon={iconInfo} label="Sobre o Space Truck" subtitle="Gestão inteligente de frota" disabled />
          <MenuItem icon={iconFileText} label="Termos de Uso" subtitle="Em breve" disabled />
          <MenuItem icon={iconShield} label="Política de Privacidade" subtitle="Em breve" disabled />
          <div className="px-4 py-3 flex items-center gap-3">
            <div className="w-5 h-5 shrink-0" />
            <span className="text-xs text-muted-foreground/60 font-mono">v1.0.0</span>
          </div>
        </SectionBlock>

        {/* Sair */}
        <button
          onClick={async () => {
            await signOut();
            navigate("/login");
          }}
          className="w-full bg-destructive/10 hover:bg-destructive/20 text-destructive border border-destructive/20 rounded-2xl p-4 flex items-center justify-center gap-2 text-sm font-bold transition-colors"
        >
          <FontAwesomeIcon icon={iconLogOut} className="w-4 h-4" /> Sair da Conta
        </button>
      </div>

      {/* Password Modal */}
      {showPassword && (
        <Modal
          title="Alterar Senha"
          onClose={() => {
            setShowPassword(false);
            setNewPassword("");
          }}
        >
          <input
            type="password"
            placeholder="Nova senha (mínimo 6 caracteres)"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            className="input-field w-full text-base py-3"
            minLength={6}
          />
          <button
            onClick={handleChangePassword}
            disabled={submitting}
            className="w-full gradient-profit text-primary-foreground rounded-xl py-3 font-bold disabled:opacity-50"
          >
            {submitting ? "Salvando..." : "Alterar Senha"}
          </button>
        </Modal>
      )}

      {showSupport && (
        <SupportModal
          kind="Dúvida"
          title="Falar com o Suporte"
          placeholder="Descreva sua dúvida ou problema..."
          buttonLabel="Enviar Mensagem"
          buttonClassName="gradient-profit text-primary-foreground"
          onClose={() => setShowSupport(false)}
        />
      )}
      {showSuggestion && (
        <SupportModal
          kind="Sugestão"
          title="Caixa de Sugestões"
          placeholder="Compartilhe sua ideia..."
          buttonLabel="Enviar Sugestão"
          buttonClassName="bg-warning text-warning-foreground"
          onClose={() => setShowSuggestion(false)}
        />
      )}
    </div>
  );
}

function SectionBlock({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section>
      <h2 className="text-xs font-semibold text-muted-foreground uppercase tracking-widest mb-2 px-1">
        {title}
      </h2>
      <div className="bg-card border border-border rounded-2xl divide-y divide-border overflow-hidden">
        {children}
      </div>
    </section>
  );
}

function MenuItem({
  icon,
  label,
  subtitle,
  onClick,
  disabled,
}: {
  icon: IconDefinition;
  label: string;
  subtitle?: string;
  onClick?: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      onClick={disabled ? undefined : onClick}
      className={cn(
        "w-full px-4 py-3.5 flex items-center gap-3 text-left transition-colors",
        disabled ? "opacity-50 cursor-default" : "hover:bg-accent/40",
      )}
    >
      <FontAwesomeIcon icon={icon} className="w-5 h-5 text-muted-foreground shrink-0" />
      <div className="flex-1 min-w-0">
        <span className="text-sm font-medium">{label}</span>
        {subtitle && <p className="text-[10px] text-muted-foreground/70 mt-0.5">{subtitle}</p>}
      </div>
      {!disabled && <FontAwesomeIcon icon={iconChevronRight} className="w-4 h-4 text-muted-foreground" />}
    </button>
  );
}

function Modal({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 px-4"
      onClick={onClose}
    >
      <div
        className="bg-card border border-border rounded-2xl p-6 w-full max-w-sm space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <h3 className="text-lg font-bold">{title}</h3>
        {children}
      </div>
    </div>
  );
}
