import React from 'react';
import { cn } from '@/lib/utils';

// <select> nativo con el estilo de los campos de la app: en celular abre el selector del sistema.
export const SelectNativo = React.forwardRef<HTMLSelectElement, React.SelectHTMLAttributes<HTMLSelectElement>>(
    ({ className, children, ...props }, ref) => (
        <select
            ref={ref}
            className={cn(
                'h-9 w-full rounded-md border border-border bg-background px-2 text-sm text-foreground shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50',
                className,
            )}
            {...props}
        >
            {children}
        </select>
    ),
);
SelectNativo.displayName = 'SelectNativo';

export const Spinner: React.FC<{ className?: string }> = ({ className }) => (
    <span className={cn('inline-block h-3.5 w-3.5 animate-spin rounded-full border-2 border-current border-t-transparent', className)} />
);
