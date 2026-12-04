# 🐾 RescatApp – Rescates, historial veterinario y adopciones

Aplicación web para refugios, rescatistas y veterinarios. Funciona en **celular, tablet y computadora**, y se puede **instalar como app** en el teléfono.

## Funciones

- **Cuentas de usuario** con aprobación: nadie ve los datos hasta que un administrador lo aprueba.
- **Rescates:** registrar, editar, cambiar estado (rescatado → en tratamiento → en adopción → adoptado), archivar y restaurar.
- **Fotos** tomadas con la cámara del celular (se comprimen automáticamente).
- **Historial veterinario:** consultas, vacunas, desparasitaciones, tratamientos, cirugías y esterilizaciones, con **próxima cita**.
- **Adopciones:** solicitud con datos del adoptante, aprobar / rechazar / entregar, y **notas de seguimiento**.
- **Inicio:** contadores, casos urgentes, próximas citas y solicitudes pendientes.
- Botones para **llamar** o escribir por **WhatsApp** al rescatista o adoptante.
- Funciona **sin internet** (los cambios se sincronizan al volver la conexión).
- Accesible: navegación con teclado, etiquetas en todos los campos y buen contraste.

## Estructura

```
RescatApp/
├── index.html            → página principal
├── css/style.css         → UI Kit + estilos de la app
├── js/config.js          → ⚙️ aquí van tus datos de Firebase
├── js/data.js            → conexión con Firebase (o modo demostración)
├── js/app.js             → pantallas y lógica
├── firestore.rules       → reglas de seguridad de la base de datos
├── manifest.webmanifest  → para instalarla como app
├── sw.js                 → funcionamiento sin conexión
└── img/                  → íconos
```

## Probar sin configurar nada (modo demostración)

Mientras `js/config.js` no tenga datos, la app funciona en **modo demostración**: los datos se guardan solo en ese navegador. Sirve para ver cómo funciona.

> Abre la app desde un servidor (por ejemplo GitHub Pages o la extensión *Live Server* de VS Code). Si haces doble clic en `index.html`, el navegador no la deja funcionar.

---


## 🏥 Directorio de veterinarias (versión 2)

- **Buscador público** (`#/buscar`): cualquier persona, sin cuenta, busca veterinarias por **problema** (dermatología, cardiología, gastrointestinal, respiratorio, etc.), **emergencias 24 h**, **presupuesto**, ciudad y **cercanía**.
- **Enviar caso**: rescatistas, dueños o el equipo del refugio envían el caso a una clínica con síntomas, urgencia, foto y presupuesto. Si es un animal del refugio, se adjunta su **ficha médica con el historial veterinario**.
- **Cuentas de clínica**: la veterinaria crea su cuenta como *"Veterinaria o clínica"*, completa su perfil en **Mi clínica** y recibe los casos en **Casos recibidos**, donde puede aceptarlos, rechazarlos o marcarlos como atendidos.
- **Suscripciones**: la clínica aparece en el buscador solo cuando un administrador la **activa** en **Clínicas** (con su plan: prueba, mensual o anual).

### Tipos de cuenta
| Tipo | Qué puede hacer | ¿Necesita aprobación? |
|---|---|---|
| Rescatista o dueño | Buscar veterinarias, enviar casos y ver respuestas | No |
| Veterinaria o clínica | Editar su perfil y responder casos | Su perfil se publica cuando un admin lo activa |
| Equipo del refugio | Rescates, historial, adopciones y enviar casos | Sí (admin) |

> Para probar sin tocar los datos reales, abre la app con `?demo` al final de la dirección, por ejemplo `https://rescatapp.github.io/?demo`.

---

## 🚀 Cómo publicarla (gratis)

### 1. Crear el proyecto en Firebase
1. Entra a <https://console.firebase.google.com> con tu cuenta de Google y pulsa **Crear un proyecto** (nombre: `rescatapp`). Puedes desactivar Google Analytics.
2. Menú **Compilación → Authentication → Comenzar →** pestaña **Método de acceso → Correo electrónico/contraseña → Habilitar → Guardar**.
3. Menú **Compilación → Firestore Database → Crear base de datos**. Ubicación: `southamerica-east1 (São Paulo)`. Modo: **producción**.
4. En Firestore, pestaña **Reglas**: borra todo, pega el contenido de `firestore.rules` y pulsa **Publicar**.

### 2. Conectar la app con Firebase
1. En Firebase: ⚙️ **Configuración del proyecto → Tus apps →** ícono **`</>`** (web). Nombre: `RescatApp`. **No** marques Firebase Hosting.
2. Firebase te muestra un bloque `firebaseConfig`. Copia esos valores en `js/config.js` (apiKey, authDomain, projectId, etc.).
3. Cambia `ORGANIZACION` en `js/config.js` por el nombre del refugio.

> La `apiKey` de Firebase **no es secreta**: está pensada para ir en el navegador. La seguridad la dan las reglas de `firestore.rules`.

### 3. Publicar en GitHub Pages
1. En GitHub crea un repositorio **público** llamado `rescatapp`.
2. **Add file → Upload files** y arrastra **todo el contenido** de esta carpeta. **Commit changes**.
3. **Settings → Pages →** en *Branch* elige `main` y carpeta `/ (root)` **→ Save**.
4. En 1–2 minutos tu app estará en: `https://TU-USUARIO.github.io/rescatapp/`
5. En Firebase: **Authentication → Configuración → Dominios autorizados → Agregar dominio** → `TU-USUARIO.github.io`.

### 4. Convertirte en administradora
1. Abre tu enlace y **crea tu cuenta**. Verás “Tu cuenta espera aprobación”.
2. En Firebase: **Firestore Database → usuarios →** tu documento.
   - Cambia `aprobado` a **true**.
   - Cambia `rol` a **admin**.
3. Recarga la app: ya entras como administradora. Desde **Equipo** apruebas a las demás personas (por ejemplo, a tu amiga veterinaria).

### 5. Instalar en el celular
- **Android (Chrome):** menú ⋮ → **Instalar app** / **Agregar a pantalla principal**.
- **iPhone (Safari):** botón Compartir → **Agregar a inicio**.

---

## Costos

El plan gratuito de Firebase (Spark) alcanza para un refugio pequeño o mediano: 50 000 lecturas y 20 000 escrituras de la base de datos **por día** y 1 GB de almacenamiento. No necesitas tarjeta de crédito.

Las fotos se guardan comprimidas dentro de la base de datos para **no** necesitar Cloud Storage, que en Firebase exige el plan de pago.

## Antes de venderla o usarla con muchos refugios

- **Varias organizaciones:** hoy cada instalación (proyecto de Firebase) es para **un** refugio. Para ofrecerla a muchos refugios desde una sola app habría que separar los datos por organización.
- **Datos personales:** guarda cédula, teléfono y dirección de adoptantes. En Ecuador aplica la **Ley Orgánica de Protección de Datos Personales**: agrega un aviso de privacidad y pide consentimiento.
- **Respaldos:** activa las copias de seguridad de Firestore (requieren el plan Blaze).
- **Dominio propio:** puedes comprar uno (ej. `rescatapp.ec`) y conectarlo en GitHub Pages.

## Fotos
Las fotos de animalitos vienen de Unsplash (licencia gratuita que permite uso comercial; el crédito a los autores se muestra al pie del buscador).
Para usar fotos reales de tus rescates: súbelas a `img/fotos/` y cambia la ruta en `FOTOS` dentro de `js/app.js` (por ejemplo `src: 'img/fotos/luna.jpg'`).
