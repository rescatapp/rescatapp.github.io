/* ==========================================================================
   CAPA DE DATOS
   Expone la misma API para dos modos:
   - FIREBASE: Authentication + Cloud Firestore (datos reales en la nube).
   - DEMO: localStorage (cuando config.js no tiene apiKey). Sirve para probar.
   ========================================================================== */
import { firebaseConfig } from './config.js';

const SDK = 'https://www.gstatic.com/firebasejs/13.3.0';
export const MODO_DEMO = !firebaseConfig.apiKey;

const ahora = () => new Date().toISOString();
const codigo = (n) => 'RSC-' + String(n).padStart(4, '0');

/* Mensajes de error de Firebase Auth en español */
export function mensajeError(e) {
  const c = (e && e.code) || '';
  const m = {
    'auth/invalid-email': 'El correo no tiene un formato válido.',
    'auth/missing-password': 'Escribe tu contraseña.',
    'auth/weak-password': 'La contraseña debe tener al menos 6 caracteres.',
    'auth/email-already-in-use': 'Ya existe una cuenta con este correo.',
    'auth/invalid-credential': 'Correo o contraseña incorrectos.',
    'auth/wrong-password': 'Correo o contraseña incorrectos.',
    'auth/user-not-found': 'No existe una cuenta con este correo.',
    'auth/too-many-requests': 'Demasiados intentos. Espera unos minutos e inténtalo de nuevo.',
    'auth/network-request-failed': 'Sin conexión a internet. Revisa tu red.',
    'permission-denied': 'No tienes permiso para realizar esta acción.',
    'unavailable': 'Sin conexión con el servidor. Inténtalo de nuevo.'
  };
  return m[c] || (e && e.message) || 'Ocurrió un error inesperado.';
}

/* ==========================================================================
   MODO FIREBASE
   ========================================================================== */
