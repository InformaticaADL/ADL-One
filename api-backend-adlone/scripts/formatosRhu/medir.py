"""Mide un formulario OI-FoGe-Rhu para escribir su esquema de llenado.

Uso:  python -I scripts/formatosRhu/medir.py Rhu-03 [pagina]

Imprime, por página (numeradas desde 0, como en el esquema), en puntos con el origen ARRIBA a la izquierda:
  · TEXTO  y0-y1  x0-x1  «texto de la línea»          (cada línea de texto del formulario)
  · LINEA  y  x0-x1                                    (líneas horizontales: donde se escribe un valor)
  · CASILLA cx cy  w×h                                 (cuadros chicos: donde va una X)
  · CELDA  x0,y0 - x1,y1                               (rectángulos medianos: celdas de tabla)
Para escribir sobre una línea, la «y» del campo es la de la línea menos ~9 (el texto se asienta encima).
"""
import os
import sys

import pymupdf

DIR_PDF = os.path.join(os.path.dirname(__file__), '..', '..', 'fichas-gestion-calidad', 'pdf')


def archivo_de(codigo):
    pref = f'OI-FoGe-{codigo}'
    for f in sorted(os.listdir(DIR_PDF)):
        if f.lower().endswith('.pdf') and f.startswith(pref) and not f[len(pref):len(pref) + 1].isdigit():
            return os.path.join(DIR_PDF, f)
    return None


def main():
    codigo = sys.argv[1]
    solo = int(sys.argv[2]) if len(sys.argv) > 2 else None
    ruta = archivo_de(codigo)
    if not ruta:
        sys.exit(f'No se encontró el PDF de {codigo}')
    doc = pymupdf.open(ruta)
    print(f'# {os.path.basename(ruta)} · {doc.page_count} página(s)')
    for n, pag in enumerate(doc):
        if solo is not None and n != solo:
            continue
        print(f'\n## PÁGINA {n}  ({pag.rect.width:.0f} x {pag.rect.height:.0f})')
        items = []
        # Líneas de texto
        for b in pag.get_text('dict')['blocks']:
            for l in b.get('lines', []):
                t = ''.join(s['text'] for s in l['spans']).strip()
                if not t:
                    continue
                x0, y0, x1, y1 = l['bbox']
                tam = max((s['size'] for s in l['spans']), default=0)
                items.append((y0, x0, f'TEXTO   y {y0:6.1f}-{y1:6.1f}  x {x0:6.1f}-{x1:6.1f}  t{tam:4.1f}  «{t[:110]}»'))
        # Dibujos: líneas, casillas, celdas
        vistas = set()
        for d in pag.get_drawings():
            for it in d['items']:
                if it[0] == 'l':
                    p1, p2 = it[1], it[2]
                    if abs(p1.y - p2.y) < 1.2 and abs(p1.x - p2.x) > 15:
                        k = ('L', round(p1.y), round(min(p1.x, p2.x)), round(max(p1.x, p2.x)))
                        if k not in vistas:
                            vistas.add(k)
                            items.append((p1.y, min(p1.x, p2.x), f'LINEA   y {p1.y:6.1f}  x {min(p1.x, p2.x):6.1f}-{max(p1.x, p2.x):6.1f}'))
                elif it[0] == 're':
                    r = it[1]
                    w, h = r.width, r.height
                    if h < 1.6 and w > 15:  # línea dibujada como rectángulo delgado
                        k = ('L', round(r.y0), round(r.x0), round(r.x1))
                        if k not in vistas:
                            vistas.add(k)
                            items.append((r.y0, r.x0, f'LINEA   y {r.y0:6.1f}  x {r.x0:6.1f}-{r.x1:6.1f}'))
                    elif 5 <= w <= 22 and 5 <= h <= 22:
                        k = ('C', round(r.x0), round(r.y0))
                        if k not in vistas:
                            vistas.add(k)
                            items.append((r.y0, r.x0, f'CASILLA cx {(r.x0 + r.x1) / 2:6.1f}  cy {(r.y0 + r.y1) / 2:6.1f}  {w:4.1f}x{h:4.1f}'))
                    elif w > 1.6 and h > 1.6:
                        k = ('R', round(r.x0), round(r.y0), round(r.x1), round(r.y1))
                        if k not in vistas:
                            vistas.add(k)
                            items.append((r.y0, r.x0, f'CELDA   {r.x0:6.1f},{r.y0:6.1f} - {r.x1:6.1f},{r.y1:6.1f}'))
        for _, _, linea in sorted(items, key=lambda i: (round(i[0]), i[1])):
            print(linea)


if __name__ == '__main__':
    main()
