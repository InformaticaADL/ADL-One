# Esquemas de llenado de los formularios OI-FoGe-Rhu

Cada formulario de Contrataciones que se llena campo por campo tiene aquí un `Rhu-XX.json`. El esquema sirve para dos cosas:

- **La pantalla** (izquierda): `GET /api/contrataciones/formatos` entrega los esquemas sin coordenadas y `ProcesoContratacion.tsx` (`FormEsquema`) dibuja los campos.
- **El documento** (derecha): `contrataciones.pdf.js` (`llenarConEsquema`) pone el PDF original de fondo y escribe cada valor en su lugar.

Rhu-43, Rhu-02, Rhu-14 y Rhu-01 tienen llenado propio en `contrataciones.pdf.js` y no usan esquema.

## Coordenadas

Puntos PDF, origen **arriba a la izquierda**, hoja carta 612 × 792. Páginas numeradas **desde 0**.
Para medir: `python -I scripts/formatosRhu/medir.py Rhu-XX` (con `PYTHONIOENCODING=utf-8`). Para probar:
`node scripts/formatosRhu/probar.mjs Rhu-XX` (y `--opcion=ultima`) deja PNG de cada página en `scripts/formatosRhu/salida/`.

- **Texto** (`texto`, `numero`, `fecha`, `area`, y `opcion` escrita): `x`, `y` = esquina **superior izquierda** del texto. Con Helvetica,
  la base de las letras queda en `y + 0,718 × tamaño`. Reglas de altura:
  - Sobre una línea de escritura (raya o guiones bajos) en `yL`: `y = yL − 1,5 − 0,718 × tamaño` (ej. línea en 300, tamaño 10 → `y: 291,3`).
  - Al lado de una etiqueta («Nombre:», «Fecha:»): la base del texto igual a la base de la etiqueta.
  - Dentro de una celda sin raya: centrado, `y = centroCelda − 0,37 × tamaño`.
  - `python -X utf8 -I scripts/formatosRhu/asentar.py Rhu-XX` propone el ajuste automático (con `--escribir`, lo guarda); después se revisa a ojo.
- **Lo que queda en blanco** sale anulado con «-». Los espacios que nunca se llenan (filas de subtítulo) van en `"guiones": [{ pagina, x, y }]` (centro).
- **Casillas** (`opcion` con `pdf` en cada opción, `marca`, columnas de `tabla`): `x`, `y` = **centro** de la casilla o de la celda.
- **Firma**: `x` = centro horizontal de la línea de firma, `y` = la línea (la base de la firma), `ancho`/`alto` = tamaño máximo.

`pdf` puede ser un lugar o una **lista de lugares** (el mismo valor o la misma firma se dibuja en cada uno).

## Formato

```json
{
  "codigo": "Rhu-03",
  "titulo": "Inducción al Personal",
  "nota": "texto opcional arriba del formulario",
  "secciones": [
    { "titulo": "Antecedentes", "nota": "opcional", "campos": [ ...campos ] }
  ]
}
```

Campos (todos llevan `clave` única en el formulario y `etiqueta`; opcionales `requerido`, `confidencial`, `prellenar`, `max`):

| tipo | uso | pdf |
|---|---|---|
| `texto` / `numero` | una línea | `{ pagina, x, y, ancho, tamano? }` (alto 1 línea; si no cabe, «…») |
| `fecha` | fecha (se imprime dd-mm-aaaa) | igual que texto |
| `area` | varias líneas | `{ pagina, x, y, ancho, alto, tamano? }` |
| `opcion` | una entre varias | `opciones: [{ valor, texto, pdf: { pagina, x, y } }]` → X en la casilla de la elegida. O `pdf` en el campo → escribe el `texto` de la elegida |
| `marca` | casilla suelta (sí/no) | `{ pagina, x, y }` (centro) |
| `firma` | firma (dibujada, registrada o con el celular) | `{ pagina, x, y, ancho, alto }`; `nombreDe`: clave del nombre de quien firma |
| `tabla` | ítems con la misma escala (C/NC/NA, 1-5, Sí/No) | ver abajo |
| `lista` | filas que se repiten (asistentes, cursos) | ver abajo |

**tabla**: `opciones: [{ valor, texto, x }]` (x = centro de cada columna) y `filas: [{ clave, texto, pagina, y }]` (y = centro de la fila) → X en la columna elegida.
Si la columna es una sola donde se escribe el valor («C / NC / NA»), usar `"valorEn": { "x": centro, "tamano": 9 }` y las opciones sin `x`
(se escribe `marca` u otro `valor`). `"obs": { "x", "ancho", "tamano" }` agrega una observación por fila. Se guarda como
`datos[clave] = { fila: valor }` y `datos[clave + "_obs"] = { fila: texto }`.

**lista**: `{ "clave", "tipo": "lista", "pagina", "filas": [y1, y2, …], "columnas": [{ "clave", "etiqueta", "x", "ancho", "tamano?", "tipo?": "fecha" }] }`
(`y` = arriba del texto de cada fila). Se guarda como `datos[clave] = [{ col: valor }, …]`.

**prellenar**: `nombre` (candidato), `rut`, `cargo`, `hoy`, `usuario` (quien llena), `fecha_ingreso` (del Rhu-14),
`titulo` (título académico del Rhu-02), `area` («Medio Ambiente» en los cargos de esa unidad).

Además, sin marcar nada, algunos campos se copian del último formulario del proceso que ya los tenga (`HEREDABLES` en
`ProcesoContratacion.tsx`): `fecha_dnc` y `detalle_dnc` de cualquier paso; `relator`, `lugar`, `cliente`,
`codigo_procedimiento`, `hora_inicio`, `hora_termino` y `fecha_capacitacion` solo del mismo paso y ronda.

**confidencial: true** para datos personales sensibles (RUT, domicilio, teléfono, fecha de nacimiento, sueldo, cuenta, previsión): se guardan cifrados.

**Decisiones del flujo** (no cambiar sus claves): el Rhu-06 decide con `"clave": "aprueba"` (opciones `SI` / `NO`), el Rhu-35 del monitoreo con
`"clave": "cumple"` (`SI` / `NO`). Si el esquema no las trae, la pantalla las pide aparte.

**requerido**: solo lo indispensable para dar el formulario por completo (normalmente el nombre y la fecha principal).
