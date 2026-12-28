import React from 'react';

// Diagrama del flujo de una competencia del muestreador: el primer año (capacitación) y el monitoreo anual, con las
// decisiones del proceso (¿aprueba? ¿cumple?) y las vueltas atrás. Mismo estilo que el diagrama de Contrataciones
// (fases en bandas, pasos en tarjetas, decisiones en amarillo, vueltas en rojo). Se arma desde la lista de pasos, así
// que sigue al flujo real (utils/flujoCompetencia.js). Se muestra al entrar a Gestión de competencias.

const VERDE = 'var(--color-success)';
const AMARILLO = '#E5B91E';
const ROJO = 'var(--color-destructive)';
const AZUL = 'var(--color-primary)';
const VIOLETA = '#7C5CC4';
const TINTA = 'var(--color-foreground)';
const SUAVE = 'var(--color-muted-foreground)';
const FONDO = 'var(--color-card)';
const BANDA = 'var(--color-muted)';

const X = 80, W = 310, CX = X + W / 2;
const ANCHO = 520; // ancho del lienzo: deja aire a la derecha para los tres carriles de retorno

type Paso = { n: number; codigo: string; titulo: string; lineas: string[]; persona?: boolean };
type Item = { k: 'pill' } | { k: 'paso'; p: Paso } | { k: 'dec'; id: 'd1' | 'd2'; texto: string };

// El recorrido, por fase. Las decisiones van después del paso que las produce.
const FASES: { fase: string; items: Item[] }[] = [
    {
        fase: 'Capacitación (primer año)',
        items: [
            { k: 'pill' },
            { k: 'paso', p: { n: 1, codigo: 'Rhu-09', titulo: 'Detección de necesidades', lineas: ['De la persona · vale para todas sus competencias'], persona: true } },
            { k: 'paso', p: { n: 2, codigo: 'Rhu-11', titulo: 'Plan de entrenamiento', lineas: ['De la persona'], persona: true } },
            { k: 'paso', p: { n: 3, codigo: 'Rhu-05', titulo: 'Capacitación interna', lineas: ['De la persona'], persona: true } },
            { k: 'paso', p: { n: 4, codigo: 'Rhu-06', titulo: 'Evaluación práctica', lineas: ['Por competencia'] } },
            { k: 'paso', p: { n: 5, codigo: 'Rhu-20', titulo: 'Evaluación de eficacia del muestreo', lineas: ['Por competencia'] } },
            { k: 'paso', p: { n: 6, codigo: 'Rhu-06', titulo: 'Evaluación por supervisión', lineas: ['Por competencia'] } },
            { k: 'paso', p: { n: 7, codigo: 'Rhu-35', titulo: 'Supervisión / monitoreo de proceso', lineas: ['Por competencia'] } },
            { k: 'dec', id: 'd1', texto: '¿Aprueba?' },
            { k: 'paso', p: { n: 8, codigo: 'Rhu-04', titulo: 'Autorización de competencia', lineas: ['Con los 8 pasos: queda Autorizada'] } },
        ],
    },
    {
        fase: 'Monitoreo anual',
        items: [
            { k: 'paso', p: { n: 9, codigo: 'Rhu-35', titulo: 'Supervisión / monitoreo de proceso', lineas: ['Cada año tras la autorización'] } },
            { k: 'paso', p: { n: 10, codigo: 'Rhu-39', titulo: 'Supervisión integral (monitoreo anual)', lineas: ['Aprobado: renueva un año'] } },
            { k: 'dec', id: 'd2', texto: '¿Cumple?' },
        ],
    },
];

/** Texto con los Rhu-XX resaltados. */
const Linea: React.FC<{ x: number; y: number; texto: string; color: string }> = ({ x, y, texto, color }) => (
    <text x={x} y={y} fontSize="11.5" fill={SUAVE}>
        {texto.split(/(Rhu-\d{2})/).filter(Boolean).map((parte, i) => (/^Rhu-\d{2}$/.test(parte)
            ? <tspan key={i} fontFamily="ui-monospace, Consolas, monospace" fontWeight="600" fill={color}>{parte}</tspan>
            : <tspan key={i}>{parte}</tspan>))}
    </text>
);

