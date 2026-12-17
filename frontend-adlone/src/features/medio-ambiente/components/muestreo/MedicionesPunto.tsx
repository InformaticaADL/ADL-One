import { Badge } from '@/components/ui/badge';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import apiClient from '../../../../config/axios.config';
import type { Correccion, Medicion } from '../../utils/medicionesPunto';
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
                <button type="button" className="inline-flex" aria-label={`${titulo}: ver qué cambió`}>
                    <Badge variant="outline" className="cursor-pointer border-transparent bg-primary/10 text-primary">{titulo}</Badge>
                </button>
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
    return (
        <span className="flex flex-wrap items-center gap-2">
            <Badge variant="destructive">Fuera de norma</Badge>
            {m.limite && <span className="text-xs text-muted-foreground">Límite {m.limite}</span>}
        </span>
    );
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
        return <p className="text-sm text-muted-foreground">Este punto no tiene mediciones en terreno.</p>;
    }
    const abrir = (ruta: string) => onVerFotos(todasLasFotos, Math.max(0, todasLasFotos.findIndex((f) => f.ruta === ruta)));
    return (
        <div className="overflow-x-auto rounded-xl border border-border">
            <Table className="min-w-[560px]">
                <TableHeader>
                    <TableRow>
                        <TableHead className="w-[46%]">Medición</TableHead>
                        <TableHead className="w-[38%]">Resultado</TableHead>
                        <TableHead className="w-[16%] text-right">Foto</TableHead>
                    </TableRow>
                </TableHeader>
                <TableBody>
                    {mediciones.map((m) => {
                        const fuera = m.cumplimiento === 'no_cumple';
                        const varias = m.lecturas.length > 1;
                        return (
                            <TableRow key={m.clave} className="align-top">
                                <TableCell className="whitespace-normal py-3 font-medium">
                                    {m.nombre}
                                    {m.clave === CLAVE_TEMPERATURA && m.equipo && (
                                        <div className="mt-1 text-xs font-normal text-muted-foreground">Medido con: {m.equipo.nombre}{m.equipo.codigo ? ` · ${m.equipo.codigo}` : ''}</div>
                                    )}
                                </TableCell>
                                <TableCell className="py-3">
                                    <div className={varias ? 'flex flex-wrap gap-x-8 gap-y-3' : ''}>
                                        {m.lecturas.map((l, i) => (
                                            <div key={i}>
                                                {l.fase && <div className="text-xs text-muted-foreground">{l.fase}</div>}
                                                <div className={`whitespace-nowrap font-semibold tabular-nums tracking-tight ${varias ? 'text-lg' : 'text-xl'} ${fuera ? 'text-destructive' : ''}`}>
                                                    {l.valor}{m.unidad && <span className="ml-1 text-xs font-normal text-muted-foreground">{m.unidad}</span>}
                                                </div>
                                                {l.leida && <div className="text-xs tabular-nums text-muted-foreground">Leída {l.leida} {l.correccion} de corrección</div>}
                                            </div>
                                        ))}
                                    </div>
                                    <div className="mt-1.5 flex flex-wrap items-center gap-2">
                                        <Cumplimiento m={m} />
                                        {m.correcciones.length > 0 && <EtiquetaCorreccion correcciones={m.correcciones} />}
                                    </div>
                                    {m.observacion && <p className="mb-0 mt-2 max-w-md whitespace-normal text-xs text-muted-foreground">{m.observacion}</p>}
                                </TableCell>
                                <TableCell className="py-3 text-right">
                                    {m.fotos.length > 0 ? (
                                        <div className="inline-flex items-center gap-1.5">
                                            <button type="button" onClick={() => abrir(m.fotos[0].ruta)} aria-label={`Ampliar foto de la lectura de ${m.nombre}`}
                                                className="overflow-hidden rounded-md border border-border transition-opacity hover:opacity-85 focus-visible:outline-2 focus-visible:outline-ring">
                                                <img src={`${apiClient.defaults.baseURL}${m.fotos[0].ruta}`} alt="" className="block h-11 w-14 object-cover" loading="lazy" />
                                            </button>
                                            {m.fotos.length > 1 && <span className="text-xs tabular-nums text-muted-foreground">+{m.fotos.length - 1}</span>}
                                        </div>
                                    ) : <Badge variant="warning">Sin foto</Badge>}
                                </TableCell>
                            </TableRow>
                        );
                    })}
                </TableBody>
            </Table>
        </div>
    );
}
