const MIN_TERMS = 2;
const MAX_TERMS = 10;
const SCALE_MIN = 0.01;
const SCALE_MAX = 1000;
const SCALE_STEPS = buildScaleSteps();
const SLIDER_MAX = SCALE_STEPS.length - 1;
const DISPLAY_DECIMALS = 3;
const SCIENTIFIC_DIGIT_LIMIT = 9;
const ANIM_MS = 300;
const TERM_TRANSITION_MS = 280;

const topRow = typeof document !== 'undefined' ? document.getElementById('topRow') : null;
const bottomRow = typeof document !== 'undefined' ? document.getElementById('bottomRow') : null;
const scaleInput = typeof document !== 'undefined' ? document.getElementById('scaleInput') : null;
const scaleSlider = typeof document !== 'undefined' ? document.getElementById('scaleSlider') : null;
const addTermBtn = typeof document !== 'undefined' ? document.getElementById('addTerm') : null;
const removeTermBtn = typeof document !== 'undefined' ? document.getElementById('removeTerm') : null;
const clearBtn = typeof document !== 'undefined' ? document.getElementById('clearBtn') : null;
const STORAGE_KEY = 'ratios-state';
const TOP_PARAM_KEYS = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j'];
const BOTTOM_PARAM_KEYS = ['l', 'm', 'n', 'o', 'p', 'q', 'r', 's', 't', 'u'];
const DRIVER_PARAM_KEYS = new Set(['k', ...BOTTOM_PARAM_KEYS, 'v', 'w']);
const RECOGNIZED_PARAM_KEYS = new Set([...TOP_PARAM_KEYS, ...DRIVER_PARAM_KEYS]);
const numPad = typeof document !== 'undefined' ? document.getElementById('numPad') : null;
let numPadInput = null;
let pendingSelectAllInput = null;
let restoringFieldFocus = false;
const NUM_PAD_HOLD_MS = 300;
const NUM_PAD_REPEAT_MS = 160;
const NUM_PAD_HOLD_DRAG_PX = 5;
let numPadHoldTimer = 0;
let numPadRepeatTimer = 0;
let numPadHoldKey = null;
let numPadHoldStart = null;
let numPadSkipClick = false;

function defaultState() {
    return {
        termCount: 2,
        topRaw: ['2', '3'],
        driver: { kind: 'scale' },
        driverRaw: '4',
    };
}

const state = defaultState();

const shownNumbers = {};
const animFrames = {};
const animTargets = {};
const fieldDraft = {
    active: false,
    input: null,
    committedRaw: '',
};
let termTransitionTimer = 0;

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

function groupThousands(value) {
    const text = String(value ?? '');
    if (!text) return '';
    const negative = text.startsWith('-');
    const digits = negative ? text.slice(1) : text;
    if (!/^\d+$/.test(digits)) return text;
    const grouped = digits.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    return negative ? `-${grouped}` : grouped;
}

function formatFracGrouped(f) {
    if (!f) return '';
    if (f.d === 1n) return groupThousands(f.n.toString());
    return `${groupThousands(f.n.toString())}/${groupThousands(f.d.toString())}`;
}

function groupThousandsHtml(value) {
    return escapeHtml(groupThousands(value)).replace(/,/g, '<span class="num-sep">,</span>');
}

function formatFracGroupedHtml(f) {
    if (!f) return '';
    if (f.d === 1n) return groupThousandsHtml(f.n.toString());
    return `${groupThousandsHtml(f.n.toString())}/${groupThousandsHtml(f.d.toString())}`;
}

function groupedDisplayChars(groupedText) {
    const text = String(groupedText || '');
    const commas = (text.match(/,/g) || []).length;
    return text.length - commas * 0.5;
}

function normalizeInput(raw) {
    return raw
        .trim()
        .replace(/[０-９]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xFEE0))
        .replace(/．/g, '.')
        .replace(/／/g, '/')
        .replace(/[,，]/g, '')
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

function rawHasFraction(raw) {
    return normalizeInput(String(raw || '')).includes('/');
}

function topUsesFraction() {
    return state.topRaw.some(rawHasFraction);
}

function inputsUseFraction() {
    return topUsesFraction() || (state.driver ? rawHasFraction(state.driverRaw) : false);
}

function parseTopTerms() {
    const values = state.topRaw.map(parseNumber);
    if (values.some((v) => !v)) return null;
    return values;
}

function sumTerms(values) {
    return values.reduce((acc, v) => addFrac(acc, v), frac(0n));
}

function productTerms(values) {
    return values.reduce((acc, v) => mulFrac(acc, v), frac(1n));
}

function powFrac(value, exp) {
    let result = frac(1n);
    for (let i = 0; i < exp; i += 1) result = mulFrac(result, value);
    return result;
}

function integerNthRoot(value, n) {
    if (value < 0n || n <= 0) return null;
    if (value === 0n || value === 1n || n === 1) return value;
    let low = 1n;
    let high = value;
    while (low <= high) {
        const mid = (low + high) / 2n;
        let pow = 1n;
        let overflow = false;
        for (let i = 0; i < n; i += 1) {
            pow *= mid;
            if (pow > value) {
                overflow = true;
                break;
            }
        }
        if (!overflow && pow === value) return mid;
        if (overflow || pow > value) high = mid - 1n;
        else low = mid + 1n;
    }
    return null;
}

function exactNthRoot(value, n) {
    if (!value || n <= 0) return null;
    const rootN = integerNthRoot(value.n, n);
    const rootD = integerNthRoot(value.d, n);
    if (rootN == null || rootD == null) return null;
    return frac(rootN, rootD);
}

function numberToFrac(value) {
    if (!Number.isFinite(value) || value <= 0) return null;
    let x = value;
    let a = Math.floor(x);
    let h1 = 1;
    let k1 = 0;
    let h = a;
    let k = 1;
    let fracPart = x - a;
    for (let i = 0; i < 24 && fracPart > 1e-12; i += 1) {
        x = 1 / fracPart;
        a = Math.floor(x);
        const h2 = h1;
        const k2 = k1;
        h1 = h;
        k1 = k;
        h = a * h + h2;
        k = a * k + k2;
        if (!Number.isFinite(h) || !Number.isFinite(k) || k > 1e9) break;
        fracPart = x - a;
    }
    if (!Number.isFinite(h) || !Number.isFinite(k) || k === 0) return null;
    return frac(BigInt(Math.round(h)), BigInt(Math.round(k)));
}

function scaleFromProduct(bottomProduct, topProduct, termCount) {
    const ratio = divFrac(bottomProduct, topProduct);
    if (!ratio) return null;
    const exact = exactNthRoot(ratio, termCount);
    if (exact) return exact;
    return numberToFrac(Math.pow(fracToNumber(ratio), 1 / termCount));
}

function buildScaleSteps() {
    const steps = [];
    for (let i = 1; i <= 9; i += 1) steps.push(i / 100);
    for (let i = 1; i <= 9; i += 1) steps.push(i / 10);
    for (let i = 1; i <= 1000; i += 1) steps.push(i);
    return steps;
}

function sliderToScale(pos) {
    const index = Math.min(SLIDER_MAX, Math.max(0, Math.round(Number(pos))));
    return SCALE_STEPS[index];
}

function scaleToSlider(scale) {
    const clamped = Math.min(SCALE_MAX, Math.max(SCALE_MIN, scale));
    let best = 0;
    let bestDiff = Infinity;
    for (let i = 0; i < SCALE_STEPS.length; i += 1) {
        const diff = Math.abs(SCALE_STEPS[i] - clamped);
        if (diff < bestDiff) {
            best = i;
            bestDiff = diff;
        }
    }
    return best;
}

function formatScaleNumber(scale) {
    if (!Number.isFinite(scale) || scale <= 0) return '';
    if (Math.abs(scale - Math.round(scale)) < 1e-10) return String(Math.round(scale));
    const digits = scale >= 100 ? 2 : scale >= 1 ? 4 : 6;
    return String(Number(scale.toFixed(digits)));
}

function roundFracToMilli(f) {
    const negative = f.n < 0n;
    const n = negative ? -f.n : f.n;
    const scaled = n * 1000n;
    let milli = scaled / f.d;
    const remainder = scaled % f.d;
    if (remainder * 2n >= f.d) milli += 1n;
    return negative ? -milli : milli;
}

function fracNeedsRounding(f) {
    return (f.n * 1000n) % f.d !== 0n;
}

function milliToDecimalParts(milli) {
    const negative = milli < 0n;
    const abs = negative ? -milli : milli;
    const whole = abs / 1000n;
    const fracPart = abs % 1000n;
    const decimal = fracPart === 0n ? '' : fracPart.toString().padStart(3, '0').replace(/0+$/, '');
    return {
        negative,
        whole: whole.toString(),
        decimal,
    };
}