export const DiagramaFlujoCompetencia: React.FC = () => {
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
                        <rect x={CX - 110} y={y} width="220" height="30" rx="15" fill={FONDO} stroke={AZUL} strokeWidth="2" />
                        <text x={CX} y={y + 20} textAnchor="middle" fontSize="13" fontWeight="700" fill={TINTA}>Inicio · competencia por habilitar</text>
                    </g>,
                );
                y += 30;
            } else if (it.k === 'paso') {
                const p = it.p;
                const h = 52 + 17 * (p.lineas.length - 1);
                const color = f.fase === 'Monitoreo anual' ? VERDE : p.persona ? VIOLETA : AZUL;
                nodos.push(
                    <g key={`p${p.n}`}>
                        <rect x={X} y={y} width={W} height={h} rx="9" fill={FONDO} stroke={color} strokeWidth="2" />
                        <circle cx={X + 20} cy={y + h / 2} r="11" fill={color} />
                        <text x={X + 20} y={y + h / 2 + 4} textAnchor="middle" fontSize="12" fontWeight="800" fill="#FFFFFF">{p.n}</text>
                        <text x={X + 40} y={y + 21} fontSize="13" fontWeight="700" fill={TINTA}>
                            <tspan fontFamily="ui-monospace, Consolas, monospace" fill={color}>{p.codigo}</tspan>
                            <tspan> · {p.titulo}</tspan>
                        </text>
                        {p.lineas.map((l, i) => <Linea key={i} x={X + 40} y={y + 40 + 17 * i} texto={l} color={color} />)}
                    </g>,
                );
                pos[`p${p.n}`] = { y, h };
                y += h;
            } else {
                const cy = y + 26;
                nodos.push(
                    <g key={it.id}>
                        <path d={`M${CX} ${y}L${CX + 70} ${cy}L${CX} ${y + 52}L${CX - 70} ${cy}Z`} fill={AMARILLO} stroke="#9A7A00" strokeWidth="2" />
                        <text x={CX} y={cy + 4} textAnchor="middle" fontSize="12.5" fontWeight="700" fill="#101418">{it.texto}</text>
                    </g>,
                );
                pos[it.id] = { y: cy, h: 0 };
                y += 52;
            }
            const ultimo = fi === FASES.length - 1 && ii === f.items.length - 1;
            if (ultimo) return;
            const salto = ii === f.items.length - 1 ? 28 : 16;
            nodos.push(<line key={`f${fi}-${ii}`} x1={CX} y1={y} x2={CX} y2={y + salto - 2} stroke={SUAVE} strokeWidth="2" markerEnd="url(#comp-a)" />);
            if (it.k === 'dec') nodos.push(<text key={`si${fi}-${ii}`} x={CX + 8} y={y + salto / 2 + 4} fontSize="11.5" fontWeight="700" fill={VERDE}>Sí</text>);
            y += salto;
        });
        const fin = y + 10;
        bandas.push(
            <g key={f.fase}>
                <rect x="0" y={inicio} width={ANCHO} height={fin - inicio} rx="10" fill={BANDA} opacity="0.45" />
                <text transform={`translate(18 ${(inicio + fin) / 2}) rotate(-90)`} textAnchor="middle" fontSize="11" fontWeight="700" fill={SUAVE} letterSpacing="0.5">
                    {f.fase.toUpperCase()}
                </text>
            </g>,
        );
        y = fin + 6;
    });
    const alto = y - 6;

    // Vueltas de retorno: cada una en su propio carril vertical (lane) con esquinas redondeadas,
    // para que se distingan y no se solapen. Sale por el vértice derecho de la decisión, sube/baja
    // por el carril y entra por el borde derecho del paso destino con su flecha.
    const BORDE = X + W; // borde derecho de las tarjetas
    const vuelta = (desde: string, hacia: string, color: string, marker: string, corto: string, largo: string, lane: number) => {
        const dy = pos[desde].y, p = pos[hacia], ty = p.y + p.h / 2;
        const my = (dy + ty) / 2;
        const r = 9;                       // radio de las esquinas
        const sube = ty < dy;              // el destino está arriba del origen
        const v1 = sube ? dy - r : dy + r; // primer tramo vertical tras la esquina
        const v2 = sube ? ty + r : ty - r;
        const d = [
            `M${CX + 70} ${dy}`,               // vértice derecho de la decisión
            `H${lane - r}`,                    // tramo horizontal hasta el carril
            `Q${lane} ${dy} ${lane} ${v1}`,    // esquina
            `V${v2}`,                          // tramo vertical por el carril
            `Q${lane} ${ty} ${lane - r} ${ty}`, // esquina
            `H${BORDE + 4}`,                   // entra al borde derecho del paso
        ].join(' ');
        return (
            <g key={`${desde}-${hacia}`}>
                <path d={d} fill="none" stroke={color} strokeWidth="2.25" markerEnd={`url(#${marker})`} />
                {/* etiqueta corta (Sí/No) en una cápsula sobre el arranque del carril */}
                <g transform={`translate(${lane} ${dy - 13})`}>
                    <rect x={-13} y={-11} width={26} height={17} rx="8.5" fill={color} />
                    <text x={0} y={1} textAnchor="middle" fontSize="11" fontWeight="800" fill="#FFFFFF">{corto}</text>
                </g>
                {/* etiqueta larga, girada y centrada en el carril */}
                <text transform={`translate(${lane + 13} ${my}) rotate(90)`} textAnchor="middle" fontSize="11" fontWeight="700" fill={color}>{largo}</text>
            </g>
        );
    };

    return (
        <svg viewBox={`0 0 ${ANCHO} ${alto}`} className="h-auto w-full max-w-[500px]" role="img"
            aria-label="Flujo de una competencia: ocho pasos del primer año (detección de necesidades, plan de entrenamiento, capacitación interna, evaluación práctica, evaluación de eficacia, evaluación por supervisión, supervisión de proceso y, si aprueba, autorización de la competencia) y el monitoreo anual (supervisión y supervisión integral Rhu-39), que si no cumple vuelve a la evaluación por supervisión.">
            <defs>
                <marker id="comp-a" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0L10 5L0 10z" fill={SUAVE} /></marker>
                <marker id="comp-n" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0L10 5L0 10z" fill={ROJO} /></marker>
                <marker id="comp-o" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0L10 5L0 10z" fill={VERDE} /></marker>
            </defs>
            {bandas}
            {nodos}
            {vuelta('d2', 'p9', VERDE, 'comp-o', 'Sí', 'al año siguiente', 414)}
            {vuelta('d1', 'p4', ROJO, 'comp-n', 'No', 'vuelve a reforzar y reevaluar', 446)}
            {vuelta('d2', 'p6', ROJO, 'comp-n', 'No', 'se deshabilita y reentrena', 480)}
        </svg>
    );
};

export default DiagramaFlujoCompetencia;
