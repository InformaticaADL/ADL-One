import React from 'react';
import { PASOS_RUTA, pasoSaltado, type AreaRuta, type CodigoRhu, type FaseRuta } from '../../utils/rutaIngreso';

// Diagrama de flujo de la ruta de ingreso y capacitación (11 pasos), armado desde PASOS_RUTA para que siga a la ruta.
// Con cargo: los pasos 5, 7 y 8 dicen sus formularios; si no tiene evaluación teórica/práctica, el 7 se ve apagado.
// Mismo dibujo que el diagrama compartido con Calidad: fases en bandas, decisiones en amarillo, vueltas atrás en rojo.

const VIOLETA = '#7C5CC4';
const AMARILLO = '#E5B91E';
const ROJO = 'var(--color-destructive)';
const VERDE = 'var(--color-success)';
const AZUL = 'var(--color-primary)';
const TINTA = 'var(--color-foreground)';
const SUAVE = 'var(--color-muted-foreground)';
const FONDO = 'var(--color-card)';
const BANDA = 'var(--color-muted)';

const X = 80, W = 310, CX = X + W / 2;

const corto = (c: CodigoRhu[]) => (c.length > 3 ? `${c.slice(0, 3).join(', ')}… (${c.length})` : c.join(', '));

/** Líneas bajo el título de cada paso. */
function lineas(n: number, area?: AreaRuta): string[] {
    switch (n) {
        case 1: return ['Rhu-43 · Entrevista de candidato'];
        case 2: return ['Rhu-14 Solicitud · Rhu-02 Ficha', 'Rhu-01 Contrato'];
        case 3: return ['Rhu-03 con Rhu-15, Rhu-16 y Rhu-40', 'Rhu-12 Firmas · Rhu-13 EPP · Rhu-17'];
        case 4: return ['Rhu-09 → Rhu-10 Programa de capacitación'];
        case 5: return [area ? `${area.plan.join(', ')} · ${area.etiqueta}` : 'Según el cargo · 7 planes'];
        case 6: return ['Rhu-05 Interna · externa: Rhu-18'];
        case 7: return [area ? (area.tp.length ? corto(area.tp) : 'Sin formulario propio: queda en el Rhu-06') : 'Según el cargo'];
        case 8: return [area ? corto(area.sup) : 'Según el cargo'];
        case 9: return ['Rhu-06 → llena Rhu-07 Antecedentes', 'Aprueba con 70 % o más'];
        case 10: return ['Rhu-04 · Autorización de competencia'];
        case 11: return ['Rhu-34 Programa · Rhu-35 Registro', 'Rhu-39 Imparcialidad en el muestreo'];
        default: return [];
    }
}

type Item = { k: 'pill' } | { k: 'paso'; n: number } | { k: 'dec'; id: 'd1' | 'd2' | 'd3'; texto: string };

// El recorrido de arriba abajo, por fase. Las decisiones van después del paso que las produce.
const FASES: { fase: FaseRuta; items: Item[] }[] = (['Selección', 'Ingreso', 'Capacitación', 'Competencia'] as FaseRuta[]).map((fase) => ({
    fase,
    items: [
        ...(fase === 'Selección' ? [{ k: 'pill' } as Item] : []),
        ...PASOS_RUTA.filter((p) => p.fase === fase).flatMap((p): Item[] => {
            const paso: Item = { k: 'paso', n: p.n };
            if (p.n === 1) return [paso, { k: 'dec', id: 'd1', texto: '¿Seleccionado?' }];
            if (p.n === 9) return [paso, { k: 'dec', id: 'd2', texto: '¿Aprueba?' }];
            if (p.n === 11) return [paso, { k: 'dec', id: 'd3', texto: '¿Cumple?' }];
            return [paso];
        }),
    ],
}));