async function crearApiFirebase() {
  const [{ initializeApp }, A, F] = await Promise.all([
    import(`${SDK}/firebase-app.js`),
    import(`${SDK}/firebase-auth.js`),
    import(`${SDK}/firebase-firestore.js`)
  ]);
  const app = initializeApp(firebaseConfig);
  const auth = A.getAuth(app);
  const db = F.initializeFirestore(app, { localCache: F.persistentLocalCache() }); // funciona sin internet
  const col = (n) => F.collection(db, n);
  const conId = (d) => ({ id: d.id, ...d.data() });

  return {
    /* --- Autenticación --- */
    alCambiarSesion(cb) {
      return A.onAuthStateChanged(auth, async (u) => {
        if (!u) return cb(null);
        let perfil = { nombre: u.displayName || u.email, rol: 'voluntario', aprobado: false };
        try { const s = await F.getDoc(F.doc(db, 'usuarios', u.uid)); if (s.exists()) perfil = { ...perfil, ...s.data() }; } catch { /* sin perfil */ }
        cb({ uid: u.uid, email: u.email, ...perfil });
      });
    },
    async ingresar(email, clave) { await A.signInWithEmailAndPassword(auth, email, clave); },
    async registrar(nombre, email, clave, rol) {
      const r = await A.createUserWithEmailAndPassword(auth, email, clave);
      await A.updateProfile(r.user, { displayName: nombre });
      await F.setDoc(F.doc(db, 'usuarios', r.user.uid), { nombre, email: email.toLowerCase(), rol, aprobado: false, creadoEn: ahora() });
    },
    async recuperarClave(email) { await A.sendPasswordResetEmail(auth, email); },
    async salir() { await A.signOut(auth); },

    /* --- Equipo (solo administradores) --- */
    async listarUsuarios() {
      const s = await F.getDocs(F.query(col('usuarios'), F.orderBy('creadoEn', 'desc')));
      return s.docs.map(d => ({ uid: d.id, ...d.data() }));
    },
    async actualizarUsuario(uid, datos) { await F.updateDoc(F.doc(db, 'usuarios', uid), datos); },

    /* --- Animales --- */
    async listarAnimales() {
      const s = await F.getDocs(F.query(col('animales'), F.orderBy('creadoEn', 'desc')));
      return s.docs.map(conId);
    },
    async obtenerAnimal(id) {
      const s = await F.getDoc(F.doc(db, 'animales', id));
      return s.exists() ? conId(s) : null;
    },
    async crearAnimal(datos, usuario) {
      const ref = F.doc(col('animales'));
      await F.runTransaction(db, async (tx) => {
        const cRef = F.doc(db, 'meta', 'contadores');
        const c = await tx.get(cRef);
        const n = (c.exists() ? c.data().animales || 0 : 0) + 1;
        tx.set(cRef, { animales: n }, { merge: true });
        tx.set(ref, { ...datos, codigo: codigo(n), archivado: false, creadoPor: usuario.nombre, creadoEn: ahora(), actualizadoEn: ahora() });
      });
      return ref.id;
    },
    async actualizarAnimal(id, datos) { await F.updateDoc(F.doc(db, 'animales', id), { ...datos, actualizadoEn: ahora() }); },

    /* --- Historial veterinario (subcolección) --- */
    async listarHistorial(animalId) {
      const s = await F.getDocs(F.query(F.collection(db, 'animales', animalId, 'historial'), F.orderBy('fecha', 'desc')));
      return s.docs.map(conId);
    },
    async agregarHistorial(animalId, datos, usuario) {
      await F.addDoc(F.collection(db, 'animales', animalId, 'historial'), { ...datos, registradoPor: usuario.nombre, creadoEn: ahora() });
    },
    async eliminarHistorial(animalId, id) { await F.deleteDoc(F.doc(db, 'animales', animalId, 'historial', id)); },

    /* --- Adopciones --- */
    async listarAdopciones() {
      const s = await F.getDocs(F.query(col('adopciones'), F.orderBy('creadoEn', 'desc')));
      return s.docs.map(conId);
    },
    async crearAdopcion(datos, usuario) {
      const r = await F.addDoc(col('adopciones'), { ...datos, estado: 'pendiente', seguimientos: [], creadoPor: usuario.nombre, creadoEn: ahora(), actualizadoEn: ahora() });
      return r.id;
    },
    async actualizarAdopcion(id, datos) { await F.updateDoc(F.doc(db, 'adopciones', id), { ...datos, actualizadoEn: ahora() }); }
  };
}

/* ==========================================================================
   MODO DEMOSTRACIÓN (localStorage)
   ========================================================================== */
