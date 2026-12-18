import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { IconFileText, IconHierarchy, IconUser, IconUserStar, IconClipboardList, IconFlask } from '@tabler/icons-react';
import { HubGrid, type HubOption } from '../components/HubGrid';
import { PageHeader } from '../../../components/layout/PageHeader';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { cn } from '@/lib/utils';
import { useNavStore } from '../../../store/navStore';
import { fichasGestionCalidadService as api, type FichaGestionCalidad } from '../services/fichasGestionCalidad.service';
import { VistaPreviaPdf } from '../components/VistaPreviaPdf';
import { ProcesosArea } from '../components/contrataciones/ProcesosArea';
import { ProcesoContratacion } from '../components/contrataciones/ProcesoContratacion';
import { DiagramaRuta } from '../components/contrataciones/DiagramaRuta';
import { InformacionGeneral } from '../components/contrataciones/InformacionGeneral';
import {
    AREAS_MA, PASOS_RUTA, NOMBRE_RHU, ID_CONTRATACIONES_GENERAL, ID_CONTRATACIONES_MA, codigoFicha,
    formulariosDelPaso, pasoSaltado, type AreaRuta, type CodigoRhu,
} from '../utils/rutaIngreso';
import { BotonRecargar } from '@/components/common/BotonRecargar';
import { SeccionRecargable } from '@/components/common/SeccionRecargable';
import { useRecargaSeccion } from '@/components/common/useRecargaSeccion';

// Gestión de Calidad › Contrataciones: la ruta de ingreso y capacitación del personal (11 pasos, ver utils/rutaIngreso).
// «General» muestra el flujo común y qué cambia en cada cargo; cada cargo muestra sus procesos (y su diagrama, a pedido).
// Cada formulario abre su formato (los mismos de Fichas).

/** Botón de un formulario: abre su formato (si está en Fichas). */
const BotonFormulario: React.FC<{ codigo: CodigoRhu; fichas: FichaGestionCalidad[] | null; onAbrir: (f: FichaGestionCalidad) => void; violeta?: boolean }> = ({ codigo, fichas, onAbrir, violeta }) => {
    const ficha = fichas?.find((f) => f.id === codigoFicha(codigo));
    return (
        <button type="button" disabled={!ficha} onClick={() => ficha && onAbrir(ficha)}
            title={ficha ? `Ver formato de ${ficha.codigo}` : 'Este formulario todavía no está cargado en Fichas'}
            className={cn('flex w-full items-start gap-2 rounded-lg border px-3 py-2 text-left text-sm transition-colors',
                ficha ? 'hover:border-primary/50 hover:bg-muted/50' : 'cursor-not-allowed opacity-60',
                violeta ? 'border-[#7C5CC4]/40' : 'border-border')}>
            <IconFileText size={16} className={cn('mt-0.5 shrink-0', violeta ? 'text-[#7C5CC4]' : 'text-primary')} />
            <span className="min-w-0">
                <span className={cn('block text-xs font-semibold', violeta ? 'text-[#7C5CC4]' : 'text-primary')}>{codigoFicha(codigo)}</span>
                <span className="block leading-snug">{ficha?.nombre ?? NOMBRE_RHU[codigo] ?? codigo}</span>
            </span>
        </button>
    );
};

