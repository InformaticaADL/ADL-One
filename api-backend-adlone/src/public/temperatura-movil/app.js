// Verificación Intermedia de Temperatura (OI-FoGe-39) desde el celular: la misma pantalla que en ADL One (Gestión de
// Calidad › Equipos › Verificación de Temperatura), armada para el teléfono. Se abre con el QR fijo impreso; la persona
// entra con su usuario de ADL One y usa la MISMA API que la web (/api/v = /api/verificaciones-temperatura), con sus
// permisos y su alcance por sede. Todo lo que hace aquí aparece al instante en ADL One.
(function () {
    'use strict';
    var BASE = location.pathname.replace(/\/+$/, '');
    var API = BASE + '/api';
    var CLAVE_SESION = 'adl_temp_movil';
    var RANGOS = ['0', '15', '30'];
    var TOLERANCIA = 0.5;
    var MAXIMA_DIVISION = '5';
    var INTERVALO = '1 Minuto';
    var ESTADO_META = {
        BORRADOR: { label: 'Borrador', badge: '' },
        PENDIENTE_FIRMA: { label: 'Pendiente de firma', badge: 'warning' },
        PENDIENTE_VOBO: { label: 'Pendiente V°B° Calidad', badge: 'warning' },
        FIRMADA: { label: 'Firmada', badge: 'success' },
        ANULADA: { label: 'Anulada', badge: 'secondary' },
        RECHAZADA: { label: 'Rechazada', badge: 'destructive' },
    };
    var SEDES = ['PM', 'VI', 'AY', 'PA'];
    var MESES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
    var CAMPOS_PATRON = [
        { campo: 'patron_marca', label: 'Marca' },
        { campo: 'patron_modelo', label: 'Modelo' },
        { campo: 'patron_serie', label: 'N° Serie' },
        { campo: 'patron_identificacion', label: 'Identificación especial' },
        { campo: 'patron_intervalo', label: 'Intervalo Indicación', fijo: INTERVALO },
        { campo: 'patron_fecha_calibracion', label: 'Fecha Calibración', tipo: 'date' },
        { campo: 'patron_empresa', label: 'Empresa' },
        { campo: 'patron_maxima_division', label: 'Máxima división', fijo: MAXIMA_DIVISION },
    ];
    var RE_FECHA_OBS = /^\s*-[ \t]*\d{1,2}[./-]\d{1,2}[./-]\d{4}[ \t]*/;

    var sesion = leerSesion();
    var acciones = null, alcance = null;
    var temporizadores = [];
    var filtros = { periodo: '', estado: '', sede: '', busqueda: '' };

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
        if (tipo === 'ok' || tipo === 'info') setTimeout(function () { if (a.textContent === texto) a.classList.add('oculto'); }, 3500);
        window.scrollTo({ top: 0, behavior: 'smooth' });
    }
    function pad(n) { return String(n).padStart(2, '0'); }
    function hoy() { var d = new Date(); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
    function horaAhora() { var d = new Date(); return pad(d.getHours()) + ':' + pad(d.getMinutes()); }
    // Hora correlativa del rango: la 1.ª lectura toma la hora real; la 2.ª a la 5.ª, la de la 1.ª + 1, 2, 3 y 4 minutos.
    function horaCorrelativa(primera, i) {
        if (i === 0 || !/^\d{1,2}:\d{2}$/.test(primera || '')) return horaAhora();
        var p = primera.split(':'), t = ((Number(p[0]) * 60 + Number(p[1]) + i) % 1440 + 1440) % 1440;
        return pad(Math.floor(t / 60)) + ':' + pad(t % 60);
    }
    function parseNum(s) {
        var t = String(s == null ? '' : s).trim().replace(',', '.');
        if (t === '' || t === '-' || t === '.') return null;
        var n = Number(t);
        return isFinite(n) ? n : null;
    }
    function aTexto(n) { return n == null ? '' : String(n).replace('.', ','); }
    function fmt1(n) {
        if (n == null || isNaN(Number(n))) return '';
        return (Math.round(Number(n) * 10) / 10 + 0).toLocaleString('es-CL', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
    }
    function fmtNum(n) {
        if (n == null || isNaN(n)) return '—';
        return Number(n).toLocaleString('es-CL', { minimumFractionDigits: 1, maximumFractionDigits: 2 });
    }
    function fmtFecha(ymd) { if (!ymd) return '—'; var p = String(ymd).slice(0, 10).split('-'); return p[2] ? p[2] + '-' + p[1] + '-' + p[0] : String(ymd); }
    function nombrePeriodo(per) { var p = String(per || '').split('-').map(Number); return p[1] ? MESES[p[1] - 1] + ' ' + p[0] : per; }
    function insignia(texto, tono) { return h('span', { class: 'insignia ' + (tono || ''), text: texto }); }
    function insigniaEstado(estado) { var m = ESTADO_META[estado] || { label: estado, badge: '' }; return insignia(m.label, m.badge); }
    function cargando(texto) { limpiar(vista).appendChild(h('p', { class: 'cargando', text: texto || 'Cargando…' })); }
    function detenerTemporizadores() { temporizadores.forEach(function (t) { clearInterval(t); clearTimeout(t); }); temporizadores = []; }
    function pie(hijos) {
        var viejo = document.querySelector('.pie-fijo');
        if (viejo) viejo.remove();
        if (!hijos) return null;
        var p = h('div', { class: 'pie-fijo' }, [h('div', { class: 'interior' }, hijos)]);
        document.body.appendChild(p);
        return p;
    }

    // Copia del cálculo de ADL One (utils/verificacionTemperatura.ts): TFP = TP − error patrón · Error = TC − TFP.
    function redondear(n) { return n === null ? null : Math.round(n * 100) / 100 + 0; }
    function calcular(lecturas, errPatron) {
        var rangos = {}, completas = true;
        RANGOS.forEach(function (r) {
            var ep = Number(errPatron[r] == null ? 0 : errPatron[r]);
            var crudos = [];
            var filas = lecturas[r].map(function (f) {
                var tp = f.tp, tc = parseNum(f.tc);
                var tfp = tp === null || tp === undefined ? null : tp - ep;
                var error = tc === null || tfp === null ? null : tc - tfp;
                if (error !== null) crudos.push(error);
                return { tfp: redondear(tfp), error: redondear(error) };
            });
            if (crudos.length < 5) completas = false;
            var crudo = crudos.length ? crudos.reduce(function (a, b) { return a + b; }, 0) / crudos.length : null;
            var promedio = redondear(crudo);
            rangos[r] = { filas: filas, promedio: promedio, fc: promedio === null ? null : redondear(-promedio), cumple: crudo === null ? null : Math.abs(crudo) <= TOLERANCIA + 1e-9, completas: crudos.length };
        });
        return { rangos: rangos, completas: completas, cumple: completas ? RANGOS.every(function (r) { return rangos[r].cumple; }) : null };
    }

    // ── Sesión y API ─────────────────────────────────────────────────────────────────────────────────────────────
    function leerSesion() { try { var s = JSON.parse(localStorage.getItem(CLAVE_SESION) || 'null'); return s && s.token ? s : null; } catch (e) { return null; } }
    function guardarSesion(s) { sesion = s; try { if (s) localStorage.setItem(CLAVE_SESION, JSON.stringify(s)); else localStorage.removeItem(CLAVE_SESION); } catch (e) { /* sin almacenamiento */ } }
    function salir(mensaje) { guardarSesion(null); acciones = null; alcance = null; pantallaLogin(mensaje); }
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
    function cargarContexto() {
        if (acciones && alcance) return Promise.resolve();
        return Promise.all([api('GET', '/v/acciones'), api('GET', '/alcance')]).then(function (r) { acciones = r[0]; alcance = r[1]; });
    }
    function sedesOpciones() { return [''].concat(alcance && alcance.restringido ? alcance.sedes : SEDES); }
    function verPdf(id) {
        return api('GET', '/v/' + id + '/pdf', undefined, true).then(function (b) { window.open(URL.createObjectURL(b), '_blank'); });
    }

    // Ventana (diálogo) abajo, como en el celular. Devuelve la función para cerrarla.
    function dialogo(contenido) {
        var velo = h('div', { class: 'velo' }, [h('div', { class: 'dialogo', role: 'dialog' }, contenido)]);
        document.body.appendChild(velo);
        return function () { velo.remove(); };
    }
    function pedirTexto(titulo, texto, etiqueta, minimo, boton, peligro) {
        return new Promise(function (resolve) {
            var area = h('textarea', { rows: 3 });
            var ok = h('button', { class: 'btn ' + (peligro ? 'peligro-sol' : ''), type: 'button', text: boton, disabled: true });
            var cerrar = dialogo([
                h('h3', { text: titulo }), h('p', { text: texto }),
                h('label', { class: 'etiqueta', text: etiqueta }), area,
                h('div', { class: 'botones' }, [h('button', { class: 'btn outline', type: 'button', text: 'Cancelar', onclick: function () { cerrar(); resolve(null); } }), ok]),
            ]);
            area.addEventListener('input', function () { ok.disabled = area.value.trim().length < minimo; });
            ok.addEventListener('click', function () { cerrar(); resolve(area.value.trim()); });
            setTimeout(function () { area.focus(); }, 50);
        });
    }

    // ── Inicio de sesión ─────────────────────────────────────────────────────────────────────────────────────────
    function pantallaLogin(mensaje) {
        detenerTemporizadores(); pie(null);
        $('btnSalir').classList.add('oculto');
        $('tituloBarra').textContent = 'Verificación de Temperatura';
        $('subtituloBarra').textContent = 'ADL One · OI-FoGe-39';
        aviso(mensaje || '');
        var usuario = h('input', { id: 'usuario', autocomplete: 'username', autocapitalize: 'none', spellcheck: 'false', required: true });
        var clave = h('input', { id: 'clave', type: 'password', autocomplete: 'current-password', required: true });
        var boton = h('button', { class: 'btn ancho', type: 'submit', text: 'Ingresar' });
        var form = h('form', { class: 'tarjeta', onsubmit: function (e) {
            e.preventDefault(); aviso('');
            boton.disabled = true; boton.textContent = 'Ingresando…';
            api('POST', '/login', { usuario: usuario.value, clave: clave.value }).then(function (d) {
                guardarSesion({ token: d.token, nombre: d.usuario.nombre });
                pantallaLista();
            }).catch(function (err) { aviso(err.message); boton.disabled = false; boton.textContent = 'Ingresar'; });
        } }, [
            h('h2', { style: 'margin:0 0 4px;font-size:18px', text: 'Iniciar sesión' }),
            h('p', { style: 'margin:0 0 6px;color:var(--suave);font-size:13px', text: 'Ingrese con su usuario y contraseña de ADL One.' }),
            h('label', { class: 'etiqueta', for: 'usuario', text: 'Usuario' }), usuario,
            h('label', { class: 'etiqueta', for: 'clave', text: 'Contraseña' }), clave,
            h('div', { style: 'margin-top:16px' }, [boton]),
        ]);
        limpiar(vista).appendChild(form);
        setTimeout(function () { usuario.focus(); }, 50);
    }

    // ── Lista de fichas (igual a la pantalla de ADL One) ─────────────────────────────────────────────────────────
    function pantallaLista() {
        detenerTemporizadores(); pie(null); aviso('');
        $('btnSalir').classList.remove('oculto');
        $('tituloBarra').textContent = 'Verificación de Temperatura';
        $('subtituloBarra').textContent = sesion ? sesion.nombre : '';
        if (!filtros.periodo) filtros.periodo = hoy().slice(0, 7);
        cargando();
        var fichas = [];
        var selPeriodo = h('select', { id: 'periodo' });
        var cont = h('div');

        function cargar(silencioso) {
            return Promise.all([api('GET', '/v/?periodo=' + encodeURIComponent(filtros.periodo)), api('GET', '/v/periodos')]).then(function (r) {
                fichas = r[0];
                var lista = r[1].map(function (p) { return p.periodo; });
                if (lista.indexOf(filtros.periodo) < 0) lista.unshift(filtros.periodo);
                if (lista.indexOf(hoy().slice(0, 7)) < 0) lista.unshift(hoy().slice(0, 7));
                limpiar(selPeriodo);
                lista.sort().reverse().forEach(function (p) { selPeriodo.appendChild(h('option', { value: p, text: nombrePeriodo(p), selected: p === filtros.periodo })); });
                pintar();
            }).catch(function (err) { if (!silencioso) aviso(err.message); });
        }
        function pintar() {
            limpiar(cont);
            var activas = fichas.filter(function (f) { return f.estado !== 'ANULADA' && f.estado !== 'RECHAZADA'; });
            var cuenta = function (e) { return activas.filter(function (f) { return f.estado === e; }).length; };
            var avance = activas.length ? Math.round((cuenta('FIRMADA') / activas.length) * 100) : 0;
            if (activas.length) {
                cont.appendChild(h('div', { class: 'avance' }, [
                    h('div', { class: 'txt' }, [h('span', { text: 'Avance de ' + nombrePeriodo(filtros.periodo) }), h('span', { class: 'num', text: cuenta('FIRMADA') + ' de ' + activas.length + ' firmadas · ' + avance + '%' })]),
                    h('div', { class: 'barra-avance' }, [h('div', { style: 'width:' + avance + '%' })]),
                ]));
            }
            var stats = [
                { key: '', label: 'Fichas del periodo', valor: activas.length, color: '' },
                { key: 'BORRADOR', label: 'En borrador', valor: cuenta('BORRADOR'), color: 'var(--suave)' },
                { key: 'PENDIENTE_FIRMA', label: 'Pendientes de firma', valor: cuenta('PENDIENTE_FIRMA'), color: 'var(--aviso)' },
                { key: 'PENDIENTE_VOBO', label: 'Pendientes V°B° Calidad', valor: cuenta('PENDIENTE_VOBO'), color: 'var(--aviso)' },
                { key: 'FIRMADA', label: 'Firmadas', valor: cuenta('FIRMADA'), color: 'var(--exito)' },
                { key: 'NO_CUMPLE', label: 'No cumplen', valor: activas.filter(function (f) { return f.cumple === 'N'; }).length, color: 'var(--peligro)' },
            ];
            cont.appendChild(h('div', { class: 'stats' }, stats.map(function (s) {
                return h('button', { class: 'stat' + (filtros.estado === s.key && s.key !== '' ? ' activo' : ''), type: 'button', onclick: function () { filtros.estado = filtros.estado === s.key ? '' : s.key; pintar(); } }, [
                    h('p', { text: s.label }), h('b', { class: 'num', style: s.color ? 'color:' + s.color : '', text: String(s.valor) }),
                ]);
            })));
            cont.appendChild(h('div', { class: 'chips' }, sedesOpciones().map(function (s) {
                return h('button', { class: 'chip' + (filtros.sede === s ? ' activo' : ''), type: 'button', text: s || 'Todas las sedes', onclick: function () { filtros.sede = s; pintar(); } });
            })));
            var buscar = h('input', { type: 'search', placeholder: 'Buscar equipo o muestreador...', value: filtros.busqueda });
            buscar.addEventListener('input', function () { filtros.busqueda = buscar.value; pintarFichas(); });
            cont.appendChild(h('div', { style: 'margin-bottom:10px' }, [buscar]));
            var lista = h('div', { class: 'lista' });
            cont.appendChild(lista);
            function pintarFichas() {
                limpiar(lista);
                var q = filtros.busqueda.trim().toLowerCase();
                var vis = fichas.filter(function (f) {
                    if (filtros.estado === 'NO_CUMPLE' ? f.cumple !== 'N' : (filtros.estado && f.estado !== filtros.estado)) return false;
                    if (filtros.sede && f.sede !== filtros.sede) return false;
                    return !q || [f.codigo_equipo, f.nombre_equipo, f.muestreador_nombre].join(' ').toLowerCase().indexOf(q) >= 0;
                });
                if (!vis.length) { lista.appendChild(h('p', { class: 'vacio', text: fichas.length ? 'Ninguna ficha coincide con los filtros.' : 'No hay fichas en este periodo. Toque «Crear fichas» para comenzar.' })); return; }
                vis.forEach(function (f) {
                    var fuera = function (e) { return e !== null && e !== undefined && Math.abs(e) > TOLERANCIA; };
                    var etiqueta = f.estado === 'BORRADOR' ? '✎ Llenar' : f.estado === 'PENDIENTE_FIRMA' ? '✍ Firmar' : f.estado === 'PENDIENTE_VOBO' ? 'Revisar V°B.' : 'Ver';
                    lista.appendChild(h('div', { class: 'ficha' + (f.estado === 'ANULADA' ? ' anulada' : '') }, [
                        h('div', { class: 'cab' }, [
                            h('div', { class: 'nom', onclick: function () { pantallaFicha(f.id_verificacion); } }, [h('b', { text: f.codigo_equipo }), h('span', { text: f.nombre_equipo || '' })]),
                            insigniaEstado(f.estado),
                        ]),
                        h('div', { class: 'meta' }, [insignia(f.sede || '—'), h('span', { text: fmtFecha(f.fecha_verificacion) }), h('span', { text: f.muestreador_nombre || 'Sin muestreador' })]),
                        h('div', { class: 'errores' }, [
                            h('div', { class: 'tres' }, [['0 °C', f.error0], ['15 °C', f.error15], ['30 °C', f.error30]].map(function (x) {
                                return h('div', { class: 'caja-err' + (fuera(x[1]) ? ' fuera' : '') }, [h('small', { text: x[0] }), h('span', { class: 'num', text: fmtNum(x[1]) })]);
                            })),
                            f.cumple === null || f.cumple === undefined ? h('span', { style: 'width:72px;text-align:center;font-size:12px;color:var(--suave)', text: 'Incompleta' })
                                : insignia(f.cumple === 'S' ? 'Cumple' : 'No cumple', f.cumple === 'S' ? 'success' : 'destructive'),
                        ]),
                        h('div', { class: 'acciones' }, [
                            f.estado !== 'ANULADA' ? h('button', { class: 'icono-btn', type: 'button', 'aria-label': 'Ver PDF', text: '📄', onclick: function () { verPdf(f.id_verificacion).catch(function (e) { aviso(e.message); }); } }) : null,
                            h('button', { class: 'btn chico' + (f.estado === 'PENDIENTE_FIRMA' || f.estado === 'PENDIENTE_VOBO' ? '' : ' outline'), type: 'button', text: etiqueta, onclick: function () { pantallaFicha(f.id_verificacion); } }),
                        ]),
                    ]));
                });
            }
            pintarFichas();
        }

        selPeriodo.addEventListener('change', function () { filtros.periodo = selPeriodo.value; cargar(); });
        cargarContexto().then(function () {
            limpiar(vista);
            vista.appendChild(h('div', { class: 'titulo-pagina' }, [
                h('h2', { text: 'Verificación de Temperatura' }),
                h('p', { text: 'Formulario OI-FoGe-39 · Verificación intermedia de temperatura de los equipos de medición.' }),
            ]));
            vista.appendChild(h('div', { class: 'fila-acciones' }, [
                h('button', { class: 'btn', type: 'button', text: '＋ Crear fichas', onclick: pantallaCrear }),
                h('button', { class: 'btn outline', type: 'button', text: '⟳ Actualizar', onclick: function () { cargar().then(function () { aviso('Actualizado', 'info'); }); } }),
            ]));
            vista.appendChild(h('div', {}, [h('label', { class: 'etiqueta', for: 'periodo', text: 'Periodo (campaña)' }), selPeriodo]));
            vista.appendChild(cont);
            return cargar();
        }).catch(function (err) { aviso(err.message); });
        // Lo que se hace desde ADL One (o desde otro celular) también aparece aquí.
        temporizadores.push(setInterval(function () { cargar(true); }, 20000));
    }

    // ── Crear fichas (igual a la ventana «Crear fichas» de ADL One) ──────────────────────────────────────────────
    function pantallaCrear() {
        detenerTemporizadores(); aviso('');
        var fecha = hoy(), periodo = hoy().slice(0, 7);
        var opciones = sedesOpciones();
        var sede = opciones.length === 2 ? opciones[1] : '';
        var equipos = [], seleccion = {}, busqueda = '', cargandoEq = false;
        var inFecha = h('input', { type: 'date', value: fecha, max: hoy() });
        var inPeriodo = h('input', { type: 'month', value: periodo });
        var sedesBox = h('div', { class: 'sedes-btn' });
        var buscar = h('input', { type: 'search', placeholder: 'Buscar por código, nombre o muestreador...' });
        var botonesSel = h('div', { style: 'display:flex;gap:6px;flex-wrap:wrap;margin:8px 0' });
        var lista = h('div', { class: 'lista' });
        var resumen = h('span', { style: 'font-size:12.5px;color:var(--suave);flex:1' });
        var botonCrear = h('button', { class: 'btn', type: 'button', text: 'Crear ficha', disabled: true });

        function cargar() {
            cargandoEq = true; pintar();
            var q = '?periodo=' + encodeURIComponent(periodo) + (sede ? '&sede=' + encodeURIComponent(sede) : '');
            api('GET', '/v/equipos-elegibles' + q).then(function (r) {
                equipos = r.filter(function (e) { return !e.dado_baja; });
                seleccion = {};
            }).catch(function (err) { aviso(err.message); equipos = []; }).then(function () { cargandoEq = false; pintar(); });
        }
        function vencido(e) { return !e.siguiente_verificacion || String(e.siguiente_verificacion).slice(0, 10) < hoy(); }
        function pintar() {
            limpiar(sedesBox);
            opciones.forEach(function (s) { sedesBox.appendChild(h('button', { type: 'button', class: sede === s ? 'activo' : '', text: s || 'Todas', onclick: function () { sede = s; cargar(); } })); });
            var q = busqueda.trim().toLowerCase();
            var visibles = equipos.filter(function (e) { return !q || [e.codigo, e.nombre, e.nombre_muestreador].join(' ').toLowerCase().indexOf(q) >= 0; });
            var disponibles = visibles.filter(function (e) { return !e.id_ficha_periodo; });
            var vencidos = disponibles.filter(vencido);
            var marcados = Object.keys(seleccion).filter(function (k) { return seleccion[k]; });
            limpiar(botonesSel);
            botonesSel.appendChild(h('button', { class: 'btn outline chico', type: 'button', text: 'Todos (' + disponibles.length + ')', disabled: !disponibles.length, onclick: function () { disponibles.forEach(function (e) { seleccion[e.id_equipo] = true; }); pintar(); } }));
            botonesSel.appendChild(h('button', { class: 'btn outline chico', type: 'button', text: 'Por vencer (' + vencidos.length + ')', disabled: !vencidos.length, onclick: function () { vencidos.forEach(function (e) { seleccion[e.id_equipo] = true; }); pintar(); } }));
            botonesSel.appendChild(h('button', { class: 'btn ghost chico', type: 'button', text: 'Ninguno', disabled: !marcados.length, onclick: function () { seleccion = {}; pintar(); } }));
            limpiar(lista);
            if (cargandoEq) lista.appendChild(h('p', { class: 'cargando', text: 'Cargando equipos…' }));
            else if (!visibles.length) lista.appendChild(h('p', { class: 'vacio', text: 'No hay equipos que midan temperatura con estos filtros.' }));
            else visibles.forEach(function (e) {
                var ya = !!e.id_ficha_periodo, venc = vencido(e);
                var check = h('input', { type: 'checkbox', disabled: ya, checked: !!seleccion[e.id_equipo] });
                check.addEventListener('change', function () { seleccion[e.id_equipo] = check.checked; pintar(); });
                lista.appendChild(h('label', { class: 'equipo' + (ya ? ' desactivado' : '') }, [
                    check,
                    h('div', { class: 'txt' }, [
                        h('div', {}, [h('b', { text: e.codigo + ' ' }), h('span', { text: e.nombre || '' })]),
                        h('small', {}, [(e.nombre_muestreador || 'Sin responsable') + ' · Última: ' + fmtFecha(e.ultima_verificacion) + ' · Siguiente: ', h('span', { class: venc ? 'vencido' : '', text: fmtFecha(e.siguiente_verificacion) })]),
                    ]),
                    insignia(e.sede || '—'),
                    ya ? insignia('Ya tiene ficha', 'secondary') : venc ? h('span', { style: 'color:var(--peligro)', title: 'Revisión vencida', text: '⚠' }) : null,
                ]));
            });
            resumen.textContent = marcados.length + ' equipo(s) seleccionado(s) · ' + nombrePeriodo(periodo);
            botonCrear.textContent = marcados.length > 1 ? 'Crear ' + marcados.length + ' fichas' : 'Crear ficha';
            botonCrear.disabled = !marcados.length || !fecha;
        }
        inFecha.addEventListener('change', function () { fecha = inFecha.value; if (fecha) { periodo = fecha.slice(0, 7); inPeriodo.value = periodo; } cargar(); });
        inPeriodo.addEventListener('change', function () { periodo = inPeriodo.value; cargar(); });
        buscar.addEventListener('input', function () { busqueda = buscar.value; pintar(); });
        botonCrear.addEventListener('click', function () {
            var ids = Object.keys(seleccion).filter(function (k) { return seleccion[k]; }).map(Number);
            if (!ids.length) return;
            botonCrear.disabled = true; botonCrear.textContent = 'Creando…';
            var p = ids.length === 1
                ? api('POST', '/v/', { id_equipo: ids[0], fecha: fecha, periodo: periodo }).then(function (d) { return { ids: [d.id_verificacion], creadas: 1, omitidas: [] }; })
                : api('POST', '/v/lote', { ids_equipo: ids, fecha: fecha, periodo: periodo });
            p.then(function (r) {
                filtros.periodo = periodo;
                var omit = (r.omitidas || []).length;
                if (r.creadas === 1 && r.ids && r.ids[0] && !omit) { aviso('Ficha creada.', 'ok'); pantallaFicha(r.ids[0]); return; }
                pantallaLista();
                aviso(r.creadas + ' ficha(s) creada(s)' + (omit ? ' · ' + omit + ' omitida(s): ' + r.omitidas.map(function (o) { return o.motivo; }).join('; ') : ''), omit ? 'error' : 'ok');
            }).catch(function (err) { aviso(err.message); pintar(); });
        });

        $('subtituloBarra').textContent = 'Crear fichas';
        limpiar(vista);
        vista.appendChild(h('div', { class: 'tarjeta', style: 'margin-bottom:12px' }, [
            h('h2', { style: 'margin:0 0 2px;font-size:17px', text: 'Crear fichas de verificación de temperatura' }),
            h('p', { style: 'margin:0 0 8px;color:var(--suave);font-size:13px', text: 'Seleccione uno o varios equipos. Se crean en borrador para llenar sus mediciones.' }),
            h('label', { class: 'etiqueta', text: 'Fecha de verificación' }), inFecha,
            h('label', { class: 'etiqueta', text: 'Periodo (campaña)' }), inPeriodo,
            h('label', { class: 'etiqueta', text: 'Sede' }), sedesBox,
            h('div', { style: 'margin-top:10px' }, [buscar]), botonesSel,
        ]));
        vista.appendChild(lista);
        pie([resumen, h('div', { class: 'der' }, [h('button', { class: 'btn outline', type: 'button', text: 'Cancelar', onclick: pantallaLista }), botonCrear])]);
        cargar();
    }

    // ── Ficha (igual al formulario OI-FoGe-39 de ADL One) ────────────────────────────────────────────────────────
    function pantallaFicha(id) {
        detenerTemporizadores(); pie(null);
        cargando('Abriendo la ficha…');
        Promise.all([api('GET', '/v/' + id), api('GET', '/v/patrones'), api('GET', '/v/muestreadores'), cargarContexto()]).then(function (r) {
            editor(r[0], r[1], r[2]);
        }).catch(function (err) { aviso(err.message); pantallaLista(); });
    }

    function editor(v, patrones, muestreadores) {
        aviso('');
        $('subtituloBarra').textContent = v.codigo_equipo + ' · Ficha N° ' + v.id_verificacion;
        var editable = v.estado === 'BORRADOR';
        var puede = acciones || {};
        var restringido = alcance && alcance.restringido;
        var fecha = String(v.fecha_verificacion || hoy()).slice(0, 10);
        var idPatron = v.id_patron ? String(v.id_patron) : '';
        var idMuestreador = v.id_muestreador ? String(v.id_muestreador) : '';
        var observacion = v.observacion || '';
        var antecedentes = {};
        CAMPOS_PATRON.forEach(function (c) { antecedentes[c.campo] = c.fijo || String(v[c.campo] == null ? '' : v[c.campo]).slice(0, c.tipo === 'date' ? 10 : undefined); });
        var L = {};
        RANGOS.forEach(function (r) {
            var filas = (v.lecturas && v.lecturas[r]) || [];
            L[r] = [0, 1, 2, 3, 4].map(function (i) { var f = filas[i] || {}; return { tp: f.tp == null ? Number(r) : f.tp, tc: aTexto(f.tc), hora: f.hora || '' }; });
        });
        var sucio = false, cambios = 0, cola = Promise.resolve(), autoguardado = null, ocupado = false;
        var refs = {};

        function errPatron() {
            var p = patrones.filter(function (x) { return String(x.id_equipo) === idPatron; })[0];
            if (p && Number(idPatron) !== v.id_patron) return { 0: p.error0, 15: p.error15, 30: p.error30 };
            return { 0: v.patron_error0, 15: v.patron_error15, 30: v.patron_error30 };
        }
        function marcar() { sucio = true; cambios++; refs.sinGuardar.classList.remove('oculto'); actualizarPie(); }
        function payload() {
            var lect = {};
            RANGOS.forEach(function (r) { lect[r] = L[r].map(function (f) { return { tp: f.tp, tc: parseNum(f.tc), hora: f.hora }; }); });
            var body = { fecha_verificacion: fecha, maxima_division: MAXIMA_DIVISION, id_patron: idPatron ? Number(idPatron) : null, lecturas: lect, observacion: observacion, id_muestreador: idMuestreador ? Number(idMuestreador) : null };
            if (puede.patron) body.patron_antecedentes = antecedentes;
            return body;
        }
        function guardar(silencioso) {
            if (!editable) return Promise.resolve();
            var p = cola.then(function () {
                var version = cambios;
                return api('PUT', '/v/' + v.id_verificacion, payload()).then(function (nuevo) {
                    v = nuevo;
                    // El servidor fija la hora de cada TP registrada (correlativa): se toma su versión.
                    RANGOS.forEach(function (r) {
                        (nuevo.lecturas[r] || []).forEach(function (f, i) {
                            if (f.hora !== L[r][i].hora || (f.hora && f.tp !== L[r][i].tp)) { L[r][i].hora = f.hora || ''; L[r][i].tp = f.tp == null ? Number(r) : f.tp; pintarTp(r, i); }
                        });
                    });
                    if (cambios === version) { sucio = false; refs.sinGuardar.classList.add('oculto'); }
                    actualizar();
                    if (!silencioso) aviso('Guardado', 'ok');
                });
            });
            cola = p.catch(function () {});
            return p.catch(function (err) { aviso(err.message); throw err; });
        }
        function programarAutoguardado() {
            if (autoguardado) clearTimeout(autoguardado);
            autoguardado = setTimeout(function () { guardar(true).catch(function () {}); }, 600);
        }

        // ── Encabezado con reloj ──
        var relojHora = h('div', { class: 'hora num' });
        var relojSig = h('small');
        refs.sinGuardar = h('span', { class: 'sin-guardar oculto', text: 'Sin guardar' });
        var cab = h('div', { class: 'cab-ficha' }, [
            h('div', { class: 'icono', text: '🌡' }),
            h('div', { class: 'titulos' }, [h('b', { text: 'OI-FoGe-39 · Verificación Intermedia de Temperatura' }), h('span', { text: v.codigo_equipo + ' · ' + (v.nombre_equipo || '') + ' · Sede ' + v.sede + ' · ' + nombrePeriodo(v.periodo) + ' · Ficha N° ' + v.id_verificacion })]),
            h('div', { class: 'reloj', role: 'timer' }, [h('span', { text: '🕑' }), h('div', {}, [relojHora, relojSig])]),
            insigniaEstado(v.estado), refs.sinGuardar,
        ]);
        function tick() { var d = new Date(); relojHora.textContent = pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds()); }
        tick();
        temporizadores.push(setInterval(tick, 1000));

        // ── Avisos de estado ──
        var banners = h('div');
        if (v.estado === 'ANULADA') banners.appendChild(h('div', { class: 'banner' }, ['⊘ Ficha anulada' + (v.motivo_anulacion ? ': ' + v.motivo_anulacion : '') + '.']));
        if (v.rechazo_anterior && v.estado !== 'FIRMADA') banners.appendChild(h('div', { class: 'banner destructive' }, ['Ficha nueva por el rechazo de la N° ' + v.rechazo_anterior.id_verificacion + (v.rechazo_anterior.nombre ? ' (' + v.rechazo_anterior.nombre + ', Gestión de Calidad)' : '') + '. Motivo: ', h('b', { text: v.rechazo_anterior.motivo || 'sin motivo' }), '.']));
        if (v.estado === 'RECHAZADA') banners.appendChild(h('div', { class: 'banner destructive' }, ['Rechazada por Gestión de Calidad' + (v.nombre_rechazo ? ' (' + v.nombre_rechazo + ')' : '') + '. Motivo: ', h('b', { text: v.motivo_rechazo || 'sin motivo' }), '.' + (v.id_verificacion_nueva ? ' Se creó la ficha N° ' + v.id_verificacion_nueva + ' en borrador para corregirla.' : '') + ' El equipo no cambió.']));
        if (v.estado === 'PENDIENTE_VOBO') banners.appendChild(h('div', { class: 'banner warning' }, ['Firmada por ', h('b', { text: v.muestreador_nombre || 'el muestreador' }), '. Falta el ', h('b', { text: 'V°B° de Gestión de Calidad' }), ': recién con él se registra en el equipo.']));
        if (v.estado === 'PENDIENTE_FIRMA') banners.appendChild(h('div', { class: 'banner warning' }, ['Lecturas cerradas. Falta la firma de ', h('b', { text: v.muestreador_nombre || 'el muestreador' }), '.']));
        if (v.estado === 'FIRMADA') banners.appendChild(h('div', { class: 'banner success' }, ['✓ Firmada por ', h('b', { text: v.muestreador_nombre || '' }), v.nombre_vobo ? ' y con V°B° de Gestión de Calidad (' + v.nombre_vobo + ')' : '', '. El PDF quedó como documento de la revisión de ' + v.codigo_equipo + '; siguiente revisión: ', h('b', { text: fmtFecha(v.siguiente_verificacion) }), '.']));

        // ── Antecedentes (plegable, como en la web) ──
        var verAnt = false;
        var inFecha = h('input', { type: 'date', value: fecha, max: hoy(), disabled: !editable, style: 'width:auto;padding:6px 8px' });
        inFecha.addEventListener('change', function () { fecha = inFecha.value; marcar(); actualizar(); programarAutoguardado(); });
        var resumenAnt = h('span', { class: 'resumen-ant' });
        var cuerpoAnt = h('div', { class: 'oculto' });
        var flecha = h('span', { text: '▸' });
        function textoResumenAnt() {
            var m = muestreadores.filter(function (x) { return String(x.id_muestreador) === idMuestreador; })[0];
            var nm = (m && m.nombre_muestreador) || v.muestreador_nombre;
            var codigoPatron = (patrones.filter(function (p) { return String(p.id_equipo) === idPatron; })[0] || {}).codigo || v.patron_codigo;
            resumenAnt.textContent = [codigoPatron ? 'Patrón ' + codigoPatron : 'Sin patrón', 'Máx. división ' + MAXIMA_DIVISION, nm ? 'Firma ' + nm : 'Sin muestreador'].join(' · ');
        }
        var selMuestreador = h('select', { disabled: !editable || restringido }, [h('option', { value: '', text: 'Seleccione quién firma' })].concat(muestreadores.map(function (m) {
            return h('option', { value: m.id_muestreador, text: m.nombre_muestreador + (m.habilitado !== 'S' ? ' (Inactivo)' : ''), selected: String(m.id_muestreador) === idMuestreador });
        })));
        selMuestreador.addEventListener('change', function () { idMuestreador = selMuestreador.value; marcar(); textoResumenAnt(); actualizar(); programarAutoguardado(); });
        var selPatron = h('select', { disabled: !editable }, [h('option', { value: '', text: 'Seleccione el patrón' })].concat(patrones.map(function (p) {
            return h('option', { value: p.id_equipo, text: p.nombre + ' (' + p.codigo + ')', selected: String(p.id_equipo) === idPatron });
        })));
        var cajasErr = {};
        var camposAnt = h('div');
        function pintarAntecedentesPatron() {
            limpiar(camposAnt);
            var p = patrones.filter(function (x) { return String(x.id_equipo) === idPatron; })[0];
            CAMPOS_PATRON.forEach(function (c) {
                var valor;
                if (c.fijo) valor = h('b', { text: c.fijo });
                else {
                    var bloqueado = !editable || !puede.patron || !!(p && p.antecedentes && p.antecedentes[c.campo]);
                    valor = h('input', { type: c.tipo || 'text', value: antecedentes[c.campo] || '', disabled: bloqueado, max: c.tipo === 'date' ? hoy() : null });
                    valor.addEventListener('input', function (e) { antecedentes[c.campo] = e.target.value; marcar(); });
                    valor.addEventListener('change', programarAutoguardado);
                }
                camposAnt.appendChild(h('div', { class: 'dato' }, [h('span', { text: c.label }), valor]));
            });
            var e = errPatron();
            RANGOS.forEach(function (r) { cajasErr[r].textContent = fmt1(e[r]); });
        }
        selPatron.addEventListener('change', function () {
            idPatron = selPatron.value;
            var p = patrones.filter(function (x) { return String(x.id_equipo) === idPatron; })[0];
            CAMPOS_PATRON.forEach(function (c) { antecedentes[c.campo] = c.fijo || String(((p && p.antecedentes) || {})[c.campo] || '').slice(0, c.tipo === 'date' ? 10 : undefined); });
            marcar(); pintarAntecedentesPatron(); textoResumenAnt(); actualizar(); programarAutoguardado();
        });
        var filaErr = h('div', { class: 'err-patron' }, [h('span', { text: 'Error' })].concat(RANGOS.map(function (r) {
            cajasErr[r] = h('b', { class: 'num' });
            return h('div', { class: 'c' }, [h('small', { text: { 0: '0,0 °', 15: '15,0°', 30: '30,0°' }[r] }), cajasErr[r]]);
        })));
        cuerpoAnt.appendChild(h('div', { class: 'tarjeta-int' }, [
            h('div', { class: 't' }, [h('span', { text: 'Antecedentes del Térmómetro' })]),
            h('div', { class: 'dato' }, [h('span', { text: 'Equipo' }), h('b', { text: v.nombre_equipo || '' })]),
            h('div', { class: 'dato' }, [h('span', { text: 'Código' }), h('b', { text: v.codigo_equipo })]),
            h('div', { class: 'dato' }, [h('span', { text: 'Máxima división' }), h('b', { text: MAXIMA_DIVISION })]),
            h('div', { class: 'dato' }, [h('span', { text: 'Muestreador que firma' }), selMuestreador]),
        ]));
        cuerpoAnt.appendChild(h('div', { class: 'tarjeta-int' }, [
            h('div', { class: 't' }, [h('span', { text: 'Antecedentes del Térmómetro Patrón' })]),
            h('div', { style: 'padding:8px 10px;border-top:1px solid var(--borde)' }, [selPatron]),
            camposAnt, filaErr,
        ]));
        if (editable) cuerpoAnt.appendChild(h('p', { style: 'font-size:11.5px;color:var(--suave);margin:8px 0 0', text: 'El error del patrón (el de su certificado vigente en la fecha de la verificación) se descuenta de cada lectura TP. ' + (puede.patron ? 'Los antecedentes se guardan con el patrón: la próxima ficha que lo use los trae ya llenos.' : 'Los antecedentes del patrón los actualiza quien tiene el permiso de patrón (en «Errores de patrón»).') }));
        var secAnt = h('section', { class: 'seccion' }, [
            h('div', { class: 'seccion-cab' }, [
                h('button', { class: 'plegar', type: 'button', onclick: function () { verAnt = !verAnt; cuerpoAnt.classList.toggle('oculto', !verAnt); resumenAnt.classList.toggle('oculto', verAnt); flecha.textContent = verAnt ? '▾' : '▸'; } }, [flecha, 'Antecedentes']),
                h('label', { style: 'margin-left:auto;display:flex;align-items:center;gap:6px;font-size:12px;color:var(--suave)' }, ['Fecha', inFecha]),
            ]),
            resumenAnt, cuerpoAnt,
        ]);
        textoResumenAnt();
        pintarAntecedentesPatron();

        // ── Mediciones: la misma tabla de 7 columnas ──
        var pendientesBadge = insignia('', 'warning');
        var secMed = h('section', { class: 'seccion' }, [h('div', { class: 'seccion-cab' }, [
            h('h3', { text: 'Mediciones' }),
            h('span', { class: 'ayuda', text: 'Al escribir la TP se marca la hora y queda fija · TFP = TP − error patrón · Error = TC − TFP' }),
            pendientesBadge,
        ])]);
        RANGOS.forEach(function (r) {
            refs[r] = { filas: [] };
            // Optimizado para el teléfono (sin desplazarse hacia el lado): por lectura, TP y TC lado a lado y debajo la hora,
            // la TFP y el error. El error del patrón (igual en las 5 lecturas) va en el título del rango.
            var filasBox = h('div', { class: 'lecturas' }, [h('div', { class: 'lect-cab' }, [
                h('span', { text: '#' }), h('span', { text: 'Patrón (TP)' }), h('span', { text: 'Calibrando (TC)' }),
            ])]);
            L[r].forEach(function (f, i) {
                var tpTd = h('div', { class: 'celda-tp' });
                var tcIn = h('input', { inputmode: 'decimal', value: f.tc, disabled: !editable, placeholder: 'TC', 'aria-label': 'TC ' + r + ' °C lectura ' + (i + 1) });
                tcIn.addEventListener('input', function () { L[r][i].tc = tcIn.value; marcar(); actualizar(); });
                tcIn.addEventListener('change', programarAutoguardado);
                var horaTd = h('span', { class: 'hora-celda num' });
                var tfpTd = h('span', { class: 'num' });
                var errTd = h('span', { class: 'num' });
                var fila = h('div', { class: 'lectura' }, [
                    h('div', { class: 'lect-fila' }, [h('span', { class: 'n', text: String(i + 1) }), tpTd, tcIn]),
                    h('div', { class: 'lect-datos' }, [
                        h('span', {}, ['🕑 ', horaTd]),
                        h('span', {}, ['TFP ', tfpTd]),
                        h('span', { class: 'lect-error' }, ['Error ', errTd]),
                    ]),
                ]);
                filasBox.appendChild(fila);
                refs[r].filas.push({ tpTd: tpTd, tfpTd: tfpTd, tcIn: tcIn, horaTd: horaTd, errTd: errTd, fila: fila });
            });
            var pieProm = h('small'), valProm = h('b', { class: 'num' }), insCumple = h('span');
            var pieRango = h('div', { class: 'pie-rango' }, [pieProm, h('span', {}, [valProm, insCumple])]);
            refs[r].pie = pieRango; refs[r].pieProm = pieProm; refs[r].valProm = valProm; refs[r].insCumple = insCumple;
            refs[r].ep = h('span', { class: 'ep num' });
            refs[r].caja = h('div', { class: 'rango' }, [h('div', { class: 't' }, [h('span', { text: Number(r).toFixed(1) + '°C' }), refs[r].ep]), filasBox, pieRango]);
            secMed.appendChild(refs[r].caja);
            L[r].forEach(function (f, i) { pintarTp(r, i); });
        });

        function pintarTp(r, i) {
            var celda = refs[r] && refs[r].filas[i] && refs[r].filas[i].tpTd;
            if (!celda) return;
            limpiar(celda);
            var f = L[r][i];
            if (f.hora) {
                celda.appendChild(h('div', { class: 'tp-fija', title: 'TP registrada a las ' + f.hora }, [
                    h('span', { class: 'num', text: fmt1(f.tp) }), h('span', { class: 'candado', text: '🔒' }),
                    editable ? h('button', { type: 'button', 'aria-label': 'Borrar TP', text: '×', onclick: function () { borrarTp(r, i); } }) : null,
                ]));
            } else {
                var tpIn = h('input', { inputmode: 'decimal', placeholder: fmt1(Number(r)), disabled: !editable, class: 'destacar', 'aria-label': 'TP ' + r + ' °C fila ' + (i + 1) });
                var registrar = function () { if (tpIn.value.trim()) registrarTp(r, i, tpIn.value); };
                tpIn.addEventListener('change', registrar);
                tpIn.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); tpIn.blur(); } });
                celda.appendChild(tpIn);
            }
        }
        function registrarTp(r, i, valor) {
            var n = parseNum(valor);
            if (n === null || L[r][i].hora) return;
            var sig = r === '0' ? '15' : r === '15' ? '30' : null;
            var cierraRango = sig && L[r].every(function (f, k) { return k === i || !!f.hora; }) && !L[sig].some(function (f) { return !!f.hora; });
            L[r][i].tp = n;
            L[r][i].hora = horaCorrelativa(L[r][0].hora, i);
            pintarTp(r, i); marcar(); actualizar(); programarAutoguardado();
            if (cierraRango) avisoEspera(r);
        }
        function borrarTp(r, i) {
            if (!confirm('¿Borrar la TP registrada a las ' + L[r][i].hora + '?')) return;
            L[r][i].tp = Number(r); L[r][i].hora = '';
            pintarTp(r, i); marcar(); actualizar(); programarAutoguardado();
        }
        function avisoEspera(r) {
            var cerrar = dialogo([h('div', { class: 'centro' }, [
                h('div', { class: 'icono-grande', text: '🕑' }),
                h('h3', { text: 'Mediciones de ' + fmt1(Number(r)) + ' °C terminadas' }),
                h('p', { text: 'Espere antes de realizar la siguiente medición: deje que el equipo y el termómetro patrón se estabilicen. Luego registre la primera lectura de ese rango; tomará la hora en que la registre.' }),
                h('button', { class: 'btn ancho', type: 'button', text: 'Entendido', onclick: function () { cerrar(); } }),
            ])]);
        }

        // ── Resultado ──
        var resumenBody = h('tbody');
        var marcaSi = h('div', { class: 'x' }), marcaNo = h('div', { class: 'x' });
        var resultadoBadge = insignia('Se marca al completar las 15 lecturas');
        var chipFecha = h('span', { class: 'chip-fecha oculto', title: 'Fecha de la verificación: se agrega sola y no se puede borrar' });
        var obsAyuda = h('span', { style: 'font-size:11px;color:var(--suave)' });
        var obsArea = h('textarea', { rows: 5, disabled: !editable });
        obsArea.addEventListener('input', function () { var m = observacion.match(RE_FECHA_OBS); observacion = (m ? m[0] : '') + obsArea.value; marcar(); actualizar(); });
        obsArea.addEventListener('change', programarAutoguardado);
        RANGOS.forEach(function (r) {
            refs[r].resumen = h('td', { class: 'num', style: 'font-weight:700' });
            resumenBody.appendChild(h('tr', {}, [h('td', { style: 'font-weight:600', text: fmt1(Number(r)) + '°' }), refs[r].resumen]));
        });
        var secRes = h('section', { class: 'seccion' }, [
            h('div', { class: 'seccion-cab' }, [h('h3', { text: 'Resultado' }), h('span', { class: 'ayuda' }, ['Rango de aceptación: Error de medición ', h('b', { style: 'color:var(--texto)', text: '≤ +/- ' + fmt1(TOLERANCIA) + '°C' })]), resultadoBadge]),
            h('div', { class: 'tarjeta-int', style: 'margin-top:0' }, [h('div', { class: 't' }, [h('span', { text: 'Resumen' })]), h('table', { class: 'resumen-tabla' }, [h('thead', {}, [h('tr', {}, [h('th', { text: 'Rango Temperatura' }), h('th', { text: 'Error' })])]), resumenBody])]),
            h('div', { class: 'tarjeta-int' }, [h('div', { class: 't' }, [h('span', { text: 'Cumple / No Cumple' })]),
                h('div', { class: 'marca' }, [h('span', { text: 'Cumple' }), marcaSi]),
                h('div', { class: 'marca' }, [h('span', { text: 'No Cumple' }), marcaNo])]),
            h('div', { class: 'tarjeta-int' }, [h('div', { class: 't' }, [h('span', { text: 'Observación' }), editable ? obsAyuda : null]), h('div', { style: 'padding:8px' }, [chipFecha, obsArea])]),
        ]);

        // ── Recalcula y actualiza solo lo que cambia (sin tocar lo que se está escribiendo) ──
        var calc = null;
        function pendientes() {
            var tp = 0, tc = 0;
            RANGOS.forEach(function (r) { tp += L[r].filter(function (f) { return !f.hora; }).length; tc += 5 - calc.rangos[r].completas; });
            return { tp: tp, tc: tc };
        }
        function faltaParaFirmar() {
            var p = pendientes();
            var texto = observacion.replace(RE_FECHA_OBS, '').trim();
            return p.tp > 0 ? 'Faltan ' + p.tp + ' temperatura(s) TP por registrar'
                : p.tc > 0 ? 'Faltan ' + p.tc + ' lectura(s) TC'
                    : !idMuestreador ? 'Indique el muestreador que firma'
                        : !texto ? 'Escriba la observación después de la fecha' : null;
        }
        function actualizar() {
            var ep = errPatron();
            calc = calcular(L, ep);
            RANGOS.forEach(function (r) {
                var d = calc.rangos[r];
                L[r].forEach(function (f, i) {
                    var c = d.filas[i], x = refs[r].filas[i], reg = !!f.hora;
                    var fuera = reg && c.error !== null && Math.abs(c.error) > TOLERANCIA;
                    x.tfpTd.textContent = reg ? fmt1(c.tfp) : '—';
                    x.errTd.textContent = reg && c.error !== null ? fmt1(c.error) : '—';
                    x.errTd.className = 'num' + (fuera ? ' err-fuera' : '');
                    x.fila.className = 'lectura' + (fuera ? ' fuera' : reg && c.error !== null ? ' lista' : '');
                    x.tcIn.classList.toggle('destacar', reg);
                    var primera = L[r][0].hora;
                    var horaFila = f.hora || (i > 0 && primera ? horaCorrelativa(primera, i) : '');
                    x.horaTd.textContent = horaFila || '—';
                    x.horaTd.className = 'hora-celda num' + (horaFila ? ' fija' : '');
                });
                refs[r].ep.textContent = 'Error patrón ' + (fmt1(ep[r]) || '—');
                refs[r].caja.className = 'rango' + (d.cumple === false ? ' mal' : '');
                refs[r].pie.className = 'pie-rango' + (d.cumple === false ? ' mal' : d.cumple ? ' ok' : '');
                refs[r].pieProm.textContent = 'Promedio · FC ' + fmtNum(d.fc);
                refs[r].valProm.textContent = fmtNum(d.promedio);
                limpiar(refs[r].insCumple);
                if (d.cumple !== null) refs[r].insCumple.appendChild(insignia(d.cumple ? 'Cumple' : 'No cumple', d.cumple ? 'success' : 'destructive'));
                refs[r].resumen.textContent = fmt1(d.promedio) || '—';
                refs[r].resumen.style.color = d.cumple === false ? 'var(--peligro)' : '';
            });
            var p = pendientes();
            pendientesBadge.textContent = Math.max(p.tp, p.tc) + ' lectura(s) por completar';
            pendientesBadge.classList.toggle('oculto', !editable || (p.tp === 0 && p.tc === 0));
            marcaSi.textContent = calc.cumple === true ? 'X' : ''; marcaSi.className = 'x' + (calc.cumple === true ? ' si-ok' : '');
            marcaNo.textContent = calc.cumple === false ? 'X' : ''; marcaNo.className = 'x' + (calc.cumple === false ? ' si-mal' : '');
            resultadoBadge.classList.toggle('oculto', calc.cumple !== null);
            // Con las 15 lecturas, la observación empieza con «- dd/mm/aaaa » (fecha de la verificación), fija.
            var completas = p.tp === 0 && p.tc === 0;
            if (editable && completas && fecha) {
                var pre = '- ' + fecha.slice(8, 10) + '/' + fecha.slice(5, 7) + '/' + fecha.slice(0, 4) + ' ';
                var m = observacion.match(RE_FECHA_OBS);
                if (!observacion.trim()) observacion = pre;
                else if (!m) observacion = pre + observacion.trim();
                else if (m[0].trim() !== pre.trim()) observacion = pre + observacion.slice(m[0].length);
            }
            var mm = observacion.match(RE_FECHA_OBS);
            chipFecha.classList.toggle('oculto', !mm);
            chipFecha.textContent = mm ? mm[0].trim() + ' 🔒' : '';
            var resto = mm ? observacion.slice(mm[0].length) : observacion;
            if (document.activeElement !== obsArea && obsArea.value !== resto) obsArea.value = resto;
            obsArea.placeholder = completas ? 'Ej: Sonda nueva, cambio de cartridge, se envía a servicio técnico...' : 'Al completar las 15 lecturas se agrega la fecha y se escribe la observación.';
            var texto = observacion.replace(RE_FECHA_OBS, '').trim();
            obsAyuda.textContent = completas ? (texto ? 'Obligatoria' : 'Escriba la observación después de la fecha') : 'Se fecha al completar las lecturas';
            obsAyuda.style.color = completas && !texto ? 'var(--peligro)' : 'var(--suave)';
            // Reloj: siguiente lectura y su hora (o esperar la estabilización entre rangos).
            var sigTxt = '', esperar = false;
            if (editable) {
                for (var k = 0; k < RANGOS.length; k++) {
                    var r = RANGOS[k], i = -1;
                    for (var j = 0; j < 5; j++) if (!L[r][j].hora) { i = j; break; }
                    if (i < 0) continue;
                    esperar = r !== '0' && L[r].every(function (f) { return !f.hora; });
                    sigTxt = esperar ? 'espere que el equipo se estabilice' : r + ' °C · lectura ' + (i + 1) + ' · ' + (i > 0 && L[r][0].hora ? horaCorrelativa(L[r][0].hora, i) : 'hora real');
                    break;
                }
            }
            relojSig.textContent = sigTxt ? 'Siguiente: ' + sigTxt : '';
            relojSig.className = esperar ? 'esperar' : '';
            actualizarPie();
        }

        // ── Acciones (las mismas de la web) ──
        function ocupar(fn) {
            if (ocupado) return;
            ocupado = true; actualizarPie();
            Promise.resolve().then(fn).catch(function (err) { if (err && err.message) aviso(err.message); }).then(function () { ocupado = false; actualizarPie(); });
        }
        function recargar() { return api('GET', '/v/' + v.id_verificacion).then(function (d) { editor(d, patrones, muestreadores); }); }
        function firmar() {
            ocupar(function () {
                var p = Promise.resolve();
                if (v.estado === 'BORRADOR') {
                    if (sucio) p = p.then(function () { return guardar(true); });
                    p = p.then(function () { return api('POST', '/v/' + v.id_verificacion + '/enviar-firma'); }).then(function (d) { v = d; });
                }
                return p.then(function () { dialogoFirma(v, function () { recargar(); }, function () { recargar(); }); });
            });
        }
        function actualizarPie() {
            if (!calc) return;
            var falta = editable ? faltaParaFirmar() : null;
            var izq = [], der = [];
            if (editable) izq.push(h('button', { class: 'btn peligro chico', type: 'button', text: '🗑 Eliminar', disabled: ocupado, onclick: function () {
                if (!confirm('¿Eliminar la ficha de ' + v.codigo_equipo + '? Se borra todo lo ingresado (lecturas, antecedentes y observación) y no queda guardada. El equipo no cambia y se puede volver a crear su ficha.')) return;
                ocupar(function () { if (autoguardado) clearTimeout(autoguardado); return cola.then(function () { return api('DELETE', '/v/' + v.id_verificacion); }).then(function () { aviso('Ficha eliminada', 'ok'); pantallaLista(); }); });
            } }));
            if (v.estado === 'PENDIENTE_FIRMA' && puede.firmar && !restringido) izq.push(h('button', { class: 'btn peligro chico', type: 'button', text: '⊘ Anular', disabled: ocupado, onclick: function () {
                pedirTexto('Anular la ficha', 'La ficha queda anulada y no se registra en el equipo.', 'Motivo *', 3, 'Anular', true).then(function (motivo) {
                    if (motivo) ocupar(function () { return api('POST', '/v/' + v.id_verificacion + '/anular', { motivo: motivo }).then(recargar); });
                });
            } }));
            if (editable && sucio) izq.push(h('button', { class: 'btn ghost chico', type: 'button', text: '↺ Descartar cambios', disabled: ocupado, onclick: function () {
                ocupar(function () { if (autoguardado) clearTimeout(autoguardado); return cola.then(recargar).then(function () { aviso('Cambios descartados', 'info'); }); });
            } }));
            if (v.estado !== 'ANULADA') der.push(h('button', { class: 'btn outline chico', type: 'button', text: '📄 PDF', disabled: ocupado, onclick: function () {
                ocupar(function () { return (editable && sucio ? guardar(true) : Promise.resolve()).then(function () { return verPdf(v.id_verificacion); }); });
            } }));
            if (editable) der.push(h('button', { class: 'btn outline chico', type: 'button', text: '💾 Guardar', disabled: ocupado || !sucio, onclick: function () { ocupar(function () { return guardar(false); }); } }));
            if (v.estado === 'PENDIENTE_FIRMA' && puede.firmar) der.push(h('button', { class: 'btn outline chico', type: 'button', text: '↩ Volver a editar', disabled: ocupado, onclick: function () {
                ocupar(function () { return api('POST', '/v/' + v.id_verificacion + '/volver-borrador').then(recargar); });
            } }));
            if ((editable || v.estado === 'PENDIENTE_FIRMA') && puede.firmar) der.push(h('button', { class: 'btn chico', type: 'button', text: '✍ Firmar', disabled: ocupado || (editable && !!falta), onclick: firmar }));
            if (v.estado === 'PENDIENTE_FIRMA' && !puede.firmar) der.push(h('button', { class: 'btn outline chico', type: 'button', text: '🔒 Pendiente de firma', disabled: true }));
            if (v.estado === 'PENDIENTE_VOBO' && puede.vobo && !restringido) {
                der.push(h('button', { class: 'btn peligro chico', type: 'button', text: '⊘ Rechazar', disabled: ocupado, onclick: function () {
                    pedirTexto('Rechazar la ficha', 'Se crea una ficha nueva en borrador para corregirla. El equipo no cambia.', 'Motivo *', 3, 'Rechazar', true).then(function (motivo) {
                        if (motivo) ocupar(function () { return api('POST', '/v/' + v.id_verificacion + '/rechazar', { motivo: motivo }).then(recargar); });
                    });
                } }));
                der.push(h('button', { class: 'btn chico', type: 'button', text: '✓ Dar V°B.', disabled: ocupado, onclick: function () {
                    ocupar(function () { return api('POST', '/v/' + v.id_verificacion + '/vobo').then(recargar); });
                } }));
            }
            if (v.estado === 'PENDIENTE_VOBO' && !(puede.vobo && !restringido)) der.push(h('button', { class: 'btn outline chico', type: 'button', text: '🔒 Esperando V°B° de Calidad', disabled: true }));
            if (v.estado === 'RECHAZADA') der.push(h('button', { class: 'btn outline chico', type: 'button', text: '⊘ Rechazada', disabled: true }));
            if (v.estado === 'FIRMADA') der.push(h('button', { class: 'btn exito-borde chico', type: 'button', text: '✓ Firmada', disabled: true }));
            var nodos = izq.concat([h('div', { class: 'der' }, der)]);
            if (editable && falta) nodos.push(h('div', { style: 'width:100%;font-size:11.5px;color:var(--suave);text-align:right', text: falta }));
            pie(nodos);
        }

        limpiar(vista);
        vista.appendChild(h('button', { class: 'btn ghost chico', type: 'button', style: 'padding-left:0;margin-bottom:6px', text: '‹ Volver a las fichas', onclick: function () {
            if (autoguardado) { clearTimeout(autoguardado); guardar(true).catch(function () {}); }
            pantallaLista();
        } }));
        [cab, banners, secAnt, secMed, secRes].forEach(function (n) { vista.appendChild(n); });
        actualizar();
    }

    // ── Firma del muestreador (como en ADL One, sin la opción de QR: ya se está en el celular) ───────────────────
    function dialogoFirma(v, onFirmado, onCerrar) {
        var modo = 'dibujar', registrada = null, dibujo = false, hayTrazo = false, ctx;
        var lienzo = h('canvas', { class: 'firma-area', 'aria-label': 'Área para firmar' });
        var cajaRegistrada = h('div', { class: 'firma-registrada' }, [h('span', { style: 'color:var(--suave);font-size:13px', text: 'Cargando firma…' })]);
        var limpiarBtn = h('button', { class: 'btn outline chico', type: 'button', text: 'Limpiar', style: 'margin-top:6px' });
        var acepta = h('input', { type: 'checkbox' });
        var firmarBtn = h('button', { class: 'btn', type: 'button', text: '✍ Firmar y registrar en el equipo', disabled: true });
        var zona = h('div');
        var pest = h('div', { class: 'pestanas' });
        function pintarModo() {
            limpiar(pest);
            [['dibujar', 'Firmar aquí'], ['registrada', 'Firma registrada']].forEach(function (o) {
                pest.appendChild(h('button', { type: 'button', class: modo === o[0] ? 'activo' : '', text: o[1], disabled: o[0] === 'registrada' && !v.muestreador_tiene_firma, onclick: function () { modo = o[0]; pintarModo(); } }));
            });
            limpiar(zona);
            if (modo === 'dibujar') { zona.appendChild(lienzo); zona.appendChild(limpiarBtn); setTimeout(ajustar, 20); }
            else {
                zona.appendChild(cajaRegistrada);
                zona.appendChild(h('p', { style: 'text-align:center;font-size:11px;margin:6px 0 0', text: 'Firma registrada en la ficha del muestreador' }));
                if (!registrada) api('GET', '/v/muestreadores/' + v.id_muestreador + '/firma').then(function (d) {
                    registrada = d && d.firma;
                    limpiar(cajaRegistrada).appendChild(registrada ? h('img', { src: registrada, alt: 'Firma registrada' }) : h('span', { text: 'Sin firma registrada' }));
                    validar();
                }).catch(function (e) { limpiar(cajaRegistrada).appendChild(h('span', { text: e.message })); });
            }
            validar();
        }
        function ajustar() {
            var r = lienzo.getBoundingClientRect(), k = window.devicePixelRatio || 1;
            lienzo.width = r.width * k; lienzo.height = r.height * k;
            ctx = lienzo.getContext('2d'); ctx.scale(k, k); ctx.lineWidth = 2.4; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.strokeStyle = '#0f172a';
            hayTrazo = false; validar();
        }
        function punto(e) { var r = lienzo.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; }
        lienzo.addEventListener('pointerdown', function (e) { dibujo = true; var p = punto(e); ctx.beginPath(); ctx.moveTo(p.x, p.y); lienzo.setPointerCapture(e.pointerId); });
        lienzo.addEventListener('pointermove', function (e) { if (!dibujo) return; var p = punto(e); ctx.lineTo(p.x, p.y); ctx.stroke(); hayTrazo = true; validar(); });
        lienzo.addEventListener('pointerup', function () { dibujo = false; });
        limpiarBtn.addEventListener('click', ajustar);
        function validar() { firmarBtn.disabled = !acepta.checked || !(modo === 'dibujar' ? hayTrazo : !!registrada); }
        acepta.addEventListener('change', validar);
        var cerrar = dialogo([
            h('h3', { text: 'Firma del muestreador' }),
            h('p', { text: v.codigo_equipo + ' · Verificación del ' + fmtFecha(v.fecha_verificacion) }),
            h('label', { class: 'etiqueta', text: 'Muestreador que firma' }), h('b', { text: v.muestreador_nombre || '—' }),
            h('div', { style: 'margin-top:10px' }, [pest, zona]),
            h('label', { class: 'opcion' }, [acepta, h('span', { style: 'color:var(--suave)', text: 'El muestreador revisó las mediciones y el resultado de esta verificación y está de acuerdo con ellos.' })]),
            h('p', { style: 'background:var(--muted);border-radius:7px;padding:8px 10px;font-size:12px;margin-top:10px', text: 'Al firmar se genera el PDF definitivo, queda guardado como documento de la revisión del equipo y se actualizan su Error 0/15/30, Factor de Corrección, Última revisión (' + fmtFecha(v.fecha_verificacion) + ') y Siguiente revisión (+3 meses). Esta acción no se puede deshacer.' }),
            h('div', { class: 'botones' }, [h('button', { class: 'btn outline', type: 'button', text: 'Cancelar', onclick: function () { cerrar(); onCerrar(); } }), firmarBtn]),
        ]);
        firmarBtn.addEventListener('click', function () {
            firmarBtn.disabled = true; firmarBtn.textContent = 'Firmando...';
            var cuerpo = { id_muestreador: v.id_muestreador };
            if (modo === 'registrada') cuerpo.usar_firma_registrada = true; else cuerpo.firma = lienzo.toDataURL('image/png');
            api('POST', '/v/' + v.id_verificacion + '/firmar', cuerpo).then(function () {
                cerrar(); aviso('Ficha firmada', 'ok'); onFirmado();
            }).catch(function (err) { aviso(err.message); firmarBtn.textContent = '✍ Firmar y registrar en el equipo'; validar(); });
        });
        pintarModo();
    }

    $('btnSalir').addEventListener('click', function () { if (confirm('¿Cerrar sesión?')) salir(); });
    if (sesion) pantallaLista(); else pantallaLogin();
})();
