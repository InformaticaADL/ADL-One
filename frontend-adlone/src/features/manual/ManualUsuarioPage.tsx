import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
    IconRocket, IconInbox, IconClipboardList, IconTool, IconShieldCheck, IconUserPlus, IconDna2, IconReceipt2,
    IconHeartbeat, IconSettingsCog, IconBook, IconSearch, IconX, IconArrowLeft, IconArrowRight, IconRoute, IconUsers,
    IconCheck, IconBulb, IconHelpCircle, IconChevronDown, IconCircleCheck, IconLayoutGrid, IconListCheck,
} from '@tabler/icons-react';
import { Switch } from '@/components/ui/switch';
import { cn } from '@/lib/utils';
import { useAuth } from '../../contexts/AuthContext';
import { useNavStore } from '../../store/navStore';
import { esAreaSistemaCalidad, esAreaCalidad } from '../admin/utils/areasRoles';
import { equipoVisible, PANTALLAS_EQUIPOS } from '../admin/utils/equiposVisibles';
import fondo from '../../assets/images/fondo-login.png';
import manual from './manual.json';

// Manual de usuario de ADL One. Un solo manual (manual.json) filtrado según lo que puede usar quien lo abre: cada
// pantalla dice qué permiso la habilita, con la misma regla que el menú. Para corregir o agregar contenido se edita
// manual.json; aquí solo está la presentación.
//
// Dos vistas: la portada (buscador y capítulos como tarjetas) y la lectura de UNA pantalla a la vez, con su capítulo
// al costado, los pasos como línea de tiempo que se van marcando y «Anterior / Siguiente». Cada capítulo tiene un
// color de la paleta de acentos de ADL One (los mismos de las categorías, que cambian con el tema claro u oscuro).

/**
 * Quién ve una pantalla del manual.
 * · pantallas: las pantallas de ADL One que documenta (ids del menú). Se muestra solo si alguna está en el menú del
 *   usuario: así el manual enseña exactamente lo que su menú le deja abrir.
 * · permisos: además (o sin `pantallas`, en su lugar), alguno de estos permisos: lo que pide la pantalla por dentro.
 * · calidad: ver el sistema de calidad (Gestión de Calidad o Informática, sin Calidad MAM), por rol.
 * · areaCalidad: ser de cualquier área de Gestión de Calidad, MAM incluida (o Informática), por rol: la regla de
 *   los botones exclusivos de Calidad, como Enmendar en Contrataciones.
 */
interface Requiere { pantallas?: string[]; permisos?: string[]; calidad?: boolean; areaCalidad?: boolean }
/** Una tarea puede pedir su propio permiso (el del botón que usa): si el usuario no lo tiene, no se le muestra. */
interface Tarea { titulo: string; pasos: string[]; resultado?: string; requiere?: Requiere }
interface Estado { nombre: string; significado: string }
interface Pregunta { p: string; r: string }
interface Pantalla {
    id: string; titulo: string; ruta: string; descripcion: string; quien?: string;
    requiere?: Requiere; tareas?: Tarea[]; estados?: Estado[]; notas?: string[]; preguntas?: Pregunta[];
    /** Ruta según el módulo por el que entra el usuario, cuando no es el de `ruta` (ej. Área Técnica abre Puesta en Marcha desde Medio Ambiente). */
    rutas?: Record<string, string>;
    /** Capítulo donde va según ese módulo (ej. Puesta en Marcha junto a Medio Ambiente para Área Técnica). */
    capitulos?: Record<string, string>;
}
/** «requiere» del capítulo: a qué áreas pertenece (los permisos de su módulo). Sin él, el capítulo es para todos. */
interface Capitulo { id: string; titulo: string; descripcion: string; requiere?: Requiere; pantallas: Pantalla[] }

const CAPITULOS = (manual as { capitulos: Capitulo[] }).capitulos;
const RECORDAR = 'adl-manual-ultima';

