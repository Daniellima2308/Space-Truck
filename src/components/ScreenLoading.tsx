import { Skeleton } from "@/components/ui/skeleton";
import { Progress } from "@/components/ui/progress";

type Layout = "account" | "panel" | "list";

export function ScreenLoading({ layout = "panel", label = "Carregando" }: {
  layout?: Layout;
  label?: string;
}) {
  const account = layout === "account";
  return (
    <div role="status" aria-label={label} className="min-h-screen bg-background">
      <div className="screen-loading mx-auto max-w-xl px-5 pt-6">
        <div className="flex items-center gap-3 text-sm font-semibold text-muted-foreground">
          <span>{label}…</span>
          <Progress aria-hidden="true" className="h-1 w-20 bg-muted" />
        </div>
        {account ? (
          <div aria-hidden="true" className="mx-auto mt-12 max-w-sm space-y-5">
            <Skeleton className="mx-auto h-20 w-20 rounded-full" />
            <Skeleton className="mx-auto h-6 w-40" />
            <Skeleton className="h-14 rounded-xl" />
            <Skeleton className="h-14 rounded-xl" />
            <Skeleton className="h-12 rounded-xl" />
          </div>
        ) : (
          <div aria-hidden="true" className="mt-6 space-y-4">
            <Skeleton className="h-7 w-44" />
            {layout === "panel" && <Skeleton className="h-44 rounded-2xl" />}
            {[1, 2, 3].map(row => (
              <div key={row} className="flex items-center gap-4 rounded-2xl border bg-card p-4">
                <Skeleton className="h-11 w-11 rounded-xl" />
                <div className="flex-1 space-y-2">
                  <Skeleton className="h-4 w-3/4" />
                  <Skeleton className="h-3 w-1/2" />
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
