// Escanear un documento con el celular (ADL One · Contrataciones).
// Cada foto que se toma con la cámara del teléfono es una hoja. Se reduce a un tamaño razonable, se puede mejorar como
// escáner (blanco y negro con más contraste) y al enviar el servidor arma un PDF con todas las hojas, en este orden.
(function () {
    'use strict';
    var token = location.pathname.split('/').filter(Boolean).pop();
    // Base de la página (ej. /firma/escaneo), sin el token: sirve directo o detrás de nginx con otra base.
    var base = location.pathname.replace(/\/[a-f0-9]{64}\/?$/, '');
    var MAX_LADO = 2000;          // px del lado mayor de cada hoja
    var CALIDAD = 0.85;           // JPEG
    var MAX_HOJAS = 40;
    var hojas = [];               // { original: Blob, mejorada: Blob, url: string }
    var enviando = false;

    var $ = function (id) { return document.getElementById(id); };
    var camara = $('camara'), btnEscanear = $('btnEscanear'), btnEnviar = $('btnEnviar'), mejorar = $('mejorar');

    function mostrarError(texto) { $('error').textContent = texto; $('error').classList.remove('oculto'); }
    function ocultarError() { $('error').classList.add('oculto'); }

    // Datos de la sesión (título del formulario). Si el QR venció o ya se usó, se avisa y no se deja escanear.
    fetch(base + '/' + token + '/info').then(function (r) { return r.json(); }).then(function (j) {
        if (!j.success) throw new Error(j.message || 'El código QR no es válido.');
        $('titulo').textContent = j.data.titulo || 'Escanear documento';
        if (j.data.subtitulo) $('subtitulo').textContent = j.data.subtitulo;
        if (j.data.estado === 'LISTO') terminar('Este documento ya se envió.');
    }).catch(function (e) {
        mostrarError(e.message || 'No se pudo abrir la sesión de escaneo.');
        btnEscanear.disabled = true;
    });

    btnEscanear.addEventListener('click', function () {
        if (hojas.length >= MAX_HOJAS) { mostrarError('Máximo ' + MAX_HOJAS + ' hojas por documento.'); return; }
        camara.value = '';
        camara.click();
    });

    camara.addEventListener('change', function () {
        var archivo = camara.files && camara.files[0];
        if (!archivo) return;
        ocultarError();
        btnEscanear.disabled = true;
        btnEscanear.textContent = 'Procesando…';
        procesar(archivo).then(function (hoja) {
            hojas.push(hoja);
            pintar();
        }).catch(function () {
            mostrarError('No se pudo leer la foto. Intente de nuevo.');
        }).then(function () {
            btnEscanear.disabled = false;
            btnEscanear.textContent = '📷 Escanear hoja';
        });
    });

    mejorar.addEventListener('change', pintar);

    // Reduce la foto y genera dos versiones: la original (color) y la mejorada como escáner.
    function procesar(archivo) {
        return new Promise(function (resolve, reject) {
            var url = URL.createObjectURL(archivo);
            var img = new Image();
            img.onload = function () {
                URL.revokeObjectURL(url);
                var escala = Math.min(1, MAX_LADO / Math.max(img.naturalWidth, img.naturalHeight));
                var w = Math.round(img.naturalWidth * escala), h = Math.round(img.naturalHeight * escala);
                var lienzo = document.createElement('canvas');
                lienzo.width = w; lienzo.height = h;
                var ctx = lienzo.getContext('2d');
                ctx.fillStyle = '#fff';
                ctx.fillRect(0, 0, w, h);
                ctx.drawImage(img, 0, 0, w, h); // el navegador ya aplica la orientación de la foto
                aBlob(lienzo).then(function (original) {
                    mejorarComoEscaner(ctx, w, h);
                    return aBlob(lienzo).then(function (mejorada) {
                        resolve({ original: original, mejorada: mejorada, url: '' });
                    });
                }).catch(reject);
            };
            img.onerror = function () { URL.revokeObjectURL(url); reject(new Error('imagen')); };
            img.src = url;
        });
    }

    function aBlob(lienzo) {
        return new Promise(function (resolve, reject) {
            lienzo.toBlob(function (b) { if (b) resolve(b); else reject(new Error('blob')); }, 'image/jpeg', CALIDAD);
        });
    }

    // Blanco y negro con el contraste estirado: el papel queda blanco y la tinta oscura (ignora el 1 % de los extremos).
    function mejorarComoEscaner(ctx, w, h) {
        var datos = ctx.getImageData(0, 0, w, h), px = datos.data, n = w * h;
        var gris = new Uint8ClampedArray(n), hist = new Uint32Array(256), i, g;
        for (i = 0; i < n; i++) {
            g = (px[i * 4] * 0.299 + px[i * 4 + 1] * 0.587 + px[i * 4 + 2] * 0.114) | 0;
            gris[i] = g; hist[g]++;
        }
        var acum = 0, bajo = 0, alto = 255;
        for (i = 0; i < 256; i++) { acum += hist[i]; if (acum >= n * 0.01) { bajo = i; break; } }
        acum = 0;
        for (i = 255; i >= 0; i--) { acum += hist[i]; if (acum >= n * 0.10) { alto = i; break; } } // el papel suele ser la mayoría
        var rango = Math.max(30, alto - bajo);
        for (i = 0; i < n; i++) {
            g = (gris[i] - bajo) * 255 / rango;
            g = g > 255 ? 255 : g < 0 ? 0 : g;
            g = 255 * Math.pow(g / 255, 1.35); // oscurece un poco la tinta
            px[i * 4] = px[i * 4 + 1] = px[i * 4 + 2] = g;
        }
        ctx.putImageData(datos, 0, 0);
    }

    function pintar() {
        var cont = $('hojas');
        hojas.forEach(function (h) { if (h.url) URL.revokeObjectURL(h.url); });
        cont.innerHTML = '';
        hojas.forEach(function (h, i) {
            h.url = URL.createObjectURL(mejorar.checked ? h.mejorada : h.original);
            var div = document.createElement('div');
            div.className = 'hoja';
            var img = document.createElement('img');
            img.src = h.url; img.alt = 'Hoja ' + (i + 1);
            var num = document.createElement('span');
            num.className = 'num'; num.textContent = 'Hoja ' + (i + 1);
            var acc = document.createElement('div');
            acc.className = 'acciones';
            acc.appendChild(boton('↑', 'Subir', i === 0, function () { mover(i, -1); }));
            acc.appendChild(boton('↓', 'Bajar', i === hojas.length - 1, function () { mover(i, 1); }));
            acc.appendChild(boton('🗑', 'Quitar', false, function () { hojas.splice(i, 1); pintar(); }, 'borrar'));
            div.appendChild(img); div.appendChild(num); div.appendChild(acc);
            cont.appendChild(div);
        });
        $('sinHojas').classList.toggle('oculto', hojas.length > 0);
        btnEnviar.disabled = hojas.length === 0 || enviando;
        btnEnviar.textContent = hojas.length ? 'Enviar ' + hojas.length + (hojas.length === 1 ? ' hoja' : ' hojas') : 'Enviar';
    }

    function boton(texto, titulo, deshabilitado, accion, clase) {
        var b = document.createElement('button');
        b.type = 'button'; b.textContent = texto; b.title = titulo; b.disabled = deshabilitado;
        if (clase) b.className = clase;
        b.addEventListener('click', accion);
        return b;
    }

    function mover(i, d) {
        var j = i + d;
        if (j < 0 || j >= hojas.length) return;
        var t = hojas[i]; hojas[i] = hojas[j]; hojas[j] = t;
        pintar();
    }

    btnEnviar.addEventListener('click', function () {
        if (!hojas.length || enviando) return;
        enviando = true;
        ocultarError();
        btnEnviar.disabled = true; btnEscanear.disabled = true;
        btnEnviar.textContent = 'Enviando…';
        var fd = new FormData();
        hojas.forEach(function (h, i) { fd.append('hojas', mejorar.checked ? h.mejorada : h.original, 'hoja-' + (i + 1) + '.jpg'); });
        fetch(base + '/' + token + '/enviar', { method: 'POST', body: fd })
            .then(function (r) { return r.json(); })
            .then(function (j) {
                if (!j.success) throw new Error(j.message || 'No se pudo enviar el documento.');
                terminar('Documento enviado (' + hojas.length + (hojas.length === 1 ? ' hoja' : ' hojas') + '). Ya aparece en ADL One; puede cerrar esta página.');
            })
            .catch(function (e) {
                enviando = false;
                mostrarError(e.message || 'No se pudo enviar el documento. Revise la conexión e intente de nuevo.');
                btnEscanear.disabled = false;
                pintar();
            });
    });

    function terminar(texto) {
        $('listo').textContent = '✓ ' + texto;
        $('listo').classList.remove('oculto');
        $('trabajo').classList.add('oculto');
        $('pie').classList.add('oculto');
    }

    pintar();
})();
