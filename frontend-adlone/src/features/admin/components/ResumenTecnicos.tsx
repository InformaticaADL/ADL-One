import React, { useMemo } from 'react';
import { IconUserCheck, IconUserExclamation, IconTrendingUp, IconAlertTriangle } from '@tabler/icons-react';
import { cn } from '@/lib/utils';

interface Tecnico { competencias_json?: string }
interface Competencia { id_competencia: number; nombre_competencia: string; activo?: string }

const parse = (m: Tecnico): { nombre: string; activo: string }[] => {
    try { return JSON.parse(m.competencias_json || '[]'); } catch { return []; }
};

const Cuadro: React.FC<{ icon: React.ReactNode; titulo: string; tono: string; children: React.ReactNode }> = ({ icon, titulo, tono, children }) => (
    <div className="flex min-w-0 flex-1 flex-col gap-1 rounded-xl border border-border bg-card px-3 py-2">
        <div className="flex items-center gap-1.5">
            <span className={cn('flex h-5 w-5 shrink-0 items-center justify-center rounded-md', tono)}>{icon}</span>
            <span className="truncate text-[11px] font-medium text-muted-foreground">{titulo}</span>
        </div>
        {children}
    </div>
);

/**
 * Cuadros de resumen de la pantalla de Técnicos: cuántos tienen competencias y cuántos no, las competencias más usadas
 * y las que no se usan. Cuenta solo las competencias habilitadas (competencias_json ya viene filtrado) de los técnicos
 * recibidos (sin las bases/sedes), y cruza con el catálogo activo para saber cuáles no tiene nadie.
 */
export const ResumenTecnicos: React.FC<{ tecnicos: Tecnico[]; catalogo: Competencia[] }> = ({ tecnicos, catalogo }) => {
    const r = useMemo(() => {
        const total = tecnicos.length;
        let con = 0;
        const uso = new Map<string, number>();
        for (const t of tecnicos) {
            const comps = parse(t).filter((c) => c.activo === 'S');
            if (comps.length) con++;
            for (const c of comps) uso.set(c.nombre, (uso.get(c.nombre) || 0) + 1);
        }
        const activas = catalogo.filter((c) => c.activo === 'S' || c.activo === undefined);
        const ranking = activas
            .map((c) => ({ nombre: c.nombre_competencia, n: uso.get(c.nombre_competencia) || 0 }))
            .sort((a, b) => b.n - a.n || a.nombre.localeCompare(b.nombre, 'es'));
        const usadas = ranking.filter((x) => x.n > 0);
        const sinUso = ranking.filter((x) => x.n === 0);
        return { total, con, sin: total - con, maxUso: usadas[0]?.n || 0, top: usadas.slice(0, 3), sinUso };
    }, [tecnicos, catalogo]);

    return (
        <div className="mb-3 grid grid-cols-2 gap-2 xl:grid-cols-4">
            <Cuadro icon={<IconUserCheck size={13} />} titulo="Técnicos con competencias" tono="bg-success/15 text-success">
                <p className="text-xl font-bold leading-tight tabular-nums text-foreground">{r.con}<span className="text-xs font-normal text-muted-foreground"> / {r.total}</span></p>
            </Cuadro>

            <Cuadro icon={<IconUserExclamation size={13} />} titulo="Técnicos sin competencias" tono="bg-warning/15 text-warning">
                <p className="text-xl font-bold leading-tight tabular-nums text-foreground">{r.sin}</p>
            </Cuadro>

            <Cuadro icon={<IconTrendingUp size={13} />} titulo="Competencias más usadas" tono="bg-primary/10 text-primary">
                {r.top.length === 0 ? (
                    <p className="text-xs text-muted-foreground">Ninguna asignada.</p>
                ) : (
                    <ul className="flex flex-col gap-0.5">
                        {r.top.map((c) => (
                            <li key={c.nombre} className="flex items-center gap-1.5 text-[11px]" title={c.nombre}>
                                <span className="h-1 flex-1 overflow-hidden rounded-full bg-muted">
                                    <span className="block h-full rounded-full bg-primary" style={{ width: `${r.maxUso ? (c.n / r.maxUso) * 100 : 0}%` }} />
                                </span>
                                <span className="w-4 shrink-0 text-right tabular-nums font-medium text-foreground">{c.n}</span>
                                <span className="min-w-0 max-w-[8rem] shrink truncate text-muted-foreground">{c.nombre}</span>
                            </li>
                        ))}
                    </ul>
                )}
            </Cuadro>

            <Cuadro icon={<IconAlertTriangle size={13} />} titulo="Competencias sin uso" tono="bg-muted text-muted-foreground">
                <p className="text-xl font-bold leading-tight tabular-nums text-foreground">{r.sinUso.length}</p>
                {r.sinUso.length > 0 && (
                    <p className="line-clamp-1 text-[10px] text-muted-foreground" title={r.sinUso.map((x) => x.nombre).join('\n')}>
                        {r.sinUso.map((x) => x.nombre).join(' · ')}
                    </p>
                )}
            </Cuadro>
        </div>
    );
};

export default ResumenTecnicos;