function crearApiDemo() {
  const KEY = 'rescatapp-demo-v1';
  const hoy = (d = 0) => { const x = new Date(); x.setDate(x.getDate() + d); return x.toISOString().slice(0, 10); };
  const semilla = () => {
    const base = [
      ['Rocky', 'perro', 'Mestizo', 'macho', '3 años', 'alta', 'tratamiento', 'Av. 9 de Octubre', -3, 'Atropellado, fractura en pata trasera izquierda.'],
      ['Luna', 'gato', 'Doméstico', 'hembra', '1 año', 'media', 'adopcion', 'Parque Centenario', -12, 'Muy sociable, esterilizada.'],
      ['Copo', 'otro', 'Conejo', 'macho', '8 meses', 'baja', 'adoptado', 'Barrio Las Peñas', -30, 'Abandonado en caja de cartón.'],
      ['Toby', 'perro', 'Labrador', 'macho', '5 años', 'alta', 'rescatado', 'Malecón 2000', -1, 'Desnutrido y con sarna.'],
      ['Mía', 'gato', 'Siamés', 'hembra', '2 años', 'media', 'tratamiento', 'Urdesa Central', -6, 'Infección ocular.'],
      ['Canela', 'perro', 'Mestiza', 'hembra', '4 meses', 'baja', 'adopcion', 'Sauces 6', -20, 'Cachorra juguetona, vacunas al día.']
    ];
    const animales = base.map((b, i) => ({
      id: 'a' + (i + 1), codigo: codigo(i + 1), nombre: b[0], especie: b[1], raza: b[2], sexo: b[3], edad: b[4],
      urgencia: b[5], estado: b[6], lugar: b[7], fechaRescate: hoy(b[8]), observaciones: b[9], color: '',
      rescatista: { nombre: ['María López', 'Carlos Vera', 'Ana Zambrano', 'Luis Mendoza', 'Rosa Pincay', 'Jorge Cedeño'][i], telefono: '0991234567', correo: '' },
      foto: '', archivado: false, creadoPor: 'Demo', creadoEn: new Date(Date.now() - (6 - i) * 864e5).toISOString(), actualizadoEn: ahora()
    })).reverse();
    return {
      usuarios: [], sesion: null, contador: 6, animales,
      historial: {
        a1: [
          { id: 'h1', tipo: 'cirugia', fecha: hoy(-2), descripcion: 'Cirugía de fractura de fémur con placa.', veterinario: 'Dra. Paula Vélez', proximaFecha: hoy(12), registradoPor: 'Demo' },
          { id: 'h2', tipo: 'consulta', fecha: hoy(-3), descripcion: 'Ingreso: radiografía, analgésicos.', veterinario: 'Dra. Paula Vélez', proximaFecha: '', registradoPor: 'Demo' }
        ],
        a2: [{ id: 'h3', tipo: 'vacuna', fecha: hoy(-8), descripcion: 'Triple felina.', veterinario: 'Dr. Andrés Mora', proximaFecha: hoy(20), registradoPor: 'Demo' }]
      },
      adopciones: [
        { id: 'd1', animalId: 'a2', animalNombre: 'Luna', adoptante: { nombre: 'Gabriela Ruiz', cedula: '0912345678', telefono: '0987654321', correo: 'gaby@correo.com', direccion: 'Kennedy Norte' }, motivo: 'Vivo sola y quiero compañía.', vivienda: 'departamento', estado: 'pendiente', seguimientos: [], creadoPor: 'Demo', creadoEn: new Date(Date.now() - 2 * 864e5).toISOString(), actualizadoEn: ahora() },
        { id: 'd2', animalId: 'a3', animalNombre: 'Copo', adoptante: { nombre: 'Pedro Alvarado', cedula: '0923456789', telefono: '0976543210', correo: '', direccion: 'Samborondón' }, motivo: 'Mis hijos quieren una mascota.', vivienda: 'casa con patio', estado: 'completada', seguimientos: [{ fecha: hoy(-5), nota: 'Visita: Copo está sano y adaptado.' }], creadoPor: 'Demo', creadoEn: new Date(Date.now() - 25 * 864e5).toISOString(), actualizadoEn: ahora() }
      ]
    };
  };
  const leer = () => { try { const v = JSON.parse(localStorage.getItem(KEY)); if (v) return v; } catch { /* nada */ } const s = semilla(); guardar(s); return s; };
  const guardar = (d) => { try { localStorage.setItem(KEY, JSON.stringify(d)); } catch (e) { throw new Error('No hay espacio en el navegador para guardar más datos (modo demo).'); } };
  const err = (code) => { const e = new Error(code); e.code = code; return e; };
  const id = () => Math.random().toString(36).slice(2, 10);
  let oyente = null;
  const avisar = () => { const d = leer(); oyente && oyente(d.sesion ? { ...d.sesion } : null); };
  const espera = () => new Promise(r => setTimeout(r, 120));

  return {
    alCambiarSesion(cb) { oyente = cb; setTimeout(avisar, 0); return () => { oyente = null; }; },
    async ingresar(email, clave) {
      await espera(); const d = leer();
      if (!/^\S+@\S+\.\S+$/.test(email)) throw err('auth/invalid-email');
      const u = d.usuarios.find(x => x.email === email.toLowerCase());
      if (!u || u.clave !== clave) throw err('auth/invalid-credential');
      d.sesion = { uid: u.uid, email: u.email, nombre: u.nombre, rol: u.rol, aprobado: u.aprobado }; guardar(d); avisar();
    },
    async registrar(nombre, email, clave, rol) {
      await espera(); const d = leer(); email = email.toLowerCase();
      if (!/^\S+@\S+\.\S+$/.test(email)) throw err('auth/invalid-email');
      if (clave.length < 6) throw err('auth/weak-password');
      if (d.usuarios.some(x => x.email === email)) throw err('auth/email-already-in-use');
      // En la demo el primer usuario es administrador y todos quedan aprobados
      const u = { uid: id(), nombre, email, clave, rol: d.usuarios.length ? rol : 'admin', aprobado: true, creadoEn: ahora() }; d.usuarios.push(u);
      d.sesion = { uid: u.uid, email, nombre, rol: u.rol, aprobado: true }; guardar(d); avisar();
    },
    async recuperarClave() { await espera(); },
    async salir() { const d = leer(); d.sesion = null; guardar(d); avisar(); },
    async listarUsuarios() { await espera(); return leer().usuarios.map(({ clave, ...u }) => u); },
    async actualizarUsuario(uid, datos) { await espera(); const d = leer(); Object.assign(d.usuarios.find(u => u.uid === uid), datos); guardar(d); },

    async listarAnimales() { await espera(); return leer().animales; },
    async obtenerAnimal(aid) { await espera(); return leer().animales.find(a => a.id === aid) || null; },
    async crearAnimal(datos, usuario) {
      await espera(); const d = leer(); d.contador++;
      const a = { ...datos, id: id(), codigo: codigo(d.contador), archivado: false, creadoPor: usuario.nombre, creadoEn: ahora(), actualizadoEn: ahora() };
      d.animales.unshift(a); guardar(d); return a.id;
    },
    async actualizarAnimal(aid, datos) {
      await espera(); const d = leer(); const a = d.animales.find(x => x.id === aid);
      Object.assign(a, datos, { actualizadoEn: ahora() }); guardar(d);
    },
    async listarHistorial(aid) { await espera(); return (leer().historial[aid] || []).slice().sort((a, b) => b.fecha.localeCompare(a.fecha)); },
    async agregarHistorial(aid, datos, usuario) {
      await espera(); const d = leer(); (d.historial[aid] ||= []).push({ ...datos, id: id(), registradoPor: usuario.nombre, creadoEn: ahora() }); guardar(d);
    },
    async eliminarHistorial(aid, hid) { await espera(); const d = leer(); d.historial[aid] = (d.historial[aid] || []).filter(h => h.id !== hid); guardar(d); },
    async listarAdopciones() { await espera(); return leer().adopciones; },
    async crearAdopcion(datos, usuario) {
      await espera(); const d = leer(); const a = { ...datos, id: id(), estado: 'pendiente', seguimientos: [], creadoPor: usuario.nombre, creadoEn: ahora(), actualizadoEn: ahora() };
      d.adopciones.unshift(a); guardar(d); return a.id;
    },
    async actualizarAdopcion(did, datos) {
      await espera(); const d = leer(); Object.assign(d.adopciones.find(x => x.id === did), datos, { actualizadoEn: ahora() }); guardar(d);
    }
  };
}

export const api = MODO_DEMO ? crearApiDemo() : await crearApiFirebase();

/* ==========================================================================
   FOTOS: se reducen en el dispositivo (máx. 640 px, JPEG) para guardarlas
   dentro de Firestore sin necesitar Cloud Storage (plan gratuito).
   ========================================================================== */
export function comprimirFoto(archivo, maximo = 640, calidad = 0.72) {
  return new Promise((resolve, reject) => {
    if (!archivo.type.startsWith('image/')) return reject(new Error('El archivo debe ser una imagen.'));
    const url = URL.createObjectURL(archivo);
    const img = new Image();
    img.onload = () => {
      const escala = Math.min(1, maximo / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * escala); c.height = Math.round(img.height * escala);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      let q = calidad, data = c.toDataURL('image/jpeg', q);
      while (data.length > 300000 && q > 0.35) { q -= 0.1; data = c.toDataURL('image/jpeg', q); } // < ~300 KB
      resolve(data);
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('No se pudo leer la imagen.')); };
    img.src = url;
  });
}
