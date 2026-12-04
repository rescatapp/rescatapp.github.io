/* ==========================================================================
   CAPA DE DATOS
   Expone la misma API para dos modos:
   - FIREBASE: Authentication + Cloud Firestore (datos reales en la nube).
   - DEMO: localStorage (si config.js no tiene apiKey o la dirección termina
     en ?demo). Sirve para probar sin tocar los datos reales.

   Tipos de usuario (campo "tipo" en usuarios/{uid}):
   - equipo  → personal del refugio (admin / veterinario / voluntario). Necesita aprobación.
   - clinica → veterinaria que recibe casos. Su perfil se publica cuando un admin lo activa.
   - publico → rescatista independiente o dueño de mascota. Entra directo.
   ========================================================================== */
import { firebaseConfig, APP_CHECK_KEY } from './config.js';

const SDK = 'https://www.gstatic.com/firebasejs/13.3.0';
export const MODO_DEMO = !firebaseConfig.apiKey || new URLSearchParams(location.search).has('demo');

const ahora = () => new Date().toISOString();
const codigo = (n) => 'RSC-' + String(n).padStart(4, '0');

/* Mensajes de error de Firebase en español */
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

/* Perfil completo a partir del documento del usuario (cuentas antiguas = equipo) */
const normalizarPerfil = (p) => ({ tipo: 'equipo', ...p });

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
  // App Check: Firebase solo acepta solicitudes que vienen de esta página real
  if (APP_CHECK_KEY) {
    try {
      const AC = await import(`${SDK}/firebase-app-check.js`);
      AC.initializeAppCheck(app, { provider: new AC.ReCaptchaEnterpriseProvider(APP_CHECK_KEY), isTokenAutoRefreshEnabled: true });
    } catch (e) { console.warn('No se pudo iniciar App Check', e); }
  }
  const auth = A.getAuth(app);
  const db = F.initializeFirestore(app, { localCache: F.persistentLocalCache() }); // funciona sin internet
  const col = (n) => F.collection(db, n);
  const conId = (d) => ({ id: d.id, ...d.data() });
  const porFecha = (a, b) => (b.creadoEn || '').localeCompare(a.creadoEn || '');

  return {
    /* --- Autenticación --- */
    alCambiarSesion(cb) {
      this._cb = cb;
      return A.onAuthStateChanged(auth, (u) => this._emitir(u));
    },
    async _emitir(u) {
      if (!u) return this._cb(null);
      let perfil = { nombre: u.displayName || u.email, rol: 'voluntario', aprobado: false };
      try { const s = await F.getDoc(F.doc(db, 'usuarios', u.uid)); if (s.exists()) perfil = { ...perfil, ...s.data() }; } catch { /* sin perfil */ }
      this._cb({ uid: u.uid, email: u.email, ...normalizarPerfil(perfil) });
    },
    async recargarSesion() { await this._emitir(auth.currentUser); },
    async ingresar(email, clave) { await A.signInWithEmailAndPassword(auth, email, clave); },
    async registrar({ nombre, email, clave, tipo, rol, telefono }) {
      const r = await A.createUserWithEmailAndPassword(auth, email, clave);
      await A.updateProfile(r.user, { displayName: nombre });
      await F.setDoc(F.doc(db, 'usuarios', r.user.uid), {
        nombre, email: email.toLowerCase(), telefono: telefono || '', tipo,
        rol: tipo === 'equipo' ? rol : tipo, aprobado: false, creadoEn: ahora()
      });
      await this.recargarSesion();
    },
    async recuperarClave(email) { await A.sendPasswordResetEmail(auth, email); },
    async salir() { await A.signOut(auth); },

    /* --- Equipo (solo administradores) --- */
    async listarUsuarios() {
      const s = await F.getDocs(F.query(col('usuarios'), F.orderBy('creadoEn', 'desc')));
      return s.docs.map(d => normalizarPerfil({ uid: d.id, ...d.data() }));
    },
    async actualizarUsuario(uid, datos) { await F.updateDoc(F.doc(db, 'usuarios', uid), datos); },

    /* --- Animales --- */
    // uid: solo los casos de esa persona · null: todos (administrador)
    async listarAnimales(uid = null) {
      const q = uid ? F.query(col('animales'), F.where('responsableUid', '==', uid)) : F.query(col('animales'), F.orderBy('creadoEn', 'desc'));
      const s = await F.getDocs(q);
      return s.docs.map(conId).sort(porFecha);
    },
    async obtenerAnimal(id) {
      try { const s = await F.getDoc(F.doc(db, 'animales', id)); return s.exists() ? conId(s) : null; }
      catch (e) { if (e.code === 'permission-denied') return null; throw e; }
    },
    async crearAnimal(datos, usuario) {
      const ref = F.doc(col('animales'));
      await F.runTransaction(db, async (tx) => {
        const cRef = F.doc(db, 'meta', 'contadores');
        const c = await tx.get(cRef);
        const n = (c.exists() ? c.data().animales || 0 : 0) + 1;
        tx.set(cRef, { animales: n }, { merge: true });
        tx.set(ref, { ...datos, codigo: codigo(n), archivado: false, responsableUid: usuario.uid, responsable: usuario.nombre, creadoPor: usuario.nombre, creadoEn: ahora(), actualizadoEn: ahora() });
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
    async listarAdopciones(uid = null) {
      const q = uid ? F.query(col('adopciones'), F.where('responsableUid', '==', uid)) : F.query(col('adopciones'), F.orderBy('creadoEn', 'desc'));
      const s = await F.getDocs(q);
      return s.docs.map(conId).sort(porFecha);
    },
    async crearAdopcion(datos, usuario) {
      const r = await F.addDoc(col('adopciones'), { ...datos, estado: 'pendiente', seguimientos: [], responsableUid: usuario.uid, creadoPor: usuario.nombre, creadoEn: ahora(), actualizadoEn: ahora() });
      return r.id;
    },
    async actualizarAdopcion(id, datos) { await F.updateDoc(F.doc(db, 'adopciones', id), { ...datos, actualizadoEn: ahora() }); },

    /* --- Clínicas veterinarias (directorio) --- */
    async listarClinicas({ todas = false } = {}) {
      const q = todas ? col('clinicas') : F.query(col('clinicas'), F.where('activa', '==', true));
      const s = await F.getDocs(q);
      return s.docs.map(conId);
    },
    async obtenerClinica(id) {
      try { const s = await F.getDoc(F.doc(db, 'clinicas', id)); return s.exists() ? conId(s) : null; }
      catch { return null; } // clínica inactiva vista por otra persona
    },
    async guardarClinica(uid, datos) {
      const ref = F.doc(db, 'clinicas', uid);
      const s = await F.getDoc(ref);
      if (s.exists()) await F.updateDoc(ref, { ...datos, actualizadoEn: ahora() });
      else await F.setDoc(ref, { ...datos, activa: false, plan: '', verificada: false, creadoEn: ahora(), actualizadoEn: ahora() });
    },
    async administrarClinica(id, datos) { await F.updateDoc(F.doc(db, 'clinicas', id), datos); },
    // Veterinarias agregadas por un administrador (sin cuenta propia en la app)
    async crearClinicaAdmin(datos) { const r = await F.addDoc(col('clinicas'), { ...datos, sinCuenta: true, plan: '', verificada: false, creadoEn: ahora(), actualizadoEn: ahora() }); return r.id; },
    async editarClinicaAdmin(id, datos) { await F.updateDoc(F.doc(db, 'clinicas', id), { ...datos, actualizadoEn: ahora() }); },
    async eliminarClinica(id) { await F.deleteDoc(F.doc(db, 'clinicas', id)); },

    /* --- Solicitudes de atención (casos enviados a clínicas) --- */
    async crearSolicitud(datos, usuario) {
      const r = await F.addDoc(col('solicitudes'), { ...datos, remitenteUid: usuario.uid, estado: 'enviada', respuesta: '', creadoEn: ahora(), actualizadoEn: ahora() });
      return r.id;
    },
    async listarSolicitudesEnviadas(uid) {
      const s = await F.getDocs(F.query(col('solicitudes'), F.where('remitenteUid', '==', uid)));
      return s.docs.map(conId).sort(porFecha);
    },
    async listarSolicitudesRecibidas(clinicaId) {
      const s = await F.getDocs(F.query(col('solicitudes'), F.where('clinicaId', '==', clinicaId)));
      return s.docs.map(conId).sort(porFecha);
    },
    // Escucha en tiempo real los casos que llegan a una clínica (para la alarma)
    escucharSolicitudesRecibidas(clinicaId, cb) {
      return F.onSnapshot(F.query(col('solicitudes'), F.where('clinicaId', '==', clinicaId)),
        (s) => cb(s.docs.map(conId)), (e) => console.warn('Alarma de casos:', e.code));
    },
    async obtenerSolicitud(id) {
      const s = await F.getDoc(F.doc(db, 'solicitudes', id));
      return s.exists() ? conId(s) : null;
    },
    async actualizarSolicitud(id, datos) { await F.updateDoc(F.doc(db, 'solicitudes', id), { ...datos, actualizadoEn: ahora() }); }
  };
}

/* ==========================================================================
   MODO DEMOSTRACIÓN (localStorage)
   ========================================================================== */
function crearApiDemo() {
  const KEY = 'rescatapp-demo-v4';
  const hoy = (d = 0) => { const x = new Date(); x.setDate(x.getDate() + d); return x.toISOString().slice(0, 10); };
  const semilla = () => {
    const base = [
      ['Rocky', 'perro', 'Mestizo', 'macho', '3 años', 'alta', 'tratamiento', 'Av. 25 de Junio', -3, 'Atropellado, fractura en pata trasera izquierda.'],
      ['Luna', 'gato', 'Doméstico', 'hembra', '1 año', 'media', 'adopcion', 'Parque Juan Montalvo', -12, 'Muy sociable, esterilizada.'],
      ['Toby', 'perro', 'Labrador', 'macho', '5 años', 'alta', 'rescatado', 'Puerto Bolívar', -1, 'Desnutrido, con sarna y caída de pelo.']
    ];
    const animales = base.map((b, i) => ({
      id: 'a' + (i + 1), codigo: codigo(i + 1), nombre: b[0], especie: b[1], raza: b[2], sexo: b[3], edad: b[4],
      urgencia: b[5], estado: b[6], lugar: b[7], fechaRescate: hoy(b[8]), observaciones: b[9], color: '',
      rescatista: { nombre: 'María López', telefono: '0991234567', correo: '' },
      foto: '', archivado: false, creadoPor: 'Demo', creadoEn: new Date(Date.now() - (3 - i) * 864e5).toISOString(), actualizadoEn: ahora()
    })).reverse();
    const clin = (id, nombre, ciudad, zona, esp, u24, precio, lat, lng, desc, activa = true, verificada = false) => ({
      id, nombre, ciudad, zona, direccion: zona + ', ' + ciudad, telefono: '0991234567', whatsapp: '0991234567',
      horario: u24 ? 'Abierto las 24 horas' : 'Lun a Sáb, 08:00 – 19:00', urgencias24h: u24, especialidades: esp,
      precioConsulta: precio, descuentoRescatados: desc, descripcion: 'Clínica ficticia: solo existe en el modo demostración.',
      lat, lng, activa, verificada, plan: activa ? 'mensual' : '', creadoEn: ahora(), actualizadoEn: ahora()
    });
    return {
      usuarios: [], sesion: null, contador: 3, animales,
      historial: { a1: [{ id: 'h1', tipo: 'cirugia', fecha: hoy(-2), descripcion: 'Cirugía de fractura de fémur con placa.', veterinario: 'Dra. Paula Vélez', proximaFecha: hoy(12), registradoPor: 'Demo' }] },
      adopciones: [],
      clinicas: [
        clin('c1', 'Clínica de ejemplo 1 (demo)', 'Machala', 'Centro', ['trauma', 'gastroenterologia', 'respiratorio', 'general'], true, 25, -3.2581, -79.9554, '20% de descuento en consultas a animales rescatados', true, true),
        clin('c2', 'Clínica de ejemplo 2 (demo)', 'Machala', 'Las Palmeras', ['dermatologico', 'oftalmologico', 'general'], false, 20, -3.2650, -79.9470, 'Primera consulta gratis para rescatados'),
        clin('c3', 'Clínica de ejemplo 3 (demo)', 'Machala', 'Puerto Bolívar', ['trauma', 'urinario', 'respiratorio', 'gastroenterologia', 'general'], true, 35, -3.2650, -80.0040, '', true, true),
        clin('c4', 'Clínica de ejemplo 4 (demo)', 'Machala', 'El Cambio', ['dermatologico', 'urinario', 'oftalmologico', 'general'], false, 15, -3.3260, -79.8070, '10% para rescatistas registrados')
      ],
      solicitudes: []
    };
  };
  const leer = () => { try { const v = JSON.parse(localStorage.getItem(KEY)); if (v) return v; } catch { /* nada */ } const s = semilla(); guardar(s); return s; };
  const guardar = (d) => { try { localStorage.setItem(KEY, JSON.stringify(d)); } catch { throw new Error('No hay espacio en el navegador para guardar más datos (modo demo).'); } };
  const err = (code) => { const e = new Error(code); e.code = code; return e; };
  const id = () => Math.random().toString(36).slice(2, 10);
  let oyente = null;
  const avisar = () => { const d = leer(); if (!oyente) return; if (!d.sesion) return oyente(null); const u = d.usuarios.find(x => x.uid === d.sesion.uid); const { clave, ...p } = u || d.sesion; oyente(normalizarPerfil({ ...p })); };
  const espera = () => new Promise(r => setTimeout(r, 100));
  const porFecha = (a, b) => (b.creadoEn || '').localeCompare(a.creadoEn || '');

  return {
    alCambiarSesion(cb) { oyente = cb; setTimeout(avisar, 0); return () => { oyente = null; }; },
    async recargarSesion() { avisar(); },
    async ingresar(email, clave) {
      await espera(); const d = leer();
      if (!/^\S+@\S+\.\S+$/.test(email)) throw err('auth/invalid-email');
      const u = d.usuarios.find(x => x.email === email.toLowerCase());
      if (!u || u.clave !== clave) throw err('auth/invalid-credential');
      d.sesion = { uid: u.uid }; guardar(d); avisar();
    },
    async registrar({ nombre, email, clave, tipo, rol, telefono }) {
      await espera(); const d = leer(); email = email.toLowerCase();
      if (!/^\S+@\S+\.\S+$/.test(email)) throw err('auth/invalid-email');
      if (clave.length < 6) throw err('auth/weak-password');
      if (d.usuarios.some(x => x.email === email)) throw err('auth/email-already-in-use');
      // En la demo la primera cuenta del equipo es administradora y todo el equipo queda aprobado
      const primero = tipo === 'equipo' && !d.usuarios.some(x => x.tipo === 'equipo');
      const u = { uid: id(), nombre, email, clave, telefono: telefono || '', tipo, rol: tipo === 'equipo' ? (primero ? 'admin' : rol) : tipo, aprobado: tipo === 'equipo', creadoEn: ahora() };
      d.usuarios.push(u); d.sesion = { uid: u.uid }; guardar(d); avisar();
    },
    async recuperarClave() { await espera(); },
    async salir() { const d = leer(); d.sesion = null; guardar(d); avisar(); },
    async listarUsuarios() { await espera(); return leer().usuarios.map(({ clave, ...u }) => normalizarPerfil(u)); },
    async actualizarUsuario(uid, datos) { await espera(); const d = leer(); Object.assign(d.usuarios.find(u => u.uid === uid), datos); guardar(d); },

    async listarAnimales(uid = null) { await espera(); return leer().animales.filter(a => !uid || a.responsableUid === uid); },
    async obtenerAnimal(aid) { await espera(); return leer().animales.find(a => a.id === aid) || null; },
    async crearAnimal(datos, usuario) {
      await espera(); const d = leer(); d.contador++;
      const a = { ...datos, id: id(), codigo: codigo(d.contador), archivado: false, responsableUid: usuario.uid, responsable: usuario.nombre, creadoPor: usuario.nombre, creadoEn: ahora(), actualizadoEn: ahora() };
      d.animales.unshift(a); guardar(d); return a.id;
    },
    async actualizarAnimal(aid, datos) { await espera(); const d = leer(); Object.assign(d.animales.find(x => x.id === aid), datos, { actualizadoEn: ahora() }); guardar(d); },
    async listarHistorial(aid) { await espera(); return (leer().historial[aid] || []).slice().sort((a, b) => b.fecha.localeCompare(a.fecha)); },
    async agregarHistorial(aid, datos, usuario) { await espera(); const d = leer(); (d.historial[aid] ||= []).push({ ...datos, id: id(), registradoPor: usuario.nombre, creadoEn: ahora() }); guardar(d); },
    async eliminarHistorial(aid, hid) { await espera(); const d = leer(); d.historial[aid] = (d.historial[aid] || []).filter(h => h.id !== hid); guardar(d); },
    async listarAdopciones(uid = null) { await espera(); return leer().adopciones.filter(x => !uid || x.responsableUid === uid); },
    async crearAdopcion(datos, usuario) { await espera(); const d = leer(); const a = { ...datos, id: id(), estado: 'pendiente', seguimientos: [], responsableUid: usuario.uid, creadoPor: usuario.nombre, creadoEn: ahora(), actualizadoEn: ahora() }; d.adopciones.unshift(a); guardar(d); return a.id; },
    async actualizarAdopcion(did, datos) { await espera(); const d = leer(); Object.assign(d.adopciones.find(x => x.id === did), datos, { actualizadoEn: ahora() }); guardar(d); },

    async listarClinicas({ todas = false } = {}) { await espera(); return leer().clinicas.filter(c => todas || c.activa); },
    async obtenerClinica(cid) { await espera(); return leer().clinicas.find(c => c.id === cid) || null; },
    async guardarClinica(uid, datos) {
      await espera(); const d = leer(); const c = d.clinicas.find(x => x.id === uid);
      if (c) Object.assign(c, datos, { actualizadoEn: ahora() });
      else d.clinicas.push({ ...datos, id: uid, activa: false, plan: '', verificada: false, creadoEn: ahora(), actualizadoEn: ahora() });
      guardar(d);
    },
    async administrarClinica(cid, datos) { await espera(); const d = leer(); Object.assign(d.clinicas.find(c => c.id === cid), datos); guardar(d); },
    async crearClinicaAdmin(datos) { await espera(); const d = leer(); const c = { ...datos, id: id(), sinCuenta: true, plan: '', verificada: false, creadoEn: ahora(), actualizadoEn: ahora() }; d.clinicas.push(c); guardar(d); return c.id; },
    async editarClinicaAdmin(cid, datos) { await espera(); const d = leer(); Object.assign(d.clinicas.find(c => c.id === cid), datos, { actualizadoEn: ahora() }); guardar(d); },
    async eliminarClinica(cid) { await espera(); const d = leer(); d.clinicas = d.clinicas.filter(c => c.id !== cid); guardar(d); },

    async crearSolicitud(datos, usuario) { await espera(); const d = leer(); const s = { ...datos, id: id(), remitenteUid: usuario.uid, estado: 'enviada', respuesta: '', creadoEn: ahora(), actualizadoEn: ahora() }; d.solicitudes.unshift(s); guardar(d); return s.id; },
    async listarSolicitudesEnviadas(uid) { await espera(); return leer().solicitudes.filter(s => s.remitenteUid === uid).sort(porFecha); },
    async listarSolicitudesRecibidas(cid) { await espera(); return leer().solicitudes.filter(s => s.clinicaId === cid).sort(porFecha); },
    escucharSolicitudesRecibidas(cid, cb) {
      const leerYAvisar = () => { try { cb(leer().solicitudes.filter(s => s.clinicaId === cid)); } catch { /* nada */ } };
      leerYAvisar();
      const t = setInterval(leerYAvisar, 3000); addEventListener('storage', leerYAvisar);
      return () => { clearInterval(t); removeEventListener('storage', leerYAvisar); };
    },
    async obtenerSolicitud(sid) { await espera(); return leer().solicitudes.find(s => s.id === sid) || null; },
    async actualizarSolicitud(sid, datos) { await espera(); const d = leer(); Object.assign(d.solicitudes.find(s => s.id === sid), datos, { actualizadoEn: ahora() }); guardar(d); }
  };
}

export const api = MODO_DEMO ? crearApiDemo() : await crearApiFirebase();

/* ==========================================================================
   FOTOS: se reducen en el dispositivo (JPEG) para guardarlas dentro de
   Firestore sin necesitar Cloud Storage (plan gratuito).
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
