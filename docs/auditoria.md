# Auditoría antes de publicar — Generador de Exámenes DAW

**Fecha:** 07/12/2026 · **Alcance:** repositorio completo (sin `node_modules` ni `.git`) más el cambio de hoy: bloques de código en las preguntas (`server.js`, `public/index.html`, `data/prog/u5.txt`).
**Destino:** Vercel (`vercel.json` enruta todo a `server.js`). El repositorio es `github.com/BryGomezDev/ExamGeneratorDAW`.

En cada hallazgo se indica si está **(comprobado)**, es decir, visto en el código o en una petición real, con archivo y línea, o si es **(interpretación)**, es decir, mi lectura del riesgo.

**Cómo se ha hecho y qué límites tiene.** He leído todos los archivos de texto del repo, he ejecutado `npm audit` sobre `package-lock.json` y he hecho peticiones puntuales a producción. No he podido ejecutar `git` (no puedo revisar el historial de commits) ni abrir el sitio en un navegador a 375, 768 y 1440 px. Esta skill está pensada para webs estáticas y tu app tiene servidor Express, así que he añadido la revisión de dependencias y de la API.

---

## Lo primero que debes saber

1. **El cambio ya está publicado.** La API de producción ya devuelve las preguntas 7 y 8 de `prog/u5` con el bloque de código (**comprobado**: petición a `/api/questions/prog/u5.txt`). Es decir, el `git push` desplegó solo y esta auditoría llega después. Nada de lo que sigue es crítico, pero conviene arreglarlo ahora.
2. **El repositorio de GitHub es público** (**comprobado**: la página del repo se abre sin iniciar sesión). Todo lo que está en git lo puede leer cualquiera, no solo lo que sirve la web. Ver M3.

---

## Resumen ejecutivo

**No hay hallazgos críticos ni altos.** Hay tres de severidad media y seis bajos.

