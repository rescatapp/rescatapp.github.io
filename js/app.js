/* ==========================================================================
   RescatApp – Lógica de la interfaz
   Rutas (hash): #/inicio, #/rescates, #/rescates/nuevo, #/animal/ID,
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
const entrada = (id, tipo = 'text', valor = '', extra = '') => `<input class="form-control" type="${tipo}" id="${id}" name="${id}" value="${esc(valor)}" aria-describedby="${id}-error" ${extra}>`;
const selector = (id, obj, valor, vacio = '') => `<select class="form-control" id="${id}" name="${id}" aria-describedby="${id}-error">${vacio ? `<option value="">${vacio}</option>` : ''}${opciones(obj, valor)}</select>`;
const area = (id, valor = '', ph = '') => `<textarea class="form-control" id="${id}" name="${id}" placeholder="${esc(ph)}" aria-describedby="${id}-error">${esc(valor)}</textarea>`;

function ocupado(boton, si, texto = 'Guardando…') {
  if (si) { boton.dataset.t = boton.textContent; boton.textContent = texto; boton.disabled = true; }
  else { boton.textContent = boton.dataset.t || boton.textContent; boton.disabled = false; }
}

/* ==========================================================================
   PANTALLA DE INGRESO / REGISTRO
   ========================================================================== */
