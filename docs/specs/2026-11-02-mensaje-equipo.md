# Mensaje para el equipo

Cuando una publicación de una marca con `brands.team_share` termina de salir, el bot manda al grupo de siempre un mensaje limpio para reenviar: un pedido de apoyo y los links de cada red. Activo en Freeby, Freeleads y Freepi; SEAL no.

## Reglas

- Un mensaje por publicación. Llave en `notifications_sent`: `team_share`, id del post, 0.
- Espera a que ningún target siga en `pending_approval`, `scheduled` o `publishing`. Un target en `draft`, `paused`, `failed`, `expired` o `needs_review` no lo detiene: sale con los links que haya.
- Solo redes con `permalink`. Sin ninguno no hay mensaje; si un reintento publica después, sale entonces.
- La marca es la del post, no la de la cuenta: un TikTok compartido no cambia de quién es la publicación.
- Va después de los avisos de publicado y antes de anuncios, hitos y comentarios. Usa el mismo envío, límites y reintentos que los demás avisos.
- Texto fijo, 5 versiones; se elige por el id del post, así un reintento no cambia el texto.
- Un link que llega después del envío no genera otro mensaje.

## Activación

La migración registra como avisadas las publicaciones que ya tienen algo publicado: no se generan mensajes del pasado.
