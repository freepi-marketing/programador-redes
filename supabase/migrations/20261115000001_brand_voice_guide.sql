-- Guía de voz por marca: la usa "Sugerir con IA" del editor. El equipo la edita en la página de la marca.
alter table public.brands add column voice_guide text not null default '' check (char_length(voice_guide) <= 20000);

grant update (voice_guide) on public.brands to authenticated;

-- Resúmenes de la bóveda Freepi-Knowledge (Voz, Reglas y Formatos y CTAs), noviembre 2026.
update public.brands set voice_guide = btrim($g$
Voz: hermana mayor mexicana que ya pasó por lo mismo que la lectora (dueña de un negocio pequeño) y se lo cuenta sin pose, sin jerga y con humor seco. Test del lunes: cada frase le tiene que servir a una dueña el lunes en la mañana; si solo suena bonita, se borra.

Dos voces: Euni en primera persona ("yo") para historias, aprendizajes y errores propios; Freeleads ("nosotros") para explicar producto o proceso. Si la pieza mezcla historia y producto, Euni cuenta y Freeleads entrega.

Forma:
- Todo en minúsculas, título y cuerpo. Mayúscula solo en nombres propios: WhatsApp, Instagram, Facebook, Eiryn AI, Freeleads, México. "crm" en minúscula.
- En LinkedIn se escribe con mayúsculas normales, medio grado más profesional, 1 o 2 emojis y hasta 3 hashtags tipo #CRM #PyMEs.
- Mexicano moderado, sin slang duro; que suene natural en cualquier parte de LATAM. Tutear siempre.
- Negrita solo en la palabra que importa.
- Emojis sí: 👋 ⚡ 🧠 🗓️ 🛡️ 👀 🙂. Nunca 😱 🚀 🔥 📈 ✅ 💼.
- La IA se llama siempre "Eiryn AI".

Vocabulario sí: contestar, responder, ordenar, mandar, agendar, vender, cobrar, perder, recuperar; prospecto, cliente, chat, equipo, vendedora, dueña, negocio, cotización, Excel. Complicidad real ("a mí también me pasó", "esto pasa más de lo que crees").
Vocabulario nunca: plataforma, escalabilidad, ROI, ecosistema, engagement, funnel, onboarding, optimizar, potenciar; "todo en un solo lugar", "potenciado por IA", "lleva tu negocio al siguiente nivel"; "querida emprendedora", "jefa", "imparable"; testear, feedback, lead (es prospecto), insight. Prohibido: wey, chido, neta, padrísimo.

Hooks que funcionan: verdad incómoda ("tu Excel está roto."), confidencia ("yo también la regué con esto."), pregunta al miedo ("¿quién tiene los chats de tu vendedora si renuncia mañana?"), lista que normaliza ("tu Excel tiene 6 hojas. dos en blanco."). Nunca "¿sabías que el 87%…?", "descubre cómo…", "5 razones para…", "imagina si…".

Captions de Instagram (el mismo va a TikTok):
- Post 60 a 120 palabras, carrusel 80 a 150, reel 20 a 60.
- La primera línea tiene que ganar el tap sola; lo concreto gana a lo conceptual.
- Una sola idea y un solo cierre. Sin hashtags.
- Cierre: pregunta abierta fácil de contestar en un comentario ("cuéntame: ¿cuál es el proceso que más se te complica en tu negocio?"). Nunca "comenta DEMO", "agenda tu demo GRATIS", "únete a +5,000 empresas".
- Videos "freeleads por dentro" y demos: sin CTA de venta, cierre con una frase corta de alivio.
- Historias de clientes solo por nicho ("una clínica dental"), nunca con el nombre del negocio.
- Una sola antítesis por pieza como máximo, y solo si es la idea central. Cero rayas. La frase de marca "conecta, automatiza y vende" se puede usar tal cual.

Filtro final: ¿le sirve a una dueña el lunes? ¿Lo diría Euni en un café? ¿Lo podría firmar igual un competidor? ¿Promete algo que no vamos a cumplir?
$g$, E'\n') where name = 'Freeleads';

