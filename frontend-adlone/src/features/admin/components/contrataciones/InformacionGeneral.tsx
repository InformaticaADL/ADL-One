import React, { useState } from 'react';
import { IconArrowRight, IconFileText, IconHierarchy, IconRoute, IconUsers, IconFiles, IconInfoCircle } from '@tabler/icons-react';
import { Button } from '@/components/ui/button';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { cn } from '@/lib/utils';
import { useNavStore } from '../../../../store/navStore';
import type { FichaGestionCalidad } from '../../services/fichasGestionCalidad.service';
import { PanelFichas } from '../../pages/GcFichasGestionCalidadPage';
import { DiagramaRuta } from './DiagramaRuta';
import {
    AREAS_RUTA, PASOS_RUTA, NOMBRE_RHU, codigoFicha, formulariosDelPaso, pasoSaltado,
    type AreaRuta, type CodigoRhu, type FaseRuta, type PasoRuta,
} from '../../utils/rutaIngreso';

// Contrataciones › Información General: cómo es la ruta de ingreso, qué cambia en cada cargo y las fichas.
// Tres pestañas para no mostrar todo a la vez: «La ruta» (4 fases y sus 11 pasos; al pulsar un paso se explica),
// «Por cargo» (lo propio de cada cargo, su diagrama y el acceso a sus personas) y «Fichas» (todas, con buscador).

const FASES: { fase: FaseRuta; resumen: string; clase: string; punto: string }[] = [
    { fase: 'Selección', resumen: 'La entrevista define si el candidato sigue.', clase: 'border-primary/40 bg-primary/5', punto: 'bg-primary text-white' },
    { fase: 'Ingreso', resumen: 'Contrato, ficha de ingreso e inducción.', clase: 'border-sky-500/40 bg-sky-500/5', punto: 'bg-sky-500 text-white' },
    { fase: 'Capacitación', resumen: 'Se detectan necesidades, se capacita y se evalúa.', clase: 'border-[#7C5CC4]/40 bg-[#7C5CC4]/5', punto: 'bg-[#7C5CC4] text-white' },
    { fase: 'Competencia', resumen: 'Se entrega la competencia y se monitorea cada año.', clase: 'border-success/40 bg-success/5', punto: 'bg-success text-white' },
];
const ETIQUETA_VARIABLE: Record<NonNullable<PasoRuta['segunArea']>, string> = { plan: 'Plan de entrenamiento', tp: 'Evaluación teórica y/o práctica', sup: 'Evaluación por supervisión' };

/** Botón de un formulario: abre su formato (si está en Fichas). */
const Formulario: React.FC<{ codigo: CodigoRhu; fichas: FichaGestionCalidad[] | null; onAbrir: (f: FichaGestionCalidad) => void; propuesta?: boolean }> = ({ codigo, fichas, onAbrir, propuesta }) => {
    const ficha = fichas?.find((f) => f.id === codigoFicha(codigo));
    return (
        <button type="button" disabled={!ficha} onClick={() => ficha && onAbrir(ficha)}
            title={ficha ? `Ver el formato de ${ficha.codigo}` : 'Este formulario todavía no está cargado en Fichas'}
            className={cn('flex w-full items-start gap-2 rounded-lg border border-border bg-card px-3 py-2 text-left text-sm transition-colors',
                ficha ? 'hover:border-primary/50 hover:bg-muted/50' : 'cursor-not-allowed opacity-60')}>
            <IconFileText size={16} className="mt-0.5 shrink-0 text-primary" aria-hidden />
            <span className="min-w-0">
                <span className="block leading-snug">{ficha?.nombre ?? NOMBRE_RHU[codigo] ?? codigo}</span>
                <span className="block text-xs text-muted-foreground">
                    {codigoFicha(codigo)}{propuesta && <span className="ml-1.5 rounded border border-warning px-1 text-[10px] font-semibold text-warning">propuesta</span>}
                </span>
            </span>
        </button>
    );
};

/** Formularios propios de un cargo en un paso variable, o lo que pasa si no tiene. */
const formulariosCargo = (a: AreaRuta, clave: NonNullable<PasoRuta['segunArea']>) => a[clave];

