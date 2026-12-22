// Verificación de Temperatura (OI-FoGe-39) desde el celular. Se abre con el QR fijo impreso: la persona entra con su
// usuario de ADL One y usa la MISMA API que la web (/api/v = /api/verificaciones-temperatura), con sus permisos y su
// alcance por sede. Todo lo que hace aquí aparece al instante en ADL One.
(function () {
    'use strict';
    var BASE = location.pathname.replace(/\/+$/, '');
    var API = BASE + '/api';
    var CLAVE_SESION = 'adl_temp_movil';
    var RANGOS = ['0', '15', '30'];
    var ESTADOS = { BORRADOR: 'Borrador', PENDIENTE_FIRMA: 'Pendiente de firma', PENDIENTE_VOBO: 'Pendiente V°B° Calidad', FIRMADA: 'Firmada', ANULADA: 'Anulada', RECHAZADA: 'Rechazada' };
    var SEDES = { PM: 'Puerto Montt', VI: 'Villarrica', AY: 'Aysén', PA: 'Puerto Aysén' };

    var sesion = leerSesion();
    var acciones = null;
    var alcance = null;
    var refresco = null;

    var $ = function (id) { return document.getElementById(id); };
    var vista = $('vista');

    // ── Utilidades ───────────────────────────────────────────────────────────────────────────────────────────────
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
        if (tipo === 'ok') setTimeout(function () { if (a.textContent === texto) a.classList.add('oculto'); }, 3500);
        window.scrollTo({ top: 0, behavior: 'smooth' });
    }
    function hoy() {
        var d = new Date();
        return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    }
    function horaAhora() {
        var d = new Date();
        return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
    }
    function dmy(ymd) { if (!ymd) return ''; var p = String(ymd).slice(0, 10).split('-'); return p[2] + '/' + p[1] + '/' + p[0]; }
    function num(v) {
        if (v === null || v === undefined) return null;
        var s = String(v).trim().replace(',', '.');
        if (s === '' || s === '-' || isNaN(Number(s))) return null;
        return Number(s);
    }
    function fmt(n, d) { return n == null || isNaN(n) ? '—' : Number(n).toFixed(d == null ? 2 : d).replace('.', ','); }
    function insignia(estado) { return h('span', { class: 'insignia ' + estado, text: ESTADOS[estado] || estado }); }
    function nombreSede(s) { return SEDES[s] ? s + ' · ' + SEDES[s] : (s || ''); }
    function cargando(texto) { limpiar(vista).appendChild(h('p', { class: 'cargando', text: texto || 'Cargando…' })); }

    function leerSesion() {
        try { var s = JSON.parse(localStorage.getItem(CLAVE_SESION) || 'null'); return s && s.token ? s : null; } catch (e) { return null; }
    }
    function guardarSesion(s) {
        sesion = s;
        try { if (s) localStorage.setItem(CLAVE_SESION, JSON.stringify(s)); else localStorage.removeItem(CLAVE_SESION); } catch (e) { /* sin almacenamiento */ }
    }
    function salir(mensaje) {
        guardarSesion(null);
        acciones = null; alcance = null;
        pantallaLogin(mensaje);
    }

    function api(metodo, ruta, cuerpo, comoBlob) {
        var opciones = { method: metodo, headers: {} };
        if (sesion) opciones.headers.Authorization = 'Bearer ' + sesion.token;
        if (cuerpo !== undefined) { opciones.headers['Content-Type'] = 'application/json'; opciones.body = JSON.stringify(cuerpo); }
        return fetch(API + ruta, opciones).then(function (r) {
            if (r.status === 401 && sesion) { salir('Su sesión expiró. Vuelva a ingresar.'); throw new Error('Sesión expirada'); }
            if (comoBlob && r.ok) return r.blob();
            return r.json().catch(function () { return {}; }).then(function (j) {
                if (!r.ok || j.success === false) throw new Error(j.message || 'No se pudo completar la acción.');
                return j.data;
            });
        });
    }

    function detenerRefresco() { if (refresco) { clearInterval(refresco); refresco = null; } }

    // ── Inicio de sesión ─────────────────────────────────────────────────────────────────────────────────────────
    function pantallaLogin(mensaje) {
        detenerRefresco();
        $('btnSalir').classList.add('oculto');
        $('subtituloBarra').textContent = 'ADL One · OI-FoGe-39';
        aviso(mensaje || '');
        var usuario = h('input', { id: 'usuario', autocomplete: 'username', autocapitalize: 'none', spellcheck: 'false', required: true });
        var clave = h('input', { id: 'clave', type: 'password', autocomplete: 'current-password', required: true });
        var boton = h('button', { class: 'boton principal', type: 'submit', text: 'Ingresar' });
        var form = h('form', { class: 'tarjeta', onsubmit: function (e) {
            e.preventDefault();
            aviso('');
            boton.disabled = true; boton.textContent = 'Ingresando…';
            api('POST', '/login', { usuario: usuario.value, clave: clave.value }).then(function (d) {
                guardarSesion({ token: d.token, nombre: d.usuario.nombre });
                pantallaInicio();
            }).catch(function (err) {
                aviso(err.message);
                boton.disabled = false; boton.textContent = 'Ingresar';
            });
        } }, [
            h('h2', { text: 'Iniciar sesión' }),
            h('p', { class: 'ayuda', text: 'Ingrese con su usuario y contraseña de ADL One.' }),
            h('label', { class: 'campo', for: 'usuario', text: 'Usuario' }), usuario,
            h('label', { class: 'campo', for: 'clave', text: 'Contraseña' }), clave,
            h('div', { style: 'margin-top:16px' }, [boton]),
        ]);
        limpiar(vista).appendChild(form);
        setTimeout(function () { usuario.focus(); }, 50);
    }

    function cargarContexto() {
        if (acciones && alcance) return Promise.resolve();
        return Promise.all([api('GET', '/v/acciones'), api('GET', '/alcance')]).then(function (r) { acciones = r[0]; alcance = r[1]; });
    }

    // ── Inicio: mis fichas ───────────────────────────────────────────────────────────────────────────────────────
    function pantallaInicio() {
        detenerRefresco();
        aviso('');
        $('btnSalir').classList.remove('oculto');
        $('subtituloBarra').textContent = sesion ? sesion.nombre : '';
        cargando();
        var periodo = hoy().slice(0, 7);
        var listaEl = h('div', { class: 'lista' });
        var selPeriodo = h('select', { id: 'periodo', onchange: function () { periodo = selPeriodo.value; pintarLista(); } });

        function pintarLista(silencioso) {
            if (!silencioso) limpiar(listaEl).appendChild(h('p', { class: 'cargando', text: 'Cargando fichas…' }));
            api('GET', '/v/?periodo=' + encodeURIComponent(periodo)).then(function (filas) {
                limpiar(listaEl);
                var visibles = filas.filter(function (f) { return f.estado !== 'ANULADA'; });
                if (!visibles.length) { listaEl.appendChild(h('p', { class: 'vacio', text: 'No hay fichas en este período. Toque «Crear ficha» para comenzar.' })); return; }
                visibles.forEach(function (f) {
                    listaEl.appendChild(h('button', { class: 'item', type: 'button', onclick: function () { pantallaFicha(f.id_verificacion); } }, [
                        h('div', { class: 'codigo', text: f.codigo_equipo || ('Ficha ' + f.id_verificacion) }),
                        h('div', { class: 'detalle', text: (f.nombre_equipo || '') + ' · ' + nombreSede(f.sede) }),
                        h('div', { class: 'pie' }, [
                            insignia(f.estado),
                            f.cumple === 'S' ? h('span', { class: 'insignia cumple', text: 'Cumple' }) : null,
                            f.cumple === 'N' ? h('span', { class: 'insignia nocumple', text: 'No cumple' }) : null,
                            h('span', { class: 'insignia', text: dmy(f.fecha_verificacion) }),
                        ]),
                    ]));
                });
            }).catch(function (err) { if (!silencioso) { limpiar(listaEl); aviso(err.message); } });
        }

        cargarContexto().then(function () {
            return api('GET', '/v/periodos');
        }).then(function (periodos) {
            var lista = periodos.map(function (p) { return p.periodo; });
            if (lista.indexOf(periodo) < 0) lista.unshift(periodo);
            lista.forEach(function (p) {
                var x = p.split('-');
                selPeriodo.appendChild(h('option', { value: p, text: x[1] + '/' + x[0], selected: p === periodo }));
            });
            limpiar(vista);
            vista.appendChild(h('div', { class: 'tarjeta' }, [
                h('button', { class: 'boton principal', type: 'button', onclick: pantallaCrear, text: '＋ Crear ficha' }),
                h('label', { class: 'campo', for: 'periodo', text: 'Período (campaña)' }), selPeriodo,
            ]));
            vista.appendChild(h('h2', { text: 'Fichas del período' }));
            vista.appendChild(listaEl);
            pintarLista();
            // Lo que se hace desde ADL One (o desde otro celular) también aparece aquí.
            refresco = setInterval(function () { pintarLista(true); }, 20000);
        }).catch(function (err) { aviso(err.message); });
    }

    // ── Crear ficha: sede → equipo ───────────────────────────────────────────────────────────────────────────────
    function pantallaCrear() {
        detenerRefresco();
        aviso('');
        var fecha = h('input', { id: 'fecha', type: 'date', value: hoy(), max: hoy() });
        var sedesDisponibles = alcance && alcance.restringido ? alcance.sedes : Object.keys(SEDES);
        var sede = h('select', { id: 'sede' }, [h('option', { value: '', text: 'Todas mis sedes' })].concat(
            sedesDisponibles.map(function (s) { return h('option', { value: s, text: nombreSede(s) }); })));
        if (sedesDisponibles.length === 1) sede.value = sedesDisponibles[0];
        var buscar = h('input', { id: 'buscar', type: 'search', placeholder: 'Buscar por código o nombre…' });
        var listaEl = h('div', { class: 'lista' });
        var equipos = [];

        function periodoDe() { return (fecha.value || hoy()).slice(0, 7); }
        function cargarEquipos() {
            limpiar(listaEl).appendChild(h('p', { class: 'cargando', text: 'Buscando equipos…' }));
            var q = '?periodo=' + encodeURIComponent(periodoDe()) + (sede.value ? '&sede=' + encodeURIComponent(sede.value) : '');
            api('GET', '/v/equipos-elegibles' + q).then(function (filas) {
                equipos = filas.filter(function (e) { return !e.dado_baja; });
                pintar();
            }).catch(function (err) { limpiar(listaEl); aviso(err.message); });
        }
        function pintar() {
            limpiar(listaEl);
            var t = buscar.value.trim().toLowerCase();
            var vis = equipos.filter(function (e) { return !t || (e.codigo + ' ' + e.nombre).toLowerCase().indexOf(t) >= 0; });
            if (!vis.length) { listaEl.appendChild(h('p', { class: 'vacio', text: 'No hay equipos para verificar con estos filtros.' })); return; }
            vis.forEach(function (e) {
                var hecha = !!e.id_ficha_periodo;
                listaEl.appendChild(h('button', {
                    class: 'item' + (hecha ? ' desactivado' : ''), type: 'button', disabled: hecha,
                    onclick: function () { crear(e); },
                }, [
                    h('div', { class: 'codigo', text: e.codigo }),
                    h('div', { class: 'detalle', text: (e.nombre || e.tipoequipo || '') + ' · ' + nombreSede(e.sede) }),
                    h('div', { class: 'pie' }, [
                        hecha ? h('span', { class: 'insignia FIRMADA', text: 'Ya tiene ficha este período' }) : null,
                        e.nombre_muestreador ? h('span', { class: 'insignia', text: e.nombre_muestreador }) : null,
                        e.siguiente_verificacion ? h('span', { class: 'insignia', text: 'Próxima: ' + dmy(e.siguiente_verificacion) }) : h('span', { class: 'insignia PENDIENTE_FIRMA', text: 'Sin verificación previa' }),
                    ]),
                ]));
            });
        }
        function crear(e) {
            if (!confirm('¿Crear la ficha de verificación de ' + e.codigo + ' con fecha ' + dmy(fecha.value) + '?')) return;
            aviso('');
            api('POST', '/v/', { id_equipo: e.id_equipo, fecha: fecha.value, periodo: periodoDe() }).then(function (d) {
                aviso('Ficha creada.', 'ok');
                pantallaFicha(d.id_verificacion);
            }).catch(function (err) { aviso(err.message); });
        }
        fecha.addEventListener('change', cargarEquipos);
        sede.addEventListener('change', cargarEquipos);
        buscar.addEventListener('input', pintar);

        limpiar(vista);
        vista.appendChild(h('button', { class: 'volver', type: 'button', onclick: pantallaInicio, text: '‹ Volver a mis fichas' }));
        vista.appendChild(h('h2', { text: 'Crear ficha' }));
        vista.appendChild(h('div', { class: 'tarjeta' }, [
            h('label', { class: 'campo', for: 'fecha', text: 'Fecha de la verificación' }), fecha,
            h('label', { class: 'campo', for: 'sede', text: 'Sede' }), sede,
            h('label', { class: 'campo', for: 'buscar', text: 'Equipo' }), buscar,
            h('p', { class: 'ayuda', style: 'margin-top:8px', text: 'Toque el equipo para crear su ficha.' }),
        ]));
        vista.appendChild(listaEl);
        cargarEquipos();
    }

    // ── Ficha: llenar, enviar a firma y firmar ───────────────────────────────────────────────────────────────────
    function pantallaFicha(id) {
        detenerRefresco();
        cargando('Abriendo la ficha…');
        Promise.all([api('GET', '/v/' + id), api('GET', '/v/patrones'), api('GET', '/v/muestreadores'), cargarContexto()]).then(function (r) {
            dibujarFicha(r[0], r[1], r[2]);
        }).catch(function (err) { aviso(err.message); pantallaInicio(); });
    }

    function dibujarFicha(v, patrones, muestreadores) {
        aviso('');
        var editable = v.estado === 'BORRADOR';
        var restringido = alcance && alcance.restringido;
        var lecturas = JSON.parse(JSON.stringify(v.lecturas || {}));
        RANGOS.forEach(function (r) {
            lecturas[r] = (lecturas[r] || []).slice(0, 5);
            while (lecturas[r].length < 5) lecturas[r].push({ tp: Number(r), tc: null, hora: '' });
        });
        var guardando = false;
        var pendiente = false;

        var fecha = h('input', { id: 'f_fecha', type: 'date', value: (v.fecha_verificacion || hoy()).slice(0, 10), max: hoy(), disabled: !editable });
        var patron = h('select', { id: 'f_patron', disabled: !editable }, patrones.map(function (p) {
            return h('option', { value: p.id_equipo, text: p.codigo + ' · ' + p.sede, selected: Number(p.id_equipo) === Number(v.id_patron) });
        }));
        var muestreador = h('select', { id: 'f_muestreador', disabled: !editable || restringido },
            [h('option', { value: '', text: 'Seleccione…' })].concat(muestreadores.filter(function (m) { return m.habilitado !== 'N' || Number(m.id_muestreador) === Number(v.id_muestreador); }).map(function (m) {
                return h('option', { value: m.id_muestreador, text: m.nombre_muestreador, selected: Number(m.id_muestreador) === Number(v.id_muestreador) });
            })));
        var observacion = h('textarea', { id: 'f_obs', disabled: !editable, placeholder: 'Observación de la verificación' });
        observacion.value = v.observacion || '';

        function datos() {
            return {
                fecha_verificacion: fecha.value,
                maxima_division: v.maxima_division || '5',
                id_patron: patron.value ? Number(patron.value) : v.id_patron,
                lecturas: lecturas,
                observacion: observacion.value,
                id_muestreador: muestreador.value ? Number(muestreador.value) : null,
            };
        }
        function guardar(mensaje) {
            if (!editable) return Promise.resolve(v);
            if (guardando) { pendiente = true; return Promise.resolve(v); }
            guardando = true;
            return api('PUT', '/v/' + v.id_verificacion, datos()).then(function (nuevo) {
                v = nuevo;
                lecturas = JSON.parse(JSON.stringify(nuevo.lecturas));
                pintarRangos();
                if (mensaje) aviso(mensaje, 'ok');
                return nuevo;
            }).catch(function (err) { aviso(err.message); throw err; }).then(function (x) {
                guardando = false;
                if (pendiente) { pendiente = false; return guardar(); }
                return x;
            }, function (err) { guardando = false; throw err; });
        }

        var contRangos = h('div');
        function pintarRangos() {
            limpiar(contRangos);
            var calc = (v.calculo && v.calculo.rangos) || {};
            RANGOS.forEach(function (r) {
                var c = calc[r] || {};
                var caja = h('section', { class: 'rango' }, [
                    h('div', { class: 'cab' }, [
                        h('span', { text: 'Rango ' + r + ' °C' }),
                        c.cumple === true ? h('span', { class: 'insignia cumple', text: 'Cumple' }) : c.cumple === false ? h('span', { class: 'insignia nocumple', text: 'No cumple' }) : null,
                    ]),
                ]);
                lecturas[r].forEach(function (f, i) {
                    var tpCelda;
                    if (f.hora) {
                        tpCelda = h('div', { class: 'tp-reg' }, [
                            h('div', {}, [h('b', { text: fmt(f.tp, 1) + ' °C' }), h('small', { text: 'Registrada ' + f.hora })]),
                            editable ? h('button', { type: 'button', 'aria-label': 'Borrar TP', text: '×', onclick: function () {
                                if (!confirm('¿Borrar esta TP registrada a las ' + f.hora + '?')) return;
                                lecturas[r][i] = { tp: Number(r), tc: f.tc, hora: '' };
                                guardar();
                            } }) : null,
                        ]);
                    } else {
                        var tpIn = h('input', { inputmode: 'decimal', placeholder: r, value: f.tp != null && f.tp !== Number(r) ? String(f.tp).replace('.', ',') : '', disabled: !editable, 'aria-label': 'TP fila ' + (i + 1) });
                        tpCelda = h('div', { class: 'tp-in' }, [tpIn, editable ? h('button', { type: 'button', text: 'Registrar', onclick: function () {
                            var n = num(tpIn.value === '' ? r : tpIn.value);
                            if (n === null) { aviso('Escriba la temperatura TP (número).'); return; }
                            lecturas[r][i] = { tp: n, tc: lecturas[r][i].tc, hora: horaAhora() };
                            guardar();
                        } }) : null]);
                    }
                    var tcIn = h('input', { inputmode: 'decimal', value: f.tc != null ? String(f.tc).replace('.', ',') : '', disabled: !editable, 'aria-label': 'TC fila ' + (i + 1),
                        onchange: function () { lecturas[r][i].tc = num(tcIn.value); guardar(); } });
                    caja.appendChild(h('div', { class: 'lectura' }, [
                        h('div', { class: 'n', text: String(i + 1) }),
                        h('div', {}, [h('div', { class: 'mini', text: 'TP patrón' }), tpCelda]),
                        h('div', {}, [h('div', { class: 'mini', text: 'TC equipo' }), tcIn]),
                    ]));
                });
                caja.appendChild(h('div', { class: 'resultado' }, [
                    h('span', { text: 'Error promedio: ' + fmt(c.promedio, 2) }),
                    h('span', { text: 'FC: ' + fmt(c.fc, 2) }),
                ]));
                contRangos.appendChild(caja);
            });
            resumen.textContent = v.cumple === 'S' ? 'Resultado: CUMPLE (|error| ≤ 0,5 °C en los tres rangos)'
                : v.cumple === 'N' ? 'Resultado: NO CUMPLE' : 'Complete las 15 lecturas para ver el resultado.';
            resumen.className = 'aviso ' + (v.cumple === 'S' ? 'ok' : v.cumple === 'N' ? 'error' : '');
            resumen.style.background = v.cumple ? '' : '#f8fafc';
            resumen.style.color = v.cumple ? '' : 'var(--gris)';
            // Con las 15 lecturas, la observación parte con «- dd/mm/aaaa » (como en ADL One).
            if (editable && v.calculo && v.calculo.completas && !/^\s*-[ \t]*\d{1,2}[./-]\d{1,2}[./-]\d{4}/.test(observacion.value)) {
                observacion.value = '- ' + dmy(fecha.value) + ' ' + observacion.value.trim();
            }
        }
        var resumen = h('div', { class: 'aviso' });

        [fecha, patron, muestreador].forEach(function (el) { el.addEventListener('change', function () { guardar(); }); });
        observacion.addEventListener('change', function () { guardar(); });

        limpiar(vista);
        vista.appendChild(h('button', { class: 'volver', type: 'button', onclick: pantallaInicio, text: '‹ Volver a mis fichas' }));
        vista.appendChild(h('div', { class: 'tarjeta' }, [
            h('div', { class: 'fila', style: 'justify-content:space-between' }, [h('h2', { style: 'margin:0', text: v.codigo_equipo }), h('div', { style: 'flex:0 0 auto' }, [insignia(v.estado)])]),
            h('p', { class: 'ayuda', text: (v.nombre_equipo || '') + ' · ' + nombreSede(v.sede) + ' · Período ' + v.periodo }),
            v.estado === 'RECHAZADA' && v.motivo_anulacion ? h('p', { class: 'aviso error', style: 'margin:10px 0 0', text: 'Rechazada: ' + v.motivo_anulacion }) : null,
        ]));
        vista.appendChild(h('div', { class: 'tarjeta' }, [
            h('label', { class: 'campo', for: 'f_fecha', text: 'Fecha de la verificación' }), fecha,
            h('label', { class: 'campo', for: 'f_patron', text: 'Termómetro patrón' }), patron,
            h('label', { class: 'campo', for: 'f_muestreador', text: 'Muestreador (firma la ficha)' }), muestreador,
        ]));
        if (editable) vista.appendChild(h('p', { class: 'ayuda', style: 'margin:0 4px 10px', text: 'TP: escriba la temperatura del patrón y toque «Registrar» (queda con la hora). TC: la del equipo; se guarda al salir de la casilla.' }));
        vista.appendChild(contRangos);
        vista.appendChild(resumen);
        vista.appendChild(h('div', { class: 'tarjeta' }, [h('label', { class: 'campo', for: 'f_obs', text: 'Observación' }), observacion]));
        pintarRangos();

        // Acciones abajo, según el estado.
        var pie = h('div', { class: 'pie-fijo' });
        var interior = h('div', { class: 'interior' });
        pie.appendChild(interior);
        if (editable) {
            interior.classList.add('dos');
            interior.appendChild(h('button', { class: 'boton secundario', type: 'button', text: 'Guardar', onclick: function () { guardar('Guardado.').catch(function () {}); } }));
            interior.appendChild(h('button', { class: 'boton principal', type: 'button', text: 'Enviar a firma', onclick: function () {
                guardar().then(function () {
                    return api('POST', '/v/' + v.id_verificacion + '/enviar-firma');
                }).then(function () {
                    aviso('Ficha enviada a firma.', 'ok');
                    pantallaFicha(v.id_verificacion);
                }).catch(function (err) { aviso(err.message); });
            } }));
        } else if (v.estado === 'PENDIENTE_FIRMA' && acciones && acciones.firmar) {
            interior.appendChild(h('button', { class: 'boton exito', type: 'button', text: 'Firmar ficha', onclick: function () { pantallaFirma(v); } }));
        } else if (v.pdf_ruta || v.estado === 'PENDIENTE_VOBO' || v.estado === 'FIRMADA') {
            interior.appendChild(h('button', { class: 'boton secundario', type: 'button', text: 'Ver PDF', onclick: function () {
                api('GET', '/v/' + v.id_verificacion + '/pdf', undefined, true).then(function (b) {
                    window.open(URL.createObjectURL(b), '_blank');
                }).catch(function (err) { aviso(err.message); });
            } }));
        }
        if (interior.childNodes.length) vista.appendChild(pie);
    }

    // ── Firma del muestreador ────────────────────────────────────────────────────────────────────────────────────
    function pantallaFirma(v) {
        aviso('');
        var lienzo = h('canvas', { class: 'firma-area', 'aria-label': 'Área para firmar' });
        var dibujo = false, hayTrazo = false, ctx;
        var usarRegistrada = h('input', { type: 'checkbox', id: 'usar_reg' });
        var acepta = h('input', { type: 'checkbox', id: 'acepta' });
        var botonFirmar = h('button', { class: 'boton exito', type: 'button', text: 'Firmar', disabled: true });

        function ajustar() {
            var r = lienzo.getBoundingClientRect(), k = window.devicePixelRatio || 1;
            lienzo.width = r.width * k; lienzo.height = r.height * k;
            ctx = lienzo.getContext('2d');
            ctx.scale(k, k); ctx.lineWidth = 2.4; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.strokeStyle = '#0f172a';
        }
        function punto(e) { var r = lienzo.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; }
        lienzo.addEventListener('pointerdown', function (e) { if (usarRegistrada.checked) return; dibujo = true; var p = punto(e); ctx.beginPath(); ctx.moveTo(p.x, p.y); lienzo.setPointerCapture(e.pointerId); });
        lienzo.addEventListener('pointermove', function (e) { if (!dibujo) return; var p = punto(e); ctx.lineTo(p.x, p.y); ctx.stroke(); hayTrazo = true; validar(); });
        lienzo.addEventListener('pointerup', function () { dibujo = false; });
        function validar() { botonFirmar.disabled = !acepta.checked || !(usarRegistrada.checked || hayTrazo); }
        usarRegistrada.addEventListener('change', function () { lienzo.style.opacity = usarRegistrada.checked ? '.35' : '1'; validar(); });
        acepta.addEventListener('change', validar);

        botonFirmar.addEventListener('click', function () {
            botonFirmar.disabled = true; botonFirmar.textContent = 'Firmando…';
            var cuerpo = { id_muestreador: v.id_muestreador };
            if (usarRegistrada.checked) cuerpo.usar_firma_registrada = true; else cuerpo.firma = lienzo.toDataURL('image/png');
            api('POST', '/v/' + v.id_verificacion + '/firmar', cuerpo).then(function () {
                aviso('Ficha firmada. Queda pendiente del V°B° de Calidad.', 'ok');
                pantallaInicio();
            }).catch(function (err) { aviso(err.message); botonFirmar.textContent = 'Firmar'; validar(); });
        });

        limpiar(vista);
        vista.appendChild(h('button', { class: 'volver', type: 'button', onclick: function () { pantallaFicha(v.id_verificacion); }, text: '‹ Volver a la ficha' }));
        vista.appendChild(h('h2', { text: 'Firmar ' + v.codigo_equipo }));
        vista.appendChild(h('div', { class: 'tarjeta' }, [
            h('p', { class: 'ayuda', text: 'Firma de ' + (v.muestreador_nombre || 'el muestreador') + '. Firme con el dedo en el recuadro.' }),
            h('div', { style: 'margin-top:10px' }, [lienzo]),
            h('div', { class: 'fila', style: 'margin-top:8px' }, [h('button', { class: 'boton secundario chico', type: 'button', text: 'Limpiar', onclick: function () { ajustar(); hayTrazo = false; validar(); } })]),
            v.muestreador_tiene_firma ? h('label', { class: 'opcion' }, [usarRegistrada, 'Usar la firma registrada']) : null,
            h('label', { class: 'opcion' }, [acepta, 'Confirmo que revisé la verificación y la firmo.']),
            h('div', { style: 'margin-top:14px' }, [botonFirmar]),
        ]));
        setTimeout(ajustar, 30);
    }

    $('btnSalir').addEventListener('click', function () { if (confirm('¿Cerrar sesión?')) salir(); });
    if (sesion) pantallaInicio(); else pantallaLogin();
})();
