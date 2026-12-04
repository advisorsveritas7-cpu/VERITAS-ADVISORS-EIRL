// Dibuja formularios a partir de los esquemas (celular y panel)
(function () {
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  // contenedor: elemento; esq: esquema; datos: valores iniciales
  // opts: { solo: [claves], onChange: fn, hoy: 'AAAA-MM-DD' }
  function crear(contenedor, esq, datos, opts = {}) {
    datos = JSON.parse(JSON.stringify(datos || {}));
    const campos = esq.campos.filter((c) => !opts.solo || opts.solo.includes(c.k));
    contenedor.innerHTML = '';
    contenedor.classList.add('hse-form');
    const cambio = () => opts.onChange && opts.onChange(leer());

    campos.forEach((c) => {
      const caja = document.createElement('div');
      caja.className = 'hse-campo';
      caja.dataset.k = c.k;
      const etiqueta = `<label class="hse-l">${esc(c.l)}${c.req ? ' <span class="hse-req">*</span>' : ''}</label>`;
      const v = datos[c.k];

      if (c.t === 'tabla') {
        caja.innerHTML = etiqueta + '<div class="hse-filas"></div><button type="button" class="hse-mas">+ Agregar fila</button>';
        const filas = caja.querySelector('.hse-filas');
        const agregar = (f = {}) => {
          const d = document.createElement('div');
          d.className = 'hse-fila';
          d.innerHTML = c.cols.map((col) => `<div class="hse-celda"><span>${esc(col.l)}</span>${
            col.t === 'select'
              ? `<select data-c="${col.k}"><option value=""></option>${col.op.map((o) => `<option ${f[col.k] === o ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select>`
              : `<textarea rows="1" data-c="${col.k}">${esc(f[col.k] || '')}</textarea>`}</div>`).join('') +
            '<button type="button" class="hse-quitar" title="Quitar fila">×</button>';
          d.querySelector('.hse-quitar').onclick = () => { d.remove(); if (!filas.children.length) agregar(); cambio(); };
          d.querySelectorAll('textarea').forEach(crecer);
          filas.appendChild(d);
        };
        (Array.isArray(v) && v.length ? v : [{}]).forEach(agregar);
        caja.querySelector('.hse-mas').onclick = () => { agregar(); cambio(); };
      } else if (c.t === 'check') {
        const vals = v || {};
        caja.innerHTML = etiqueta + c.items.map((it, i) => `<div class="hse-check"><span>${esc(it)}</span><div class="hse-op" data-i="${i}">${
          ['SI', 'NO', 'N/A'].map((o) => `<button type="button" class="${vals[it] === o ? 'act' : ''}" data-v="${o}">${o}</button>`).join('')}</div></div>`).join('');
        caja.querySelectorAll('.hse-op').forEach((g) => g.querySelectorAll('button').forEach((b) => b.onclick = () => {
          g.querySelectorAll('button').forEach((x) => x.classList.toggle('act', x === b)); cambio();
        }));
      } else if (c.t === 'select') {
        caja.innerHTML = etiqueta + `<select data-k="${c.k}"><option value=""></option>${c.op.map((o) => `<option ${v === o ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select>`;
      } else if (c.t === 'textarea') {
        caja.innerHTML = etiqueta + `<textarea data-k="${c.k}" rows="3">${esc(v || '')}</textarea>`;
      } else {
        const tipo = c.t === 'date' ? 'date' : c.t === 'time' ? 'time' : 'text';
        const val = v || (c.t === 'date' && opts.hoy ? opts.hoy : '');
        caja.innerHTML = etiqueta + `<input type="${tipo}" data-k="${c.k}" value="${esc(val)}">`;
      }
      contenedor.appendChild(caja);
    });
    contenedor.oninput = cambio;
    contenedor.onchange = cambio;

    function leer() {
      const r = {};
      campos.forEach((c) => {
        const caja = contenedor.querySelector(`.hse-campo[data-k="${c.k}"]`);
        if (c.t === 'tabla') {
          r[c.k] = [...caja.querySelectorAll('.hse-fila')].map((f) => Object.fromEntries([...f.querySelectorAll('[data-c]')].map((i) => [i.dataset.c, i.value.trim()])))
            .filter((f) => Object.values(f).some((x) => x));
        } else if (c.t === 'check') {
          r[c.k] = {};
          caja.querySelectorAll('.hse-op').forEach((g) => {
            const a = g.querySelector('button.act');
            r[c.k][c.items[Number(g.dataset.i)]] = a ? a.dataset.v : '';
          });
        } else r[c.k] = caja.querySelector('[data-k]').value.trim();
      });
      return r;
    }
    return { leer };
  }

  function crecer(t) {
    const f = () => { t.style.height = 'auto'; t.style.height = t.scrollHeight + 'px'; };
    t.addEventListener('input', f); setTimeout(f, 0);
  }

  // Vista de solo lectura (panel)
  function html(esq, d) {
    d = d || {};
    return esq.campos.map((c) => {
      const v = d[c.k];
      if (c.t === 'tabla') {
        const filas = Array.isArray(v) ? v : [];
        if (!filas.length) return '';
        return `<div class="hse-ver"><b>${esc(c.l)}</b><table><tr>${c.cols.map((x) => `<th>${esc(x.l)}</th>`).join('')}</tr>${
          filas.map((f) => `<tr>${c.cols.map((x) => `<td>${esc(f[x.k])}</td>`).join('')}</tr>`).join('')}</table></div>`;
      }
      if (c.t === 'check') {
        const o = v || {};
        if (!Object.values(o).some((x) => x)) return '';
        return `<div class="hse-ver"><b>${esc(c.l)}</b><table>${c.items.map((i) => `<tr><td>${esc(i)}</td><td style="width:50px;text-align:center"><b>${esc(o[i] || '–')}</b></td></tr>`).join('')}</table></div>`;
      }
      if (!v) return '';
      return `<div class="hse-ver-l"><span>${esc(c.l)}:</span> ${esc(v)}</div>`;
    }).join('') + (d._firma ? `<div class="hse-ver"><b>Firma${d._firmante ? ' de ' + esc(d._firmante) : ''}</b><br><img src="${d._firma}" style="max-width:240px;border:1px solid #ddd;border-radius:6px;background:#fff"></div>` : '');
  }

  // Firma con el dedo
  function firma(canvas) {
    const ctx = canvas.getContext('2d');
    let dib = false, vacia = true;
    const ajustar = () => {
      const r = canvas.getBoundingClientRect();
      canvas.width = r.width * 2; canvas.height = r.height * 2;
      ctx.scale(2, 2); ctx.lineWidth = 2.2; ctx.lineCap = 'round'; ctx.strokeStyle = '#0b2a6b';
      vacia = true;
    };
    const pos = (e) => { const r = canvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
    canvas.style.touchAction = 'none';
    canvas.onpointerdown = (e) => { dib = true; vacia = false; ctx.beginPath(); ctx.moveTo(...pos(e)); canvas.setPointerCapture(e.pointerId); };
    canvas.onpointermove = (e) => { if (dib) { ctx.lineTo(...pos(e)); ctx.stroke(); } };
    canvas.onpointerup = canvas.onpointercancel = () => { dib = false; };
    setTimeout(ajustar, 0);
    return {
      limpiar: () => { ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, canvas.width, canvas.height); ajustar(); },
      vacia: () => vacia,
      imagen: () => (vacia ? '' : canvas.toDataURL('image/png'))
    };
  }

  const CSS = `
  .hse-form .hse-campo{margin-bottom:12px}
  .hse-l{display:block;font-size:14px;font-weight:600;margin:0 0 6px}
  .hse-req{color:#c0392b}
  .hse-form input,.hse-form select,.hse-form textarea{width:100%;font:inherit;padding:10px;border:1px solid #d9dee5;border-radius:8px;background:#fff;box-sizing:border-box}
  .hse-form textarea{resize:vertical;overflow:hidden}
  .hse-fila{border:1px solid #d9dee5;border-radius:10px;padding:10px 34px 4px 10px;margin-bottom:8px;position:relative;background:#fafbfc;display:grid;gap:6px}
  .hse-celda span{display:block;font-size:12px;color:#667085;margin-bottom:2px}
  .hse-quitar{position:absolute;top:6px;right:6px;width:24px;height:24px;border-radius:50%;border:0;background:#e5e7eb;color:#333;font-size:15px;line-height:1;cursor:pointer}
  .hse-mas{border:1px dashed #1d5b86;background:#f6fafd;color:#1d5b86;border-radius:8px;padding:8px 12px;font:inherit;font-weight:600;cursor:pointer}
  .hse-check{display:flex;gap:10px;align-items:center;justify-content:space-between;padding:8px 0;border-bottom:1px solid #eef0f3;font-size:14px}
  .hse-op{display:flex;gap:4px;flex-shrink:0}
  .hse-op button{border:1px solid #d9dee5;background:#fff;border-radius:6px;padding:6px 8px;font:inherit;font-size:12px;font-weight:600;cursor:pointer;min-width:38px}
  .hse-op button.act[data-v="SI"]{background:#1f8a4c;color:#fff;border-color:#1f8a4c}
  .hse-op button.act[data-v="NO"]{background:#c0392b;color:#fff;border-color:#c0392b}
  .hse-op button.act[data-v="N/A"]{background:#667085;color:#fff;border-color:#667085}
  .hse-ver{margin:10px 0}
  .hse-ver table{width:100%;border-collapse:collapse;margin-top:4px;font-size:13px}
  .hse-ver th,.hse-ver td{border:1px solid #e3e6ea;padding:5px 6px;text-align:left;vertical-align:top}
  .hse-ver th{background:#f4f6f8;font-size:12px}
  .hse-ver-l{margin:3px 0;font-size:14px}.hse-ver-l span{color:#667085}
  @media(min-width:700px){.hse-fila{grid-template-columns:repeat(auto-fit,minmax(150px,1fr))}}`;
  const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);

  window.Formulario = { crear, html, firma, esc };
})();
