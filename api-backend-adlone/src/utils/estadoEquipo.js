// Estado del equipo (columna mae_equipo.Estado, "ESTADO" en el inventario
// OI-FoGe-21). Son solo tres: Operativo, Dado de Baja y Fuera de Servicio.
// Las planillas traen variantes ("Operativa", "De Baja", "fuera de servicio"):
// se llevan siempre al nombre oficial para que filtros y reportes no se dividan.

export const ESTADOS_EQUIPO = ['Operativo', 'Fuera de Servicio', 'Dado de Baja'];

const plano = (v) => String(v).normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/\s+/g, ' ').trim();

const dos = (n) => String(n).padStart(2, '0');
// Fecha como 'YYYY-MM-DD'. Las columnas DATE llegan de mssql como Date a medianoche UTC; el formulario manda
// 'YYYY-MM-DD' y las planillas pueden traer 'DD/MM/YYYY'.
const aYmd = (v) => {
    if (!v) return null;
    if (v instanceof Date) return isNaN(v.getTime()) ? null : v.toISOString().slice(0, 10);
    const s = String(v).trim();
    let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (m) return `${m[1]}-${m[2]}-${m[3]}`;
    m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
    return m ? `${m[3]}-${dos(m[2])}-${dos(m[1])}` : null;
};
const hoyYmd = (hoy) => `${hoy.getFullYear()}-${dos(hoy.getMonth() + 1)}-${dos(hoy.getDate())}`;

/** La «Fecha Dado de Baja» ya llegó (es hoy o anterior): el equipo tiene que quedar Dado de Baja. */
export const bajaCumplida = (fechaBaja, hoy = new Date()) => {
    const f = aYmd(fechaBaja);
    return !!f && f <= hoyYmd(hoy);
};

/** Línea de observación de la baja automática: «28.10.26 Dado de baja automáticamente por su Fecha Dado de Baja.» */
export const lineaBajaAutomatica = (fechaBaja) => {
    const f = aYmd(fechaBaja) || hoyYmd(new Date());
    return `${f.slice(8, 10)}.${f.slice(5, 7)}.${f.slice(2, 4)} Dado de baja automáticamente por su Fecha Dado de Baja.`;
};

// Devuelve el estado oficial, null si viene vacío, o el texto original si no
// se reconoce (no se descarta un dato sin avisar).
export const normalizarEstadoEquipo = (valor) => {
    if (valor === null || valor === undefined || String(valor).trim() === '') return null;
    const t = plano(valor);
    if (t.includes('BAJA')) return 'Dado de Baja';
    // En mantención / calibración / reparación: no está disponible para terreno.
    if (t.includes('FUERA') || t.includes('MANTENC') || t.includes('CALIBRAC') || t.includes('REPARAC')) return 'Fuera de Servicio';
    if (t.startsWith('OPERATIV') || t === 'ACTIVO' || t === 'HABILITADO') return 'Operativo';
    return String(valor).trim();
};
