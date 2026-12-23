/* Interfaz de la calculadora. La lógica de cálculo vive en js/calculo.js (window.Calculo). */
(function () {
    'use strict';

    const $ = id => document.getElementById(id);
    const form = $('formulario');
    const btnCalcular = $('calcular');
    const resultado = $('resultado');
    const cajaErrores = $('errores');

    const MESES = ['ENERO', 'FEBRERO', 'MARZO', 'ABRIL', 'MAYO', 'JUNIO', 'JULIO', 'AGOSTO',
        'SEPTIEMBRE', 'OCTUBRE', 'NOVIEMBRE', 'DICIEMBRE'];
    const PREFS = ['contrato', 'antiguedad', 'obrasocial'];

    const pesos = new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', minimumFractionDigits: 2 });
    const numero = n => n.toLocaleString('es-AR', { maximumFractionDigits: 2 });
    const titulo = s => s.charAt(0) + s.slice(1).toLowerCase();

    let ESCALAS = null;
    let ultimo = null; // último resultado calculado

    // ── Almacenamiento seguro (modo incógnito / bloqueado) ───────────────
    const guardar = (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* sin almacenamiento */ } };
    const leer = k => { try { return localStorage.getItem(k); } catch (e) { return null; } };

    // ── Creación de elementos sin innerHTML ─────────────────────────────
    function el(tag, attrs, ...hijos) {
        const n = document.createElement(tag);
        for (const [k, v] of Object.entries(attrs || {})) {
            if (k === 'class') n.className = v; else n.setAttribute(k, v);
        }
        for (const h of hijos) if (h != null) n.append(h);
        return n;
    }

    // ── Tema claro / oscuro ─────────────────────────────────────────────
    const btnTema = $('toggle-tema');
    function actualizarBotonTema() {
        const oscuro = document.documentElement.getAttribute('data-bs-theme') === 'dark';
        btnTema.setAttribute('aria-label', oscuro ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro');
    }
    btnTema.addEventListener('click', () => {
        const nuevo = document.documentElement.getAttribute('data-bs-theme') === 'dark' ? 'light' : 'dark';
        document.documentElement.setAttribute('data-bs-theme', nuevo);
        guardar('tema', nuevo);
        actualizarBotonTema();
    });
    actualizarBotonTema();

    // ── Carga de escalas ────────────────────────────────────────────────
    async function cargarEscalas() {
        try {
            const resp = await fetch(`escalas.json?t=${Date.now()}`, { cache: 'no-cache' });
            if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
            ESCALAS = await resp.json();
            poblarMeses();
            restaurarPreferencias();
            btnCalcular.disabled = false;
        } catch (err) {
            console.error('Error cargando escalas:', err);
            mostrarErrores(['No se pudieron cargar las escalas salariales. Revisá tu conexión y recargá la página.']);
            $('mes').replaceChildren(el('option', { value: '' }, 'No disponible'));
        }
    }

    function mesActualClave() {
        const hoy = new Date();
        return `${MESES[hoy.getMonth()]} ${hoy.getFullYear()}`;
    }

    function poblarMeses() {
        const sel = $('mes');
        const claves = Object.keys(ESCALAS);
        sel.replaceChildren(el('option', { value: '' }, 'Elegí el mes'),
            ...claves.map(k => el('option', { value: k, translate: 'no' }, titulo(k))));
        sel.value = claves.includes(mesActualClave()) ? mesActualClave() : claves[claves.length - 1];
    }

    function restaurarPreferencias() {
        for (const id of PREFS) {
            const v = leer('pref_' + id);
            if (v !== null) $(id).value = v;
        }
    }

    // ── Paneles condicionales ───────────────────────────────────────────
    const valorRadio = nombre => (form.querySelector(`input[name="${nombre}"]:checked`) || {}).value || '';
    const esAguinaldo = () => valorRadio('modo') === 'aguinaldo';

    function sincronizarPaneles() {
        const ag = esAguinaldo();
        form.dataset.modo = ag ? 'aguinaldo' : 'sueldo';
        form.querySelectorAll('.solo-aguinaldo').forEach(n => { n.hidden = !ag; });
        form.querySelectorAll('.solo-sueldo').forEach(n => { n.hidden = ag; });
        $('mes-etiqueta').textContent = ag ? 'Mejor mes del semestre' : 'Mes a liquidar';
        $('faltas-detalle').hidden = valorRadio('faltas') !== 'SI';
        $('vacaciones-detalle').hidden = !$('vacaciones_check').checked;
        actualizarReparto();
    }
    form.addEventListener('change', sincronizarPaneles);

    // ── Vacaciones: reparto de días según el corte del 25 ───────────────
    const fechaCorta = iso => { const [, m, d] = iso.split('-'); return `${Number(d)}/${Number(m)}`; };
    function mesVecino(mes, delta) {
        const [nombre, anio] = mes.split(' ');
        const t = new Date(Number(anio), MESES.indexOf(nombre) + delta, 1);
        return `${MESES[t.getMonth()].toLowerCase()} ${t.getFullYear()}`;
    }
    const plural = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;

    // Devuelve el reparto si las fechas son válidas, o null
    function repartoActual() {
        const mes = $('mes').value, desde = $('vac_desde').value, hasta = $('vac_hasta').value;
        if (!mes || !desde || !hasta || hasta < desde) return null;
        return window.Calculo.repartoVacaciones(mes, desde, hasta);
    }

    function actualizarReparto() {
        const caja = $('vac_reparto');
        const mes = $('mes').value;
        if (mes && MESES.includes(mes.split(' ')[0])) {
            const v = window.Calculo.ventanaLiquidacion(mes);
            const iso = t => new Date(t).toISOString().slice(0, 10);
            $('ventana-nota').textContent = `El sueldo de ${mes.toLowerCase()} toma las novedades del ` +
                `${fechaCorta(iso(v.desde))} al ${fechaCorta(iso(v.hasta))}. Si tus vacaciones se pasan de esas fechas, ` +
                'los días que quedan afuera se pagan en el otro sueldo.';
        }
        const r = $('vacaciones_check').checked ? repartoActual() : null;
        caja.classList.remove('reparto--error');
        if (!r) { caja.hidden = true; caja.replaceChildren(); return; }
        const partes = [`De tus ${plural(r.total, 'día', 'días')} de vacaciones, `,
            el('strong', {}, `${r.enEsteSueldo} ${r.enEsteSueldo === 1 ? 'entra' : 'entran'} en este sueldo`)];
        const resto = [];
        if (r.antes) resto.push(`${plural(r.antes, 'día corresponde', 'días corresponden')} al sueldo de ${mesVecino(mes, -1)}`);
        if (r.despues) resto.push(`${plural(r.despues, 'día se paga', 'días se pagan')} en el sueldo de ${mesVecino(mes, 1)}`);
        if (resto.length) partes.push(' y ' + resto.join(' y '));
        partes.push('.');
        if (!r.enEsteSueldo) {
            caja.classList.add('reparto--error');
            partes.splice(0, partes.length, `Ninguno de esos días entra en el sueldo de ${mes.toLowerCase()} ` +
                `(del ${fechaCorta(r.ventana.desde)} al ${fechaCorta(r.ventana.hasta)}). Revisá las fechas o el mes elegido.`);
        }
        caja.replaceChildren(...partes);
        caja.hidden = false;
    }
    ['vac_desde', 'vac_hasta', 'mes'].forEach(id => $(id).addEventListener('input', actualizarReparto));

    // ── Lectura y validación ────────────────────────────────────────────
    function leerNumero(id, { entero = false, min = 0, max = Infinity, requerido = false } = {}) {
        const input = $(id);
        if (input.validity.badInput) return { error: true };
        if (input.value.trim() === '') return requerido ? { error: true } : { valor: 0 };
        const v = Number(input.value);
        if (!Number.isFinite(v) || v < min || v > max || (entero && !Number.isInteger(v))) return { error: true };
        return { valor: v };
    }

    function etiquetaDe(id) {
        const l = form.querySelector(`label[for="${id}"]`);
        return l ? l.textContent.trim() : id;
    }

    function limpiarErrores() {
        form.querySelectorAll('.is-invalid').forEach(n => n.classList.remove('is-invalid'));
        cajaErrores.hidden = true;
        cajaErrores.replaceChildren();
    }

    function mostrarErrores(mensajes, ids = []) {
        const lista = el('ul');
        mensajes.forEach((m, i) => {
            const id = ids[i];
            lista.append(el('li', {}, id ? el('a', { href: '#' + id, 'data-foco': id }, m) : m));
        });
        cajaErrores.replaceChildren(
            mensajes.length > 1 ? 'Revisá estos datos:' : 'Revisá este dato:', lista);
        cajaErrores.hidden = false;
    }

    cajaErrores.addEventListener('click', ev => {
        const id = ev.target.getAttribute && ev.target.getAttribute('data-foco');
        if (id) { ev.preventDefault(); $(id).focus(); }
    });

    function leerEntrada() {
        const errores = [];
        const marcar = (id, msg) => {
            const n = $(id);
            (n.closest('.pregunta') || n).classList.add('is-invalid');
            errores.push({ id, msg });
        };
        const feedback = id => form.querySelector(`#${id} ~ .invalid-feedback`)?.textContent || 'Valor inválido.';

        const mes = $('mes').value, contrato = $('contrato').value, obraSocial = $('obrasocial').value;
        if (!mes || !ESCALAS[mes]) marcar('mes', 'Elegí el mes a liquidar.');
        if (!contrato) marcar('contrato', 'Elegí tu contrato.');
        else if (mes && ESCALAS[mes] && !ESCALAS[mes][contrato]) marcar('contrato', `No hay escala de ${contrato} para ${titulo(mes)}.`);
        if (!obraSocial) marcar('obrasocial', 'Elegí tu obra social.');

        const entero = (id, max, requerido = false, min = 0) => {
            const r = leerNumero(id, { entero: true, min, max, requerido });
            if (r.error) { marcar(id, `${etiquetaDe(id)}: ${feedback(id).toLowerCase()}`); return 0; }
            return r.valor;
        };
        const decimal = (id, max) => {
            const r = leerNumero(id, { max });
            if (r.error) { marcar(id, `${etiquetaDe(id)}: ${feedback(id).toLowerCase()}`); return 0; }
            return r.valor;
        };

        const faltas = valorRadio('faltas') === 'SI';
        let faltasJustificadas = false, diasFalta = 0;
        if (faltas) {
            const j = valorRadio('justificadas');
            if (!j) marcar('justificadas-no', 'Indicá si las faltas fueron justificadas.');
            faltasJustificadas = j === 'SI';
            diasFalta = entero('cfaltas', 30, true, 1);
        }

        const aguinaldo = esAguinaldo();
        let diasVacaciones = 0, diasVacacionesTotal = 0, adelantoVacaciones = 0, vacDesde = '', vacHasta = '';
        if (!aguinaldo && $('vacaciones_check').checked) {
            vacDesde = $('vac_desde').value; vacHasta = $('vac_hasta').value;
            if (!vacDesde) marcar('vac_desde', 'Ingresá el primer día de vacaciones.');
            if (!vacHasta) marcar('vac_hasta', 'Ingresá el último día de vacaciones.');
            else if (vacDesde && vacHasta < vacDesde) marcar('vac_hasta', 'El último día de vacaciones no puede ser anterior al primero.');
            const r = repartoActual();
            if (r && mes && ESCALAS[mes]) {
                if (r.total > 60) marcar('vac_hasta', 'Las vacaciones no pueden durar más de 60 días corridos.');
                else if (!r.enEsteSueldo) marcar('vac_desde', `Ninguno de esos días entra en el sueldo de ${titulo(mes)} (del ${fechaCorta(r.ventana.desde)} al ${fechaCorta(r.ventana.hasta)}).`);
                diasVacaciones = r.enEsteSueldo;
                diasVacacionesTotal = r.total;
            }
            adelantoVacaciones = decimal('vac_adelanto', 100000000);
            if (diasFalta + diasVacaciones > 30) {
                marcar(faltas ? 'cfaltas' : 'vac_hasta', 'Los días de vacaciones de este sueldo más los días de falta no pueden superar 30.');
            }
        }

        let diasTrabajadosSemestre = 0;
        if (aguinaldo && mes && ESCALAS[mes]) {
            const sem = window.Calculo.semestreDe(mes);
            diasTrabajadosSemestre = entero('dias_semestre', sem.dias, false, 1);
        }

        const entrada = {
            mes, contrato, obraSocial,
            antiguedad: entero('antiguedad', 50),
            faltas, faltasJustificadas, diasFalta,
            llegadasTarde: valorRadio('tarde') === 'SI',
            feriados: entero('feriados', 31),
            nocturnas: decimal('nocturnas', 300),
            extras50: decimal('extras50', 200),
            extras100: decimal('extras100', 200),
            extras100noct: decimal('extras100noct', 200),
            diasVacaciones, diasVacacionesTotal, adelantoVacaciones, vacDesde, vacHasta,
            diasTrabajadosSemestre
        };
        return { entrada, errores, aguinaldo };
    }

    // ── Render del recibo ───────────────────────────────────────────────
    function filas(items) {
        // items: [concepto, importe, esDetalle?]
        return items.filter(([, imp]) => imp > 0).map(([concepto, imp, detalle]) =>
            el('tr', detalle ? { class: 'detalle-linea' } : {}, el('td', {}, concepto), el('td', {}, pesos.format(imp))));
    }

    function seccion(tituloSec, items, total, extraClase) {
        const cuerpo = filas(items);
        if (!cuerpo.length) return null;
        return el('section', { class: 'recibo__seccion' + (extraClase ? ' ' + extraClase : '') },
            el('h3', {}, tituloSec),
            el('table', {},
                el('tbody', {}, ...cuerpo),
                el('tfoot', {}, el('tr', {}, el('td', {}, 'Total'), el('td', {}, pesos.format(total))))));
    }

    function lineasAcuerdoNR(nombre, a) {
        if (!a) return [];
        return [
            [nombre, a.monto],
            ['Antigüedad', a.antiguedad, true],
            ['Feriado', a.feriado, true],
            ['Horas extras 50%', a.extras50, true],
            ['Horas extras 100%', a.extras100, true],
            ['Horas extras nocturnas 100%', a.extras100noct, true],
            ['Vacaciones', a.vacaciones, true],
            ['Puntualidad', a.puntualidad, true],
            ['Presentismo', a.presentismo, true]
        ];
    }

    const ordinal = n => (n === 1 ? '1.er' : '2.º');

    function seccionesAguinaldo(r) {
        const s = r.semestre, d = r.descuentos;
        return [
            { titulo: 'Haberes', total: r.totales.haberes, items: [[`S.A.C. ${ordinal(s.numero)} semestre ${s.anio}`, r.haberes.sac]] },
            { titulo: 'No remunerativo', total: r.totales.noRemunerativo, items: [['S.A.C. no remunerativo', r.noRemunerativo.sacNR]] },
            {
                titulo: 'Descuentos', total: r.totales.descuentos, clase: 'recibo__seccion--descuentos', items: [
                    ['Aporte jubilatorio SIJP (11%)', d.sijp],
                    ['Aporte INSSJP (3%)', d.inssjp],
                    ['Aporte obra social (3%)', d.obraSocial],
                    ['Aporte obra social acuerdo (3% s/ no remunerativo)', d.obraSocialAcuerdo],
                    ['CCT 688/14 (1,5%)', d.cct688]
                ]
            }
        ];
    }

    function armarSecciones(r) {
        if (r.semestre) return seccionesAguinaldo(r);
        const e = r.entrada, h = r.haberes, n = r.noRemunerativo, d = r.descuentos;
        const vacTxt = e.diasVacacionesTotal > e.diasVacaciones
            ? `${e.diasVacaciones} de ${e.diasVacacionesTotal} días` : `${e.diasVacaciones} días`;
        const pctPres = !e.faltas ? 10 : (e.faltasJustificadas ? 6 : 0);
        const diasTrabajados = 30 - e.diasFalta - e.diasVacaciones;
        return [
            {
                titulo: 'Haberes', total: r.totales.haberes, items: [
                    [`Sueldo de convenio (${diasTrabajados} días)`, h.sueldo],
                    [`Pago de vacaciones (${vacTxt})`, h.vacaciones],
                    [`Días de licencia (${e.diasFalta})`, h.licencia],
                    [`Feriado trabajado (${e.feriados})`, h.feriado],
                    [`Adicional por antigüedad (${e.antiguedad}%)`, h.antiguedad],
                    [`Presentismo (${pctPres}%)`, h.presentismo],
                    ['Puntualidad (0,5%)', h.puntualidad],
                    [`Adicional hora nocturna (${numero(e.nocturnas)} h)`, h.nocturnas],
                    [`Horas extras 50% (${numero(e.extras50)} h)`, h.extras50],
                    [`Horas extras 100% (${numero(e.extras100)} h)`, h.extras100],
                    [`Horas extras nocturnas 100% (${numero(e.extras100noct)} h)`, h.extras100noct],
                    ['Acuerdo junio 2025', h.acuerdoRem],
                    ['Presentismo', h.acuerdoRemPresentismo, true],
                    ['Antigüedad', h.acuerdoRemAntiguedad, true],
                    ['Puntualidad', h.acuerdoRemPuntualidad, true],
                    ['Feriado', h.acuerdoRemFeriado, true]
                ]
            },
            {
                titulo: 'No remunerativo', total: r.totales.noRemunerativo, items: [
                    ...lineasAcuerdoNR('Acuerdo julio 2025', n.jul2025),
                    ...lineasAcuerdoNR('Acuerdo diciembre 2025', n.dic2025),
                    ...lineasAcuerdoNR('Acuerdo abril 2026', n.abr2026),
                    ['Suma no remunerativa única vez (cuota 1)', n.cuota1],
                    ['Suma no remunerativa única vez (cuota 2)', n.cuota2]
                ]
            },
            {
                titulo: 'Descuentos', total: r.totales.descuentos, clase: 'recibo__seccion--descuentos', items: [
                    ['Aporte jubilatorio SIJP (11%)', d.sijp],
                    ['Aporte INSSJP (3%)', d.inssjp],
                    ['Aporte obra social (3%)', d.obraSocial],
                    ['Aporte obra social acuerdo (3% s/ no remunerativo)', d.obraSocialAcuerdo],
                    ['CTT S. Fallecimiento', d.cttFallecimiento],
                    ['CCT 688/14 (1,5%)', d.cct688],
                    [`Adelanto de vacaciones (${vacTxt})`, d.adelantoVacaciones]
                ]
            }
        ];
    }

    // Título y nota del resultado (pantalla y PDF)
    function encabezado(r) {
        const contratoTxt = r.entrada.contrato.replace('hs', ' hs');
        if (!r.semestre) {
            return { titulo: `${titulo(r.entrada.mes)} · ${contratoTxt}`, etiqueta: 'Neto estimado a cobrar', nota: '' };
        }
        const s = r.semestre, m = r.mejorMes.totales;
        let nota = `Sobre el sueldo de ${titulo(r.entrada.mes)}: remunerativo ${pesos.format(m.haberes)}` +
            ` y no remunerativo sin sumas únicas ${pesos.format(m.noRemunerativo - r.mejorMes.noRemunerativo.cuota1 - r.mejorMes.noRemunerativo.cuota2)}.`;
        if (r.proporcion < 1) nota += ` Proporcional a ${r.entrada.diasTrabajadosSemestre} de ${s.dias} días del semestre.`;
        return { titulo: `Aguinaldo ${ordinal(s.numero)} semestre ${s.anio} · ${contratoTxt}`, etiqueta: 'Aguinaldo neto estimado', nota };
    }

    function mostrarResultado(r) {
        const enc = encabezado(r);
        $('resultado-titulo').textContent = enc.titulo;
        $('neto-etiqueta').textContent = enc.etiqueta;
        $('resultado-extra').textContent = enc.nota;
        $('resultado-extra').hidden = !enc.nota;
        $('neto').textContent = pesos.format(r.totales.neto);
        $('recibo').replaceChildren(...armarSecciones(r)
            .map(s => seccion(s.titulo, s.items, s.total, s.clase)).filter(Boolean));
        resultado.querySelector('.resultado__desactualizado')?.remove();
        resultado.classList.remove('resultado--viejo', 'entra');
        resultado.hidden = false;
        void resultado.offsetWidth; // reinicia la animación
        resultado.classList.add('entra');
        const suave = !matchMedia('(prefers-reduced-motion: reduce)').matches;
        resultado.scrollIntoView({ behavior: suave ? 'smooth' : 'auto', block: 'start' });
    }

    // Si cambian los datos después de calcular, el resultado queda marcado como desactualizado
    form.addEventListener('input', marcarDesactualizado);
    form.addEventListener('change', marcarDesactualizado);
    function marcarDesactualizado() {
        if (resultado.hidden || resultado.classList.contains('resultado--viejo')) return;
        resultado.classList.add('resultado--viejo');
        resultado.querySelector('.resultado__neto').append(
            el('p', { class: 'resultado__desactualizado' }, 'Cambiaste datos: tocá Calcular para actualizar el resultado.'));
    }

    // ── Calcular ────────────────────────────────────────────────────────
    form.addEventListener('submit', ev => {
        ev.preventDefault();
        if (!ESCALAS) return;
        limpiarErrores();
        const { entrada, errores, aguinaldo } = leerEntrada();
        if (errores.length) {
            mostrarErrores(errores.map(x => x.msg), errores.map(x => x.id));
            $(errores[0].id).focus();
            return;
        }
        PREFS.forEach(id => guardar('pref_' + id, $(id).value));
        ultimo = aguinaldo ? window.Calculo.calcularAguinaldo(ESCALAS, entrada) : window.Calculo.calcular(ESCALAS, entrada);
        mostrarResultado(ultimo);
    });

    // ── Limpiar ─────────────────────────────────────────────────────────
    $('limpiar').addEventListener('click', () => {
        form.reset();
        limpiarErrores();
        if (ESCALAS) { poblarMeses(); restaurarPreferencias(); }
        sincronizarPaneles();
        resultado.hidden = true;
        ultimo = null;
        window.scrollTo({ top: 0, behavior: 'auto' });
        $('mes').focus();
    });

    // ── Compartir ───────────────────────────────────────────────────────
    $('btn-whatsapp').addEventListener('click', () => {
        if (!ultimo) return;
        const que = ultimo.semestre
            ? `Mi aguinaldo estimado del ${ordinal(ultimo.semestre.numero)} semestre ${ultimo.semestre.anio}`
            : `Mi sueldo estimado de ${titulo(ultimo.entrada.mes)}`;
        const texto = `${que} es ${pesos.format(ultimo.totales.neto)}. ` +
            `Calculado con la calculadora de Ornella Meolans: ${location.origin}${location.pathname}`;
        window.open(`https://api.whatsapp.com/send?text=${encodeURIComponent(texto)}`, '_blank', 'noopener');
    });

    // jsPDF se carga recién cuando se pide el PDF (≈350 KB), con verificación de integridad
    const LIBS_PDF = [
        ['https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js',
            'sha384-JcnsjUPPylna1s1fvi1u12X5qjY5OL56iySh75FdtrwhO/SWXgMjoVqcKyIIWOLk'],
        ['https://cdnjs.cloudflare.com/ajax/libs/jspdf-autotable/3.5.25/jspdf.plugin.autotable.min.js',
            'sha384-GbQVk5KsTZEMJtvSbtmGpderuiERKpKVVFucxROOKnIXvtg03h3pORjyyGlPD6UO']
    ];
    let cargaPdf = null;
    function cargarScript([src, integrity]) {
        return new Promise((ok, mal) => {
            const s = el('script', { src, integrity, crossorigin: 'anonymous' });
            s.onload = ok;
            s.onerror = () => mal(new Error('No se pudo cargar ' + src));
            document.head.append(s);
        });
    }
    function cargarJsPDF() {
        if (!cargaPdf) {
            cargaPdf = LIBS_PDF.reduce((p, lib) => p.then(() => cargarScript(lib)), Promise.resolve())
                .catch(err => { cargaPdf = null; throw err; });
        }
        return cargaPdf;
    }

    $('btn-pdf').addEventListener('click', async () => {
        if (!ultimo) return;
        const btn = $('btn-pdf');
        const textoOriginal = btn.textContent;
        btn.disabled = true;
        btn.textContent = 'Generando PDF…';
        try {
            await cargarJsPDF();
            generarPDF(ultimo);
        } catch (err) {
            console.error(err);
            mostrarErrores(['No se pudo generar el PDF. Revisá tu conexión e intentá de nuevo.']);
        } finally {
            btn.disabled = false;
            btn.textContent = textoOriginal;
        }
    });

    function generarPDF(r) {
        const { jsPDF } = window.jspdf;
        const doc = new jsPDF();
        const enc = encabezado(r);
        const marca = [67, 97, 238];

        doc.setFont('helvetica', 'bold');
        doc.setFontSize(16);
        doc.setTextColor(...marca);
        doc.text(r.semestre ? 'Aguinaldo estimado' : 'Recibo de sueldo estimado', 105, 16, { align: 'center' });
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(10);
        doc.setTextColor(90);
        doc.text(enc.titulo, 105, 23, { align: 'center' });

        const body = [];
        for (const s of armarSecciones(r)) {
            const items = s.items.filter(([, imp]) => imp > 0);
            if (!items.length) continue;
            body.push([{ content: s.titulo.toUpperCase(), colSpan: 2, styles: { fontStyle: 'bold', fillColor: [238, 241, 253], textColor: [40, 40, 60] } }]);
            items.forEach(([c, imp, det]) => body.push([(det ? '    ' : '') + c, pesos.format(imp)]));
            body.push([{ content: 'Total', styles: { fontStyle: 'bold' } }, { content: pesos.format(s.total), styles: { fontStyle: 'bold' } }]);
        }

        doc.autoTable({
            startY: 30,
            head: [['Concepto', 'Importe']],
            body,
            theme: 'plain',
            headStyles: { fillColor: marca, textColor: 255, fontSize: 9 },
            styles: { fontSize: 8.5, cellPadding: 1.8 },
            columnStyles: { 1: { halign: 'right', cellWidth: 45 } }
        });

        const y = doc.lastAutoTable.finalY + 10;
        doc.setFillColor(238, 241, 253);
        doc.roundedRect(50, y, 110, 20, 3, 3, 'F');
        doc.setFontSize(10);
        doc.setTextColor(60);
        doc.text(enc.etiqueta, 105, y + 7, { align: 'center' });
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(14);
        doc.setTextColor(...marca);
        doc.text(pesos.format(r.totales.neto), 105, y + 15, { align: 'center' });
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8);
        doc.setTextColor(120);
        doc.text('Cálculo aproximado: puede haber diferencias con el recibo original.', 105, y + 28, { align: 'center' });
        if (enc.nota) doc.text(doc.splitTextToSize(enc.nota, 170), 105, y + 34, { align: 'center' });

        const nombre = r.semestre ? `Aguinaldo_${r.semestre.numero}_semestre_${r.semestre.anio}` : `Sueldo_${r.entrada.mes.replace(/\s+/g, '_')}`;
        doc.save(`${nombre}.pdf`);
    }

    sincronizarPaneles();
    cargarEscalas();
})();
