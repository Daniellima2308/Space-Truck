import { useLayoutEffect, useRef, useState } from "react";
import * as AlertDialog from "@radix-ui/react-alert-dialog";
import { FontAwesomeIcon, iconCheckCircle, iconShield, iconTrash2 } from "@/lib/icons";

type Request = {
  title: string;
  description: string;
  action: string;
  kind?: "delete" | "payment" | "recovery";
};

export const deleteTripRequest: Request = {
  title: "Excluir viagem?",
  description: "A viagem e todos os dados vinculados a ela serão excluídos. Essa ação não pode ser desfeita.",
  action: "Excluir viagem",
};

// A decisão pertence à tela e aos dados que estavam visíveis ao abrir.
export function useActionConfirmation(scope?: unknown, pendingKey?: string) {
  const [request, setRequest] = useState<Request | null>(null);
  const [open, setOpen] = useState(false);
  const current = useRef<((accepted: boolean) => void) | null>(null);
  const origin = useRef<HTMLElement | null>(null);
  const active = useRef(false);
  const context = useRef({ scope, pendingKey });

  useLayoutEffect(() => {
    active.current = true;
    context.current = { scope, pendingKey };
    setOpen(false);
    return () => {
      active.current = false;
      current.current?.(false);
      current.current = null;
    };
  }, [scope, pendingKey]);

  function ask(options: Request): Promise<boolean> {
    if (current.current || !active.current ||
      !Object.is(scope, context.current.scope) || pendingKey !== context.current.pendingKey) {
      return Promise.resolve(false);
    }
    origin.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    return new Promise(resolve => {
      current.current = resolve;
      setRequest(options);
      setOpen(true);
    });
  }

  function decide(accepted: boolean) {
    const resolve = current.current;
    if (!resolve) return;
    current.current = null;
    setOpen(false);
    resolve(accepted);
  }

  const destructive = !request?.kind || request.kind === "delete";
  const dialog = request && (
    <AlertDialog.Root open={open} onOpenChange={next => { if (!next) decide(false); }}>
      <AlertDialog.Portal>
        <AlertDialog.Overlay className="fixed inset-0 z-[160] bg-black/65 motion-safe:data-[state=open]:animate-in motion-safe:data-[state=open]:fade-in motion-safe:data-[state=closed]:animate-out motion-safe:data-[state=closed]:fade-out motion-safe:duration-150" />
        <AlertDialog.Content
          onCloseAutoFocus={event => {
            event.preventDefault();
            if (!current.current && origin.current?.isConnected) origin.current.focus({ preventScroll: true });
          }}
          className="fixed left-1/2 top-1/2 z-[161] w-[calc(100%-2rem)] max-w-sm max-h-[85dvh] -translate-x-1/2 -translate-y-1/2 overflow-y-auto overscroll-contain rounded-2xl border border-border bg-card p-5 text-card-foreground shadow-2xl outline-none motion-safe:data-[state=open]:animate-in motion-safe:data-[state=open]:fade-in motion-safe:data-[state=closed]:animate-out motion-safe:data-[state=closed]:fade-out motion-safe:duration-150"
        >
          <div className={destructive ? "text-expense" : "text-profit"}>
            <FontAwesomeIcon aria-hidden="true" icon={destructive ? iconTrash2 : request.kind === "payment" ? iconCheckCircle : iconShield} className="h-5 w-5" />
          </div>
          <AlertDialog.Title className="mt-3 break-words text-xl font-bold leading-tight">{request.title}</AlertDialog.Title>
          <AlertDialog.Description className="mt-2 whitespace-pre-line break-words text-base leading-snug text-muted-foreground">
            {request.description}
          </AlertDialog.Description>
          <div className="mt-5 flex flex-col gap-2">
            <AlertDialog.Cancel className="min-h-12 rounded-xl bg-secondary px-3 py-2 font-semibold text-secondary-foreground focus-visible:ring-2 focus-visible:ring-ring">
              Cancelar
            </AlertDialog.Cancel>
            <AlertDialog.Action onClick={() => decide(true)}
              className={"min-h-12 rounded-xl px-3 py-2 font-bold focus-visible:ring-2 focus-visible:ring-ring " +
                (destructive ? "bg-red-700 text-white hover:bg-red-800" : "bg-primary text-primary-foreground hover:bg-primary/90")}>
              {request.action}
            </AlertDialog.Action>
          </div>
        </AlertDialog.Content>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
  return { ask, dialog };
}