// Clases completas (Tailwind solo genera las que aparecen escritas tal cual).
type Tono = { texto: string; suave: string; borde: string; solido: string; anillo: string };
const TONOS: Record<string, Tono> = {
    blue: { texto: 'text-accent-blue', suave: 'bg-accent-blue/10', borde: 'border-accent-blue/30', solido: 'bg-accent-blue', anillo: 'ring-accent-blue/30' },
    indigo: { texto: 'text-accent-indigo', suave: 'bg-accent-indigo/10', borde: 'border-accent-indigo/30', solido: 'bg-accent-indigo', anillo: 'ring-accent-indigo/30' },
    teal: { texto: 'text-accent-teal', suave: 'bg-accent-teal/10', borde: 'border-accent-teal/30', solido: 'bg-accent-teal', anillo: 'ring-accent-teal/30' },
    orange: { texto: 'text-accent-orange', suave: 'bg-accent-orange/10', borde: 'border-accent-orange/30', solido: 'bg-accent-orange', anillo: 'ring-accent-orange/30' },
    violet: { texto: 'text-accent-violet', suave: 'bg-accent-violet/10', borde: 'border-accent-violet/30', solido: 'bg-accent-violet', anillo: 'ring-accent-violet/30' },
    green: { texto: 'text-accent-green', suave: 'bg-accent-green/10', borde: 'border-accent-green/30', solido: 'bg-accent-green', anillo: 'ring-accent-green/30' },
    red: { texto: 'text-accent-red', suave: 'bg-accent-red/10', borde: 'border-accent-red/30', solido: 'bg-accent-red', anillo: 'ring-accent-red/30' },
    cyan: { texto: 'text-accent-cyan', suave: 'bg-accent-cyan/10', borde: 'border-accent-cyan/30', solido: 'bg-accent-cyan', anillo: 'ring-accent-cyan/30' },
};
const ESTILO: Record<string, { icono: React.ElementType; tono: string }> = {
    'primeros-pasos': { icono: IconRocket, tono: 'blue' },
    solicitudes: { icono: IconInbox, tono: 'indigo' },
    'fichas-terreno': { icono: IconClipboardList, tono: 'teal' },
    equipos: { icono: IconTool, tono: 'orange' },
    calidad: { icono: IconShieldCheck, tono: 'violet' },
    contrataciones: { icono: IconUserPlus, tono: 'green' },
    'biologia-molecular': { icono: IconDna2, tono: 'red' },
    facturacion: { icono: IconReceipt2, tono: 'cyan' },
    'facturacion-salud': { icono: IconHeartbeat, tono: 'red' },
    administracion: { icono: IconSettingsCog, tono: 'indigo' },
};
const estiloDe = (id: string) => {
    const e = ESTILO[id] ?? { icono: IconBook, tono: 'blue' };
    return { Icono: e.icono, t: TONOS[e.tono] };
};

const sinTildes = (t: string) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const textoDe = (p: Pantalla) => [
    p.titulo, p.ruta, p.descripcion, p.quien ?? '',
    ...(p.tareas ?? []).flatMap((t) => [t.titulo, ...t.pasos, t.resultado ?? '']),
    ...(p.estados ?? []).flatMap((e) => [e.nombre, e.significado]),
    ...(p.notas ?? []), ...(p.preguntas ?? []).flatMap((q) => [q.p, q.r]),
].join(' \n ');
const contarPasos = (p: Pantalla) => (p.tareas ?? []).reduce((n, t) => n + t.pasos.length, 0);

const leerUltima = (): string | null => { try { return localStorage.getItem(RECORDAR); } catch { return null; } };
const guardarUltima = (id: string) => { try { localStorage.setItem(RECORDAR, id); } catch { /* sin almacenamiento: no se recuerda */ } };

/** Fragmento del texto alrededor de lo buscado, con la coincidencia resaltada. */
const Fragmento: React.FC<{ texto: string; busqueda: string }> = ({ texto, busqueda }) => {
    const plano = sinTildes(texto);
    const i = plano.indexOf(busqueda);
    if (i < 0) return <>{texto.slice(0, 140)}{texto.length > 140 ? '…' : ''}</>;
    const desde = Math.max(0, i - 60);
    const hasta = Math.min(texto.length, i + busqueda.length + 80);
    return (
        <>
            {desde > 0 && '…'}{texto.slice(desde, i)}
            <mark className="rounded bg-warning/25 px-0.5 text-foreground">{texto.slice(i, i + busqueda.length)}</mark>
            {texto.slice(i + busqueda.length, hasta)}{hasta < texto.length && '…'}
        </>
    );
};

/** «Volver» del manual: siempre visible arriba de la vista (mismo gesto que el «Volver» de las demás páginas). */
const BotonVolver: React.FC<{ onClick: () => void; texto: string }> = ({ onClick, texto }) => (
    <button
        type="button"
        onClick={onClick}
        className="group mb-4 inline-flex items-center gap-2 rounded-full border border-border bg-card py-1.5 pl-2 pr-4 text-sm font-medium shadow-sm transition-colors hover:bg-muted"
    >
        <span className="flex h-7 w-7 items-center justify-center rounded-full bg-primary/10 text-primary transition-transform group-hover:-translate-x-0.5">
            <IconArrowLeft size={16} />
        </span>
        {texto}
    </button>
);

