"""Busca, en las tablas de los esquemas Rhu, filas del PDF con celda de respuesta que el esquema no usa (subtítulos como
«Procedimientos de la Empresa :»). Esas celdas deben llevar un «-» fijo (clave «guiones» del esquema).

Uso:  python -X utf8 -I scripts/formatosRhu/filas_sin_uso.py [--escribir]
"""
import json
import os
import re
import sys

import pymupdf

BASE = os.path.join(os.path.dirname(__file__), '..', '..')
DIR_ESQ = os.path.join(BASE, 'src', 'services', 'formatosRhu')
DIR_PDF = os.path.join(BASE, 'fichas-gestion-calidad', 'pdf')
ESCRIBIR = '--escribir' in sys.argv


def pdf_de(codigo):
    pref = f'OI-FoGe-{codigo}'
    for f in sorted(os.listdir(DIR_PDF)):
        if f.lower().endswith('.pdf') and f.startswith(pref) and not f[len(pref):len(pref) + 1].isdigit():
            return pymupdf.open(os.path.join(DIR_PDF, f))


def horizontales(pag, x):
    """Y de las líneas horizontales que cruzan la columna x."""
    ys = set()
    for d in pag.get_drawings():
        for it in d['items']:
            if it[0] == 'l':
                a, b = it[1], it[2]
                if abs(a.y - b.y) < 1.2 and min(a.x, b.x) - 1 <= x <= max(a.x, b.x) + 1:
                    ys.add(round(a.y, 1))
            elif it[0] == 're':
                r = it[1]
                if r.height < 1.6 and r.x0 - 1 <= x <= r.x1 + 1:
                    ys.add(round(r.y0, 1))
                elif r.height >= 1.6 and r.x0 - 1 <= x <= r.x1 + 1:
                    ys.add(round(r.y0, 1)); ys.add(round(r.y1, 1))
    ys = sorted(ys)
    out = []
    for y in ys:  # junta líneas dobles (a menos de 2 pt)
        if not out or y - out[-1] > 2:
            out.append(y)
    return out


for archivo in sorted(f for f in os.listdir(DIR_ESQ) if re.match(r'^Rhu-\d+\.json$', f)):
    ruta = os.path.join(DIR_ESQ, archivo)
    esq = json.load(open(ruta, encoding='utf-8'))
    doc = None
    nuevos = []
    ya = {(g['pagina'], round(g['y'])) for g in esq.get('guiones', [])}
    for sec in esq['secciones']:
        for c in sec['campos']:
            if c['tipo'] != 'tabla':
                continue
            xs = [o['x'] for o in c.get('opciones', []) if isinstance(o.get('x'), (int, float))]
            x = c['valorEn']['x'] if c.get('valorEn') else ((min(xs) + max(xs)) / 2 if xs else None)
            if x is None:
                continue
            doc = doc or pdf_de(esq['codigo'])
            for pagina in sorted({f['pagina'] for f in c['filas']}):
                filas_y = [f['y'] for f in c['filas'] if f['pagina'] == pagina]
                pag = doc[pagina]
                lineas = [y for y in horizontales(pag, x) if min(filas_y) - 20 <= y <= max(filas_y) + 20]
                textos = [(l['bbox'], ''.join(s['text'] for s in l['spans']).strip())
                          for b in pag.get_text('dict')['blocks'] for l in b.get('lines', [])]
                for a, b in zip(lineas, lineas[1:]):
                    alto, centro = b - a, (a + b) / 2
                    if not 7 <= alto <= 40 or any(abs(centro - fy) < 5 for fy in filas_y):
                        continue
                    if not (min(filas_y) - 2 < centro < max(filas_y) + 2):
                        continue  # solo filas entre las del esquema (no encabezados ni pie)
                    # Celda de respuesta con texto impreso (encabezado): no es para llenar.
                    if any(bb[0] - 3 <= x <= bb[2] + 3 and a <= (bb[1] + bb[3]) / 2 <= b and t for bb, t in textos):
                        continue
                    izq = ' '.join(t for bb, t in textos if bb[2] < x - 20 and a - 1 <= (bb[1] + bb[3]) / 2 <= b + 1)[:70]
                    if (pagina, round(centro)) in ya:
                        continue
                    ya.add((pagina, round(centro)))
                    nuevos.append({'pagina': pagina, 'x': round(x, 1), 'y': round(centro, 1)})
                    print(f'{archivo:12s} {c["clave"]:14s} pág {pagina} y {centro:6.1f}  «{izq}»')
    if ESCRIBIR and nuevos:
        esq['guiones'] = esq.get('guiones', []) + nuevos
        # «guiones» va al inicio del esquema, después de código y título.
        orden = {k: esq[k] for k in ('codigo', 'titulo', 'nota', 'guiones') if k in esq}
        orden.update({k: v for k, v in esq.items() if k not in orden})
        with open(ruta, 'w', encoding='utf-8') as fh:
            json.dump(orden, fh, ensure_ascii=False, indent=2)
            fh.write('\n')