function formatDecimalPlain(f) {
    const parts = milliToDecimalParts(roundFracToMilli(f));
    const sign = parts.negative ? '-' : '';
    return parts.decimal ? `${sign}${parts.whole}.${parts.decimal}` : `${sign}${parts.whole}`;
}

function formatComputedPlain(f, useFraction) {
    if (!f) return '';
    if (useFraction) return formatFrac(f);
    return formatDecimalPlain(f);
}

function plainDigitCount(text) {
    return String(text || '').replace(/[^0-9]/g, '').length;
}

function needsScientificDisplay(text, num) {
    if (plainDigitCount(text) > SCIENTIFIC_DIGIT_LIMIT) return true;
    return Number.isFinite(num) && Math.abs(num) >= 10 ** SCIENTIFIC_DIGIT_LIMIT;
}

function scientificDisplayModel(num, rounded) {
    if (!Number.isFinite(num) || num === 0) {
        return {
            html: '0',
            text: '0',
            rounded: Boolean(rounded),
            chars: 1,
            number: num,
            scientific: true,
            fraction: false,
        };
    }
    const sign = num < 0 ? '-' : '';
    const abs = Math.abs(num);
    let exp = Math.floor(Math.log10(abs));
    let mant = abs / (10 ** exp);
    let mantRounded = Math.round(mant * 1000) / 1000;
    if (mantRounded >= 10) {
        mantRounded /= 10;
        exp += 1;
    }
    const mantText = String(mantRounded);
    const expText = String(exp);
    const html = `${sign}${mantText}<small>e${expText}</small>`;
    const chars = sign.length + mantText.length + (1 + expText.length) * 0.8;
    const exact = mantRounded * (10 ** exp);
    return {
        html,
        text: `${sign}${mantText}e${expText}`,
        rounded: Boolean(rounded) || Math.abs(exact - abs) > Math.max(abs * 1e-12, 1e-9),
        chars: Math.max(chars, 1),
        number: num,
        scientific: true,
        fraction: false,
    };
}

function applyScientificIfNeeded(model, num) {
    if (!model || !needsScientificDisplay(model.text, num)) return model;
    const sci = scientificDisplayModel(num, true);
    sci.text = model.text;
    sci.fraction = Boolean(model.fraction);
    return sci;
}

function decimalDisplayModel(f) {
    const milli = roundFracToMilli(f);
    const parts = milliToDecimalParts(milli);
    const rounded = fracNeedsRounding(f);
    const sign = parts.negative ? '-' : '';
    const groupedWhole = groupThousands(parts.whole);
    const html = parts.decimal
        ? `${sign}${groupThousandsHtml(parts.whole)}<small>.${parts.decimal}</small>`
        : `${sign}${groupThousandsHtml(parts.whole)}`;
    const chars = (parts.negative ? 1 : 0)
        + groupedDisplayChars(groupedWhole)
        + (parts.decimal ? 1 + parts.decimal.length * 0.8 : 0);
    return {
        html,
        text: formatDecimalPlain(f),
        rounded,
        chars: Math.max(chars, 1),
        number: Number(milli) / 1000,
    };
}

function numberDisplayModel(num) {
    const milli = BigInt(Math.round(num * 1000));
    const model = decimalDisplayModel(frac(milli, 1000n));
    const exactMilli = Math.round(num * 1e9) / 1e6;
    model.rounded = Math.abs(exactMilli - Number(milli)) > 1e-6;
    return model;
}

function getDisplayIntegerPart(num) {
    const roundedForDisplay = Math.round(Math.abs(num) * 1000) / 1000;
    return Math.floor(roundedForDisplay + 1e-12);
}

function getDecimalPart(num) {
    const absNum = Math.abs(num);
    const normalizedAbsNum = Math.round(absNum * 1e6) / 1e6;
    const decimal = normalizedAbsNum - Math.floor(normalizedAbsNum);

    if (Math.abs(decimal) <= 1e-6 || Math.abs(1 - decimal) <= 1e-6) {
        return { value: 0, digits: 0 };
    }

    const decimalStr3 = decimal.toFixed(3).substring(2, 5);
    const hasMoreThan3Decimals = decimal.toFixed(6) !== `${decimal.toFixed(3)}000`;

    if (decimalStr3 === '000' && !hasMoreThan3Decimals) {
        return { value: 0, digits: 0 };
    }
    if (!hasMoreThan3Decimals) {
        if (decimalStr3.endsWith('00')) return { value: Math.round(decimal * 10), digits: 1 };
        if (decimalStr3.endsWith('0')) return { value: Math.round(decimal * 100), digits: 2 };
        return { value: Math.round(decimal * 1000), digits: 3 };
    }

    const roundedDecimal = Math.round(decimal * 1000) / 1000;
    const roundedDecimalStr = roundedDecimal.toFixed(3).substring(2, 5);
    if (roundedDecimalStr === '000') return { value: 0, digits: 3 };
    if (roundedDecimalStr.endsWith('00')) return { value: Math.round(roundedDecimal * 10), digits: 1 };
    if (roundedDecimalStr.endsWith('0')) return { value: Math.round(roundedDecimal * 100), digits: 2 };
    return { value: Math.round(roundedDecimal * 1000), digits: 3 };
}

function formatAnimatedDecimal(decimalValue, digits) {
    if (digits <= 0) return '';
    return String(decimalValue).padStart(digits, '0');
}

function animatedDisplayModel(integerPart, decimalValue, digits, showDecimal, rounded) {
    const decimal = showDecimal ? formatAnimatedDecimal(decimalValue, digits) : '';
    const groupedInteger = groupThousands(integerPart);
    const html = decimal
        ? `${groupThousandsHtml(integerPart)}<small>.${decimal}</small>`
        : groupThousandsHtml(integerPart);
    const chars = groupedDisplayChars(groupedInteger) + (decimal ? 1 + decimal.length * 0.8 : 0);
    return {
        html,
        text: decimal ? `${integerPart}.${decimal}` : String(integerPart),
        rounded,
        chars: Math.max(chars, 1),
        number: decimal ? integerPart + decimalValue / (10 ** digits) : integerPart,
    };
}

function computedDisplayModel(f, useFraction) {
    if (!f) {
        return { html: '', text: '', rounded: false, chars: 1, number: null, fraction: false };
    }
    if (useFraction) {
        const text = formatFrac(f);
        const html = formatFracGroupedHtml(f);
        return applyScientificIfNeeded({
            html,
            text,
            rounded: false,
            chars: Math.max(groupedDisplayChars(formatFracGrouped(f)), 1),
            number: fracToNumber(f),
            fraction: f.d !== 1n,
        }, fracToNumber(f));
    }
    const model = decimalDisplayModel(f);
    model.fraction = false;
    return applyScientificIfNeeded(model, model.number);
}

function rawDisplayModel(raw) {
    const parsed = parseNumber(raw);
    if (!raw || !String(raw).trim()) {
        return { html: '', text: '', rounded: false, chars: 1, number: null, fraction: false };
    }
    if (!parsed) {
        const text = String(raw);
        return { html: escapeHtml(text), text, rounded: false, chars: Math.max(text.length, 1), number: null, fraction: false };
    }
    if (rawHasFraction(raw)) {
        const text = formatFrac(parsed);
        const html = formatFracGroupedHtml(parsed);
        return applyScientificIfNeeded({
            html,
            text,
            rounded: false,
            chars: Math.max(groupedDisplayChars(formatFracGrouped(parsed)), 1),
            number: fracToNumber(parsed),
            fraction: parsed.d !== 1n,
        }, fracToNumber(parsed));
    }
    const model = decimalDisplayModel(parsed);
    model.html = model.html;
    return applyScientificIfNeeded(model, model.number);
}

function escapeHtml(text) {
    return String(text)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
}

function compute() {
    const top = parseTopTerms();
    const topTotal = top ? sumTerms(top) : null;
    const topProduct = top ? productTerms(top) : null;
    const result = {
        top,
        topTotal,
        topProduct,
        scale: null,
        bottom: null,
        bottomTotal: null,
        bottomProduct: null,
    };

    if (!top || !state.driver) return result;

    let scale = null;
    if (state.driver.kind === 'scale') {
        scale = parseNumber(state.driverRaw);
    } else if (state.driver.kind === 'total') {
        const bottomTotal = parseNumber(state.driverRaw);
        if (bottomTotal) scale = divFrac(bottomTotal, topTotal);
    } else if (state.driver.kind === 'product') {
        const bottomProduct = parseNumber(state.driverRaw);
        if (bottomProduct && topProduct) scale = scaleFromProduct(bottomProduct, topProduct, top.length);
    } else if (state.driver.kind === 'term') {
        const bottomTerm = parseNumber(state.driverRaw);
        const topTerm = top[state.driver.index];
        if (bottomTerm && topTerm) scale = divFrac(bottomTerm, topTerm);
    }

    if (!scale) return result;

    result.scale = scale;
    result.bottom = top.map((term) => mulFrac(term, scale));
    result.bottomTotal = mulFrac(topTotal, scale);
    result.bottomProduct = mulFrac(topProduct, powFrac(scale, top.length));
    return result;
}

