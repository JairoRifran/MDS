const http = require("http");
const fs = require("fs");
const os = require("os");
const path = require("path");
const querystring = require("querystring");

const ROOT = __dirname;
const DATA_DIR = process.env.VERCEL ? path.join(os.tmpdir(), "mds-data") : path.join(ROOT, "database");
const STORE_PATH = path.join(DATA_DIR, "node_store.json");
const REQUIREMENTS_PATH = path.join(ROOT, "data", "modelo_requisitos.json");
const PORT = Number(process.env.PORT || 5000);

const boolFields = [
  "usa_datos_personales",
  "usa_datos_sensibles",
  "intercambia_organismos",
  "expone_api",
  "usa_nube_presidencia",
  "tiene_proveedor",
  "requiere_alta_disponibilidad",
  "publica_datos_abiertos",
  "usa_analitica",
];

const requirements = JSON.parse(fs.readFileSync(REQUIREMENTS_PATH, "utf8"));

function ensureStore() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(STORE_PATH)) {
    fs.writeFileSync(STORE_PATH, JSON.stringify({ nextId: 1, users: [], solutions: [], assessments: [] }, null, 2));
    return;
  }

  const data = JSON.parse(fs.readFileSync(STORE_PATH, "utf8"));
  let changed = false;
  if (!Array.isArray(data.users)) {
    data.users = [];
    changed = true;
  }
  data.users.forEach((user) => {
    if (!user.role) {
      user.role = "producto";
      changed = true;
    }
    if ((user.email || user.username || "").toLowerCase() === "jairo.rifran@agesic.gub.uy" && user.role !== "seguimiento") {
      user.role = "seguimiento";
      changed = true;
    }
  });
  data.solutions.forEach((solution, index) => {
    if (!solution.owner_username) {
      solution.owner_username = index % 2 === 0 ? "ana" : "mario";
      changed = true;
    }
  });
  if (changed) {
    fs.writeFileSync(STORE_PATH, JSON.stringify(data, null, 2));
  }
}

function store() {
  ensureStore();
  return JSON.parse(fs.readFileSync(STORE_PATH, "utf8"));
}

function save(data) {
  fs.writeFileSync(STORE_PATH, JSON.stringify(data, null, 2));
}

