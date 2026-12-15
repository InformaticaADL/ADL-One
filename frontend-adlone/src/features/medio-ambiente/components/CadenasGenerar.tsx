// Generar o regenerar cadenas de custodia (las mismas opciones que en ADL SAMPLING).
// Los análisis vienen en GRUPOS (los que comparten los mismos laboratorios): cada grupo elige su opción (laboratorio y formato) y, si dos grupos
// coinciden en laboratorio y formato, se decide si se hace una sola cadena o una por grupo. Con una API anterior (sin grupos) queda la lista de siempre.
import { useCallback, useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Radio } from '@/components/ui/radio';
import { useToast } from '../../../contexts/ToastContext';
import { fichaService, type CadenasDeMuestreo, type OpcionCadena } from '../services/ficha.service';
import { analisisDeCadena, cadenasDeAsignacion, coincidencias, nombreFormato, tituloDeOpcion } from '../utils/cadenasPorGrupo';

const clave = (o: OpcionCadena) => `${o.id_laboratorio}-${o.formato}`;
const enGrupo = (sufijo: string) => (sufijo ? `, ${sufijo.replace('Grupo', 'grupo ')}` : '');
const fecha = (f: string | null) => (f ? new Date(f).toLocaleString('es-CL', { dateStyle: 'short', timeStyle: 'short' }) : '');