let textMeasurer = null;

function getTextMeasurer() {
    if (textMeasurer || typeof document === 'undefined') return textMeasurer;
    textMeasurer = document.createElement('span');
    textMeasurer.setAttribute('aria-hidden', 'true');
    textMeasurer.style.cssText = 'position:absolute;left:-9999px;top:0;visibility:hidden;white-space:nowrap;pointer-events:none;';
    document.body.appendChild(textMeasurer);
    return textMeasurer;
}

function measureInputTextWidth(input, text) {
    const measurer = getTextMeasurer();
    if (!measurer) return 36;
    const cs = getComputedStyle(input);
    measurer.style.font = cs.font;
    measurer.style.fontWeight = cs.fontWeight;
    measurer.style.fontSize = cs.fontSize;
    measurer.style.fontFamily = cs.fontFamily;
    measurer.style.fontStyle = cs.fontStyle;
    measurer.style.letterSpacing = cs.letterSpacing;
    measurer.style.fontVariantNumeric = cs.fontVariantNumeric;
    measurer.textContent = text || input.placeholder || '0';
    const pad = (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.paddingRight) || 0);
    return Math.ceil(measurer.getBoundingClientRect().width + pad + 10);
}

function measureDisplayTextWidth(display) {
    if (!display || typeof document === 'undefined') return 0;
    const clone = display.cloneNode(true);
    clone.style.position = 'absolute';
    clone.style.left = '-9999px';
    clone.style.top = '0';
    clone.style.right = 'auto';
    clone.style.width = 'max-content';
    clone.style.visibility = 'hidden';
    document.body.appendChild(clone);
    const width = Math.ceil(clone.getBoundingClientRect().width + 10);
    clone.remove();
    return width;
}

function fieldPixelWidth(input) {
    const field = input.closest('.num-field');
    const editing = Boolean(field?.classList.contains('is-editing') || document.activeElement === input);
    if (!editing && field) {
        const displayWidth = measureDisplayTextWidth(field.querySelector('.num-display'));
        if (displayWidth > 0) return displayWidth;
    }
    return measureInputTextWidth(input, input.value);
}

function fitInput(input) {
    if (!input) return;
    input.style.width = `${fieldPixelWidth(input)}px`;
}

function syncColumnWidths() {
    if (!topRow || !bottomRow) return;

    for (let i = 0; i < state.termCount; i += 1) {
        const top = topRow.querySelector(`.term-num[data-index="${i}"]`);
        const bottom = bottomRow.querySelector(`.term-num[data-index="${i}"]`);
        if (!top || !bottom) continue;
        const width = `${Math.max(fieldPixelWidth(top), fieldPixelWidth(bottom))}px`;
        top.style.width = width;
        bottom.style.width = width;
    }

    const topTotal = topRow.querySelector('.total-num');
    const bottomTotal = bottomRow.querySelector('.total-num');
    if (topTotal && bottomTotal) {
        const width = `${Math.max(fieldPixelWidth(topTotal), fieldPixelWidth(bottomTotal))}px`;
        topTotal.style.width = width;
        bottomTotal.style.width = width;
    }

    const topProduct = topRow.querySelector('.product-num');
    const bottomProduct = bottomRow.querySelector('.product-num');
    if (topProduct && bottomProduct) {
        const width = `${Math.max(fieldPixelWidth(topProduct), fieldPixelWidth(bottomProduct))}px`;
        topProduct.style.width = width;
        bottomProduct.style.width = width;
    }

    if (scaleInput) fitInput(scaleInput);

    const active = document.activeElement;
    if (active instanceof HTMLInputElement && active.classList.contains('num')
        && active.scrollWidth > active.clientWidth + 0.5) {
        const next = `${Math.ceil(active.scrollWidth + 8)}px`;
        active.style.width = next;
        const pair = active.dataset.role === 'product'
            ? (active.dataset.row === 'top' ? bottomRow : topRow)?.querySelector('.product-num')
            : active.dataset.role === 'total'
                ? (active.dataset.row === 'top' ? bottomRow : topRow)?.querySelector('.total-num')
                : active.dataset.index != null
                    ? (active.dataset.row === 'top' ? bottomRow : topRow)
                        ?.querySelector(`.term-num[data-index="${active.dataset.index}"]`)
                    : null;
        if (pair) pair.style.width = next;
    }

    syncTotalWrap();
}

function syncTotalWrap() {
    if (!topRow || !bottomRow) return;

    [topRow, bottomRow].forEach((row) => {
        const wrap = row.querySelector('.summary-wrap');
        const firstTerm = row.querySelector('.term:not(.is-leaving)');
        if (!wrap || !firstTerm) return;

        wrap.classList.remove('is-wrapped');
        const termBox = firstTerm.getBoundingClientRect();
        const wrapBox = wrap.getBoundingClientRect();
        const wrapped = wrapBox.top > termBox.top + termBox.height * 0.5;
        wrap.classList.toggle('is-wrapped', wrapped);
    });
}

function usesTouchPad() {
    return window.matchMedia('(hover: none) and (pointer: coarse)').matches;
}

function applyInputMode(input) {
    if (!input || input.readOnly) return;
    input.inputMode = usesTouchPad() ? 'none' : 'text';
    input.enterKeyHint = 'done';
}

function makeInput(options) {
    const input = document.createElement('input');
    input.type = 'text';
    input.className = `num ${options.className || ''}`.trim();
    input.autocomplete = 'off';
    input.spellcheck = false;
    input.setAttribute('aria-label', options.label);
    if (options.readOnly) input.readOnly = true;
    else applyInputMode(input);
    return input;
}

function syncViewportHeight() {
    const height = window.visualViewport?.height || window.innerHeight;
    document.documentElement.style.setProperty('--app-height', `${Math.round(height)}px`);
}

function scrollPageBy(delta) {
    if (!delta) return;
    window.scrollBy(0, delta);
    document.documentElement.scrollTop += delta;
    document.body.scrollTop += delta;
}

function clearNumPadHold() {
    if (numPadHoldTimer) {
        clearTimeout(numPadHoldTimer);
        numPadHoldTimer = 0;
    }
    if (numPadRepeatTimer) {
        clearTimeout(numPadRepeatTimer);
        numPadRepeatTimer = 0;
    }
    numPadHoldKey = null;
    numPadHoldStart = null;
}

function hideNumPad() {
    clearNumPadHold();
    numPadInput = null;
    if (!numPad) return;
    numPad.hidden = true;
    document.body.classList.remove('num-pad-open');
    document.documentElement.style.removeProperty('--num-pad-height');
    document.documentElement.scrollTop = 0;
    document.body.scrollTop = 0;
    window.scrollTo(0, 0);
}

function syncNumPadSpace() {
    if (!numPad || numPad.hidden) return;
    const height = Math.ceil(numPad.getBoundingClientRect().height);
    document.documentElement.style.setProperty('--num-pad-height', `${height}px`);
}

function selectAllField(input) {
    if (!input || input.readOnly) return;
    const length = input.value.length;
    try {
        input.setSelectionRange(0, length);
    } catch {
        input.select();
    }
}

function keepSelectAll(input) {
    if (pendingSelectAllInput !== input) return;
    if (document.activeElement !== input) return;
    selectAllField(input);
}

function releaseSelectAll(input) {
    if (!input || pendingSelectAllInput === input) pendingSelectAllInput = null;
}

function revealFieldAbovePad(input) {
    if (!input || !numPad || numPad.hidden) return;
    syncNumPadSpace();
    const padTop = numPad.getBoundingClientRect().top;
    const rect = input.getBoundingClientRect();
    const gap = 12;
    if (rect.bottom + gap > padTop) {
        scrollPageBy(rect.bottom + gap - padTop);
    } else if (rect.top < gap) {
        scrollPageBy(rect.top - gap);
    }
    keepSelectAll(input);
}

function showNumPad(input) {
    if (!numPad || !usesTouchPad() || !input || input.readOnly) {
        hideNumPad();
        return;
    }
    numPadInput = input;
    numPad.hidden = false;
    document.body.classList.add('num-pad-open');
    requestAnimationFrame(() => {
        revealFieldAbovePad(input);
        keepSelectAll(input);
        setTimeout(() => keepSelectAll(input), 0);
        setTimeout(() => keepSelectAll(input), 50);
    });
}