| ID | Severidad | Hallazgo | Ubicación |
|---|---|---|---|
| M1 | Medio | Dependencias con vulnerabilidades conocidas (`npm audit`: 1 crítica, 1 alta, 1 moderada). El alcance real es menor de lo que dice la etiqueta | `package-lock.json`, `server.js:10` |
| M2 | Medio | El bloque de código no tiene estilo en la pantalla de repaso: en móvil se sale de la tarjeta | `public/index.html:222` vs `:407` y `:1284` |
| M3 | Medio | Repo público con `data/` completo (preguntas con respuestas y resúmenes), `CLAUDE.md`, planes y scripts | git (índice), GitHub |
| B1 | Bajo | Un ``` sin cerrar descarta la pregunta en silencio | `server.js:28-38` y `:48` |
| B2 | Bajo | Tres sitios insertan datos propios en HTML sin `esc()` | `index.html:879`, `:1394-1413`, `summaries.html:504` |
| B3 | Bajo | Las fuentes se piden a Google Fonts en cada visita | `style.css:1` |
| B4 | Bajo | Sin cabeceras de seguridad y con `express.json()` sin uso | `server.js:5`, `:10` |
| B5 | Bajo | En móvil, la pregunta 7 del examen obliga a hacer scroll horizontal dentro del bloque | `index.html:222-234` |
| B6 | Bajo | `verify_u5.js` suelto en la raíz y subido a git; `playwright` entre las dependencias de desarrollo | `verify_u5.js`, `package.json` |
| E1–E3 | Bajo | Hallazgos de la auditoría anterior (24/10). No los he vuelto a revisar | ver al final |

---

## 1. Seguridad

**XSS** (*cross-site scripting*): ocurre cuando un texto se inserta en la página como HTML y el navegador ejecuta el código que venía dentro. Se evita con `esc()`, que sustituye `<`, `>`, `&` y comillas, o con `textContent`.

### Lo del cambio de hoy: seguro

- **(comprobado)** `renderQuestionText()` (`index.html:783-792`) separa el texto en trozos con una expresión regular. El trozo de código pasa por `esc()` antes de ir dentro de `<pre><code>`, y el resto del texto también pasa por `esc()`:

```js
const parts = String(s).split(/(```[\s\S]*?```)/);
return parts.map(part => {
  if (part.startsWith('```')) {
    const code = part.replace(/^```\w*\n?/, '').replace(/\n?```$/, '');
    return '<pre><code>' + esc(code) + '</code></pre>';   // código escapado
  }
  return esc(part).replace(/\n/g, '<br>');                // texto escapado
}).join('');
```

- **(comprobado)** Se usa en dos sitios: el examen (`index.html:1094`) y el repaso (`index.html:1284`). En ambos solo recibe `q.question`, y las opciones y la explicación siguen escapadas con `esc()` (`index.html:1107`, `:1177-1179`, `:1297`).
- **(comprobado)** Rutas de la API: `subject` se valida con `^[a-z0-9]+$` y el fichero con `^(u\d+|ps)\.txt$` (`server.js:245`, `:259`, `:275`, `:302`), así que no hay recorrido de directorios. El parámetro `?subject=&unit=` de la URL (`index.html:1446-1457`) solo se usa para buscar en la lista del servidor y para formar un nombre de fichero que el servidor vuelve a validar.
- **(comprobado)** No hay secretos: barrido de `api key`, `secret`, `token`, claves privadas, prefijos `AKIA`/`ghp_`/`sk-`, correos y DNI en `server.js`, `public/`, `data/`, `scripts/` y configuración. Lo que aparece son ejemplos didácticos, como `emaildeprueba@prueba.com` en `data/lm/u3.resumen.json:81` o `password` en código JDBC de ejemplo. `.claude/settings.local.json` contiene solo reglas de permisos (164 reglas `allow`), sin claves, y **no está en git** (el índice no lo contiene).

### M1 — Dependencias con vulnerabilidades (Medio)

**(comprobado)** `npm audit --omit=dev` sobre tu `package-lock.json` (Express 4.22.1) da tres avisos en dependencias de Express:

| Paquete | Etiqueta de npm | Qué dice el aviso |
|---|---|---|
| `body-parser` ≤ 1.20.8 | alta | DoS (denegación de servicio) por bytes sobrantes tras un cuerpo comprimido, GHSA-27r3-jxmh-p828 |
| `proxy-addr` < 2.0.8 | crítica | Suplantación de IP con subredes IPv4 mapeadas a IPv6, GHSA-jqcg-44mw-7w3h |
| `qs` ≤ 6.16.0 | moderada | Varios DoS al procesar claves o arrays, p. ej. GHSA-4mjr-xmp4-gh2g |

**Alcance real (interpretación):**
- `proxy-addr` solo importa si usas `req.ip` o `trust proxy`. **(comprobado)** `server.js` no usa ninguna de las dos cosas, así que esta no es alcanzable.
- `body-parser` entra por `app.use(express.json())` (`server.js:10`). **(comprobado)** Ninguna ruta lee `req.body`, así que esa línea no sirve para nada y es la que abre la puerta. Quitarla elimina la exposición.
- `qs` lo usa Express para interpretar la cadena de consulta de cualquier petición. Es una DoS moderada, y en Vercel el efecto se limita a esa función.
- Por eso lo clasifico como Medio y no como Crítico: las etiquetas de npm no tienen en cuenta qué partes usa tu app. Aun así, `npm audit fix` es barato.

### M3 — Repo público (Medio, decisión tuya)

**(comprobado)** El índice de git contiene, además del código: `data/` entero (todas las preguntas con su respuesta correcta y todos los resúmenes de las cinco asignaturas), `CLAUDE.md`, `README.md`, `docs/superpowers/` (plan y especificación del proyecto), `docs/auditoria.*`, `scripts/` y `verify_u5.js`. No contiene `.claude/settings.local.json`, `.superpowers/`, las capturas `.png`, `docs/stitch/` ni `extract_pdfs.py` (el `.gitignore` los excluye, y lo he cruzado con el índice).

**(interpretación)** No hay datos personales ni secretos, así que no es un riesgo de seguridad como tal. Lo que tienes que decidir es si quieres que el banco de preguntas y los resúmenes, que parten del material de UNIVERSAE, sean públicos. Si no, hacer el repo privado es la medida más simple y Vercel puede seguir desplegando desde él.

**No puedo confirmar esto:** si en el historial de commits hubo alguna vez un secreto o un archivo que ya no está. No tengo `git` disponible. Si quieres comprobarlo, `git log --all --stat` o una herramienta como gitleaks lo mostrarían.

### B2 — Interpolaciones sin escapar de datos propios (Bajo)

**(comprobado)** Tres sitios insertan texto en HTML sin `esc()`:
- `index.html:1394-1413`: el historial lee de `localStorage` y pinta `entry.modeLabel`, `entry.unit` y `entry.subject` (este, vía `subjectName`).
- `index.html:879` y `:776`: `subjectName()` devuelve el nombre de la carpeta de `data/` en mayúsculas si no está en el diccionario.
- `summaries.html:504`: `d.subject.toUpperCase()` viene del JSON del resumen.

**(interpretación)** Para explotarlo, alguien tendría que manipular su propio `localStorage` (solo afecta a su navegador) o subir al repo una carpeta o un JSON con HTML dentro. No hay ningún camino para que un visitante afecte a otro. Aun así, envolverlo en `esc()` cuesta una palabra por sitio. `summaries.html:449-453` ya lo hace bien para las mismas funciones.

### B3 — Google Fonts (Bajo)

**(comprobado)** `style.css:1` importa las fuentes desde `fonts.googleapis.com`. **(interpretación)** Cada visita envía la IP del estudiante a Google y bloquea el pintado hasta que responde. Alojar las fuentes en `public/` evitaría ambas cosas.

### B4 — Cabeceras y `express.json()` (Bajo)

**(comprobado)** `server.js` no usa `helmet` ni cabeceras de seguridad propias (`grep` sin resultados) y Express envía `X-Powered-By`. **No puedo confirmar esto:** qué cabeceras añade Vercel por su cuenta. Con una app de solo lectura y sin cookies, el impacto es pequeño.

### Qué se publica sin hacer falta

- **(comprobado)** Lo que sirve el servidor es solo `public/` (`server.js:9`) más las rutas `/api/...`. `CLAUDE.md`, `docs/`, `scripts/`, `.git` y el código fuente no se sirven por HTTP.
- **(comprobado)** `vercel.json` usa `builds` con `@vercel/node` y una ruta que lo envía todo a `server.js`; no hay ningún otro punto de entrada estático.
- Intenté pedir a producción `/CLAUDE.md`, `/.git/config`, `/server.js` y `/data/prog/u5.txt`. La herramienta devolvió un error genérico en las cuatro, sin el código HTTP. **No puedo confirmar esto** como prueba en vivo; la conclusión sale del código de arriba.
- Lo que sí se publica a propósito por la API: `/api/questions/...` incluye el índice de la respuesta correcta de cada pregunta. **(interpretación)** Es coherente con una herramienta de estudio que corrige en el navegador.

---

## 2. Diseño responsive

**Breakpoint**: una regla `@media (max-width: …)` que cambia el diseño a partir de cierto ancho.

- **(comprobado)** Hay un solo breakpoint por página: 600 px en `index.html:524` y 640 px en `summaries.html:331`. No hay ninguno específico a 768 px, y el diseño de tablet usa el de escritorio con contenedores centrados (`max-width` de 700 a 1180 px, `index.html:73`, `:173`, `:321`).
- **(comprobado)** No hay anchos fijos en píxeles que no quepan en 375 px: el barrido solo encuentra `max-width`. Las tablas y bloques de código del visor tienen su propio `overflow-x: auto` (`summaries.html:253`, `:255`).
- **(interpretación)** A 375, 768 y 1440 px no veo desbordes en el resto de las pantallas. No lo he probado en un navegador; las capturas de `docs/qa/` son de pruebas anteriores.

### M2 — El bloque de código en el repaso (Medio)

**(comprobado)** La regla de estilo del bloque está escrita solo para el examen:

```css
/* index.html:222 */
.question-text pre { font-family: var(--font-mono); background: ...; overflow-x: auto; ... }

