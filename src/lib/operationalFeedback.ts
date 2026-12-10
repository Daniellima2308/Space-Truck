import { createElement } from "react";
import { ToastAction } from "@/components/ui/toast";
import { toast } from "@/hooks/use-toast";
import { createSupportRequestPath } from "@/features/help/supportRequestOptions";

export const OPERATION_UNCONFIRMED =
  "Não foi possível confirmar a operação. Confira os dados e a conexão antes de tentar novamente.";

export async function confirmOperationalWrite(
  request: PromiseLike<{ data: unknown; error: unknown }>,
): Promise<void> {
  let result: { data: unknown; error: unknown };
  try {
    result = await request;
  } catch {
    throw new Error(OPERATION_UNCONFIRMED);
  }
  if (result.error || !Array.isArray(result.data) || result.data.length !== 1) {
    throw new Error(OPERATION_UNCONFIRMED);
  }
}

export function operationalFailureToast(title: string, description = OPERATION_UNCONFIRMED): Parameters<typeof toast>[0] {
  return {
    title,
    description,
    variant: "destructive",
    action: createElement(
      ToastAction,
      { altText: "Relatar problema ao suporte", asChild: true },
      createElement("a", { href: createSupportRequestPath("problema") }, "Suporte"),
    ),
  };
}

export function showOperationalFailure(title: string, description = OPERATION_UNCONFIRMED) {
  toast(operationalFailureToast(title, description));
}