/** `area`: la pantalla de esa área; sin ella, Contrataciones general. */
export const GcContratacionesPage: React.FC<{ area?: AreaRuta; onBack: () => void }> = ({ area, onBack }) => {
    const { setActiveSubmodule } = useNavStore();
    const [fichas, setFichas] = useState<FichaGestionCalidad[] | null>(null);
    const [abierta, setAbierta] = useState<FichaGestionCalidad | null>(null);
    // Proceso de contratación abierto (paso a paso).
    const [proceso, setProceso] = useState<number | null>(null);
    const [verDiagrama, setVerDiagrama] = useState(false);

    useEffect(() => {
        let vigente = true;
        api.listar().then((l) => { if (vigente) setFichas(l); }).catch(() => { if (vigente) setFichas([]); });
        return () => { vigente = false; };
    }, []);

    // Recarga solo las fichas (el botón de «Actualizar»): false si falla, para que no diga «Actualizado».
    const leerFichas = useCallback(async () => {
        try { setFichas(await api.listar()); return true; } catch { return false; }
    }, []);
    const { recargando, version, recargar } = useRecargaSeccion(leerFichas);

    const migasBase = useMemo(() => (area
        ? [{ label: 'Contrataciones', onClick: () => setActiveSubmodule(ID_CONTRATACIONES_GENERAL) },
            // Los cargos de Medio Ambiente cuelgan de su panel.
            ...(area.unidad === 'ma' ? [{ label: 'Medio Ambiente', onClick: () => setActiveSubmodule(ID_CONTRATACIONES_MA) }] : []),
            { label: area.etiqueta }]
        : [{ label: 'Contrataciones' }]), [area, setActiveSubmodule]);

    if (area && proceso) {
        return (
            <ProcesoContratacion id={proceso} area={area} onBack={() => setProceso(null)}
                migas={[...migasBase.slice(0, -1), { label: area.etiqueta, onClick: () => setProceso(null) }]} />
        );
    }


    return (
        <div className="shadcn-scope w-full p-4 md:p-6">
            <PageHeader
                title={area ? `Contratación · ${area.cargo}` : 'Contrataciones'}
                subtitle={area
                    ? 'Ruta de ingreso y capacitación de este cargo, de la entrevista a la entrega de competencia y su monitoreo anual.'
                    : 'Cómo es la ruta de ingreso y capacitación del personal, qué cambia en cada cargo y sus fichas.'}
                onBack={onBack}
                breadcrumbItems={migasBase}
                rightSection={area
                    ? <Button variant="outline" onClick={() => setVerDiagrama(true)}><IconHierarchy size={16} /> Ver diagrama de flujo</Button>
                    : <BotonRecargar onRecargar={recargar} cargando={fichas === null} />}
            />

            {area && <ProcesosArea area={area} onAbrir={setProceso} />}

            {/* General: la ruta por fases, lo propio de cada cargo y las fichas, en pestañas. */}
            {!area && (
                <SeccionRecargable recargando={recargando}>
                    <div key={version} className="motion-safe:animate-in motion-safe:fade-in motion-safe:duration-500">
                        <InformacionGeneral fichas={fichas} onAbrirFicha={setAbierta} />
                    </div>
                </SeccionRecargable>
            )}

            {/* Formato de un formulario, en una ventana (el mismo de Fichas) */}
            <Dialog open={!!abierta} onOpenChange={(o) => { if (!o) setAbierta(null); }}>
                <DialogContent className="shadcn-scope flex h-[92vh] w-[95vw] max-w-[1100px] flex-col gap-3 sm:max-w-[1100px]">
                    <DialogHeader>
                        <DialogTitle>{abierta ? `${abierta.codigo} · ${abierta.nombre}` : ''}</DialogTitle>
                        <DialogDescription>{abierta ? [abierta.version, abierta.grupo].filter(Boolean).join(' · ') : ''}</DialogDescription>
                    </DialogHeader>
                    {abierta && (
                        <div className="min-h-0 flex-1">
                            <VistaPreviaPdf
                                generar={async () => ({ url: URL.createObjectURL(await api.vista(abierta.id)), nombre: `${abierta.codigo}-formato.pdf` })}
                                clave={`formato-${abierta.id}`}
                                className="h-full"
                            />
                        </div>
                    )}
                </DialogContent>
            </Dialog>

            {/* Diagrama de flujo del cargo, a pedido: a la izquierda el flujo; a la derecha sus fichas por paso. */}
            <Dialog open={verDiagrama} onOpenChange={setVerDiagrama}>
                <DialogContent className={cn('shadcn-scope max-h-[94vh] overflow-y-auto', area ? 'sm:max-w-4xl' : 'sm:max-w-[560px]')}>
                    <DialogHeader>
                        <DialogTitle>Diagrama de flujo{area ? ` · ${area.cargo}` : ''}</DialogTitle>
                        <DialogDescription>Los pasos en violeta cambian según el cargo; en verde, la competencia y su monitoreo. Rhu-XX = OI-FoGe-Rhu-XX.</DialogDescription>
                    </DialogHeader>
                    {area ? (
                        <div className="grid gap-5 lg:grid-cols-[minmax(0,460px)_minmax(0,1fr)] lg:items-start">
                            <DiagramaRuta area={area} />
                            <div className="flex flex-col gap-3">
                                <h3 className="text-sm font-semibold">Fichas de este flujo</h3>
                                <p className="-mt-2 text-xs text-muted-foreground">Los formularios de cada paso para {area.cargo}. Pulse uno para ver su formato.</p>
                                {PASOS_RUTA.map((paso) => {
                                    if (pasoSaltado(paso, area)) return null;
                                    const forms = formulariosDelPaso(paso, area);
                                    if (!forms.length) return null;
                                    return (
                                        <section key={paso.n}>
                                            <p className="mb-1.5 text-xs font-semibold text-muted-foreground">{paso.n}. {paso.titulo}</p>
                                            <div className="flex flex-col gap-2">
                                                {forms.map((c) => (
                                                    <BotonFormulario key={`${paso.n}-${c}`} codigo={c} fichas={fichas}
                                                        onAbrir={(f) => { setAbierta(f); setVerDiagrama(false); }} violeta={!!paso.segunArea} />
                                                ))}
                                            </div>
                                        </section>
                                    );
                                })}
                            </div>
                        </div>
                    ) : <DiagramaRuta area={area} />}
                </DialogContent>
            </Dialog>
        </div>
    );
};

