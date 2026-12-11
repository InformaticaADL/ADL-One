"""Asienta los textos de los esquemas Rhu sobre su línea de escritura.

Para cada texto (texto, número, fecha, opción escrita) y cada fila de lista, busca en el PDF la línea horizontal que tiene
justo debajo (subrayado o borde inferior de la celda) y corrige su «y» para que la base de las letras quede 1,5 pt sobre
esa línea. Con Helvetica, la base queda 0,718 × tamaño por debajo de la «y» (arriba del texto), así que:
    y = línea − 1,5 − 0,718 × tamaño
Las áreas (varias líneas) no se tocan.

Uso:  python -X utf8 -I scripts/formatosRhu/asentar.py [Rhu-16 …] [--escribir]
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
SOLO = [a for a in sys.argv[1:] if a.startswith('Rhu-')]
ASC = 0.718     # alto de la base de Helvetica respecto del tamaño
HOLGURA = 1.5   # espacio entre la base de las letras y la línea


def pdf_de(codigo):
    pref = f'OI-FoGe-{codigo}'
    for f in sorted(os.listdir(DIR_PDF)):
        if f.lower().endswith('.pdf') and f.startswith(pref) and not f[len(pref):len(pref) + 1].isdigit():
            return pymupdf.open(os.path.join(DIR_PDF, f))


_cache = {}


def lineas_h(doc, n):
    """Segmentos horizontales de la página: (y, x0, x1). Incluye los bordes de arriba y abajo de los rectángulos."""
    if (id(doc), n) in _cache:
        return _cache[(id(doc), n)]
    segs = []
    for d in doc[n].get_drawings():
        for it in d['items']:
            if it[0] == 'l':
                a, b = it[1], it[2]
                if abs(a.y - b.y) < 1.2 and abs(a.x - b.x) > 6:
                    segs.append((min(a.y, b.y), min(a.x, b.x), max(a.x, b.x)))
            elif it[0] == 're':
                r = it[1]
                if r.width > 6:
                    if r.height < 1.6:
                        segs.append((r.y0, r.x0, r.x1))
                    else:
                        segs.append((r.y0, r.x0, r.x1))
                        segs.append((r.y1, r.x0, r.x1))
    # Guiones bajos («YO______», «RUT ____») también son una línea de escritura: se mide carácter por carácter.
    for b in doc[n].get_text('rawdict')['blocks']:
        for l in b.get('lines', []):
            for s in l['spans']:
                corrida = []
                for ch in s['chars'] + [None]:
                    if ch is not None and ch['c'] == '_':
                        corrida.append(ch)
                        continue
                    if len(corrida) >= 3:
                        x0 = corrida[0]['bbox'][0]
                        x1 = corrida[-1]['bbox'][2]
                        # El trazo del «_» queda en la base de la fuente (origin.y) más un poco.
                        ly = corrida[0]['origin'][1] + s['size'] * 0.1
                        segs.append((ly, x0, x1))
                    corrida = []
    _cache[(id(doc), n)] = segs
    return segs


def etiqueta_base(doc, pagina, x, base):
    """Base de la etiqueta que está a la izquierda del campo, en la misma línea de texto (o None)."""
    mejor = None
    for b in doc[pagina].get_text('rawdict')['blocks']:
        for l in b.get('lines', []):
            for s in l['spans']:
                txt = ''.join(ch['c'] for ch in s['chars'])
                if not txt.strip(' _.:'):
                    continue
                sx0, sy0, sx1, sy1 = s['bbox']
                ob = s['origin'][1]
                # Etiqueta: termina antes del campo (o lo contiene, como «YO____»), y su base está cerca de la del campo.
                if abs(ob - base) <= 6 and x - 260 <= sx1 and sx0 <= x + 2:
                    if mejor is None or abs(ob - base) < abs(mejor - base):
                        mejor = ob
    return mejor


def asentar(doc, pagina, x, ancho, y, t):
    """Nueva «y» para un texto en (x, y) de ancho «ancho» y tamaño t, o None si no hay referencia."""
    base = y + ASC * t
    # 1) Al lado de una etiqueta («Nombre:», «RUT ____»): misma base que la etiqueta.
    eb = etiqueta_base(doc, pagina, x, base)
    if eb is not None:
        return round(eb - ASC * t, 1)
    # 2) Sobre una línea (subrayado o borde inferior de la celda): la más cercana a donde va la base.
    w = min(ancho or 120, 220)
    x0, x1 = x + 2, x + max(w * 0.5, 12)
    objetivo = base + HOLGURA
    mejor = None
    for (ly, sx0, sx1) in lineas_h(doc, pagina):
        if sx0 <= x0 and sx1 >= x1 and base - 4 <= ly <= base + 11:
            if mejor is None or abs(ly - objetivo) < abs(mejor - objetivo):
                mejor = ly
    if mejor is None:
        return None
    return round(mejor - HOLGURA - ASC * t, 1)


resumen = []
for archivo in sorted(f for f in os.listdir(DIR_ESQ) if re.match(r'^Rhu-\d+\.json$', f)):
    codigo = archivo[:-5]
    if SOLO and codigo not in SOLO:
        continue
    ruta = os.path.join(DIR_ESQ, archivo)
    esq = json.load(open(ruta, encoding='utf-8'))
    doc = pdf_de(codigo)
    movidos, sin_linea, maxd = 0, [], 0.0
    for sec in esq['secciones']:
        for c in sec['campos']:
            if c['tipo'] in ('texto', 'numero', 'fecha') or (c['tipo'] == 'opcion' and c.get('pdf')):
                lugares = c['pdf'] if isinstance(c.get('pdf'), list) else ([c['pdf']] if c.get('pdf') else [])
                for p in lugares:
                    t = p.get('tamano', 10)
                    ny = asentar(doc, p['pagina'], p['x'], p.get('ancho'), p['y'], t)
                    if ny is None:
                        sin_linea.append(c['clave'])
                    elif abs(ny - p['y']) > 0.6:
                        maxd = max(maxd, abs(ny - p['y']))
                        p['y'] = ny
                        movidos += 1
            elif c['tipo'] == 'lista':
                col = min(c['columnas'], key=lambda k: k['x'])
                t = col.get('tamano', 9)
                nuevas = []
                for y in c['filas']:
                    ny = asentar(doc, c['pagina'], col['x'], col.get('ancho'), y, t)
                    if ny is not None and abs(ny - y) > 0.6:
                        maxd = max(maxd, abs(ny - y))
                        movidos += 1
                        nuevas.append(ny)
                    else:
                        nuevas.append(y)
                c['filas'] = nuevas
    resumen.append((codigo, movidos, round(maxd, 1), sorted(set(sin_linea))))
    if ESCRIBIR and movidos:
        with open(ruta, 'w', encoding='utf-8') as fh:
            json.dump(esq, fh, ensure_ascii=False, indent=2)
            fh.write('\n')

for codigo, movidos, maxd, sin in resumen:
    print(f'{codigo}: {movidos} ajustados (máx {maxd} pt)' + (f' · sin línea debajo: {", ".join(sin)}' if sin else ''))
