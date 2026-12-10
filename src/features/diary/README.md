# JSON del Diario de Costo3D

Este formato sirve para pegar varias entradas en **Diario → Importar entradas desde JSON**.

```json
{
  "module": "diario",
  "version": 1,
  "entries": [
    {
      "date": "2026-12-05",
      "title": "Revisar los costos antes de cotizar",
      "category": "decision",
      "description": "Revisar el material, el tiempo de impresión y el acabado.",
      "tags": ["costos", "cotización"],
      "links": []
    }
  ]
}
```

- `date` usa el formato `AAAA-MM-DD`. `title`, `category` y `description` son obligatorios.
- Categorías disponibles en el JSON: `decision`, `idea`, `estrategia`, `aprendizaje`, `politica`, `clientes`, `incidencia`, `avance`, `reunion`, `meta`, `investigacion`, `pendiente`.
- `tags` y `links` son opcionales. Se admiten hasta 12 etiquetas y 8 enlaces HTTP o HTTPS por entrada.
- `id` es opcional. Al importar un texto nuevo, el Diario asigna un identificador basado en su contenido. Al reimportar, conserva las entradas que ya tienen ese identificador.
- El Diario valida el lote completo antes de mostrar la vista previa. Cada lote admite hasta 1 MB de JSON. Divide un archivo grande en varios lotes usando el mismo formato.

Usa **Exportar diario** para descargar las entradas de tu cuenta.
