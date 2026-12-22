import { Checkbox } from '@/components/ui/checkbox';
import type { EquiposEnmienda } from '../../services/ficha.service';
import { NOTA, SUBTITULO } from './estilos';

export const CAMPO_TERMOMETRO = (campo: string) => (campo === 'equipos_instalacion' ? 'temperatura_fc_instalacion' : 'temperatura_fc');
const ETIQUETA: Record<string, string> = { equipos: 'Equipos usados', equipos_instalacion: 'Equipos de instalación', equipos_retiro: 'Equipos de retiro' };
const conFactores = (e: { error0: number | null; error15: number | null; error30: number | null }) => [e.error0, e.error15, e.error30].some((x) => x !== null && x !== undefined);
const mideTemperatura = (e: { que_mide: string | null; tipoequipo: string | null; nombre: string }) => /temperatura|termo|multipar/i.test([e.que_mide, e.tipoequipo, e.nombre].join(' '));

interface Props {
    datos: EquiposEnmienda;
    campos: string[];
    elegidos: Record<string, number[]>;
    termometro: Record<string, number | null>;
    onElegidos: (campo: string, ids: number[]) => void;
    onTermometro: (campo: string, id: number | null) => void;
}

/** Equipos usados en el punto: los del muestreador para marcar o desmarcar, y con cuál se midió la temperatura. */
export function EquiposEditor({ datos, campos, elegidos, termometro, onElegidos, onTermometro }: Props) {
    return (
        <>
            {campos.map((campo) => {
                const ids = elegidos[campo] || [];
                const original = datos.termometros?.[campo] || null;
                const opcionesTermometro = datos.equipos.filter((e) => ids.includes(e.id_equipo) && mideTemperatura(e) && conFactores(e));
                const usados = datos.usados?.[campo] || [];
                const exigeTermometro = !!original && usados.includes(original);
                return (
                    <section key={campo} className="flex flex-col gap-2">
                        <h3 className={SUBTITULO}>{ETIQUETA[campo] || campo}</h3>
                        {!datos.equipos.length && <span className={NOTA}>El muestreador no tiene equipos registrados para este punto.</span>}
                        <div className="grid gap-x-4 gap-y-1" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))' }}>
                            {datos.equipos.map((e) => (
                                <label key={e.id_equipo} className="flex min-h-9 cursor-pointer items-center gap-2 text-[13px]">
                                    <Checkbox
                                        checked={ids.includes(e.id_equipo)}
                                        onCheckedChange={(v) => onElegidos(campo, v === true ? [...ids, e.id_equipo] : ids.filter((x) => x !== e.id_equipo))}
                                    />
                                    <span>{e.nombre}{e.codigo ? ` (${String(e.codigo).trim()})` : ''}</span>
                                </label>
                            ))}
                        </div>
                        {exigeTermometro && (
                            <fieldset className="flex flex-col gap-1 rounded-lg border border-border p-3">
                                <legend className="px-1 text-[13px] font-medium">Con cuál se midió la temperatura</legend>
                                {opcionesTermometro.length === 0 && <span className={NOTA}>Marque un equipo que mida temperatura y tenga factores de corrección.</span>}
                                {opcionesTermometro.map((e) => (
                                    <label key={e.id_equipo} className="flex min-h-9 cursor-pointer items-center gap-2 text-[13px]">
                                        <input type="radio" name={`termometro-${campo}`} checked={termometro[campo] === e.id_equipo} onChange={() => onTermometro(campo, e.id_equipo)} />
                                        <span>{e.nombre}{e.codigo ? ` (${String(e.codigo).trim()})` : ''}</span>
                                    </label>
                                ))}
                            </fieldset>
                        )}
                    </section>
                );
            })}
        </>
    );
}

/** Cambios de equipos y de termómetro para enviar al servidor. `error` trae el motivo por el que no se puede guardar. */
export function cambiosDeEquipos(idAgenda: number, datos: EquiposEnmienda, campos: string[], elegidos: Record<string, number[]>, termometro: Record<string, number | null>) {
    const cambios: Array<{ id_agendamam: number; campo: string; valor: string; antes: string | null }> = [];
    let error = '';
    const txt = (ids: number[]) => [...new Set(ids)].sort((a, b) => a - b).join(',');
    for (const campo of campos) {
        const usados = datos.usados?.[campo] || [];
        const ids = elegidos[campo] || [];
        const original = datos.termometros?.[campo] || null;
        const term = termometro[campo] || null;
        if (txt(ids) !== txt(usados)) {
            if (campo !== 'equipos_retiro' && !ids.length) error = 'Tiene que quedar al menos un equipo marcado.';
            cambios.push({ id_agendamam: idAgenda, campo, valor: txt(ids), antes: txt(usados) });
        }
        if (original && usados.includes(original) && !ids.includes(term || 0) && !error) error = 'Elija con cuál equipo se midió la temperatura.';
        if (original && term && term !== original && ids.includes(term)) cambios.push({ id_agendamam: idAgenda, campo: CAMPO_TERMOMETRO(campo), valor: String(term), antes: String(original) });
    }
    return { cambios, error };
}
