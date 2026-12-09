import React, { useEffect, useState } from 'react';
import { IconFileText, IconSearch, IconX, IconChevronRight, IconChevronDown, IconUserPlus, IconSchool, IconListCheck, IconCertificate, IconEye, IconShieldCheck } from '@tabler/icons-react';
import { PageHeader } from '../../../components/layout/PageHeader';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { cn } from '@/lib/utils';
import { VistaPreviaPdf } from '../components/VistaPreviaPdf';
import { fichasGestionCalidadService as api, type FichaGestionCalidad, type CoincidenciaFicha } from '../services/fichasGestionCalidad.service';
import { TEMAS_FICHAS_GC, type TemaFichasGc } from '../utils/fichasGestionCalidad';
import { contratacionesService as contratacionesApi, type RegistroFormulario } from '../services/contrataciones.service';

// Fichas Gestión de Calidad: los formularios OI-FoGe-Rhu. Se muestran como el panel de Equipos MAM: una columna de
// tarjetas por tema; al elegir una se abre el formulario a pantalla completa. Solo se ven: no se editan desde ADL One.

const normalizar = (t: string) => t.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

const fechaCorta = (s: string | null | undefined) => (s ? `${s.slice(8, 10)}-${s.slice(5, 7)}-${s.slice(0, 4)}` : '');
const claveRegistro = (r: RegistroFormulario) => `${r.id_contratacion}:${r.paso}:${r.instancia}`;

/**
 * El contenido de una ficha (sin encabezado): a la izquierda el botón «Ver formato» y las fichas registradas de ese
 * formulario (de los procesos de Contrataciones, esquema rhu); a la derecha el documento. Se usa a pantalla completa
 * (FichaConRegistros) y dentro de un pop-up (FichaPopup).
 */