/** Una tarea: sus pasos como línea de tiempo; cada paso se marca al hacerlo y arriba se ve el avance. */
const TareaPasos: React.FC<{ tarea: Tarea; t: Tono; abierta: boolean; onAlternar: () => void }> = ({ tarea, t, abierta, onAlternar }) => {
    const [hechos, setHechos] = useState<Set<number>>(new Set());
    const total = tarea.pasos.length;
    const listos = hechos.size;
    const completa = listos === total && total > 0;
    const marcar = (i: number) => setHechos((prev) => {
        const s = new Set(prev);
        if (s.has(i)) s.delete(i); else s.add(i);
        return s;
    });

    return (
        <div className={cn('overflow-hidden rounded-xl border bg-card transition-shadow', abierta ? cn('shadow-sm ring-1', t.anillo, t.borde) : 'border-border hover:shadow-sm')}>
            <button type="button" onClick={onAlternar} aria-expanded={abierta} className="flex w-full items-center gap-3 px-4 py-3 text-left">
                <span className={cn('flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition-colors', completa ? 'bg-success text-white' : cn(t.suave, t.texto))}>
                    {completa ? <IconCheck size={16} stroke={2.5} /> : <IconListCheck size={16} />}
                </span>
                <span className="min-w-0 flex-1">
                    <span className="block text-[15px] font-semibold leading-snug">{tarea.titulo}</span>
                    <span className="mt-1 flex items-center gap-2">
                        <span className="h-1 w-24 overflow-hidden rounded-full bg-muted">
                            <span className={cn('block h-full rounded-full transition-all duration-300', completa ? 'bg-success' : t.solido)} style={{ width: `${(listos / total) * 100}%` }} />
                        </span>
                        <span className="text-[11px] tabular-nums text-muted-foreground">{listos} de {total} pasos</span>
                    </span>
                </span>
                <IconChevronDown size={18} className={cn('shrink-0 text-muted-foreground transition-transform duration-200', abierta && 'rotate-180')} />
            </button>

            {abierta && (
                <div className="animate-in fade-in slide-in-from-top-1 border-t border-border px-4 pb-4 pt-3 duration-200">
                    <ol className="relative m-0 list-none p-0">
                        {tarea.pasos.map((paso, i) => {
                            const hecho = hechos.has(i);
                            const ultimo = i === total - 1;
                            return (
                                <li key={i} className="relative flex gap-3 pb-3 last:pb-0">
                                    {!ultimo && <span className={cn('absolute left-[13px] top-7 h-[calc(100%-20px)] w-px', hecho ? 'bg-success/50' : 'bg-border')} aria-hidden />}
                                    <button
                                        type="button"
                                        onClick={() => marcar(i)}
                                        title={hecho ? 'Desmarcar este paso' : 'Marcar este paso como hecho'}
                                        className={cn('relative z-10 flex h-7 w-7 shrink-0 items-center justify-center rounded-full border-2 text-xs font-bold transition-all',
                                            hecho ? 'border-success bg-success text-white' : cn('bg-background hover:scale-110', t.borde, t.texto))}
                                    >
                                        {hecho ? <IconCheck size={14} stroke={3} /> : i + 1}
                                    </button>
                                    <p className={cn('m-0 pt-0.5 text-[15px] leading-relaxed transition-colors', hecho && 'text-muted-foreground line-through decoration-muted-foreground/40')}>{paso}</p>
                                </li>
                            );
                        })}
                    </ol>
                    {tarea.resultado && (
                        <div className={cn('mt-4 flex gap-2.5 rounded-lg px-3.5 py-3 text-sm leading-relaxed', completa ? 'bg-success/15' : 'bg-success/10')}>
                            <IconCircleCheck size={18} className="mt-px shrink-0 text-success" />
                            <span><span className="font-semibold">Al terminar: </span>{tarea.resultado}</span>
                        </div>
                    )}
                </div>
            )}
        </div>
    );
};

