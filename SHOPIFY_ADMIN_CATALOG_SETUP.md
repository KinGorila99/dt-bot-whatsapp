# JARVIS + Shopify Admin catalog

El bot consulta primero Shopify Admin GraphQL para responder productos de SPR con
precio, SKU, variante y existencia. Si la integración administrativa no está
configurada o Shopify la rechaza, conserva el buscador público como respaldo.

Configura estas variables únicamente en Render (no en el frontend ni en el
`CRM_CONTEXT.md`):

```text
SHOPIFY_STORE_DOMAIN=tu-tienda.myshopify.com
SHOPIFY_ADMIN_ACCESS_TOKEN=...
SHOPIFY_ADMIN_API_VERSION=2026-07
SHOPIFY_ADMIN_CATALOG_PAGE_SIZE=50
SHOPIFY_ADMIN_CATALOG_MAX_PAGES=4
```

El token necesita, como mínimo, los permisos `read_products` y `read_inventory`.
No se requiere `write_products` para responder consultas. El endpoint `/api/status`
expone solamente si la conexión está configurada; nunca devuelve el token.

Después de configurar Render, valida `/api/status` y realiza una consulta real de
una pieza conocida. La respuesta del bot debe mostrar el producto, precio, SKU y
la disponibilidad que Shopify devolvió. No se deben editar historiales ni enviar
mensajes de prueba a clientes durante la validación.