// Ícono y una línea de qué incluye la ruta de cada cargo de Medio Ambiente.
const ICONO_AREA: Record<string, React.ReactNode> = {
    'gc-contrat-muestreador': <IconUser size={20} stroke={1.75} />,
    'gc-contrat-jefe-terreno': <IconUserStar size={20} stroke={1.75} />,
    'gc-contrat-asistente-operativo': <IconClipboardList size={20} stroke={1.75} />,
    'gc-contrat-gem': <IconFlask size={20} stroke={1.75} />,
};
const resumenArea = (a: AreaRuta) => `Plan ${a.plan.join(', ')} · ${a.tp.length + a.sup.length} evaluaciones · 11 pasos con monitoreo anual`;

/** Contrataciones › Medio Ambiente: un panel de tarjetas con sus cargos, como el panel de Equipos. */
export const GcContratacionesMaPage: React.FC<{ onBack: () => void }> = ({ onBack }) => {
    const { setActiveSubmodule } = useNavStore();
    const opciones: HubOption[] = AREAS_MA.map((a) => ({
        id: a.id,
        label: a.cargo,
        icon: ICONO_AREA[a.id] ?? <IconUser size={20} stroke={1.75} />,
        description: resumenArea(a),
        grupo: 'Cargos de Medio Ambiente',
    }));
    return (
        <div className="shadcn-scope w-full p-4 md:p-6">
            <PageHeader
                title="Medio Ambiente"
                subtitle="Ruta de ingreso y capacitación de los cargos de Medio Ambiente. Elija un cargo para ver su ruta y sus formularios."
                onBack={onBack}
                breadcrumbItems={[{ label: 'Contrataciones', onClick: () => setActiveSubmodule(ID_CONTRATACIONES_GENERAL) }, { label: 'Medio Ambiente' }]}
            />
            <HubGrid options={opciones} onNavigate={(id) => setActiveSubmodule(id)} emptyText="No hay cargos de Medio Ambiente." />
        </div>
    );
};

export default GcContratacionesPage;