/* index.html:407 — el repaso usa otra clase y no tiene regla para <pre> */
.review-q-text { font-size: 1rem; font-weight: 500; line-height: 1.6; margin-bottom: 16px; }
```

Pero el repaso pinta el mismo bloque dentro de `.review-q-text` (`index.html:1284`). Ahí el `<pre>` queda con los estilos por defecto del navegador: sin fondo, sin `overflow-x` y a 16 px.

**(interpretación)** La línea más larga de la pregunta 7 (`    case 'a': System.out.println("Opción incorrecta");`, 52 caracteres) ocupará más de 480 px con una fuente monoespaciada de 16 px. En 375 px la tarjeta del repaso mide unos 300 px de contenido, así que el código se sale de la tarjeta y puede provocar scroll horizontal de toda la página. No lo he visto en un navegador. Arreglo: aplicar la misma regla a `.review-q-text pre`.

### B5 — Scroll horizontal dentro del bloque en el examen (Bajo)

**(comprobado)** `.question-text pre` usa `white-space: pre` y `overflow-x: auto` (`index.html:227`, `:232`). **(interpretación)** En 375 px la pregunta 7 hace scroll horizontal dentro del bloque, que es lo normal para código. Si prefieres que se vea entero, bastaría con reducir la letra en pantallas pequeñas o con `white-space: pre-wrap`.

---

## 3. Problemas de despliegue

**Ruta absoluta**: una ruta que empieza por `/` y asume que la app vive en la raíz del dominio.

- **(comprobado)** Las llamadas a la API son absolutas (`/api/...`, `index.html:818-833`, `summaries.html:696` y `:966`). Funciona porque Vercel sirve la app en la raíz de `exam-generator-daw.vercel.app`. Los enlaces a páginas y estilos son relativos (`index.html`, `style.css`, `subjects-config.js`).
- **(comprobado)** Mayúsculas y minúsculas: los nombres de los ficheros de `public/` coinciden con los que se referencian. No hay riesgo de que Windows lo tolere y Linux no.
- **(comprobado)** Punto de entrada: `public/index.html` existe, y `/` en producción carga la app (pantallas de inicio, asignaturas y examen).
- **(comprobado)** Carga de datos: `/api/subjects` en producción lista las cinco asignaturas con sus unidades (ip, ipe, lm, prog con 15 unidades, si), y `/api/questions/prog/u5.txt` devuelve el formato nuevo. Ya hay datos servidos desde `data/`, sin configuración extra.
- **(comprobado)** No hay `.vercelignore`.
- **(interpretación)** Con `vercel.json` en modo `builds`, los ficheros de `data/` solo llegan a la función si Vercel detecta que se leen. En producción ya funciona, pero si añades una asignatura nueva y no aparece, es lo primero que comprobaría.
- **No puedo confirmar esto:** si Vercel instala `playwright` (dependencia de desarrollo, `package.json`) en cada despliegue y cuánto tarda.

### B1 — Un ``` sin cerrar (Bajo)