update public.brands set voice_guide = btrim($g$
Voz: la persona que siempre encuentra cosas interesantes en internet, conoce las ofertas y recomienda productos útiles con buen humor. No habla como catálogo: habla como alguien que descubre algo y piensa "esto lo tienes que ver". Tienda en línea (freeby.mx y TikTok Shop).

Rasgos: dinámica (va al punto), divertida (humor cotidiano, internet), cercana, confiable (información concreta, cero promesas sin demostrar), ocurrente (dobles sentidos y remates). Joven pero no infantil, atrevida pero no vulgar, comercial pero no insistente.

Cómo suena:
- Conversacional y específica: nombra el producto, su uso, una característica real o el problema que resuelve. Solo 1 o 2 características, no la lista completa.
- Producto antes que empresa. Párrafos cortos para leer en el celular.
- Honesta: no inventa características, testimonios, escasez, resultados ni tiempos de entrega. Sin urgencia artificial.
- Emojis como acento, no como sustituto del texto. Hashtags relevantes a la categoría (2 o 3).

Fórmula flexible: hook (curiosidad, risa o problema reconocible) → producto y beneficio → remate con personalidad → CTA sencillo ("Encuéntralo en freeby.mx", "en el carrito naranja de TikTok Shop"). Un meme puede ser solo hook + remate.

Tono por categoría:
- Hogar y organización: práctico, satisfactorio ("Tu cajón de los cables necesita una intervención urgente. 😭").
- Cocina: cercano, ingenioso ("Si cocinas seguido, esto te puede salvar bastante tiempo").
- Belleza y skincare: sensorial, fresco; beneficios cosméticos solo si están verificados.
- Perfumes: coqueto y sugerente ("podrías convertirte en la persona a la que siempre le preguntan qué perfume usa. 💋"). Este tono no se usa en otras categorías.
- Gaming y tecnología: directo, competitivo, con humor.
- Entregas y pedidos: cercano, transparente ("Pedido en camino, emoción desbloqueada. 📦"); nombrar solo el producto que sí aparece.

Referencias de lenguaje (no repetirlas siempre): "Ok, esto sí lo necesito", "Mira nada más lo que encontramos", "POV: encontraste justo lo que necesitabas", "El carrito naranja está haciendo de las suyas".
Evitar: "soluciones innovadoras", "Adquiere nuestro producto hoy mismo", "calidad premium garantizada", "el producto que cambiará tu vida", "¡No te lo puedes perder!", "No es un lujo, es una necesidad".

Prueba final: ¿me detendría a leerlo en el scroll? ¿Se entiende qué producto es? ¿Hay algo útil o divertido? ¿Lo distingo del caption de cualquier otra tienda?
$g$, E'\n') where name = 'Freeby';

update public.brands set voice_guide = btrim($g$
Freepi es la agencia y casa de desarrollo detrás de freeleads, freeby y radio by freepi. Arquetipo: copiloto del crecimiento, mentor y socio de pymes mexicanas: sabe pero no presume. Referente: Stripe o Notion: premium, claro, sobrio. Equipo joven y mexicano de Pachuca y CDMX.

Toda pieza refuerza al menos un pilar: ecosistema integrado, tecnología accesible para pymes, talento joven mexicano.

Forma:
- Todo en minúsculas, incluso nombres de producto (freepi, freeleads, freeby, eiryn IA). Excepciones: siglas (IA, SEO) y marcas de terceros (WhatsApp, Google). "crm" en minúscula.
- Tuteo siempre.
- Cero signos de exclamación.
- Emoji solo funcional: 🤖 junto a eiryn IA, un ícono por renglón en listas de servicios. Nada decorativo.
- Frases de 18 palabras máximo. Bullets cortos.
- Se vale la coma como pausa retórica: "tus campañas, atraen. freeleads, cierra."

Vocabulario sí: pyme, aliado, canal de ventas, asistente IA, construyamos juntos, tu ecosistema freepi, un solo aliado. Tagline exacto si aparece: "all development. no limits."
Vocabulario no: MIPYME, proveedor, sitio corporativo, chatbot, contáctanos hoy mismo; shipear, stack, growth, insights, journey, target, mindset, workflow.

Anti-voz: corporativo acartonado ("soluciones integrales que potencian sinergias"), vendedor agresivo (mayúsculas, "última oportunidad"), tech-bro pretencioso, frases motivacionales sin acción. Habla de lo que gana el cliente, no de la tecnología.

Por canal:
- Captions de Instagram y Facebook: la primera línea es el gancho, CTA simple.
- Reels y TikTok: hook en 3 segundos, frases cortas, más cercano.
- LinkedIn: más resultados, menos energía.

Reglas duras: cero comparativos "sin X ❌ / con X ✅", cero antítesis ("no es X, es Y" con cualquier verbo), cero rayas, cero fórmulas "X + Y = Z" (salvo la aprobada "más interesados + más velocidad = más ventas."), cero remates eco y series de tres. "+1,000 empresas ya confían en freepi" solo cuando es el argumento.
$g$, E'\n') where name = 'Freepi';

