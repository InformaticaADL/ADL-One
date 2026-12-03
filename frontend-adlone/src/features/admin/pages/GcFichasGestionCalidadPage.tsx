import React, { useEffect, useMemo, useState } from 'react';
import { IconFileText, IconSearch } from '@tabler/icons-react';
import { PageHeader } from '../../../components/layout/PageHeader';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { VistaPreviaPdf } from '../components/VistaPreviaPdf';
import { HubGrid, type HubOption } from '../components/HubGrid';
import { fichasGestionCalidadService as api, type FichaGestionCalidad } from '../services/fichasGestionCalidad.service';
import type { TemaFichasGc } from '../utils/fichasGestionCalidad';

// Fichas Gestión de Calidad: los formularios OI-FoGe-Rhu. Se muestran como el panel de Equipos MAM: una columna de
// tarjetas por tema; al elegir una se abre el formulario a pantalla completa. Solo se ven: no se editan desde ADL One.

const normalizar = (t: string) => t.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

/**
 * Una ficha, armada como Muestreador Automático: a la izquierda el botón «Ver formato de ficha» y las fichas registradas
 * de ese formulario; a la derecha el documento. Todavía no se guardan fichas (no hay tabla en la base de datos), así que
 * la lista queda vacía y por ahora solo se revisa el formato.
 */
function FichaConRegistros({ ficha, tema, onBack }: { ficha: FichaGestionCalidad; tema?: TemaFichasGc; onBack: () => void }) {
    const [verFormato, setVerFormato] = useState(false);
    // Cuando exista dónde guardarlas, aquí llegarán las fichas completadas de este formulario.
    const registradas: { id: number; titulo: string; detalle: string }[] = [];

    return (
        <div className="shadcn-scope flex w-full flex-col gap-4 p-4 md:p-6 lg:h-[calc(100vh-64px)]">
            <PageHeader
                title={ficha.nombre}
                subtitle={[ficha.codigo, ficha.version, ficha.grupo].filter(Boolean).join(' · ')}
                onBack={onBack}
                breadcrumbItems={tema
                    ? [{ label: 'Fichas' }, { label: tema.etiqueta, onClick: onBack }, { label: ficha.codigo }]
                    : [{ label: 'Fichas', onClick: onBack }, { label: ficha.codigo }]}
            />
            <div className="grid min-h-0 flex-1 gap-4 lg:grid-cols-[320px_1fr]">
                {/* Izquierda: formato y fichas registradas */}
                <div className="flex min-h-0 flex-col gap-3 overflow-y-auto">
                    <section className="shrink-0 rounded-xl border border-dashed border-border bg-muted/30 p-3">
                        <p className="text-xs font-medium">Registro de fichas</p>
                        <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">
                            Las fichas que se completen con este formulario quedarán guardadas aquí. Por ahora solo se puede revisar su formato.
                        </p>
                        <Button size="sm" variant={verFormato ? 'default' : 'outline'} className="mt-2 w-full" onClick={() => setVerFormato(true)}>
                            <IconFileText size={14} /> Ver formato de ficha
                        </Button>
                    </section>

                    <section className="shrink-0 rounded-xl border border-border bg-card shadow-sm">
                        <p className="border-b border-border px-3 py-2 text-xs font-medium text-muted-foreground">
                            Fichas registradas ({registradas.length})
                        </p>
                        <div className="max-h-72 divide-y divide-border overflow-y-auto">
                            {registradas.length === 0 && <p className="p-3 text-xs text-muted-foreground">Todavía no hay fichas registradas.</p>}
                            {registradas.map((r) => (
                                <div key={r.id} className="flex flex-col gap-0.5 px-3 py-2">
                                    <span className="text-xs font-semibold">{r.titulo}</span>
                                    <span className="text-[11px] text-muted-foreground">{r.detalle}</span>
                                </div>
                            ))}
                        </div>
                    </section>
                </div>

                {/* Derecha: el documento */}
                <div className="min-h-0">
                    <VistaPreviaPdf
                        generar={async () => (verFormato
                            ? { url: URL.createObjectURL(await api.vista(ficha.id)), nombre: `${ficha.codigo}-formato.pdf` }
                            : null)}
                        clave={verFormato ? `formato-${ficha.id}` : ''}
                        aviso={verFormato ? null : 'Elija una ficha registrada o pulse «Ver formato de ficha».'}
                        className="h-full"
                    />
                </div>
            </div>
        </div>
    );
}

/** `tema`: muestra solo los formularios de ese tema (las opciones de Fichas en el menú). Sin él, todos agrupados. */
export const GcFichasGestionCalidadPage: React.FC<{ onBack: () => void; tema?: TemaFichasGc }> = ({ onBack, tema }) => {
    const [fichas, setFichas] = useState<FichaGestionCalidad[] | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [busqueda, setBusqueda] = useState('');
    const [abierta, setAbierta] = useState<FichaGestionCalidad | null>(null);

    useEffect(() => {
        let vigente = true;
        api.listar()
            .then((l) => { if (vigente) setFichas(l); })
            .catch(() => { if (vigente) setError('No se pudieron cargar las fichas.'); });
        return () => { vigente = false; };
    }, []);

    // Una tarjeta por ficha, con su tema como grupo (llegan ordenadas por tema y número).
    const opciones = useMemo<HubOption[]>(() => {
        const q = normalizar(busqueda.trim());
        return (fichas ?? [])
            .filter((f) => !tema || f.grupo === tema.grupo)
            .filter((f) => !q || normalizar(`${f.codigo} ${f.nombre} ${f.version ?? ''} ${f.grupo}`).includes(q))
            .map((f) => ({
                id: f.id,
                label: f.nombre,
                icon: <IconFileText size={20} stroke={1.75} />,
                description: [f.codigo, f.version, f.formato].filter(Boolean).join(' · '),
                // Dentro de un tema la columna lleva su nombre; sin tema, cada ficha va bajo el suyo.
                grupo: tema ? tema.etiqueta : f.grupo,
            }));
    }, [fichas, busqueda, tema]);

    if (abierta) return <FichaConRegistros ficha={abierta} tema={tema} onBack={() => setAbierta(null)} />;

    return (
        <div className="shadcn-scope w-full p-4 md:p-6">
            <PageHeader
                title={tema ? tema.etiqueta : 'Fichas'}
                subtitle={tema
                    ? `Formularios de ${tema.etiqueta.toLowerCase()} (OI-FoGe-Rhu). Solo se pueden ver.`
                    : 'Formularios de Gestión de Calidad (OI-FoGe-Rhu), ordenados por tema. Solo se pueden ver.'}
                onBack={onBack}
                breadcrumbItems={tema ? [{ label: 'Fichas' }, { label: tema.etiqueta }] : [{ label: 'Fichas' }]}
            />
            {error && <p className="rounded-lg bg-destructive/10 px-4 py-3 text-sm text-destructive">{error}</p>}
            <div className="relative mb-4 max-w-md">
                <IconSearch size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                <Input value={busqueda} onChange={(e) => setBusqueda(e.target.value)} placeholder="Buscar por código, nombre o tema…" className="pl-9" />
            </div>
            {fichas === null && !error ? (
                <p className="text-sm text-muted-foreground">Cargando…</p>
            ) : (
                <HubGrid
                    options={opciones}
                    onNavigate={(id) => setAbierta((fichas ?? []).find((f) => f.id === id) ?? null)}
                    emptyText={busqueda ? 'Ningún formulario coincide con la búsqueda.' : 'No hay fichas cargadas.'}
                />
            )}
        </div>
    );
};

export default GcFichasGestionCalidadPage;