function vistaAcceso(modo = 'ingresar') {
  const registro = modo === 'registro';
  $('#raiz').innerHTML = `
  <main class="acceso" id="vista">
    <section class="acceso__portada">
      <div class="marca"><span class="marca__logo" aria-hidden="true">🐾</span> RescatApp</div>
      <h1>Cada rescate, en un solo lugar.</h1>
      <p>Registra animales rescatados, lleva su historial veterinario y gestiona adopciones desde el celular o la computadora.</p>
      <ul class="acceso__lista"><li>Fichas con foto de cada animal</li><li>Vacunas, consultas y tratamientos</li><li>Solicitudes y seguimiento de adopciones</li></ul>
      <div class="acceso__emojis" aria-hidden="true">🐕🐈🐇</div>
    </section>
    <section class="acceso__formulario">
      <div class="tarjeta-acceso">
        ${MODO_DEMO ? `<p class="alerta alerta--advertencia" style="margin-bottom:1rem">Modo demostración: los datos se guardan solo en este navegador.${registro ? '' : ' Crea una cuenta para probar.'}</p>` : ''}
        <h2>${registro ? 'Crear cuenta' : 'Iniciar sesión'}</h2>
        <p>${registro ? 'Únete al equipo de ' + esc(ORGANIZACION) + '.' : 'Ingresa con tu correo y contraseña.'}</p>
        <form novalidate>
          ${registro ? campo('nombre', 'Nombre completo', entrada('nombre', 'text', '', 'autocomplete="name"'), { requerido: true }) : ''}
          ${campo('correo', 'Correo electrónico', entrada('correo', 'email', '', 'autocomplete="email" inputmode="email"'), { requerido: true })}
          ${campo('clave', 'Contraseña', `<div class="clave">${entrada('clave', 'password', '', `autocomplete="${registro ? 'new-password' : 'current-password'}"`)}
              <button type="button" class="enlace-boton" data-ver aria-pressed="false">Mostrar</button></div>`, { requerido: true, ayuda: registro ? 'Mínimo 6 caracteres.' : '' })}
          ${registro ? campo('rol', 'Soy', selector('rol', { voluntario: 'Voluntario / rescatista', veterinario: 'Veterinario(a)' }, 'voluntario')) : ''}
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
  $$('[data-ir]').forEach(b => b.onclick = () => vistaAcceso(b.dataset.ir));
  $('[data-ver]').onclick = (e) => { const c = $('#clave'); const ver = c.type === 'password'; c.type = ver ? 'text' : 'password'; e.target.textContent = ver ? 'Ocultar' : 'Mostrar'; e.target.setAttribute('aria-pressed', ver); };
  const rec = $('[data-recuperar]');
  if (rec) rec.onclick = async () => {
    const correo = $('#correo').value.trim();
    if (!/^\S+@\S+\.\S+$/.test(correo)) { $('#correo').setAttribute('aria-invalid', 'true'); $('#correo-error').textContent = 'Escribe tu correo para enviarte el enlace.'; $('#correo').focus(); return; }
    try { await api.recuperarClave(correo); avisar('Te enviamos un correo para restablecer la contraseña.'); } catch (e) { avisar(mensajeError(e), 'error'); }
  };
  form.onsubmit = async (e) => {
    e.preventDefault();
    const reglas = { correo: (v) => !v ? 'Escribe tu correo.' : correoOpcional(v), clave: (v) => !v ? 'Escribe tu contraseña.' : registro && v.length < 6 ? 'Debe tener al menos 6 caracteres.' : '' };
    if (registro) reglas.nombre = (v) => v.length < 3 ? 'Escribe tu nombre completo.' : '';
    if (!validar(form, reglas)) return;
    const btn = $('[type=submit]', form); ocupado(btn, true, registro ? 'Creando cuenta…' : 'Ingresando…');
    try {
      if (registro) await api.registrar(form.nombre.value.trim(), form.correo.value.trim(), form.clave.value, form.rol.value);
      else await api.ingresar(form.correo.value.trim(), form.clave.value);
    } catch (err) { ocupado(btn, false); avisar(mensajeError(err), 'error'); $('#clave').focus(); }
  };
  document.title = (registro ? 'Crear cuenta' : 'Iniciar sesión') + ' | RescatApp';
}

function vistaPendiente() {
  $('#raiz').innerHTML = `<main class="acceso__formulario" id="vista" style="min-height:100vh"><div class="tarjeta-acceso" style="text-align:center">
    <div style="font-size:3rem" aria-hidden="true">⏳</div><h2>Tu cuenta espera aprobación</h2>
    <p>Hola ${esc(usuario.nombre)}. Un administrador de ${esc(ORGANIZACION)} debe aprobar tu cuenta antes de que puedas ver los casos. Vuelve a intentarlo más tarde.</p>
    <div class="acciones-fila" style="justify-content:center"><button class="btn btn--primario" data-recargar>Volver a comprobar</button><button class="btn btn--contorno" data-salir>Cerrar sesión</button></div></div></main>`;
  $('[data-recargar]').onclick = () => location.reload();
  $('[data-salir]').onclick = () => api.salir();
}

/* ==========================================================================
   ESTRUCTURA PRINCIPAL (menú lateral, barra superior, pestañas)
   ========================================================================== */
const MENU = [
  ['inicio', '📊', 'Inicio'], ['rescates', '🐾', 'Rescates'], ['adopciones', '🏠', 'Adopciones'],
  ['equipo', '👥', 'Equipo', 'admin'], ['perfil', '👤', 'Mi perfil']
];

function dibujarEstructura() {
  const items = MENU.filter(m => !m[3] || usuario.rol === m[3]);
  $('#raiz').innerHTML = `
  <div class="app">
    <aside class="lateral" aria-label="Menú principal">
      <a class="marca" href="#/inicio"><span class="marca__logo" aria-hidden="true">🐾</span><span>RescatApp<br><small style="font-family:var(--fuente-base);font-weight:400;font-size:.75rem;opacity:.85">${esc(ORGANIZACION)}</small></span></a>
      <nav aria-label="Secciones"><ul class="menu">${items.map(m => `<li><a class="menu__enlace" href="#/${m[0]}" data-sec="${m[0]}"><span class="menu__icono" aria-hidden="true">${m[1]}</span>${m[2]}</a></li>`).join('')}</ul></nav>
      <a class="btn btn--secundario btn--bloque" href="#/rescates/nuevo">+ Reportar rescate</a>
      <a class="lateral__usuario" href="#/perfil"><span class="avatar" aria-hidden="true">${esc(iniciales(usuario.nombre))}</span><span>${esc(usuario.nombre)}<small>${esc(ROLES[usuario.rol] || usuario.rol)}</small></span></a>
    </aside>
    <header class="superior">
      <a class="marca" href="#/inicio"><span class="marca__logo" aria-hidden="true">🐾</span>RescatApp</a>
      <a class="avatar" href="#/perfil" aria-label="Mi perfil">${esc(iniciales(usuario.nombre))}</a>
    </header>
    <main class="principal" id="vista" tabindex="-1"><div class="contenido" id="contenido"></div></main>
    <nav class="pestanas" aria-label="Secciones">
      <a href="#/inicio" data-sec="inicio"><span aria-hidden="true">📊</span>Inicio</a>
      <a href="#/rescates" data-sec="rescates"><span aria-hidden="true">🐾</span>Rescates</a>
      <a href="#/rescates/nuevo" data-sec="nuevo"><span aria-hidden="true">➕</span>Reportar</a>
      <a href="#/adopciones" data-sec="adopciones"><span aria-hidden="true">🏠</span>Adopciones</a>
    </nav>
  </div>`;
}

function marcarMenu(sec) {
  $$('[data-sec]').forEach(a => a.dataset.sec === sec ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'));
}

const cargando = () => `<div class="cargando" role="status"><div class="giro" aria-hidden="true"></div>Cargando…</div>`;
const avisoDemo = () => MODO_DEMO ? `<p class="alerta alerta--advertencia aviso-demo">🧪 Modo demostración: los datos se guardan solo en este navegador. Configura Firebase en <code>js/config.js</code> para usar la nube.</p>` : '';

/* ==========================================================================
   ENRUTADOR
   ========================================================================== */
async function enrutar() {
  if (!usuario || !usuario.aprobado) return;
  const [ruta, qs] = (location.hash.slice(2) || 'inicio').split('?');
  const p = ruta.split('/');
  const params = new URLSearchParams(qs || '');
  const c = $('#contenido');
  c.innerHTML = cargando();
  window.scrollTo(0, 0);
  try {
    if (p[0] === 'inicio') await vistaInicio(c);
    else if (p[0] === 'rescates' && p[1] === 'nuevo') await vistaFormAnimal(c);
    else if (p[0] === 'rescates') await vistaRescates(c, params);
    else if (p[0] === 'animal' && p[2] === 'editar') await vistaFormAnimal(c, p[1]);
    else if (p[0] === 'animal') await vistaFicha(c, p[1], params.get('tab') || 'datos');
    else if (p[0] === 'adopciones' && p[1] === 'nueva') await vistaFormAdopcion(c, params.get('animal'));
    else if (p[0] === 'adopciones') await vistaAdopciones(c, params);
    else if (p[0] === 'adopcion') await vistaAdopcion(c, p[1]);
    else if (p[0] === 'equipo' && usuario.rol === 'admin') await vistaEquipo(c);
    else if (p[0] === 'perfil') vistaPerfil(c);
    else c.innerHTML = `<div class="vacio"><span class="vacio__icono">🔍</span><h1>Página no encontrada</h1><p><a href="#/inicio">Volver al inicio</a></p></div>`;
    marcarMenu(p[0] === 'rescates' && p[1] === 'nuevo' ? 'nuevo' : p[0] === 'animal' ? 'rescates' : p[0] === 'adopcion' ? 'adopciones' : p[0]);
    const h1 = $('h1', c); if (h1) document.title = h1.textContent.trim() + ' | RescatApp';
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
  const [animales, adopciones] = await Promise.all([api.listarAnimales(), api.listarAdopciones()]);
  const activos = animales.filter(a => !a.archivado);
  const cuenta = (e) => activos.filter(a => a.estado === e).length;
  const urgentes = activos.filter(a => a.urgencia === 'alta' && a.estado !== 'adoptado');
  const citas = activos.filter(a => a.proximaCita && diasHasta(a.proximaCita) >= 0).sort((a, b) => a.proximaCita.localeCompare(b.proximaCita)).slice(0, 5);
  const pendientes = adopciones.filter(d => d.estado === 'pendiente');
  const recientes = activos.slice(0, 6);
  const hora = new Date().getHours();
  const saludo = hora < 12 ? 'Buenos días' : hora < 19 ? 'Buenas tardes' : 'Buenas noches';

  c.innerHTML = `${avisoDemo()}
  <div class="encabezado-vista"><div><h1>${saludo}, ${esc(usuario.nombre.split(' ')[0])} 👋</h1><p>Resumen de los casos de ${esc(ORGANIZACION)}.</p></div>
    <a class="btn btn--primario" href="#/rescates/nuevo">+ Reportar rescate</a></div>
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
  const animales = await api.listarAnimales();
  c.innerHTML = `${avisoDemo()}
  <div class="encabezado-vista"><div><h1>Rescates</h1><p>Todos los animales registrados.</p></div><a class="btn btn--primario" href="#/rescates/nuevo">+ Reportar rescate</a></div>
  <form class="filtros" role="search" aria-label="Filtrar rescates" onsubmit="return false">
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
  const a = id ? await api.obtenerAnimal(id) : null;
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
  const a = await api.obtenerAnimal(id);
  if (!a) { c.innerHTML = `<p class="alerta alerta--error">El animal no existe o fue eliminado. <a href="#/rescates">Volver</a></p>`; return; }
  const r = a.rescatista || {};
  c.innerHTML = `
  <nav class="migas" aria-label="Ruta"><a href="#/rescates">Rescates</a> › ${esc(a.nombre)}</nav>
  <section class="ficha">
    ${foto(a, 'ficha__foto')}
    <div>
      <div class="ficha__titulo"><h1>${esc(a.nombre)}</h1>${badge(a.urgencia, 'Urgencia ' + URGENCIAS[a.urgencia].toLowerCase())}${badgeEstado(a)}</div>
      <p style="color:var(--color-texto-suave)">${esc(a.codigo)} · ${esc(ESPECIES[a.especie])}${a.raza ? ' · ' + esc(a.raza) : ''} · registrado por ${esc(a.creadoPor)}</p>
      <div class="form-grupo" style="max-width:320px;margin-top:1rem"><label class="form-label" for="cambiar-estado">Cambiar estado</label>
        <select class="form-control" id="cambiar-estado"${a.archivado ? ' disabled' : ''}>${opciones(ESTADOS, a.estado)}</select></div>
      <div class="acciones-fila" style="margin-top:1rem">
        <a class="btn btn--primario" href="#/animal/${a.id}/editar">✏️ Editar</a>
        ${a.estado !== 'adoptado' && !a.archivado ? `<a class="btn btn--secundario" href="#/adopciones/nueva?animal=${a.id}">🏠 Solicitud de adopción</a>` : ''}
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
      const ad = (await api.listarAdopciones()).filter(d => d.animalId === a.id);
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
  const ad = await api.listarAdopciones();
  const filtro = params.get('estado') || '';
  c.innerHTML = `${avisoDemo()}
  <div class="encabezado-vista"><div><h1>Adopciones</h1><p>Solicitudes y seguimiento de cada adopción.</p></div><a class="btn btn--primario" href="#/adopciones/nueva">+ Nueva solicitud</a></div>
  <div class="tabs" aria-label="Filtrar por estado">${[['', 'Todas'], ...Object.entries(ADOPCION)].map(([k, t]) => `<a class="tab" href="#/adopciones${k ? '?estado=' + k : ''}" ${filtro === k ? 'aria-current="page" aria-selected="true"' : ''} style="text-decoration:none">${t} (${ad.filter(d => !k || d.estado === k).length})</a>`).join('')}</div>
  ${(() => { const l = ad.filter(d => !filtro || d.estado === filtro); return l.length ? `<div class="pila">${l.map(tarjetaAdopcion).join('')}</div>` : `<div class="panel"><div class="vacio"><span class="vacio__icono" aria-hidden="true">🏠</span>No hay solicitudes ${filtro ? 'con este estado' : 'todavía'}.</div></div>`; })()}`;
}