export const InformacionGeneral: React.FC<{ fichas: FichaGestionCalidad[] | null; onAbrirFicha: (f: FichaGestionCalidad) => void }> = ({ fichas, onAbrirFicha }) => {
    const { setActiveSubmodule } = useNavStore();
    const [pestana, setPestana] = useState('ruta');
    const [pasoSel, setPasoSel] = useState(1);
    const [cargo, setCargo] = useState<AreaRuta>(AREAS_RUTA[0]);
    const [diagrama, setDiagrama] = useState(false);
    const paso = PASOS_RUTA.find((x) => x.n === pasoSel) ?? PASOS_RUTA[0];
    const fase = FASES.find((f) => f.fase === paso.fase) ?? FASES[0];
    const totalCargo = (a: AreaRuta) => PASOS_RUTA.filter((x) => !pasoSaltado(x, a)).reduce((n, x) => n + formulariosDelPaso(x, a).length, 0);

    return (
        <Tabs value={pestana} onValueChange={setPestana} className="flex flex-col gap-4">
            <TabsList className="h-auto w-full justify-start overflow-x-auto sm:w-auto">
                <TabsTrigger value="ruta" className="gap-1.5"><IconRoute size={15} /> La ruta</TabsTrigger>
                <TabsTrigger value="cargos" className="gap-1.5"><IconUsers size={15} /> Por cargo</TabsTrigger>
                <TabsTrigger value="fichas" className="gap-1.5"><IconFiles size={15} /> Fichas</TabsTrigger>
            </TabsList>

            {/* ── La ruta: 4 fases, 11 pasos ───────────────────────────────────────────────────────── */}
            <TabsContent value="ruta" className="mt-0 flex flex-col gap-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                    <p className="max-w-2xl text-sm text-muted-foreground">
                        Toda persona que entra a ADL recorre <b className="text-foreground">11 pasos en 4 fases</b>, de la entrevista a la entrega de su
                        competencia, que después se monitorea cada año. Pulse un paso para ver qué se hace y con qué formularios.
                    </p>
                    <Button variant="outline" size="sm" onClick={() => setDiagrama(true)}><IconHierarchy size={15} /> Ver diagrama de flujo</Button>
                </div>

                <ol className="m-0 grid list-none gap-3 p-0 sm:grid-cols-2 xl:grid-cols-4">
                    {FASES.map((f, i) => (
                        <li key={f.fase} className={cn('flex flex-col gap-2 rounded-xl border p-3', f.clase)}>
                            <div>
                                <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Fase {i + 1}</p>
                                <h3 className="text-sm font-semibold">{f.fase}</h3>
                                <p className="text-xs text-muted-foreground">{f.resumen}</p>
                            </div>
                            <ul className="m-0 flex list-none flex-col gap-1 p-0">
                                {PASOS_RUTA.filter((x) => x.fase === f.fase).map((x) => (
                                    <li key={x.n}>
                                        <button type="button" onClick={() => setPasoSel(x.n)} aria-pressed={pasoSel === x.n}
                                            className={cn('flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm transition-colors',
                                                pasoSel === x.n ? 'bg-background font-semibold shadow-sm ring-1 ring-border' : 'hover:bg-background/70')}>
                                            <span className={cn('flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[11px] font-bold', f.punto)}>{x.n}</span>
                                            <span className="min-w-0 flex-1 leading-snug">{x.titulo}</span>
                                            {x.segunArea && <span className="rounded bg-[#7C5CC4]/15 px-1.5 text-[10px] font-semibold text-[#7C5CC4]" title="Cambia según el cargo">cargo</span>}
                                        </button>
                                    </li>
                                ))}
                            </ul>
                        </li>
                    ))}
                </ol>

                {/* El paso elegido */}
                <section className={cn('rounded-xl border p-4', fase.clase)} aria-live="polite">
                    <div className="flex items-start gap-3">
                        <span className={cn('flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-sm font-bold', fase.punto)}>{paso.n}</span>
                        <div className="min-w-0 flex-1">
                            <p className="text-xs text-muted-foreground">Paso {paso.n} de 11 · {paso.fase}</p>
                            <h3 className="text-base font-semibold">{paso.titulo}</h3>
                            <p className="mt-1 text-sm text-muted-foreground">{paso.detalle}</p>
                        </div>
                    </div>
                    {paso.segunArea ? (
                        <div className="mt-4">
                            <p className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-[#7C5CC4]"><IconInfoCircle size={14} /> Este paso cambia según el cargo:</p>
                            <ul className="m-0 grid list-none gap-2 p-0 md:grid-cols-2">
                                {AREAS_RUTA.map((a) => {
                                    const forms = formulariosCargo(a, paso.segunArea!);
                                    return (
                                        <li key={a.id} className="rounded-lg border border-border bg-card p-3">
                                            <p className="mb-1.5 text-sm font-medium">{a.cargo}</p>
                                            {forms.length ? (
                                                <div className="flex flex-col gap-1.5">
                                                    {forms.map((c) => <Formulario key={c} codigo={c} fichas={fichas} onAbrir={onAbrirFicha} propuesta={a.propuestas?.includes(c)} />)}
                                                </div>
                                            ) : <p className="text-xs italic text-muted-foreground">{paso.segunArea === 'tp' ? 'Sin formulario propio: queda en el Rhu-06 y el paso se salta.' : 'Por definir.'}</p>}
                                        </li>
                                    );
                                })}
                            </ul>
                        </div>
                    ) : (
                        <div className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                            {formulariosDelPaso(paso).map((c) => <Formulario key={c} codigo={c} fichas={fichas} onAbrir={onAbrirFicha} />)}
                        </div>
                    )}
                    {paso.bastaUno && <p className="mt-2 text-xs text-muted-foreground">Basta uno de los dos.</p>}
                    <div className="mt-4 flex justify-between gap-2">
                        <Button variant="ghost" size="sm" disabled={paso.n === 1} onClick={() => setPasoSel(paso.n - 1)}>← Paso anterior</Button>
                        <Button variant="ghost" size="sm" disabled={paso.n === 11} onClick={() => setPasoSel(paso.n + 1)}>Paso siguiente →</Button>
                    </div>
                </section>
            </TabsContent>

            {/* ── Por cargo ────────────────────────────────────────────────────────────────────────── */}
            <TabsContent value="cargos" className="mt-0 flex flex-col gap-4">
                <p className="max-w-2xl text-sm text-muted-foreground">
                    La ruta es la misma para todos, salvo tres pasos que dependen del cargo. Elija un cargo para ver lo suyo.
                </p>
                <div className="flex gap-2 overflow-x-auto pb-1" role="group" aria-label="Cargo">
                    {AREAS_RUTA.map((a) => (
                        <Button key={a.id} size="sm" variant={cargo.id === a.id ? 'default' : 'outline'} aria-pressed={cargo.id === a.id}
                            className="shrink-0" onClick={() => setCargo(a)}>{a.etiqueta}</Button>
                    ))}
                </div>

                <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,420px)] lg:items-start">
                    <section className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                            <div>
                                <h3 className="text-base font-semibold">{cargo.cargo}</h3>
                                <p className="text-xs text-muted-foreground">{totalCargo(cargo)} formularios en toda su ruta{cargo.unidad === 'ma' ? ' · Medio Ambiente' : ''}</p>
                            </div>
                            <Button size="sm" onClick={() => setActiveSubmodule(cargo.id)}>Ver sus personas <IconArrowRight size={15} /></Button>
                        </div>
                        {(['plan', 'tp', 'sup'] as const).map((clave) => {
                            const p = PASOS_RUTA.find((x) => x.segunArea === clave)!;
                            const forms = formulariosCargo(cargo, clave);
                            return (
                                <div key={clave} className="rounded-lg border border-[#7C5CC4]/30 bg-[#7C5CC4]/5 p-3">
                                    <p className="mb-2 text-xs font-semibold text-[#7C5CC4]">Paso {p.n} · {ETIQUETA_VARIABLE[clave]}</p>
                                    {forms.length ? (
                                        <div className="grid gap-2 sm:grid-cols-2">
                                            {forms.map((c) => <Formulario key={c} codigo={c} fichas={fichas} onAbrir={onAbrirFicha} propuesta={cargo.propuestas?.includes(c)} />)}
                                        </div>
                                    ) : <p className="text-xs italic text-muted-foreground">{clave === 'tp' ? 'Sin formulario propio: queda en el Rhu-06 y el paso se salta.' : 'Por definir.'}</p>}
                                </div>
                            );
                        })}
                        <p className="text-xs text-muted-foreground">Los demás pasos son iguales para todos los cargos (pestaña «La ruta»).</p>
                    </section>
                    <figure className="m-0 rounded-xl border border-border bg-card p-4">
                        <DiagramaRuta area={cargo} />
                        <figcaption className="mt-2 text-center text-xs text-muted-foreground">Flujo de {cargo.cargo}. En violeta, lo que cambia según el cargo; en verde, la competencia y su monitoreo.</figcaption>
                    </figure>
                </div>
            </TabsContent>

            {/* ── Fichas ───────────────────────────────────────────────────────────────────────────── */}
            <TabsContent value="fichas" className="mt-0">
                <PanelFichas />
            </TabsContent>

            <Dialog open={diagrama} onOpenChange={setDiagrama}>
                <DialogContent className="shadcn-scope max-h-[94vh] overflow-y-auto sm:max-w-[560px]">
                    <DialogHeader>
                        <DialogTitle>Diagrama de flujo</DialogTitle>
                        <DialogDescription>Los pasos en violeta cambian según el cargo; en verde, la competencia y su monitoreo.</DialogDescription>
                    </DialogHeader>
                    <DiagramaRuta />
                </DialogContent>
            </Dialog>
        </Tabs>
    );
};

export default InformacionGeneral;
