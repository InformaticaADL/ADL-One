"""
Prepara un PDF para verlo en ADL One como documento protegido (solo ver: sin descargar, guardar ni imprimir).

El PDF no se publica: cada página se convierte en una imagen y el visor de ADL One las pinta sobre un lienzo con
una marca de agua con el nombre de quien mira. Las imágenes quedan en
<UPLOAD_PATH del .env, o uploads>/documentos-protegidos/<id>/ junto a meta.json, fuera de git (uploads/ está ignorado).

Uso (necesita PyMuPDF: pip install pymupdf):
    python scripts/preparar_documento_protegido.py "ruta/al/documento.pdf" "Título que se ve en ADL One" [id]

El id (opcional) es el nombre de la carpeta: minúsculas, números y guiones. Si no se da, sale del título.
Volver a ejecutarlo con el mismo id reemplaza el documento.
"""
import json
import os
import re
import shutil
import sys
import unicodedata
from datetime import datetime

try:
    import pymupdf as fitz  # PyMuPDF reciente
except ImportError:
    import fitz  # PyMuPDF anterior

ANCHO_PX = 1600      # ancho de cada página: nítida en pantalla completa, sin llegar a calidad de impresión
CALIDAD_JPG = 82


def slug(texto):
    t = unicodedata.normalize('NFD', texto).encode('ascii', 'ignore').decode().lower()
    return re.sub(r'[^a-z0-9]+', '-', t).strip('-')[:60] or 'documento'


def carpeta_uploads():
    """La misma carpeta que usa el servidor: UPLOAD_PATH del entorno o del .env del backend; si no, uploads/."""
    raiz = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    valor = os.environ.get('UPLOAD_PATH')
    env = os.path.join(raiz, '.env')
    if not valor and os.path.exists(env):
        with open(env, encoding='utf-8') as f:
            for linea in f:
                m = re.match(r'\s*UPLOAD_PATH\s*=\s*(.*)', linea)
                if m:
                    valor = m.group(1).strip().strip('"').strip("'")
    return valor or os.path.join(raiz, 'uploads')


def main():
    if len(sys.argv) < 3:
        print(__doc__)
        sys.exit(1)
    origen, titulo = sys.argv[1], sys.argv[2].strip()
    ident = slug(sys.argv[3]) if len(sys.argv) > 3 else slug(titulo)
    base = carpeta_uploads()
    destino = os.path.join(base, 'documentos-protegidos', ident)

    doc = fitz.open(origen)
    temporal = destino + '.tmp'
    shutil.rmtree(temporal, ignore_errors=True)
    os.makedirs(temporal)
    for i, pagina in enumerate(doc, start=1):
        escala = ANCHO_PX / pagina.rect.width
        pix = pagina.get_pixmap(matrix=fitz.Matrix(escala, escala), alpha=False)
        pix.save(os.path.join(temporal, f'pagina-{i:03d}.jpg'), jpg_quality=CALIDAD_JPG)
    primera = doc[0].rect
    meta = {
        'id': ident,
        'titulo': titulo,
        'paginas': doc.page_count,
        'ancho': ANCHO_PX,
        'alto': round(ANCHO_PX * primera.height / primera.width),
        'publicado': datetime.now().isoformat(timespec='seconds'),
    }
    with open(os.path.join(temporal, 'meta.json'), 'w', encoding='utf-8') as f:
        json.dump(meta, f, ensure_ascii=False, indent=2)
    shutil.rmtree(destino, ignore_errors=True)
    os.replace(temporal, destino)
    print(f'Listo: {titulo} ({doc.page_count} páginas) en {destino}')


if __name__ == '__main__':
    main()
