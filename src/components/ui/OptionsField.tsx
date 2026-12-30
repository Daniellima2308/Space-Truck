import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";

interface OptionsFieldProps {
  id?: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: readonly { value: string; label: string }[];
  placeholder?: string;
  disabled?: boolean;
  className?: string;
}

export function OptionsField({
  id, label, value, onChange, options, placeholder = "Escolha uma opção", disabled, className,
}: OptionsFieldProps) {
  return (
    <Select value={value} onValueChange={choice => {
      if (options.some(option => option.value === choice)) onChange(choice);
    }} disabled={disabled || !options.length}>
      <SelectTrigger
        id={id}
        aria-label={label}
        className={cn("h-auto min-h-12 min-w-0 gap-2 rounded-xl bg-card text-left text-base [&>span]:line-clamp-2 [&>svg]:shrink-0", className)}
      >
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      <SelectContent
        aria-label={label}
        collisionPadding={12}
        className="z-[150] max-h-[min(22rem,var(--radix-select-content-available-height))] max-w-[calc(100vw-1.5rem)] rounded-xl motion-reduce:!animate-none"
      >
        {options.map(option => (
          <SelectItem key={option.value} value={option.value}
            className="min-h-12 cursor-pointer break-words rounded-lg text-base data-[state=checked]:font-bold">
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
