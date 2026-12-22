const MIN_TERMS = 2;
const MAX_TERMS = 10;
const SCALE_MIN = 0.01;
const SCALE_MAX = 1000;
const SLIDER_MAX = 1000;

const topRow = typeof document !== 'undefined' ? document.getElementById('topRow') : null;
const bottomRow = typeof document !== 'undefined' ? document.getElementById('bottomRow') : null;
const scaleInput = typeof document !== 'undefined' ? document.getElementById('scaleInput') : null;
const scaleSlider = typeof document !== 'undefined' ? document.getElementById('scaleSlider') : null;
const addTermBtn = typeof document !== 'undefined' ? document.getElementById('addTerm') : null;
const removeTermBtn = typeof document !== 'undefined' ? document.getElementById('removeTerm') : null;

const state = {
    termCount: 2,
    topRaw: ['', ''],
    driver: null,
    driverRaw: '',
};

function gcd(a, b) {
    a = a < 0n ? -a : a;
    b = b < 0n ? -b : b;
    while (b !== 0n) {
        const t = a % b;
        a = b;
        b = t;
    }
    return a;
}

function frac(n, d = 1n) {
    if (d === 0n) return null;
    if (d < 0n) {
        n = -n;
        d = -d;
    }
    const g = gcd(n, d) || 1n;
    return { n: n / g, d: d / g };
}

function addFrac(a, b) {
    return frac(a.n * b.d + b.n * a.d, a.d * b.d);
}

function mulFrac(a, b) {
    return frac(a.n * b.n, a.d * b.d);
}

function divFrac(a, b) {
    if (b.n === 0n) return null;
    return frac(a.n * b.d, a.d * b.n);
}

function fracToNumber(f) {
    return Number(f.n) / Number(f.d);
}

function formatFrac(f) {
    if (!f) return '';
    if (f.d === 1n) return f.n.toString();
    return `${f.n}/${f.d}`;
}

function normalizeInput(raw) {
    return raw
        .trim()
        .replace(/[０-９]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xFEE0))
        .replace(/．/g, '.')
        .replace(/／/g, '/')
        .replace(/,/g, '')
        .replace(/\s+/g, '');
}

function parseNumber(raw) {
    const s = normalizeInput(raw);
    if (!s) return null;

    let match = s.match(/^(\d+)\/(\d+)$/);
    if (match) {
        const n = BigInt(match[1]);
        const d = BigInt(match[2]);
        if (d === 0n || n === 0n) return null;
        return frac(n, d);
    }

    match = s.match(/^(\d+)\.(\d+)$/);
    if (match) {
        const whole = match[1];
        const fracPart = match[2];
        const n = BigInt(whole + fracPart);
        const d = 10n ** BigInt(fracPart.length);
        if (n === 0n) return null;
        return frac(n, d);
    }

    match = s.match(/^\.(\d+)$/);
    if (match) {
        const n = BigInt(match[1]);
        const d = 10n ** BigInt(match[1].length);
        if (n === 0n) return null;
        return frac(n, d);
    }

    match = s.match(/^(\d+)$/);
    if (match) {
        const n = BigInt(match[1]);
        if (n === 0n) return null;
        return frac(n, 1n);
    }

    return null;
}

function parseTopTerms() {
    const values = state.topRaw.map(parseNumber);
    if (values.some((v) => !v)) return null;
    return values;
}

function sumTerms(values) {
    return values.reduce((acc, v) => addFrac(acc, v), frac(0n));
}

function sliderToScale(pos) {
    const t = Number(pos) / SLIDER_MAX;
    const minLog = Math.log10(SCALE_MIN);
    const maxLog = Math.log10(SCALE_MAX);
    return 10 ** (minLog + t * (maxLog - minLog));
}

function scaleToSlider(scale) {
    const clamped = Math.min(SCALE_MAX, Math.max(SCALE_MIN, scale));
    const minLog = Math.log10(SCALE_MIN);
    const maxLog = Math.log10(SCALE_MAX);
    const t = (Math.log10(clamped) - minLog) / (maxLog - minLog);
    return Math.round(t * SLIDER_MAX);
}

function formatScaleNumber(scale) {
    if (!Number.isFinite(scale) || scale <= 0) return '';
    if (Math.abs(scale - Math.round(scale)) < 1e-10) return String(Math.round(scale));
    const digits = scale >= 100 ? 2 : scale >= 1 ? 4 : 6;
    return String(Number(scale.toFixed(digits)));
}

