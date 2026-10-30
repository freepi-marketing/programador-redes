# Resultados reales de Meta en los anuncios (Plan B)

Fecha: 2026-10-26 · Estado: aprobado por el usuario (diseño de la planeación, parte B)

## Objetivo

Hoy los anuncios planeados (Plan A) se registran a mano. Con este plan:

1. Cada marca conecta sus cuentas publicitarias de Meta.
2. Cada anuncio planeado se liga con su campaña real en Meta.
3. El worker trae gasto, alcance, impresiones, clics y resultados.
4. El panel los muestra en el anuncio y sumados en la campaña, comparados contra el presupuesto planeado.

## Decisiones

| Tema | Decisión |
|---|---|
| Acceso | Token de usuario de larga duración (~60 días) del mismo "Conectar Facebook / Instagram". Se renueva reconectando. El panel avisa cuando faltan 7 días o menos, y la cuenta pasa a "Reconectar" al vencer o si Meta lo rechaza (código 190) |
| Permiso | `ads_read`: se agrega a `META_SCOPES` y a la configuración de Facebook Login for Business de la app (paso manual en Meta, guiado) |
| Cuentas por marca | Varias: Freeleads usa dos. Tabla `ad_accounts` (`act_…`, nombre, moneda, token en Vault, vencimiento, estado, último error) |
| Conexión | La pantalla "Elige qué conectar" lista también las cuentas publicitarias del usuario (`/me/adaccounts`). Las marcadas se guardan con el token del usuario |
| Ligar | En la ventana del anuncio: "Cuenta publicitaria" (las de su marca) y "Campaña en Meta" (lista en vivo con `/{act}/campaigns`). Se guardan el id y el nombre |
| Sincronización | Job del worker. Un anuncio ligado se actualiza si nunca se sincronizó, si su última sincronización tiene más de 3 horas, o si alguien pidió "Actualizar ahora". Hasta 20 por vuelta. Rango: del inicio del anuncio a hoy o a su fin, con tope de 36 meses (Meta documenta 37 meses de insights). Una lectura vacía no borra lo guardado. Se omiten los anuncios que terminaron hace más de 7 días y ya tienen datos |
| Datos | Diarios (`ad_insights_daily`: gasto, impresiones, alcance diario, clics, clics al enlace, leads, compras, interacciones) y totales del rango (`ad_insights_totals`, que trae el alcance real, porque el alcance no se puede sumar por día). Sin fila = sin dato; fila sin acción = 0 (Meta omite las acciones en cero); gasto, alcance o impresiones ausentes = sin dato |
| Resultado por objetivo | Reconocimiento → alcance · Tráfico → clics al enlace · Interacción → interacciones · Clientes potenciales → leads · Ventas → compras. Costo por resultado = gasto / resultado |
| Presupuesto | Diario: planeado a la fecha = presupuesto × días transcurridos (hasta el fin). Total: el monto total. Se muestran gastado / planeado y el porcentaje |
| Moneda | La de la cuenta publicitaria. Si no es MXN, se avisa que el presupuesto planeado está en MXN |
| Escritura | Solo el servidor (service role) escribe `ad_accounts` y las tablas de resultados. El equipo las lee sin ver el id del secreto |

## Pantallas

- **Marca → "Cuentas publicitarias".**
  - Cada cuenta muestra nombre, `act_…`, moneda, estado ("Conectada", "Vence en N días", "Reconectar") y "Actualizado hace X".
  - "Quitar" pide confirmación y borra la cuenta y su secreto.
  - Las cuentas se conectan con el mismo botón "Conectar Facebook / Instagram".
- **Anuncio → Detalles.** Cuenta publicitaria y Campaña en Meta, que se carga al elegir la cuenta, con "Sin ligar" como opción.
- **Anuncio → Resultados** (solo si está ligado).
  - Tarjetas: Gastado vs. planeado (barra), Resultado del objetivo, Costo por resultado, Alcance, Impresiones y Clics.
  - Barras de gasto por día.
  - "Actualizado hace X" y "Actualizar ahora" (marca la petición; el worker la atiende en su siguiente vuelta y la ventana se refresca).
  - Errores visibles: "Reconecta la cuenta" o el mensaje de Meta.
- **Campaña → Resultados.** Total gastado contra el presupuesto de la campaña, y una fila por anuncio ligado con gasto, resultado y costo por resultado.

## Fuera de alcance

- Crear o editar anuncios en Meta.
- Desglose por anuncio o conjunto de anuncios.
- Atribución personalizada.
- Notificaciones (las hará el plan de Telegram).

## Pruebas

- **Base de datos.**
  - El equipo lee `ad_accounts` pero no el id del secreto, y no puede escribir.
  - Los resultados son de solo lectura.
  - Un anuncio con la cuenta de otra marca se rechaza.
  - Al borrar la cuenta, el anuncio se queda sin cuenta y su secreto se borra.
  - `upsertAdAccount` crea y reconecta sin duplicar.
- **Publishers (MSW).**
  - Listar cuentas y campañas.
  - Insights diarios y totales.
  - Lectura de acciones (lead, compras, interacciones).
- **Worker.**
  - Elige los anuncios a sincronizar.
  - Guarda diarios y totales.
  - Un token vencido o el código 190 marcan la cuenta como "Reconectar".
  - Otro error queda en el anuncio sin detener a los demás.
- **Web.**
  - Resultado por objetivo.
  - Costo por resultado.
  - Presupuesto a la fecha.
  - Moneda.
  - Aviso de vencimiento.
- **Real (con permiso del usuario).** Conectar la cuenta publicitaria de Freeleads, ligar un anuncio a una campaña real y ver los números. Solo lectura: no se toca nada en Meta.
