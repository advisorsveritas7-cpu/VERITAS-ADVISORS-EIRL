// Esquemas de los formatos HSE (basados en los formatos ALFACO / RHIDROPERU).
// Se usan en el celular (formulario digital y cuadro del ATS), en el panel y en los reportes.
// Tipos de campo: text, textarea, date, time, select (op), tabla (cols), check (items con SI/NO/N/A)
(function (raiz) {
  const SINO = ['SI', 'NO', 'N/A'];
  const personal = (req) => ({ k: 'personal', l: 'Personal que realiza la actividad', t: 'tabla', req, min: req ? 1 : 0,
    cols: [{ k: 'nombre', l: 'Apellidos y nombres' }, { k: 'dni', l: 'DNI' }, { k: 'cargo', l: 'Cargo' }] });

  const herramientas = (titulo, codigo) => ({
    titulo, codigo,
    campos: [
      { k: 'lugar', l: 'Lugar', t: 'text', req: true },
      { k: 'responsable', l: 'Responsable de área', t: 'text' },
      { k: 'fecha', l: 'Fecha de inspección', t: 'date', req: true },
      { k: 'items', l: 'Herramientas y/o equipos', t: 'tabla', req: true, min: 1, cols: [
        { k: 'herramienta', l: 'Herramienta / equipo' },
        { k: 'codigo', l: 'Código' },
        { k: 'estado', l: 'Estado', t: 'select', op: ['Buenas condiciones', 'Malas condiciones', 'No aplica'] },
        { k: 'obs', l: 'Observaciones' }] },
      { k: 'inspector', l: 'Inspeccionado por (HSE)', t: 'text' }
    ],
    filas: 'items', resumen: 'lugar'
  });

  const E = {
    ats: {
      titulo: 'Análisis de Trabajo Seguro (ATS)', codigo: 'HSE-F-00-36',
      campos: [
        { k: 'area', l: 'Área', t: 'text' },
        { k: 'actividad', l: 'Actividad a realizar', t: 'text', req: true },
        { k: 'direccion', l: 'Dirección / frente', t: 'text' },
        { k: 'fecha', l: 'Fecha', t: 'date', req: true },
        { k: 'hora_inicio', l: 'Hora inicio', t: 'time' },
        { k: 'hora_fin', l: 'Hora fin', t: 'time' },
        { k: 'supervisor', l: 'Supervisor', t: 'text' },
        { k: 'prevencionista', l: 'Prevencionista', t: 'text' },
        { k: 'pasos', l: 'Pasos del trabajo', t: 'tabla', req: true, min: 1, cols: [
          { k: 'paso', l: 'Paso del trabajo' }, { k: 'peligros', l: 'Peligros' },
          { k: 'riesgos', l: 'Riesgos' }, { k: 'medidas', l: 'Medidas de control' }] },
        personal(false)
      ],
      // Lo que el capataz escribe en letra clara cuando envía la foto del ATS en papel
      cuadro: ['actividad', 'area', 'direccion', 'supervisor'],
      filas: 'pasos', resumen: 'actividad'
    },
    charla: {
      titulo: 'Registro de inducción, capacitación, entrenamiento y simulacros (Charla)', codigo: 'HSE-F-00-14',
      campos: [
        { k: 'tipo', l: 'Tipo de actividad', t: 'select', req: true, op: ['Charla de 5 minutos', 'Inducción', 'Reinducción', 'Capacitación', 'Entrenamiento', 'Sensibilización', 'Simulacro', 'Otros'] },
        { k: 'tema', l: 'Temas expuestos', t: 'textarea', req: true },
        { k: 'expositor', l: 'Nombre del expositor', t: 'text', req: true },
        { k: 'procedencia', l: 'Procedencia del expositor', t: 'select', op: ['Interno', 'Externo'] },
        { k: 'fecha', l: 'Fecha', t: 'date', req: true },
        { k: 'hora_inicio', l: 'Hora inicio', t: 'time' },
        { k: 'hora_fin', l: 'Hora fin', t: 'time' },
        { k: 'material', l: 'Material didáctico', t: 'select', op: ['Físico', 'Digital', 'Ninguno'] },
        { k: 'participantes', l: 'Participantes', t: 'tabla', req: true, min: 1, cols: [
          { k: 'nombre', l: 'Apellidos y nombres' }, { k: 'dni', l: 'DNI o CE' },
          { k: 'area', l: 'Área' }, { k: 'cargo', l: 'Cargo' }] }
      ],
      filas: 'participantes', resumen: 'tema'
    },
    herramientas: herramientas('Inspección de herramientas manuales y eléctricas', 'HSE-F-00-42'),
    maquinas: herramientas('Inspección de máquinas de poder', 'HSE-F-00-42'),
    caliente: {
      titulo: 'Permiso de trabajo en caliente', codigo: '',
      campos: [
        { k: 'ubicacion', l: 'Ubicación del trabajo', t: 'text', req: true },
        { k: 'descripcion', l: 'Descripción del trabajo', t: 'text', req: true },
        { k: 'empresa', l: 'Empresa contratista', t: 'text' },
        { k: 'fecha', l: 'Fecha', t: 'date', req: true },
        { k: 'hora_inicio', l: 'Hora inicio', t: 'time' },
        { k: 'hora_fin', l: 'Hora término', t: 'time' },
        { k: 'verificacion', l: 'Verificación', t: 'check', req: true, items: [
          'Se identificaron los peligros y el personal fue instruido',
          'Extintor operativo a menos de 10 m',
          'Área libre de materiales combustibles o inflamables',
          'Se designó vigía de fuego',
          'Equipo de soldadura / oxicorte en buen estado',
          'EPP para soldadura (careta, guantes, mandil, escarpines)',
          'Área señalizada y aislada',
          'Ventilación adecuada'] },
        { k: 'emisor', l: 'Emisor del permiso', t: 'text' },
        personal(true)
      ],
      filas: 'personal', resumen: 'descripcion'
    },
    altura: {
      titulo: 'Permiso de trabajos en altura', codigo: 'HSE-F-00-58',
      campos: [
        { k: 'ubicacion', l: 'Ubicación del trabajo', t: 'text', req: true },
        { k: 'descripcion', l: 'Descripción del trabajo', t: 'text', req: true },
        { k: 'empresa', l: 'Empresa contratista', t: 'text' },
        { k: 'fecha', l: 'Fecha', t: 'date', req: true },
        { k: 'hora_inicio', l: 'Hora inicio', t: 'time' },
        { k: 'hora_fin', l: 'Hora término', t: 'time' },
        { k: 'inspeccion', l: 'Inspección del área de trabajo', t: 'check', req: true, items: [
          'Se realizó la identificación de los peligros',
          'Sistema de protección contra caídas (arnés, línea de vida, anclajes)',
          'EPP normado (casco con barbiquejo, lentes, protección auditiva)',
          'Zona inferior aislada y señalizada',
          'Arnés sin empalmes, dobleces ni grietas',
          'Etiquetas y certificación de equipos revisadas',
          'Puntos de anclaje independientes y evaluados',
          'Escaleras con zapatas antideslizantes y sujetas',
          'Andamios homologados, completos y estables',
          'Kit de rescate accesible y en buen estado'] },
        { k: 'epp', l: 'Elementos de protección', t: 'check', items: [
          'Línea de vida vertical', 'Línea de vida horizontal', 'Eslinga de posicionamiento',
          'Arnés de cuerpo entero', 'Casco con barbiquejo', 'Guantes', 'Lentes de protección', 'Señalización de la zona'] },
        { k: 'emisor', l: 'Emisor', t: 'text' },
        { k: 'receptor', l: 'Receptor', t: 'text' },
        personal(true)
      ],
      filas: 'personal', resumen: 'descripcion'
    },
    protocolo: {
      titulo: 'Protocolo – Prueba de hermeticidad', codigo: '',
      campos: [
        { k: 'ubicacion', l: 'Ubicación', t: 'text' },
        { k: 'prueba', l: 'Prueba', t: 'text' },
        { k: 'presion_prueba', l: 'Presión de prueba (PSI)', t: 'text' },
        { k: 'duracion', l: 'Tiempo de prueba (min)', t: 'text' },
        { k: 'presion_final', l: 'Presión final (PSI)', t: 'text' },
        { k: 'resultado', l: 'Resultado de la prueba', t: 'select', req: true, op: ['Aprobada', 'Observada', 'Desaprobada'] },
        { k: 'responsable', l: 'Responsable de la prueba', t: 'text' },
        { k: 'supervisor', l: 'Supervisor / testigo', t: 'text' }
      ],
      // En el celular la ubicación y la prueba se eligen aparte
      formulario: ['presion_prueba', 'duracion', 'presion_final', 'resultado', 'responsable', 'supervisor'],
      filas: null, resumen: 'ubicacion'
    },
    generico: {
      titulo: 'Otro formato', codigo: '',
      campos: [
        { k: 'titulo', l: 'Nombre del formato', t: 'text', req: true },
        { k: 'descripcion', l: 'Descripción / contenido', t: 'textarea', req: true },
        { k: 'fecha', l: 'Fecha', t: 'date', req: true },
        personal(false)
      ],
      filas: 'personal', resumen: 'titulo'
    }
  };

  const NOMBRES = { ats: 'ATS', charla: 'Charla / capacitación', herramientas: 'Inspección de herramientas',
    maquinas: 'Máquinas de poder', caliente: 'Trabajo en caliente', altura: 'Trabajo en altura', protocolo: 'Protocolo (pruebas de hermeticidad)', generico: 'Otro / genérico' };
  // Las 3 pruebas de hermeticidad de cada protocolo
  const PRUEBAS = { 1: '1ª prueba – Tendido', 2: '2ª prueba – Levantamiento de puntos', 3: '3ª prueba – Mayólica instalada' };

  // Plantilla vacía (para la lectura con IA)
  function plantilla(esq) {
    const o = {};
    esq.campos.forEach((c) => {
      if (c.t === 'tabla') o[c.k] = [Object.fromEntries(c.cols.map((x) => [x.k, '']))];
      else if (c.t === 'check') o[c.k] = Object.fromEntries(c.items.map((i) => [i, '']));
      else o[c.k] = '';
    });
    return o;
  }

  // Valida datos; 'solo' limita a una lista de claves (cuadro del ATS)
  function validar(esq, d, solo) {
    d = d || {};
    for (const c of esq.campos) {
      if (solo && !solo.includes(c.k)) continue;
      if (!c.req) continue;
      if (c.t === 'tabla') {
        const filas = (d[c.k] || []).filter((f) => Object.values(f || {}).some((v) => String(v || '').trim()));
        if (filas.length < (c.min || 1)) return `Complete al menos ${c.min || 1} fila en "${c.l}"`;
      } else if (c.t === 'check') {
        const v = d[c.k] || {};
        if (c.items.some((i) => !v[i])) return `Marque todas las preguntas de "${c.l}"`;
      } else if (!String(d[c.k] || '').trim()) return `Complete "${c.l}"`;
    }
    return null;
  }

  // Une la lectura de IA con lo escrito por el capataz (lo escrito manda)
  function unir(lectura, datos) {
    const r = Object.assign({}, lectura || {});
    Object.entries(datos || {}).forEach(([k, v]) => {
      const vacio = v == null || v === '' || (Array.isArray(v) && !v.some((f) => Object.values(f || {}).some((x) => String(x || '').trim())));
      if (!vacio) r[k] = v;
    });
    return r;
  }

  const api = { ESQUEMAS: E, NOMBRES, PRUEBAS, SINO, plantilla, validar, unir };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else raiz.HSE = api;
})(typeof window !== 'undefined' ? window : globalThis);