/** Lectura de una pantalla del manual. */
const VistaPantalla: React.FC<{
    capitulo: Capitulo; pantalla: Pantalla; anterior: [Capitulo, Pantalla] | null; siguiente: [Capitulo, Pantalla] | null;
    onAbrir: (c: Capitulo, p: Pantalla) => void; onPortada: () => void;
}> = ({ capitulo, pantalla, anterior, siguiente, onAbrir, onPortada }) => {
    const { Icono, t } = estiloDe(capitulo.id);
    const [abierta, setAbierta] = useState(0);
    const [pregunta, setPregunta] = useState<number | null>(null);

    return (
        <div className="grid gap-6 lg:grid-cols-[264px_minmax(0,1fr)]">
            {/* Capítulo al costado */}
            <aside className="hidden lg:block">
                <div className="sticky top-4 flex flex-col gap-3">
                    <button type="button" onClick={onPortada} className="flex items-center gap-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground">
                        <IconLayoutGrid size={15} /> Todos los capítulos
                    </button>
                    <div className="overflow-hidden rounded-xl border border-border bg-card">
                        <div className={cn('flex items-center gap-2.5 px-3.5 py-3', t.suave)}>
                            <span className={cn('flex h-8 w-8 items-center justify-center rounded-lg bg-card', t.texto)}><Icono size={17} /></span>
                            <span className="text-sm font-semibold leading-tight">{capitulo.titulo}</span>
                        </div>
                        <nav className="flex max-h-[calc(100vh-220px)] flex-col overflow-y-auto p-1.5">
                            {capitulo.pantallas.map((p) => {
                                const activa = p.id === pantalla.id;
                                return (
                                    <button
                                        key={p.id}
                                        type="button"
                                        onClick={() => onAbrir(capitulo, p)}
                                        className={cn('relative rounded-lg px-3 py-2 text-left text-[13px] leading-snug transition-colors',
                                            activa ? cn('font-semibold', t.suave, t.texto) : 'text-foreground/75 hover:bg-muted hover:text-foreground')}
                                    >
                                        {activa && <span className={cn('absolute inset-y-2 left-0 w-[3px] rounded-full', t.solido)} />}
                                        {p.titulo}
                                    </button>
                                );
                            })}
                        </nav>
                    </div>
                </div>
            </aside>

            {/* Contenido */}
            <article key={pantalla.id} className="animate-in fade-in slide-in-from-bottom-2 min-w-0 duration-300">
                <BotonVolver onClick={onPortada} texto="Volver a los capítulos" />


                <header className={cn('relative overflow-hidden rounded-2xl border p-5 md:p-7', t.borde)}>
                    <div className={cn('absolute inset-0 opacity-70', t.suave)} aria-hidden />
                    <Icono size={150} stroke={1} className={cn('pointer-events-none absolute -right-6 -top-6 opacity-[0.08]', t.texto)} aria-hidden />
                    <div className="relative">
                        <p className={cn('m-0 flex items-center gap-1.5 text-xs font-bold uppercase tracking-widest', t.texto)}>
                            <Icono size={14} /> {capitulo.titulo}
                        </p>
                        <h2 className="mb-0 mt-2 text-2xl font-black leading-tight tracking-tight md:text-3xl">{pantalla.titulo}</h2>
                        <p className="mb-0 mt-3 max-w-3xl text-[15px] leading-relaxed text-foreground/85">{pantalla.descripcion}</p>
                        <div className="mt-4 flex flex-wrap gap-2 text-xs">
                            <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card/80 px-3 py-1.5 backdrop-blur">
                                <IconRoute size={13} className={t.texto} /> {pantalla.ruta}
                            </span>
                            {pantalla.quien && (
                                <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card/80 px-3 py-1.5 backdrop-blur">
                                    <IconUsers size={13} className={t.texto} /> {pantalla.quien}
                                </span>
                            )}
                        </div>
                    </div>
                </header>

                {!!pantalla.tareas?.length && (
                    <section className="mt-7">
                        <div className="mb-3 flex items-baseline justify-between gap-3">
                            <h3 className="m-0 text-lg font-bold">Paso a paso</h3>
                            <span className="text-xs text-muted-foreground">Toque el número de cada paso para marcarlo como hecho</span>
                        </div>
                        <div className="flex flex-col gap-2.5">
                            {pantalla.tareas.map((tarea, i) => (
                                <TareaPasos key={`${pantalla.id}-${i}`} tarea={tarea} t={t} abierta={abierta === i} onAlternar={() => setAbierta(abierta === i ? -1 : i)} />
                            ))}
                        </div>
                    </section>
                )}

                {!!pantalla.estados?.length && (
                    <section className="mt-7">
                        <h3 className="mb-3 mt-0 text-lg font-bold">Qué significa cada estado</h3>
                        <div className="grid gap-2 sm:grid-cols-2">
                            {pantalla.estados.map((e) => (
                                <div key={e.nombre} className="rounded-xl border border-border bg-card p-3.5">
                                    <span className={cn('inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold', t.suave, t.texto)}>
                                        <span className={cn('h-1.5 w-1.5 rounded-full', t.solido)} /> {e.nombre}
                                    </span>
                                    <p className="mb-0 mt-2 text-sm leading-relaxed text-foreground/80">{e.significado}</p>
                                </div>
                            ))}
                        </div>
                    </section>
                )}

                {!!pantalla.notas?.length && (
                    <section className="mt-7 flex flex-col gap-2.5">
                        {pantalla.notas.map((n) => (
                            <div key={n} className="flex gap-3 rounded-xl border border-warning/30 bg-warning/10 px-4 py-3 text-sm leading-relaxed">
                                <IconBulb size={18} className="mt-px shrink-0 text-warning" /> <span>{n}</span>
                            </div>
                        ))}
                    </section>
                )}

                {!!pantalla.preguntas?.length && (
                    <section className="mt-7">
                        <h3 className="mb-3 mt-0 text-lg font-bold">Preguntas frecuentes</h3>
                        <div className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">
                            {pantalla.preguntas.map((q, i) => (
                                <div key={q.p}>
                                    <button type="button" onClick={() => setPregunta(pregunta === i ? null : i)} aria-expanded={pregunta === i} className="flex w-full items-center gap-3 px-4 py-3 text-left text-sm font-medium transition-colors hover:bg-muted/50">
                                        <IconHelpCircle size={17} className={cn('shrink-0', t.texto)} />
                                        <span className="flex-1">{q.p}</span>
                                        <IconChevronDown size={16} className={cn('shrink-0 text-muted-foreground transition-transform', pregunta === i && 'rotate-180')} />
                                    </button>
                                    {pregunta === i && <p className="animate-in fade-in m-0 px-4 pb-4 pl-11 text-sm leading-relaxed text-foreground/80 duration-200">{q.r}</p>}
                                </div>
                            ))}
                        </div>
                    </section>
                )}

                {/* Anterior / siguiente */}
                <nav className="mt-10 grid gap-3 border-t border-border pt-6 sm:grid-cols-2">
                    {anterior ? (
                        <button type="button" onClick={() => onAbrir(...anterior)} className="group flex flex-col items-start gap-1 rounded-xl border border-border p-4 text-left transition-colors hover:bg-muted/50">
                            <span className="flex items-center gap-1 text-xs text-muted-foreground"><IconArrowLeft size={13} className="transition-transform group-hover:-translate-x-0.5" /> Anterior</span>
                            <span className="text-sm font-semibold">{anterior[1].titulo}</span>
                        </button>
                    ) : <span />}
                    {siguiente && (
                        <button type="button" onClick={() => onAbrir(...siguiente)} className="group flex flex-col items-end gap-1 rounded-xl border border-border p-4 text-right transition-colors hover:bg-muted/50">
                            <span className="flex items-center gap-1 text-xs text-muted-foreground">Siguiente <IconArrowRight size={13} className="transition-transform group-hover:translate-x-0.5" /></span>
                            <span className="text-sm font-semibold">{siguiente[1].titulo}</span>
                            {siguiente[0].id !== capitulo.id && <span className="text-[11px] text-muted-foreground">{siguiente[0].titulo}</span>}
                        </button>
                    )}
                </nav>
            </article>
        </div>
    );
};

