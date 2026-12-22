import { useEffect, useState } from 'react';
import { fichaService, type HistorialEnviosData } from '../../services/ficha.service';
import { cn } from '@/lib/utils';
import { LISTA, LISTA_FILA, NOTA, PILL, PILL_BASE, SUBTITULO } from './estilos';

const fechaHora = (f: string) => {
    const d = new Date(f);
    // La base guarda las fechas del registro en UTC: el navegador las muestra en hora de Chile
    return Number.isNaN(d.getTime()) ? '' : d.toLocaleString('es-CL', { timeZone: 'America/Santiago', dateStyle: 'short', timeStyle: 'short' });
};
const ESTADO: Record<string, { texto: string; tono: keyof typeof PILL }> = {
    ENVIADO: { texto: 'Enviado', tono: 'exito' },
    FALLIDO: { texto: 'No se pudo enviar', tono: 'peligro' },
    BLOQUEADO: { texto: 'Bloqueado', tono: 'alerta' },
};

/** Envíos del FoMa al cliente de esta visita: cuándo, quién, qué archivos y a quién; y los cambios hechos después de subir el muestreo. */
export function HistorialEnvios({ idFicha, correlativo, recargar, titulo = 'Envíos al cliente' }: { idFicha: number; correlativo: string; recargar: number; titulo?: string }) {
    const [datos, setDatos] = useState<HistorialEnviosData | null>(null);
    const [error, setError] = useState(false);
    const [abierto, setAbierto] = useState<number | null>(null);

    useEffect(() => {
        let vigente = true;
        setError(false);
        fichaService.getHistorialEnvios(idFicha, correlativo)
            .then((d) => { if (vigente) setDatos(d); })
            .catch(() => { if (vigente) setError(true); });
        return () => { vigente = false; };
    }, [idFicha, correlativo, recargar]);

    return (
        <div className="flex flex-col gap-2">
            <h3 className={SUBTITULO}>{titulo}</h3>
            {error && <span className="text-[13px] text-destructive" role="alert">No se pudo leer el historial de envíos.</span>}
            {!error && !datos && <span className={NOTA} role="status">Leyendo el historial…</span>}
            {datos && datos.envios.length === 0 && <span className={NOTA}>Aún no se ha enviado nada al cliente.</span>}
            {datos && datos.envios.length > 0 && (
                <ul className={LISTA}>
                    {datos.envios.map((e) => {
                        const est = ESTADO[e.estado] || { texto: e.estado, tono: 'neutro' as const };
                        const abre = abierto === e.id_envio_doc;
                        const rebotados = e.destinatarios.filter((d) => d.resultado === 'REBOTADO');
                        return (
                            <li key={e.id_envio_doc} className="px-4 py-2.5 text-sm [&+&]:border-t [&+&]:border-border">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                    <div className="flex flex-wrap items-center gap-2">
                                        <span className="font-medium">{fechaHora(e.fecha)}</span>
                                        <span className={cn(PILL_BASE, PILL[est.tono])}>{est.texto}</span>
                                        {e.numero_enmienda ? <span className={cn(PILL_BASE, PILL.neutro)}>Enmienda {e.numero_enmienda}</span> : null}
                                        {e.modo === 'PRUEBA' && <span className={cn(PILL_BASE, PILL.alerta)}>Modo prueba</span>}
                                        {rebotados.length > 0 && <span className={cn(PILL_BASE, PILL.peligro)}>No entregado a {rebotados.length === 1 ? rebotados[0].correo : `${rebotados.length} destinatarios`}</span>}
                                        <span className={NOTA}>{e.usuario || 'Sin nombre'}, desde {e.origen === 'ADLONE' ? 'ADL ONE' : 'ADL SAMPLING'}</span>
                                    </div>
                                    <button type="button" className="text-[13px] text-primary underline-offset-2 hover:underline" aria-expanded={abre} onClick={() => setAbierto(abre ? null : e.id_envio_doc)}>
                                        {abre ? 'Ocultar detalle' : 'Ver detalle'}
                                    </button>
                                </div>
                                {abre && (
                                    <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-[13px]">
                                        {e.asunto && (<><dt className="text-muted-foreground">Asunto</dt><dd className="m-0 break-words">{e.asunto}</dd></>)}
                                        <dt className="text-muted-foreground">Adjuntos</dt>
                                        <dd className="m-0 break-all">{e.adjuntos.length ? e.adjuntos.map((a) => a.nombre).join(', ') : 'Sin datos'}</dd>
                                        <dt className="text-muted-foreground">Cliente</dt>
                                        <dd className="m-0 break-all">{e.destinatarios.filter((d) => d.cliente).map((d) => d.correo).join(', ') || 'Sin datos'}</dd>
                                        <dt className="text-muted-foreground">Equipo ADL</dt>
                                        <dd className="m-0 break-all">{e.destinatarios.filter((d) => !d.cliente).map((d) => `${d.tipo === 'Cc' ? 'copia' : 'para'}: ${d.correo}`).join(', ') || 'Sin datos'}</dd>
                                        {rebotados.length > 0 && (<><dt className="text-muted-foreground">No entregado</dt><dd className="m-0 break-words text-destructive">{rebotados.map((d) => `${d.correo}${d.detalle ? `: ${d.detalle}` : ''}`).join('; ')}</dd></>)}
                                        {e.error && (<><dt className="text-muted-foreground">Error</dt><dd className="m-0 text-destructive">{e.error}</dd></>)}
                                    </dl>
                                )}
                            </li>
                        );
                    })}
                </ul>
            )}
            {datos && datos.cambios.length > 0 && (
                <>
                    <h3 className={cn(SUBTITULO, 'mt-2')}>Cambios después de subir el muestreo</h3>
                    <ul className={LISTA}>
                        {datos.cambios.map((c) => (
                            <li key={c.id_cambio} className={LISTA_FILA}>
                                <span>
                                    <span className="font-medium">{c.entidad === 'COORDENADAS' ? 'Coordenadas' : c.campo || c.entidad}</span>
                                    <span className={NOTA}>{c.valor_anterior || c.valor_nuevo ? ` · ${c.valor_anterior ?? 'vacío'} → ${c.valor_nuevo ?? 'vacío'}` : ''}</span>
                                </span>
                                <span className={NOTA}>{fechaHora(c.fecha)} · {c.usuario || 'Sin nombre'}{c.numero_enmienda ? ` · Enmienda ${c.numero_enmienda}` : ''}</span>
                            </li>
                        ))}
                    </ul>
                </>
            )}
        </div>
    );
}