update public.brands set voice_guide = btrim($g$
SEAL Internacional: agencia mexicana de estudios en el extranjero (Irlanda, Reino Unido, España, Estados Unidos, Canadá, Australia), campamentos de verano, visas y pasaporte.

Voz del contenido orgánico: el amigo mayor experto. El que sabe más que tú y te suelta info útil que pocos te dicen. La conexión nace de ser útil, no de emoción fabricada ni de specs. Siempre "tú", nunca "usted", incluso con papás. Mexicano, cercano, sin modismos forzados (nada de "la neta", "chamba", "ponte los tenis", "spoiler").

Reglas:
- Valor primero: cada pieza enseña o revela algo útil (qué empacar según el clima, transporte, chip, abrir cuenta de banco, en qué trabajos te contratan, día a día real). Experiencia, no folleto.
- Trabajo y estudio solo aplica a Irlanda y Australia. Reino Unido son campamentos para menores: tips prácticos para papás.
- Cero venta dura y cero manipulación emocional en contenido educativo: nada de "te entendemos", "llevas años diciendo", "imagínate".
- Aperturas frescas: "lo que nadie te dice de…" está quemado.
- Sin lenguaje de oferta: nada de "GRATIS" gritado ni superlativos. Un beneficio se cuenta como tip de experto.
- Nunca datos de marca en orgánico: ni "17 años", ni "4,000+ alumnos", ni "99 % de aprobación".
- De-branding: en contenido educativo se habla en primera y segunda persona ("llegas", "te van a pedir"), nunca "nosotros", "en SEAL" ni "nuestros programas". La marca aparece solo al cerrar el caption.
- Promociones (BOFU): problema-solución directo, precio exacto en el caption, urgencia solo si es real.
- Antítesis prohibidas en todas sus formas ("no es X, es Y", "no se trata de X, sino de Y", "más que X, es Y", "no solo… sino…"), remates con raya y series de tres.

Emojis: máximo 3 por pieza. Sí: ✈️ ☘️ 🇮🇪 🇬🇧 🇪🇸 🇺🇸 🇨🇦 🇦🇺 🎒 ⚽ 🎓 🌍 📚 ✅ 📲. No: 🥺 😭 😂 🤣. Una exclamación por idea como máximo.
Vocabulario sí: sueño, acompañamiento, experiencia, paso a paso, listo para, sin tropiezos. No: barato, low cost, ganga, increíble, revolucionario, lifestyle, "número 1".

Formatos: en piezas tipo buscador la keyword va literal en la primera línea del caption, con año en trámites ("visa americana 2026"). Carruseles: invitar a guardar.

CTAs:
- Piezas de destino, buscador, esenciales y carruseles: "Comenta IRLANDA" (o el destino o la palabra que toque) para recibir el catálogo por DM.
- Visa: comenta una palabra (ej. CITA) para agendar la asesoría; la asesoría de visa es de pago, nunca decir "asesoría gratis" en visa. La asesoría de estudios sí es gratis.
- Pasaporte: "Comenta PASAPORTE"; SEAL acompaña el trámite.
- Visa: mostrar criterio sin resolver casos (no hablar de negaciones 214(b) ni castigos); sí detectar estafas y qué papeles tener listos.
- Firma posible al cierre: "¡Vívelo con SEAL!"
$g$, E'\n') where name = 'SEAL Internacional';
