// Ficha del equipo desde el celular (QR por equipo). Se abre con el QR generado en el momento desde ADL One, que lleva un
// token temporal (5 minutos) en la URL (?t=…). NO pide inicio de sesión: con ese token se ve, de solo lectura, toda la
// información del equipo (datos, puestas en marcha, verificaciones de temperatura y caudal, e historial). Pasados los
// 5 minutos el enlace deja de funcionar. No muestra adjuntos (cotizaciones, informes): solo datos y listados.
(function () {
    'use strict';
    var BASE = location.pathname.replace(/\/+$/, '');
    var API = BASE + '/api';
    var ESTADO_PM = {
        BORRADOR: { label: 'Borrador', badge: 'secondary' },
        POR_RELLENAR: { label: 'Por rellenar', badge: 'warning' },
        PENDIENTE_FIRMA: { label: 'Pendiente de firma', badge: 'warning' },
        APROBADA: { label: 'Aprobada', badge: 'success' },
        RECHAZADA: { label: 'Rechazada', badge: 'destructive' },
        ANULADA: { label: 'Anulada', badge: 'secondary' },
    };

    var token = new URLSearchParams(location.search).get('t') || '';

    var $ = function (id) { return document.getElementById(id); };
    var vista = $('vista');

    function h(tag, attrs, hijos) {
        var el = document.createElement(tag);
        Object.keys(attrs || {}).forEach(function (k) {
            var v = attrs[k];
            if (v == null || v === false) return;
            if (k === 'class') el.className = v;
            else if (k === 'text') el.textContent = v;
            else if (k.indexOf('on') === 0) el.addEventListener(k.slice(2), v);
            else if (v === true) el.setAttribute(k, '');
            else el.setAttribute(k, v);
        });
        [].concat(hijos || []).forEach(function (c) {
            if (c == null || c === false) return;
            el.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
        });
        return el;
    }
    function limpiar(el) { while (el.firstChild) el.removeChild(el.firstChild); return el; }
    function aviso(texto, tipo) {
        var a = $('aviso');
        if (!texto) { a.classList.add('oculto'); return; }
        a.textContent = texto;
        a.className = 'aviso ' + (tipo || 'error');
        window.scrollTo({ top: 0, behavior: 'smooth' });
    }
    function cargando(texto) { limpiar(vista).appendChild(h('p', { class: 'cargando', text: texto || 'Cargando…' })); }
    function insignia(texto, tono) { return h('span', { class: 'insignia ' + (tono || ''), text: texto }); }
    function fmtFecha(f) {
        if (!f) return '—';
        var s = String(f);
        if (s.indexOf('/') >= 0) return s.slice(0, 10);
        var p = s.slice(0, 10).split('-');
        return p[2] ? p[2] + '-' + p[1] + '-' + p[0] : s;
    }
    function texto(v) { return (v == null || v === '') ? '—' : String(v); }
    function cumpleInsignia(c) {
        if (c === true || c === 1) return insignia('Cumple', 'success');
        if (c === false || c === 0) return insignia('No cumple', 'destructive');
        return insignia('Sin resultado', 'secondary');
    }

    function api(metodo, ruta) {
        return fetch(API + ruta, { method: metodo, headers: {} }).then(function (r) {
            return r.json().catch(function () { return {}; }).then(function (j) {
                if (!r.ok || j.success === false) throw new Error(j.message || 'No se pudo completar la acción.');
                return j.data;
            });
        });
    }

    // ── Ficha del equipo ──────────────────────────────────────────────────────────────────────────────────────────
    function filaDato(etiqueta, valor) { return h('div', { class: 'dato' }, [h('span', { text: etiqueta }), h('span', { text: texto(valor) })]); }

    // Enlace para abrir, en una pestaña nueva, el PDF de una ficha vinculada al equipo (tipo: puesta | verif-temp | verif-caudal).
    function verDoc(tipo, id, etiqueta) {
        return h('a', {
            class: 'ver-doc',
            href: API + '/documento/' + tipo + '/' + encodeURIComponent(id) + '?t=' + encodeURIComponent(token),
            target: '_blank', rel: 'noopener',
        }, [etiqueta || 'Ver documento (PDF)']);
    }

    function seccion(titulo, conteo, contenido) {
        return h('div', { class: 'seccion' }, [
            h('div', { class: 'seccion-cab' }, [h('h3', { text: titulo }), conteo != null ? h('span', { class: 'conteo', text: String(conteo) }) : null]),
            contenido,
        ]);
    }

    function listaOVacio(items, vacio, render) {
        if (!items || !items.length) return h('p', { class: 'vacio', text: vacio });
        return h('div', { class: 'lista' }, items.map(render));
    }

    function pantallaEquipo() {
        aviso('');
        cargando('Cargando la ficha del equipo…');
        api('GET', '/equipo?t=' + encodeURIComponent(token)).then(function (d) {
            var e = d.equipo || {};
            $('tituloBarra').textContent = e.codigo || 'Equipo';
            $('subtituloBarra').textContent = e.nombre || 'ADL One';

            var estadoTxt = e.estado_equipo || e.estado || '';
            var tonoEstado = /operativo/i.test(estadoTxt) ? 'success' : (/baja|fuera/i.test(estadoTxt) ? 'destructive' : 'secondary');

            var datos = [
                filaDato('Código', e.codigo),
                filaDato('Nombre', e.nombre),
                filaDato('Tipo', e.tipo),
                filaDato('Sede / ubicación', e.ubicacion),
                filaDato('Responsable', e.nombre_asignado),
                filaDato('Marca', e.marca),
                filaDato('Modelo', e.modelo),
                filaDato('N° Serie', e.n_serie),
                filaDato('Qué mide', e.que_mide),
                filaDato('Unidad', e.unidad_medida_textual || e.unidad_medida_sigla),
                filaDato('Proveedor', e.proveedor),
                filaDato('Última verificación', fmtFecha(e.ultima_verificacion)),
                filaDato('Siguiente verificación', fmtFecha(e.siguiente_verificacion) !== '—' ? fmtFecha(e.siguiente_verificacion) : e.vigencia),
                e.observacion ? filaDato('Observación', e.observacion) : null,
            ].filter(Boolean);

            var pm = d.puestas || [];
            var vt = d.verificaciones_temperatura || [];
            var vc = d.verificaciones_caudal || [];
            var hist = d.historial || [];

            var cont = h('div', {}, [
                h('div', { class: 'titulo-pagina' }, [
                    h('h2', {}, [h('span', { class: 'cod', text: e.codigo || 'Equipo' })]),
                    h('p', { text: e.nombre || '' }),
                    h('div', {}, [insignia(estadoTxt || 'Sin estado', tonoEstado)]),
                ]),

                seccion('Datos del equipo', null, h('div', {}, datos)),

                seccion('Puestas en marcha', pm.length, listaOVacio(pm, 'Sin puestas en marcha.', function (p) {
                    var m = ESTADO_PM[p.estado] || { label: p.estado || '', badge: 'secondary' };
                    return h('div', { class: 'item' }, [
                        h('div', { class: 'cab' }, [
                            h('div', { class: 'nom' }, [
                                h('b', { text: p.tipo_label || p.tipo || 'Puesta en marcha' }),
                                h('span', { text: 'N° ' + p.id_puesta_marcha + (p.muestreador_nombre ? ' · ' + p.muestreador_nombre : '') }),
                            ]),
                            insignia(m.label, m.badge),
                        ]),
                        h('div', { class: 'meta' }, [
                            h('span', { text: fmtFecha(p.fecha) }),
                            p.n_adjuntos ? h('span', { text: p.n_adjuntos + ' documento(s) adjunto(s)' }) : null,
                        ]),
                        h('div', { class: 'docs' }, [verDoc('puesta', p.id_puesta_marcha, 'Ver ficha (PDF)' + (p.n_adjuntos ? ' + adjuntos' : ''))]),
                    ]);
                })),

                seccion('Verificaciones de temperatura', vt.length, listaOVacio(vt, 'Sin verificaciones de temperatura.', function (v) {
                    return h('div', { class: 'item' }, [
                        h('div', { class: 'cab' }, [
                            h('div', { class: 'nom' }, [
                                h('b', { text: 'OI-FoGe-39 N° ' + v.id_verificacion }),
                                h('span', { text: v.patron_codigo ? 'Patrón: ' + v.patron_codigo : (v.patron_nombre || '') }),
                            ]),
                            cumpleInsignia(v.cumple),
                        ]),
                        h('div', { class: 'meta' }, [h('span', { text: fmtFecha(v.fecha) })]),
                        h('div', { class: 'docs' }, [verDoc('verif-temp', v.id_verificacion, 'Ver ficha (PDF)')]),
                    ]);
                })),

                seccion('Verificaciones de caudal', vc.length, listaOVacio(vc, 'Sin verificaciones de caudal.', function (v) {
                    return h('div', { class: 'item' }, [
                        h('div', { class: 'cab' }, [
                            h('div', { class: 'nom' }, [
                                h('b', { text: 'OI-FoGe-30 N° ' + v.id_verificacion }),
                                h('span', { text: v.equipo_referencia ? 'Referencia: ' + v.equipo_referencia : '' }),
                            ]),
                            cumpleInsignia(v.cumple),
                        ]),
                        h('div', { class: 'meta' }, [h('span', { text: fmtFecha(v.fecha) })]),
                        h('div', { class: 'docs' }, [verDoc('verif-caudal', v.id_verificacion, 'Ver ficha (PDF)')]),
                    ]);
                })),

                seccion('Historial', hist.length, listaOVacio(hist, 'Sin historial.', function (x) {
                    return h('div', { class: 'item' }, [
                        h('div', { class: 'cab' }, [
                            h('div', { class: 'nom' }, [
                                h('b', { text: 'Versión ' + (x.version != null ? x.version : '—') }),
                                x.observacion ? h('span', { text: x.observacion }) : null,
                            ]),
                            x.estado_equipo ? insignia(x.estado_equipo, 'secondary') : null,
                        ]),
                        h('div', { class: 'meta' }, [h('span', { text: fmtFecha(x.fecha) })]),
                    ]);
                })),
            ]);
            limpiar(vista).appendChild(cont);
            window.scrollTo({ top: 0 });
        }).catch(function (err) {
            cargando('');
            $('tituloBarra').textContent = 'Ficha del equipo';
            $('subtituloBarra').textContent = 'ADL One';
            aviso(err.message || 'No se pudo cargar la ficha del equipo.');
        });
    }

    // ── Arranque ──────────────────────────────────────────────────────────────────────────────────────────────────
    $('btnSalir').classList.add('oculto');
    if (!token) {
        aviso('Este enlace no es válido. Genere el código QR del equipo nuevamente desde ADL One.');
    } else {
        pantallaEquipo();
    }
})();
