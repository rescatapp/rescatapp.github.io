/* ==========================================================================
   CONFIGURACIÓN DE FIREBASE
   1. Entra a https://console.firebase.google.com y crea un proyecto.
   2. En "Configuración del proyecto" → "Tus apps" → agrega una app web (</>).
   3. Copia aquí los valores que te muestra Firebase.
   Mientras apiKey esté vacío, la app funciona en MODO DEMOSTRACIÓN:
   los datos se guardan solo en este navegador.
   ========================================================================== */
export const firebaseConfig = {
  apiKey: "AIzaSyA-Ld09jy0zAF8RdtLBUHf8Rz46U9O5mI4",
  authDomain: "rescatapp-dbe64.firebaseapp.com",
  projectId: "rescatapp-dbe64",
  storageBucket: "rescatapp-dbe64.firebasestorage.app",
  messagingSenderId: "309124536846",
  appId: "1:309124536846:web:60fb118e3c8ec352a33a5f"
};

/* Nombre del refugio u organización que usa la app */
export const ORGANIZACION = "Rescates y Adopciones";

/* ==========================================================================
   APP CHECK (protección contra bots y abuso)
   1. En Google Cloud Console → Seguridad → reCAPTCHA, crea una clave de tipo
      "Sitio web" para el dominio rescatapp.github.io (sin casilla de verificación).
   2. En Firebase → App Check → Apps → registra la app web con
      "reCAPTCHA Enterprise" y pega esa misma clave.
   3. Copia la clave aquí. Mientras esté vacía, App Check no se usa.
   ========================================================================== */
export const APP_CHECK_KEY = "";