function replaceFieldSelection(input, text) {
    const start = input.selectionStart ?? input.value.length;
    const end = input.selectionEnd ?? input.value.length;
    input.value = `${input.value.slice(0, start)}${text}${input.value.slice(end)}`;
    const caret = start + text.length;
    input.setSelectionRange(caret, caret);
    input.dispatchEvent(new Event('input', { bubbles: true }));
}

function backspaceField(input) {
    const start = input.selectionStart ?? input.value.length;
    const end = input.selectionEnd ?? input.value.length;
    if (start !== end) {
        replaceFieldSelection(input, '');
        return;
    }
    if (start <= 0) return;
    input.value = `${input.value.slice(0, start - 1)}${input.value.slice(start)}`;
    input.setSelectionRange(start - 1, start - 1);
    input.dispatchEvent(new Event('input', { bubbles: true }));
}

function handleNumPadKey(key) {
    const input = numPadInput;
    if (!input || input.readOnly) return;
    releaseSelectAll(input);
    if (key === 'done') {
        confirmFieldEdit(input);
        hideNumPad();
        return;
    }
    if (key === 'backspace') {
        backspaceField(input);
        return;
    }
    if (key === 'up' || key === 'down') {
        stepFieldValue(input, key === 'up' ? 1 : -1);
        return;
    }
    replaceFieldSelection(input, key);
}

function startNumPadHold(key, event) {
    clearNumPadHold();
    numPadHoldKey = key;
    numPadHoldStart = { x: event.clientX, y: event.clientY };
    numPadSkipClick = true;
    handleNumPadKey(key);
    numPadHoldTimer = window.setTimeout(() => {
        numPadHoldTimer = 0;
        const tick = () => {
            if (numPadHoldKey !== key || !numPadInput) {
                clearNumPadHold();
                return;
            }
            const before = numPadInput.value;
            handleNumPadKey(key);
            if (!numPadInput || numPadInput.value === before) {
                clearNumPadHold();
                return;
            }
            numPadRepeatTimer = window.setTimeout(tick, NUM_PAD_REPEAT_MS);
        };
        tick();
    }, NUM_PAD_HOLD_MS);
}

function bindNumPad() {
    if (!numPad) return;
    numPad.addEventListener('pointerdown', (event) => {
        event.preventDefault();
        const button = event.target.closest('button[data-key]');
        if (!button) return;
        const key = button.dataset.key;
        if (key !== 'up' && key !== 'down') return;
        try {
            button.setPointerCapture?.(event.pointerId);
        } catch {
        }
        startNumPadHold(key, event);
    });
    numPad.addEventListener('pointermove', (event) => {
        if (!numPadHoldStart) return;
        const dx = event.clientX - numPadHoldStart.x;
        const dy = event.clientY - numPadHoldStart.y;
        if (Math.hypot(dx, dy) > NUM_PAD_HOLD_DRAG_PX) clearNumPadHold();
    });
    numPad.addEventListener('pointerup', clearNumPadHold);
    numPad.addEventListener('pointercancel', () => {
        clearNumPadHold();
        numPadSkipClick = false;
    });
    numPad.addEventListener('click', (event) => {
        const button = event.target.closest('button[data-key]');
        if (!button) return;
        const key = button.dataset.key;
        if ((key === 'up' || key === 'down') && numPadSkipClick) {
            numPadSkipClick = false;
            return;
        }
        handleNumPadKey(key);
    });
}

function wrapNumField(input, color) {
    const field = document.createElement('div');
    field.className = 'num-field';
    if (color) field.style.color = color;
    const display = document.createElement('span');
    display.className = 'num-display';
    display.setAttribute('aria-hidden', 'true');
    field.append(input, display);
    bindFieldChrome(field, input);
    return field;
}

function committedRawFor(input) {
    if (input === scaleInput) {
        if (state.driver?.kind === 'scale') return state.driverRaw;
        return input.value;
    }
    if (input.dataset.role === 'total') {
        if (state.driver?.kind === 'total') return state.driverRaw;
        return input.value;
    }
    if (input.dataset.role === 'product') {
        if (state.driver?.kind === 'product') return state.driverRaw;
        return input.value;
    }
    if (input.dataset.row === 'top') {
        return state.topRaw[Number(input.dataset.index)] || '';
    }
    if (input.dataset.row === 'bottom') {
        const index = Number(input.dataset.index);
        if (state.driver?.kind === 'term' && state.driver.index === index) return state.driverRaw;
        return input.value;
    }
    return input.value;
}

function applyRawToState(input, raw) {
    if (input === scaleInput) {
        state.driver = raw.trim() ? { kind: 'scale' } : null;
        state.driverRaw = raw.trim() ? raw : '';
        return;
    }
    if (input.dataset.role === 'total') {
        state.driver = raw.trim() ? { kind: 'total' } : null;
        state.driverRaw = raw.trim() ? raw : '';
        return;
    }
    if (input.dataset.role === 'product') {
        state.driver = raw.trim() ? { kind: 'product' } : null;
        state.driverRaw = raw.trim() ? raw : '';
        return;
    }
    if (input.dataset.row === 'top') {
        state.topRaw[Number(input.dataset.index)] = raw;
        return;
    }
    if (input.dataset.row === 'bottom') {
        const index = Number(input.dataset.index);
        state.driver = raw.trim() ? { kind: 'term', index } : null;
        state.driverRaw = raw.trim() ? raw : '';
    }
}

function beginFieldEdit(input) {
    fieldDraft.active = true;
    fieldDraft.input = input;
    fieldDraft.committedRaw = committedRawFor(input);
}

function updateFieldDraft(input) {
    if (!fieldDraft.active || fieldDraft.input !== input) beginFieldEdit(input);
    fitInput(input);
    syncColumnWidths();
}

function fallbackRaw(previous) {
    return previous && parseNumber(previous) ? previous : '1';
}

function commitFieldEdit(input, options = {}) {
    if (!input || input.readOnly) return false;
    const previous = fieldDraft.active && fieldDraft.input === input
        ? fieldDraft.committedRaw
        : committedRawFor(input);
    let raw = input.value;
    if (!normalizeInput(raw) || !parseNumber(raw)) {
        raw = fallbackRaw(previous);
        input.value = raw;
    } else {
        raw = normalizeInput(raw);
        input.value = raw;
    }
    fieldDraft.active = false;
    fieldDraft.input = null;
    if (raw === previous) return false;
    applyRawToState(input, raw);
    if (options.keepFocus) refreshKeepingFocus(input);
    else renderRows();
    return true;
}

function setFieldToOne(input) {
    if (!input || input.readOnly) return;
    if (!fieldDraft.active || fieldDraft.input !== input) beginFieldEdit(input);
    input.value = '1';
    commitFieldEdit(input, { keepFocus: true });
    if (document.activeElement) selectAllField(document.activeElement);
}

function confirmFieldEdit(input) {
    if (!input || input.readOnly) return;
    const field = input.closest('.num-field');
    commitFieldEdit(input);
    const liveField = field?.isConnected
        ? field
        : document.activeElement?.closest?.('.num-field');
    const liveInput = liveField?.querySelector('input.num') || input;
    if (liveField?.isConnected) {
        liveField.classList.remove('is-editing');
        if (liveInput) paintIdleField(liveField, liveInput);
        syncColumnWidths();
    }
    fieldDraft.active = false;
    fieldDraft.input = null;
    if (liveInput?.isConnected) liveInput.blur();
    else if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    hideNumPad();
}

function editableFields() {
    return [...document.querySelectorAll('input.num')].filter((input) => !input.readOnly);
}

function fieldIdentity(input) {
    if (input === scaleInput) return { kind: 'scale' };
    if (input.dataset.role === 'total') return { kind: 'total' };
    if (input.dataset.role === 'product') return { kind: 'product' };
    return { kind: 'term', row: input.dataset.row, index: input.dataset.index };
}

function findFieldByIdentity(identity) {
    if (!identity) return null;
    if (identity.kind === 'scale') return scaleInput;
    if (identity.kind === 'total') return bottomRow?.querySelector('[data-role="total"]') || null;
    if (identity.kind === 'product') return bottomRow?.querySelector('[data-role="product"]') || null;
    const row = identity.row === 'top' ? topRow : bottomRow;
    return row?.querySelector(`.term-num[data-index="${identity.index}"]`) || null;
}

function confirmAndMoveField(input, reverse) {
    if (!input || input.readOnly) return;
    const fields = editableFields();
    const index = fields.indexOf(input);
    if (index < 0 || fields.length === 0) {
        confirmFieldEdit(input);
        return;
    }
    const nextIndex = reverse
        ? (index === 0 ? fields.length - 1 : index - 1)
        : (index === fields.length - 1 ? 0 : index + 1);
    const nextIdentity = fieldIdentity(fields[nextIndex]);
    const field = input.closest('.num-field');
    restoringFieldFocus = true;
    try {
        commitFieldEdit(input);
        if (field?.isConnected) {
            field.classList.remove('is-editing');
            paintIdleField(field, input);
            syncColumnWidths();
        }
        fieldDraft.active = false;
        fieldDraft.input = null;
        const next = findFieldByIdentity(nextIdentity);
        next?.focus({ preventScroll: true });
    } finally {
        restoringFieldFocus = false;
    }
}