/** Texto con los Rhu-XX resaltados. */
const Linea: React.FC<{ x: number; y: number; texto: string; color: string }> = ({ x, y, texto, color }) => (
    <text x={x} y={y} fontSize="11.5" fill={SUAVE}>
        {texto.split(/(Rhu-\d{2})/).filter(Boolean).map((parte, i) => (/^Rhu-\d{2}$/.test(parte)
            ? <tspan key={i} fontFamily="ui-monospace, Consolas, monospace" fontWeight="600" fill={color}>{parte}</tspan>
            : <tspan key={i}>{parte}</tspan>))}
    </text>
);

export const DiagramaRuta: React.FC<{ area?: AreaRuta }> = ({ area }) => {
    const bandas: React.ReactNode[] = [];
    const nodos: React.ReactNode[] = [];
    const pos: Record<string, { y: number; h: number }> = {};
    let y = 0;

    FASES.forEach((f, fi) => {
        const inicio = y;
        y += 12;
        f.items.forEach((it, ii) => {
            if (it.k === 'pill') {
                nodos.push(
                    <g key="pill">
                        <rect x={CX - 100} y={y} width="200" height="30" rx="15" fill={FONDO} stroke={AZUL} strokeWidth="2" />
                        <text x={CX} y={y + 20} textAnchor="middle" fontSize="13.5" fontWeight="700" fill={TINTA}>Inicio · nuevo candidato</text>
                    </g>,
                );
                y += 30;
            } else if (it.k === 'paso') {
                const paso = PASOS_RUTA.find((p) => p.n === it.n)!;
                const ls = lineas(it.n, area);
                const h = 52 + 17 * (ls.length - 1);
                const color = paso.segunArea ? VIOLETA : paso.fase === 'Competencia' ? VERDE : AZUL;
                const apagado = pasoSaltado(paso, area);
                nodos.push(
                    <g key={`p${it.n}`} opacity={apagado ? 0.5 : 1}>
                        <rect x={X} y={y} width={W} height={h} rx="9" fill={FONDO} stroke={color} strokeWidth="2" strokeDasharray={apagado ? '6 4' : undefined} />
                        <circle cx={X + 20} cy={y + h / 2} r="11" fill={color} />
                        <text x={X + 20} y={y + h / 2 + 4} textAnchor="middle" fontSize="12" fontWeight="800" fill="#FFFFFF">{it.n}</text>
                        <text x={X + 40} y={y + 21} fontSize="13.5" fontWeight="700" fill={TINTA}>{paso.titulo}</text>
                        {ls.map((l, i) => <Linea key={i} x={X + 40} y={y + 40 + 17 * i} texto={l} color={color} />)}
                    </g>,
                );
                pos[`p${it.n}`] = { y, h };
                y += h;
            } else {
                const cy = y + 26;
                nodos.push(
                    <g key={it.id}>
                        <path d={`M${CX} ${y}L${CX + 70} ${cy}L${CX} ${y + 52}L${CX - 70} ${cy}Z`} fill={AMARILLO} stroke="#9A7A00" strokeWidth="2" />
                        <text x={CX} y={cy + 4} textAnchor="middle" fontSize="12.5" fontWeight="700" fill="#101418">{it.texto}</text>
                        {it.id === 'd1' && (
                            <>
                                <line x1={CX + 70} y1={cy} x2={CX + 93} y2={cy} stroke={ROJO} strokeWidth="2" markerEnd="url(#ruta-n)" />
                                <text x={CX + 75} y={cy - 6} fontSize="11.5" fontWeight="700" fill={ROJO}>No</text>
                                <rect x={CX + 97} y={cy - 13} width="124" height="26" rx="13" fill={FONDO} stroke={ROJO} strokeWidth="2" />
                                <text x={CX + 159} y={cy + 4} textAnchor="middle" fontSize="12" fontWeight="700" fill={ROJO}>Fin: no continúa</text>
                            </>
                        )}
                    </g>,
                );
                pos[it.id] = { y: cy, h: 0 };
                y += 52;
            }
            const ultimo = fi === FASES.length - 1 && ii === f.items.length - 1;
            if (ultimo) return;
            const salto = ii === f.items.length - 1 ? 28 : 16; // entre fases la flecha cruza el margen de las bandas
            nodos.push(<line key={`f${fi}-${ii}`} x1={CX} y1={y} x2={CX} y2={y + salto - 2} stroke={SUAVE} strokeWidth="2" markerEnd="url(#ruta-a)" />);
            if (it.k === 'dec') nodos.push(<text key={`si${fi}-${ii}`} x={CX + 8} y={y + salto / 2 + 4} fontSize="11.5" fontWeight="700" fill={VERDE}>Sí</text>);
            y += salto;
        });
        const fin = y + 10;
        bandas.push(
            <g key={f.fase}>
                <rect x="0" y={inicio} width="470" height={fin - inicio} rx="10" fill={BANDA} opacity="0.45" />
                <text transform={`translate(18 ${(inicio + fin) / 2}) rotate(-90)`} textAnchor="middle" fontSize="11" fontWeight="700" fill={SUAVE} letterSpacing="0.5">
                    {f.fase.toUpperCase()}
                </text>
            </g>,
        );
        y = fin + 6;
    });
    const alto = y - 6;

    // Vueltas: por la derecha (x 432) o por la izquierda (x 52) hasta el centro del paso destino.
    const vuelta = (lado: 'der' | 'izq', desde: string, hacia: string, color: string, marker: string, corto: string, largo: string) => {
        const dy = pos[desde].y, p = pos[hacia], ty = p.y + p.h / 2, der = lado === 'der';
        const d = der ? `M${CX + 70} ${dy}H432V${ty}H${X + W + 4}` : `M${CX - 70} ${dy}H52V${ty}H${X - 4}`;
        const my = (dy + ty) / 2;
        return (
            <g key={`${desde}-${hacia}-${lado}`}>
                <path d={d} fill="none" stroke={color} strokeWidth="2" markerEnd={`url(#${marker})`} />
                <text x={der ? CX + 76 : CX - 92} y={dy - 6} fontSize="11.5" fontWeight="700" fill={color}>{corto}</text>
                <text transform={der ? `translate(447 ${my}) rotate(90)` : `translate(42 ${my}) rotate(-90)`} textAnchor="middle" fontSize="11.5" fontWeight="700" fill={color}>{largo}</text>
            </g>
        );
    };

    return (
        <svg viewBox={`0 0 470 ${alto}`} className="h-auto w-full max-w-[470px]" role="img"
            aria-label={`Ruta de ingreso y capacitación${area ? ` de ${area.cargo}` : ''} en 11 pasos: entrevista; contratación; inducción; detección de necesidades; plan de entrenamiento; capacitación; evaluación teórica y/o práctica; evaluación por supervisión; evaluación de capacitación, que si no aprueba vuelve a la capacitación; entrega de competencia; y monitoreo anual, que si no cumple vuelve a detección de necesidades.`}>
            <defs>
                <marker id="ruta-a" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0L10 5L0 10z" fill={SUAVE} /></marker>
                <marker id="ruta-n" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0L10 5L0 10z" fill={ROJO} /></marker>
                <marker id="ruta-o" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0L10 5L0 10z" fill={VERDE} /></marker>
            </defs>
            {bandas}
            {nodos}
            {vuelta('der', 'd2', 'p6', ROJO, 'ruta-n', 'No', 'vuelve a reforzar')}
            {vuelta('der', 'd3', 'p11', VERDE, 'ruta-o', 'Sí', 'al año siguiente')}
            {vuelta('izq', 'd3', 'p4', ROJO, 'ruta-n', 'No', 'revisa competencia (Rhu-04) y reentrena')}
        </svg>
    );
};

export default DiagramaRuta;
