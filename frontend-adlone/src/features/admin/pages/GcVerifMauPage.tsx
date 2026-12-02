import React from 'react';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { MarcoVerificacionTerreno } from '../components/MarcoVerificacionTerreno';
import { SelectorMarca } from '../components/SelectorMarca';
import { EquipoDelMuestreo } from '../components/EquipoDelMuestreo';
import type { Marca } from '../services/verificacionTerreno.service';

// OI-FoMa-03 · Lista de verificación del muestreador automático. Del muestreo llegan el código del MAU, el de
// la sonda de caudal y el de la sonda de pH, que es la que aporta el error de temperatura.

const SiNo: React.FC<{ valor: boolean | null | undefined; editable: boolean; onChange: (v: boolean) => void }> =
    ({ valor, editable, onChange }) => (
        <div className="mt-1 flex gap-1">
            {[['SI', true], ['NO', false]].map(([texto, v]) => (
                <button
                    key={String(texto)}
                    type="button"
                    disabled={!editable}
                    onClick={() => onChange(v as boolean)}
                    className={cn('flex-1 rounded border px-2 py-1 text-[11px] transition-colors',
                        valor === v ? 'border-primary bg-primary/10 font-semibold text-primary' : 'border-border hover:bg-muted')}
                >
                    {texto}
                </button>
            ))}
        </div>
    );

export const GcVerifMauPage: React.FC<{ onBack: () => void }> = ({ onBack }) => (
    <MarcoVerificacionTerreno
        tipo="mau"
        titulo="Muestreador Automático"
        subtitulo="Formulario OI-FoMa-03: verificación del MAU y la sonda de caudal usados en el muestreo."
        onBack={onBack}
        soloVista
        avisoSoloVista="Estas fichas las completa el muestreador. Aquí sólo se revisan las que ya terminó y firmó; Gestión de Calidad no las crea ni las modifica."
    >
        {({ datos, items, muestreo, editable, set }) => {
            const marcas = (datos.items || {}) as Record<string, Marca>;
            return (
                <>
                    <EquipoDelMuestreo
                        titulo="Muestreador automático"
                        codigo={datos.codigo_equipo}
                        muestreo={muestreo}
                        sinEquipo="Este muestreo no registra un muestreador automático en uso: no hay equipo que verificar."
                    />
                    <EquipoDelMuestreo
                        titulo="Sonda de caudal"
                        codigo={datos.codigo_sonda_caudal}
                        muestreo={muestreo}
                        sinEquipo="Este muestreo no registra una sonda de caudal en uso."
                    />

                    <EquipoDelMuestreo
                        titulo="Sonda de pH"
                        codigo={datos.codigo_sonda_ph}
                        errores={[datos.error_t0, datos.error_t15, datos.error_t30]}
                        muestreo={muestreo}
                        sinEquipo="Este muestreo no registra una sonda de pH en uso."
                    />

                    {items.mau.map(({ grupo, items: lista }) => (
                        <SelectorMarca
                            key={grupo}
                            titulo={grupo}
                            items={lista}
                            valores={marcas}
                            editable={editable}
                            onChange={(v) => set({ items: v })}
                        />
                    ))}

                    <div>
                        <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Verificación</p>
                        <div className="mt-1 grid grid-cols-2 gap-2">
                            <div>
                                <span className="text-[10px] text-muted-foreground">Nivel real ±5%</span>
                                <Input value={datos.nivel_real ?? ''} type="number" step="0.001" disabled={!editable}
                                    onChange={(e) => set({ nivel_real: e.target.value === '' ? null : Number(e.target.value) })}
                                    className="h-8 text-xs" />
                            </div>
                            <div>
                                <span className="text-[10px] text-muted-foreground">Nivel equipo ±5%</span>
                                <Input value={datos.nivel_equipo ?? ''} type="number" step="0.001" disabled={!editable}
                                    onChange={(e) => set({ nivel_equipo: e.target.value === '' ? null : Number(e.target.value) })}
                                    className="h-8 text-xs" />
                            </div>
                        </div>
                        <span className="text-[10px] text-muted-foreground">Acepta medición de nivel</span>
                        <SiNo valor={datos.acepta_nivel} editable={editable} onChange={(v) => set({ acepta_nivel: v })} />

                        <div className="mt-2 grid grid-cols-2 gap-2">
                            <div>
                                <span className="text-[10px] text-muted-foreground">Volumen obtenido</span>
                                <Input value={datos.volumen_obtenido ?? ''} type="number" step="0.001" disabled={!editable}
                                    onChange={(e) => set({ volumen_obtenido: e.target.value === '' ? null : Number(e.target.value) })}
                                    className="h-8 text-xs" />
                            </div>
                            <div>
                                <span className="text-[10px] text-muted-foreground">Volumen real</span>
                                <Input value={datos.volumen_real ?? ''} type="number" step="0.001" disabled={!editable}
                                    onChange={(e) => set({ volumen_real: e.target.value === '' ? null : Number(e.target.value) })}
                                    className="h-8 text-xs" />
                            </div>
                        </div>
                        <span className="text-[10px] text-muted-foreground">Acepta medición de volumen</span>
                        <SiNo valor={datos.acepta_volumen} editable={editable} onChange={(v) => set({ acepta_volumen: v })} />

                        <p className="mt-2 text-[11px] text-muted-foreground">
                            Inicio <strong className="text-foreground">{datos.hora_inicio || '—'}</strong>
                            {' · '}Término <strong className="text-foreground">{datos.hora_termino || '—'}</strong>
                            <span className="ml-1">(del muestreo)</span>
                        </p>
                    </div>
                </>
            );
        }}
    </MarcoVerificacionTerreno>
);

export default GcVerifMauPage;
