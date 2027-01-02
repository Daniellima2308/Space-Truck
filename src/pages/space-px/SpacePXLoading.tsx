import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

const labels = {
  feed: "Carregando o feed…",
  comments: "Carregando comentários…",
  communities: "Carregando comunidades...",
  notices: "Carregando os avisos…",
};

export function SpacePXLoading({ list }: { list: keyof typeof labels }) {
  const comments = list === "comments";
  const communities = list === "communities";
  return (
    <div role="status" className={cn("space-y-3", !comments && !communities && "mx-4 mt-4")}>
      <p className="text-sm text-muted-foreground">{labels[list]}</p>
      <div aria-hidden="true" className="space-y-3">
        {(comments ? [0] : [0, 1]).map(index => (
          <div
            key={index}
            className={cn("flex items-start gap-3", !comments && "rounded-2xl border border-border bg-card p-4")}
          >
            {communities && <Skeleton className="h-10 w-10 shrink-0 rounded-full motion-reduce:animate-none" />}
            <div className="flex-1 space-y-2.5">
              <Skeleton className="h-4 w-2/5 motion-reduce:animate-none" />
              <Skeleton className="h-3 w-4/5 motion-reduce:animate-none" />
              {!comments && !communities && (
                <Skeleton className="h-3 w-3/5 motion-reduce:animate-none" />
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
