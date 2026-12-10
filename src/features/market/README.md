# JSON de Investigación de mercado

Pega el JSON en **Trabajo → Investigación → Importar o exportar JSON** y pulsa **Revisar JSON**.

```json
{
  "module": "investigacion",
  "version": 1,
  "ideas": [
    {
      "name": "Organizador de cables",
      "category": "Hogar",
      "status": "investigando",
      "priority": "alta",
      "audience": "Personas con poco espacio en el escritorio",
      "evidence": {
        "local": {
          "state": "pendiente",
          "notes": "Consultar precios y disponibilidad."
        }
      },
      "references": [],
      "estimatedPrice": null,
      "unitCost": null
    }
  ]
}
```

- Cada lote admite hasta 200 fichas y 1 MB. Si hay muchas fichas, **Exportar fichas** ofrece archivos separados con esos límites.
- Escribe `name` para una ficha nueva. El resto se puede dejar fuera. Los campos de texto son `category`, `description`, `problem`, `audience`, `competitors`, `pricesFound`, `demand`, `license`, `projectId`, `notes` y `discardReason`.
- Los estados son `idea`, `investigando`, `pendiente`, `evaluacion`, `pruebas`, `aprobado`, `comercializacion` y `descartado`. Incluye `discardReason` cuando uses `descartado`.
- Prioridad `alta`, `media` o `baja`. Dificultad `pendiente`, `baja`, `media` o `alta`. Compatibilidad con tus principios `pendiente`, `compatible` o `incompatible`, en el campo `principles`.
- `evidence` admite `internacional`, `nacional` y `local`. Cada una acepta texto en `notes` y un estado en `state` con valor `pendiente`, `estimada` o `comprobada`. Usa `references` para una lista de hasta 12 enlaces HTTP o HTTPS.
- `estimatedPrice` y `unitCost` usan quetzales por pieza. `grams` y `minutes` también son por pieza. Usa `null` para indicar un valor desconocido.
- El importador busca coincidencias por identificador o por nombre y categoría. Por defecto conserva las fichas que ya existen. Si marcas **Actualizar las fichas que ya existen**, los campos omitidos conservan su valor anterior. Puedes incluir el `id` de una ficha exportada si quieres identificarla directamente.
