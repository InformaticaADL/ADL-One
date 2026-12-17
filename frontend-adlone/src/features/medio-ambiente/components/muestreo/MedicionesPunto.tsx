import { IconCamera } from '@tabler/icons-react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/lib/utils';
import apiClient from '../../../../config/axios.config';
import type { Correccion, Medicion } from '../../utils/medicionesPunto';
import { PILL, PILL_BASE, TABLA, TABLA_CAJA, TD, TH, TH_FILA } from './estilos';
import type { FotoVisor } from './VisorFotos';

const fecha = (v: string) => (v ? new Date(v).toLocaleString('es-CL', { dateStyle: 'short', timeStyle: 'short' }) : '');

// Solo la temperatura muestra con qué se midió: el resto de los equipos va en la lista de equipos del muestreo
const CLAVE_TEMPERATURA = 'tecnica_488';

/** Valor corregido después de subir: etiqueta que al tocarla dice qué había antes, quién lo cambió y por qué. */
function EtiquetaCorreccion({ correcciones }: { correcciones: Correccion[] }) {
    const ultima = correcciones[correcciones.length - 1];
    const titulo = ultima.tipo === 'ENMIENDA' ? `Enmienda ${ultima.numero ?? ''}`.trim() : 'Editado';
    return (
        <Popover>
            <PopoverTrigger asChild>
                <button type="button" className={cn(PILL_BASE, PILL.neutro, 'cursor-pointer')} aria-label={`${titulo}: ver qué cambió`}>{titulo}</button>
            </PopoverTrigger>
            <PopoverContent className="w-80 text-sm">
                <ul className="m-0 flex list-none flex-col gap-3 p-0">
                    {correcciones.map((c, i) => (
                        <li key={i}>
                            <div className="font-medium">{c.tipo === 'ENMIENDA' ? `Enmienda ${c.numero ?? ''}` : 'Edición'}: {c.antes ?? 'sin dato'} → {c.despues ?? 'sin dato'}</div>
                            <div className="text-xs text-muted-foreground">{c.usuario || 'ADL'}, {fecha(c.fecha)}</div>
                            {c.motivo && <div className="text-xs text-muted-foreground">{c.motivo}</div>}
                        </li>
                    ))}
                </ul>
            </PopoverContent>
        </Popover>
    );
}

/** Discreto: lo normal casi no se nota; solo lo fuera de norma llama la atención. */
function Cumplimiento({ m }: { m: Medicion }) {
    if (m.cumplimiento === 'sin_limite') return null;
    if (m.cumplimiento === 'cumple') return <span className="text-xs text-muted-foreground">Cumple{m.limite ? `, límite ${m.limite}` : ''}</span>;
    return <span className={cn(PILL_BASE, PILL.peligro)}>Fuera de norma{m.limite ? `, límite ${m.limite}` : ''}</span>;
}

interface Props {
    mediciones: Medicion[];
    /** Abre el visor con estas fotos, empezando por la indicada. */
    onVerFotos: (fotos: FotoVisor[], indice: number) => void;
    /** Todas las fotos del punto, en orden: el visor las recorre en conjunto. */
    todasLasFotos: FotoVisor[];
}

export function MedicionesPunto({ mediciones, onVerFotos, todasLasFotos }: Props) {
    if (mediciones.length === 0) {
        return <p className="m-0 text-sm text-muted-foreground">Este punto no tiene mediciones en terreno.</p>;
    }
    const abrir = (ruta: string) => onVerFotos(todasLasFotos, Math.max(0, todasLasFotos.findIndex((f) => f.ruta === ruta)));
    return (
        <div className={TABLA_CAJA}>
            <table className={TABLA}>
                <thead>
                    <tr>
                        <th scope="col" className={cn(TH, 'w-[52%]')}>Medición</th>
                        <th scope="col" className={cn(TH, 'w-[36%]')}>Resultado</th>
                        <th scope="col" className={cn(TH, 'w-[12%] text-right')}>Foto</th>
                    </tr>
                </thead>
                <tbody>
                    {mediciones.map((m) => {
                        const fuera = m.cumplimiento === 'no_cumple';
                        const varias = m.lecturas.length > 1;
                        const extras = m.cumplimiento !== 'sin_limite' || m.correcciones.length > 0;
                        return (
                            <tr key={m.clave}>
                                <th scope="row" className={TH_FILA}>
                                    {m.nombre}
                                    {m.clave === CLAVE_TEMPERATURA && m.equipo && (
                                        <div className="mt-1 text-xs font-normal text-muted-foreground">Medido con: {m.equipo.nombre}{m.equipo.codigo ? `, ${m.equipo.codigo}` : ''}</div>
                                    )}
                                    {m.observacion && <div className="mt-1 max-w-md text-xs font-normal text-muted-foreground">{m.observacion}</div>}
                                </th>
                                <td className={TD}>
                                    <div className={varias ? 'flex flex-wrap gap-x-8 gap-y-2' : ''}>
                                        {m.lecturas.map((l, i) => (
                                            <div key={i}>
                                                {l.fase && <div className="text-xs text-muted-foreground">{l.fase}</div>}
                                                <span className={cn('text-xl font-semibold tabular-nums', fuera && 'text-red-700 dark:text-red-400')}>{l.valor}</span>
                                                {m.unidad && <span className="text-xs text-muted-foreground"> {m.unidad}</span>}
                                                {l.leida && <div className="text-xs tabular-nums text-muted-foreground">Leída {l.leida}, {l.correccion} de corrección</div>}
                                            </div>
                                        ))}
                                    </div>
                                    {extras && (
                                        <div className="mt-1 flex flex-wrap items-center gap-2">
                                            <Cumplimiento m={m} />
                                            {m.correcciones.length > 0 && <EtiquetaCorreccion correcciones={m.correcciones} />}
                                        </div>
                                    )}
                                </td>
                                <td className={cn(TD, 'text-right')}>
                                    {m.fotos.length > 0 ? (
                                        <span className="inline-flex items-center gap-1.5">
                                            {m.fotos.length > 1 && <span className="text-xs tabular-nums text-muted-foreground">+{m.fotos.length - 1}</span>}
                                            <button type="button" onClick={() => abrir(m.fotos[0].ruta)} aria-label={`Ampliar foto de la lectura de ${m.nombre}`}
                                                className="h-11 w-14 shrink-0 overflow-hidden rounded-lg border border-border bg-background p-0 transition-opacity hover:opacity-85 focus-visible:outline-2 focus-visible:outline-ring">
                                                <img src={`${apiClient.defaults.baseURL}${m.fotos[0].ruta}`} alt="" className="block h-full w-full object-cover" loading="lazy" />
                                            </button>
                                        </span>
                                    ) : (
                                        <span role="img" aria-label={`Sin foto de la lectura de ${m.nombre}`} title="Sin foto"
                                            className="inline-flex h-11 w-14 items-center justify-center rounded-lg border border-border bg-muted text-muted-foreground">
                                            <IconCamera size={18} stroke={1.8} aria-hidden="true" />
                                        </span>
                                    )}
                                </td>
                            </tr>
                        );
                    })}
                </tbody>
            </table>
        </div>
    );
}