**(comprobado)** El parser alterna `inCodeBlock` con cada línea que empieza por ``` (`server.js:30-31`). Si falta el cierre, el resto del bloque se trata como código: `A:`, `B:` y `RESPUESTA:` no se reconocen y la regla de `server.js:48` (`!fields.A || !fields.RESPUESTA`) descarta la pregunta **sin avisar**. Hoy no pasa: **(comprobado)** los ficheros `data/*/*.txt` tienen fences balanceados (solo `prog/u5.txt` tiene, 4, es decir, 2 bloques). Para que no pase en el futuro, el validador debería avisar de los fences impares.

### B6 — Ficheros sueltos (Bajo)

**(comprobado)** `verify_u5.js` está en la raíz y en git: es una copia del parser para una comprobación puntual y se queda desincronizada en cuanto cambie `server.js`.

---

## 4. Arquitectura

### Archivos y de qué depende cada uno

| Archivo | Qué hace | Depende de |
|---|---|---|
| `server.js` | Servidor Express: sirve `public/`, lee `data/` y expone la API | `express`, `fs`, `path`, `data/` |
| `vercel.json` | Dice a Vercel que ejecute `server.js` y le envíe todas las rutas | `server.js` |
| `public/index.html` | Simulador de exámenes (6 pantallas, HTML, CSS y JS en un solo fichero) | `style.css`, `subjects-config.js`, `/api/...` |
| `public/summaries.html` | Visor de resúmenes interactivos | `style.css`, `subjects-config.js`, `/api/subjects`, `/api/summary/...` |
| `public/style.css` | Variables de tema y fuentes (Google Fonts) | Google Fonts |
| `public/subjects-config.js` | Mapa asignatura → bloque | nada |
| `data/<asignatura>/uN.txt` y `ps.txt` | Preguntas en formato `PREGUNTA:` | `server.js` (los lee) |
| `data/<asignatura>/uN.resumen.json` | Resúmenes con quiz | `server.js`, `scripts/validate-summaries.js` |
| `scripts/` | Validador y QA con Playwright (solo en local) | `data/`, `playwright` |

### Flujo de una pregunta con código

`data/prog/u5.txt` → `loadQuestions()` (`server.js:197`) → `parseQuestionsNew()` (`server.js:18`, conserva los saltos dentro de ```) → `GET /api/questions/prog/u5.txt` (`server.js:242`) → `fetchUnitQuestions()` (`index.html:822`) → `startUnitExam()` (`index.html:1022`) → `renderQuestion()` (`index.html:1094`) → `renderQuestionText()` (`index.html:783`) → `esc()` → `<pre><code>` en el DOM. En el repaso el camino es el mismo, pero acaba en `index.html:1284`.

**(comprobado)** La separación entre datos y pantalla se cumple: el servidor no genera HTML y el front no lee ficheros. El único acoplamiento a vigilar es el formato de fences, que ahora vive en dos sitios (parser y `renderQuestionText`) y debe cambiar a la vez.

---

## Arreglos rápidos antes de seguir publicando

En orden de prioridad:

1. **Quitar `app.use(express.json());` (`server.js:10`)** y ejecutar `npm audit fix`. Después, `npm audit --omit=dev` debería salir limpio y `npm run validate` seguir en verde. (M1)
2. **Compartir el estilo del bloque de código:** cambiar `.question-text pre` por `.question-text pre, .review-q-text pre` en `index.html:222`. Revisar en un navegador la pregunta 7 y la 8 en el repaso, a 375 px. (M2)
3. **Decidir si el repo sigue público.** Si no quieres el banco de preguntas a la vista, pasarlo a privado en los ajustes de GitHub. Si quieres sacar archivos concretos, `git rm --cached` más `.gitignore` los quita de las próximas versiones, pero no del historial. (M3)
4. **Hacer que `npm run validate` avise de fences impares** en `data/*/*.txt`. (B1)
5. Opcionales: `esc()` en los tres sitios de B2, alojar las fuentes (B3), `app.disable('x-powered-by')` (B4), mover `verify_u5.js` a `scripts/` o borrarlo (B6).

### `.vercelignore` listo para usar

Aplica a los despliegues hechos con `vercel deploy` desde tu equipo. **No puedo confirmar esto:** si Vercel lo respeta también en los despliegues que dispara un `git push`. Nada de lo que lista se sirve por HTTP, así que es higiene y no protección.

```
# Control de versiones y configuración local: nunca deben subirse
.git
.claude/
.superpowers/
.env
node_modules/