function ContenidoFicha({ ficha, className }: { ficha: FichaGestionCalidad; className?: string }) {
    // Se muestra el formato de la ficha de entrada (sin tener que pulsar «Ver formato»).
    const [verFormato, setVerFormato] = useState(true);
    // «OI-FoGe-Rhu-43» → «Rhu-43», el código con que Contrataciones guarda las fichas.
    const codigoRhu = /Rhu-\d{2}$/.exec(ficha.codigo)?.[0] ?? null;
    // Sin código Rhu no hay qué buscar: la lista parte vacía.
    const [registradas, setRegistradas] = useState<RegistroFormulario[] | null>(codigoRhu ? null : []);
    const [errorRegistros, setErrorRegistros] = useState<string | null>(null);
    const [elegida, setElegida] = useState<RegistroFormulario | null>(null);

    useEffect(() => {
        if (!codigoRhu) return;
        let vigente = true;
        contratacionesApi.registros(codigoRhu)
            .then((l) => { if (vigente) setRegistradas(l); })
            .catch((e) => {
                if (!vigente) return;
                setRegistradas([]);
                setErrorRegistros((e as { response?: { data?: { message?: string } } })?.response?.data?.message || 'No se pudieron leer las fichas registradas.');
            });
        return () => { vigente = false; };
    }, [codigoRhu]);

    // Qué se muestra de una ficha registrada: su documento firmado, o el PDF generado si se llenó en ADL One.
    const verible = (r: RegistroFormulario) => !!r.documento || (r.digital && r.estado === 'COMPLETO');
    const elegir = (r: RegistroFormulario) => { setElegida(r); setVerFormato(false); };

    return (
            <div className={cn('grid min-h-0 flex-1 gap-4 lg:grid-cols-[320px_1fr]', className)}>
                {/* Izquierda: formato y fichas registradas */}
                <div className="flex min-h-0 flex-col gap-3 overflow-y-auto">
                    <section className="shrink-0 rounded-xl border border-dashed border-border bg-muted/30 p-3">
                        <p className="text-xs font-medium">Registro de fichas</p>
                        <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">
                            Las fichas de este formulario que se registran en los procesos de Contrataciones. Elija una para ver su documento firmado.
                        </p>
                        <Button size="sm" variant={verFormato ? 'default' : 'outline'} className="mt-2 w-full" onClick={() => { setVerFormato(true); setElegida(null); }}>
                            <IconFileText size={14} /> Ver formato de ficha
                        </Button>
                    </section>

                    <section className="flex min-h-0 shrink-0 flex-col rounded-xl border border-border bg-card shadow-sm">
                        <p className="border-b border-border px-3 py-2 text-xs font-medium text-muted-foreground">
                            Fichas registradas ({registradas?.length ?? '…'})
                        </p>
                        <div className="max-h-[50vh] divide-y divide-border overflow-y-auto">
                            {registradas === null && <p className="p-3 text-xs text-muted-foreground">Cargando…</p>}
                            {errorRegistros && <p className="m-2 rounded-md bg-warning/10 p-2 text-xs">{errorRegistros}</p>}
                            {registradas?.length === 0 && !errorRegistros && (
                                <p className="p-3 text-xs text-muted-foreground">
                                    {codigoRhu ? 'Todavía no hay fichas registradas de este formulario.' : 'Este formulario no se registra en Contrataciones.'}
                                </p>
                            )}
                            {registradas?.map((r) => {
                                const sel = elegida && claveRegistro(elegida) === claveRegistro(r);
                                const instancia = r.paso === 11 ? ` · año ${r.instancia}` : r.paso >= 4 ? ` · ronda ${r.instancia}` : '';
                                return (
                                    <button key={claveRegistro(r)} type="button" onClick={() => elegir(r)}
                                        className={`flex w-full flex-col gap-0.5 px-3 py-2 text-left transition-colors hover:bg-muted/50 ${sel ? 'bg-primary/5' : ''}`}>
                                        <span className="flex items-center justify-between gap-2">
                                            <span className="truncate text-xs font-semibold">{r.nombre}</span>
                                            <span className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-medium ${r.estado === 'COMPLETO' ? 'bg-success/15 text-success' : 'bg-muted text-muted-foreground'}`}>
                                                {r.estado === 'COMPLETO' ? 'Completa' : 'Borrador'}
                                            </span>
                                        </span>
                                        <span className="text-[11px] text-muted-foreground">
                                            {r.cargo} · paso {r.paso}{instancia} · {fechaCorta(r.fecha_completado ?? r.fecha_modificacion)}
                                        </span>
                                        <span className="text-[11px] text-muted-foreground">
                                            {r.documento ? 'Con documento firmado' : r.digital && r.estado === 'COMPLETO' ? 'Llenada en ADL One' : 'Sin documento subido'}
                                        </span>
                                    </button>
                                );
                            })}
                        </div>
                    </section>
                </div>

                {/* Derecha: el documento */}
                <div className="min-h-0">
                    <VistaPreviaPdf
                        generar={async () => {
                            if (verFormato) return { url: URL.createObjectURL(await api.vista(ficha.id)), nombre: `${ficha.codigo}-formato.pdf` };
                            if (elegida?.documento) return { url: await contratacionesApi.documentoUrl(elegida.id_contratacion, elegida.documento), nombre: `${ficha.codigo} ${elegida.nombre}.pdf` };
                            if (elegida && codigoRhu && verible(elegida)) return { url: await contratacionesApi.pdfUrl(elegida.id_contratacion, codigoRhu, elegida.paso), nombre: `${ficha.codigo} ${elegida.nombre}.pdf` };
                            return null;
                        }}
                        clave={verFormato ? `formato-${ficha.id}` : elegida && verible(elegida) ? `registro-${claveRegistro(elegida)}-${elegida.documento ?? 'gen'}` : ''}
                        aviso={verFormato || (elegida && verible(elegida)) ? null
                            : elegida ? 'Esta ficha todavía no tiene su documento firmado. Súbalo desde el proceso en Contrataciones.'
                                : 'Elija una ficha registrada o pulse «Ver formato de ficha».'}
                        className="h-full"
                    />
                </div>
            </div>
    );
}

/** Una ficha a pantalla completa (con encabezado y migas). */
export function FichaConRegistros({ ficha, tema, onBack, migas }: {
    ficha: FichaGestionCalidad; tema?: TemaFichasGc; onBack: () => void;
    migas?: { label: string; onClick?: () => void }[];
}) {
    return (
        <div className="shadcn-scope flex w-full flex-col gap-4 p-4 md:p-6 lg:h-[calc(100vh-64px)]">
            <PageHeader
                title={ficha.nombre}
                subtitle={[ficha.codigo, ficha.version, ficha.grupo].filter(Boolean).join(' · ')}
                onBack={onBack}
                breadcrumbItems={migas ?? (tema
                    ? [{ label: 'Fichas' }, { label: tema.etiqueta, onClick: onBack }, { label: ficha.codigo }]
                    : [{ label: 'Fichas', onClick: onBack }, { label: ficha.codigo }])}
            />
            <ContenidoFicha ficha={ficha} />
        </div>
    );
}

/** La ficha en un pop-up (ventana): el formato y sus fichas registradas, sin salir de donde se estaba. */
function FichaPopup({ ficha, onClose }: { ficha: FichaGestionCalidad | null; onClose: () => void }) {
    return (
        <Dialog open={!!ficha} onOpenChange={(o) => { if (!o) onClose(); }}>
            <DialogContent className="shadcn-scope flex h-[92vh] w-[96vw] max-w-5xl flex-col gap-3 sm:max-w-5xl">
                <DialogHeader>
                    <DialogTitle>{ficha ? ficha.nombre : ''}</DialogTitle>
                    <DialogDescription>{ficha ? [ficha.codigo, ficha.version, ficha.grupo].filter(Boolean).join(' · ') : ''}</DialogDescription>
                </DialogHeader>
                {ficha && <ContenidoFicha key={ficha.id} ficha={ficha} className="min-h-0 flex-1" />}
            </DialogContent>
        </Dialog>
    );
}

// Ícono de cada tema en el panel de Fichas.
const ICONO_TEMA: Record<string, React.ReactNode> = {
    'gc-fichas-contratacion': <IconUserPlus size={20} stroke={1.75} />,
    'gc-fichas-capacitacion': <IconSchool size={20} stroke={1.75} />,
    'gc-fichas-entrenamiento': <IconListCheck size={20} stroke={1.75} />,
    'gc-fichas-competencias': <IconCertificate size={20} stroke={1.75} />,
    'gc-fichas-supervision': <IconEye size={20} stroke={1.75} />,
    'gc-fichas-seguridad': <IconShieldCheck size={20} stroke={1.75} />,
};

// Igual que `normalizar` pero sin cambiar el largo (á→a letra por letra), para ubicar lo buscado dentro del texto con tildes.
const planoMismoLargo = (t: string) => t.replace(/[^ -~]/g, (c) => {
    const b = normalizar(c);
    return b.length === c.length ? b : c;
}).toLowerCase();

/** `texto` con cada aparición de `q` resaltada (sin distinguir mayúsculas ni tildes). */
function Resaltado({ texto, q }: { texto: string; q: string }) {
    const buscado = normalizar(q.trim());
    if (!buscado) return <>{texto}</>;
    const plano = planoMismoLargo(texto);
    const partes: React.ReactNode[] = [];
    let desde = 0;
    for (let i = plano.indexOf(buscado); i !== -1; i = plano.indexOf(buscado, i + buscado.length)) {
        partes.push(texto.slice(desde, i), <mark key={i} className="rounded-sm bg-amber-200/70 px-0.5 text-foreground dark:bg-amber-400/30">{texto.slice(i, i + buscado.length)}</mark>);
        desde = i + buscado.length;
    }
    partes.push(texto.slice(desde));
    return <>{partes}</>;
}

const MIN_CONTENIDO = 3; // letras mínimas para buscar dentro de los documentos

/**
 * Búsqueda general: por código, nombre o tema (al instante, con la lista ya cargada) y dentro del contenido de cada
 * formulario (en el servidor, después de una pausa al escribir). Cada formulario aparece una vez, bajo su tema.
 */
function ResultadosBusqueda({ fichas, q, onAbrir }: { fichas: FichaGestionCalidad[]; q: string; onAbrir: (f: FichaGestionCalidad) => void }) {
    const [contenido, setContenido] = useState<{ q: string; items: CoincidenciaFicha[] } | null>(null);
    const [errorContenido, setErrorContenido] = useState<string | null>(null);
    const consulta = q.trim();
    const buscaContenido = normalizar(consulta).length >= MIN_CONTENIDO;

    useEffect(() => {
        if (!buscaContenido) return;
        const ctrl = new AbortController();
        const t = window.setTimeout(() => {
            setErrorContenido(null);
            api.buscar(consulta, ctrl.signal)
                .then((items) => { setContenido({ q: consulta, items }); setErrorContenido(null); })
                .catch((e) => { if (!ctrl.signal.aborted && e?.name !== 'CanceledError') setErrorContenido('No se pudo buscar dentro de los formularios.'); });
        }, 300);
        return () => { window.clearTimeout(t); ctrl.abort(); };
    }, [consulta, buscaContenido]);

    const buscando = buscaContenido && contenido?.q !== consulta && !errorContenido;
    const enContenido = new Map((buscaContenido && contenido?.q === consulta ? contenido.items : []).map((c) => [c.id, c]));
    const qn = normalizar(consulta);
    const filas = fichas
        .map((f) => ({ f, enDatos: normalizar(`${f.codigo} ${f.nombre} ${f.version ?? ''} ${f.grupo}`).includes(qn), doc: enContenido.get(f.id) }))
        .filter((r) => r.enDatos || r.doc);

    const etiquetaTema = (grupo: string) => TEMAS_FICHAS_GC.find((t) => t.grupo === grupo)?.etiqueta ?? grupo;
    const grupos: { tema: string; filas: typeof filas }[] = [];
    for (const r of filas) {
        const tema = etiquetaTema(r.f.grupo);
        const g = grupos.find((x) => x.tema === tema);
        if (g) g.filas.push(r); else grupos.push({ tema, filas: [r] });
    }

    return (
        <div className="mt-4">
            <p className="mb-3 text-xs text-muted-foreground" aria-live="polite">
                {buscando ? 'Buscando dentro de los formularios…'
                    : `${filas.length} ${filas.length === 1 ? 'formulario' : 'formularios'} con «${consulta}»`
                    + (buscaContenido ? ' en su nombre o en su contenido.' : ` en su código o nombre. Escriba al menos ${MIN_CONTENIDO} letras para buscar también dentro de los documentos.`)}
            </p>
            {errorContenido && <p className="mb-3 rounded-lg bg-destructive/10 px-4 py-2 text-xs text-destructive">{errorContenido}</p>}
            {filas.length === 0 && !buscando ? (
                <Card className="bg-muted/40 p-5"><p className="text-center text-sm text-muted-foreground">Ningún formulario coincide con la búsqueda.</p></Card>
            ) : (
                <div className="grid items-start gap-x-6 gap-y-6 lg:grid-cols-2">
                    {grupos.map((g) => (
                        <div key={g.tema}>
                            <h3 className="mb-2 px-0.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{g.tema}</h3>
                            <Card className="divide-y divide-border overflow-hidden p-0">
                                {g.filas.map(({ f, doc }) => (
                                    <button key={f.id} type="button" onClick={() => onAbrir(f)}
                                        className="group flex w-full items-start gap-3 px-4 py-2.5 text-left transition-colors hover:bg-muted/60">
                                        <div className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                                            <IconFileText size={20} stroke={1.75} />
                                        </div>
                                        <div className="min-w-0 flex-1">
                                            <p className="text-sm font-semibold leading-tight text-foreground"><Resaltado texto={f.nombre} q={consulta} /></p>
                                            <p className="text-xs leading-snug text-muted-foreground">
                                                <Resaltado texto={[f.codigo, f.version].filter(Boolean).join(' · ')} q={consulta} />
                                                {doc && <> · {doc.veces} {doc.veces === 1 ? 'vez' : 'veces'} en el documento</>}
                                            </p>
                                            {doc && (
                                                <p className="mt-1 line-clamp-2 rounded-md bg-muted/50 px-2 py-1 text-xs leading-relaxed text-muted-foreground">
                                                    <Resaltado texto={doc.extracto} q={consulta} />
                                                </p>
                                            )}
                                        </div>
                                        <IconChevronRight size={16} className="mt-0.5 shrink-0 text-muted-foreground/60 transition-transform duration-150 group-hover:translate-x-0.5 group-hover:text-foreground" />
                                    </button>
                                ))}
                            </Card>
                        </div>
                    ))}
                </div>
            )}
        </div>
    );
}

/** Un tema desplegable: al pulsarlo muestra sus fichas debajo; cada ficha abre el pop-up. */
const TemaAcordeon: React.FC<{
    tema: TemaFichasGc; fichas: FichaGestionCalidad[] | null; abierto: boolean; onAlternar: () => void; onFicha: (f: FichaGestionCalidad) => void;
}> = ({ tema, fichas, abierto, onAlternar, onFicha }) => {
    const formas = (fichas ?? []).filter((f) => f.grupo === tema.grupo);
    return (
        <div className="overflow-hidden rounded-lg border border-border">
            <button type="button" onClick={onAlternar} aria-expanded={abierto}
                className={cn('flex w-full items-center gap-3 px-3 py-2.5 text-left transition-colors hover:bg-muted/60', abierto && 'bg-muted/40')}>
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">{ICONO_TEMA[tema.id] ?? <IconFileText size={20} stroke={1.75} />}</span>
                <span className="min-w-0 flex-1">
                    <span className="block text-sm font-semibold leading-tight">{tema.etiqueta}</span>
                    <span className="block text-xs text-muted-foreground">{fichas === null ? 'Cargando…' : `${formas.length} ${formas.length === 1 ? 'formulario' : 'formularios'} OI-FoGe-Rhu`}</span>
                </span>
                <IconChevronDown size={18} className={cn('shrink-0 text-muted-foreground transition-transform', abierto && 'rotate-180')} />
            </button>
            {abierto && (
                <div className="divide-y divide-border border-t border-border bg-background">
                    {formas.length === 0 && <p className="px-4 py-3 text-xs text-muted-foreground">Este tema no tiene formularios cargados.</p>}
                    {formas.map((f) => (
                        <button key={f.id} type="button" onClick={() => onFicha(f)}
                            className="group flex w-full items-start gap-3 px-4 py-2.5 text-left transition-colors hover:bg-muted/60">
                            <IconFileText size={18} stroke={1.75} className="mt-0.5 shrink-0 text-primary" />
                            <span className="min-w-0 flex-1">
                                <span className="block text-sm font-medium leading-tight">{f.nombre}</span>
                                <span className="block text-xs text-muted-foreground">{[f.codigo, f.version, f.formato].filter(Boolean).join(' · ')}</span>
                            </span>
                            <IconChevronRight size={16} className="mt-0.5 shrink-0 text-muted-foreground/60 transition-transform group-hover:translate-x-0.5 group-hover:text-foreground" />
                        </button>
                    ))}
                </div>
            )}
        </div>
    );
};

/**
 * Panel de Fichas (va dentro de Contrataciones › Información General): buscador general + temas desplegables (acordeón);
 * al abrir un tema se ven sus formularios debajo, y al pulsar uno se abre en un pop-up. Autónomo: maneja su propio pop-up.
 */
export const PanelFichas: React.FC = () => {
    const [fichas, setFichas] = useState<FichaGestionCalidad[] | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [busqueda, setBusqueda] = useState('');
    const [temaAbierto, setTemaAbierto] = useState<string | null>(null);
    const [fichaPop, setFichaPop] = useState<FichaGestionCalidad | null>(null);

    useEffect(() => {
        let vigente = true;
        api.listar()
            .then((l) => { if (vigente) setFichas(l); })
            .catch(() => { if (vigente) setError('No se pudieron cargar las fichas.'); });
        return () => { vigente = false; };
    }, []);

    return (
        <section className="rounded-xl border border-border bg-card p-4">
            <div className="mb-3">
                <h3 className="text-sm font-semibold">Fichas de Gestión de Calidad</h3>
                <p className="text-xs text-muted-foreground">Formularios OI-FoGe-Rhu, por tema. Busque en todas o abra un tema; pulse una ficha para verla en una ventana.</p>
            </div>
            {error && <p className="mb-3 rounded-lg bg-destructive/10 px-4 py-3 text-sm text-destructive">{error}</p>}
            <div className="relative mb-4 max-w-xl">
                <IconSearch size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                <Input
                    value={busqueda}
                    onChange={(e) => setBusqueda(e.target.value)}
                    onKeyDown={(e) => { if (e.key === 'Escape') setBusqueda(''); }}
                    placeholder="Buscar en todas las fichas: código, nombre o contenido…"
                    aria-label="Buscar en todas las fichas"
                    className="pl-9 pr-9"
                />
                {busqueda && (
                    <button type="button" onClick={() => setBusqueda('')} aria-label="Limpiar búsqueda"
                        className="absolute right-2 top-1/2 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded text-muted-foreground hover:bg-muted hover:text-foreground">
                        <IconX size={14} />
                    </button>
                )}
            </div>
            {busqueda.trim() && fichas
                ? <ResultadosBusqueda fichas={fichas} q={busqueda} onAbrir={setFichaPop} />
                : (
                    <div className="flex flex-col gap-2">
                        {TEMAS_FICHAS_GC.map((t) => (
                            <TemaAcordeon key={t.id} tema={t} fichas={fichas}
                                abierto={temaAbierto === t.id}
                                onAlternar={() => setTemaAbierto((v) => (v === t.id ? null : t.id))}
                                onFicha={setFichaPop} />
                        ))}
                    </div>
                )}
            <FichaPopup ficha={fichaPop} onClose={() => setFichaPop(null)} />
        </section>
    );
};