export default function CadenasGenerar({ idAgendamam, onGenerada }: { idAgendamam: number; onGenerada: () => void | Promise<void> }) {
    const { showToast } = useToast();
    const [datos, setDatos] = useState<CadenasDeMuestreo | null>(null);
    const [error, setError] = useState(false);
    const [generando, setGenerando] = useState<string | null>(null);
    const [seleccion, setSeleccion] = useState<Record<string, number>>({});
    const [unir, setUnir] = useState(true);

    const cargar = useCallback(async () => {
        try {
            const r = await fichaService.getCadenasOpciones(idAgendamam);
            setDatos(r);
            if (r.asignacion) { setSeleccion(r.asignacion); setUnir(r.unir !== false); }
            setError(false);
        } catch {
            setError(true);
        }
    }, [idAgendamam]);

    useEffect(() => {
        setDatos(null);
        void cargar();
    }, [cargar]);

    const generar = async (opcion: OpcionCadena) => {
        setGenerando(clave(opcion));
        try {
            const r = await fichaService.generarCadena(idAgendamam, opcion.id_laboratorio, opcion.formato);
            showToast({ type: 'success', message: `${r.message}: ${opcion.laboratorio}, ${nombreFormato(opcion.formato)}` });
            await cargar();
            await onGenerada();
        } catch (e: any) {
            showToast({ type: 'error', message: e?.response?.data?.message || 'No se pudo generar la cadena de custodia' });
        } finally {
            setGenerando(null);
        }
    };

    const generarPorGrupos = async () => {
        setGenerando('grupos');
        try {
            const r = await fichaService.generarCadenasPorGrupos(idAgendamam, seleccion, unir);
            const apartadas = r.apartadas?.length ? ' Las cadenas anteriores que ya no corresponden quedaron guardadas aparte.' : '';
            showToast({ type: 'success', message: `${r.message}.${apartadas}` });
            await cargar();
            await onGenerada();
        } catch (e: any) {
            showToast({ type: 'error', message: e?.response?.data?.message || 'No se pudieron generar las cadenas de custodia' });
        } finally {
            setGenerando(null);
        }
    };

    if (error) {
        return (
            <div role="alert" className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                No se pudieron leer las opciones de cadena de custodia.
                <Button size="sm" variant="outline" onClick={() => void cargar()}>Reintentar</Button>
            </div>
        );
    }
    const grupos = datos?.grupos ?? [];
    if (!datos || (!datos.opciones.length && !grupos.length)) return null; // ningún análisis se deriva a un laboratorio

    // ── Por grupos de análisis ──
    if (grupos.length > 0) {
        const cadenas = cadenasDeAsignacion(grupos, seleccion, unir);
        const juntas = coincidencias(grupos, seleccion);
        const yaHechas = (datos.cadenas ?? []).filter((c) => c.generado);
        return (
            <div className="flex flex-col gap-3 rounded-lg border border-border bg-muted/40 p-3">
                <span className="text-[13px] font-semibold text-foreground">Generar cadena de custodia</span>
                <span className="text-xs text-muted-foreground">
                    {datos.listo
                        ? `Los análisis están en ${grupos.length === 1 ? '1 grupo' : `${grupos.length} grupos`}, según los laboratorios a los que se pueden enviar. Elige la opción de cada grupo.`
                        : datos.motivo}
                </span>

                {grupos.map((g) => (
                    <fieldset key={g.clave} className="m-0 flex flex-col gap-2 rounded-md border border-border bg-card p-3">
                        <legend className="px-1 text-[13px] font-semibold">{g.titulo} · {g.analisis.length === 1 ? '1 análisis' : `${g.analisis.length} análisis`}</legend>
                        <div className="flex flex-wrap gap-1.5">
                            {g.analisis.map((a) => <span key={a} className="rounded bg-muted px-2 py-0.5 text-xs">{a}</span>)}
                        </div>
                        <span className="text-xs font-semibold text-muted-foreground">Enviar a</span>
                        <div role="radiogroup" aria-label={`Opción del ${g.titulo.toLowerCase()}`} className="flex flex-col gap-1.5">
                            {g.opciones.map((o) => (
                                <label key={o.n} className={`flex cursor-pointer items-center gap-3 rounded-md border px-3 py-2 text-[13px] ${seleccion[g.clave] === o.n ? 'border-primary bg-primary/5' : 'border-border'}`}>
                                    <Radio checked={seleccion[g.clave] === o.n} disabled={!!generando} onChange={() => setSeleccion((s) => ({ ...s, [g.clave]: o.n }))} aria-label={`Opción ${o.n}: ${tituloDeOpcion(o)}`} />
                                    <span className="min-w-0">
                                        <span className="font-semibold">Opción {o.n}: {tituloDeOpcion(o)}</span>
                                        <span className="block text-xs text-muted-foreground">{o.principal ? 'Principal' : 'Segunda opción'}</span>
                                    </span>
                                </label>
                            ))}
                        </div>
                    </fieldset>
                ))}

                {juntas.map((j) => (
                    <div key={`${j.id_laboratorio}-${j.formato}`} role="group" className="flex flex-col gap-2 rounded-md bg-amber-50 p-3 text-amber-950">
                        <span className="text-[13px] font-semibold">{j.grupos.length === grupos.length ? 'Todos los grupos van' : 'Estos grupos van'} a {tituloDeOpcion(j)}</span>
                        <span className="text-xs">¿Cómo quieres generarlas?</span>
                        {([[true, 'Una sola cadena con todos los análisis'], [false, 'Una cadena por grupo']] as const).map(([valor, texto]) => (
                            <label key={String(valor)} className={`flex cursor-pointer items-center gap-3 rounded-md border bg-white px-3 py-2 text-[13px] ${unir === valor ? 'border-primary' : 'border-amber-200'}`}>
                                <Radio checked={unir === valor} disabled={!!generando} onChange={() => setUnir(valor)} aria-label={texto} />
                                <span className="font-semibold">{texto}</span>
                            </label>
                        ))}
                    </div>
                ))}

                <div className="flex flex-col gap-2 rounded-md bg-primary/5 p-3">
                    <span className="text-[13px] font-semibold">{cadenas.length === 1 ? 'Se generará 1 cadena' : `Se generarán ${cadenas.length} cadenas`}</span>
                    {cadenas.map((c) => (
                        <div key={`${c.id_laboratorio}-${c.formato}-${c.sufijo}`} className="text-[13px]">
                            <span className="font-semibold">{c.laboratorio}, {nombreFormato(c.formato)}{enGrupo(c.sufijo)}</span>
                            <span className="block text-xs text-muted-foreground">{analisisDeCadena(grupos, c).join(', ')}</span>
                        </div>
                    ))}
                </div>
                <div>
                    <Button size="sm" disabled={!datos.listo || !!generando} onClick={() => void generarPorGrupos()}>
                        {generando === 'grupos' ? 'Generando...' : cadenas.length === 1 ? 'Generar 1 cadena' : `Generar ${cadenas.length} cadenas`}
                    </Button>
                </div>

                {yaHechas.length > 0 && (
                    <div className="flex flex-col gap-1 text-xs text-muted-foreground">
                        <span className="font-semibold">Ya generadas</span>
                        {yaHechas.map((c) => (
                            <span key={`${c.id_laboratorio}-${c.formato}-${c.sufijo}`}>{c.laboratorio}, {nombreFormato(c.formato)}{enGrupo(c.sufijo)}: {fecha(c.actualizado)}</span>
                        ))}
                    </div>
                )}
            </div>
        );
    }

    // ── Lista de siempre: laboratorio y formato (API sin grupos) ──
    return (
        <div className="flex flex-col gap-2 rounded-lg border border-border bg-muted/40 p-3">
            <span className="text-[13px] font-semibold text-foreground">Generar cadena de custodia</span>
            <span className="text-xs text-muted-foreground">
                {datos.listo ? 'Elige el laboratorio y el formato. Si ya existe, se vuelve a hacer con los datos actuales.' : datos.motivo}
            </span>
            <ul className="m-0 flex list-none flex-col gap-2 p-0">
                {datos.opciones.map((o) => (
                    <li key={clave(o)} className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-card px-3 py-2">
                        <span className="min-w-0 text-[13px]">
                            <span className="font-semibold">{o.laboratorio}, {nombreFormato(o.formato)}</span>
                            <span className="block text-xs text-muted-foreground">
                                {o.generado && o.actualizado ? `Generada el ${fecha(o.actualizado)}` : 'Sin generar'}
                            </span>
                        </span>
                        <Button size="sm" variant="outline" disabled={!datos.listo || !!generando} onClick={() => void generar(o)}
                            aria-label={`${o.generado ? 'Regenerar' : 'Generar'} cadena de ${o.laboratorio}, ${nombreFormato(o.formato)}`}>
                            {generando === clave(o) ? 'Generando...' : o.generado ? 'Regenerar' : 'Generar'}
                        </Button>
                    </li>
                ))}
            </ul>
        </div>
    );
}
