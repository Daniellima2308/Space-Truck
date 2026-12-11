import { useEffect } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { toast } from "@/hooks/use-toast";
import { appPath } from "@/lib/routes";

const PXInvitePage = () => {
  const { channelId } = useParams();
  const navigate = useNavigate();

  useEffect(() => {
    if (channelId) {
      toast({ title: "Entrando no canal...", description: "Redirecionando para o Space PX." });
      // Store the channel ID so SpacePXCommunitiesPage can pick it up
      sessionStorage.setItem("px_invite_channel", channelId);
      // Navega direto para a rota aninhada /app/px/comunidades, sem
      // depender do redirect legado de /px/* (que também existe, para
      // links antigos e favoritos — ver AppRouting.test.tsx).
      // `navigate` devolve uma Promise (react-router v7): o `void`
      // marca o descarte como intencional (Sonar S9383).
      void navigate(appPath("/px/comunidades"), { replace: true });
    }
  }, [channelId, navigate]);

  return (
    <div className="min-h-screen bg-background flex items-center justify-center">
      <div className="w-8 h-8 border-2 border-primary border-t-transparent rounded-full animate-spin" />
    </div>
  );
};

export default PXInvitePage;
