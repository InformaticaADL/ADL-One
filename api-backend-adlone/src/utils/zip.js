import zlib from 'zlib';

// ZIP mínimo, sin compresión («stored»): para descargar un expediente de varios PDF de una vez. Los PDF y las imágenes
// ya vienen comprimidos, así que comprimirlos de nuevo casi no ahorra y solo gasta tiempo. Nombres en UTF-8 (tildes).
// Sin ZIP64: cada archivo y el total deben pesar menos de 4 GB.

const LIMITE = 0xffffffff;

/** Fecha y hora en el formato MS-DOS que usa ZIP. */
const fechaDos = (d) => ({
    hora: (d.getHours() << 11) | (d.getMinutes() << 5) | Math.floor(d.getSeconds() / 2),
    dia: ((Math.max(d.getFullYear(), 1980) - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(),
});

/**
 * Arma un ZIP con `entradas`: [{ nombre: 'carpeta/archivo.pdf', datos: Buffer, fecha?: Date }].
 * Los nombres usan «/» como separador; no pueden empezar con «/» ni contener «..».
 */
export const crearZip = (entradas) => {
    const locales = [];
    const centrales = [];
    let desplazamiento = 0;
    for (const e of entradas) {
        const nombre = Buffer.from(String(e.nombre).replace(/\\/g, '/'), 'utf8');
        if (/^\/|(^|\/)\.\.(\/|$)/.test(String(e.nombre))) throw new Error(`Nombre no permitido en el ZIP: ${e.nombre}`);
        const datos = Buffer.isBuffer(e.datos) ? e.datos : Buffer.from(e.datos);
        if (datos.length >= LIMITE || desplazamiento >= LIMITE) throw new Error('El ZIP supera los 4 GB.');
        const crc = zlib.crc32(datos);
        const { hora, dia } = fechaDos(e.fecha ?? new Date());

        const local = Buffer.alloc(30);
        local.writeUInt32LE(0x04034b50, 0);   // firma de cabecera local
        local.writeUInt16LE(20, 4);           // versión necesaria
        local.writeUInt16LE(0x0800, 6);       // bit 11: nombre en UTF-8
        local.writeUInt16LE(0, 8);            // método 0: sin compresión
        local.writeUInt16LE(hora, 10);
        local.writeUInt16LE(dia, 12);
        local.writeUInt32LE(crc, 14);
        local.writeUInt32LE(datos.length, 18); // tamaño comprimido
        local.writeUInt32LE(datos.length, 22); // tamaño real
        local.writeUInt16LE(nombre.length, 26);
        local.writeUInt16LE(0, 28);           // sin campo extra
        locales.push(local, nombre, datos);

        const central = Buffer.alloc(46);
        central.writeUInt32LE(0x02014b50, 0); // firma del directorio central
        central.writeUInt16LE(20, 4);         // hecho por
        central.writeUInt16LE(20, 6);         // versión necesaria
        central.writeUInt16LE(0x0800, 8);
        central.writeUInt16LE(0, 10);
        central.writeUInt16LE(hora, 12);
        central.writeUInt16LE(dia, 14);
        central.writeUInt32LE(crc, 16);
        central.writeUInt32LE(datos.length, 20);
        central.writeUInt32LE(datos.length, 24);
        central.writeUInt16LE(nombre.length, 28);
        // 30 extra, 32 comentario, 34 disco, 36 atributos internos, 38 atributos externos: en cero
        central.writeUInt32LE(desplazamiento, 42);
        centrales.push(central, nombre);

        desplazamiento += local.length + nombre.length + datos.length;
    }
    const directorio = Buffer.concat(centrales);
    const fin = Buffer.alloc(22);
    fin.writeUInt32LE(0x06054b50, 0);         // fin del directorio central
    fin.writeUInt16LE(entradas.length, 8);
    fin.writeUInt16LE(entradas.length, 10);
    fin.writeUInt32LE(directorio.length, 12);
    fin.writeUInt32LE(desplazamiento, 16);
    return Buffer.concat([...locales, directorio, fin]);
};
