# Espacio en R2: indicador y limpieza a 30 días

R2 regala 10 GB al mes; después cobra ~0.015 USD por GB. Queremos ver cuánto ocupamos y que el espacio no crezca solo.

## Indicador

- Tarjeta arriba en **Marcas**: "X GB de 10 GB gratis", barra y desglose por marca.
- Normal < 8 GB, ámbar 8–10 GB ("te acercas al límite gratis"), rojo > 10 GB con costo estimado al mes.
- Fuente: `media_storage_usage()` suma `size_bytes` del original más `publish_size_bytes` cuando la copia para publicar es otro archivo. Cuenta solo archivos subidos y no archivados. Miniaturas y respaldos no cuentan (pesan poco). Es una aproximación; la cifra exacta está en Cloudflare → R2 → Metrics.

## Limpieza

- `media_assets.purged_at`: el original (y la copia para publicar) ya no está en R2. La miniatura se queda.
- `purgeable_media(p_days, p_limit)` devuelve archivos que:
  - se usaron en al menos un destino `published`, el más reciente publicado hace ≥ `p_days` días;
  - no están en ningún destino en `draft`, `pending_approval`, `scheduled`, `publishing`, `failed` ni `paused` (borradores, programados o reintentables);
  - no están archivados.
  Archivos nunca usados no se tocan.
- Worker, una vez al día: borra de R2 `storage_path` y `publish_path` (si es distinto) y marca `purged_at`. Si falla un borrado, no marca y lo reintenta al día siguiente.
- `assert_post_publishable` rechaza archivos archivados (`media_purged`) con hint "Vuelve a subir el archivo".

## Panel

- Biblioteca del editor y página de medios: los archivados no aparecen para usarse de nuevo. Si una publicación ya los tiene (historial o duplicado), se muestran con su miniatura y la etiqueta "Archivado · ya publicado", y no cuentan como listos.