function compute() {
    const top = parseTopTerms();
    const topTotal = top ? sumTerms(top) : null;
    const result = {
        top,
        topTotal,
        scale: null,
        bottom: null,
        bottomTotal: null,
    };

    if (!top || !state.driver) return result;

    let scale = null;
    if (state.driver.kind === 'scale') {
        scale = parseNumber(state.driverRaw);
    } else if (state.driver.kind === 'total') {
        const bottomTotal = parseNumber(state.driverRaw);
        if (bottomTotal) scale = divFrac(bottomTotal, topTotal);
    } else if (state.driver.kind === 'term') {
        const bottomTerm = parseNumber(state.driverRaw);
        const topTerm = top[state.driver.index];
        if (bottomTerm && topTerm) scale = divFrac(bottomTerm, topTerm);
    }

    if (!scale) return result;

    result.scale = scale;
    result.bottom = top.map((term) => mulFrac(term, scale));
    result.bottomTotal = mulFrac(topTotal, scale);
    return result;
}

function fitInput(input) {
    const len = Math.max(input.value.length, input.placeholder.length, 1);
    input.style.width = `${Math.max(len + 0.6, 2.2)}ch`;
}

function makeInput(options) {
    const input = document.createElement('input');
    input.type = 'text';
    input.className = `num ${options.className || ''}`.trim();
    input.inputMode = 'text';
    input.autocomplete = 'off';
    input.spellcheck = false;
    input.setAttribute('aria-label', options.label);
    if (options.readOnly) input.readOnly = true;
    if (options.colorIndex != null) {
        input.style.setProperty('--term-color', `var(--term-${options.colorIndex})`);
        input.parentElement?.style.setProperty('--term-color', `var(--term-${options.colorIndex})`);
    }
    return input;
}

function renderRows() {
    const result = compute();
    document.body.dataset.terms = String(state.termCount);

    topRow.replaceChildren();
    bottomRow.replaceChildren();

    for (let i = 0; i < state.termCount; i += 1) {
        topRow.append(termEl('top', i, result));
        bottomRow.append(termEl('bottom', i, result));
    }

    topRow.append(totalEl('top', result));
    bottomRow.append(totalEl('bottom', result));

    addTermBtn.disabled = state.termCount >= MAX_TERMS;
    removeTermBtn.disabled = state.termCount <= MIN_TERMS;

    syncScaleControls(result);
}

function colonEl() {
    const span = document.createElement('span');
    span.className = 'colon';
    span.textContent = ':';
    span.setAttribute('aria-hidden', 'true');
    return span;
}

function termEl(row, index, result) {
    const wrap = document.createElement('div');
    wrap.className = 'term';
    wrap.style.setProperty('--term-color', `var(--term-${index})`);
    if (index > 0) wrap.append(colonEl());

    const input = makeInput({
        className: 'term-num',
        label: row === 'top' ? `上の項 ${index + 1}` : `下の項 ${index + 1}`,
        colorIndex: index,
    });
    input.style.color = `var(--term-${index})`;
    input.dataset.row = row;
    input.dataset.index = String(index);

    if (row === 'top') {
        input.value = state.topRaw[index];
        input.placeholder = '·';
        input.addEventListener('input', () => {
            state.topRaw[index] = input.value;
            refreshKeepingFocus(input);
        });
    } else {
        const isDriver = state.driver?.kind === 'term' && state.driver.index === index;
        if (isDriver) {
            input.value = state.driverRaw;
        } else if (result.bottom) {
            input.value = formatFrac(result.bottom[index]);
        } else {
            input.value = '';
        }
        input.placeholder = '·';
        input.addEventListener('input', () => {
            state.driver = { kind: 'term', index };
            state.driverRaw = input.value;
            if (!input.value.trim()) {
                state.driver = null;
                state.driverRaw = '';
            }
            refreshKeepingFocus(input);
        });
    }

    wrap.append(input);
    fitInput(input);
    input.addEventListener('input', () => fitInput(input));
    input.addEventListener('focus', () => input.select());
    return wrap;
}

