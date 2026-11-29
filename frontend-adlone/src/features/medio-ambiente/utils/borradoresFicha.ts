// Borradores de «Nueva ficha de ingreso»: varios por persona, cada uno con nombre, guardados en este navegador.

export interface BorradorFicha {
    id: string;
    nombre: string;
    /** El usuario le puso nombre: el autoguardado no se lo cambia. */
    nombrePropio?: boolean;
    guardadoEn: number;
    datos: any;
}

type Almacen = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

const claveLista = (idUsuario: unknown) => `adlone:borradores-visita:${idUsuario ?? 0}`;
/** Borrador único de la versión anterior: se pasa a la lista la primera vez. */
const claveAnterior = (idUsuario: unknown) => `adlone:borrador-visita-v2:${idUsuario ?? 0}`;

export const nuevoIdBorrador = () => `b${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;

export const nombreAutomatico = (datos: any, cuando: number = Date.now()): string => {
    const puntos: string[] = (datos?.puntos || []).map((p: any) => String(p?.puntoMuestreo || '').trim()).filter(Boolean);
    if (puntos.length > 0) return puntos.length > 2 ? `${puntos.slice(0, 2).join(', ')} y ${puntos.length - 2} más` : puntos.join(', ');
    const f = new Date(cuando);
    const dos = (n: number) => String(n).padStart(2, '0');
    return `Ficha del ${dos(f.getDate())}/${dos(f.getMonth() + 1)} a las ${dos(f.getHours())}:${dos(f.getMinutes())}`;
};

const leerJson = (almacen: Almacen, clave: string): any => {
    try { return JSON.parse(almacen.getItem(clave) || 'null'); } catch { return null; }
};

const escribirLista = (idUsuario: unknown, lista: BorradorFicha[], almacen: Almacen): boolean => {
    try { almacen.setItem(claveLista(idUsuario), JSON.stringify(lista)); return true; } catch { return false; }
};

/** Los borradores guardados, del más reciente al más antiguo. */
export const leerBorradores = (idUsuario: unknown, almacen: Almacen = localStorage): BorradorFicha[] => {
    const guardada = leerJson(almacen, claveLista(idUsuario));
    let lista: BorradorFicha[] = Array.isArray(guardada) ? guardada.filter((b) => b && b.id && b.datos) : [];
    const anterior = leerJson(almacen, claveAnterior(idUsuario));
    if (anterior?.version === 2) {
        const cuando = Number(anterior.guardadoEn) || Date.now();
        lista = [...lista, { id: nuevoIdBorrador(), nombre: nombreAutomatico(anterior, cuando), guardadoEn: cuando, datos: anterior }];
        // Solo se borra el antiguo si quedó guardado en la lista
        if (escribirLista(idUsuario, lista, almacen)) { try { almacen.removeItem(claveAnterior(idUsuario)); } catch { /* sin acceso */ } }
    }
    return [...lista].sort((a, b) => b.guardadoEn - a.guardadoEn);
};

/** Crea o actualiza un borrador (por id). false si el navegador no pudo guardarlo. */
export const guardarBorrador = (idUsuario: unknown, borrador: BorradorFicha, almacen: Almacen = localStorage): boolean =>
    escribirLista(idUsuario, [borrador, ...leerBorradores(idUsuario, almacen).filter((b) => b.id !== borrador.id)], almacen);

export const eliminarBorrador = (idUsuario: unknown, id: string, almacen: Almacen = localStorage): boolean =>
    escribirLista(idUsuario, leerBorradores(idUsuario, almacen).filter((b) => b.id !== id), almacen);
