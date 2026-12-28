import * as React from 'react';
import { Check, ChevronDown, Search } from 'lucide-react';

import { cn } from '@/lib/utils';
import { Popover, PopoverTrigger, PopoverContent } from '@/components/ui/popover';

export interface ComboboxOption {
  value: string;
  label: string;
  /** Ícono opcional que se muestra antes del texto (en la lista y en el valor elegido). */
  icon?: React.ReactNode;
}

interface ComboboxProps {
  options: ComboboxOption[];
  value?: string;
  onValueChange: (value: string) => void;
  placeholder?: string;
  searchPlaceholder?: string;
  emptyText?: string;
  className?: string;
  disabled?: boolean;
  /** Notified on every open/close transition — useful for lazy-loading or warning the user before they open the list. */
  onOpenChange?: (open: boolean) => void;
  /** Clases extra del desplegable (por ej. un ancho mínimo mayor que el del botón). */
  contentClassName?: string;
  /** Si es true, las opciones largas se parten en varias líneas en vez de cortarse con "…". */
  wrapOptions?: boolean;
  /** Si es true, el valor seleccionado se muestra completo (varias líneas) en vez de cortarse. */
  wrapSelected?: boolean;
  /** Acción al pie de la lista (ej. «Crear nuevo…»). Cierra la lista al usarla. */
  footerAction?: { label: string; onClick: () => void };
  /**
   * Permite elegir un valor escrito que no está en la lista (combobox «creable»): al escribir algo que no
   * coincide con ninguna opción, aparece «Usar «lo escrito»» y, al pulsarlo, se emite ese texto como valor.
   * El valor seleccionado se muestra aunque no esté entre las opciones.
   */
  allowCustomValue?: boolean;
}

// Select con buscador integrado — estándar del proyecto para todo select con
// más de un puñado de opciones. A diferencia de <Select> (Radix Select puro,
// sin filtro), este combina Popover + un input de búsqueda que filtra la
// lista en el cliente. Misma firma value/onValueChange que <Select> para que
// sea un reemplazo directo.
export function Combobox({
  options,
  value,
  onValueChange,
  placeholder = 'Seleccionar...',
  searchPlaceholder = 'Buscar...',
  emptyText = 'Sin resultados.',
  className,
  disabled,
  onOpenChange,
  contentClassName,
  wrapOptions = false,
  wrapSelected = false,
  footerAction,
  allowCustomValue = false,
}: ComboboxProps) {
  const [open, setOpen] = React.useState(false);
  const [search, setSearch] = React.useState('');
  const inputRef = React.useRef<HTMLInputElement>(null);

  const selected = options.find((o) => o.value === value);
  // Texto a mostrar en el botón: la opción elegida o, si es un valor escrito que no está en la lista, el valor mismo.
  const textoSeleccionado = selected ? selected.label : (allowCustomValue && value ? value : null);

  const filtered = React.useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!term) return options;
    return options.filter((o) => o.label.toLowerCase().includes(term));
  }, [options, search]);

  // Combobox creable: si lo escrito no coincide exactamente con una opción, se ofrece usar ese texto tal cual.
  const termino = search.trim();
  const mostrarCrear = allowCustomValue && termino.length > 0
    && !options.some((o) => o.label.toLowerCase() === termino.toLowerCase());

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        onOpenChange?.(next);
        if (next) {
          setSearch('');
          requestAnimationFrame(() => inputRef.current?.focus());
        }
      }}
    >
      <PopoverTrigger asChild>
        <button
          type="button"
          disabled={disabled}
          className={cn(
            'flex h-9 w-full items-center justify-between rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground shadow-sm outline-none focus:ring-1 focus:ring-ring disabled:cursor-not-allowed disabled:opacity-50',
            className
          )}
        >
          <span className={cn(wrapSelected ? 'whitespace-normal break-words text-left' : 'truncate text-left', !textoSeleccionado && 'text-muted-foreground')} title={textoSeleccionado ?? undefined}>
            {textoSeleccionado ? (<>{selected?.icon ? <span className="mr-2 inline-flex shrink-0 align-middle">{selected.icon}</span> : null}{textoSeleccionado}</>) : placeholder}
          </span>
          <ChevronDown className="h-4 w-4 shrink-0 opacity-50" />
        </button>
      </PopoverTrigger>
      <PopoverContent className={cn('w-[var(--radix-popover-trigger-width)] p-0', contentClassName)} align="start">
        <div className="relative border-b border-border">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <input
            ref={inputRef}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={searchPlaceholder}
            className="h-9 w-full bg-transparent pl-8 pr-3 text-sm text-foreground outline-none placeholder:text-muted-foreground"
          />
        </div>
        <div className="max-h-64 overflow-y-auto p-1">
          {mostrarCrear && (
            <button
              type="button"
              onClick={() => { onValueChange(termino); setOpen(false); }}
              className="flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-left text-sm font-medium text-primary outline-none hover:bg-muted"
            >
              <span aria-hidden="true" className="w-4 text-center">+</span>
              <span className="truncate">Usar «{termino}»</span>
            </button>
          )}
          {filtered.length === 0 ? (
            !mostrarCrear && <p className="p-3 text-center text-sm text-muted-foreground">{emptyText}</p>
          ) : (
            filtered.map((option) => (
              <button
                key={option.value}
                type="button"
                onClick={() => {
                    onValueChange(option.value);
                    setOpen(false);
                }}
                className={cn(
                  'flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-left text-sm outline-none hover:bg-muted',
                  option.value === value && 'bg-muted/60'
                )}
              >
                <Check className={cn('h-4 w-4 shrink-0', option.value === value ? 'opacity-100' : 'opacity-0')} />
                {option.icon ? <span className="inline-flex shrink-0 text-muted-foreground">{option.icon}</span> : null}
                <span className={wrapOptions ? 'break-words' : 'truncate'} title={option.label}>{option.label}</span>
              </button>
            ))
          )}
        </div>
        {footerAction && (
          <div className="border-t border-border p-1">
            <button
              type="button"
              onClick={() => { setOpen(false); footerAction.onClick(); }}
              className="flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-left text-sm font-medium text-primary outline-none hover:bg-muted"
            >
              <span aria-hidden="true" className="w-4 text-center">+</span>
              {footerAction.label}
            </button>
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}
