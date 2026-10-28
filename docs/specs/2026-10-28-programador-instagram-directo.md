# Conectar Instagram directo (Business Login for Instagram)

Fecha: 2026-10-28 · Estado: aprobado por el usuario

## Objetivo

Conectar una cuenta profesional de Instagram (Empresa o Creador) entrando con Instagram, sin página de Facebook ni Business Manager. Sirve cuando solo se quiere Instagram o cuando el Instagram del cliente no está ligado a una página. Caso real: Freeby, cuya página `freeby.mx` se conectó por Facebook pero sin su Instagram.

## Decisiones

| Tema | Decisión |
|---|---|
| Inicio de sesión | `https://www.instagram.com/oauth/authorize` con `instagram_business_basic` e `instagram_business_content_publish` |
| Tokens | Código → token corto (`POST api.instagram.com/oauth/access_token`; puede venir plano o dentro de `data[0]`) → token largo de ~60 días (`GET graph.instagram.com/access_token?grant_type=ig_exchange_token`) |
| Identidad | `GET graph.instagram.com/v26.0/me?fields=user_id,username,profile_picture_url,account_type`. `user_id` es el id de la cuenta profesional y se lee **como texto**: los ids de 17 dígitos pierden precisión si se leen como número. Es el `external_id` |
| Guardado | La misma tabla `social_accounts` (`network = instagram`) con `meta = { login: 'instagram' }`. `upsertSocialAccount` encuentra la cuenta por marca + red + id, así que conectar por el otro camino actualiza la misma fila y cambia su `meta`: no hay duplicados. No hace falta migración |
| Publicación | El mismo publicador de Instagram con otro cliente de Graph (host `graph.instagram.com`, sin `appsecret_proof`). El worker elige el cliente por `meta.login`. Se conservan la protección contra doble publicación y la recuperación |
| Renovación | Job del worker cada 6 horas: cuentas `login = instagram` activas cuyo token vence en menos de 20 días → `GET graph.instagram.com/refresh_access_token?grant_type=ig_refresh_token`. El token nuevo va a Vault y el viejo se borra por trigger. Si ya venció o Meta lo rechaza (190/102): `needs_reconnect` |
| Configuración | `INSTAGRAM_APP_ID` e `INSTAGRAM_APP_SECRET` en la web (opcionales: sin ellas no aparece el botón). El worker no necesita llaves nuevas (la renovación solo usa el token) |
| Redirección | `${SITE_URL}/api/oauth/instagram/callback`. Si Instagram no acepta `http://localhost`, la prueba local se hace con un túnel `https` y `SITE_URL` apuntando al túnel |
| Seguridad | Igual que Meta: `state` firmado, nonce en cookie `httpOnly` (ruta `/api/oauth/instagram`), sesión del mismo usuario y marca visible por RLS |

## Pantallas

- **Marca.**
  - Botón "Conectar solo Instagram" junto a "Conectar Facebook / Instagram" (y en el estado vacío).
  - Las cuentas de Instagram muestran "vía Instagram" o "vía Facebook".
  - Si falla: "No se pudo conectar con Instagram. Revisa que la cuenta sea profesional y vuelve a intentarlo."
- **Sin pantalla de elegir:** el login es de una sola cuenta y regresa con `?connected=1`.

## Fuera de alcance

- Comentarios.
- Mensajes.
- Métricas.
- Cuentas personales.

## Pruebas

- **Publishers (MSW).**
  - Cliente de Graph con host configurable.
  - URL de autorización.
  - Intercambio de código (respuesta plana y en `data[0]`).
  - Token largo.
  - Renovación.
  - Perfil con `user_id` como texto.
  - Errores.
- **Worker.**
  - El ruteo usa el publicador directo solo con `login = instagram`.
  - La renovación: elige las cuentas, reemplaza el secreto, marca "Reconectar" si venció o Meta rechaza, y otro error no detiene a las demás.
- **Web.** La etiqueta "vía …".
- **Real (con el usuario).**
  1. Configurar el producto Instagram en la app de Meta.
  2. Conectar el Instagram de Freeby.
  3. Comprobar que no se duplica si ya estuviera conectado.
  4. Hacer la prueba de publicación sin publicar (solo el contenedor, como la de 3:4).
  5. Publicar de verdad solo si el usuario lo pide.
