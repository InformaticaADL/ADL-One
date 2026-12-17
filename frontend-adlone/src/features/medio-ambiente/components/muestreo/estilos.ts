// Estilos del detalle de la visita (diseño de Claude Design con los colores de ADL ONE): botones de 44 px, tablas con borde redondeado y encabezados en minúscula.

// Base sin colores ni relleno lateral: cada variante agrega los suyos (así no chocan dos fondos en la misma clase)
const BASE = 'inline-flex h-11 shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-lg border text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:cursor-not-allowed';
/** Botón de contorno, 44 px de alto. */
export const BOTON = `${BASE} border-border bg-background px-3 text-foreground hover:bg-muted disabled:bg-muted disabled:text-muted-foreground`;
/** Botón principal: relleno oscuro. */
export const BOTON_PRINCIPAL = `${BASE} border-primary bg-primary px-4 text-primary-foreground hover:bg-primary/90 disabled:border-border disabled:bg-muted disabled:text-muted-foreground`;
/** Botón cuadrado solo con ícono. */
export const BOTON_ICONO = `${BASE} w-11 border-border bg-background text-foreground hover:bg-muted`;

export const TABLA_CAJA = 'overflow-x-auto rounded-xl border border-border';
export const TABLA = 'w-full min-w-[640px] border-separate border-spacing-0 text-sm [&_tbody_tr:last-child>*]:border-b-0';
export const TH = 'border-b border-border px-4 py-2.5 text-left text-xs font-medium text-muted-foreground';
export const TD = 'border-b border-border px-4 py-2.5 text-left align-middle';
export const TH_FILA = `${TD} font-medium`;

export const TITULO = 'm-0 text-base font-semibold';
export const SUBTITULO = 'm-0 text-sm font-semibold';
export const NOTA = 'text-[13px] text-muted-foreground';

/** Lista con borde (cadenas de custodia, documentos previos). */
export const LISTA = 'm-0 list-none rounded-xl border border-border p-0';
export const LISTA_FILA = 'flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 text-sm [&+&]:border-t [&+&]:border-border';

export type TonoPill = 'exito' | 'neutro' | 'alerta' | 'peligro';
export const PILL: Record<TonoPill, string> = {
    exito: 'bg-success/15 text-success',
    neutro: 'bg-muted text-muted-foreground',
    alerta: 'bg-warning/15 text-warning',
    peligro: 'bg-destructive/10 text-destructive',
};
export const PILL_BASE = 'inline-flex items-center whitespace-nowrap rounded-full px-2.5 py-[3px] text-xs font-medium';
