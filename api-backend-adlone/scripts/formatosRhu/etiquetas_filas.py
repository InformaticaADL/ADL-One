"""Propone (y con --escribir, guarda) las etiquetas por fila de las listas de los esquemas Rhu.

- Listas de ponderación (clave con «pond»): toma el texto de las filas de la tabla de la misma sección y página, en orden.
- Planes de entrenamiento (clave «plan_…»): toma del PDF el texto impreso a la izquierda de la primera columna, en la franja de cada fila.

Uso:  python -X utf8 -I scripts/formatosRhu/etiquetas_filas.py [--escribir]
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
    return None


def lineas(pag):
    out = []
    for b in pag.get_text('dict')['blocks']:
        for l in b.get('lines', []):
            t = ''.join(s['text'] for s in l['spans']).strip()
            if t:
                out.append((l['bbox'], t))
    return out


def limpiar(t):
    t = re.sub(r'\s+', ' ', t).strip(' :-–')
    return t[:110]


for archivo in sorted(f for f in os.listdir(DIR_ESQ) if re.match(r'^Rhu-\d+\.json$', f)):
    ruta = os.path.join(DIR_ESQ, archivo)
    esq = json.load(open(ruta, encoding='utf-8'))
    cambio = False
    doc = None
    for sec in esq['secciones']:
        tablas = [c for c in sec['campos'] if c['tipo'] == 'tabla']
        for c in sec['campos']:
            if c['tipo'] != 'lista':
                continue
            n = len(c['filas'])
            etiquetas = None
            if 'pond' in c['clave'] and tablas:
                filas = sorted((f for t in tablas for f in t['filas'] if f['pagina'] == c['pagina']), key=lambda f: f['y'])
                if len(filas) == n:
                    etiquetas = [limpiar(f['texto']) for f in filas]
                else:
                    print(f'!! {archivo} {c["clave"]}: {n} filas en la lista y {len(filas)} en la tabla de esa página; no se etiqueta')
            elif c['clave'].startswith('plan'):
                # Todo el texto de la columna de temas, en orden de lectura, separado por la numeración «1.-», «2 .-»…
                doc = doc or pdf_de(esq['codigo'])
                pag = doc[c['pagina']]
                ls = lineas(pag)
                x_col = min(col['x'] for col in c['columnas'])
                ys = c['filas']
                # El texto del tema empieza ~10 pt sobre la «y» de la fila (que es donde se escribe la fecha).
                region = [(bb, t) for (bb, t) in ls if ys[0] - 16 <= bb[1] < ys[-1] + 70 and bb[2] <= x_col - 2]
                texto = ' '.join(t for (bb, t) in sorted(region, key=lambda z: (round(z[0][1] / 3), z[0][0])))
                texto = re.split(r'\bI{1,3}V?\s*\.\s*-\s*PLAN', texto)[0]  # corta en el título de la sección siguiente
                partes = re.split(r'(?<![\d,.])(\d{1,2})\s*\.\s*-', texto)
                items = []
                for i in range(1, len(partes) - 1, 2):
                    cuerpo = re.sub(r'\s*\d+\s*d[ií]as?\b.*$', '', partes[i + 1])  # quita el tiempo impreso
                    items.append(limpiar(f'{partes[i]}.- {cuerpo}'))
                if len(items) == n:
                    etiquetas = items
                elif not items:
                    # Sin numeración: el texto de cada franja de fila (de 14 pt sobre su «y» hasta la siguiente).
                    etiquetas = []
                    for i, y in enumerate(ys):
                        hasta = ys[i + 1] - 14 if i + 1 < n else y + 18
                        trozos = [t for (bb, t) in sorted(region, key=lambda z: (round(z[0][1] / 3), z[0][0])) if y - 14 <= bb[1] < hasta]
                        etiquetas.append(limpiar(' '.join(trozos)) or f'Ítem {i + 1}')
                if etiquetas is None:
                    print(f'!! {archivo} {c["clave"]}: {n} filas y {len(items)} temas numerados encontrados: {items}')
            if etiquetas:
                print(f'\n{archivo} · {c["clave"]} ({n})')
                for e in etiquetas:
                    print(f'   - {e}')
                if ESCRIBIR:
                    c['etiquetasFilas'] = etiquetas
                    cambio = True
    if ESCRIBIR and cambio:
        with open(ruta, 'w', encoding='utf-8') as fh:
            json.dump(esq, fh, ensure_ascii=False, indent=2)
            fh.write('\n')