function esc(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function parseCookies(req) {
  return Object.fromEntries(
    (req.headers.cookie || "")
      .split(";")
      .map((item) => item.trim())
      .filter(Boolean)
      .map((item) => {
        const [key, ...value] = item.split("=");
        return [key, decodeURIComponent(value.join("="))];
      }),
  );
}

function currentUser(req) {
  const username = parseCookies(req).ams_user;
  if (!username) return null;
  const data = store();
  return data.users.find((user) => user.email === username || user.username === username) || null;
}

function userKey(user) {
  return user.email || user.username;
}

function canViewAll(user) {
  return user?.role === "seguimiento";
}

const chapterMeta = {
  General: { icon: "✓", className: "general" },
  Datos: { icon: "◌", className: "datos" },
  Seguridad: { icon: "◇", className: "seguridad" },
  Arquitectura: { icon: "⌂", className: "arquitectura" },
  Infraestructura: { icon: "▣", className: "infraestructura" },
  Interoperabilidad: { icon: "↔", className: "interoperabilidad" },
};

function chapterIcon(chapter) {
  const meta = chapterMeta[chapter] || { icon: "•", className: "default" };
  return `<span class="chapter-icon ${meta.className}" aria-hidden="true">${meta.icon}</span>`;
}

function requireUser(req, res) {
  const user = currentUser(req);
  if (!user) {
    redirect(res, "/login");
    return null;
  }
  return user;
}

function applies(req, solution) {
  const rules = req.aplica_si || [];
  if (rules.includes("always")) return true;
  return rules.some((rule) => {
    if (rule.startsWith("stage:")) return solution.etapa === rule.slice(6);
    if (solution.refinements && solution.refinements[rule] === "si") return true;
    return Number(solution[rule]) === 1;
  });
}

function applicable(solution) {
  return requirements.filter((req) => applies(req, solution));
}

function ensureAssessments(data, solution) {
  applicable(solution).forEach((req) => {
    const exists = data.assessments.some((a) => a.solution_id === solution.id && a.requirement_id === req.id);
    if (!exists) {
      data.assessments.push({
        id: data.assessments.length ? Math.max(...data.assessments.map((a) => a.id)) + 1 : 1,
        solution_id: solution.id,
        requirement_id: req.id,
        estado: "Pendiente",
        evidencia: "",
        observacion: "",
        responsable: "",
        fecha_compromiso: "",
      });
    }
  });
}

function assessments(data, solution) {
  ensureAssessments(data, solution);
  save(data);
  return data.assessments
    .filter((a) => a.solution_id === solution.id)
    .map((a) => ({ ...requirements.find((r) => r.id === a.requirement_id), ...a }))
    .filter((a) => a.codigo);
}

function score(items) {
  const weights = { Cumple: 100, Parcial: 50, "No cumple": 0, Pendiente: 0 };
  const scored = items.filter((item) => item.estado !== "No aplica");
  if (!scored.length) return 0;
  return Math.round(scored.reduce((sum, item) => sum + (weights[item.estado] || 0), 0) / scored.length);
}

function byChapter(items) {
  const grouped = {};
  items.forEach((item) => {
    grouped[item.capitulo] = grouped[item.capitulo] || [];
    grouped[item.capitulo].push(item);
  });
  return Object.entries(grouped).map(([capitulo, rows]) => ({ capitulo, avance: score(rows), total: rows.length }));
}

function nextStep(items) {
  const pending = items.filter((item) => ["Pendiente", "Parcial", "No cumple"].includes(item.estado));
  return pending[0]?.titulo || "Mantener evidencias actualizadas";
}

function layout(title, body, user = null) {
  const assetsLink = user && canViewAll(user) ? `<a href="/activos">Panel de activos</a>` : "";
  const userNav = user
    ? `<div class="user-menu"><button class="user-chip" type="button">${esc(user.name || user.username)} <span>▾</span></button><div class="user-menu-panel"><a href="/">Mis soluciones</a>${assetsLink}<a href="/logout">Salir</a></div></div>`
    : `<a href="/login">Ingresar</a>`;
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(title)}</title><link rel="icon" type="image/png" href="/static/img/favicon.png"><link rel="shortcut icon" href="/static/img/favicon.ico"><link rel="stylesheet" href="/static/css/styles.css"></head><body><header class="topbar"><a class="brand" href="/"><img class="brand-logo" src="/static/img/presidencia-logo.png" alt="Uruguay Presidencia"><span class="brand-divider"></span><span>Asistente del Modelo de Soluciones</span></a><nav class="nav">${user ? `<a class="button button-primary" href="/soluciones/nueva">Nueva solucion</a>` : ""}${userNav}</nav></header><main class="page">${body}</main><script src="/static/js/app.js"></script></body></html>`;
}

function loginPage(message = "") {
  const alert = message ? `<p class="message error">${esc(message)}</p>` : "";
  return layout(
    "Ingresar",
    `<section class="login-shell"><div class="login-copy"><p class="eyebrow">Acceso por usuario</p><h1>Entra para ver solo tus soluciones.</h1><p class="lead">Cada usuario tiene su propio tablero de soluciones, evidencias y reportes.</p><div class="demo-note"><strong>No tenes usuario?</strong><span>Crea tu cuenta con tu correo institucional y empeza con tu primera solucion.</span><a class="button" href="/registro">Crear cuenta</a></div></div><form class="login-card" method="post">${alert}<label>Correo electronico<input name="email" type="email" required autocomplete="email" placeholder="nombre@organismo.gub.uy"></label><label>Clave<input name="password" type="password" required autocomplete="current-password" placeholder="Clave"></label><button class="button button-primary button-large" type="submit">Ingresar</button><a class="center-link" href="/registro">Registrarme</a></form></section>`,
  );
}

function registerPage(message = "", values = {}) {
  const alert = message ? `<p class="message error">${esc(message)}</p>` : "";
  return layout(
    "Crear cuenta",
    `<section class="login-shell"><div class="login-copy"><p class="eyebrow">Registro</p><h1>Crea tu usuario para gestionar tus soluciones.</h1><p class="lead">El registro es local para este MVP. Despues se puede reemplazar por SSO institucional sin cambiar la experiencia principal.</p><div class="demo-note"><strong>Perfiles disponibles</strong><span>Dueño de producto: ve y gestiona sus soluciones.</span><span>Seguimiento de activos: visualiza el estado transversal de todos los productos.</span></div></div><form class="login-card" method="post">${alert}<label>Nombre completo<input name="name" required autocomplete="name" value="${esc(values.name || "")}" placeholder="Ej. Laura Gomez"></label><label>Correo electronico<input name="email" type="email" required autocomplete="email" value="${esc(values.email || values.username || "")}" placeholder="nombre@organismo.gub.uy"></label><label>Perfil<select name="role"><option value="producto" ${values.role === "producto" ? "selected" : ""}>Dueño de producto</option><option value="seguimiento" ${values.role === "seguimiento" ? "selected" : ""}>Seguimiento de activos</option></select></label><label>Clave<input name="password" type="password" required autocomplete="new-password" minlength="4" placeholder="Minimo 4 caracteres"></label><label>Confirmar clave<input name="confirm_password" type="password" required autocomplete="new-password" minlength="4" placeholder="Repeti la clave"></label><button class="button button-primary button-large" type="submit">Crear cuenta</button><a class="center-link" href="/login">Ya tengo usuario</a></form></section>`,
  );
}

function dashboard(user) {
  const data = store();
  const rows = data.solutions
    .filter((solution) => solution.owner_username === userKey(user))
    .map((solution) => {
      const items = assessments(data, solution);
      return `<article class="solution-row"><div class="solution-main"><h3>${esc(solution.nombre)}</h3><p>${esc(solution.descripcion)}</p></div><div class="meta-pill">${esc(solution.etapa)}</div><div class="progress-cell"><span>${score(items)}%</span><div class="progress"><i style="width:${score(items)}%"></i></div></div><div class="next-step">${esc(nextStep(items))}</div><div class="row-actions"><a href="/soluciones/${solution.id}/diagnostico">Diagnostico</a><a href="/soluciones/${solution.id}/plan">Plan</a><a href="/soluciones/${solution.id}/reporte">Reporte</a></div></article>`;
    })
    .join("");
  const empty = rows || `<div class="empty-state"><h3>No hay soluciones registradas</h3><p>Registra una solucion para generar el diagnostico inicial y el plan de tareas aplicables.</p><a class="button button-primary" href="/soluciones/nueva">Registrar solucion</a></div>`;
  return layout("Dashboard", `<section class="assistant-hero"><div><p class="eyebrow">Panel de soluciones</p><h1>Diagnostico y seguimiento del Modelo de Soluciones.</h1><p class="lead">Usuario: ${esc(user.name || user.username)}. El panel muestra solo las soluciones registradas por este usuario.</p><div class="hero-actions"><a class="button button-primary button-large" href="/soluciones/nueva">Registrar solucion</a><a class="button button-large" href="#soluciones">Ver soluciones registradas</a></div></div><div class="guide-panel"><span>Accion inicial</span><strong>Registrar una solucion</strong><p>El formulario identifica etapa, datos, integraciones, infraestructura, proveedor y criticidad para generar tareas aplicables.</p></div></section><section class="flow-strip"><div><strong>1</strong><span>Relevar</span></div><div><strong>2</strong><span>Determinar aplicabilidad</span></div><div><strong>3</strong><span>Planificar tareas</span></div><div><strong>4</strong><span>Registrar evidencia</span></div><div><strong>5</strong><span>Emitir reporte</span></div></section><section id="soluciones" class="section-head"><div><h2>Soluciones registradas</h2><p>Listado de soluciones del usuario, etapa, avance calculado y siguiente tarea pendiente.</p></div></section><div class="solution-list">${empty}</div>`, user);
}

function assetDashboard(user) {
  const data = store();
  const owners = Object.fromEntries(data.users.map((item) => [userKey(item), item.name || item.email || item.username]));
  const assets = data.solutions.map((solution) => {
    const items = assessments(data, solution);
    const pendingHigh = items.filter((item) => item.prioridad === "Alta" && ["Pendiente", "No cumple", "Parcial"].includes(item.estado)).length;
    const withoutEvidence = items.filter((item) => item.estado !== "No aplica" && !item.evidencia).length;
    return {
      ...solution,
      ownerName: owners[solution.owner_username] || solution.owner_username || "Sin usuario",
      progress: score(items),
      next: nextStep(items),
      assessments: items,
      pendingHigh,
      withoutEvidence,
    };
  });
  const total = assets.length;
  const avg = total ? Math.round(assets.reduce((sum, item) => sum + item.progress, 0) / total) : 0;
  const highCritical = assets.filter((item) => item.criticidad === "Alta").length;
  const inProduction = assets.filter((item) => item.etapa === "Produccion").length;
  const criticalPending = assets.reduce((sum, item) => sum + item.pendingHigh, 0);
  const evidencePending = assets.reduce((sum, item) => sum + item.withoutEvidence, 0);

  const stageCounts = countBy(assets, "etapa");
  const criticalityCounts = countBy(assets, "criticidad");
  const allAssessments = assets.flatMap((item) => item.assessments);
  const chapterProgress = byChapter(allAssessments);
  const chapterRows = chapterProgress
    .map((item) => `<div class="asset-metric-row"><span>${esc(item.capitulo)}</span><strong>${item.avance}%</strong><div class="progress"><i style="width:${item.avance}%"></i></div></div>`)
    .join("");
  const stageRows = Object.entries(stageCounts)
    .map(([label, count]) => `<div class="distribution-row"><span>${esc(label || "Sin etapa")}</span><strong>${count}</strong></div>`)
    .join("");
  const criticalityRows = Object.entries(criticalityCounts)
    .map(([label, count]) => `<div class="distribution-row"><span>${esc(label || "Sin criticidad")}</span><strong>${count}</strong></div>`)
    .join("");
  const riskRows = assets
    .slice()
    .sort((a, b) => b.pendingHigh - a.pendingHigh || a.progress - b.progress)
    .slice(0, 8)
    .map((item) => `<tr><td><strong>${esc(item.nombre)}</strong><span>${esc(item.area || "Sin area")}</span></td><td>${esc(item.ownerName)}</td><td>${esc(item.etapa)}</td><td>${item.progress}%</td><td>${item.pendingHigh}</td><td>${item.withoutEvidence}</td><td><a href="/soluciones/${item.id}/plan">Plan</a> · <a href="/soluciones/${item.id}/reporte">Reporte</a></td></tr>`)
    .join("");
  const assetRows = assets
    .map((item) => `<tr><td><strong>${esc(item.nombre)}</strong><span>${esc(item.descripcion || "")}</span></td><td>${esc(item.ownerName)}</td><td>${esc(item.etapa)}</td><td>${esc(item.criticidad)}</td><td><div class="table-progress"><strong>${item.progress}%</strong><div class="progress"><i style="width:${item.progress}%"></i></div></div></td><td>${esc(item.next)}</td><td><a href="/soluciones/${item.id}/diagnostico">Diagnostico</a> · <a href="/soluciones/${item.id}/plan">Plan</a> · <a href="/soluciones/${item.id}/reporte">Reporte</a></td></tr>`)
    .join("");

  return layout(
    "Panel de activos",
    `<section class="section-head asset-head"><div><p class="eyebrow">Seguimiento de activos</p><h1>Estado transversal de soluciones digitales.</h1><p>Vista consolidada para seguimiento de productos, brechas, evidencias y proximos pasos del Modelo de Soluciones.</p></div><a class="button button-primary" href="/soluciones/nueva">Registrar solucion</a></section><section class="asset-kpis"><article><span>Activos registrados</span><strong>${total}</strong><p>Soluciones en seguimiento</p></article><article><span>Avance promedio</span><strong>${avg}%</strong><p>Promedio de tareas aplicables</p></article><article><span>Criticidad alta</span><strong>${highCritical}</strong><p>Activos declarados alta</p></article><article><span>En produccion</span><strong>${inProduction}</strong><p>Activos operativos</p></article><article><span>Pendientes alta prioridad</span><strong>${criticalPending}</strong><p>Tareas altas no cerradas</p></article><article><span>Sin evidencia</span><strong>${evidencePending}</strong><p>Tareas aplicables sin respaldo</p></article></section><section class="asset-grid"><article class="asset-panel"><h2>Avance por capitulo</h2>${chapterRows || "<p>No hay tareas aplicables.</p>"}</article><article class="asset-panel"><h2>Distribucion por etapa</h2>${stageRows || "<p>Sin datos.</p>"}</article><article class="asset-panel"><h2>Distribucion por criticidad</h2>${criticalityRows || "<p>Sin datos.</p>"}</article></section><section class="asset-panel wide-panel"><div class="section-head compact-head"><div><h2>Principales brechas</h2><p>Activos ordenados por cantidad de pendientes de alta prioridad.</p></div></div><div class="asset-table-wrap"><table class="asset-table"><thead><tr><th>Activo</th><th>Responsable</th><th>Etapa</th><th>Avance</th><th>Altas pendientes</th><th>Sin evidencia</th><th>Acciones</th></tr></thead><tbody>${riskRows || "<tr><td colspan='7'>No hay activos registrados.</td></tr>"}</tbody></table></div></section><section class="asset-panel wide-panel"><div class="section-head compact-head"><div><h2>Inventario de activos</h2><p>Listado completo de soluciones con avance, siguiente tarea y accesos rapidos.</p></div></div><div class="asset-table-wrap"><table class="asset-table"><thead><tr><th>Activo</th><th>Responsable</th><th>Etapa</th><th>Criticidad</th><th>Avance</th><th>Proximo paso</th><th>Acciones</th></tr></thead><tbody>${assetRows || "<tr><td colspan='7'>No hay activos registrados.</td></tr>"}</tbody></table></div></section>`,
    user,
  );
}

function countBy(items, field) {
  return items.reduce((acc, item) => {
    const key = item[field] || "Sin dato";
    acc[key] = (acc[key] || 0) + 1;
    return acc;
  }, {});
}

function newSolution(user) {
  const question = (name, text, help) => `<div class="wizard-step"><div class="step-kicker">Pregunta</div><h2>${text}</h2><p class="step-help">${help}</p><fieldset class="answer-cards"><label><input type="radio" name="${name}" value="si"><span>Si</span></label><label><input type="radio" name="${name}" value="no" checked><span>No</span></label><label><input type="radio" name="${name}" value="nose"><span>No se</span></label></fieldset></div>`;
  return layout("Nueva solucion", `<section class="guided-shell"><aside class="guided-aside"><p class="eyebrow">Registro de solucion</p><h1>Datos iniciales para determinar aplicabilidad.</h1><p>Complete la informacion disponible. Las respuestas "No se" quedan reflejadas como aspectos a revisar en el plan.</p><ol class="mini-steps"><li class="is-current">Datos basicos</li><li>Datos y alcance</li><li>Integraciones</li><li>Operacion</li></ol></aside><form class="wizard-form guided-form" method="post" data-wizard><div class="wizard-progress"><span data-step-label>Paso 1 de 13</span><div class="progress"><i data-step-bar style="width:8%"></i></div></div><div class="wizard-step is-active"><div class="step-kicker">Datos basicos</div><h2>Identificacion de la solucion</h2><p class="step-help">Indique un nombre reconocible y una descripcion breve del alcance.</p><label>Nombre de la solucion<input name="nombre" required placeholder="Ej. Portal de tramites"></label><label>Descripcion breve<textarea name="descripcion" rows="3" placeholder="Que hace y para que usuarios o proceso"></textarea></label></div><div class="wizard-step"><div class="step-kicker">Responsables</div><h2>Responsables y area</h2><p class="step-help">Registre referentes iniciales para coordinar decisiones y evidencias.</p><label>Area<input name="area" placeholder="Area responsable"></label><div class="two-cols"><label>Responsable de producto<input name="responsable_producto" value="${esc(user.name || "")}"></label><label>Responsable tecnico<input name="responsable_tecnico"></label></div></div><div class="wizard-step"><div class="step-kicker">Etapa</div><h2>Etapa y criticidad</h2><p class="step-help">La etapa ordena las tareas aplicables por momento del ciclo de vida.</p><label>Etapa<select name="etapa"><option>Idea</option><option>Diseno</option><option>Desarrollo</option><option>Pruebas</option><option>Produccion</option></select></label><label>Criticidad<select name="criticidad"><option>Baja</option><option selected>Media</option><option>Alta</option></select></label></div>${question("usa_datos_personales", "Maneja datos personales?", "Incluye nombre, cedula, correo, telefono, domicilio, usuario o cualquier dato que permita identificar a una persona.")}${question("usa_datos_sensibles", "Maneja datos sensibles?", "Por ejemplo salud, biometria u otros datos que requieren especial cuidado.")}${question("intercambia_organismos", "Intercambia informacion con otros organismos?", "Puede ser consumir datos, enviar datos o coordinar servicios con otra institucion.")}${question("expone_api", "Expone APIs o servicios?", "Marque si otros sistemas consumen servicios de esta solucion, sean REST, SOAP u otro mecanismo.")}${question("usa_nube_presidencia", "Usa nube de Presidencia?", "Si no esta definido, marque No se para revisarlo con infraestructura.")}${question("tiene_proveedor", "Tiene proveedor externo?", "Permite identificar responsabilidades, entregables y evidencias a solicitar.")}${question("requiere_alta_disponibilidad", "Requiere alta disponibilidad?", "Marque Si si la solucion debe seguir operando ante fallas o tiene impacto alto si se detiene.")}${question("publica_datos_abiertos", "Publicara datos abiertos?", "Datos publicados para reutilizacion publica, con formato, metadatos y frecuencia definida.")}${question("usa_analitica", "Usa analitica avanzada, IA o algoritmos?", "Incluye modelos, reglas automatizadas, tableros predictivos o transformaciones complejas.")}<div class="wizard-step"><div class="step-kicker">Confirmacion</div><h2>Generar diagnostico inicial</h2><p class="step-help">Se creara una lista de capitulos aplicables, tareas por categoria y evidencias esperadas.</p><div class="ready-box"><strong>Resultado esperado</strong><span>Diagnostico inicial y plan de trabajo editable para la solucion.</span></div></div><div class="wizard-actions"><button class="button" type="button" data-prev>Anterior</button><button class="button button-primary" type="button" data-next>Siguiente</button><button class="button button-primary is-hidden" type="submit" data-submit>Ver diagnostico</button></div></form></section>`, user);
}

function diagnose(id, user) {
  const data = store();
  const solution = data.solutions.find((s) => s.id === id && (canViewAll(user) || s.owner_username === userKey(user)));
  if (!solution) return null;
  const items = applicable(solution);
  const chapters = {};
  items.forEach((item) => {
    chapters[item.capitulo] = chapters[item.capitulo] || { count: 0, reason: item.por_que_aplica };
    chapters[item.capitulo].count += 1;
  });
  const cardsWithIcons = Object.entries(chapters).map(([capitulo, item]) => `<article class="chapter-card chapter-${esc((chapterMeta[capitulo]?.className || "default"))}"><div class="chapter-card-head">${chapterIcon(capitulo)}<span class="state state-pendiente">Pendiente</span></div><h3>${esc(capitulo)}</h3><p>${esc(item.reason)}</p><strong>${item.count} tareas sugeridas</strong></article>`).join("");
  const recs = assessments(data, solution).slice(0, 3).map((item, index) => `<article class="first-step-card"><div class="step-number">${index + 1}</div><div class="first-step-body"><div class="first-step-top"><span class="area-chip ${esc(chapterMeta[item.capitulo]?.className || "default")}">${esc(item.capitulo)}</span><span>${esc(item.prioridad)}</span></div><h3>${esc(item.titulo)}</h3><p>${esc(item.que_hacer)}</p><div class="evidence-line"><strong>Evidencia sugerida</strong><span>${esc(item.evidencia_esperada)}</span></div></div></article>`).join("");
  return layout(`Diagnostico - ${solution.nombre}`, `<section class="diagnosis-hero"><div><p class="eyebrow">Resultado inicial</p><h1>${esc(solution.nombre)}</h1><p>Estos son los temas aplicables. La prioridad ahora es completar datos clave del diagnostico y revisar el plan de tareas.</p></div><div class="guide-panel"><span>Siguiente accion</span><strong>Afinar diagnostico</strong><p>Responde preguntas complementarias por capitulo. Son opcionales y mejoran la precision del plan.</p><a class="button button-primary" href="/soluciones/${id}/afinar">Afinar diagnostico</a><a class="button" href="/soluciones/${id}/plan">Ver plan</a></div></section><div class="chapter-grid">${cardsWithIcons}</div><section class="next-panel first-steps-panel"><div class="section-head compact-head"><div><p class="eyebrow">Guia inicial</p><h2>Tres primeros pasos</h2><p>Ordenados para destrabar la conversacion inicial y juntar evidencia sin resolver todo de una vez.</p></div><a class="button" href="/soluciones/${id}/plan">Abrir plan completo</a></div><div class="first-steps-grid">${recs}</div></section>`, user);
}

function refinementQuestions(solution) {
  const questions = [];
  const add = (chapter, key, title, help) => questions.push({ chapter, key, title, help });
  add("General", "alcance_definido", "El alcance funcional esta definido?", "Ayuda a validar responsables, limites de la solucion y decisiones iniciales.");
  if (Number(solution.usa_datos_personales) || Number(solution.usa_datos_sensibles)) {
    add("Datos", "datos_conservacion_definida", "Ya existe criterio de conservacion de datos?", "Permite identificar tareas sobre ciclo de vida, archivo y eliminacion.");
    add("Datos", "datos_transferencias_identificadas", "Hay transferencias de datos identificadas?", "Incluye intercambios con organismos, proveedores u otros sistemas.");
    add("Datos", "datos_prueba_reales", "Se usaran datos reales en ambientes de prueba?", "Activa revisiones sobre proteccion de datos fuera de produccion.");
  }
  if (Number(solution.expone_api) || Number(solution.intercambia_organismos)) {
    add("Interoperabilidad", "api_contrato_existente", "Existe contrato OpenAPI, WSDL o equivalente?", "Permite priorizar documentacion, versionado y validacion de servicios.");
    add("Interoperabilidad", "api_consumidores_identificados", "Estan identificados los consumidores del servicio?", "Ayuda a gestionar seguridad, versionado y comunicacion de cambios.");
    add("Interoperabilidad", "usa_eventos_pubsub", "El intercambio funciona por eventos o novedades?", "Permite evaluar Publish & Subscribe u otro patron de integracion.");
  }
  if (Number(solution.usa_nube_presidencia) || ["Pruebas", "Produccion"].includes(solution.etapa)) {
    add("Infraestructura", "infra_contactos_definidos", "Estan definidos contactos y escalamiento?", "Necesario para soporte, incidentes y operacion.");
    add("Infraestructura", "infra_recursos_estimados", "Estan estimados recursos y ambientes?", "Ayuda a planificar capacidad, redes, accesos y despliegue.");
  }
  add("Arquitectura", "arq_documento_existente", "Existe documento de arquitectura?", "Permite ordenar vistas, decisiones, requerimientos no funcionales y despliegue.");
  add("Arquitectura", "observabilidad_definida", "Estan definidos logs, metricas y alertas?", "Clave para operacion, soporte e incidentes.");
  if (Number(solution.requiere_alta_disponibilidad)) {
    add("Arquitectura", "ha_plan_definido", "Existe plan de alta disponibilidad y respaldos?", "Permite revisar continuidad, recuperacion y monitoreo.");
  }
  add("Seguridad", "seg_roles_definidos", "Estan definidos roles y permisos?", "Ayuda a revisar autenticacion, autorizacion y auditoria.");
  if (Number(solution.tiene_proveedor)) {
    add("Seguridad", "proveedor_evidencias_acordadas", "El proveedor tiene evidencias y responsabilidades acordadas?", "Permite controlar entregables, accesos y soporte.");
  }
  return questions;
}

function refineDiagnosis(id, user) {
  const data = store();
  const solution = data.solutions.find((s) => s.id === id && (canViewAll(user) || s.owner_username === userKey(user)));
  if (!solution) return null;
  const answers = solution.refinements || {};
  const groups = {};
  refinementQuestions(solution).forEach((question) => {
    groups[question.chapter] = groups[question.chapter] || [];
    groups[question.chapter].push(question);
  });
  const total = Object.values(groups).flat().length;
  const answered = Object.keys(answers).filter((key) => answers[key]).length;
  const percent = total ? Math.round((answered / total) * 100) : 0;
  const sections = Object.entries(groups)
    .map(([chapter, rows]) => `<section class="refine-section"><div class="refine-section-head">${chapterIcon(chapter)}<div><h2>${esc(chapter)}</h2><p>${rows.length} preguntas complementarias</p></div></div><div class="refine-grid">${rows
      .map((q) => `<fieldset class="refine-question"><legend>${esc(q.title)}</legend><p>${esc(q.help)}</p><div class="segmented"><label><input type="radio" name="${esc(q.key)}" value="si" ${answers[q.key] === "si" ? "checked" : ""}><span>Si</span></label><label><input type="radio" name="${esc(q.key)}" value="no" ${answers[q.key] === "no" ? "checked" : ""}><span>No</span></label><label><input type="radio" name="${esc(q.key)}" value="nose" ${!answers[q.key] || answers[q.key] === "nose" ? "checked" : ""}><span>No se</span></label></div></fieldset>`)
      .join("")}</div></section>`)
    .join("");
  return layout(
    `Afinar diagnostico - ${solution.nombre}`,
    `<section class="section-head refine-head"><div><p class="eyebrow">Afinar diagnostico</p><h1>${esc(solution.nombre)}</h1><p>Preguntas complementarias para mejorar el plan sin hacer pesado el registro inicial.</p></div><div class="refine-progress"><span>Completitud</span><strong>${percent}%</strong><div class="progress"><i style="width:${percent}%"></i></div></div></section><form method="post" class="refine-form">${sections}<div class="sticky-actions"><a class="button" href="/soluciones/${id}/diagnostico">Volver al diagnostico</a><button class="button button-primary" type="submit">Guardar y actualizar plan</button></div></form>`,
    user,
  );
}

function plan(id, user) {
  const data = store();
  const solution = data.solutions.find((s) => s.id === id && (canViewAll(user) || s.owner_username === userKey(user)));
  if (!solution) return null;
  const items = assessments(data, solution);
  const progress = byChapter(items).map((item) => `<div><span>${esc(item.capitulo)}</span><strong>${item.avance}%</strong><div class="progress"><i style="width:${item.avance}%"></i></div></div>`).join("");
  const chapters = {};
  items.forEach((item) => {
    chapters[item.capitulo] = chapters[item.capitulo] || [];
    chapters[item.capitulo].push(item);
  });
  const body = Object.entries(chapters)
    .sort(([a], [b]) => a.localeCompare(b, "es"))
    .map(([chapter, rows], index) => {
      const done = rows.filter((item) => item.estado === "Cumple").length;
      const open = index === 0 ? " open" : "";
      const meta = chapterMeta[chapter]?.className || "default";
      return `<details class="category-panel chapter-${esc(meta)}"${open}><summary><div class="category-title">${chapterIcon(chapter)}<div><h2>${esc(chapter)}</h2><p>${rows.length} tareas · ${done} completas · ${rows.length - done} pendientes</p></div></div><span class="category-toggle">Ver tareas</span></summary><div class="task-list category-task-list">${rows.map(taskCard).join("")}</div></details>`;
    })
    .join("");
  return layout(`Plan - ${solution.nombre}`, `<section class="section-head"><div><p class="eyebrow">Plan de trabajo</p><h1>${esc(solution.nombre)}</h1><p>Las tareas estan agrupadas por categoria. Abri cada categoria para revisar detalle, evidencia y responsables.</p></div><a class="button" href="/soluciones/${id}/reporte">Ver reporte</a></section><div class="chapter-progress">${progress}</div><section class="category-list">${body}</section>`, user);
}

function taskCard(item) {
  const states = ["Pendiente", "Parcial", "Cumple", "No cumple", "No aplica"].map((state) => `<option ${item.estado === state ? "selected" : ""}>${state}</option>`).join("");
  const stateClass = item.estado.toLowerCase().replaceAll(" ", "-");
  return `<details class="task-card task-accordion"><summary><div class="task-summary-main"><div class="task-title-line"><h3>${esc(item.titulo)}</h3><span class="state state-${esc(stateClass)}">${esc(item.estado)}</span></div><p>${esc(item.descripcion_simple)}</p><div class="task-summary-tags"><span>${esc(item.codigo)}</span><span>${esc(item.etapa)}</span><span>${esc(item.prioridad)}</span></div></div><span class="task-open-label">Abrir</span></summary><div class="task-detail"><div class="task-info-grid"><section><span>Por que aplica</span><p>${esc(item.por_que_aplica)}</p></section><section><span>Que hacer</span><p>${esc(item.que_hacer)}</p></section><section><span>Evidencia sugerida</span><p>${esc(item.evidencia_esperada)}</p></section><section><span>Responsable sugerido</span><p>${esc(item.responsable_sugerido)}</p></section></div><form method="post" class="evidence-form evidence-form-panel"><input type="hidden" name="assessment_id" value="${item.id}"><div class="form-section-title"><strong>Actualizar seguimiento</strong><span>Registra avance, evidencia y responsable de esta tarea.</span></div><label>Estado<select name="estado">${states}</select></label><label>Evidencia o enlace<input name="evidencia" value="${esc(item.evidencia)}" placeholder="URL, documento, ticket o referencia"></label><label>Responsable<input name="responsable" value="${esc(item.responsable)}" placeholder="${esc(item.responsable_sugerido)}"></label><label>Fecha compromiso<input type="date" name="fecha_compromiso" value="${esc(item.fecha_compromiso)}"></label><label class="wide">Observacion<textarea name="observacion" rows="3" placeholder="Comentario breve sobre estado, bloqueo o decision">${esc(item.observacion)}</textarea></label><div class="form-actions"><button class="button button-primary" type="submit">Guardar seguimiento</button></div></form></div></details>`;
}

function report(id, user) {
  const data = store();
  const solution = data.solutions.find((s) => s.id === id && (canViewAll(user) || s.owner_username === userKey(user)));
  if (!solution) return null;
  const items = assessments(data, solution);
  const progress = byChapter(items).map((item) => `<div><span>${esc(item.capitulo)}</span><strong>${item.avance}%</strong><div class="progress"><i style="width:${item.avance}%"></i></div></div>`).join("");
  const rows = items.map((item) => `<div class="report-row"><span>${esc(item.codigo)}</span><span>${esc(item.titulo)}</span><span>${esc(item.estado)}</span><span>${esc(item.evidencia || "Sin evidencia cargada")}</span></div>`).join("");
  return layout(`Reporte - ${solution.nombre}`, `<section class="report-head"><div><p class="eyebrow">Reporte ejecutivo</p><h1>${esc(solution.nombre)}</h1><p>Reporte simple para compartir avance, pendientes y proximos pasos.</p><p class="muted">Generado el ${new Date().toLocaleString("es-UY")}</p></div><a class="button button-primary" href="/soluciones/${id}/reporte.csv">Exportar CSV</a></section><section class="report-summary"><div><span>Etapa</span><strong>${esc(solution.etapa)}</strong></div><div><span>Criticidad</span><strong>${esc(solution.criticidad)}</strong></div><div><span>Responsable producto</span><strong>${esc(solution.responsable_producto || "Sin definir")}</strong></div><div><span>Responsable tecnico</span><strong>${esc(solution.responsable_tecnico || "Sin definir")}</strong></div></section><section class="stage-section"><h2>Estado por capitulo</h2><div class="chapter-progress">${progress}</div></section><section class="stage-section"><h2>Evidencias y pendientes</h2><div class="report-table"><div class="report-row report-row-head"><span>Codigo</span><span>Tarea</span><span>Estado</span><span>Evidencia</span></div>${rows}</div></section>`, user);
}

function parseBody(req) {
  return new Promise((resolve) => {
    let body = "";
    req.on("data", (chunk) => (body += chunk));
    req.on("end", () => resolve(querystring.parse(body)));
  });
}

function redirect(res, location) {
  res.writeHead(302, { Location: location });
  res.end();
}

function send(res, status, body, type = "text/html; charset=utf-8", extraHeaders = {}) {
  res.writeHead(status, { "Content-Type": type, ...extraHeaders });
  res.end(body);
}

async function handleRequest(req, res) {
  const url = new URL(req.url, `http://localhost:${PORT}`);
  if (url.pathname.startsWith("/static/")) {
    const file = path.join(ROOT, url.pathname);
    if (!file.startsWith(path.join(ROOT, "static")) || !fs.existsSync(file)) return send(res, 404, "No encontrado", "text/plain");
    const ext = path.extname(file).toLowerCase();
    const type = {
      ".css": "text/css",
      ".js": "application/javascript",
      ".png": "image/png",
      ".jpg": "image/jpeg",
      ".jpeg": "image/jpeg",
      ".svg": "image/svg+xml",
      ".webp": "image/webp",
    }[ext] || "application/octet-stream";
    return send(res, 200, fs.readFileSync(file), type);
  }
  if (req.method === "GET" && url.pathname === "/login") return send(res, 200, loginPage());
  if (req.method === "POST" && url.pathname === "/login") {
    const form = await parseBody(req);
    const email = String(form.email || form.username || "").trim().toLowerCase();
    const password = String(form.password || "");
    if (!email || !password) return send(res, 200, loginPage("Ingresa correo electronico y clave."));
    const data = store();
    const user = data.users.find((item) => item.email === email || item.username === email);
    if (!user) return send(res, 200, loginPage("Ese correo no esta registrado. Registrate para crear una cuenta."));
    if (user && user.password !== password) return send(res, 200, loginPage("La clave no coincide para ese correo."));
    if (!user.email) {
      user.email = email;
      save(data);
    }
    return send(res, 302, "", "text/plain", {
      Location: "/",
      "Set-Cookie": `ams_user=${encodeURIComponent(user.email)}; Path=/; SameSite=Lax`,
    });
  }
  if (req.method === "GET" && url.pathname === "/registro") return send(res, 200, registerPage());
  if (req.method === "POST" && url.pathname === "/registro") {
    const form = await parseBody(req);
    const name = String(form.name || "").trim();
    const email = String(form.email || form.username || "").trim().toLowerCase();
    const role = form.role === "seguimiento" ? "seguimiento" : "producto";
    const password = String(form.password || "");
    const confirm = String(form.confirm_password || "");
    const values = { name, email, role };
    if (!name || !email || !password) return send(res, 200, registerPage("Completa nombre, correo electronico y clave.", values));
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return send(res, 200, registerPage("Ingresa un correo electronico valido.", values));
    if (password.length < 4) return send(res, 200, registerPage("La clave debe tener al menos 4 caracteres.", values));
    if (password !== confirm) return send(res, 200, registerPage("Las claves no coinciden.", values));
    const data = store();
    if (data.users.some((item) => item.email === email || item.username === email)) return send(res, 200, registerPage("Ese correo ya esta registrado. Proba ingresar o usa otro correo.", values));
    data.users.push({ username: email, email, password, name, role });
    save(data);
    return send(res, 302, "", "text/plain", {
      Location: "/",
      "Set-Cookie": `ams_user=${encodeURIComponent(email)}; Path=/; SameSite=Lax`,
    });
  }
  if (req.method === "GET" && url.pathname === "/logout") {
    return send(res, 302, "", "text/plain", {
      Location: "/login",
      "Set-Cookie": "ams_user=; Path=/; Max-Age=0; SameSite=Lax",
    });
  }
  const user = requireUser(req, res);
  if (!user) return;
  if (req.method === "GET" && url.pathname === "/") return send(res, 200, dashboard(user));
  if (req.method === "GET" && url.pathname === "/activos") {
    if (!canViewAll(user)) return send(res, 403, "No autorizado", "text/plain");
    return send(res, 200, assetDashboard(user));
  }
  if (req.method === "GET" && url.pathname === "/soluciones/nueva") return send(res, 200, newSolution(user));
  if (req.method === "POST" && url.pathname === "/soluciones/nueva") {
    const form = await parseBody(req);
    const data = store();
    const now = new Date().toISOString();
    const solution = { id: data.nextId++, owner_username: user.email || user.username, fecha_creacion: now, fecha_actualizacion: now };
    ["nombre", "descripcion", "area", "responsable_producto", "responsable_tecnico", "etapa", "criticidad"].forEach((field) => (solution[field] = form[field] || ""));
    boolFields.forEach((field) => (solution[field] = form[field] === "si" ? 1 : 0));
    data.solutions.push(solution);
    ensureAssessments(data, solution);
    save(data);
    return redirect(res, `/soluciones/${solution.id}/diagnostico`);
  }
  const match = url.pathname.match(/^\/soluciones\/(\d+)\/(diagnostico|plan|reporte|reporte\.csv)$/);
  if (match) {
    const id = Number(match[1]);
    if (req.method === "POST" && match[2] === "plan") {
      const form = await parseBody(req);
      const data = store();
      const solution = data.solutions.find((s) => s.id === id && (canViewAll(user) || s.owner_username === userKey(user)));
      if (!solution) return send(res, 404, "No encontrado", "text/plain");
      const item = data.assessments.find((a) => a.id === Number(form.assessment_id) && a.solution_id === id);
      if (item) Object.assign(item, { estado: form.estado, evidencia: form.evidencia, observacion: form.observacion, responsable: form.responsable, fecha_compromiso: form.fecha_compromiso });
      save(data);
      return redirect(res, `/soluciones/${id}/plan`);
    }
    if (match[2] === "diagnostico") return send(res, 200, diagnose(id, user) || "No encontrado");
    if (match[2] === "plan") return send(res, 200, plan(id, user) || "No encontrado");
    if (match[2] === "reporte") return send(res, 200, report(id, user) || "No encontrado");
    if (match[2] === "reporte.csv") {
      const data = store();
      const solution = data.solutions.find((s) => s.id === id && (canViewAll(user) || s.owner_username === userKey(user)));
      if (!solution) return send(res, 404, "No encontrado", "text/plain");
      const csv = assessments(data, solution).map((item) => [item.codigo, item.capitulo, item.titulo, item.estado, item.evidencia].map((v) => `"${String(v || "").replaceAll('"', '""')}"`).join(",")).join("\n");
      res.writeHead(200, { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": "attachment; filename=reporte.csv" });
      return res.end(`Codigo,Capitulo,Tarea,Estado,Evidencia\n${csv}`);
    }
  }
  const refineMatch = url.pathname.match(/^\/soluciones\/(\d+)\/afinar$/);
  if (refineMatch) {
    const id = Number(refineMatch[1]);
    if (req.method === "GET") return send(res, 200, refineDiagnosis(id, user) || "No encontrado");
    if (req.method === "POST") {
      const form = await parseBody(req);
      const data = store();
      const solution = data.solutions.find((s) => s.id === id && (canViewAll(user) || s.owner_username === userKey(user)));
      if (!solution) return send(res, 404, "No encontrado", "text/plain");
      solution.refinements = solution.refinements || {};
      refinementQuestions(solution).forEach((question) => {
        solution.refinements[question.key] = form[question.key] || "nose";
      });
      solution.fecha_actualizacion = new Date().toISOString();
      ensureAssessments(data, solution);
      save(data);
      return redirect(res, `/soluciones/${id}/plan`);
    }
  }
  send(res, 404, "No encontrado", "text/plain");
}

if (require.main === module) {
  http.createServer(handleRequest).listen(PORT, "127.0.0.1", () => {
    console.log(`Asistente listo en http://127.0.0.1:${PORT}`);
  });
}

module.exports = handleRequest;
