// Generar o regenerar cadenas de custodia eligiendo laboratorio y formato (las mismas opciones que en ADL SAMPLING).
import { useCallback, useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { useToast } from '../../../contexts/ToastContext';
import { fichaService, type CadenasDeMuestreo, type OpcionCadena } from '../services/ficha.service';

const nombreFormato = (formato: OpcionCadena['formato']) => (formato === 'hidrolab' ? 'formato Hidrolab' : 'formato ADL');
const clave = (o: OpcionCadena) => `${o.id_laboratorio}-${o.formato}`;

export default function CadenasGenerar({ idAgendamam, onGenerada }: { idAgendamam: number; onGenerada: () => void | Promise<void> }) {
    const { showToast } = useToast();
    const [datos, setDatos] = useState<CadenasDeMuestreo | null>(null);
    const [error, setError] = useState(false);
    const [generando, setGenerando] = useState<string | null>(null);

    const cargar = useCallback(async () => {
        try {
            setDatos(await fichaService.getCadenasOpciones(idAgendamam));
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

    if (error) {
        return (
            <div role="alert" className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                No se pudieron leer las opciones de cadena de custodia.
                <Button size="sm" variant="outline" onClick={() => void cargar()}>Reintentar</Button>
            </div>
        );
    }
    if (!datos?.opciones.length) return null; // ningún análisis se deriva a un laboratorio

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
                                {o.generado && o.actualizado ? `Generada el ${new Date(o.actualizado).toLocaleString('es-CL', { dateStyle: 'short', timeStyle: 'short' })}` : 'Sin generar'}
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
