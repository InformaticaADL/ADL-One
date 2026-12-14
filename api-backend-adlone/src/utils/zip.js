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

/**
 * Lee las entradas de un ZIP (sin ZIP64) cuyo nombre cumpla `filtro`: [{ nombre, datos }]. Sirve para mirar por dentro un
 * Word (.docx) o un Excel (.xlsx), que son ZIP. Solo «stored» y «deflate», que es lo que usan Office y LibreOffice.
 * `maxBytes` acota lo que se descomprime por entrada (un XML de encabezado pesa pocos KB).
 */
export const leerZip = (buffer, filtro = () => true, { maxBytes = 20 * 1024 * 1024 } = {}) => {
    // Fin del directorio central: firma 0x06054b50, buscando desde el final (puede llevar un comentario de hasta 64 KB).
    let fin = -1;
    for (let i = buffer.length - 22; i >= Math.max(0, buffer.length - 22 - 0xffff); i--) {
        if (buffer.readUInt32LE(i) === 0x06054b50) { fin = i; break; }
    }
    if (fin < 0) throw new Error('El archivo no es un ZIP válido.');
    const total = buffer.readUInt16LE(fin + 10);
    let p = buffer.readUInt32LE(fin + 16);
    const salida = [];
    for (let n = 0; n < total; n++) {
        if (p + 46 > buffer.length || buffer.readUInt32LE(p) !== 0x02014b50) throw new Error('El ZIP está dañado.');
        const metodo = buffer.readUInt16LE(p + 10);
        const comprimido = buffer.readUInt32LE(p + 20);
        const largoNombre = buffer.readUInt16LE(p + 28);
        const largoExtra = buffer.readUInt16LE(p + 30);
        const largoComentario = buffer.readUInt16LE(p + 32);
        const local = buffer.readUInt32LE(p + 42);
        const nombre = buffer.subarray(p + 46, p + 46 + largoNombre).toString('utf8');
        p += 46 + largoNombre + largoExtra + largoComentario;
        if (!filtro(nombre)) continue;
        if (local + 30 > buffer.length || buffer.readUInt32LE(local) !== 0x04034b50) throw new Error('El ZIP está dañado.');
        const inicio = local + 30 + buffer.readUInt16LE(local + 26) + buffer.readUInt16LE(local + 28);
        const crudo = buffer.subarray(inicio, inicio + comprimido);
        let datos;
        if (metodo === 0) datos = Buffer.from(crudo);
        else if (metodo === 8) datos = zlib.inflateRawSync(crudo, { maxOutputLength: maxBytes });
        else continue; // otro método de compresión: se omite esa entrada
        salida.push({ nombre, datos });
    }
    return salida;
};