async function vistaFormAdopcion(c, animalId) {
  const disponibles = (await api.listarAnimales()).filter(a => !a.archivado && a.estado !== 'adoptado');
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
  const d = (await api.listarAdopciones()).find(x => x.id === id);
  if (!d) { c.innerHTML = `<p class="alerta alerta--error">La solicitud no existe. <a href="#/adopciones">Volver</a></p>`; return; }
  const an = await api.obtenerAnimal(d.animalId);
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
  // Las cuentas marcadas con "oculto: true" en Firestore (por ejemplo, la dueña
  // o el soporte técnico) no se muestran a los demás administradores.
  const us = (await api.listarUsuarios()).filter(u => !u.oculto || u.uid === usuario.uid);
  c.innerHTML = `<div class="encabezado-vista"><div><h1>Equipo</h1><p>Aprueba a las personas que se registran y asigna su rol.</p></div></div>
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
  c.innerHTML = `<div class="encabezado-vista"><div><h1>Mi perfil</h1></div></div>
  <section class="panel" style="max-width:560px"><div class="panel__cuerpo">
    <div style="display:flex;align-items:center;gap:1rem;margin-bottom:1rem"><span class="avatar" style="width:64px;height:64px;font-size:1.5rem" aria-hidden="true">${esc(iniciales(usuario.nombre))}</span>
    <div><h2 style="margin:0">${esc(usuario.nombre)}</h2><p style="color:var(--color-texto-suave)">${esc(usuario.email)}</p></div></div>
    <dl class="datos"><div><dt>Rol</dt><dd>${esc(ROLES[usuario.rol] || usuario.rol)}</dd></div><div><dt>Organización</dt><dd>${esc(ORGANIZACION)}</dd></div><div><dt>Almacenamiento</dt><dd>${MODO_DEMO ? 'Este navegador (demo)' : 'Nube (Firebase)'}</dd></div></dl>
    ${usuario.rol === 'admin' ? `<a class="btn btn--contorno btn--bloque" href="#/equipo" style="margin-bottom:.75rem">👥 Administrar equipo</a>` : ''}
    <button class="btn btn--peligro btn--bloque" id="salir">Cerrar sesión</button>
  </div></section>`;
  $('#salir').onclick = async () => { if (await confirmar('¿Cerrar sesión?', 'Tendrás que volver a ingresar con tu correo y contraseña.', 'Cerrar sesión')) api.salir(); };
}

/* ==========================================================================
   INICIO DE LA APLICACIÓN
   ========================================================================== */
window.addEventListener('hashchange', enrutar);
api.alCambiarSesion((u) => {
  usuario = u;
  if (!u) { if (location.hash && !location.hash.startsWith('#/inicio')) history.replaceState(null, '', '#/inicio'); return vistaAcceso(); }
  if (!u.aprobado) return vistaPendiente();
  dibujarEstructura();
  enrutar();
});

/* Permite instalar la app en el celular (PWA) */
if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  navigator.serviceWorker.register('sw.js').catch(() => { /* sin modo sin conexión */ });
}