function bindFieldChrome(field, input) {
    input.addEventListener('pointerdown', () => {
        if (input.readOnly) return;
        if (document.activeElement === input) releaseSelectAll(input);
    });
    input.addEventListener('focus', () => {
        if (input.readOnly) return;
        applyInputMode(input);
        beginFieldEdit(input);
        field.classList.add('is-editing');
        pendingSelectAllInput = input;
        selectAllField(input);
        syncColumnWidths();
        keepSelectAll(input);
        showNumPad(input);
    });
    input.addEventListener('pointerup', () => {
        keepSelectAll(input);
    });
    input.addEventListener('click', () => {
        keepSelectAll(input);
    });
    input.addEventListener('blur', () => {
        if (restoringFieldFocus) return;
        releaseSelectAll(input);
        const changed = commitFieldEdit(input);
        if (!changed && field.isConnected) {
            field.classList.remove('is-editing');
            paintIdleField(field, input);
            syncColumnWidths();
        }
        if (numPadInput === input) hideNumPad();
    });
    input.addEventListener('keydown', (event) => {
        if (input.readOnly) return;
        releaseSelectAll(input);
        if (event.key === 'Enter') {
            event.preventDefault();
            confirmFieldEdit(input);
            return;
        }
        if (event.key === 'Tab') {
            event.preventDefault();
            confirmAndMoveField(input, event.shiftKey);
            return;
        }
        if (event.key === 'Delete') {
            event.preventDefault();
            setFieldToOne(input);
            return;
        }
        if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
        event.preventDefault();
        stepFieldValue(input, event.key === 'ArrowUp' ? 1 : -1);
    });
}

function paintDisplay(field, model) {
    const display = field.querySelector('.num-display');
    if (!display) return;
    display.innerHTML = model.html || '';
    field.dataset.chars = String(model.chars || 1);
    field.classList.toggle('rounded', Boolean(model.rounded));
}

function paintIdleField(field, input) {
    if (field.dataset.kind === 'computed') return;
    const model = rawDisplayModel(input.value);
    if (!model.html && input.placeholder) {
        model.html = `<span class="num-placeholder">${escapeHtml(input.placeholder)}</span>`;
        model.chars = 1;
    }
    paintDisplay(field, model);
}

function applyComputedDisplay(field, input, key, fracValue, useFraction, animate) {
    field.dataset.kind = 'computed';
    const model = computedDisplayModel(fracValue, useFraction);
    input.value = model.text;
    const nextNumber = model.number;
    const prevNumber = shownNumbers[key];
    const shouldAnimate = Boolean(
        animate
        && nextNumber != null
        && prevNumber != null
        && Math.abs(prevNumber - nextNumber) > 1e-9
        && document.activeElement !== input
    );

    if (shouldAnimate) {
        startCountAnimation(field, input, key, prevNumber, nextNumber, model);
    } else if (
        animTargets[key] != null
        && nextNumber != null
        && prevNumber != null
        && Math.abs(animTargets[key] - nextNumber) < 1e-9
        && document.activeElement !== input
    ) {
        startCountAnimation(field, input, key, prevNumber, nextNumber, model);
    } else {
        stopCountAnimation(key);
        delete animTargets[key];
        shownNumbers[key] = nextNumber;
        paintDisplay(field, model);
    }
}

function startCountAnimation(field, input, key, from, to, finalModel) {
    stopCountAnimation(key);

    const startInteger = getDisplayIntegerPart(from);
    const endInteger = getDisplayIntegerPart(to);
    const startDecimal = getDecimalPart(from);
    const endDecimal = getDecimalPart(to);
    const hasEndDecimal = endDecimal.digits > 0;
    const integerDuration = Math.floor(ANIM_MS * 0.67);
    const decimalDuration = Math.floor(ANIM_MS * 0.33);
    const rounded = Boolean(finalModel.rounded);

    animTargets[key] = to;
    const finish = () => {
        shownNumbers[key] = to;
        paintDisplay(field, finalModel);
        input.value = finalModel.text;
        delete animFrames[key];
        delete animTargets[key];
        syncColumnWidths();
    };

    if (finalModel.scientific || needsScientificDisplay(String(Math.round(Math.abs(from))), from)
        || needsScientificDisplay(String(Math.round(Math.abs(to))), to)) {
        const startedAt = { value: null };
        const animateScientific = (timestamp) => {
            const start = startedAt.value ?? timestamp;
            startedAt.value = start;
            const elapsed = timestamp - start;
            if (elapsed >= ANIM_MS) {
                finish();
                return;
            }
            const progress = elapsed / ANIM_MS;
            const current = from + (to - from) * progress;
            const live = scientificDisplayModel(current, rounded);
            shownNumbers[key] = current;
            paintDisplay(field, live);
            syncColumnWidths();
            animFrames[key] = requestAnimationFrame(animateScientific);
        };
        animFrames[key] = requestAnimationFrame(animateScientific);
        return;
    }

    const paintParts = (integerPart, decimalValue, digits, showDecimal) => {
        const live = animatedDisplayModel(integerPart, decimalValue, digits, showDecimal, rounded);
        shownNumbers[key] = live.number;
        paintDisplay(field, live);
        syncColumnWidths();
    };

    const animateDecimal = (startedAt) => (timestamp) => {
        const start = startedAt.value ?? timestamp;
        startedAt.value = start;
        const elapsed = timestamp - start;
        if (elapsed >= decimalDuration) {
            finish();
            return;
        }

        const progress = elapsed / decimalDuration;
        let currentDecimal;
        if (endInteger > startInteger) {
            currentDecimal = Math.floor(endDecimal.value * progress);
        } else if (endInteger < startInteger) {
            const startFrom = endDecimal.digits === 1 ? 9 : endDecimal.digits === 2 ? 99 : 999;
            currentDecimal = Math.floor(startFrom - (startFrom - endDecimal.value) * progress);
        } else {
            currentDecimal = Math.floor(startDecimal.value + (endDecimal.value - startDecimal.value) * progress);
        }
        paintParts(endInteger, currentDecimal, endDecimal.digits, true);
        animFrames[key] = requestAnimationFrame(animateDecimal(startedAt));
    };

    const animateInteger = (startedAt) => (timestamp) => {
        const start = startedAt.value ?? timestamp;
        startedAt.value = start;
        const elapsed = timestamp - start;

        if (elapsed >= integerDuration || startInteger === endInteger) {
            paintParts(endInteger, 0, 0, false);
            if (hasEndDecimal) {
                animFrames[key] = requestAnimationFrame(animateDecimal({ value: null }));
            } else {
                finish();
            }
            return;
        }

        const progress = elapsed / integerDuration;
        const currentInteger = endInteger > startInteger
            ? Math.floor(startInteger + (endInteger - startInteger) * progress)
            : Math.ceil(startInteger - (startInteger - endInteger) * progress);
        paintParts(currentInteger, 0, 0, false);
        animFrames[key] = requestAnimationFrame(animateInteger(startedAt));
    };

    if (startInteger === endInteger && startDecimal.value !== endDecimal.value) {
        paintParts(endInteger, startDecimal.value, startDecimal.digits || endDecimal.digits, startDecimal.digits > 0);
        animFrames[key] = requestAnimationFrame(animateDecimal({ value: null }));
        return;
    }

    paintParts(startInteger, 0, 0, false);
    animFrames[key] = requestAnimationFrame(animateInteger({ value: null }));
}

function stopCountAnimation(key) {
    if (animFrames[key]) {
        cancelAnimationFrame(animFrames[key]);
        delete animFrames[key];
    }
}

function stepFieldValue(input, direction) {
    const parsed = parseNumber(input.value);
    if (!parsed) return;
    const current = fracToNumber(parsed);
    const nearest = Math.round(current);
    const isInteger = Math.abs(current - nearest) < 1e-10;
    let next = isInteger ? nearest + direction : nearest;
    if (input === scaleInput) {
        next = Math.min(SCALE_MAX, Math.max(SCALE_MIN, next));
        if (next < 1 && !isInteger) next = Math.max(SCALE_MIN, nearest || SCALE_MIN);
        if (next < 1 && isInteger && direction < 0) next = SCALE_MIN;
    } else if (next < 1) {
        next = 1;
    }
    input.value = Number.isInteger(next) ? String(next) : String(next);
    if (!fieldDraft.active || fieldDraft.input !== input) beginFieldEdit(input);
    commitFieldEdit(input, { keepFocus: true });
    if (document.activeElement) selectAllField(document.activeElement);
}