function totalEl(row, result) {
    const wrap = document.createElement('div');
    wrap.className = 'total-wrap';
    const input = makeInput({
        className: 'total-num',
        label: row === 'top' ? '上の合計' : '下の合計',
        readOnly: row === 'top',
    });
    input.dataset.row = row;
    input.dataset.role = 'total';

    if (row === 'top') {
        input.value = result.topTotal ? formatFrac(result.topTotal) : '';
        input.placeholder = '';
    } else {
        const isDriver = state.driver?.kind === 'total';
        if (isDriver) {
            input.value = state.driverRaw;
        } else if (result.bottomTotal) {
            input.value = formatFrac(result.bottomTotal);
        } else {
            input.value = '';
        }
        input.placeholder = '·';
        input.addEventListener('input', () => {
            state.driver = { kind: 'total' };
            state.driverRaw = input.value;
            if (!input.value.trim()) {
                state.driver = null;
                state.driverRaw = '';
            }
            refreshKeepingFocus(input);
        });
        input.addEventListener('focus', () => input.select());
    }

    wrap.append(input);
    fitInput(input);
    return wrap;
}

function syncScaleControls(result) {
    const editingScale = document.activeElement === scaleInput;
    if (state.driver?.kind === 'scale') {
        if (!editingScale) scaleInput.value = state.driverRaw;
    } else if (result.scale) {
        if (!editingScale) scaleInput.value = formatFrac(result.scale);
    } else if (!editingScale) {
        scaleInput.value = '';
    }
    fitInput(scaleInput);

    if (result.scale) {
        scaleSlider.value = String(scaleToSlider(fracToNumber(result.scale)));
    } else {
        scaleSlider.value = String(scaleToSlider(1));
    }
}

function refreshKeepingFocus(input) {
    const row = input.dataset.row;
    const index = input.dataset.index;
    const role = input.dataset.role;
    const start = input.selectionStart;
    const end = input.selectionEnd;
    renderRows();

    let next = null;
    if (role === 'total') {
        next = bottomRow.querySelector('[data-role="total"]');
    } else if (row === 'top') {
        next = topRow.querySelector(`[data-index="${index}"]`);
    } else if (row === 'bottom') {
        next = bottomRow.querySelector(`[data-index="${index}"]`);
    }
    if (next) {
        next.focus();
        fitInput(next);
        if (typeof start === 'number' && typeof end === 'number') {
            next.setSelectionRange(start, end);
        }
    }
}

function setTermCount(nextCount) {
    const count = Math.min(MAX_TERMS, Math.max(MIN_TERMS, nextCount));
    if (count === state.termCount) return;

    if (count > state.termCount) {
        while (state.topRaw.length < count) state.topRaw.push('');
    } else {
        state.topRaw = state.topRaw.slice(0, count);
        if (state.driver?.kind === 'term' && state.driver.index >= count) {
            if (state.driverRaw && parseNumber(state.driverRaw)) {
                state.driver = { kind: 'scale' };
                const result = compute();
                state.driverRaw = result.scale ? formatFrac(result.scale) : '';
            } else {
                state.driver = null;
                state.driverRaw = '';
            }
        }
    }

    state.termCount = count;
    renderRows();
}

if (typeof document !== 'undefined') {
scaleInput.addEventListener('input', () => {
    state.driver = { kind: 'scale' };
    state.driverRaw = scaleInput.value;
    if (!scaleInput.value.trim()) {
        state.driver = null;
        state.driverRaw = '';
    }
    const result = compute();
    renderRows();
    scaleInput.focus();
    fitInput(scaleInput);
    const len = scaleInput.value.length;
    scaleInput.setSelectionRange(len, len);
    if (result.scale) {
        scaleSlider.value = String(scaleToSlider(fracToNumber(result.scale)));
    }
});

scaleInput.addEventListener('focus', () => scaleInput.select());

scaleSlider.addEventListener('input', () => {
    const scale = sliderToScale(scaleSlider.value);
    state.driver = { kind: 'scale' };
    state.driverRaw = formatScaleNumber(scale);
    renderRows();
});

addTermBtn.addEventListener('click', () => setTermCount(state.termCount + 1));
removeTermBtn.addEventListener('click', () => setTermCount(state.termCount - 1));

renderRows();
}

if (typeof module !== 'undefined') {
    module.exports = {
        parseNumber,
        formatFrac,
        addFrac,
        mulFrac,
        divFrac,
        sliderToScale,
        scaleToSlider,
    };
}
