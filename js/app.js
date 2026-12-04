/* ==========================================================================
   RescatApp – Lógica de la interfaz
   Rutas públicas: #/buscar, #/clinica/ID, #/ingresar, #/registro
   Con cuenta: #/enviar, #/mis-casos, #/caso/ID, #/perfil
   Clínica: #/bandeja, #/mi-clinica   ·   Admin: #/equipo, #/clinicas
   Equipo del refugio: #/inicio, #/rescates, #/rescates/nuevo, #/animal/ID,
   #/animal/ID/editar, #/adopciones, #/adopciones/nueva, #/adopcion/ID,
   #/equipo, #/perfil
   ========================================================================== */
import { api, MODO_DEMO, mensajeError, comprimirFoto } from './data.js';
import { ORGANIZACION } from './config.js';

/* ---------------- Utilidades ---------------- */
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const hoyISO = () => new Date(Date.now() - new Date().getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
const fecha = (iso) => iso ? new Date(iso.length === 10 ? iso + 'T12:00:00' : iso).toLocaleDateString('es-EC', { day: '2-digit', month: 'short', year: 'numeric' }) : '—';
const diasHasta = (iso) => Math.round((new Date(iso + 'T12:00:00') - new Date(hoyISO() + 'T12:00:00')) / 864e5);
const iniciales = (n) => (n || '?').split(/\s+/).slice(0, 2).map(p => p[0]).join('').toUpperCase();

const ESTADOS = { rescatado: 'Rescatado', tratamiento: 'En tratamiento', adopcion: 'En adopción', adoptado: 'Adoptado' };
const URGENCIAS = { alta: 'Alta', media: 'Media', baja: 'Baja' };
const ESPECIES = { perro: 'Perro', gato: 'Gato', otro: 'Otro' };
const EMOJI = { perro: '🐕', gato: '🐈', otro: '🐾' };
const SEXOS = { macho: 'Macho', hembra: 'Hembra', desconocido: 'Desconocido' };
const TIPOS = { consulta: ['🩺', 'Consulta'], vacuna: ['💉', 'Vacuna'], desparasitacion: ['💊', 'Desparasitación'], tratamiento: ['🧴', 'Tratamiento'], cirugia: ['🏥', 'Cirugía'], esterilizacion: ['✂️', 'Esterilización'] };
const ADOPCION = { pendiente: 'Pendiente', aprobada: 'Aprobada', rechazada: 'Rechazada', completada: 'Completada' };
const ROLES = { admin: 'Administrador', veterinario: 'Veterinario', voluntario: 'Voluntario' };
const BADGE_ESTADO = { rescatado: 'rescatado', tratamiento: 'tratamiento', adopcion: 'adopcion', adoptado: 'adoptado' };

const badge = (clase, texto) => `<span class="badge badge--${clase}">${esc(texto)}</span>`;
const badgeEstado = (a) => a.archivado ? badge('archivado', 'Archivado') : badge(BADGE_ESTADO[a.estado] || 'rescatado', ESTADOS[a.estado] || a.estado);
const opciones = (obj, sel) => Object.entries(obj).map(([v, t]) => `<option value="${v}"${v === sel ? ' selected' : ''}>${esc(Array.isArray(t) ? t[1] : t)}</option>`).join('');
const foto = (a, clase = 'miniatura') => `<div class="${clase}" aria-hidden="true">${a.foto ? `<img src="${a.foto}" alt="">` : (EMOJI[a.especie] || '🐾')}</div>`;

let usuario = null;

/* ---------------- Notificaciones ---------------- */
function avisar(texto, tipo = 'exito') {
  const t = document.createElement('div');
  t.className = `toast toast--${tipo}`;
  t.setAttribute('role', tipo === 'error' ? 'alert' : 'status');
  t.textContent = texto;
  $('#avisos').appendChild(t);
  setTimeout(() => t.remove(), 4500);
}

/* ---------------- Ventanas modales ---------------- */
function modal(titulo, html) {
  const d = document.createElement('dialog');
  d.className = 'modal';
  d.setAttribute('aria-labelledby', 'modal-titulo');
  d.innerHTML = `<div class="modal__encabezado"><h2 id="modal-titulo">${esc(titulo)}</h2>
    <button type="button" class="cerrar" aria-label="Cerrar">×</button></div><div class="modal__cuerpo">${html}</div>`;
  document.body.appendChild(d);
  $('.cerrar', d).onclick = () => d.close();
  d.addEventListener('close', () => d.remove());
  d.showModal();
  return d;
}

function confirmar(titulo, mensaje, textoBoton = 'Confirmar', peligro = false) {
  return new Promise((ok) => {
    const d = modal(titulo, `<p>${esc(mensaje)}</p><div class="form-acciones" style="margin-top:1.5rem">
      <button type="button" class="btn btn--contorno" data-no>Cancelar</button>
      <button type="button" class="btn ${peligro ? 'btn--peligro' : 'btn--primario'}" data-si>${esc(textoBoton)}</button></div>`);
    let r = false;
    $('[data-si]', d).onclick = () => { r = true; d.close(); };
    $('[data-no]', d).onclick = () => d.close();
    d.addEventListener('close', () => ok(r));
  });
}

/* ---------------- Validación de formularios ---------------- */
function validar(form, reglas) {
  let primero = null;
  for (const [nombre, regla] of Object.entries(reglas)) {
    const campo = form.elements[nombre];
    const msg = regla(campo.value.trim(), campo);
    const err = $(`#${campo.id}-error`, form);
    if (msg) { campo.setAttribute('aria-invalid', 'true'); if (err) err.textContent = msg; primero ||= campo; }
    else { campo.removeAttribute('aria-invalid'); if (err) err.textContent = ''; }
  }
  if (primero) { primero.focus(); avisar('Revisa los campos marcados en rojo.', 'error'); }
  return !primero;
}
const obligatorio = (msg) => (v) => v ? '' : msg;
const correoOpcional = (v) => !v || /^\S+@\S+\.\S+$/.test(v) ? '' : 'El correo no tiene un formato válido.';
const telefono = (requerido) => (v) => !v ? (requerido ? 'Escribe un número de teléfono.' : '') : /^[0-9+\s-]{7,15}$/.test(v) ? '' : 'Usa solo números (7 a 15 dígitos).';

function campo(id, etiqueta, control, { requerido = false, completo = false, ayuda = '' } = {}) {
  return `<div class="form-grupo${completo ? ' form-grupo--completo' : ''}">
    <label class="form-label${requerido ? ' form-label--requerido' : ''}" for="${id}">${etiqueta}</label>
    ${control}${ayuda ? `<small class="form-ayuda" id="${id}-ayuda">${ayuda}</small>` : ''}
    <span class="form-error" id="${id}-error" aria-live="polite"></span></div>`;
}
// Límite de caracteres por defecto (coincide con las reglas de Firestore)
const LIMITE = { text: 120, email: 120, tel: 20, search: 120 };
const entrada = (id, tipo = 'text', valor = '', extra = '') => `<input class="form-control" type="${tipo}" id="${id}" name="${id}" value="${esc(valor)}" aria-describedby="${id}-error" ${LIMITE[tipo] && !extra.includes('maxlength') ? `maxlength="${LIMITE[tipo]}"` : ''} ${extra}>`;
const selector = (id, obj, valor, vacio = '') => `<select class="form-control" id="${id}" name="${id}" aria-describedby="${id}-error">${vacio ? `<option value="">${vacio}</option>` : ''}${opciones(obj, valor)}</select>`;
const area = (id, valor = '', ph = '') => `<textarea class="form-control" id="${id}" name="${id}" placeholder="${esc(ph)}" aria-describedby="${id}-error" maxlength="2000">${esc(valor)}</textarea>`;

function ocupado(boton, si, texto = 'Guardando…') {
  if (si) { boton.dataset.t = boton.textContent; boton.textContent = texto; boton.disabled = true; }
  else { boton.textContent = boton.dataset.t || boton.textContent; boton.disabled = false; }
}

/* ==========================================================================
   DIRECTORIO DE VETERINARIAS – catálogos
   ========================================================================== */
const ESPECIALIDADES = {
  // Las 7 más comunes (se muestran primero)
  trauma: ['🩹', 'Trauma (lesión por trauma, choque, atropello, golpe, caída)'],
  dermatologico: ['🧴', 'Dermatológico (piel afectada, zonas sin pelo, sarna, picazón)'],
  gastroenterologia: ['🍽️', 'Gastroenterología (diarreas y vómitos, no defeca, sin apetito)'],
  respiratorio: ['🫁', 'Respiratorio (respiración anormal, tos, estornudos, secreción nasal)'],
  oftalmologico: ['👁️', 'Oftalmológico (ojos afectados, rojos, nublados, con secreción)'],
  urinario: ['💧', 'Tracto urinario y reproductivo (orina de color diferente, no orina, secreciones de color diferente, bultos anormales)'],
  estado_fisico: ['🛏️', 'Estado físico (postrado, caquéxico, débil)'],
  // Más afecciones
  heridas: ['🩸', 'Heridas y quemaduras (cortes, mordeduras, heridas abiertas, quemaduras, gusanos en la herida)'],
  ortopedico: ['🦴', 'Huesos y articulaciones (cojea, fractura, dolor al moverse, no apoya una pata)'],
  neurologico: ['🧠', 'Neurológico (convulsiones, temblores, parálisis, desorientación, cabeza inclinada)'],
  intoxicacion: ['☠️', 'Intoxicación (comió veneno o algo tóxico, babea mucho, convulsiona, pupilas raras)'],
  infeccioso: ['🦠', 'Enfermedades infecciosas (fiebre, moquillo, parvovirus, decaimiento con diarrea o tos)'],
  parasitos: ['🐛', 'Parásitos (pulgas, garrapatas, gusanos en heces, barriga hinchada en cachorros)'],
  oidos: ['👂', 'Oídos (se rasca las orejas, mal olor, sacude la cabeza, secreción)'],
  dental: ['🦷', 'Boca y dientes (mal aliento, encías inflamadas, dientes rotos, no puede masticar)'],
  cardiologico: ['❤️', 'Corazón (se cansa rápido, se desmaya, encías pálidas o moradas, tos de noche)'],
  endocrino: ['⚖️', 'Hormonal o endocrino (toma mucha agua, orina mucho, sube o baja de peso sin razón)'],
  tumores: ['🔬', 'Tumores y masas (bultos que crecen, masas, heridas que no sanan)'],
  parto: ['🍼', 'Parto y recién nacidos (parto difícil, gestación, cachorros o gatitos huérfanos)'],
  comportamiento: ['🐾', 'Comportamiento (agresividad, miedo extremo, ansiedad, se lame sin parar)'],
  exoticos: ['🦜', 'Animales exóticos y silvestres (aves, conejos, cuyes, reptiles, fauna silvestre)'],
  preventivo: ['💉', 'Prevención (vacunas, desparasitación, esterilización, chequeo de rescate)'],
  general: ['🩺', 'Otro problema o chequeo general']
};
/* Fotos de animalitos – Unsplash (licencia gratuita, permite uso comercial).
   Puedes cambiarlas por fotos reales de tus rescates poniendo la ruta del archivo, p. ej. 'img/fotos/luna.jpg'. */
const FOTOS = {
  abrazo:   { src: 'https://images.unsplash.com/photo-1608745250509-01665ff42018', alt: 'Una joven abraza y besa a su perrito blanco', autor: 'Alexander Grey' },
  gatitos:  { src: 'https://images.unsplash.com/photo-1570824104453-508955ab713e', alt: 'Gatitos acurrucados en una canasta', autor: 'The Lucky Neko' },
  gatitos2: { src: 'https://images.unsplash.com/photo-1570824104629-1817c91f7d1d', alt: 'Gatitos de varios colores juntos', autor: 'The Lucky Neko' },
  labrador: { src: 'https://images.unsplash.com/photo-1593991910463-03658d3de800', alt: 'Perro labrador rescatado con correa roja', autor: 'Madeline Bowen' },
  paseo:    { src: 'https://images.unsplash.com/photo-1475954704693-ac6850a71ee0', alt: 'Perrito feliz paseando con correa en el parque', autor: 'Justin Veenema' },
  bano:     { src: 'https://images.unsplash.com/photo-1597603413826-cd1c06b05222', alt: 'Perrita rescatada recibiendo un baño', autor: 'benjamin lehman' }
};
const img = (k, ancho = 800, clase = '', decorativa = false) => {
  const f = FOTOS[k]; const url = /^https?:/.test(f.src) ? `${f.src}?auto=format&fit=crop&w=${ancho}&q=70` : f.src;
  return `<img class="${clase}" src="${url}" alt="${decorativa ? '' : esc(f.alt)}" loading="lazy" decoding="async">`;
};
// Si una foto no carga (sin internet), se oculta sin mostrar un ícono roto
document.addEventListener('error', (e) => { if (e.target.tagName === 'IMG') e.target.classList.add('img-fallida'); }, true);

// Ciudades donde funciona el directorio (agrega más aquí cuando crezca)
const CIUDADES = ['Machala'];
const normal = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();
const AFECCIONES_COMUNES = ['trauma', 'dermatologico', 'gastroenterologia', 'respiratorio', 'oftalmologico', 'urinario', 'estado_fisico'];
const corto = (k) => espTexto(k).replace(/\s*\(.*$/, '');
const detalle = (k) => (espTexto(k).match(/\((.*)\)/) || ['', ''])[1];
const opcionesAfeccion = (sel, permitir = () => true) => {
  const op = ([k, v]) => `<option value="${k}"${k === sel ? ' selected' : ''}>${v[0]} ${esc(corto(k))}</option>`;
  const lista = Object.entries(ESPECIALIDADES).filter(([k]) => permitir(k));
  return `<optgroup label="Más comunes">${lista.filter(([k]) => AFECCIONES_COMUNES.includes(k)).map(op).join('')}</optgroup>
    <optgroup label="Otras afecciones">${lista.filter(([k]) => !AFECCIONES_COMUNES.includes(k)).map(op).join('')}</optgroup>`;
};
const URGENCIA_CASO = { emergencia: '🚨 Emergencia: necesita atención ya', pronto: '⏰ Pronto: hoy o mañana', normal: '📅 Puede esperar unos días' };
const BADGE_URGENCIA = { emergencia: 'alta', pronto: 'media', normal: 'baja' };
// Rangos de presupuesto (USD) pensados para el bolsillo de toda la gente
const PRESUPUESTOS = { 5: 'Hasta $5', 10: 'Hasta $10', 15: 'Hasta $15', 20: 'Hasta $20', 25: 'Hasta $25', 30: 'Hasta $30', 40: 'Hasta $40', 50: 'Hasta $50' };
const opcionesPresupuesto = (sel = '') => Object.entries(PRESUPUESTOS).map(([v, t]) => `<option value="${v}"${v === String(sel) ? ' selected' : ''}>${t}</option>`).join('') + `<option value="50+"${sel === '50+' ? ' selected' : ''}>Más de $50</option>`;
const SOLICITUD = { enviada: 'Enviada', aceptada: 'Aceptada', rechazada: 'No disponible', atendida: 'Atendida', cancelada: 'Cancelada' };
const BADGE_SOLICITUD = { enviada: 'pendiente', aceptada: 'aprobada', rechazada: 'rechazada', atendida: 'completada', cancelada: 'archivado' };
const TIPOS_CUENTA = { publico: 'Rescatista o dueño de mascota', clinica: 'Clínica veterinaria o veterinario independiente', equipo: 'Equipo del refugio' };
const PLANES = { '': 'Sin plan', prueba: 'Prueba gratis', mensual: 'Mensual', anual: 'Anual' };

const espTexto = (k) => (ESPECIALIDADES[k] || ['', k])[1];
const espChip = (k, resaltar = false) => `<span class="chip${resaltar ? ' chip--activo' : ''}"><span aria-hidden="true">${(ESPECIALIDADES[k] || ['🩺'])[0]}</span> ${esc(corto(k))}</span>`;
const numeroWa = (t) => String(t || '').replace(/\D/g, '').replace(/^0/, '593');
const enlaceWa = (t, texto = '') => `https://wa.me/${numeroWa(t)}${texto ? '?text=' + encodeURIComponent(texto) : ''}`;
const dinero = (n) => (n || n === 0) && n !== '' ? '$' + Number(n).toFixed(0) : '—';
function distanciaKm(a, b) {
  const R = 6371, r = (x) => x * Math.PI / 180;
  const dLat = r(b.lat - a.lat), dLng = r(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
let miUbicacion = null;   // { lat, lng } si la persona la compartió

/* ==========================================================================
   PANTALLA DE INGRESO / REGISTRO
   ========================================================================== */
function vistaAcceso(modo = 'ingresar', mensaje = '') {
  const registro = modo === 'registro';
  $('#raiz').innerHTML = `
  <main class="acceso" id="vista">
    <section class="acceso__portada">
      <a class="marca" href="#/buscar"><span class="marca__logo" aria-hidden="true">🐾</span> RescatApp</a>
      <h1>Cada rescate, en buenas manos.</h1>
      <p>Encuentra la veterinaria adecuada para cada caso, envía su ficha médica y lleva el control de rescates y adopciones.</p>
      <ul class="acceso__lista"><li>Veterinarias filtradas por problema, urgencia y presupuesto</li><li>Ficha médica del animal enviada a la clínica</li><li>Historial veterinario y adopciones del refugio</li></ul>
      <div class="acceso__botones"><a class="btn btn--secundario" href="#/registro" data-ir-form>Crear cuenta</a><a class="btn btn--blanco" href="#/ingresar" data-ir-form>Ingresar</a></div>
      <div class="collage" aria-hidden="true">
        <figure class="collage__foto collage__foto--a">${img('abrazo', 560, '', true)}</figure>
        <figure class="collage__foto collage__foto--b">${img('gatitos', 420, '', true)}</figure>
        <figure class="collage__foto collage__foto--c">${img('labrador', 420, '', true)}</figure>
        <span class="collage__sello">❤️ Adopta, no compres</span>
      </div>
    </section>
    <section class="acceso__formulario">
      <div class="tarjeta-acceso">
        ${MODO_DEMO ? `<p class="alerta alerta--advertencia" style="margin-bottom:1rem">Modo demostración: los datos se guardan solo en este navegador.</p>` : ''}
        ${mensaje ? `<p class="alerta alerta--advertencia" style="margin-bottom:1rem">${esc(mensaje)}</p>` : ''}
        <h2>${registro ? 'Crear cuenta' : 'Iniciar sesión'}</h2>
        <p>${registro ? 'Es gratis y toma un minuto.' : 'Ingresa con tu correo y contraseña.'}</p>
        <form novalidate>
          ${registro ? campo('tipo', '¿Quién eres?', selector('tipo', TIPOS_CUENTA, 'publico'), { requerido: true }) : ''}
          ${registro ? campo('nombre', 'Nombre completo', entrada('nombre', 'text', '', 'autocomplete="name"'), { requerido: true }) : ''}
          ${registro ? `<div id="grupo-rol">${campo('rol', 'Mi función en el refugio', selector('rol', { voluntario: 'Voluntario / rescatista', veterinario: 'Veterinario(a)' }, 'voluntario'), { ayuda: 'Las cuentas del equipo deben ser aprobadas por un administrador.' })}</div>` : ''}
          ${registro ? campo('telefono', 'Celular / WhatsApp', entrada('telefono', 'tel', '', 'autocomplete="tel" inputmode="tel" placeholder="0991234567"'), { requerido: true }) : ''}
          ${campo('correo', 'Correo electrónico', entrada('correo', 'email', '', 'autocomplete="email" inputmode="email"'), { requerido: true })}
          ${campo('clave', 'Contraseña', `<div class="clave">${entrada('clave', 'password', '', `autocomplete="${registro ? 'new-password' : 'current-password'}"`)}
              <button type="button" class="enlace-boton" data-ver aria-pressed="false">Mostrar</button></div>`, { requerido: true, ayuda: registro ? 'Mínimo 6 caracteres.' : '' })}
          <button type="submit" class="btn btn--primario btn--bloque btn--lg">${registro ? 'Crear cuenta' : 'Ingresar'}</button>
        </form>
        <div class="enlaces">
          ${registro ? `<span>¿Ya tienes cuenta? <button class="enlace-boton" data-ir="ingresar">Inicia sesión</button></span>`
                     : `<span>¿No tienes cuenta? <button class="enlace-boton" data-ir="registro">Crear una cuenta</button></span>
                        <button class="enlace-boton" data-recuperar>¿Olvidaste tu contraseña?</button>`}
        </div>
      </div>
    </section>
  </main>`;
  const form = $('.tarjeta-acceso form');
  $$('[data-ir]').forEach(b => b.onclick = () => vistaAcceso(b.dataset.ir, mensaje));
  // Botones de la portada: abren el formulario y bajan hasta él (útil en el celular)
  $$('[data-ir-form]').forEach(b => b.onclick = (e) => {
    e.preventDefault();
    const m = b.getAttribute('href').slice(2);
    if (m !== modo) vistaAcceso(m, mensaje);
    const t = $('.tarjeta-acceso'); t.scrollIntoView({ behavior: 'smooth', block: 'start' });
    setTimeout(() => { const f = $(m === 'registro' ? '#tipo' : '#correo'); if (f) f.focus({ preventScroll: true }); }, 400);
  });
  $('[data-ver]').onclick = (e) => { const c = $('#clave'); const ver = c.type === 'password'; c.type = ver ? 'text' : 'password'; e.target.textContent = ver ? 'Ocultar' : 'Mostrar'; e.target.setAttribute('aria-pressed', ver); };
  if (registro) {
    const mostrarRol = () => $('#grupo-rol').classList.toggle('oculto', form.tipo.value !== 'equipo');
    form.tipo.addEventListener('change', mostrarRol); mostrarRol();
  }
  const rec = $('[data-recuperar]');
  if (rec) rec.onclick = async () => {
    const correo = $('#correo').value.trim();
    if (!/^\S+@\S+\.\S+$/.test(correo)) { $('#correo').setAttribute('aria-invalid', 'true'); $('#correo-error').textContent = 'Escribe tu correo para enviarte el enlace.'; $('#correo').focus(); return; }
    try { await api.recuperarClave(correo); avisar('Te enviamos un correo para restablecer la contraseña.'); } catch (e) { avisar(mensajeError(e), 'error'); }
  };
  form.onsubmit = async (e) => {
    e.preventDefault();
    const reglas = { correo: (v) => !v ? 'Escribe tu correo.' : correoOpcional(v), clave: (v) => !v ? 'Escribe tu contraseña.' : registro && v.length < 6 ? 'Debe tener al menos 6 caracteres.' : '' };
    if (registro) { reglas.nombre = (v) => v.length < 3 ? 'Escribe tu nombre completo (o el de la clínica).' : ''; reglas.telefono = telefono(true); }
    if (!validar(form, reglas)) return;
    const btn = $('[type=submit]', form); ocupado(btn, true, registro ? 'Creando cuenta…' : 'Ingresando…');
    try {
      if (registro) await api.registrar({ nombre: form.nombre.value.trim(), email: form.correo.value.trim(), clave: form.clave.value, tipo: form.tipo.value, rol: form.rol.value, telefono: form.telefono.value.trim() });
      else await api.ingresar(form.correo.value.trim(), form.clave.value);
    } catch (err) { ocupado(btn, false); avisar(mensajeError(err), 'error'); $('#clave').focus(); }
  };
  document.title = (registro ? 'Crear cuenta' : 'Iniciar sesión') + ' | RescatApp';
}

function vistaPendiente() {
  $('#raiz').innerHTML = `<main class="acceso__formulario" id="vista" style="min-height:100vh"><div class="tarjeta-acceso" style="text-align:center">
    <div style="font-size:3rem" aria-hidden="true">⏳</div><h2>Tu cuenta espera aprobación</h2>
    <p>Hola ${esc(usuario.nombre)}. Un administrador de ${esc(ORGANIZACION)} debe aprobar tu cuenta del equipo antes de que puedas ver los casos del refugio.</p>
    <div class="acciones-fila" style="justify-content:center"><button class="btn btn--primario" data-recargar>Volver a comprobar</button><a class="btn btn--contorno" href="#/buscar" data-buscar>Buscar veterinaria</a><button class="btn btn--contorno" data-salir>Cerrar sesión</button></div></div></main>`;
  $('[data-recargar]').onclick = () => api.recargarSesion();
  $('[data-salir]').onclick = () => api.salir();
  $('[data-buscar]').onclick = (e) => { e.preventDefault(); dibujarPublico(); location.hash = '#/buscar'; enrutar(); };
}

/* ==========================================================================
   ESTRUCTURA PRINCIPAL (menú lateral, barra superior, pestañas)
   ========================================================================== */
const esEquipo = () => usuario && usuario.tipo === 'equipo' && usuario.aprobado;
const esAdmin = () => esEquipo() && usuario.rol === 'admin';
const esClinica = () => usuario && usuario.tipo === 'clinica';

function menuDelUsuario() {
  if (esClinica()) return {
    lateral: [['bandeja', '📥', 'Casos recibidos'], ['mi-clinica', '🏥', 'Mi clínica'], ['buscar', '🔎', 'Directorio'], ['perfil', '👤', 'Mi perfil']],
    pestanas: [['bandeja', '📥', 'Casos'], ['mi-clinica', '🏥', 'Mi clínica'], ['buscar', '🔎', 'Directorio'], ['perfil', '👤', 'Perfil']],
    boton: ['#/mi-clinica', '✏️ Editar mi clínica']
  };
  if (esEquipo()) return {
    lateral: [['inicio', '📊', 'Inicio'], ['rescates', '🐾', 'Rescates'], ['adopciones', '🏠', 'Adopciones'], ['buscar', '🔎', 'Veterinarias'], ['mis-casos', '📤', 'Casos enviados'],
      ...(esAdmin() ? [['equipo', '👥', 'Equipo'], ['clinicas', '🏥', 'Clínicas']] : []), ['perfil', '👤', 'Mi perfil']],
    pestanas: [['inicio', '📊', 'Inicio'], ['rescates', '🐾', 'Rescates'], ['buscar', '🔎', 'Veterinarias'], ['adopciones', '🏠', 'Adopciones']],
    boton: ['#/rescates/nuevo', '+ Reportar rescate']
  };
  return {
    lateral: [['buscar', '🔎', 'Buscar veterinaria'], ['mis-casos', '📤', 'Mis casos'], ['perfil', '👤', 'Mi perfil']],
    pestanas: [['buscar', '🔎', 'Buscar'], ['mis-casos', '📤', 'Mis casos'], ['perfil', '👤', 'Perfil']],
    boton: ['#/buscar?urgencia=1', '🚨 Tengo una emergencia']
  };
}

function dibujarEstructura() {
  const m = menuDelUsuario();
  const subtitulo = esClinica() ? 'Veterinaria' : esEquipo() ? (ROLES[usuario.rol] || usuario.rol) : 'Rescatista / dueño';
  $('#raiz').innerHTML = `
  <div class="app">
    <aside class="lateral" aria-label="Menú principal">
      <a class="marca" href="#/${m.lateral[0][0]}"><span class="marca__logo" aria-hidden="true">🐾</span><span>RescatApp<br><small style="font-family:var(--fuente-base);font-weight:400;font-size:.75rem;opacity:.85">${esc(ORGANIZACION)}</small></span></a>
      <nav aria-label="Secciones"><ul class="menu">${m.lateral.map(i => `<li><a class="menu__enlace" href="#/${i[0]}" data-sec="${i[0]}"><span class="menu__icono" aria-hidden="true">${i[1]}</span>${i[2]}</a></li>`).join('')}</ul></nav>
      <a class="btn btn--secundario btn--bloque" href="${m.boton[0]}">${m.boton[1]}</a>
      <a class="lateral__usuario" href="#/perfil"><span class="avatar" aria-hidden="true">${esc(iniciales(usuario.nombre))}</span><span>${esc(usuario.nombre)}<small>${esc(subtitulo)}</small></span></a>
    </aside>
    <header class="superior">
      <a class="marca" href="#/${m.lateral[0][0]}"><span class="marca__logo" aria-hidden="true">🐾</span>RescatApp</a>
      <a class="avatar" href="#/perfil" aria-label="Mi perfil">${esc(iniciales(usuario.nombre))}</a>
    </header>
    <main class="principal" id="vista" tabindex="-1"><div class="contenido" id="contenido"></div></main>
    <nav class="pestanas" aria-label="Secciones" style="grid-template-columns:repeat(${m.pestanas.length},1fr)">
      ${m.pestanas.map(i => `<a href="#/${i[0]}" data-sec="${i[0]}"><span aria-hidden="true">${i[1]}</span>${i[2]}</a>`).join('')}
    </nav>
  </div>`;
}

/* Estructura para visitantes sin cuenta (buscador público) */
function dibujarPublico() {
  $('#raiz').innerHTML = `
  <header class="barra-publica">
    <div class="contenido barra-publica__fila">
      <a class="marca" href="#/buscar" aria-label="RescatApp, inicio"><span class="marca__logo" aria-hidden="true">🐾</span><span class="marca__nombre">RescatApp</span></a>
      <div class="acciones-fila"><a class="btn btn--contorno-claro btn--sm" href="#/ingresar">Ingresar</a><a class="btn btn--secundario btn--sm" href="#/registro">Crear cuenta</a></div>
    </div>
  </header>
  <main class="principal principal--publica" id="vista" tabindex="-1"><div class="contenido" id="contenido"></div></main>`;
}

function marcarMenu(sec) {
  $$('[data-sec]').forEach(a => a.dataset.sec === sec ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'));
}

const cargando = () => `<div class="cargando" role="status"><div class="giro" aria-hidden="true"></div>Cargando…</div>`;
const avisoDemo = () => MODO_DEMO ? `<p class="alerta alerta--advertencia aviso-demo">🧪 Modo demostración: los datos se guardan solo en este navegador.</p>` : '';

/* ==========================================================================
   ENRUTADOR
   ========================================================================== */
// Sin cuenta solo se puede ingresar o registrarse; el directorio es solo para usuarios
const RUTAS_PUBLICAS = ['ingresar', 'registro'];
// Cada miembro del equipo ve solo sus casos; la administradora ve todos
const alcance = () => esAdmin() ? null : usuario.uid;
const verAnimal = async (id) => { const a = await api.obtenerAnimal(id); return a && (esAdmin() || a.responsableUid === usuario.uid) ? a : null; };
const rutaInicial = () => !usuario ? 'ingresar' : esClinica() ? 'bandeja' : esEquipo() ? 'inicio' : 'buscar';

async function enrutar() {
  const [ruta, qs] = (location.hash.slice(2) || rutaInicial()).split('?');
  const p = ruta.split('/');
  const params = new URLSearchParams(qs || '');

  // Visitante sin cuenta
  if (!usuario) {
    if (p[0] === 'ingresar' || p[0] === 'registro') return vistaAcceso(p[0], sessionStorage.getItem('rescatapp-motivo') || '');
    if (!RUTAS_PUBLICAS.includes(p[0])) {
      try { sessionStorage.setItem('rescatapp-volver', location.hash); sessionStorage.setItem('rescatapp-motivo', 'Inicia sesión o crea una cuenta gratis para continuar.'); } catch { /* nada */ }
      return vistaAcceso('ingresar', 'Inicia sesión o crea una cuenta gratis para continuar.');
    }
    if (!$('.barra-publica')) dibujarPublico();
  } else if (p[0] === 'ingresar' || p[0] === 'registro') {
    location.replace('#/' + rutaInicial()); return;
  }

  const c = $('#contenido');
  if (!c) return;
  c.innerHTML = cargando();
  window.scrollTo(0, 0);
  try {
    const equipo = esEquipo();
    if (p[0] === 'buscar') await vistaBuscar(c, params);
    else if (p[0] === 'clinica' && p[1]) await vistaClinicaPublica(c, p[1], params);
    else if (p[0] === 'enviar') await vistaEnviarCaso(c, params);
    else if (p[0] === 'mis-casos') await vistaMisCasos(c);
    else if (p[0] === 'caso' && p[1]) await vistaCaso(c, p[1]);
    else if (p[0] === 'perfil') vistaPerfil(c);
    else if (p[0] === 'bandeja' && esClinica()) await vistaBandeja(c, params);
    else if (p[0] === 'mi-clinica' && esClinica()) await vistaMiClinica(c);
    else if (equipo && p[0] === 'inicio') await vistaInicio(c);
    else if (equipo && p[0] === 'rescates' && p[1] === 'nuevo') await vistaFormAnimal(c);
    else if (equipo && p[0] === 'rescates') await vistaRescates(c, params);
    else if (equipo && p[0] === 'animal' && p[2] === 'editar') await vistaFormAnimal(c, p[1]);
    else if (equipo && p[0] === 'animal') await vistaFicha(c, p[1], params.get('tab') || 'datos');
    else if (equipo && p[0] === 'adopciones' && p[1] === 'nueva') await vistaFormAdopcion(c, params.get('animal'));
    else if (equipo && p[0] === 'adopciones') await vistaAdopciones(c, params);
    else if (equipo && p[0] === 'adopcion') await vistaAdopcion(c, p[1]);
    else if (esAdmin() && p[0] === 'equipo') await vistaEquipo(c);
    else if (esAdmin() && p[0] === 'clinicas' && p[1] === 'nueva') await vistaMiClinica(c, 'nueva');
    else if (esAdmin() && p[0] === 'clinicas' && p[1] === 'editar' && p[2]) await vistaMiClinica(c, p[2]);
    else if (esAdmin() && p[0] === 'clinicas') await vistaAdminClinicas(c);
    else c.innerHTML = `<div class="vacio"><span class="vacio__icono" aria-hidden="true">🔍</span><h1>Página no encontrada</h1><p><a href="#/${rutaInicial()}">Volver al inicio</a></p></div>`;
    const sec = { animal: 'rescates', adopcion: 'adopciones', clinica: 'buscar', enviar: 'buscar', caso: esClinica() ? 'bandeja' : 'mis-casos' }[p[0]] || (p[0] === 'rescates' && p[1] === 'nuevo' ? 'nuevo' : p[0]);
    marcarMenu(sec);
    const h1 = $('h1', c); if (h1) document.title = h1.textContent.trim() + ' | RescatApp';
    if (alarma.n) marcarPendientes(alarma.n);
    $('#vista').focus({ preventScroll: true });
  } catch (e) {
    console.error(e);
    c.innerHTML = `<p class="alerta alerta--error">No se pudo cargar la información: ${esc(mensajeError(e))}</p>`;
  }
}

/* ==========================================================================
   INICIO (DASHBOARD)
   ========================================================================== */
async function vistaInicio(c) {
  const [animales, adopciones] = await Promise.all([api.listarAnimales(alcance()), api.listarAdopciones(alcance())]);
  const activos = animales.filter(a => !a.archivado);
  const cuenta = (e) => activos.filter(a => a.estado === e).length;
  const urgentes = activos.filter(a => a.urgencia === 'alta' && a.estado !== 'adoptado');
  const citas = activos.filter(a => a.proximaCita && diasHasta(a.proximaCita) >= 0).sort((a, b) => a.proximaCita.localeCompare(b.proximaCita)).slice(0, 5);
  const pendientes = adopciones.filter(d => d.estado === 'pendiente');
  const recientes = activos.slice(0, 6);
  const hora = new Date().getHours();
  const saludo = hora < 12 ? 'Buenos días' : hora < 19 ? 'Buenas tardes' : 'Buenas noches';

  c.innerHTML = `${avisoDemo()}
  <section class="bienvenida">
    <div class="bienvenida__texto"><h1>${saludo}, ${esc(usuario.nombre.split(' ')[0])} 👋</h1><p>Gracias por cuidar a los peluditos de ${esc(ORGANIZACION)}. Este es el resumen de hoy.</p>
      <a class="btn btn--secundario" href="#/rescates/nuevo">+ Reportar rescate</a></div>
    <figure class="bienvenida__foto" aria-hidden="true">${img('gatitos', 520, '', true)}</figure>
  </section>
  <section class="estadisticas" aria-label="Resumen de casos">
    <a class="estadistica" href="#/rescates?estado=rescatado"><span class="estadistica__icono" aria-hidden="true">🚑</span><div><span class="estadistica__valor">${cuenta('rescatado')}</span><span class="estadistica__texto">Recién rescatados</span></div></a>
    <a class="estadistica estadistica--advertencia" href="#/rescates?estado=tratamiento"><span class="estadistica__icono" aria-hidden="true">💉</span><div><span class="estadistica__valor">${cuenta('tratamiento')}</span><span class="estadistica__texto">En tratamiento</span></div></a>
    <a class="estadistica estadistica--secundario" href="#/rescates?estado=adopcion"><span class="estadistica__icono" aria-hidden="true">🏠</span><div><span class="estadistica__valor">${cuenta('adopcion')}</span><span class="estadistica__texto">En adopción</span></div></a>
    <a class="estadistica estadistica--exito" href="#/rescates?estado=adoptado"><span class="estadistica__icono" aria-hidden="true">❤️</span><div><span class="estadistica__valor">${cuenta('adoptado')}</span><span class="estadistica__texto">Adoptados</span></div></a>
  </section>
  <div class="columnas">
    <div class="pila-grande">
      <section class="panel" aria-labelledby="t-recientes">
        <div class="panel__encabezado"><h2 id="t-recientes">Últimos rescates</h2><a class="btn btn--contorno btn--sm" href="#/rescates">Ver todos</a></div>
        ${recientes.length ? `<table class="tabla"><thead><tr><th>Código</th><th>Animal</th><th>Urgencia</th><th>Estado</th><th>Rescate</th></tr></thead><tbody>
          ${recientes.map(a => `<tr><td data-label="Código">${esc(a.codigo)}</td><td data-label="Animal"><a href="#/animal/${a.id}">${EMOJI[a.especie] || ''} ${esc(a.nombre)}</a></td>
          <td data-label="Urgencia">${badge(a.urgencia, URGENCIAS[a.urgencia])}</td><td data-label="Estado">${badgeEstado(a)}</td><td data-label="Rescate">${fecha(a.fechaRescate)}</td></tr>`).join('')}
        </tbody></table>` : `<div class="vacio"><span class="vacio__icono" aria-hidden="true">🐾</span>Aún no hay rescates. <a href="#/rescates/nuevo">Reporta el primero</a>.</div>`}
      </section>
      <section class="panel" aria-labelledby="t-adop">
        <div class="panel__encabezado"><h2 id="t-adop">Solicitudes de adopción pendientes</h2><a class="btn btn--contorno btn--sm" href="#/adopciones">Ver todas</a></div>
        ${pendientes.length ? `<ul class="lista">${pendientes.slice(0, 5).map(d => `<li><a class="lista__item" href="#/adopcion/${d.id}"><span class="miniatura" aria-hidden="true">🏠</span><span class="lista__texto"><strong>${esc(d.adoptante.nombre)}</strong><small>quiere adoptar a ${esc(d.animalNombre)} · ${fecha(d.creadoEn)}</small></span>${badge('pendiente', 'Pendiente')}</a></li>`).join('')}</ul>`
          : `<div class="vacio">No hay solicitudes pendientes.</div>`}
      </section>
    </div>
    <div class="pila-grande">
      <section class="panel" aria-labelledby="t-urg">
        <div class="panel__encabezado"><h2 id="t-urg">🚨 Casos urgentes</h2></div>
        ${urgentes.length ? `<ul class="lista">${urgentes.map(a => `<li><a class="lista__item" href="#/animal/${a.id}">${foto(a)}<span class="lista__texto"><strong>${esc(a.nombre)}</strong><small>${esc(ESTADOS[a.estado])} · ${esc(a.lugar)}</small></span></a></li>`).join('')}</ul>`
          : `<div class="vacio">Sin casos urgentes. 🎉</div>`}
      </section>
      <section class="panel" aria-labelledby="t-citas">
        <div class="panel__encabezado"><h2 id="t-citas">📅 Próximas citas veterinarias</h2></div>
        ${citas.length ? `<ul class="lista">${citas.map(a => { const d = diasHasta(a.proximaCita); return `<li><a class="lista__item" href="#/animal/${a.id}?tab=historial">${foto(a)}<span class="lista__texto"><strong>${esc(a.nombre)}</strong><small>${fecha(a.proximaCita)} · ${d === 0 ? 'hoy' : d === 1 ? 'mañana' : `en ${d} días`}</small></span></a></li>`; }).join('')}</ul>`
          : `<div class="vacio">No hay citas programadas.</div>`}
      </section>
    </div>
  </div>`;
}

/* ==========================================================================
   LISTADO DE RESCATES
   ========================================================================== */
async function vistaRescates(c, params) {
  const animales = await api.listarAnimales(alcance());
  c.innerHTML = `${avisoDemo()}
  <div class="encabezado-vista"><div><h1>Rescates</h1><p>Todos los animales registrados.</p></div><a class="btn btn--primario" href="#/rescates/nuevo">+ Reportar rescate</a></div>
  <form class="filtros" role="search" aria-label="Filtrar rescates" data-sin-envio>
    <div class="form-grupo form-grupo--busqueda"><label class="form-label" for="f-buscar">Buscar</label><input class="form-control" type="search" id="f-buscar" placeholder="Nombre, código, lugar o raza" value="${esc(params.get('q') || '')}"></div>
    <button type="button" class="btn btn--contorno filtros__boton" aria-expanded="false" aria-controls="filtros-extra">⚙ Filtros</button>
    <div class="filtros__extra" id="filtros-extra">
    <div class="form-grupo"><label class="form-label" for="f-estado">Estado</label><select class="form-control" id="f-estado"><option value="">Todos</option>${opciones(ESTADOS, params.get('estado') || '')}</select></div>
    <div class="form-grupo"><label class="form-label" for="f-especie">Especie</label><select class="form-control" id="f-especie"><option value="">Todas</option>${opciones(ESPECIES, '')}</select></div>
    <div class="form-grupo"><label class="form-label" for="f-urgencia">Urgencia</label><select class="form-control" id="f-urgencia"><option value="">Todas</option>${opciones(URGENCIAS, '')}</select></div>
    <label class="casilla"><input type="checkbox" id="f-archivados"> Ver archivados</label>
    </div>
  </form>
  <p class="resultado" id="resultado" aria-live="polite"></p>
  <div class="grilla" id="tarjetas"></div>`;

  const pintar = () => {
    const q = $('#f-buscar').value.trim().toLowerCase();
    const est = $('#f-estado').value, esp = $('#f-especie').value, urg = $('#f-urgencia').value, arch = $('#f-archivados').checked;
    const lista = animales.filter(a => (arch ? a.archivado : !a.archivado) && (!est || a.estado === est) && (!esp || a.especie === esp) && (!urg || a.urgencia === urg)
      && (!q || [a.nombre, a.codigo, a.lugar, a.raza].join(' ').toLowerCase().includes(q)));
    $('#resultado').textContent = `${lista.length} ${lista.length === 1 ? 'animal encontrado' : 'animales encontrados'}`;
    $('#tarjetas').innerHTML = lista.length ? lista.map(a => `
      <article class="card${a.urgencia === 'alta' && a.estado !== 'adoptado' ? ' card--urgente' : ''}${a.archivado ? ' card--archivada' : ''}">
        <div class="card__imagen card__imagen--${a.especie === 'gato' ? 'gato' : a.especie === 'perro' ? 'perro' : 'otro'}" aria-hidden="true">${a.foto ? `<img src="${a.foto}" alt="">` : EMOJI[a.especie] || '🐾'}</div>
        <div class="card__cuerpo">
          <div class="card__titulo"><h2 style="font-size:var(--texto-lg)"><a class="card__enlace" href="#/animal/${a.id}">${esc(a.nombre)}</a></h2>${badge(a.urgencia, URGENCIAS[a.urgencia])}</div>
          <ul class="card__datos"><li><strong>Código:</strong> ${esc(a.codigo)}</li><li><strong>Especie:</strong> ${esc(ESPECIES[a.especie])}${a.raza ? ' · ' + esc(a.raza) : ''}</li><li><strong>Lugar:</strong> ${esc(a.lugar)}</li><li><strong>Rescate:</strong> ${fecha(a.fechaRescate)}</li></ul>
          <div class="card__etiquetas">${badgeEstado(a)}</div>
        </div>
        <div class="card__pie"><a class="btn btn--primario btn--sm" href="#/animal/${a.id}">Ver ficha</a><a class="btn btn--contorno btn--sm" href="#/animal/${a.id}/editar">Editar</a></div>
      </article>`).join('') : `<div class="vacio" style="grid-column:1/-1"><span class="vacio__icono" aria-hidden="true">🔍</span>No hay animales que coincidan con los filtros.</div>`;
  };
  $$('.filtros input, .filtros select').forEach(el => el.addEventListener('input', pintar));
  const bf = $('.filtros__boton');
  if (params.get('estado')) { bf.setAttribute('aria-expanded', 'true'); $('#filtros-extra').classList.add('abierto'); }
  bf.onclick = () => { const a = bf.getAttribute('aria-expanded') !== 'true'; bf.setAttribute('aria-expanded', a); $('#filtros-extra').classList.toggle('abierto', a); };
  pintar();
}

/* ==========================================================================
   FORMULARIO DE ANIMAL (nuevo / editar)
   ========================================================================== */
async function vistaFormAnimal(c, id) {
  const a = id ? await verAnimal(id) : null;
  if (id && !a) { c.innerHTML = `<p class="alerta alerta--error">El animal no existe.</p>`; return; }
  const v = a || { especie: '', sexo: 'desconocido', urgencia: 'media', estado: 'rescatado', fechaRescate: hoyISO(), rescatista: { nombre: usuario.nombre } };
  const r = v.rescatista || {};
  let fotoActual = v.foto || '';

  c.innerHTML = `
  <nav class="migas" aria-label="Ruta"><a href="#/rescates">Rescates</a>${a ? ` › <a href="#/animal/${a.id}">${esc(a.nombre)}</a>` : ''} › ${a ? 'Editar' : 'Nuevo'}</nav>
  <div class="encabezado-vista"><div><h1>${a ? 'Editar ' + esc(a.nombre) : 'Reportar un rescate'}</h1><p>Los campos con <span class="form-label--requerido"></span> son obligatorios.</p></div></div>
  <form class="formulario" novalidate>
    <h2 class="form-grupo--completo" style="font-size:var(--texto-lg);margin:0">Foto y datos del animal</h2>
    <div class="form-grupo form-grupo--completo">
      <span class="form-label" id="foto-etq">Foto</span>
      <div class="foto-campo">
        <div class="ficha__foto" id="foto-vista" aria-hidden="true"></div>
        <div class="acciones-fila">
          <label class="btn btn--contorno btn--sm" for="foto">📷 ${fotoActual ? 'Cambiar foto' : 'Tomar o subir foto'}<input type="file" id="foto" accept="image/*" aria-labelledby="foto-etq"></label>
          <button type="button" class="btn btn--contorno btn--sm" id="quitar-foto">Quitar foto</button>
        </div>
      </div>
      <small class="form-ayuda">La foto se reduce automáticamente para ahorrar datos.</small>
    </div>
    ${campo('nombre', 'Nombre', entrada('nombre', 'text', v.nombre, 'placeholder="Ej.: Luna" maxlength="40"'), { requerido: true })}
    ${campo('especie', 'Especie', selector('especie', ESPECIES, v.especie, 'Seleccione una opción'), { requerido: true })}
    ${campo('raza', 'Raza', entrada('raza', 'text', v.raza, 'placeholder="Ej.: Mestizo"'))}
    ${campo('sexo', 'Sexo', selector('sexo', SEXOS, v.sexo))}
    ${campo('edad', 'Edad aproximada', entrada('edad', 'text', v.edad, 'placeholder="Ej.: 2 años"'))}
    ${campo('color', 'Color / señas', entrada('color', 'text', v.color, 'placeholder="Ej.: café con mancha blanca"'))}
    ${campo('urgencia', 'Nivel de urgencia', selector('urgencia', URGENCIAS, v.urgencia), { requerido: true })}
    ${campo('estado', 'Estado', selector('estado', ESTADOS, v.estado), { requerido: true })}
    <h2 class="form-grupo--completo" style="font-size:var(--texto-lg);margin:1rem 0 0">Datos del rescate</h2>
    ${campo('lugar', 'Lugar del rescate', entrada('lugar', 'text', v.lugar, 'placeholder="Ej.: Parque Centenario"'), { requerido: true })}
    ${campo('fechaRescate', 'Fecha del rescate', entrada('fechaRescate', 'date', v.fechaRescate, `max="${hoyISO()}"`), { requerido: true })}
    ${campo('resNombre', 'Rescatista', entrada('resNombre', 'text', r.nombre, 'autocomplete="name"'))}
    ${campo('resTelefono', 'Teléfono del rescatista', entrada('resTelefono', 'tel', r.telefono, 'inputmode="tel" placeholder="0991234567"'))}
    ${campo('resCorreo', 'Correo del rescatista', entrada('resCorreo', 'email', r.correo, 'inputmode="email" placeholder="correo@ejemplo.com"'), { completo: true })}
    ${campo('observaciones', 'Observaciones', area('observaciones', v.observaciones, 'Estado de salud, heridas, comportamiento…'), { completo: true })}
    <div class="form-acciones"><a class="btn btn--contorno" href="${a ? '#/animal/' + a.id : '#/rescates'}">Cancelar</a><button type="submit" class="btn btn--primario">${a ? 'Guardar cambios' : 'Registrar rescate'}</button></div>
  </form>`;

  const form = $('form.formulario', c);
  const pintarFoto = () => {
    $('#foto-vista').innerHTML = fotoActual ? `<img src="${fotoActual}" alt="">` : (EMOJI[form.especie.value] || '📷');
    $('#quitar-foto').classList.toggle('oculto', !fotoActual);
  };
  pintarFoto();
  form.especie.addEventListener('change', pintarFoto);
  $('#foto').onchange = async (e) => {
    const f = e.target.files[0]; if (!f) return;
    try { fotoActual = await comprimirFoto(f); pintarFoto(); avisar('Foto lista.'); } catch (err) { avisar(err.message, 'error'); }
  };
  $('#quitar-foto').onclick = () => { fotoActual = ''; $('#foto').value = ''; pintarFoto(); };

  form.onsubmit = async (e) => {
    e.preventDefault();
    const ok = validar(form, {
      nombre: obligatorio('Escribe el nombre del animal (o "Sin nombre").'),
      especie: obligatorio('Selecciona la especie.'),
      lugar: obligatorio('Indica dónde fue rescatado.'),
      fechaRescate: (x) => !x ? 'Indica la fecha del rescate.' : x > hoyISO() ? 'La fecha no puede ser futura.' : '',
      resTelefono: telefono(false), resCorreo: correoOpcional
    });
    if (!ok) return;
    const val = (n) => form.elements[n].value.trim();
    const datos = {
      nombre: val('nombre'), especie: val('especie'), raza: val('raza'), sexo: val('sexo'), edad: val('edad'), color: val('color'),
      urgencia: val('urgencia'), estado: val('estado'), lugar: val('lugar'), fechaRescate: val('fechaRescate'), observaciones: val('observaciones'),
      rescatista: { nombre: val('resNombre'), telefono: val('resTelefono'), correo: val('resCorreo') }, foto: fotoActual
    };
    const btn = $('[type=submit]', form); ocupado(btn, true);
    try {
      if (a) { await api.actualizarAnimal(a.id, datos); avisar('Cambios guardados.'); location.hash = '#/animal/' + a.id; }
      else { const nid = await api.crearAnimal(datos, usuario); avisar(`${datos.nombre} fue registrado.`); location.hash = '#/animal/' + nid; }
    } catch (err) { ocupado(btn, false); avisar(mensajeError(err), 'error'); }
  };
}

/* ==========================================================================
   FICHA DEL ANIMAL (datos, historial veterinario, adopciones)
   ========================================================================== */
async function vistaFicha(c, id, tab) {
  const a = await verAnimal(id);
  if (!a) { c.innerHTML = `<p class="alerta alerta--error">Este caso no existe o no está a tu cargo. <a href="#/rescates">Volver a mis rescates</a></p>`; return; }
  const r = a.rescatista || {};
  const equipo = esAdmin() ? (await api.listarUsuarios()).filter(u => u.tipo !== 'clinica' && u.tipo !== 'publico' && u.aprobado) : [];
  c.innerHTML = `
  <nav class="migas" aria-label="Ruta"><a href="#/rescates">Rescates</a> › ${esc(a.nombre)}</nav>
  <section class="ficha">
    ${foto(a, 'ficha__foto')}
    <div>
      <div class="ficha__titulo"><h1>${esc(a.nombre)}</h1>${badge(a.urgencia, 'Urgencia ' + URGENCIAS[a.urgencia].toLowerCase())}${badgeEstado(a)}</div>
      <p style="color:var(--color-texto-suave)">${esc(a.codigo)} · ${esc(ESPECIES[a.especie])}${a.raza ? ' · ' + esc(a.raza) : ''} · registrado por ${esc(a.creadoPor)}</p>
      ${esAdmin() ? `<div class="form-grupo" style="max-width:320px;margin-top:1rem"><label class="form-label" for="cambiar-responsable">👤 Responsable del caso</label>
        <select class="form-control" id="cambiar-responsable"><option value="">Sin asignar</option>${equipo.map(u => `<option value="${u.uid}"${u.uid === a.responsableUid ? ' selected' : ''}>${esc(u.nombre)}</option>`).join('')}</select>
        <small class="form-ayuda">Solo esa persona (y tú) puede ver este caso.</small></div>` : ''}
      <div class="form-grupo" style="max-width:320px;margin-top:1rem"><label class="form-label" for="cambiar-estado">Cambiar estado</label>
        <select class="form-control" id="cambiar-estado"${a.archivado ? ' disabled' : ''}>${opciones(ESTADOS, a.estado)}</select></div>
      <div class="acciones-fila" style="margin-top:1rem">
        <a class="btn btn--primario" href="#/animal/${a.id}/editar">✏️ Editar</a>
        ${!a.archivado && a.estado !== 'adoptado' ? `<a class="btn btn--secundario" href="#/buscar?animal=${a.id}${a.urgencia === 'alta' ? '&urgencia=1' : ''}">🩺 Enviar a veterinaria</a>` : ''}
        ${a.estado !== 'adoptado' && !a.archivado ? `<a class="btn btn--contorno" href="#/adopciones/nueva?animal=${a.id}">🏠 Solicitud de adopción</a>` : ''}
        <button type="button" class="btn ${a.archivado ? 'btn--contorno' : 'btn--peligro'}" id="archivar">${a.archivado ? '↩ Restaurar' : '🗄 Archivar'}</button>
      </div>
    </div>
  </section>
  <div class="tabs" role="tablist" aria-label="Información del animal">
    <button class="tab" role="tab" id="tab-datos" aria-controls="panel-tab" data-tab="datos">Datos</button>
    <button class="tab" role="tab" id="tab-historial" aria-controls="panel-tab" data-tab="historial">Historial veterinario</button>
    <button class="tab" role="tab" id="tab-adopciones" aria-controls="panel-tab" data-tab="adopciones">Adopciones</button>
  </div>
  <section id="panel-tab" role="tabpanel"></section>`;

  const selResp = $('#cambiar-responsable');
  if (selResp) selResp.onchange = async () => {
    const u = equipo.find(x => x.uid === selResp.value);
    try { await api.actualizarAnimal(a.id, { responsableUid: selResp.value, responsable: u ? u.nombre : '' }); avisar(u ? `Caso asignado a ${u.nombre}.` : 'Caso sin responsable (solo tú lo ves).'); }
    catch (err) { avisar(mensajeError(err), 'error'); }
  };
  $('#cambiar-estado').onchange = async (e) => {
    try { await api.actualizarAnimal(a.id, { estado: e.target.value }); avisar(`Estado actualizado: ${ESTADOS[e.target.value]}.`); vistaFicha(c, id, tab); }
    catch (err) { avisar(mensajeError(err), 'error'); }
  };
  $('#archivar').onclick = async () => {
    const accion = a.archivado ? 'restaurar' : 'archivar';
    if (!await confirmar(`¿${accion[0].toUpperCase() + accion.slice(1)} a ${a.nombre}?`, a.archivado ? 'Volverá a aparecer en la lista de rescates.' : 'Dejará de aparecer en la lista principal, pero no se borra su información.', accion[0].toUpperCase() + accion.slice(1), !a.archivado)) return;
    try { await api.actualizarAnimal(a.id, { archivado: !a.archivado }); avisar(a.archivado ? 'Animal restaurado.' : 'Animal archivado.'); vistaFicha(c, id, tab); }
    catch (err) { avisar(mensajeError(err), 'error'); }
  };

  const abrir = async (t) => {
    tab = t;
    $$('.tab', c).forEach(b => { const sel = b.dataset.tab === t; b.setAttribute('aria-selected', sel); b.tabIndex = sel ? 0 : -1; });
    $('#panel-tab').setAttribute('aria-labelledby', 'tab-' + t);
    const panel = $('#panel-tab');
    if (t === 'datos') {
      const dato = (k, val) => `<div><dt>${k}</dt><dd>${val ? esc(val) : '—'}</dd></div>`;
      panel.innerHTML = `<div class="panel"><div class="panel__cuerpo">
        <dl class="datos">${dato('Sexo', SEXOS[a.sexo])}${dato('Edad', a.edad)}${dato('Color / señas', a.color)}${dato('Lugar del rescate', a.lugar)}${dato('Fecha del rescate', fecha(a.fechaRescate))}
        ${dato('Rescatista', r.nombre)}${dato('Teléfono', r.telefono)}${dato('Correo', r.correo)}${dato('Próxima cita', a.proximaCita ? fecha(a.proximaCita) : '')}</dl>
        <h2 style="font-size:var(--texto-lg);margin-top:1rem">Observaciones</h2><p style="white-space:pre-line">${a.observaciones ? esc(a.observaciones) : 'Sin observaciones.'}</p>
        ${r.telefono ? `<div class="acciones-fila" style="margin-top:1rem"><a class="btn btn--contorno btn--sm" href="tel:${esc(r.telefono)}">📞 Llamar al rescatista</a><a class="btn btn--contorno btn--sm" href="https://wa.me/${esc(r.telefono.replace(/\D/g, '').replace(/^0/, '593'))}" target="_blank" rel="noopener">💬 WhatsApp</a></div>` : ''}
      </div></div>`;
    } else if (t === 'historial') {
      panel.innerHTML = cargando();
      const h = await api.listarHistorial(a.id);
      panel.innerHTML = `<div class="encabezado-vista" style="margin-bottom:1rem"><h2 style="font-size:var(--texto-lg);margin:0">Historial veterinario</h2>
        <button class="btn btn--primario" id="nuevo-registro">+ Agregar registro</button></div>
        ${h.length ? `<ol class="linea-tiempo">${h.map(x => `<li class="evento"><span class="evento__punto" aria-hidden="true">${(TIPOS[x.tipo] || ['📝'])[0]}</span>
          <div class="evento__tarjeta"><div class="evento__cabecera"><strong>${esc((TIPOS[x.tipo] || ['', x.tipo])[1])}</strong><span class="evento__meta">${fecha(x.fecha)}</span></div>
          <p style="white-space:pre-line">${esc(x.descripcion)}</p>
          <p class="evento__meta">${x.veterinario ? '👩‍⚕️ ' + esc(x.veterinario) + ' · ' : ''}Registrado por ${esc(x.registradoPor)}${x.proximaFecha ? ` · Próxima: <strong>${fecha(x.proximaFecha)}</strong>` : ''}</p>
          <button class="enlace-boton" data-borrar="${x.id}" style="color:var(--color-error)">Eliminar</button></div></li>`).join('')}</ol>`
          : `<div class="panel"><div class="vacio"><span class="vacio__icono" aria-hidden="true">🩺</span>Aún no hay registros veterinarios.</div></div>`}`;
      $('#nuevo-registro').onclick = () => modalHistorial(a, () => abrir('historial'));
      $$('[data-borrar]', panel).forEach(b => b.onclick = async () => {
        if (!await confirmar('¿Eliminar este registro?', 'Esta acción no se puede deshacer.', 'Eliminar', true)) return;
        try { await api.eliminarHistorial(a.id, b.dataset.borrar); avisar('Registro eliminado.'); abrir('historial'); } catch (err) { avisar(mensajeError(err), 'error'); }
      });
    } else {
      panel.innerHTML = cargando();
      const ad = (await api.listarAdopciones(alcance())).filter(d => d.animalId === a.id);
      panel.innerHTML = ad.length ? `<div class="pila">${ad.map(tarjetaAdopcion).join('')}</div>`
        : `<div class="panel"><div class="vacio"><span class="vacio__icono" aria-hidden="true">🏠</span>No hay solicitudes de adopción para ${esc(a.nombre)}.</div></div>`;
    }
    history.replaceState(null, '', `#/animal/${a.id}${t === 'datos' ? '' : '?tab=' + t}`);
  };
  $$('.tab', c).forEach(b => {
    b.onclick = () => abrir(b.dataset.tab);
    b.onkeydown = (e) => { // flechas entre pestañas (patrón ARIA)
      const tabs = $$('.tab', c); const i = tabs.indexOf(b);
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { const n = tabs[(i + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length]; n.focus(); n.click(); }
    };
  });
  abrir(['datos', 'historial', 'adopciones'].includes(tab) ? tab : 'datos');
}

function modalHistorial(a, alGuardar) {
  const d = modal(`Nuevo registro – ${a.nombre}`, `<form class="formulario" novalidate>
    ${campo('h-tipo', 'Tipo', selector('h-tipo', TIPOS, 'consulta'), { requerido: true })}
    ${campo('h-fecha', 'Fecha', entrada('h-fecha', 'date', hoyISO(), `max="${hoyISO()}"`), { requerido: true })}
    ${campo('h-desc', 'Descripción', area('h-desc', '', 'Diagnóstico, medicamento, dosis, observaciones…'), { requerido: true, completo: true })}
    ${campo('h-vet', 'Veterinario(a)', entrada('h-vet', 'text', usuario.rol === 'veterinario' ? usuario.nombre : ''))}
    ${campo('h-prox', 'Próxima cita / dosis', entrada('h-prox', 'date', '', `min="${hoyISO()}"`))}
    <div class="form-acciones"><button type="button" class="btn btn--contorno" data-cancelar>Cancelar</button><button type="submit" class="btn btn--primario">Guardar registro</button></div></form>`);
  const form = $('form', d);
  $('[data-cancelar]', d).onclick = () => d.close();
  form.onsubmit = async (e) => {
    e.preventDefault();
    if (!validar(form, {
      'h-fecha': (v) => !v ? 'Indica la fecha.' : v > hoyISO() ? 'No puede ser una fecha futura.' : '',
      'h-desc': (v) => v.length < 5 ? 'Describe brevemente el procedimiento.' : '',
      'h-prox': (v) => v && v < hoyISO() ? 'La próxima cita debe ser hoy o después.' : ''
    })) return;
    const datos = { tipo: form['h-tipo'].value, fecha: form['h-fecha'].value, descripcion: form['h-desc'].value.trim(), veterinario: form['h-vet'].value.trim(), proximaFecha: form['h-prox'].value };
    const btn = $('[type=submit]', form); ocupado(btn, true);
    try {
      await api.agregarHistorial(a.id, datos, usuario);
      // La próxima cita más cercana se guarda en el animal para mostrarla en el inicio
      if (datos.proximaFecha && (!a.proximaCita || a.proximaCita < hoyISO() || datos.proximaFecha < a.proximaCita)) {
        await api.actualizarAnimal(a.id, { proximaCita: datos.proximaFecha }); a.proximaCita = datos.proximaFecha;
      }
      d.close(); avisar('Registro veterinario guardado.'); alGuardar();
    } catch (err) { ocupado(btn, false); avisar(mensajeError(err), 'error'); }
  };
}

/* ==========================================================================
   ADOPCIONES
   ========================================================================== */
const tarjetaAdopcion = (d) => `<a class="adopcion-tarjeta" href="#/adopcion/${d.id}"><span class="miniatura" aria-hidden="true">🏠</span>
  <span class="lista__texto"><strong>${esc(d.adoptante.nombre)} → ${esc(d.animalNombre)}</strong><small>Solicitud del ${fecha(d.creadoEn)} · ${esc(d.adoptante.telefono)}</small></span>
  ${badge(d.estado, ADOPCION[d.estado])}</a>`;

async function vistaAdopciones(c, params) {
  const ad = await api.listarAdopciones(alcance());
  const filtro = params.get('estado') || '';
  c.innerHTML = `${avisoDemo()}
  <div class="encabezado-vista"><div><h1>Adopciones</h1><p>Solicitudes y seguimiento de cada adopción.</p></div><a class="btn btn--primario" href="#/adopciones/nueva">+ Nueva solicitud</a></div>
  <div class="tabs" aria-label="Filtrar por estado">${[['', 'Todas'], ...Object.entries(ADOPCION)].map(([k, t]) => `<a class="tab" href="#/adopciones${k ? '?estado=' + k : ''}" ${filtro === k ? 'aria-current="page" aria-selected="true"' : ''} style="text-decoration:none">${t} (${ad.filter(d => !k || d.estado === k).length})</a>`).join('')}</div>
  ${(() => { const l = ad.filter(d => !filtro || d.estado === filtro); return l.length ? `<div class="pila">${l.map(tarjetaAdopcion).join('')}</div>` : `<div class="panel"><div class="vacio"><span class="vacio__icono" aria-hidden="true">🏠</span>No hay solicitudes ${filtro ? 'con este estado' : 'todavía'}.</div></div>`; })()}`;
}

async function vistaFormAdopcion(c, animalId) {
  const disponibles = (await api.listarAnimales(alcance())).filter(a => !a.archivado && a.estado !== 'adoptado');
  c.innerHTML = `
  <nav class="migas" aria-label="Ruta"><a href="#/adopciones">Adopciones</a> › Nueva solicitud</nav>
  <div class="encabezado-vista"><div><h1>Nueva solicitud de adopción</h1><p>Registra los datos de la persona interesada.</p></div></div>
  ${disponibles.length ? `<form class="formulario" novalidate>
    ${campo('animal', 'Animal', `<select class="form-control" id="animal" name="animal" aria-describedby="animal-error"><option value="">Seleccione un animal</option>${disponibles.map(a => `<option value="${a.id}"${a.id === animalId ? ' selected' : ''}>${esc(a.nombre)} (${esc(a.codigo)}) – ${esc(ESTADOS[a.estado])}</option>`).join('')}</select>`, { requerido: true, completo: true })}
    <h2 class="form-grupo--completo" style="font-size:var(--texto-lg);margin:0">Datos del adoptante</h2>
    ${campo('ad-nombre', 'Nombre completo', entrada('ad-nombre', 'text', '', 'autocomplete="off"'), { requerido: true })}
    ${campo('ad-cedula', 'Cédula', entrada('ad-cedula', 'text', '', 'inputmode="numeric" maxlength="13" placeholder="10 dígitos"'), { requerido: true })}
    ${campo('ad-telefono', 'Teléfono', entrada('ad-telefono', 'tel', '', 'inputmode="tel" placeholder="0991234567"'), { requerido: true })}
    ${campo('ad-correo', 'Correo', entrada('ad-correo', 'email', '', 'inputmode="email"'))}
    ${campo('ad-direccion', 'Dirección', entrada('ad-direccion', 'text'), { requerido: true, completo: true })}
    ${campo('ad-vivienda', 'Tipo de vivienda', selector('ad-vivienda', { 'casa con patio': 'Casa con patio', 'casa sin patio': 'Casa sin patio', departamento: 'Departamento', otro: 'Otro' }, 'casa con patio'))}
    ${campo('ad-mascotas', 'Otras mascotas en casa', entrada('ad-mascotas', 'text', '', 'placeholder="Ej.: 1 gato esterilizado"'))}
    ${campo('ad-motivo', '¿Por qué quiere adoptar?', area('ad-motivo'), { requerido: true, completo: true })}
    <div class="form-acciones"><a class="btn btn--contorno" href="#/adopciones">Cancelar</a><button type="submit" class="btn btn--primario">Registrar solicitud</button></div>
  </form>` : `<div class="panel"><div class="vacio">No hay animales disponibles para adopción. <a href="#/rescates">Ver rescates</a></div></div>`}`;
  const form = $('form.formulario', c); if (!form) return;
  form.onsubmit = async (e) => {
    e.preventDefault();
    if (!validar(form, {
      animal: obligatorio('Selecciona el animal.'),
      'ad-nombre': (v) => v.length < 5 ? 'Escribe nombre y apellido.' : '',
      'ad-cedula': (v) => /^\d{10}(\d{3})?$/.test(v) ? '' : 'La cédula debe tener 10 dígitos (o 13 si es RUC).',
      'ad-telefono': telefono(true), 'ad-correo': correoOpcional,
      'ad-direccion': obligatorio('Escribe la dirección.'),
      'ad-motivo': (v) => v.length < 10 ? 'Cuéntanos un poco más (mínimo 10 caracteres).' : ''
    })) return;
    const an = disponibles.find(x => x.id === form.animal.value);
    const val = (n) => form.elements[n].value.trim();
    const btn = $('[type=submit]', form); ocupado(btn, true);
    try {
      const nid = await api.crearAdopcion({ animalId: an.id, animalNombre: an.nombre,
        adoptante: { nombre: val('ad-nombre'), cedula: val('ad-cedula'), telefono: val('ad-telefono'), correo: val('ad-correo'), direccion: val('ad-direccion') },
        vivienda: val('ad-vivienda'), otrasMascotas: val('ad-mascotas'), motivo: val('ad-motivo') }, usuario);
      avisar('Solicitud registrada.'); location.hash = '#/adopcion/' + nid;
    } catch (err) { ocupado(btn, false); avisar(mensajeError(err), 'error'); }
  };
}

async function vistaAdopcion(c, id) {
  const d = (await api.listarAdopciones(alcance())).find(x => x.id === id);
  if (!d) { c.innerHTML = `<p class="alerta alerta--error">La solicitud no existe. <a href="#/adopciones">Volver</a></p>`; return; }
  const an = await verAnimal(d.animalId);
  const ad = d.adoptante;
  const dato = (k, v) => `<div><dt>${k}</dt><dd>${v ? esc(v) : '—'}</dd></div>`;
  c.innerHTML = `
  <nav class="migas" aria-label="Ruta"><a href="#/adopciones">Adopciones</a> › ${esc(ad.nombre)}</nav>
  <div class="encabezado-vista"><div><h1>Adopción de ${esc(d.animalNombre)}</h1><p>Solicitud del ${fecha(d.creadoEn)} · registrada por ${esc(d.creadoPor)}</p></div>${badge(d.estado, ADOPCION[d.estado])}</div>
  <div class="columnas">
    <div class="pila-grande">
      <section class="panel" aria-labelledby="t-adoptante"><div class="panel__encabezado"><h2 id="t-adoptante">Adoptante</h2></div><div class="panel__cuerpo">
        <dl class="datos">${dato('Nombre', ad.nombre)}${dato('Cédula', ad.cedula)}${dato('Teléfono', ad.telefono)}${dato('Correo', ad.correo)}${dato('Dirección', ad.direccion)}${dato('Vivienda', d.vivienda)}${dato('Otras mascotas', d.otrasMascotas)}</dl>
        <h3 style="font-size:var(--texto-base);margin-top:.5rem">Motivo</h3><p style="white-space:pre-line">${esc(d.motivo)}</p>
        <div class="acciones-fila" style="margin-top:1rem"><a class="btn btn--contorno btn--sm" href="tel:${esc(ad.telefono)}">📞 Llamar</a><a class="btn btn--contorno btn--sm" target="_blank" rel="noopener" href="https://wa.me/${esc(ad.telefono.replace(/\D/g, '').replace(/^0/, '593'))}">💬 WhatsApp</a></div>
      </div></section>
      <section class="panel" aria-labelledby="t-seg"><div class="panel__encabezado"><h2 id="t-seg">Seguimiento</h2></div><div class="panel__cuerpo">
        ${(d.seguimientos || []).length ? `<ol class="linea-tiempo">${d.seguimientos.slice().reverse().map(s => `<li class="evento"><span class="evento__punto" aria-hidden="true">📝</span><div class="evento__tarjeta"><div class="evento__meta">${fecha(s.fecha)}${s.autor ? ' · ' + esc(s.autor) : ''}</div><p style="white-space:pre-line">${esc(s.nota)}</p></div></li>`).join('')}</ol>` : '<p class="vacio" style="padding:1rem">Sin notas de seguimiento.</p>'}
        <form id="form-seg" novalidate style="display:grid;gap:.75rem;margin-top:1rem">
          ${campo('seg-nota', 'Agregar nota', area('seg-nota', '', 'Ej.: Visita domiciliaria, el animal está sano y adaptado.'))}
          <button class="btn btn--contorno" type="submit">Guardar nota</button></form>
      </div></section>
    </div>
    <div class="pila-grande">
      ${an ? `<section class="panel"><a class="lista__item" href="#/animal/${an.id}">${foto(an)}<span class="lista__texto"><strong>${esc(an.nombre)}</strong><small>${esc(an.codigo)} · ${esc(ESTADOS[an.estado])}</small></span></a></section>` : ''}
      <section class="panel" aria-labelledby="t-dec"><div class="panel__encabezado"><h2 id="t-dec">Decisión</h2></div><div class="panel__cuerpo acciones">
        ${d.estado === 'pendiente' ? `<button class="btn btn--primario btn--bloque" data-estado="aprobada">✔ Aprobar solicitud</button><button class="btn btn--peligro btn--bloque" data-estado="rechazada">✖ Rechazar</button>` : ''}
        ${d.estado === 'aprobada' ? `<button class="btn btn--primario btn--bloque" data-estado="completada">❤️ Marcar como entregado</button><button class="btn btn--peligro btn--bloque" data-estado="rechazada">✖ Cancelar adopción</button>` : ''}
        ${d.estado === 'rechazada' ? `<button class="btn btn--contorno btn--bloque" data-estado="pendiente">↩ Volver a pendiente</button>` : ''}
        ${d.estado === 'completada' ? `<p class="alerta alerta--exito">🎉 ¡Adopción completada! ${esc(d.animalNombre)} ya tiene hogar.</p>` : ''}
      </div></section>
    </div>
  </div>`;
  $('.acciones', c).style.display = 'grid'; $('.acciones', c).style.gap = '.75rem';
  $$('[data-estado]', c).forEach(b => b.onclick = async () => {
    const nuevo = b.dataset.estado;
    const textos = { aprobada: ['¿Aprobar la solicitud?', `${ad.nombre} podrá adoptar a ${d.animalNombre}.`], rechazada: ['¿Rechazar la solicitud?', 'Podrás volver a ponerla como pendiente después.'], completada: ['¿Confirmar la entrega?', `${d.animalNombre} pasará a estado "Adoptado".`], pendiente: ['¿Volver a pendiente?', 'La solicitud se revisará otra vez.'] };
    if (!await confirmar(textos[nuevo][0], textos[nuevo][1], 'Confirmar', nuevo === 'rechazada')) return;
    try {
      await api.actualizarAdopcion(d.id, { estado: nuevo });
      if (an && nuevo === 'completada') await api.actualizarAnimal(an.id, { estado: 'adoptado', urgencia: 'baja' });
      if (an && nuevo === 'aprobada' && an.estado !== 'adopcion') await api.actualizarAnimal(an.id, { estado: 'adopcion' });
      avisar(`Solicitud ${ADOPCION[nuevo].toLowerCase()}.`); vistaAdopcion(c, id);
    } catch (err) { avisar(mensajeError(err), 'error'); }
  });
  $('#form-seg').onsubmit = async (e) => {
    e.preventDefault();
    const f = e.target;
    if (!validar(f, { 'seg-nota': (v) => v.length < 3 ? 'Escribe la nota.' : '' })) return;
    try {
      await api.actualizarAdopcion(d.id, { seguimientos: [...(d.seguimientos || []), { fecha: hoyISO(), nota: f['seg-nota'].value.trim(), autor: usuario.nombre }] });
      avisar('Nota guardada.'); vistaAdopcion(c, id);
    } catch (err) { avisar(mensajeError(err), 'error'); }
  };
}

/* ==========================================================================
   EQUIPO (solo administradores) Y PERFIL
   ========================================================================== */
async function vistaEquipo(c) {
  // Solo cuentas del equipo del refugio. Las marcadas con "oculto: true" en
  // Firestore (por ejemplo, la dueña) no se muestran a los demás administradores.
  const us = (await api.listarUsuarios()).filter(u => u.tipo === 'equipo' && (!u.oculto || u.uid === usuario.uid));
  c.innerHTML = `<div class="encabezado-vista"><div><h1>Equipo</h1><p>Aprueba a las personas del refugio que se registran y asigna su rol.</p></div></div>
  <section class="panel"><table class="tabla"><thead><tr><th>Nombre</th><th>Correo</th><th>Rol</th><th>Acceso</th></tr></thead><tbody>
  ${us.map(u => `<tr><td data-label="Nombre">${esc(u.nombre)}</td><td data-label="Correo">${esc(u.email)}</td>
    <td data-label="Rol"><label class="sr-only" for="rol-${u.uid}">Rol de ${esc(u.nombre)}</label><select class="form-control" id="rol-${u.uid}" data-rol="${u.uid}" ${u.uid === usuario.uid ? 'disabled' : ''} style="min-width:150px">${opciones(ROLES, u.rol)}</select></td>
    <td data-label="Acceso">${u.uid === usuario.uid ? badge('aprobada', 'Tú') : `<button class="btn btn--sm ${u.aprobado ? 'btn--contorno' : 'btn--primario'}" data-aprobar="${u.uid}" data-valor="${!u.aprobado}">${u.aprobado ? 'Quitar acceso' : 'Aprobar'}</button>`}</td></tr>`).join('')}
  </tbody></table></section>`;
  $$('[data-aprobar]', c).forEach(b => b.onclick = async () => {
    try { await api.actualizarUsuario(b.dataset.aprobar, { aprobado: b.dataset.valor === 'true' }); avisar('Acceso actualizado.'); vistaEquipo(c); } catch (e) { avisar(mensajeError(e), 'error'); }
  });
  $$('[data-rol]', c).forEach(s => s.onchange = async () => {
    try { await api.actualizarUsuario(s.dataset.rol, { rol: s.value }); avisar('Rol actualizado.'); } catch (e) { avisar(mensajeError(e), 'error'); }
  });
}

function vistaPerfil(c) {
  const tipo = esClinica() ? 'Veterinaria / clínica' : usuario.tipo === 'equipo' ? 'Equipo del refugio – ' + (ROLES[usuario.rol] || usuario.rol) : 'Rescatista o dueño de mascota';
  c.innerHTML = `<div class="encabezado-vista"><div><h1>Mi perfil</h1></div></div>
  <section class="panel" style="max-width:560px"><div class="panel__cuerpo">
    <div style="display:flex;align-items:center;gap:1rem;margin-bottom:1rem"><span class="avatar" style="width:64px;height:64px;font-size:1.5rem" aria-hidden="true">${esc(iniciales(usuario.nombre))}</span>
    <div><h2 style="margin:0">${esc(usuario.nombre)}</h2><p style="color:var(--color-texto-suave)">${esc(usuario.email)}</p></div></div>
    <dl class="datos"><div><dt>Tipo de cuenta</dt><dd>${esc(tipo)}</dd></div><div><dt>Celular</dt><dd>${esc(usuario.telefono || '—')}</dd></div><div><dt>Almacenamiento</dt><dd>${MODO_DEMO ? 'Este navegador (demo)' : 'Nube (Firebase)'}</dd></div></dl>
    ${esAdmin() ? `<a class="btn btn--contorno btn--bloque" href="#/equipo" style="margin-bottom:.75rem">👥 Administrar equipo</a><a class="btn btn--contorno btn--bloque" href="#/clinicas" style="margin-bottom:.75rem">🏥 Administrar clínicas</a>` : ''}
    ${esClinica() ? `<a class="btn btn--contorno btn--bloque" href="#/mi-clinica" style="margin-bottom:.75rem">🏥 Editar mi clínica</a>` : ''}
    <button class="btn btn--peligro btn--bloque" id="salir">Cerrar sesión</button>
  </div></section>`;
  $('#salir').onclick = async () => { if (await confirmar('¿Cerrar sesión?', 'Tendrás que volver a ingresar con tu correo y contraseña.', 'Cerrar sesión')) { await api.salir(); location.hash = '#/buscar'; } };
}

/* ==========================================================================
   BUSCADOR DE VETERINARIAS (público)
   ========================================================================== */
function tarjetaClinica(cl, filtroEsp, animalId, urgente = false, presupuesto = '') {
  const dist = miUbicacion && cl.lat != null && cl.lng != null ? distanciaKm(miUbicacion, cl) : null;
  const esps = (cl.especialidades || []).slice().sort((a, b) => (b === filtroEsp) - (a === filtroEsp));
  const enviar = `#/enviar?clinica=${cl.id}${filtroEsp ? '&problema=' + filtroEsp : ''}${animalId ? '&animal=' + animalId : ''}${urgente ? '&urgencia=1' : ''}${presupuesto ? '&presupuesto=' + presupuesto : ''}`;
  return `<article class="clinica-tarjeta${cl.urgencias24h ? ' clinica-tarjeta--24h' : ''}">
    <div class="clinica-tarjeta__cabecera">
      <span class="miniatura" aria-hidden="true">🏥</span>
      <div class="lista__texto"><h2 class="clinica-tarjeta__nombre"><a class="card__enlace" href="#/clinica/${cl.id}${animalId ? '?animal=' + animalId : ''}">${esc(cl.nombre)}</a></h2>
        <small>📍 ${esc([cl.zona, cl.ciudad].filter(Boolean).join(', '))}${dist != null ? ` · <strong>${dist < 1 ? Math.round(dist * 1000) + ' m' : dist.toFixed(1) + ' km'}</strong>` : ''}</small></div>
    </div>
    <div class="card__etiquetas">${cl.verificada ? badge('adoptado', '✔ Verificada') : ''}${cl.urgencias24h ? badge('alta', '24 horas') : ''}${cl.descuentoRescatados ? badge('baja', 'Descuento a rescatados') : ''}${cl.precioConsulta ? `<span class="badge badge--rescatado">Consulta desde ${dinero(cl.precioConsulta)}</span>` : ''}</div>
    <div class="chips">${esps.slice(0, 6).map(k => espChip(k, k === filtroEsp)).join('')}${esps.length > 6 ? `<span class="chip">+${esps.length - 6}</span>` : ''}</div>
    ${cl.descuentoRescatados ? `<p class="clinica-tarjeta__nota">🐾 ${esc(cl.descuentoRescatados)}</p>` : ''}
    <div class="clinica-tarjeta__acciones">
      ${cl.sinCuenta ? '' : `<a class="btn btn--primario btn--sm" href="${enviar}">📋 Enviar caso</a>`}
      ${cl.whatsapp ? `<a class="btn ${cl.sinCuenta ? 'btn--primario' : 'btn--contorno'} btn--sm" href="${enlaceWa(cl.whatsapp, 'Hola, les escribo desde RescatApp.')}" target="_blank" rel="noopener">💬 WhatsApp</a>` : ''}
      ${cl.telefono ? `<a class="btn btn--contorno btn--sm" href="tel:${esc(cl.telefono)}">📞 Llamar</a>` : ''}
    </div>
  </article>`;
}

async function vistaBuscar(c, params) {
  const clinicas = await api.listarClinicas();
  const animalId = params.get('animal') || '';
  const animal = animalId && esEquipo() ? await verAnimal(animalId) : null;
  const urg = params.get('urgencia') === '1';
  c.innerHTML = `${avisoDemo()}
  <section class="buscador-hero">
    <div class="buscador-hero__texto">
    <span class="etiqueta-suave">🐾 Veterinarias de Machala</span>
    <h1>Encuentra la veterinaria indicada para tu peludito</h1>
    <p>Elige qué tiene, cuánto puedes pagar y te mostramos quién puede atenderlo. Envía el caso con su ficha médica en un minuto.</p>
    <ul class="confianza"><li>✔ Verificadas</li><li>💵 Desde $5</li><li>🚨 Emergencias 24 h</li></ul>
    ${animal ? `<p class="alerta alerta--exito" style="margin-top:1rem">🐾 Buscando veterinaria para <strong>${esc(animal.nombre)}</strong> (${esc(animal.codigo)}). Su ficha médica se adjuntará al enviar el caso.</p>` : ''}
    </div>
    <div class="buscador-hero__fotos" aria-hidden="true">
      <figure class="hero-foto hero-foto--grande">${img('abrazo', 640, '', true)}</figure>
      <figure class="hero-foto hero-foto--chica">${img('gatitos2', 360, '', true)}</figure>
    </div>
  </section>
  <section class="afecciones" aria-labelledby="af-titulo">
    <h2 id="af-titulo">¿Qué tiene la mascota?</h2>
    <p>Toca la opción que más se parezca. Te mostramos las veterinarias que atienden ese problema.</p>
    <div class="form-grupo afecciones__busca"><label class="form-label" for="af-busca">¿No la encuentras? Escribe un síntoma</label>
      <input class="form-control" type="search" id="af-busca" maxlength="60" placeholder="Ej.: cojea, convulsiones, pulgas, no come"></div>
    <div class="afecciones__grilla" id="af-comunes">${AFECCIONES_COMUNES.map(k => ((k, v) => `<button type="button" class="afeccion" data-af="${k}" data-texto="${esc((v[1]).toLowerCase())}" aria-pressed="${params.get('problema') === k}"><span class="afeccion__icono" aria-hidden="true">${v[0]}</span><span>${esc(corto(k))}<small>${esc(detalle(k))}</small></span></button>`)(k, ESPECIALIDADES[k])).join('')}</div>
    <div class="afecciones__grilla afecciones__mas" id="af-mas" ${AFECCIONES_COMUNES.includes(params.get('problema')) || !params.get('problema') ? 'hidden' : ''}>${Object.entries(ESPECIALIDADES).filter(([k]) => !AFECCIONES_COMUNES.includes(k)).map(([k, v]) => ((k, v) => `<button type="button" class="afeccion" data-af="${k}" data-texto="${esc((v[1]).toLowerCase())}" aria-pressed="${params.get('problema') === k}"><span class="afeccion__icono" aria-hidden="true">${v[0]}</span><span>${esc(corto(k))}<small>${esc(detalle(k))}</small></span></button>`)(k, v)).join('')}</div>
    <p class="afecciones__nada" id="af-nada" hidden>No encontramos ese síntoma. Elige <strong>"Otro problema o chequeo general"</strong> y descríbelo al enviar el caso.</p>
    <button type="button" class="btn btn--contorno afecciones__ver" id="af-ver" aria-controls="af-mas" aria-expanded="false">➕ Ver más afecciones (${Object.keys(ESPECIALIDADES).length - AFECCIONES_COMUNES.length})</button>
  </section>
  <form class="filtros filtros--buscador" role="search" aria-label="Filtrar veterinarias" data-sin-envio>
    <div class="form-grupo form-grupo--busqueda"><label class="form-label" for="b-problema">¿Qué afección tiene?</label>
      <select class="form-control" id="b-problema"><option value="">Cualquier afección</option>${opcionesAfeccion(params.get('problema') || '')}</select></div>
    <label class="casilla casilla--urgente"><input type="checkbox" id="b-urgencia"${urg ? ' checked' : ''}> 🚨 Es una emergencia (abiertas 24 h)</label>
    <button type="button" class="btn btn--contorno filtros__boton" aria-expanded="false" aria-controls="b-extra">⚙ Más filtros</button>
    <div class="form-grupo"><label class="form-label" for="b-ciudad">📍 Ciudad</label>
      <select class="form-control" id="b-ciudad">${CIUDADES.map(x => `<option>${esc(x)}</option>`).join('')}</select></div>
    <div class="form-grupo"><label class="form-label" for="b-presupuesto">💵 ¿Cuánto puedes pagar por la consulta?</label>
      <select class="form-control" id="b-presupuesto"><option value="">Cualquier precio</option>${opciones(PRESUPUESTOS, '')}</select></div>
    <div class="filtros__extra" id="b-extra">
    <label class="casilla"><input type="checkbox" id="b-descuento"> 🐾 Con descuento a rescatados</label>
    <label class="casilla"><input type="checkbox" id="b-verificada"> ✔ Solo verificadas</label>
    </div>
    <button type="button" class="btn btn--contorno" id="b-ubicacion">📍 Ordenar por cercanía</button>
  </form>
  <div id="b-alerta"></div>
  <p class="resultado" id="b-resultado" aria-live="polite"></p>
  <div class="grilla-clinicas" id="b-lista"></div>
  ${esClinica() ? '' : `<section class="como-funciona" aria-labelledby="cf-titulo">
    <h2 id="cf-titulo">¿Cómo funciona?</h2>
    <ol class="pasos">
      <li><span class="pasos__num">1</span><strong>Cuéntanos qué tiene</strong><span>Elige la afección o escribe un síntoma.</span></li>
      <li><span class="pasos__num">2</span><strong>Elige la veterinaria</strong><span>Según tu presupuesto y si es emergencia.</span></li>
      <li><span class="pasos__num">3</span><strong>Envía el caso</strong><span>La clínica responde y te escribe por WhatsApp.</span></li>
    </ol>
  </section>
`}`;

  const pintar = () => {
    const esp = $('#b-problema').value, pres = Number($('#b-presupuesto').value || 0), ciu = $('#b-ciudad').value;
    const u = $('#b-urgencia').checked, des = $('#b-descuento').checked, ver = $('#b-verificada').checked;
    let lista = clinicas.filter(x => (!esp || (x.especialidades || []).includes(esp)) && (!pres || !x.precioConsulta || Number(x.precioConsulta) <= pres)
      && (!ciu || normal(x.ciudad) === normal(ciu)) && (!u || x.urgencias24h) && (!des || x.descuentoRescatados) && (!ver || x.verificada));
    if (miUbicacion) lista = lista.map(x => ({ x, d: x.lat != null ? distanciaKm(miUbicacion, x) : 1e9 })).sort((a, b) => a.d - b.d).map(o => o.x);
    else lista.sort((a, b) => (!!b.verificada - !!a.verificada) || (a.nombre || '').localeCompare(b.nombre || ''));
    $('#b-alerta').innerHTML = u ? `<p class="alerta alerta--error" role="status" style="margin-bottom:1rem">🚨 Si el animal no respira, sangra mucho o está inconsciente, <strong>llama directamente</strong> a la clínica más cercana mientras lo trasladas.</p>` : '';
    $('#b-resultado').textContent = `${lista.length} ${lista.length === 1 ? 'veterinaria' : 'veterinarias'} en ${ciu}${esp ? ' para ' + corto(esp) : ''}${pres ? ', consulta hasta $' + pres : ''}`;
    $('#b-lista').innerHTML = lista.length ? lista.map(x => tarjetaClinica(x, esp, animalId, u, pres || '')).join('')
      : `<div class="vacio" style="grid-column:1/-1"><span class="vacio__icono" aria-hidden="true">🔍</span>No encontramos veterinarias con esos filtros. Prueba con menos filtros${u ? ' o llama a la clínica más cercana' : ''}.</div>`;
  };
  $$('.filtros--buscador input, .filtros--buscador select').forEach(el => el.addEventListener('input', pintar));
  const marcarAfeccion = () => $$('.afeccion').forEach(b => b.setAttribute('aria-pressed', b.dataset.af === $('#b-problema').value));
  $('#b-problema').addEventListener('input', marcarAfeccion);
  const mas = $('#af-mas'), ver = $('#af-ver');
  const mostrarMas = (si) => { mas.hidden = !si; ver.setAttribute('aria-expanded', si); ver.textContent = si ? '➖ Ver menos afecciones' : `➕ Ver más afecciones (${mas.children.length})`; };
  mostrarMas(!mas.hidden);
  ver.onclick = () => mostrarMas(mas.hidden);
  const sinTildes = (t) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  $('#af-busca').addEventListener('input', (e) => {
    const q = sinTildes(e.target.value.trim());
    let n = 0;
    $$('.afeccion').forEach(b => { const ok = !q || sinTildes(b.dataset.texto).includes(q); b.hidden = !ok; if (ok) n++; });
    if (q) { mas.hidden = false; ver.hidden = true; } else { ver.hidden = false; mostrarMas(false); }
    $('#af-nada').hidden = n > 0;
  });
  $$('.afeccion').forEach(b => b.onclick = () => {
    $('#b-problema').value = b.getAttribute('aria-pressed') === 'true' ? '' : b.dataset.af;
    marcarAfeccion(); pintar();
    $('#b-resultado').scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
  const bf = $('.filtros--buscador .filtros__boton');
  bf.onclick = () => { const a = bf.getAttribute('aria-expanded') !== 'true'; bf.setAttribute('aria-expanded', a); $('#b-extra').classList.toggle('abierto', a); };
  $('#b-ubicacion').onclick = () => {
    if (!navigator.geolocation) return avisar('Tu navegador no permite obtener la ubicación.', 'error');
    const b = $('#b-ubicacion'); ocupado(b, true, 'Obteniendo ubicación…');
    navigator.geolocation.getCurrentPosition(
      (pos) => { miUbicacion = { lat: pos.coords.latitude, lng: pos.coords.longitude }; ocupado(b, false); b.textContent = '📍 Ordenadas por cercanía'; pintar(); },
      () => { ocupado(b, false); avisar('No se pudo obtener tu ubicación. Revisa el permiso del navegador.', 'error'); },
      { enableHighAccuracy: true, timeout: 10000 });
  };
  pintar();
}

async function vistaClinicaPublica(c, id, params) {
  const cl = await api.obtenerClinica(id);
  if (!cl || (!cl.activa && !(usuario && (usuario.uid === id || esAdmin())))) { c.innerHTML = `<p class="alerta alerta--error">Esta veterinaria no está disponible. <a href="#/buscar">Ver otras veterinarias</a></p>`; return; }
  const animalId = params.get('animal') || '';
  const mapa = cl.lat != null && cl.lng != null ? `https://www.google.com/maps/search/?api=1&query=${cl.lat},${cl.lng}` : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent([cl.nombre, cl.direccion, cl.ciudad].join(', '))}`;
  c.innerHTML = `
  <nav class="migas" aria-label="Ruta"><a href="#/buscar">Veterinarias</a> › ${esc(cl.nombre)}</nav>
  ${!cl.activa ? `<p class="alerta alerta--advertencia" style="margin-bottom:1rem">Vista previa: esta clínica todavía no aparece en el buscador público.</p>` : ''}
  <section class="panel"><div class="panel__cuerpo">
    <div class="ficha__titulo"><h1>${esc(cl.nombre)}</h1>${cl.verificada ? badge('adoptado', '✔ Verificada por RescatApp') : ''}${cl.urgencias24h ? badge('alta', 'Emergencias 24 h') : ''}</div>
    <p style="color:var(--color-texto-suave)">📍 ${esc([cl.direccion, cl.zona, cl.ciudad].filter(Boolean).join(' · '))}</p>
    ${cl.descripcion ? `<p style="margin-top:1rem;white-space:pre-line">${esc(cl.descripcion)}</p>` : ''}
    <dl class="datos">
      <div><dt>Horario</dt><dd>${esc(cl.horario || '—')}</dd></div>
      <div><dt>Consulta desde</dt><dd>${dinero(cl.precioConsulta)}</dd></div>
      <div><dt>Teléfono</dt><dd>${esc(cl.telefono || '—')}</dd></div>
      <div><dt>Rescatados</dt><dd>${esc(cl.descuentoRescatados || 'Sin beneficio publicado')}</dd></div>
    </dl>
    <h2 style="font-size:var(--texto-lg);margin-top:1rem">Afecciones que atiende</h2>
    <div class="chips" style="margin-top:.5rem">${(cl.especialidades || []).map(k => espChip(k)).join('') || '—'}</div>
    <div class="acciones-fila" style="margin-top:1.5rem">
      ${cl.sinCuenta ? '' : `<a class="btn btn--primario" href="#/enviar?clinica=${cl.id}${animalId ? '&animal=' + animalId : ''}">📋 Enviar caso con ficha médica</a>`}
      ${cl.whatsapp ? `<a class="btn btn--contorno" href="${enlaceWa(cl.whatsapp, 'Hola, les escribo desde RescatApp.')}" target="_blank" rel="noopener">💬 WhatsApp</a>` : ''}
      ${cl.telefono ? `<a class="btn btn--contorno" href="tel:${esc(cl.telefono)}">📞 Llamar</a>` : ''}
      <a class="btn btn--contorno" href="${mapa}" target="_blank" rel="noopener">🗺️ Cómo llegar</a>
    </div>
  </div></section>`;
}

/* ==========================================================================
   ENVIAR CASO A UNA CLÍNICA (con ficha médica)
   ========================================================================== */
async function fichaDeAnimal(a) {
  const h = await api.listarHistorial(a.id);
  return {
    codigo: a.codigo, nombre: a.nombre, especie: a.especie, raza: a.raza || '', sexo: a.sexo || '', edad: a.edad || '', color: a.color || '',
    fechaRescate: a.fechaRescate || '', lugar: a.lugar || '', observaciones: a.observaciones || '',
    historial: h.map(x => ({ tipo: x.tipo, fecha: x.fecha, descripcion: x.descripcion, veterinario: x.veterinario || '', proximaFecha: x.proximaFecha || '' }))
  };
}

async function vistaEnviarCaso(c, params) {
  const cl = await api.obtenerClinica(params.get('clinica') || '');
  if (cl && cl.sinCuenta) { c.innerHTML = `<p class="alerta alerta--advertencia">${esc(cl.nombre)} todavía no recibe casos por la app. Escríbele por WhatsApp${cl.whatsapp ? `: <a href="${enlaceWa(cl.whatsapp, 'Hola, les escribo desde RescatApp.')}" target="_blank" rel="noopener">${esc(cl.whatsapp)}</a>` : ''} o <a href="#/buscar">elige otra veterinaria</a>.</p>`; return; }
  if (!cl || !cl.activa) { c.innerHTML = `<p class="alerta alerta--error">Elige primero una veterinaria disponible. <a href="#/buscar">Buscar veterinarias</a></p>`; return; }
  const animales = esEquipo() ? (await api.listarAnimales(alcance())).filter(a => !a.archivado && a.estado !== 'adoptado') : [];
  let animal = params.get('animal') ? animales.find(a => a.id === params.get('animal')) : null;
  let fotoActual = animal?.foto || '';
  const problema = params.get('problema') || '';

  c.innerHTML = `
  <nav class="migas" aria-label="Ruta"><a href="#/buscar">Veterinarias</a> › <a href="#/clinica/${cl.id}">${esc(cl.nombre)}</a> › Enviar caso</nav>
  <div class="encabezado-vista"><div><h1>Enviar caso a ${esc(cl.nombre)}</h1><p>La clínica verá esta ficha y te responderá si puede recibir al animal.</p></div></div>
  <form class="formulario" novalidate>
    ${animales.length ? campo('animal', 'Animal del refugio (adjunta su ficha e historial)', `<select class="form-control" id="animal" name="animal"><option value="">No es un animal del refugio</option>${animales.map(a => `<option value="${a.id}"${animal && a.id === animal.id ? ' selected' : ''}>${esc(a.nombre)} (${esc(a.codigo)})</option>`).join('')}</select>`, { completo: true }) : ''}
    <div id="aviso-ficha" class="form-grupo--completo"></div>
    ${!esEquipo() ? campo('remitente', 'Soy', selector('remitente', { rescatista: 'Rescatista (el animal no tiene dueño)', dueno: 'Dueño(a) de la mascota' }, 'rescatista'), { completo: true }) : ''}
    <h2 class="form-grupo--completo" style="font-size:var(--texto-lg);margin:0">Datos del animal</h2>
    ${campo('m-nombre', 'Nombre', entrada('m-nombre', 'text', animal?.nombre || '', 'placeholder="Ej.: Toby (o “Sin nombre”)"'), { requerido: true })}
    ${campo('m-especie', 'Especie', selector('m-especie', ESPECIES, animal?.especie || '', 'Seleccione'), { requerido: true })}
    ${campo('m-edad', 'Edad aproximada', entrada('m-edad', 'text', animal?.edad || '', 'placeholder="Ej.: 3 años"'))}
    ${campo('m-peso', 'Peso aproximado (kg)', entrada('m-peso', 'number', '', 'min="0" step="0.1" inputmode="decimal"'))}
    <h2 class="form-grupo--completo" style="font-size:var(--texto-lg);margin:1rem 0 0">¿Qué le pasa?</h2>
    ${campo('problema', 'Afección', `<select class="form-control" id="problema" name="problema" aria-describedby="problema-error"><option value="">Seleccione</option>${opcionesAfeccion(problema, (x) => (cl.especialidades || []).includes(x) || x === 'general')}</select>`, { requerido: true })}
    ${campo('urgencia', 'Urgencia', selector('urgencia', URGENCIA_CASO, params.get('urgencia') === '1' ? 'emergencia' : 'pronto'), { requerido: true })}
    ${campo('sintomas', 'Síntomas y desde cuándo', area('sintomas', animal?.observaciones || '', 'Ej.: Desde ayer no come, vomita y está muy decaído.'), { requerido: true, completo: true })}
    ${campo('antecedentes', 'Antecedentes (vacunas, medicamentos, alergias, enfermedades)', area('antecedentes', '', 'Ej.: Vacunado contra la rabia en 2025. Sin alergias conocidas.'), { completo: true })}
    ${campo('presupuesto', 'Presupuesto aproximado', `<select class="form-control" id="presupuesto" name="presupuesto" aria-describedby="presupuesto-ayuda"><option value="">Prefiero no decir</option>${opcionesPresupuesto(params.get('presupuesto') || '')}</select>`, { ayuda: 'Ayuda a la clínica a proponerte opciones según lo que puedes pagar.' })}
    ${campo('contacto', 'Tu celular / WhatsApp', entrada('contacto', 'tel', usuario.telefono || '', 'inputmode="tel" placeholder="0991234567"'), { requerido: true })}
    <div class="form-grupo form-grupo--completo">
      <span class="form-label" id="foto-etq">Foto del animal o de la lesión</span>
      <div class="foto-campo"><div class="ficha__foto" id="foto-vista" aria-hidden="true"></div>
        <div class="acciones-fila"><label class="btn btn--contorno btn--sm" for="foto">📷 Tomar o subir foto<input type="file" id="foto" accept="image/*" aria-labelledby="foto-etq"></label>
        <button type="button" class="btn btn--contorno btn--sm" id="quitar-foto">Quitar foto</button></div></div>
    </div>
    <p class="form-grupo--completo alerta alerta--advertencia">Al enviar, compartes estos datos y tu número de contacto con ${esc(cl.nombre)} para que pueda atender el caso.</p>
    <div class="form-acciones"><a class="btn btn--contorno" href="#/clinica/${cl.id}">Cancelar</a><button type="submit" class="btn btn--primario">📤 Enviar caso</button></div>
  </form>`;

  const form = $('form.formulario', c);
  const pintarFoto = () => { $('#foto-vista').innerHTML = fotoActual ? `<img src="${fotoActual}" alt="">` : '📷'; $('#quitar-foto').classList.toggle('oculto', !fotoActual); };
  const pintarFicha = async () => {
    const caja = $('#aviso-ficha');
    if (!animal) { caja.innerHTML = ''; return; }
    const h = await api.listarHistorial(animal.id);
    caja.innerHTML = `<p class="alerta alerta--exito">📎 Se adjuntará la ficha de <strong>${esc(animal.nombre)}</strong> con ${h.length} ${h.length === 1 ? 'registro' : 'registros'} del historial veterinario.</p>`;
  };
  pintarFoto(); pintarFicha();
  $('#foto').onchange = async (e) => { const f = e.target.files[0]; if (!f) return; try { fotoActual = await comprimirFoto(f, 560, 0.7); pintarFoto(); } catch (err) { avisar(err.message, 'error'); } };
  $('#quitar-foto').onclick = () => { fotoActual = ''; $('#foto').value = ''; pintarFoto(); };
  if (form.animal) form.animal.onchange = () => {
    animal = animales.find(a => a.id === form.animal.value) || null;
    if (animal) { form['m-nombre'].value = animal.nombre; form['m-especie'].value = animal.especie; form['m-edad'].value = animal.edad || ''; if (!form.sintomas.value) form.sintomas.value = animal.observaciones || ''; if (animal.foto) { fotoActual = animal.foto; pintarFoto(); } }
    pintarFicha();
  };

  form.onsubmit = async (e) => {
    e.preventDefault();
    if (!validar(form, {
      'm-nombre': obligatorio('Escribe el nombre (o “Sin nombre”).'), 'm-especie': obligatorio('Selecciona la especie.'),
      problema: obligatorio('Selecciona la afección.'), sintomas: (v) => v.length < 10 ? 'Describe los síntomas (mínimo 10 caracteres).' : '',
      contacto: telefono(true)
    })) return;
    const v = (n) => form.elements[n] ? form.elements[n].value.trim() : '';
    const btn = $('[type=submit]', form); ocupado(btn, true, 'Enviando…');
    try {
      const datos = {
        clinicaId: cl.id, clinicaNombre: cl.nombre, clinicaWhatsapp: cl.whatsapp || cl.telefono || '',
        remitenteNombre: usuario.nombre, remitenteEmail: usuario.email, remitenteTelefono: v('contacto'),
        tipoRemitente: esEquipo() ? 'refugio' : v('remitente'), organizacion: esEquipo() ? ORGANIZACION : '',
        mascota: { nombre: v('m-nombre'), especie: v('m-especie'), edad: v('m-edad'), peso: v('m-peso') },
        problema: v('problema'), urgencia: v('urgencia'), sintomas: v('sintomas'), antecedentes: v('antecedentes'),
        presupuesto: v('presupuesto'), foto: fotoActual, animalId: animal ? animal.id : '', ficha: animal ? await fichaDeAnimal(animal) : null
      };
      const sid = await api.crearSolicitud(datos, usuario);
      avisar('Caso enviado a ' + cl.nombre + '.');
      location.hash = '#/caso/' + sid + '?nuevo=1';
    } catch (err) { ocupado(btn, false); avisar(mensajeError(err), 'error'); }
  };
}

/* ==========================================================================
   CASOS: enviados (rescatista / refugio) y recibidos (clínica)
   ========================================================================== */
const tarjetaCaso = (s, paraClinica) => `<a class="adopcion-tarjeta" href="#/caso/${s.id}">
  ${s.foto ? `<span class="miniatura" aria-hidden="true"><img src="${s.foto}" alt=""></span>` : `<span class="miniatura" aria-hidden="true">${EMOJI[s.mascota?.especie] || '🐾'}</span>`}
  <span class="lista__texto"><strong>${esc(s.mascota?.nombre || 'Sin nombre')} · ${esc(espTexto(s.problema).split(' (')[0])}</strong>
    <small>${paraClinica ? 'De ' + esc(s.remitenteNombre) + (s.organizacion ? ' (' + esc(s.organizacion) + ')' : '') : 'Para ' + esc(s.clinicaNombre)} · ${fecha(s.creadoEn)}</small>
    <span class="card__etiquetas" style="margin-top:.35rem">${badge(BADGE_URGENCIA[s.urgencia] || 'media', (URGENCIA_CASO[s.urgencia] || '').split(':')[0].replace(/^\S+\s/, ''))}${s.ficha ? badge('rescatado', 'Con ficha médica') : ''}</span></span>
  ${badge(BADGE_SOLICITUD[s.estado], SOLICITUD[s.estado])}</a>`;

async function vistaMisCasos(c) {
  const lista = await api.listarSolicitudesEnviadas(usuario.uid);
  c.innerHTML = `${avisoDemo()}<div class="encabezado-vista"><div><h1>${esEquipo() ? 'Casos enviados a veterinarias' : 'Mis casos'}</h1><p>Revisa si la clínica aceptó tu caso y su respuesta.</p></div><a class="btn btn--primario" href="#/buscar">🔎 Buscar veterinaria</a></div>
  ${lista.length ? `<div class="pila">${lista.map(s => tarjetaCaso(s, false)).join('')}</div>` : `<div class="panel"><div class="vacio"><span class="vacio__icono" aria-hidden="true">📤</span>Todavía no has enviado casos. <a href="#/buscar">Busca una veterinaria</a> y envía el primero.</div></div>`}`;
}

async function vistaBandeja(c, params) {
  const [perfilClinica, lista] = await Promise.all([api.obtenerClinica(usuario.uid), api.listarSolicitudesRecibidas(usuario.uid)]);
  const filtro = params.get('estado') || 'enviada';
  const orden = { emergencia: 0, pronto: 1, normal: 2 };
  const vis = lista.filter(s => filtro === 'todas' || s.estado === filtro).sort((a, b) => filtro === 'enviada' ? (orden[a.urgencia] - orden[b.urgencia]) || b.creadoEn.localeCompare(a.creadoEn) : 0);
  const n = (e) => lista.filter(s => e === 'todas' || s.estado === e).length;
  c.innerHTML = `${avisoDemo()}
  ${!perfilClinica ? `<p class="alerta alerta--advertencia" style="margin-bottom:1rem">👋 Bienvenida. Primero <a href="#/mi-clinica"><strong>completa el perfil de tu clínica</strong></a> para aparecer en el buscador.</p>`
    : !perfilClinica.activa ? `<p class="alerta alerta--advertencia" style="margin-bottom:1rem">⏳ Tu clínica todavía no aparece en el buscador. Se publicará cuando el equipo de RescatApp active tu suscripción.</p>` : ''}
  <div class="encabezado-vista"><div><h1>Casos recibidos</h1><p>Animales que rescatistas y dueños quieren traer a tu clínica.</p></div></div>
  ${panelAlarma()}
  <div class="tabs" aria-label="Filtrar por estado">${[['enviada', 'Nuevos'], ['aceptada', 'Aceptados'], ['atendida', 'Atendidos'], ['todas', 'Todos']].map(([k, t]) => `<a class="tab" href="#/bandeja?estado=${k}" ${filtro === k ? 'aria-current="page" aria-selected="true"' : ''} style="text-decoration:none">${t} (${n(k)})</a>`).join('')}</div>
  ${vis.length ? `<div class="pila">${vis.map(s => tarjetaCaso(s, true)).join('')}</div>` : `<div class="panel"><div class="vacio"><span class="vacio__icono" aria-hidden="true">📥</span>No hay casos ${filtro === 'enviada' ? 'nuevos' : 'en esta sección'}.</div></div>`}`;
  conectarPanelAlarma(c, () => vistaBandeja(c, params));
}

async function vistaCaso(c, id) {
  const s = await api.obtenerSolicitud(id);
  if (!s) { c.innerHTML = `<p class="alerta alerta--error">El caso no existe o no tienes acceso.</p>`; return; }
  const soyClinica = usuario.uid === s.clinicaId;
  const m = s.mascota || {};
  const f = s.ficha;
  const nuevo = /nuevo=1/.test(location.hash);
  const mensajeWa = `Hola, soy ${s.remitenteNombre}. Les envié por RescatApp el caso de ${m.nombre || 'un animal'} (${espTexto(s.problema)}). ${s.urgencia === 'emergencia' ? '¡Es una EMERGENCIA! ' : ''}¿Pueden recibirlo?`;
  c.innerHTML = `
  <nav class="migas" aria-label="Ruta"><a href="#/${soyClinica ? 'bandeja' : 'mis-casos'}">${soyClinica ? 'Casos recibidos' : esEquipo() ? 'Casos enviados' : 'Mis casos'}</a> › ${esc(m.nombre || 'Caso')}</nav>
  ${nuevo && !soyClinica ? `<div class="alerta alerta--exito" style="margin-bottom:1rem">✔ Caso enviado. Para que la clínica lo vea más rápido, avísale por WhatsApp. <a class="btn btn--primario btn--sm" style="margin-left:.5rem" target="_blank" rel="noopener" href="${enlaceWa(s.clinicaWhatsapp, mensajeWa)}">💬 Avisar a la clínica</a></div>` : ''}
  <div class="encabezado-vista"><div><h1>${esc(m.nombre || 'Sin nombre')} · ${esc(espTexto(s.problema).split(' (')[0])}</h1>
    <p>${soyClinica ? 'Enviado por ' + esc(s.remitenteNombre) + (s.organizacion ? ' – ' + esc(s.organizacion) : '') : 'Enviado a ' + esc(s.clinicaNombre)} · ${fecha(s.creadoEn)}</p></div>
    ${badge(BADGE_SOLICITUD[s.estado], SOLICITUD[s.estado])}</div>
  ${s.respuesta ? `<p class="alerta ${s.estado === 'rechazada' ? 'alerta--advertencia' : 'alerta--exito'}" style="margin-bottom:1.5rem">💬 <strong>Respuesta de la clínica:</strong> ${esc(s.respuesta)}</p>` : ''}
  <div class="columnas">
    <div class="pila-grande">
      <section class="panel" aria-labelledby="t-caso"><div class="panel__encabezado"><h2 id="t-caso">Ficha del caso</h2>${badge(BADGE_URGENCIA[s.urgencia] || 'media', (URGENCIA_CASO[s.urgencia] || '').replace(/^\S+\s/, '').split(':')[0])}</div>
        <div class="panel__cuerpo">
          ${s.foto ? `<div class="ficha__foto" style="max-width:320px;margin-bottom:1rem"><img src="${s.foto}" alt="Foto de ${esc(m.nombre || 'el animal')}"></div>` : ''}
          <dl class="datos"><div><dt>Especie</dt><dd>${esc(ESPECIES[m.especie] || m.especie || '—')}</dd></div><div><dt>Edad</dt><dd>${esc(m.edad || '—')}</dd></div><div><dt>Peso</dt><dd>${m.peso ? esc(m.peso) + ' kg' : '—'}</dd></div>
            <div><dt>Afección</dt><dd>${esc(espTexto(s.problema))}</dd></div><div><dt>Presupuesto</dt><dd>${!s.presupuesto ? 'No indicado' : s.presupuesto === '50+' ? 'Más de $50' : 'Hasta $' + esc(s.presupuesto)}</dd></div>
            <div><dt>Remitente</dt><dd>${esc({ rescatista: 'Rescatista', dueno: 'Dueño(a)', refugio: 'Refugio' }[s.tipoRemitente] || '—')}</dd></div></dl>
          <h3 style="font-size:var(--texto-base)">Síntomas</h3><p style="white-space:pre-line">${esc(s.sintomas)}</p>
          ${s.antecedentes ? `<h3 style="font-size:var(--texto-base);margin-top:.75rem">Antecedentes</h3><p style="white-space:pre-line">${esc(s.antecedentes)}</p>` : ''}
        </div></section>
      ${f ? `<section class="panel" aria-labelledby="t-ficha"><div class="panel__encabezado"><h2 id="t-ficha">📎 Ficha médica del refugio – ${esc(f.codigo)}</h2></div><div class="panel__cuerpo">
          <dl class="datos"><div><dt>Raza</dt><dd>${esc(f.raza || '—')}</dd></div><div><dt>Sexo</dt><dd>${esc(SEXOS[f.sexo] || '—')}</dd></div><div><dt>Rescatado</dt><dd>${fecha(f.fechaRescate)}</dd></div><div><dt>Lugar</dt><dd>${esc(f.lugar || '—')}</dd></div></dl>
          ${f.observaciones ? `<p style="white-space:pre-line">${esc(f.observaciones)}</p>` : ''}
          <h3 style="font-size:var(--texto-base);margin-top:1rem">Historial veterinario</h3>
          ${f.historial.length ? `<ol class="linea-tiempo" style="margin-top:.75rem">${f.historial.map(x => `<li class="evento"><span class="evento__punto" aria-hidden="true">${(TIPOS[x.tipo] || ['📝'])[0]}</span><div class="evento__tarjeta"><div class="evento__cabecera"><strong>${esc((TIPOS[x.tipo] || ['', x.tipo])[1])}</strong><span class="evento__meta">${fecha(x.fecha)}</span></div><p style="white-space:pre-line">${esc(x.descripcion)}</p>${x.veterinario ? `<p class="evento__meta">👩‍⚕️ ${esc(x.veterinario)}</p>` : ''}</div></li>`).join('')}</ol>` : '<p class="evento__meta">Sin registros veterinarios.</p>'}
        </div></section>` : ''}
    </div>
    <div class="pila-grande">
      <section class="panel" aria-labelledby="t-contacto"><div class="panel__encabezado"><h2 id="t-contacto">Contacto</h2></div><div class="panel__cuerpo">
        ${soyClinica ? `<p><strong>${esc(s.remitenteNombre)}</strong><br>${esc(s.remitenteTelefono)}<br>${esc(s.remitenteEmail || '')}</p>
          <div class="pila" style="margin-top:1rem"><a class="btn btn--primario btn--bloque" target="_blank" rel="noopener" href="${enlaceWa(s.remitenteTelefono, `Hola ${s.remitenteNombre}, le escribimos de ${s.clinicaNombre} por el caso de ${m.nombre || 'su animal'} que nos envió por RescatApp.`)}">💬 WhatsApp</a><a class="btn btn--contorno btn--bloque" href="tel:${esc(s.remitenteTelefono)}">📞 Llamar (${esc(s.remitenteTelefono)})</a></div>`
        : `<p><strong>${esc(s.clinicaNombre)}</strong></p>
          <div class="pila" style="margin-top:1rem">${s.clinicaWhatsapp ? `<a class="btn btn--primario btn--bloque" target="_blank" rel="noopener" href="${enlaceWa(s.clinicaWhatsapp, mensajeWa)}">💬 WhatsApp a la clínica</a><a class="btn btn--contorno btn--bloque" href="tel:${esc(s.clinicaWhatsapp)}">📞 Llamar (${esc(s.clinicaWhatsapp)})</a>` : ''}<a class="btn btn--contorno btn--bloque" href="#/clinica/${s.clinicaId}">Ver clínica</a></div>`}
      </div></section>
      <section class="panel" aria-labelledby="t-acc"><div class="panel__encabezado"><h2 id="t-acc">${soyClinica ? 'Responder' : 'Estado'}</h2></div><div class="panel__cuerpo pila">
        ${soyClinica && s.estado === 'enviada' ? `<button class="btn btn--primario btn--bloque" data-resp="aceptada">✔ Aceptar caso</button><button class="btn btn--peligro btn--bloque" data-resp="rechazada">✖ No podemos atenderlo</button>` : ''}
        ${soyClinica && s.estado === 'aceptada' ? `<button class="btn btn--primario btn--bloque" data-resp="atendida">🩺 Marcar como atendido</button>` : ''}
        ${!soyClinica && s.estado === 'enviada' ? `<p class="evento__meta">Esperando respuesta de la clínica.</p><button class="btn btn--contorno btn--bloque" data-cancelar>Cancelar envío</button>` : ''}
        ${!soyClinica && s.estado === 'rechazada' ? `<a class="btn btn--primario btn--bloque" href="#/buscar?problema=${esc(s.problema)}${s.animalId ? '&animal=' + s.animalId : ''}">🔎 Buscar otra veterinaria</a>` : ''}
        ${['atendida', 'cancelada'].includes(s.estado) || (soyClinica && s.estado === 'rechazada') || (!soyClinica && s.estado === 'aceptada') ? `<p>Estado: ${badge(BADGE_SOLICITUD[s.estado], SOLICITUD[s.estado])}</p>` : ''}
      </div></section>
    </div>
  </div>`;
  $$('[data-resp]', c).forEach(b => b.onclick = () => {
    const nuevoEstado = b.dataset.resp;
    const textos = { aceptada: ['Aceptar caso', 'Mensaje para el remitente', 'Ej.: Tráigalo hoy antes de las 18:00. Pregunte por la Dra. Vélez.'], rechazada: ['No podemos atenderlo', 'Motivo (opcional)', 'Ej.: No tenemos cupo hoy; le sugerimos la clínica 24 h del centro.'], atendida: ['Marcar como atendido', 'Nota final (opcional)', 'Ej.: Paciente atendido y dado de alta.'] }[nuevoEstado];
    const d = modal(textos[0], `<form novalidate style="display:grid;gap:1rem">${campo('resp', textos[1], area('resp', '', textos[2]))}
      <div class="form-acciones"><button type="button" class="btn btn--contorno" data-no>Volver</button><button type="submit" class="btn ${nuevoEstado === 'rechazada' ? 'btn--peligro' : 'btn--primario'}">${textos[0]}</button></div></form>`);
    $('[data-no]', d).onclick = () => d.close();
    $('form', d).onsubmit = async (e) => {
      e.preventDefault();
      const texto = $('#resp', d).value.trim();
      try { await api.actualizarSolicitud(s.id, { estado: nuevoEstado, respuesta: texto || s.respuesta || '' }); d.close(); avisar('Respuesta guardada. Avísale también por WhatsApp.'); vistaCaso(c, id); }
      catch (err) { avisar(mensajeError(err), 'error'); }
    };
  });
  const cancelar = $('[data-cancelar]', c);
  if (cancelar) cancelar.onclick = async () => {
    if (!await confirmar('¿Cancelar el envío?', 'La clínica ya no verá este caso como pendiente.', 'Cancelar envío', true)) return;
    try { await api.actualizarSolicitud(s.id, { estado: 'cancelada' }); avisar('Envío cancelado.'); vistaCaso(c, id); } catch (err) { avisar(mensajeError(err), 'error'); }
  };
}

/* ==========================================================================
   MI CLÍNICA (perfil editable por la veterinaria)
   ========================================================================== */
// adminId: undefined → la clínica edita su propio perfil · 'nueva' o un id → el administrador agrega/edita una veterinaria
async function vistaMiClinica(c, adminId) {
  const modoAdmin = adminId !== undefined;
  let cl;
  if (!modoAdmin) cl = await api.obtenerClinica(usuario.uid) || { nombre: usuario.nombre, telefono: usuario.telefono, whatsapp: usuario.telefono, ciudad: 'Machala', especialidades: ['general'] };
  else if (adminId === 'nueva') cl = { ciudad: 'Machala', especialidades: ['general'], activa: true };
  else {
    cl = await api.obtenerClinica(adminId);
    if (!cl || !cl.sinCuenta) { c.innerHTML = `<p class="alerta alerta--error">Solo puedes editar aquí las veterinarias que agregaste tú. Las que tienen cuenta propia editan su perfil ellas mismas. <a href="#/clinicas">Volver</a></p>`; return; }
  }
  let ubic = cl.lat != null ? { lat: cl.lat, lng: cl.lng } : null;
  c.innerHTML = modoAdmin ? `
  <nav class="migas" aria-label="Ruta"><a href="#/clinicas">Clínicas</a> › ${adminId === 'nueva' ? 'Agregar veterinaria' : esc(cl.nombre)}</nav>
  <div class="encabezado-vista"><div><h1>${adminId === 'nueva' ? 'Agregar veterinaria' : 'Editar veterinaria'}</h1><p>Registra una veterinaria que ya conoces. Aparecerá en el buscador con su WhatsApp y teléfono.</p></div></div>` : `
  <div class="encabezado-vista"><div><h1>Mi clínica</h1><p>Esta información aparece en el buscador para rescatistas y dueños de mascotas.</p></div>
    ${cl.id ? (cl.activa ? badge('aprobada', 'Publicada') : badge('pendiente', 'Pendiente de activación')) : ''}</div>
  ${cl.id && !cl.activa ? `<p class="alerta alerta--advertencia" style="margin-bottom:1rem">⏳ Tu clínica se publicará en el buscador cuando el equipo de RescatApp active tu suscripción. Mientras tanto puedes completar y revisar tu perfil.</p>` : ''}`;
  c.innerHTML += `
  <form class="formulario" novalidate>
    ${campo('c-nombre', 'Nombre de la clínica', entrada('c-nombre', 'text', cl.nombre, 'maxlength="80"'), { requerido: true, completo: true })}
    ${campo('c-desc', 'Descripción', area('c-desc', cl.descripcion, 'Ej.: Atención con cariño desde 2010. Contamos con quirófano y hospitalización.'), { completo: true })}
    ${campo('c-ciudad', 'Ciudad', `<select class="form-control" id="c-ciudad" name="c-ciudad" aria-describedby="c-ciudad-error">${CIUDADES.map(x => `<option${normal(x) === normal(cl.ciudad) ? ' selected' : ''}>${esc(x)}</option>`).join('')}</select>`, { requerido: true, ayuda: 'Por ahora RescatApp funciona en Machala.' })}
    ${campo('c-zona', 'Barrio / sector', entrada('c-zona', 'text', cl.zona, 'placeholder="Ej.: Centro"'))}
    ${campo('c-dir', 'Dirección', entrada('c-dir', 'text', cl.direccion, 'placeholder="Ej.: Av. 25 de Junio y Guayas"'), { requerido: true, completo: true })}
    ${campo('c-tel', 'Teléfono', entrada('c-tel', 'tel', cl.telefono, 'inputmode="tel"'), { requerido: true })}
    ${campo('c-wa', 'WhatsApp para casos', entrada('c-wa', 'tel', cl.whatsapp, 'inputmode="tel"'), { requerido: true })}
    ${campo('c-horario', 'Horario', entrada('c-horario', 'text', cl.horario, 'placeholder="Ej.: Lun a Sáb, 08:00 – 19:00"'), { completo: true })}
    <label class="casilla form-grupo--completo"><input type="checkbox" id="c-24h"${cl.urgencias24h ? ' checked' : ''}> 🚨 Atendemos emergencias las 24 horas</label>
    <fieldset class="form-grupo form-grupo--completo" style="border:0;padding:0;margin:0">
      <legend class="form-label form-label--requerido">Afecciones que atienden</legend>
      <button type="button" class="btn btn--contorno btn--chico" id="esp-todas">☑ Marcar todas</button>
      <div class="casillas">${Object.entries(ESPECIALIDADES).map(([k, v]) => `<label class="casilla"><input type="checkbox" name="esp" value="${k}"${(cl.especialidades || []).includes(k) ? ' checked' : ''}> ${v[0]} ${esc(v[1])}</label>`).join('')}</div>
      <span class="form-error" id="esp-error" aria-live="polite"></span>
    </fieldset>
    ${campo('c-precio', 'Consulta general desde (USD)', entrada('c-precio', 'number', cl.precioConsulta ?? '', 'min="0" step="1" inputmode="numeric"'), { ayuda: 'Se usa para el filtro de presupuesto.' })}
    ${campo('c-desc-resc', 'Beneficio para animales rescatados', entrada('c-desc-resc', 'text', cl.descuentoRescatados, 'placeholder="Ej.: 20% de descuento en consultas"'))}
    <div class="form-grupo form-grupo--completo">
      <span class="form-label">Ubicación en el mapa</span>
      <p class="form-ayuda" id="ubic-texto"></p>
      <div class="acciones-fila"><button type="button" class="btn btn--contorno btn--sm" id="ubic-btn">📍 Usar mi ubicación actual${modoAdmin ? '' : ' (estando en la clínica)'}</button><button type="button" class="btn btn--contorno btn--sm" id="ubic-quitar">Quitar</button></div>
    </div>
    ${modoAdmin ? `<label class="casilla form-grupo--completo"><input type="checkbox" id="c-activa"${cl.activa ? ' checked' : ''}> ✅ Mostrar en el buscador</label>` : ''}
    <div class="form-acciones">${modoAdmin ? `<a class="btn btn--contorno" href="#/clinicas">Cancelar</a>` : cl.id ? `<a class="btn btn--contorno" href="#/clinica/${usuario.uid}">Ver cómo se ve</a>` : ''}<button type="submit" class="btn btn--primario">${modoAdmin ? 'Guardar veterinaria' : 'Guardar perfil'}</button></div>
  </form>`;
  const form = $('form.formulario', c);
  const pintarUbic = () => { $('#ubic-texto').textContent = ubic ? `Guardada: ${ubic.lat.toFixed(5)}, ${ubic.lng.toFixed(5)}. Permite ordenar por cercanía.` : 'Sin ubicación. Agrégala para aparecer cuando ordenen por cercanía.'; $('#ubic-quitar').classList.toggle('oculto', !ubic); };
  pintarUbic();
  $('#ubic-btn').onclick = () => {
    if (!navigator.geolocation) return avisar('Tu navegador no permite obtener la ubicación.', 'error');
    navigator.geolocation.getCurrentPosition((p) => { ubic = { lat: p.coords.latitude, lng: p.coords.longitude }; pintarUbic(); avisar('Ubicación lista. Recuerda guardar.'); },
      () => avisar('No se pudo obtener la ubicación. Revisa el permiso del navegador.', 'error'), { enableHighAccuracy: true, timeout: 10000 });
  };
  $('#ubic-quitar').onclick = () => { ubic = null; pintarUbic(); };
  $('#esp-todas').onclick = () => { const cs = $$('input[name=esp]', form); const todas = cs.every(x => x.checked); cs.forEach(x => { x.checked = !todas; }); $('#esp-todas').textContent = todas ? '☑ Marcar todas' : '☐ Desmarcar todas'; };
  form.onsubmit = async (e) => {
    e.preventDefault();
    const esps = $$('input[name=esp]:checked', form).map(x => x.value);
    const ok = validar(form, { 'c-nombre': obligatorio('Escribe el nombre de la clínica.'), 'c-ciudad': obligatorio('Escribe la ciudad.'), 'c-dir': obligatorio('Escribe la dirección.'), 'c-tel': telefono(true), 'c-wa': telefono(true) });
    $('#esp-error').textContent = esps.length ? '' : 'Marca al menos una afección.';
    if (!ok || !esps.length) { if (ok) avisar('Marca al menos una afección.', 'error'); return; }
    const v = (n) => form.elements[n].value.trim();
    const datos = { nombre: v('c-nombre'), descripcion: v('c-desc'), ciudad: v('c-ciudad'), zona: v('c-zona'), direccion: v('c-dir'), telefono: v('c-tel'), whatsapp: v('c-wa'),
      horario: v('c-horario'), urgencias24h: $('#c-24h').checked, especialidades: esps, precioConsulta: v('c-precio') ? Number(v('c-precio')) : null,
      descuentoRescatados: v('c-desc-resc'), lat: ubic ? ubic.lat : null, lng: ubic ? ubic.lng : null };
    const btn = $('[type=submit]', form); ocupado(btn, true);
    try {
      if (modoAdmin) {
        datos.activa = $('#c-activa').checked;
        if (adminId === 'nueva') await api.crearClinicaAdmin(datos); else await api.editarClinicaAdmin(adminId, datos);
        avisar(`${datos.nombre} se guardó.`); location.hash = '#/clinicas';
      } else { await api.guardarClinica(usuario.uid, datos); avisar('Perfil de la clínica guardado.'); vistaMiClinica(c); }
    }
    catch (err) { ocupado(btn, false); avisar(mensajeError(err), 'error'); }
  };
}

/* ==========================================================================
   ADMINISTRAR CLÍNICAS (suscripciones) – solo administradores
   ========================================================================== */
async function vistaAdminClinicas(c) {
  const lista = (await api.listarClinicas({ todas: true })).sort((a, b) => (a.activa - b.activa) || (a.nombre || '').localeCompare(b.nombre || ''));
  c.innerHTML = `<div class="encabezado-vista"><div><h1>Clínicas</h1><p>Agrega las veterinarias con las que trabajas o activa las que se registraron solas.</p></div>
    <a class="btn btn--primario" href="#/clinicas/nueva">+ Agregar veterinaria</a></div>
  <p class="alerta alerta--advertencia" style="margin-bottom:1rem">✔ Marca como <strong>verificada</strong> solo una clínica que comprobaste: que existe en la dirección indicada, que tiene sus permisos de funcionamiento y que atiende las afecciones que declara.</p>
  ${lista.length ? `<section class="panel"><table class="tabla"><thead><tr><th>Clínica</th><th>Ciudad</th><th>Contacto</th><th>Verificada</th><th>Plan</th><th>Estado</th><th>Acciones</th></tr></thead><tbody>
  ${lista.map(x => `<tr><td data-label="Clínica"><a href="#/clinica/${x.id}">${esc(x.nombre)}</a><br><small>${(x.especialidades || []).length} afecciones${x.urgencias24h ? ' · 24 h' : ''}${x.sinCuenta ? ' · agregada por ti' : ' · tiene cuenta'}</small></td>
    <td data-label="Ciudad">${esc(x.ciudad || '—')}</td>
    <td data-label="Contacto">${x.whatsapp ? `<a href="${enlaceWa(x.whatsapp, 'Hola ' + x.nombre + ', le escribimos de RescatApp por su suscripción.')}" target="_blank" rel="noopener">${esc(x.whatsapp)}</a>` : '—'}</td>
    <td data-label="Verificada"><label class="casilla" style="min-height:0"><input type="checkbox" data-verificar="${x.id}"${x.verificada ? ' checked' : ''}> ${x.verificada ? 'Sí' : 'No'}</label></td>
    <td data-label="Plan"><label class="sr-only" for="plan-${x.id}">Plan de ${esc(x.nombre)}</label><select class="form-control" id="plan-${x.id}" data-plan="${x.id}" style="min-width:140px">${opciones(PLANES, x.plan || '')}</select></td>
    <td data-label="Estado"><button class="btn btn--sm ${x.activa ? 'btn--contorno' : 'btn--primario'}" data-activar="${x.id}" data-valor="${!x.activa}">${x.activa ? 'Desactivar' : 'Activar'}</button></td>
    <td data-label="Acciones">${x.sinCuenta ? `<div class="acciones-celda"><a class="btn btn--contorno btn--sm" href="#/clinicas/editar/${x.id}">✏️ Editar</a><button class="btn btn--contorno btn--sm" data-borrar="${x.id}">🗑 Eliminar</button></div>` : '<small>La edita la clínica</small>'}</td></tr>`).join('')}
  </tbody></table></section>` : `<div class="panel"><div class="vacio"><span class="vacio__icono" aria-hidden="true">🏥</span>Aún no hay veterinarias. Toca <strong>“+ Agregar veterinaria”</strong> para registrar la primera.</div></div>`}`;
  $$('[data-borrar]', c).forEach(b => b.onclick = async () => {
    const x = lista.find(y => y.id === b.dataset.borrar);
    if (!(await confirmar(`¿Eliminar ${x.nombre}?`, 'Dejará de aparecer en el buscador. Esta acción no se puede deshacer.', 'Eliminar', true))) return;
    try { await api.eliminarClinica(x.id); avisar('Veterinaria eliminada.'); vistaAdminClinicas(c); } catch (e) { avisar(mensajeError(e), 'error'); }
  });
  $$('[data-activar]', c).forEach(b => b.onclick = async () => {
    const activar = b.dataset.valor === 'true';
    const x = lista.find(y => y.id === b.dataset.activar);
    try { await api.administrarClinica(x.id, { activa: activar, ...(activar && !x.plan ? { plan: 'prueba' } : {}) }); avisar(activar ? 'Clínica publicada en el buscador.' : 'Clínica retirada del buscador.'); vistaAdminClinicas(c); }
    catch (e) { avisar(mensajeError(e), 'error'); }
  });
  $$('[data-plan]', c).forEach(s => s.onchange = async () => {
    const x = lista.find(y => y.id === s.dataset.plan);
    try { await api.administrarClinica(x.id, { plan: s.value }); avisar('Plan actualizado.'); } catch (e) { avisar(mensajeError(e), 'error'); }
  });
  $$('[data-verificar]', c).forEach(ch => ch.onchange = async () => {
    try { await api.administrarClinica(ch.dataset.verificar, { verificada: ch.checked }); avisar(ch.checked ? 'Clínica marcada como verificada.' : 'Se quitó el sello de verificada.'); vistaAdminClinicas(c); }
    catch (e) { avisar(mensajeError(e), 'error'); }
  });
}


/* ==========================================================================
   ALARMA DE CASOS NUEVOS (veterinarias y veterinarios independientes)
   Mientras la app esté abierta (aunque sea en otra pestaña o minimizada),
   cada caso nuevo suena, vibra, muestra un aviso grande y una notificación.
   ========================================================================== */
const alarma = { quitar: null, vistos: null, audio: null };
const alarmaActiva = () => { try { return localStorage.getItem('rescatapp-alarma') !== 'no'; } catch { return true; } };
function prepararSonido() {
  try { if (!alarma.audio) alarma.audio = new (window.AudioContext || window.webkitAudioContext)(); if (alarma.audio.state === 'suspended') alarma.audio.resume(); } catch { /* sin audio */ }
}
// Los navegadores solo dejan sonar después de que la persona toca la pantalla
['pointerdown', 'keydown'].forEach(ev => addEventListener(ev, prepararSonido, { passive: true }));
function sonarAlarma(urgente) {
  const ctx = alarma.audio; if (!ctx || !alarmaActiva()) return;
  const notas = urgente ? [988, 784, 988, 784, 988, 784] : [784, 988, 1319];
  notas.forEach((f, i) => {
    const o = ctx.createOscillator(), g = ctx.createGain(), t = ctx.currentTime + i * 0.22;
    o.type = 'sine'; o.frequency.value = f; o.connect(g); g.connect(ctx.destination);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.35, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.2);
    o.start(t); o.stop(t + 0.21);
  });
  try { navigator.vibrate && navigator.vibrate(urgente ? [300, 120, 300, 120, 300] : [200, 100, 200]); } catch { /* nada */ }
}
async function notificacionSistema(s) {
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  const titulo = `${s.urgencia === 'emergencia' ? '🚨 EMERGENCIA' : '🐾 Nuevo caso'}: ${s.mascota?.nombre || 'Mascota'}`;
  const op = { body: `${corto(s.problema)} · de ${s.remitenteNombre || 'un rescatista'}`, tag: 'caso-' + s.id, icon: 'img/icono-192.png', badge: 'img/icono-192.png', data: { url: './#/caso/' + s.id }, requireInteraction: s.urgencia === 'emergencia' };
  try { const r = await navigator.serviceWorker?.getRegistration(); if (r) return r.showNotification(titulo, op); new Notification(titulo, op); } catch { /* nada */ }
}
function marcarPendientes(n) {
  alarma.n = n;
  $$('[data-sec="bandeja"]').forEach(a => {
    let b = a.querySelector('.contador-casos');
    if (!b) { b = document.createElement('span'); b.className = 'contador-casos'; a.appendChild(b); }
    b.textContent = n; b.hidden = !n; b.setAttribute('aria-label', `${n} casos nuevos`);
  });
  document.title = document.title.replace(/^\(\d+\) /, '');
  if (n) document.title = `(${n}) ${document.title}`;
}
function avisoGrande(nuevos) {
  $('.aviso-caso')?.remove();
  const s = nuevos[0], urg = nuevos.some(x => x.urgencia === 'emergencia');
  const el = document.createElement('div');
  el.className = 'aviso-caso' + (urg ? ' aviso-caso--urgente' : '');
  el.setAttribute('role', 'alertdialog'); el.setAttribute('aria-live', 'assertive');
  el.innerHTML = `<span class="aviso-caso__icono" aria-hidden="true">${urg ? '🚨' : '🔔'}</span>
    <div><strong>${nuevos.length > 1 ? `${nuevos.length} casos nuevos` : urg ? '¡Caso de EMERGENCIA!' : '¡Tienes un caso nuevo!'}</strong>
    <span>${esc(s.mascota?.nombre || 'Mascota')} · ${esc(corto(s.problema))} · de ${esc(s.remitenteNombre || '')}</span></div>
    <a class="btn btn--secundario btn--sm" href="${nuevos.length > 1 ? '#/bandeja' : '#/caso/' + s.id}">Ver caso</a>
    <button type="button" class="aviso-caso__cerrar" aria-label="Cerrar aviso">×</button>`;
  document.body.appendChild(el);
  el.querySelector('a').onclick = () => el.remove();
  el.querySelector('button').onclick = () => el.remove();
}
function iniciarAlarma() {
  detenerAlarma();
  if (!usuario || !esClinica()) return;
  alarma.vistos = null;
  alarma.quitar = api.escucharSolicitudesRecibidas(usuario.uid, (lista) => {
    const pendientes = lista.filter(s => s.estado === 'enviada');
    marcarPendientes(pendientes.length);
    if (alarma.vistos === null) {            // primera lectura: solo avisa si hay casos esperando
      alarma.vistos = new Set(lista.map(s => s.id));
      if (pendientes.length) { avisoGrande(pendientes); sonarAlarma(pendientes.some(s => s.urgencia === 'emergencia')); }
      return;
    }
    const nuevos = lista.filter(s => !alarma.vistos.has(s.id) && s.estado === 'enviada');
    lista.forEach(s => alarma.vistos.add(s.id));
    if (!nuevos.length) return;
    sonarAlarma(nuevos.some(s => s.urgencia === 'emergencia'));
    avisoGrande(nuevos);
    nuevos.forEach(notificacionSistema);
    if (location.hash.startsWith('#/bandeja')) enrutar();
  });
}
function detenerAlarma() { if (alarma.quitar) { alarma.quitar(); alarma.quitar = null; } $('.aviso-caso')?.remove(); }
function panelAlarma() {
  const permiso = 'Notification' in window ? Notification.permission : 'no-soportado';
  const activa = alarmaActiva();
  return `<section class="panel-alarma${activa ? '' : ' panel-alarma--apagada'}">
    <span class="panel-alarma__icono" aria-hidden="true">${activa ? '🔔' : '🔕'}</span>
    <div><strong>Alarma de casos nuevos: ${activa ? 'activada' : 'apagada'}</strong>
      <span>${activa ? (permiso === 'granted' ? 'Suena, vibra y te llega una notificación cuando entra un caso. Deja RescatApp abierta.' : 'Suena y vibra cuando entra un caso. Toca “Probar” para activar también las notificaciones del celular.') : 'No sonará cuando lleguen casos.'}</span></div>
    <div class="acciones-fila"><button type="button" class="btn btn--primario btn--sm" id="alarma-probar">🔊 Probar alarma</button>
      <button type="button" class="btn btn--contorno btn--sm" id="alarma-cambiar">${activa ? 'Apagar' : 'Encender'}</button></div>
  </section>`;
}
function conectarPanelAlarma(c, recargar) {
  $('#alarma-probar', c).onclick = async () => {
    prepararSonido();
    try { localStorage.setItem('rescatapp-alarma', 'si'); } catch { /* nada */ }
    if ('Notification' in window && Notification.permission === 'default') { try { await Notification.requestPermission(); } catch { /* nada */ } }
    sonarAlarma(false);
    notificacionSistema({ id: 'prueba', urgencia: 'normal', mascota: { nombre: 'Prueba' }, problema: 'general', remitenteNombre: 'RescatApp' });
    avisar('Así sonará cuando llegue un caso.');
    recargar();
  };
  $('#alarma-cambiar', c).onclick = () => { try { localStorage.setItem('rescatapp-alarma', alarmaActiva() ? 'no' : 'si'); } catch { /* nada */ } recargar(); };
}

/* ==========================================================================
   INICIO DE LA APLICACIÓN
   ========================================================================== */
let ultimoUid = null;
/* Formularios de filtros: no se envían (Enter no recarga la página) */
document.addEventListener('submit', (e) => { if (e.target.matches('[data-sin-envio]')) e.preventDefault(); });
window.addEventListener('hashchange', enrutar);
api.alCambiarSesion((u) => {
  usuario = u;
  if (!u) { detenerAlarma(); if (!location.hash || location.hash === '#/') history.replaceState(null, '', '#/ingresar'); return enrutar(); }
  if (u.tipo === 'equipo' && !u.aprobado) return vistaPendiente();
  dibujarEstructura();
  if (esClinica()) iniciarAlarma(); else detenerAlarma();
  let volver = '';
  try { volver = sessionStorage.getItem('rescatapp-volver') || ''; sessionStorage.removeItem('rescatapp-volver'); sessionStorage.removeItem('rescatapp-motivo'); } catch { /* nada */ }
  // Rutas que sirven para cualquier tipo de cuenta; las demás dependen del tipo
  const permitida = (h) => /^#\/(caso\/|perfil)/.test(h)
    || (!esClinica() && /^#\/(buscar|clinica\/|enviar|mis-casos)/.test(h))
    || (esClinica() && /^#\/(bandeja|mi-clinica)/.test(h))
    || (esEquipo() && /^#\/(inicio|rescates|animal|adopcion|equipo|clinicas)/.test(h));
  if (volver && permitida(volver)) location.hash = volver;
  else if (u.uid !== ultimoUid && !permitida(location.hash)) location.hash = '#/' + rutaInicial();
  ultimoUid = u.uid;
  enrutar();
});

/* Botón "Aa": agranda la letra de toda la app y lo recuerda en este dispositivo */
(() => {
  const b = $('#boton-letra'); if (!b) return;
  const pintar = () => { const g = document.documentElement.classList.contains('texto-grande'); b.setAttribute('aria-pressed', g); b.lastElementChild.textContent = g ? 'Letra normal' : 'Letra grande'; };
  b.onclick = () => {
    const g = document.documentElement.classList.toggle('texto-grande');
    try { localStorage.setItem('rescatapp-letra', g ? 'grande' : 'normal'); } catch { /* nada */ }
    pintar(); avisar(g ? 'Letra grande activada.' : 'Letra normal.');
  };
  pintar();
})();

/* Permite instalar la app en el celular (PWA) */
if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  navigator.serviceWorker.register('sw.js').catch(() => { /* sin modo sin conexión */ });
}