# Trabajo interno que el servidor no usa
docs/
scripts/
qa_screenshots/
qa_capture*.js
verify_u5.js
extract_pdfs.py
CLAUDE.md
README.md
```

No ignorar `data/`, `public/`, `server.js`, `package.json`, `package-lock.json` ni `vercel.json`: sin ellos la app no funciona.

---

## Auditorías anteriores

El contenido es el de la auditoría del 24/10, tal cual; solo he bajado un nivel los títulos para que cuelguen de este apartado.

### Auditoría del 24/10/2026

**Fecha:** 24/10/2026 · **Alcance:** cambios pendientes de push, que son la funcionalidad "Test extra" (`extraQuiz`) y el resumen prog/u6. Esta auditoría actualiza la del 10/10/2026. Del resto del código revisado entonces no ha cambiado nada relevante.
**Destino:** Vercel (`vercel.json` enruta todo a `server.js`). Publicar = `git push` a `master`.

En cada hallazgo se indica si está **(comprobado)**, es decir, visto en el código con archivo y línea, o si es **(interpretación)**, es decir, mi lectura del riesgo.

---

#### Resumen ejecutivo

**No hay hallazgos críticos, altos ni medios.** Solo tres de severidad baja, que no bloquean el push.

| ID | Severidad | Hallazgo | Ubicación |
|---|---|---|---|
| E1 | Bajo | Las opciones del quiz son `<div role="button">`, no radios accesibles. Ya pasaba antes y el test extra hereda el mismo patrón | `summaries.html` (renderQuizSection) |
| E2 | Bajo | La validación de `extraQuiz` depende del validador local (`npm run validate`), no del servidor. Igual que el resto del JSON | `scripts/validate-summaries.js` |
| E3 | Bajo | `public/subjects-config.js` (mapa asignatura→bloque) se sirve en público. Solo contiene códigos de asignatura, nada sensible | `public/subjects-config.js` |

---

#### 1. Seguridad

**XSS** (*cross-site scripting*): se produce cuando un texto se inserta en la página como HTML y el navegador ejecuta código que venía dentro de él.

- **(comprobado)** El renderer del quiz ahora es genérico: `renderQuizSection(questions, answers, submitted, title, actNs)`. Sigue escapando todo con `esc()`: preguntas, opciones y explicación del quiz, y el título del test extra, tanto en el `<h2>` de la sección como en el nav (`summaries.html`, ~línea 545).
- **(comprobado)** `actNs` vale siempre `''` o `'eq'`, que son literales del código. Nunca viene de datos, así que los atributos `data-action` e `id` que forma no son inyectables.
- **(comprobado)** Los nuevos estados `eqAnswers` y `eqSubmitted` solo guardan enteros, que salen de `parseInt` sobre `data-qi` y `data-oi`. Se reinician al cambiar de unidad (~línea 606).
- **(comprobado)** No hay secretos en los cambios. `server.js` no ha cambiado desde la auditoría anterior.
- **(interpretación)** El contenido de `extraQuiz` lo escribes tú en el repo y pasa por `esc()`. No hay ninguna entrada del usuario que llegue al DOM.

#### 2. Responsive

- **(comprobado)** El nav gana un elemento ("Test extra U6–U7 · 10 Q"). A ≤640 px el nav ya es una tira horizontal con scroll (`summaries.html`, breakpoint 640 px), así que un elemento más no desborda la página.
- **(comprobado)** La pantalla del test extra usa las mismas clases que el quiz (`quiz-item`, `quiz-option`, `quiz-score-card`), cuyo comportamiento en móvil ya estaba revisado.
- **(interpretación)** A 375, 768 y 1440 px no debería cambiar nada respecto al quiz actual. Solo he visto la captura de escritorio de `docs/qa/fase3/prog-u6-extra-quiz.png`; no he probado en un navegador a 375 px.

#### 3. Despliegue

- **(comprobado)** `data/prog/u6.resumen.json` está en el índice de git. No hace falta ningún cambio en el servidor: `/api/summary/prog/6` sirve el JSON completo, con `extraQuiz` incluido.
- **(comprobado)** Las unidades sin `extraQuiz` no muestran el elemento en el nav. Lo dice el QA negativo de Claude Code sobre las otras 17 unidades; lo he contrastado con el código (`${d.extraQuiz ? … : ''}`).
- **(comprobado)** El índice de git incluye además `data/lm/u3.txt`, `data/lm/u4.txt`, `data/prog/u4.txt` y `data/prog/u5.txt`, que son los tests que añadiste tú. Si alguno no estaba publicado todavía, saldrá en producción con este push.

#### 4. Arquitectura (cambio)

- **Flujo del test extra:** clic en el nav "Test extra" (`nav-section`, `extra-quiz`) → `renderActiveSection()` → `<div id="eq-section">` + `renderQuizSection(eq.questions, state.eqAnswers, state.eqSubmitted, eq.title, 'eq')`.
- **Acciones:** `select-answer-eq`, `submit-eq` y `retry-eq` vuelven a pintar solo `#eq-section`.
- **Botón "Hacer el test →":** queda excluido del test extra con `!actNs`.
- **Esquema:** `extraQuiz` es un campo opcional documentado en `CLAUDE.md`. El validador lo comprueba sin el límite de 6–10 preguntas y sin el aviso de sesgo, porque las opciones no se reordenan (hay respuestas tipo "a) y c)").