function prefersReducedMotion() {
    return typeof window !== 'undefined'
        && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function clearTermTransitionStyles(term) {
    term.classList.remove('is-entering', 'is-leaving');
    term.style.maxWidth = '';
    term.style.overflow = '';
    term.style.pointerEvents = '';
}

function finishTermTransition() {
    if (termTransitionTimer) {
        clearTimeout(termTransitionTimer);
        termTransitionTimer = 0;
    }
    document.body.classList.remove('terms-changing');
    document.querySelectorAll('.term.is-leaving').forEach((term) => term.remove());
    document.querySelectorAll('.term').forEach(clearTermTransitionStyles);
}

function scheduleTermTransitionEnd() {
    if (termTransitionTimer) clearTimeout(termTransitionTimer);
    termTransitionTimer = window.setTimeout(() => {
        termTransitionTimer = 0;
        finishTermTransition();
        syncColumnWidths();
    }, TERM_TRANSITION_MS + 40);
}

function playTermEnter(term) {
    if (prefersReducedMotion()) return;
    term.classList.add('is-entering');
    term.style.overflow = 'hidden';
    term.style.maxWidth = '0px';
    void term.offsetWidth;
    requestAnimationFrame(() => {
        term.style.maxWidth = '20em';
        term.classList.remove('is-entering');
    });
}

function playTermLeave(term, width) {
    term.style.pointerEvents = 'none';
    if (prefersReducedMotion()) {
        term.remove();
        return;
    }
    term.style.overflow = 'hidden';
    term.style.maxWidth = `${Math.ceil(width)}px`;
    void term.offsetWidth;
    term.classList.add('is-leaving');
    requestAnimationFrame(() => {
        term.style.maxWidth = '0px';
    });
}

function rowTerm(rowEl, index) {
    return rowEl.querySelector(`.term[data-index="${index}"]:not(.is-leaving)`);
}

function renderRows() {
    finishTermTransition();
    const result = compute();
    document.body.dataset.terms = String(state.termCount);

    Object.keys(animFrames).forEach(stopCountAnimation);
    topRow.replaceChildren();
    bottomRow.replaceChildren();

    for (let i = 0; i < state.termCount; i += 1) {
        topRow.append(termEl('top', i, result));
        bottomRow.append(termEl('bottom', i, result));
    }

    topRow.append(summaryEl('top', result));
    bottomRow.append(summaryEl('bottom', result));

    addTermBtn.disabled = state.termCount >= MAX_TERMS;
    removeTermBtn.disabled = state.termCount <= MIN_TERMS;

    syncScaleControls(result);
    syncColumnWidths();
    saveState();
}

function reconcileTermCount(prevCount) {
    if (!topRow.querySelector('.term') || !topRow.querySelector('.summary-wrap')) {
        renderRows();
        return;
    }

    finishTermTransition();
    const nextCount = state.termCount;
    const leaving = [];
    if (nextCount < prevCount) {
        for (let i = nextCount; i < prevCount; i += 1) {
            const topTerm = rowTerm(topRow, i);
            const bottomTerm = rowTerm(bottomRow, i);
            if (topTerm) leaving.push({ term: topTerm, width: topTerm.getBoundingClientRect().width });
            if (bottomTerm) leaving.push({ term: bottomTerm, width: bottomTerm.getBoundingClientRect().width });
        }
    }

    const result = compute();
    if (!prefersReducedMotion()) document.body.classList.add('terms-changing');
    document.body.dataset.terms = String(nextCount);

    leaving.forEach(({ term, width }) => playTermLeave(term, width));

    if (nextCount > prevCount) {
        const topTotal = topRow.querySelector('.summary-wrap');
        const bottomTotal = bottomRow.querySelector('.summary-wrap');
        for (let i = prevCount; i < nextCount; i += 1) {
            const topTerm = termEl('top', i, result);
            const bottomTerm = termEl('bottom', i, result);
            if (!prefersReducedMotion()) {
                topTerm.classList.add('is-entering');
                bottomTerm.classList.add('is-entering');
                topTerm.style.overflow = 'hidden';
                bottomTerm.style.overflow = 'hidden';
                topTerm.style.maxWidth = '0px';
                bottomTerm.style.maxWidth = '0px';
            }
            topRow.insertBefore(topTerm, topTotal);
            bottomRow.insertBefore(bottomTerm, bottomTotal);
        }
    }

    for (let i = 0; i < nextCount; i += 1) {
        const topTerm = rowTerm(topRow, i);
        const bottomTerm = rowTerm(bottomRow, i);
        if (topTerm) fillTerm(topTerm, 'top', i, result);
        if (bottomTerm) fillTerm(bottomTerm, 'bottom', i, result);
    }

    fillTotal(topRow.querySelector('.total-wrap'), 'top', result);
    fillTotal(bottomRow.querySelector('.total-wrap'), 'bottom', result);
    fillProduct(topRow.querySelector('.product-wrap'), 'top', result);
    fillProduct(bottomRow.querySelector('.product-wrap'), 'bottom', result);

    addTermBtn.disabled = state.termCount >= MAX_TERMS;
    removeTermBtn.disabled = state.termCount <= MIN_TERMS;

    syncScaleControls(result);
    syncColumnWidths();
    saveState();

    if (nextCount > prevCount && !prefersReducedMotion()) {
        for (let i = prevCount; i < nextCount; i += 1) {
            const topTerm = rowTerm(topRow, i);
            const bottomTerm = rowTerm(bottomRow, i);
            if (topTerm) playTermEnter(topTerm);
            if (bottomTerm) playTermEnter(bottomTerm);
        }
    }

    if (!prefersReducedMotion()) scheduleTermTransitionEnd();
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
    wrap.dataset.index = String(index);
    wrap.style.setProperty('--term-color', `var(--term-${index})`);
    if (index > 0) wrap.append(colonEl());

    const input = makeInput({
        className: 'term-num',
        label: row === 'top' ? `上の項 ${index + 1}` : `下の項 ${index + 1}`,
    });
    input.dataset.row = row;
    input.dataset.index = String(index);
    const field = wrapNumField(input, `var(--term-${index})`);
    input.placeholder = row === 'top' || row === 'bottom' ? '·' : '';

    wrap.append(field);
    input.addEventListener('input', () => {
        if (!input.value.trim()) input.value = '1';
        updateFieldDraft(input);
        syncColumnWidths();
    });
    fillTerm(wrap, row, index, result);
    return wrap;
}

function fillTerm(wrap, row, index, result) {
    const input = wrap.querySelector('.term-num');
    const field = wrap.querySelector('.num-field');
    if (!input || !field) return;

    wrap.dataset.index = String(index);
    wrap.style.setProperty('--term-color', `var(--term-${index})`);
    field.style.color = `var(--term-${index})`;
    input.placeholder = '·';

    if (row === 'top') {
        input.value = state.topRaw[index];
        field.dataset.kind = 'raw';
        paintIdleField(field, input);
        return;
    }

    const isDriver = state.driver?.kind === 'term' && state.driver.index === index;
    if (isDriver) {
        input.value = state.driverRaw;
        field.dataset.kind = 'raw';
        paintIdleField(field, input);
    } else if (result.bottom) {
        applyComputedDisplay(
            field,
            input,
            `bottom-${index}`,
            result.bottom[index],
            inputsUseFraction(),
            true,
        );
    } else {
        input.value = '';
        field.dataset.kind = 'raw';
        shownNumbers[`bottom-${index}`] = null;
        paintIdleField(field, input);
    }
}

function totalEl(row, result) {
    const wrap = document.createElement('div');
    wrap.className = 'total-wrap';
    const sigma = document.createElement('span');
    sigma.className = 'mark mark-sigma';
    sigma.textContent = 'Σ';
    sigma.setAttribute('aria-hidden', 'true');
    wrap.append(sigma);
    const input = makeInput({
        className: 'total-num',
        label: row === 'top' ? '上の合計' : '下の合計',
        readOnly: row === 'top',
    });
    input.dataset.row = row;
    input.dataset.role = 'total';
    const field = wrapNumField(input, 'var(--sum)');
    wrap.append(field);
    if (row === 'bottom') {
        input.addEventListener('input', () => {
            if (!input.value.trim()) input.value = '1';
            updateFieldDraft(input);
            syncColumnWidths();
        });
    }
    fillTotal(wrap, row, result);
    return wrap;
}

function fillTotal(wrap, row, result) {
    const input = wrap?.querySelector('.total-num');
    const field = wrap?.querySelector('.num-field');
    if (!input || !field) return;

    if (row === 'top') {
        input.placeholder = '';
        if (result.topTotal) {
            applyComputedDisplay(
                field,
                input,
                'top-total',
                result.topTotal,
                topUsesFraction(),
                true,
            );
        } else {
            input.value = '';
            field.dataset.kind = 'raw';
            shownNumbers['top-total'] = null;
            paintIdleField(field, input);
        }
        return;
    }

    const isDriver = state.driver?.kind === 'total';
    input.placeholder = '·';
    if (isDriver) {
        input.value = state.driverRaw;
        field.dataset.kind = 'raw';
        paintIdleField(field, input);
    } else if (result.bottomTotal) {
        applyComputedDisplay(
            field,
            input,
            'bottom-total',
            result.bottomTotal,
            inputsUseFraction(),
            true,
        );
    } else {
        input.value = '';
        field.dataset.kind = 'raw';
        shownNumbers['bottom-total'] = null;
        paintIdleField(field, input);
    }
}

function productEl(row, result) {
    const wrap = document.createElement('div');
    wrap.className = 'product-wrap';
    const pi = document.createElement('span');
    pi.className = 'mark mark-sigma';
    pi.textContent = 'Π';
    pi.setAttribute('aria-hidden', 'true');
    wrap.append(pi);
    const input = makeInput({
        className: 'product-num',
        label: row === 'top' ? '上の積' : '下の積',
        readOnly: row === 'top',
    });
    input.dataset.row = row;
    input.dataset.role = 'product';
    const field = wrapNumField(input, 'var(--total)');
    wrap.append(field);
    if (row === 'bottom') {
        input.addEventListener('input', () => {
            if (!input.value.trim()) input.value = '1';
            updateFieldDraft(input);
            syncColumnWidths();
        });
    }
    fillProduct(wrap, row, result);
    return wrap;
}

function fillProduct(wrap, row, result) {
    const input = wrap?.querySelector('.product-num');
    const field = wrap?.querySelector('.num-field');
    if (!input || !field) return;

    if (row === 'top') {
        input.placeholder = '';
        if (result.topProduct) {
            applyComputedDisplay(
                field,
                input,
                'top-product',
                result.topProduct,
                topUsesFraction(),
                true,
            );
        } else {
            input.value = '';
            field.dataset.kind = 'raw';
            shownNumbers['top-product'] = null;
            paintIdleField(field, input);
        }
        return;
    }

    const isDriver = state.driver?.kind === 'product';
    input.placeholder = '·';
    if (isDriver) {
        input.value = state.driverRaw;
        field.dataset.kind = 'raw';
        paintIdleField(field, input);
    } else if (result.bottomProduct) {
        applyComputedDisplay(
            field,
            input,
            'bottom-product',
            result.bottomProduct,
            inputsUseFraction(),
            true,
        );
    } else {
        input.value = '';
        field.dataset.kind = 'raw';
        shownNumbers['bottom-product'] = null;
        paintIdleField(field, input);
    }
}

function summaryEl(row, result) {
    const wrap = document.createElement('div');
    wrap.className = 'summary-wrap';
    wrap.append(totalEl(row, result), productEl(row, result));
    return wrap;
}

function ensureScaleField() {
    if (!scaleInput || scaleInput.closest('.num-field')) return scaleInput?.closest('.num-field');
    const field = document.createElement('div');
    field.className = 'num-field scale-field';
    field.style.color = 'var(--total)';
    scaleInput.parentNode.insertBefore(field, scaleInput);
    const display = document.createElement('span');
    display.className = 'num-display';
    display.setAttribute('aria-hidden', 'true');
    field.append(scaleInput, display);
    bindFieldChrome(field, scaleInput);
    return field;
}

function syncScaleControls(result) {
    const field = ensureScaleField();
    const editingScale = document.activeElement === scaleInput;
    if (state.driver?.kind === 'scale') {
        if (!editingScale) scaleInput.value = state.driverRaw;
        if (field) {
            field.dataset.kind = 'raw';
            if (!editingScale) paintIdleField(field, scaleInput);
        }
        shownNumbers.scale = parseNumber(scaleInput.value) ? fracToNumber(parseNumber(scaleInput.value)) : null;
    } else if (result.scale) {
        if (!editingScale) {
            applyComputedDisplay(
                field,
                scaleInput,
                'scale',
                result.scale,
                inputsUseFraction(),
                true,
            );
        } else {
            scaleInput.value = formatComputedPlain(result.scale, inputsUseFraction());
        }
    } else if (!editingScale) {
        scaleInput.value = '';
        shownNumbers.scale = null;
        if (field) {
            field.dataset.kind = 'raw';
            paintIdleField(field, scaleInput);
        }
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
    const scrollX = window.scrollX;
    const scrollY = window.scrollY;
    restoringFieldFocus = true;
    try {
        renderRows();

        let next = null;
        if (input === scaleInput) {
            next = scaleInput;
        } else if (role === 'total') {
            next = bottomRow.querySelector('[data-role="total"]');
        } else if (role === 'product') {
            next = bottomRow.querySelector('[data-role="product"]');
        } else if (row === 'top') {
            next = topRow.querySelector(`.term-num[data-index="${index}"]`);
        } else if (row === 'bottom') {
            next = bottomRow.querySelector(`.term-num[data-index="${index}"]`);
        }
        if (next) {
            if (numPadInput) numPadInput = next;
            next.focus({ preventScroll: true });
            next.closest('.num-field')?.classList.add('is-editing');
            syncColumnWidths();
            if (typeof next.setSelectionRange === 'function' && typeof start === 'number' && typeof end === 'number') {
                next.setSelectionRange(start, end);
            }
        }
        window.scrollTo(scrollX, scrollY);
        document.documentElement.scrollTop = scrollY;
        document.body.scrollTop = scrollY;
    } finally {
        restoringFieldFocus = false;
    }
}

function applyState(next) {
    state.termCount = next.termCount;
    state.topRaw = next.topRaw.slice();
    state.driver = next.driver ? { ...next.driver } : null;
    state.driverRaw = next.driverRaw;
}

function defaultTopRaw(index) {
    if (index === 0) return '2';
    if (index === 1) return '3';
    return String(index + 2);
}

function fallbackParamRaw(raw, fallback) {
    const text = raw == null ? '' : String(raw);
    return parseNumber(text) ? text : fallback;
}

function queryEntries(search) {
    const raw = String(search || '');
    const params = new URLSearchParams(raw.startsWith('?') ? raw.slice(1) : raw);
    return [...params.entries()];
}

function hasRecognizedQueryArgs(search) {
    return queryEntries(search).some(([key]) => RECOGNIZED_PARAM_KEYS.has(key));
}

function lastQueryValue(entries, key) {
    let found = false;
    let value = '';
    for (const [entryKey, entryValue] of entries) {
        if (entryKey === key) {
            found = true;
            value = entryValue;
        }
    }
    return found ? value : null;
}

function driverFromParam(key, value, termCount) {
    if (key === 'k') {
        return { driver: { kind: 'scale' }, driverRaw: fallbackParamRaw(value, '4') };
    }
    if (key === 'v') {
        return { driver: { kind: 'total' }, driverRaw: fallbackParamRaw(value, '1') };
    }
    if (key === 'w') {
        return { driver: { kind: 'product' }, driverRaw: fallbackParamRaw(value, '1') };
    }
    const index = BOTTOM_PARAM_KEYS.indexOf(key);
    if (index < 0 || index >= termCount) return null;
    return { driver: { kind: 'term', index }, driverRaw: fallbackParamRaw(value, '1') };
}

function stateFromQuery(search) {
    const entries = queryEntries(search);
    const packed = [];
    for (const key of TOP_PARAM_KEYS) {
        const value = lastQueryValue(entries, key);
        if (value != null) packed.push(value);
    }

    let termCount;
    let topRaw;
    if (packed.length === 0) {
        termCount = 2;
        topRaw = ['2', '3'];
    } else if (packed.length === 1) {
        termCount = 2;
        topRaw = [fallbackParamRaw(packed[0], '2'), '3'];
    } else {
        termCount = Math.min(MAX_TERMS, packed.length);
        topRaw = packed.slice(0, termCount).map((raw, index) => fallbackParamRaw(raw, defaultTopRaw(index)));
    }

    const driverCandidates = entries.filter(([key]) => DRIVER_PARAM_KEYS.has(key));
    let chosen = null;
    for (let i = driverCandidates.length - 1; i >= 0; i -= 1) {
        const resolved = driverFromParam(driverCandidates[i][0], driverCandidates[i][1], termCount);
        if (resolved) {
            chosen = resolved;
            break;
        }
    }
    if (!chosen) {
        chosen = { driver: { kind: 'scale' }, driverRaw: '4' };
    }

    return {
        termCount,
        topRaw,
        driver: chosen.driver,
        driverRaw: chosen.driverRaw,
    };
}

function isDefaultUrlState() {
    return state.termCount === 2
        && state.topRaw.length === 2
        && state.topRaw[0] === '2'
        && state.topRaw[1] === '3'
        && state.driver?.kind === 'scale'
        && state.driverRaw === '4';
}

function currentDriverParam() {
    if (state.driver?.kind === 'total') return ['v', state.driverRaw];
    if (state.driver?.kind === 'product') return ['w', state.driverRaw];
    if (state.driver?.kind === 'term') {
        const key = BOTTOM_PARAM_KEYS[state.driver.index];
        if (key) return [key, state.driverRaw];
    }
    if (state.driver?.kind === 'scale' && state.driverRaw) return ['k', state.driverRaw];
    return ['k', '4'];
}

function canonicalQueryString() {
    if (isDefaultUrlState()) return '';
    const params = new URLSearchParams();
    for (let i = 0; i < state.termCount; i += 1) {
        params.set(TOP_PARAM_KEYS[i], state.topRaw[i] || defaultTopRaw(i));
    }
    const [driverKey, driverValue] = currentDriverParam();
    params.set(driverKey, driverValue);
    return params.toString();
}

function syncUrlFromState() {
    if (typeof window === 'undefined' || typeof history === 'undefined' || !window.location) return;
    const query = canonicalQueryString();
    const path = window.location.pathname || '/';
    const hash = window.location.hash || '';
    const next = query ? `${path}?${query}${hash}` : `${path}${hash}`;
    const current = `${window.location.pathname}${window.location.search}${window.location.hash}`;
    if (current === next) return;
    history.replaceState(null, '', next);
}

function loadInitialState() {
    if (typeof window !== 'undefined' && hasRecognizedQueryArgs(window.location.search)) {
        applyState(stateFromQuery(window.location.search));
        return;
    }
    loadState();
}

function isValidDriver(driver, termCount) {
    if (driver == null) return true;
    if (driver.kind === 'scale' || driver.kind === 'total' || driver.kind === 'product') return true;
    return driver.kind === 'term'
        && Number.isInteger(driver.index)
        && driver.index >= 0
        && driver.index < termCount;
}

function loadState() {
    if (typeof localStorage === 'undefined') return;
    try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (!raw) return;
        const data = JSON.parse(raw);
        const termCount = Number(data.termCount);
        if (!Number.isInteger(termCount) || termCount < MIN_TERMS || termCount > MAX_TERMS) return;
        if (!Array.isArray(data.topRaw) || data.topRaw.length !== termCount) return;
        if (!data.topRaw.every((value) => typeof value === 'string' && parseNumber(value))) return;
        if (!isValidDriver(data.driver, termCount)) return;
        if (typeof data.driverRaw !== 'string') return;
        if (data.driver && !parseNumber(data.driverRaw)) return;
        applyState({
            termCount,
            topRaw: data.topRaw,
            driver: data.driver,
            driverRaw: data.driverRaw,
        });
    } catch {
        applyState(defaultState());
    }
}

function saveState() {
    if (typeof localStorage !== 'undefined') {
        localStorage.setItem(STORAGE_KEY, JSON.stringify({
            termCount: state.termCount,
            topRaw: state.topRaw,
            driver: state.driver,
            driverRaw: state.driverRaw,
        }));
    }
    syncUrlFromState();
}

function fieldNumberKey(input) {
    if (input === scaleInput) return 'scale';
    if (input.dataset.role === 'total') return `${input.dataset.row}-total`;
    if (input.dataset.role === 'product') return `${input.dataset.row}-product`;
    return `${input.dataset.row}-${input.dataset.index}`;
}

function snapshotFieldNumbers() {
    const snap = { ...shownNumbers };
    document.querySelectorAll('input.num').forEach((input) => {
        const parsed = parseNumber(input.value);
        if (parsed) snap[fieldNumberKey(input)] = fracToNumber(parsed);
    });
    return snap;
}

function animateRawField(input, key, from, to) {
    const field = input.closest('.num-field');
    if (!field || from == null || to == null || Math.abs(from - to) < 1e-9) return;
    const finalModel = rawDisplayModel(input.value);
    startCountAnimation(field, input, key, from, to, finalModel);
}

function resetToDefaults() {
    const previous = snapshotFieldNumbers();
    const prevCount = state.termCount;
    applyState(defaultState());
    fieldDraft.active = false;
    fieldDraft.input = null;
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    hideNumPad();
    Object.assign(shownNumbers, previous);
    if (prevCount !== state.termCount) reconcileTermCount(prevCount);
    else renderRows();

    document.querySelectorAll('#topRow .term:not(.is-leaving) .term-num').forEach((input) => {
        const key = fieldNumberKey(input);
        const parsed = parseNumber(input.value);
        animateRawField(input, key, previous[key], parsed ? fracToNumber(parsed) : null);
    });

    if (state.driver?.kind === 'scale') {
        const parsed = parseNumber(scaleInput.value);
        animateRawField(scaleInput, 'scale', previous.scale, parsed ? fracToNumber(parsed) : null);
    }
}

function setTermCount(nextCount) {
    const count = Math.min(MAX_TERMS, Math.max(MIN_TERMS, nextCount));
    if (count === state.termCount) return;
    const prevCount = state.termCount;

    if (count > state.termCount) {
        while (state.topRaw.length < count) {
            state.topRaw.push(String(state.topRaw.length + 2));
        }
    } else {
        state.topRaw = state.topRaw.slice(0, count);
        if (state.driver?.kind === 'term' && state.driver.index >= count) {
            if (state.driverRaw && parseNumber(state.driverRaw)) {
                state.driver = { kind: 'scale' };
                const result = compute();
                state.driverRaw = result.scale
                    ? formatComputedPlain(result.scale, inputsUseFraction())
                    : '';
            } else {
                state.driver = null;
                state.driverRaw = '';
            }
        }
    }

    state.termCount = count;
    reconcileTermCount(prevCount);
}

if (typeof document !== 'undefined') {
ensureScaleField();
applyInputMode(scaleInput);
bindNumPad();
syncViewportHeight();
scaleSlider.min = '0';
scaleSlider.max = String(SLIDER_MAX);
scaleSlider.step = '1';
scaleSlider.value = String(scaleToSlider(1));

scaleInput.addEventListener('input', () => {
    if (!scaleInput.value.trim()) scaleInput.value = '1';
    updateFieldDraft(scaleInput);
});

let sliderDragging = false;

function previewSliderScale() {
    const scale = sliderToScale(scaleSlider.value);
    const text = formatScaleNumber(scale);
    scaleInput.value = text;
    const field = scaleInput.closest('.num-field');
    if (field) {
        field.classList.add('is-editing');
        paintDisplay(field, rawDisplayModel(text));
    }
    fitInput(scaleInput);
}

function commitSliderScale() {
    sliderDragging = false;
    const scale = sliderToScale(scaleSlider.value);
    const raw = formatScaleNumber(scale);
    scaleInput.closest('.num-field')?.classList.remove('is-editing');
    if (state.driver?.kind === 'scale' && state.driverRaw === raw) return;
    state.driver = { kind: 'scale' };
    state.driverRaw = raw;
    renderRows();
}

scaleSlider.addEventListener('pointerdown', () => {
    sliderDragging = true;
});

scaleSlider.addEventListener('input', () => {
    previewSliderScale();
    if (!sliderDragging) commitSliderScale();
});

scaleSlider.addEventListener('pointerup', commitSliderScale);
scaleSlider.addEventListener('pointercancel', commitSliderScale);
scaleSlider.addEventListener('mouseup', commitSliderScale);
scaleSlider.addEventListener('touchend', commitSliderScale);
scaleSlider.addEventListener('change', () => {
    if (!sliderDragging) commitSliderScale();
});

addTermBtn.addEventListener('click', () => setTermCount(state.termCount + 1));
removeTermBtn.addEventListener('click', () => setTermCount(state.termCount - 1));
clearBtn.addEventListener('click', resetToDefaults);
window.addEventListener('resize', () => {
    syncViewportHeight();
    syncColumnWidths();
});
window.visualViewport?.addEventListener('resize', () => {
    syncViewportHeight();
    syncColumnWidths();
    if (numPadInput) revealFieldAbovePad(numPadInput);
});
window.visualViewport?.addEventListener('scroll', syncViewportHeight);
if (document.fonts?.ready) {
    document.fonts.ready.then(() => syncColumnWidths());
}

loadInitialState();
renderRows();
}

if (typeof module !== 'undefined') {
    module.exports = {
        parseNumber,
        formatFrac,
        formatFracGrouped,
        formatFracGroupedHtml,
        groupThousands,
        groupThousandsHtml,
        formatDecimalPlain,
        formatComputedPlain,
        computedDisplayModel,
        fracNeedsRounding,
        addFrac,
        mulFrac,
        divFrac,
        sliderToScale,
        scaleToSlider,
        hasRecognizedQueryArgs,
        stateFromQuery,
        canonicalQueryString,
        applyState,
        defaultState,
    };
}