export const ManualUsuarioPage: React.FC = () => {
    const { user, hasPermission } = useAuth();
    const nav = useNavStore();
    const roles = useMemo(() => user?.roles ?? [], [user?.roles]);
    const esInformatica = hasPermission('INF_ACCESO');
    const [verTodo, setVerTodo] = useState(false);
    const [busqueda, setBusqueda] = useState('');
    const [abierta, setAbierta] = useState<{ capitulo: string; pantalla: string } | null>(null);
    const inicio = useRef<HTMLDivElement>(null);

    // «permisos»: cualquiera de esos permisos. «calidad»: ser del área de Gestión de Calidad (o Informática) por rol.
    // Si una pantalla trae las dos, basta con una (así lo valida también el servidor, por ejemplo en Seguimiento de firmas).
    // Primero el capítulo (¿es de su área?) y después cada pantalla: así una pantalla de resumen sin permiso propio
    // (por ejemplo «Ciclo de una ficha») solo la ve quien trabaja en ese módulo.
    // Lo que el menú del usuario le deja abrir: pantalla → módulos por los que llega. Sale del mismo menú que ve a la
    // izquierda (ya filtrado por el servidor según sus permisos) y de los paneles con tarjetas (Equipos, Técnicos).
    const alcance = useMemo(() => {
        const m = new Map<string, Set<string>>();
        const agregar = (pantalla: string, modulo: string) => m.set(pantalla, (m.get(pantalla) ?? new Set()).add(modulo));
        const modulos = (nav.dynamicModules ?? []) as { id: string; links?: { id: string; subgrupo?: string }[] }[];
        for (const mod of modulos) {
            if (!(mod.links ?? []).length) agregar(mod.id, mod.id); // módulo con portada propia (ej. Admin. Info)
            for (const l of mod.links ?? []) agregar(l.id, mod.id);
        }
        const gc = modulos.find((x) => x.id === 'gestion_calidad' && (x.links ?? []).length);
        if (gc) {
            if ((gc.links ?? []).some((l) => l.subgrupo === 'Medio Ambiente')) {
                agregar('gc-hub-mam', 'gestion_calidad');
                for (const id of PANTALLAS_EQUIPOS) if (equipoVisible(id, hasPermission)) agregar(id, 'gestion_calidad');
            }
            if (hasPermission(['MA_MUESTREADORES', 'GC_ACCESO'])) agregar('admin-muestreadores', 'gestion_calidad');
        }
        return m;
    }, [nav.dynamicModules, hasPermission]);
    // Sin menú cargado todavía, se usa solo la regla de permisos (mejor mostrar de más que dejar el manual vacío).
    const hayMenu = alcance.size > 0;

    const capitulos = useMemo(() => {
        const pasa = (r?: Requiere) => {
            if (verTodo || !r) return true;
            if (r.pantallas?.length && hayMenu && !r.pantallas.some((x) => alcance.has(x))) return false;
            if (!r.calidad && !r.areaCalidad && !r.permisos?.length) return true;
            return (!!r.calidad && esAreaSistemaCalidad(roles)) || (!!r.areaCalidad && esAreaCalidad(roles))
                || (!!r.permisos?.length && hasPermission(r.permisos));
        };
        // El módulo alternativo por el que entra, si NO llega por el de la ruta general (ej. Área Técnica abre Puesta en
        // Marcha desde Medio Ambiente y no desde Gestión de Calidad). Con él cambian su ruta y su capítulo.
        const alternativo = (p: Pantalla, opciones?: Record<string, string>) => {
            if (verTodo || !opciones || !p.requiere?.pantallas?.length) return null;
            const suyos = new Set(p.requiere.pantallas.flatMap((x) => [...(alcance.get(x) ?? [])]));
            const otros = Object.keys(opciones);
            if (!suyos.size || [...suyos].some((mod) => !otros.includes(mod))) return null;
            return otros.find((mod) => suyos.has(mod)) ?? null;
        };
        const visibles = CAPITULOS.flatMap((c) => c.pantallas.filter((p) => pasa(p.requiere)).map((p) => {
            const modRuta = alternativo(p, p.rutas);
            const modCap = alternativo(p, p.capitulos);
            const tareas = p.tareas?.filter((t) => pasa(t.requiere));
            return { capitulo: (modCap && p.capitulos?.[modCap]) || c.id, pantalla: { ...p, tareas, ruta: (modRuta && p.rutas?.[modRuta]) || p.ruta } };
        }));
        // Un capítulo aparece si el usuario ve alguna de sus pantallas (las suyas o las que se le ubican ahí).
        return CAPITULOS
            .map((c) => ({ ...c, pantallas: visibles.filter((v) => v.capitulo === c.id).map((v) => v.pantalla) }))
            .filter((c) => c.pantallas.length > 0);
    }, [verTodo, roles, hasPermission, alcance, hayMenu]);

    const lineal = useMemo(() => capitulos.flatMap((c) => c.pantallas.map((p) => [c, p] as [Capitulo, Pantalla])), [capitulos]);
    const totalTareas = useMemo(() => lineal.reduce((n, [, p]) => n + (p.tareas?.length ?? 0), 0), [lineal]);
    const ultima = useMemo(() => {
        const id = leerUltima();
        return id ? lineal.find(([, p]) => p.id === id) ?? null : null;
    }, [lineal]);

    const texto = sinTildes(busqueda.trim());
    const resultados = useMemo(() => (texto.length < 2 ? [] : lineal
        .map(([c, p]) => {
            const campos = [p.titulo, p.descripcion, ...(p.tareas ?? []).flatMap((x) => [x.titulo, ...x.pasos]), ...(p.notas ?? []), ...(p.preguntas ?? []).map((q) => `${q.p} ${q.r}`)];
            const enTitulo = sinTildes(p.titulo).includes(texto);
            const donde = campos.find((x) => sinTildes(x).includes(texto));
            return donde || sinTildes(textoDe(p)).includes(texto) ? { c, p, donde: donde ?? p.descripcion, peso: enTitulo ? 0 : 1 } : null;
        })
        .filter((x): x is NonNullable<typeof x> => !!x)
        .sort((a, b) => a.peso - b.peso)
        .slice(0, 30)), [texto, lineal]);

    const posicion = abierta ? lineal.findIndex(([c, p]) => c.id === abierta.capitulo && p.id === abierta.pantalla) : -1;
    const actual = posicion >= 0 ? lineal[posicion] : null;

    const abrir = (c: Capitulo, p: Pantalla) => {
        setAbierta({ capitulo: c.id, pantalla: p.id });
        setBusqueda('');
        guardarUltima(p.id);
    };
    // Al cambiar de vista, vuelve arriba.
    useEffect(() => { inicio.current?.scrollIntoView({ block: 'start' }); }, [abierta]);

    return (
        <div ref={inicio} className="shadcn-scope flex w-full max-w-full flex-col">
            {/* Portada (misma línea que Inicio) */}
            <div className="relative overflow-hidden" style={{ backgroundImage: `url(${fondo})`, backgroundSize: 'cover', backgroundPosition: 'center 40%' }}>
                <div className="absolute inset-0 bg-gradient-to-b from-black/50 via-black/50 to-black/75" />
                <div className={cn('relative z-10 flex flex-col gap-4 px-6 md:px-10', actual ? 'py-6' : 'pb-8 pt-10')}>
                    <div className="flex flex-wrap items-end justify-between gap-4">
                        <div>
                            <p className="m-0 flex items-center gap-1.5 text-[12px] font-bold uppercase tracking-widest text-white/70"><IconBook size={14} /> ADL One · Manual de usuario</p>
                            <h1 className={cn('m-0 mt-1 font-black leading-tight tracking-tight text-white [text-shadow:0_2px_12px_rgba(0,0,0,0.6)]', actual ? 'text-2xl' : 'text-3xl md:text-4xl')}>
                                {actual ? 'Manual de usuario' : '¿Qué necesita hacer hoy?'}
                            </h1>
                            {!actual && (
                                <p className="m-0 mt-2 text-sm text-white/80">
                                    {verTodo ? 'Todo el manual, sin filtrar por rol.' : `Solo lo que puede usar con su perfil${roles.length ? ` · ${roles.join(', ')}` : ''}.`}
                                </p>
                            )}
                        </div>
                        {esInformatica && (
                            <label className="flex items-center gap-2 rounded-full bg-white/15 px-3 py-1.5 text-xs text-white backdrop-blur">
                                <Switch checked={verTodo} onCheckedChange={setVerTodo} /> Ver todo el manual
                            </label>
                        )}
                    </div>

                    {/* Buscador */}
                    <div className="relative max-w-2xl">
                        <IconSearch size={18} className="absolute left-4 top-1/2 -translate-y-1/2 text-muted-foreground" />
                        <input
                            value={busqueda}
                            onChange={(e) => setBusqueda(e.target.value)}
                            placeholder="Busque una tarea: «firmar», «nueva ficha», «traspaso»…"
                            className="h-12 w-full rounded-xl border-0 bg-background/95 pl-11 pr-11 text-[15px] text-foreground shadow-lg outline-none ring-1 ring-white/20 backdrop-blur placeholder:text-muted-foreground focus:ring-2 focus:ring-primary"
                        />
                        {busqueda && (
                            <button type="button" onClick={() => setBusqueda('')} aria-label="Borrar la búsqueda" className="absolute right-3 top-1/2 -translate-y-1/2 rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground">
                                <IconX size={16} />
                            </button>
                        )}
                    </div>

                    {!actual && !texto && (
                        <div className="flex flex-wrap gap-2 text-xs text-white/85">
                            <span className="rounded-full bg-white/15 px-3 py-1 backdrop-blur">{capitulos.length} capítulos</span>
                            <span className="rounded-full bg-white/15 px-3 py-1 backdrop-blur">{lineal.length} pantallas</span>
                            <span className="rounded-full bg-white/15 px-3 py-1 backdrop-blur">{totalTareas} tareas paso a paso</span>
                        </div>
                    )}
                </div>
            </div>

            <div className="px-6 py-8 md:px-10">
                {/* Resultados de búsqueda */}
                {texto.length >= 2 ? (
                    <div className="animate-in fade-in mx-auto max-w-3xl duration-200">
                        <BotonVolver onClick={() => setBusqueda('')} texto={actual ? 'Volver a la pantalla que leía' : 'Volver a los capítulos'} />
                        <p className="m-0 mb-3 text-sm text-muted-foreground">
                            {resultados.length ? `${resultados.length} resultado${resultados.length === 1 ? '' : 's'} para «${busqueda.trim()}»` : `Nada en el manual coincide con «${busqueda.trim()}».`}
                        </p>
                        <div className="flex flex-col gap-2">
                            {resultados.map(({ c, p, donde }) => {
                                const { Icono, t } = estiloDe(c.id);
                                return (
                                    <button key={p.id} type="button" onClick={() => abrir(c, p)} className="group flex items-start gap-3 rounded-xl border border-border bg-card p-4 text-left transition-all hover:-translate-y-0.5 hover:shadow-md">
                                        <span className={cn('flex h-10 w-10 shrink-0 items-center justify-center rounded-lg', t.suave, t.texto)}><Icono size={19} /></span>
                                        <span className="min-w-0 flex-1">
                                            <span className={cn('block text-[11px] font-semibold uppercase tracking-wide', t.texto)}>{c.titulo}</span>
                                            <span className="block font-semibold">{p.titulo}</span>
                                            <span className="mt-1 block text-sm leading-relaxed text-muted-foreground"><Fragmento texto={donde} busqueda={texto} /></span>
                                        </span>
                                        <IconArrowRight size={16} className="mt-3 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
                                    </button>
                                );
                            })}
                        </div>
                    </div>
                ) : actual ? (
                    <VistaPantalla
                        key={actual[1].id}
                        capitulo={actual[0]}
                        pantalla={actual[1]}
                        anterior={posicion > 0 ? lineal[posicion - 1] : null}
                        siguiente={posicion < lineal.length - 1 ? lineal[posicion + 1] : null}
                        onAbrir={abrir}
                        onPortada={() => setAbierta(null)}
                    />
                ) : (
                    <div className="flex flex-col gap-8">
                        {/* Continuar donde quedó */}
                        {ultima && (
                            <button type="button" onClick={() => abrir(...ultima)} className="animate-in fade-in slide-in-from-bottom-2 group flex items-center gap-4 rounded-2xl border border-primary/25 bg-primary/5 p-4 text-left transition-colors duration-300 hover:bg-primary/10">
                                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground"><IconArrowRight size={20} /></span>
                                <span className="min-w-0 flex-1">
                                    <span className="block text-xs font-semibold uppercase tracking-wide text-primary">Continuar donde quedó</span>
                                    <span className="block font-semibold">{ultima[1].titulo}</span>
                                    <span className="block text-xs text-muted-foreground">{ultima[0].titulo}</span>
                                </span>
                            </button>
                        )}

                        {/* Capítulos */}
                        {capitulos.length === 0 ? (
                            <p className="rounded-xl border border-dashed border-border p-8 text-center text-sm text-muted-foreground">Su perfil todavía no tiene secciones en el manual.</p>
                        ) : (
                            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                                {capitulos.map((c, i) => {
                                    const { Icono, t } = estiloDe(c.id);
                                    const tareas = c.pantallas.reduce((n, p) => n + (p.tareas?.length ?? 0), 0);
                                    return (
                                        <div
                                            key={c.id}
                                            className="animate-in fade-in slide-in-from-bottom-3 group flex flex-col overflow-hidden rounded-2xl border border-border bg-card transition-all duration-300 fill-mode-backwards hover:-translate-y-1 hover:shadow-lg"
                                            style={{ animationDelay: `${i * 50}ms` }}
                                        >
                                            <button type="button" onClick={() => abrir(c, c.pantallas[0])} className="relative flex flex-col gap-3 p-5 text-left">
                                                <span className={cn('absolute inset-x-0 top-0 h-1', t.solido)} />
                                                <Icono size={110} stroke={1} className={cn('pointer-events-none absolute -bottom-5 -right-5 opacity-[0.06] transition-transform duration-500 group-hover:scale-110', t.texto)} aria-hidden />
                                                <span className={cn('flex h-12 w-12 items-center justify-center rounded-xl transition-transform group-hover:scale-105', t.suave, t.texto)}><Icono size={24} /></span>
                                                <span>
                                                    <span className="block text-lg font-bold leading-tight">{c.titulo}</span>
                                                    <span className="mt-1 block text-sm leading-relaxed text-muted-foreground">{c.descripcion}</span>
                                                </span>
                                                <span className={cn('text-xs font-medium', t.texto)}>{c.pantallas.length} pantalla{c.pantallas.length === 1 ? '' : 's'} · {tareas} tareas</span>
                                            </button>
                                            {/* Atajos a las primeras pantallas del capítulo */}
                                            <div className="mt-auto flex flex-wrap gap-1.5 border-t border-border bg-muted/30 px-5 py-3">
                                                {c.pantallas.slice(0, 4).map((p) => (
                                                    <button key={p.id} type="button" onClick={() => abrir(c, p)} title={`${contarPasos(p)} pasos`} className={cn('rounded-full border bg-card px-2.5 py-1 text-[11px] text-foreground/80 transition-colors hover:text-foreground', t.borde)}>
                                                        {p.titulo.length > 34 ? `${p.titulo.slice(0, 33)}…` : p.titulo}
                                                    </button>
                                                ))}
                                                {c.pantallas.length > 4 && (
                                                    <button type="button" onClick={() => abrir(c, c.pantallas[0])} className={cn('rounded-full px-2.5 py-1 text-[11px] font-medium', t.texto)}>
                                                        +{c.pantallas.length - 4} más
                                                    </button>
                                                )}
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        )}

                        <p className="m-0 text-center text-xs text-muted-foreground">
                            ¿Algo no coincide con lo que ve en pantalla? Avise a Informática desde{' '}
                            <button type="button" onClick={() => { nav.setActiveModule('solicitudes'); nav.setActiveSubmodule('urs-new-request'); }} className="font-medium text-primary hover:underline">Solicitudes ADL</button>.
                        </p>
                    </div>
                )}
            </div>
        </div>
    );
};

export default ManualUsuarioPage;