---

#### Arreglos antes de publicar

**Ninguno es obligatorio.** Opcional, para más adelante: convertir las opciones de los dos quizzes en un grupo de radios accesible (`role="radiogroup"` / `role="radio"` + `aria-checked`), es decir, E1.

---

#### Anexo (24/10/2026, tarde): saltos de línea en el visor + ip/u4

**Cambio auditado:** en `public/summaries.html`, `white-space: pre-line` en `.block-text`, `.block-card .card-d` y `.accordion-body` (líneas 193, 199 y 211), y el contenido del accordion insertado en línea con la etiqueta (línea 911). Además, el contenido nuevo de `data/ip/u4.resumen.json`.

- **(comprobado)** Seguridad: no cambia nada. El contenido sigue pasando por `esc()` (línea 911) y el cambio es solo de CSS y de colocación en la plantilla.
- **(comprobado)** Render: lo he probado en local con Playwright sobre los ficheros del repo, en ip/u4 s2, prog/u6 s4 y lm/u4 s3 con accordions abiertos. Los saltos `\n` se ven como líneas separadas y no aparecen líneas en blanco extra en accordions ni tarjetas. Las capturas son de 1280 px de ancho.
- **(interpretación)** Responsive: `pre-line` mantiene el ajuste de línea automático, así que el texto largo no desborda a 375 px. No lo he probado en un navegador a 375 px.
- **Resultado:** sin hallazgos nuevos.
