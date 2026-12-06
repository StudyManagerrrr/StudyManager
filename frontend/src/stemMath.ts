import { createElement, Fragment, type ReactElement, type ReactNode } from 'react';

const LATEX_SYMBOLS: Record<string, string> = {
  // Lowercase Greek
  alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', epsilon: 'ε', varepsilon: 'ε',
  zeta: 'ζ', eta: 'η', theta: 'θ', vartheta: 'ϑ', iota: 'ι', kappa: 'κ',
  lambda: 'λ', mu: 'μ', nu: 'ν', xi: 'ξ', pi: 'π', varpi: 'ϖ',
  rho: 'ρ', varrho: 'ϱ', sigma: 'σ', varsigma: 'ς', tau: 'τ', upsilon: 'υ',
  phi: 'φ', varphi: 'ϕ', chi: 'χ', psi: 'ψ', omega: 'ω',
  // Uppercase Greek
  Gamma: 'Γ', Delta: 'Δ', Theta: 'Θ', Lambda: 'Λ', Xi: 'Ξ',
  Pi: 'Π', Sigma: 'Σ', Upsilon: 'Υ', Phi: 'Φ', Psi: 'Ψ', Omega: 'Ω',
  // Operators & relations
  pm: '±', mp: '∓', times: '×', cdot: '·', div: '÷', ast: '∗', star: '⋆',
  le: '≤', leq: '≤', ge: '≥', geq: '≥', ne: '≠', neq: '≠',
  approx: '≈', equiv: '≡', sim: '∼', simeq: '≃', cong: '≅', propto: '∝',
  infty: '∞',
  to: '→', rightarrow: '→', leftarrow: '←', leftrightarrow: '↔',
  Rightarrow: '⇒', Leftarrow: '⇐', Leftrightarrow: '⇔', iff: '⇔',
  uparrow: '↑', downarrow: '↓', rightleftharpoons: '⇌',
  // Set & logic
  in: '∈', notin: '∉', subset: '⊂', subseteq: '⊆', supset: '⊃', supseteq: '⊇',
  cup: '∪', cap: '∩', emptyset: '∅', varnothing: '∅',
  forall: '∀', exists: '∃', neg: '¬', land: '∧', lor: '∨',
  therefore: '∴', because: '∵',
  // Calculus & big operators
  sum: '∑', prod: '∏', int: '∫', iint: '∬', iiint: '∭', oint: '∮',
  partial: '∂', nabla: '∇',
  // Geometry & misc
  deg: '°', degree: '°', circ: '°', angle: '∠', triangle: '△', perp: '⊥', parallel: '∥',
  dots: '…', ldots: '…', cdots: '⋯', vdots: '⋮', ddots: '⋱',
  hbar: 'ℏ', ell: 'ℓ', AA: 'Å', angstrom: 'Å',
  // Spacing
  quad: '  ', qquad: '    ', enspace: ' ', thinspace: ' ',
};

const LATEX_FUNCTIONS = new Set([
  'lim', 'sin', 'cos', 'tan', 'cot', 'sec', 'csc',
  'arcsin', 'arccos', 'arctan', 'sinh', 'cosh', 'tanh',
  'ln', 'log', 'exp', 'max', 'min', 'sup', 'inf', 'det', 'gcd', 'mod',
]);

const SI_UNIT_MACROS: Record<string, string> = {
  meter: 'm', metre: 'm', second: 's', kilogram: 'kg', gram: 'g',
  newton: 'N', joule: 'J', watt: 'W', volt: 'V', ampere: 'A',
  ohm: 'Ω', hertz: 'Hz', pascal: 'Pa', kelvin: 'K', celsius: '°C',
  mole: 'mol', liter: 'L', litre: 'L', coulomb: 'C', tesla: 'T',
  farad: 'F', henry: 'H', weber: 'Wb', becquerel: 'Bq', gray: 'Gy',
  per: '/',
  milli: 'm', centi: 'c', deci: 'd', kilo: 'k', mega: 'M', giga: 'G',
  micro: 'μ', nano: 'n', pico: 'p',
};

const MAX_RECURSION_DEPTH = 12;

export function readLatexArg(src: string, start: number): [string, number] {
  let i = start;
  while (i < src.length && src[i] === ' ') i += 1;
  if (i >= src.length) return ['', i];
  if (src[i] === '{') {
    let depth = 1;
    let j = i + 1;
    while (j < src.length && depth > 0) {
      if (src[j] === '\\' && j + 1 < src.length) {
        j += 2;
        continue;
      }
      if (src[j] === '{') depth += 1;
      else if (src[j] === '}') depth -= 1;
      j += 1;
    }
    return [src.slice(i + 1, depth === 0 ? j - 1 : j), j];
  }
  if (src[i] === '\\') {
    const match = src.slice(i).match(/^\\[A-Za-z]+|^\\./);
    if (match) return [match[0], i + match[0].length];
  }
  return [src[i], i + 1];
}

function readBalancedBraces(src: string, start: number): [string, number] | null {
  let i = start;
  while (i < src.length && src[i] === ' ') i += 1;
  if (src[i] !== '{') return null;
  let depth = 1;
  let j = i + 1;
  while (j < src.length && depth > 0) {
    if (src[j] === '\\' && j + 1 < src.length) {
      j += 2;
      continue;
    }
    if (src[j] === '{') depth += 1;
    else if (src[j] === '}') depth -= 1;
    j += 1;
  }
  if (depth !== 0) return null;
  return [src.slice(i + 1, j - 1), j];
}

function renderAccentNode(
  inner: string,
  combiningMark: string,
  className: string,
  key: string,
  depth: number,
): ReactNode {
  const trimmed = inner.trim();
  if (trimmed.length === 1 && /^[A-Za-z0-9]$/.test(trimmed)) {
    return createElement('span', { key, className }, `${trimmed}${combiningMark}`);
  }
  const children = renderStemMathNodes(trimmed, `${key}-a`, depth + 1);
  return createElement('span', { key, className }, children, combiningMark);
}

/**
 * Renders chemistry notation (mhchem-style `\ce{...}`):
 * - Subscripts for molecular counts (`H2O`, `H2SO4`, `Ca(OH)2`) while keeping leading stoichiometric coefficients (`2H2`, `2H2O`) upright.
 * - Superscripts for ion charges (`Fe^{3+}`, `SO4^{2-}`, `Na+`, `Cl-`, `NH4+`).
 * - Reaction arrows (`->` -> `→`, `<=>` -> `⇌`, `<-` -> `←`), gas (`^` -> `↑`), precipitate (`v` -> `↓`).
 */
export function renderChemistryNodes(expr: string, prefix = 'ce', depth = 0): ReactNode[] {
  if (depth > MAX_RECURSION_DEPTH) return [expr];
  const nodes: ReactNode[] = [];
  let buf = '';
  let i = 0;
  let k = 0;
  let prevCanSubscript = false;
  let prevCanCharge = false;

  const flush = () => {
    if (buf) {
      nodes.push(createElement('span', { key: `${prefix}-t-${k++}` }, buf));
      buf = '';
    }
  };

  while (i < expr.length) {
    const rest = expr.slice(i);

    // Reaction arrows (longest match first)
    const arrowMatch = rest.match(/^(<=>|<-->|<->|-->|->|<--|<-)/);
    if (arrowMatch) {
      const raw = arrowMatch[1];
      const symbol = raw.startsWith('<') && raw.endsWith('>') ? '⇌' : raw.endsWith('>') ? '→' : '←';
      buf += symbol;
      i += raw.length;
      // Optional arrow conditions like ->[heat] or ->[cat][T]
      while (expr[i] === '[') {
        const close = expr.indexOf(']', i + 1);
        if (close === -1) break;
        flush();
        const cond = expr.slice(i + 1, close).trim();
        if (cond) {
          nodes.push(createElement('sup', { key: `${prefix}-cond-${k++}`, className: 'stem-chem-cond' }, cond));
        }
        i = close + 1;
      }
      prevCanSubscript = false;
      prevCanCharge = false;
      continue;
    }

    const ch = expr[i];

    // LaTeX commands inside chemistry
    if (ch === '\\') {
      const cmdMatch = expr.slice(i + 1).match(/^([A-Za-z]+)/);
      if (cmdMatch) {
        const cmd = cmdMatch[1];
        const after = i + 1 + cmd.length;
        if (cmd in LATEX_SYMBOLS) {
          buf += LATEX_SYMBOLS[cmd];
          i = after;
          prevCanSubscript = false;
          prevCanCharge = false;
          continue;
        }
        if (cmd === 'text' || cmd === 'mathrm') {
          const [inner, nextPos] = readLatexArg(expr, after);
          buf += inner;
          i = nextPos;
          prevCanSubscript = false;
          prevCanCharge = false;
          continue;
        }
      }
      if (i + 1 < expr.length) {
        buf += expr[i + 1];
        i += 2;
        prevCanSubscript = false;
        prevCanCharge = false;
        continue;
      }
    }

    // Explicit superscripts / ion charges or gas arrow `^`
    if (ch === '^') {
      const next = expr[i + 1];
      // Gas evolution marker `^` when standalone (at end or followed by whitespace/punctuation)
      if (!next || /[\s,;.)\]]/.test(next)) {
        buf += '↑';
        i += 1;
        prevCanSubscript = false;
        prevCanCharge = false;
        continue;
      }
      flush();
      if (next === '{') {
        const [inner, nextPos] = readLatexArg(expr, i + 1);
        nodes.push(createElement('sup', { key: `${prefix}-sup-${k++}` }, inner));
        i = nextPos;
      } else {
        // Shorthand like Fe^3+, SO4^2-, H^+, OH^-
        const chargeMatch = expr.slice(i + 1).match(/^([0-9]*[+-]|[+-])/);
        if (chargeMatch) {
          nodes.push(createElement('sup', { key: `${prefix}-sup-${k++}` }, chargeMatch[1]));
          i += 1 + chargeMatch[1].length;
        } else {
          const [arg, nextPos] = readLatexArg(expr, i + 1);
          nodes.push(createElement('sup', { key: `${prefix}-sup-${k++}` }, arg));
          i = nextPos;
        }
      }
      prevCanSubscript = false;
      prevCanCharge = false;
      continue;
    }

    // Explicit subscript `_`
    if (ch === '_') {
      flush();
      const [arg, nextPos] = readLatexArg(expr, i + 1);
      nodes.push(createElement('sub', { key: `${prefix}-sub-${k++}` }, arg));
      i = nextPos;
      prevCanSubscript = false;
      prevCanCharge = true;
      continue;
    }

    // Precipitate marker standalone `v` preceded by whitespace and followed by end/space/punctuation
    if (
      ch === 'v' &&
      i > 0 &&
      /\s/.test(expr[i - 1]) &&
      (i + 1 === expr.length || /[\s,;.)\]]/.test(expr[i + 1]))
    ) {
      buf += '↓';
      i += 1;
      prevCanSubscript = false;
      prevCanCharge = false;
      continue;
    }

    // Hydrate dot `*` or `.` between formula parts (e.g. CuSO4*5H2O)
    if ((ch === '*' || ch === '.') && prevCanSubscript && i + 1 < expr.length && /[0-9A-Za-z]/.test(expr[i + 1])) {
      buf += '·';
      i += 1;
      prevCanSubscript = false;
      prevCanCharge = false;
      continue;
    }

    // Implicit molecular subscript digits after element letter or closing bracket `)` / `]`
    if (/[0-9]/.test(ch) && prevCanSubscript) {
      const digitMatch = rest.match(/^[0-9]+/);
      const digits = digitMatch ? digitMatch[0] : ch;
      flush();
      nodes.push(createElement('sub', { key: `${prefix}-sub-${k++}` }, digits));
      i += digits.length;
      prevCanSubscript = false;
      prevCanCharge = true;
      continue;
    }

    // Implicit trailing ion charge (`Na+`, `Cl-`, `OH-`, `NH4+`)
    if ((ch === '+' || ch === '-') && prevCanCharge) {
      const next = expr[i + 1];
      const isChargeEnd = !next || /[\s,;.)\]]/.test(next);
      if (isChargeEnd) {
        flush();
        nodes.push(createElement('sup', { key: `${prefix}-chg-${k++}` }, ch));
        i += 1;
        prevCanSubscript = false;
        prevCanCharge = false;
        continue;
      }
    }

    // Grouping braces `{...}` inside chemistry
    if (ch === '{') {
      flush();
      const [inner, nextPos] = readLatexArg(expr, i);
      nodes.push(createElement('span', { key: `${prefix}-g-${k++}` }, renderChemistryNodes(inner, `${prefix}-gn-${k}`, depth + 1)));
      i = nextPos;
      prevCanSubscript = false;
      prevCanCharge = true;
      continue;
    }

    buf += ch;
    i += 1;
    if (/[A-Za-z)\]]/.test(ch)) {
      prevCanSubscript = true;
      prevCanCharge = true;
    } else if (/\s/.test(ch) || ch === '+' || ch === '-' || ch === '(' || ch === '[') {
      prevCanSubscript = false;
      prevCanCharge = false;
    } else {
      prevCanSubscript = false;
      prevCanCharge = false;
    }
  }

  flush();
  return nodes;
}

/**
 * Renders physics quantities & units (`\pu{...}`, `\unit{...}`, and the unit part of `\SI{val}{unit}`):
 * - Exponents `^2`, `^{-1}`, `^-2` -> `<sup>...</sup>`
 * - Multiplication `*` or `\cdot` -> `·`
 * - SI unit macros (`\Omega`, `\mu`, `\celsius`, `\meter`, `\second`, etc.)
 */
export function renderPhysicsUnitNodes(expr: string, prefix = 'pu', depth = 0): ReactNode[] {
  if (depth > MAX_RECURSION_DEPTH) return [expr];
  const nodes: ReactNode[] = [];
  let buf = '';
  let i = 0;
  let k = 0;

  const flush = () => {
    if (buf) {
      nodes.push(createElement('span', { key: `${prefix}-t-${k++}` }, buf));
      buf = '';
    }
  };

  while (i < expr.length) {
    const ch = expr[i];

    if (ch === '\\') {
      const cmdMatch = expr.slice(i + 1).match(/^([A-Za-z]+)/);
      if (cmdMatch) {
        const cmd = cmdMatch[1];
        const after = i + 1 + cmd.length;
        if (cmd === 'squared') {
          flush();
          nodes.push(createElement('sup', { key: `${prefix}-sq-${k++}` }, '2'));
          i = after;
          continue;
        }
        if (cmd === 'cubed') {
          flush();
          nodes.push(createElement('sup', { key: `${prefix}-cb-${k++}` }, '3'));
          i = after;
          continue;
        }
        if (cmd in SI_UNIT_MACROS) {
          buf += SI_UNIT_MACROS[cmd];
          i = after;
          continue;
        }
        if (cmd in LATEX_SYMBOLS) {
          buf += LATEX_SYMBOLS[cmd];
          i = after;
          continue;
        }
        if (cmd === 'text' || cmd === 'mathrm') {
          const [inner, nextPos] = readLatexArg(expr, after);
          buf += inner;
          i = nextPos;
          continue;
        }
        buf += `\\${cmd}`;
        i = after;
        continue;
      }
      const esc = expr[i + 1];
      if (esc === ',' || esc === ';' || esc === ':' || esc === ' ') {
        buf += ' ';
        i += 2;
        continue;
      }
      if (esc) {
        buf += esc;
        i += 2;
        continue;
      }
    }

    if (ch === '^') {
      // Handle `^\circ` -> `°`
      if (expr.slice(i + 1).startsWith('\\circ')) {
        buf += '°';
        i += 6;
        continue;
      }
      flush();
      if (expr[i + 1] === '{') {
        const [arg, nextPos] = readLatexArg(expr, i + 1);
        nodes.push(createElement('sup', { key: `${prefix}-sup-${k++}` }, renderPhysicsUnitNodes(arg, `${prefix}-s-${k}`, depth + 1)));
        i = nextPos;
      } else {
        const expMatch = expr.slice(i + 1).match(/^([+-]?[0-9]+)/);
        if (expMatch) {
          nodes.push(createElement('sup', { key: `${prefix}-sup-${k++}` }, expMatch[1]));
          i += 1 + expMatch[1].length;
        } else {
          const [arg, nextPos] = readLatexArg(expr, i + 1);
          nodes.push(createElement('sup', { key: `${prefix}-sup-${k++}` }, arg));
          i = nextPos;
        }
      }
      continue;
    }

    if (ch === '_') {
      flush();
      const [arg, nextPos] = readLatexArg(expr, i + 1);
      nodes.push(createElement('sub', { key: `${prefix}-sub-${k++}` }, renderPhysicsUnitNodes(arg, `${prefix}-sb-${k}`, depth + 1)));
      i = nextPos;
      continue;
    }

    if (ch === '*') {
      buf += '·';
      i += 1;
      continue;
    }

    if (ch === '{') {
      flush();
      const [inner, nextPos] = readLatexArg(expr, i);
      nodes.push(createElement('span', { key: `${prefix}-g-${k++}` }, renderPhysicsUnitNodes(inner, `${prefix}-gn-${k}`, depth + 1)));
      i = nextPos;
      continue;
    }

    buf += ch;
    i += 1;
  }

  flush();
  return nodes;
}

export function renderSINodes(value: string, unit: string, prefix = 'si', depth = 0): ReactNode[] {
  const valNodes = renderStemMathNodes(value.trim(), `${prefix}-v`, depth + 1);
  const unitNodes = renderPhysicsUnitNodes(unit.trim(), `${prefix}-u`, depth + 1);
  return [
    createElement('span', { key: `${prefix}-val`, className: 'stem-si-val' }, valNodes),
    '\u00A0',
    createElement('span', { key: `${prefix}-unit`, className: 'stem-si-unit' }, unitNodes),
  ];
}

export function renderStemMathNodes(expr: string, prefix = 'm', depth = 0): ReactNode[] {
  if (depth > MAX_RECURSION_DEPTH) return [expr];
  const nodes: ReactNode[] = [];
  let buf = '';
  let i = 0;
  let k = 0;

  const flush = () => {
    if (buf) {
      nodes.push(createElement('span', { key: `${prefix}-t-${k++}` }, buf));
      buf = '';
    }
  };

  while (i < expr.length) {
    const ch = expr[i];
    if (ch === '\\') {
      const cmdMatch = expr.slice(i + 1).match(/^([A-Za-z]+)/);
      if (cmdMatch) {
        const cmd = cmdMatch[1];
        const after = i + 1 + cmd.length;

        if (cmd === 'left' || cmd === 'right' || cmd === 'big' || cmd === 'Big' || cmd === 'bigg' || cmd === 'Bigg') {
          i = after;
          continue;
        }

        if (cmd === 'frac' || cmd === 'dfrac' || cmd === 'tfrac') {
          flush();
          const [num, next1] = readLatexArg(expr, after);
          const [den, next2] = readLatexArg(expr, next1);
          nodes.push(
            createElement(
              'span',
              { key: `${prefix}-f-${k++}`, className: 'stem-frac' },
              createElement('span', { className: 'stem-num' }, renderStemMathNodes(num, `${prefix}-fn-${k}`, depth + 1)),
              createElement('span', { className: 'stem-den' }, renderStemMathNodes(den, `${prefix}-fd-${k}`, depth + 1)),
            ),
          );
          i = next2;
          continue;
        }

        if (cmd === 'sqrt') {
          flush();
          let pos = after;
          let rootIndex = '';
          if (expr[pos] === '[') {
            const closeIdx = expr.indexOf(']', pos + 1);
            if (closeIdx !== -1) {
              rootIndex = expr.slice(pos + 1, closeIdx);
              pos = closeIdx + 1;
            }
          }
          const [radicand, nextPos] = readLatexArg(expr, pos);
          nodes.push(
            createElement(
              'span',
              { key: `${prefix}-r-${k++}`, className: 'stem-sqrt' },
              rootIndex ? createElement('sup', { className: 'stem-root-index' }, rootIndex) : null,
              '√(',
              createElement('span', { className: 'stem-radicand' }, renderStemMathNodes(radicand, `${prefix}-rn-${k}`, depth + 1)),
              ')',
            ),
          );
          i = nextPos;
          continue;
        }

        if (cmd === 'ce') {
          flush();
          const [inner, nextPos] = readLatexArg(expr, after);
          nodes.push(
            createElement('span', { key: `${prefix}-ce-${k++}`, className: 'stem-chem' }, renderChemistryNodes(inner, `${prefix}-cen-${k}`, depth + 1)),
          );
          i = nextPos;
          continue;
        }

        if (cmd === 'pu' || cmd === 'unit' || cmd === 'si') {
          flush();
          const [inner, nextPos] = readLatexArg(expr, after);
          nodes.push(
            createElement('span', { key: `${prefix}-pu-${k++}`, className: 'stem-unit' }, renderPhysicsUnitNodes(inner, `${prefix}-pun-${k}`, depth + 1)),
          );
          i = nextPos;
          continue;
        }

        if (cmd === 'SI' || cmd === 'qty') {
          flush();
          const [val, next1] = readLatexArg(expr, after);
          const [unit, next2] = readLatexArg(expr, next1);
          nodes.push(
            createElement('span', { key: `${prefix}-si-${k++}`, className: 'stem-unit' }, renderSINodes(val, unit, `${prefix}-sin-${k}`, depth + 1)),
          );
          i = next2;
          continue;
        }

        if (cmd === 'vec' || cmd === 'overrightarrow') {
          flush();
          const [inner, nextPos] = readLatexArg(expr, after);
          nodes.push(renderAccentNode(inner, '\u20D7', 'stem-vec', `${prefix}-vec-${k++}`, depth));
          i = nextPos;
          continue;
        }

        if (cmd === 'bar' || cmd === 'overline') {
          flush();
          const [inner, nextPos] = readLatexArg(expr, after);
          nodes.push(renderAccentNode(inner, '\u0304', 'stem-bar', `${prefix}-bar-${k++}`, depth));
          i = nextPos;
          continue;
        }

        if (cmd === 'hat' || cmd === 'widehat') {
          flush();
          const [inner, nextPos] = readLatexArg(expr, after);
          nodes.push(renderAccentNode(inner, '\u0302', 'stem-hat', `${prefix}-hat-${k++}`, depth));
          i = nextPos;
          continue;
        }

        if (cmd === 'tilde' || cmd === 'widetilde') {
          flush();
          const [inner, nextPos] = readLatexArg(expr, after);
          nodes.push(renderAccentNode(inner, '\u0303', 'stem-tilde', `${prefix}-tld-${k++}`, depth));
          i = nextPos;
          continue;
        }

        if (cmd === 'dot') {
          flush();
          const [inner, nextPos] = readLatexArg(expr, after);
          nodes.push(renderAccentNode(inner, '\u0307', 'stem-dot', `${prefix}-dot-${k++}`, depth));
          i = nextPos;
          continue;
        }

        if (cmd === 'ddot') {
          flush();
          const [inner, nextPos] = readLatexArg(expr, after);
          nodes.push(renderAccentNode(inner, '\u0308', 'stem-ddot', `${prefix}-ddot-${k++}`, depth));
          i = nextPos;
          continue;
        }

        if (cmd === 'text' || cmd === 'mathrm' || cmd === 'operatorname' || cmd === 'textrm') {
          const [inner, nextPos] = readLatexArg(expr, after);
          buf += inner;
          i = nextPos;
          continue;
        }

        if (cmd === 'mathbf' || cmd === 'boldsymbol' || cmd === 'bm') {
          flush();
          const [inner, nextPos] = readLatexArg(expr, after);
          nodes.push(createElement('strong', { key: `${prefix}-b-${k++}` }, renderStemMathNodes(inner, `${prefix}-bn-${k}`, depth + 1)));
          i = nextPos;
          continue;
        }

        if (LATEX_FUNCTIONS.has(cmd)) {
          buf += cmd;
          i = after;
          continue;
        }

        if (cmd in LATEX_SYMBOLS) {
          buf += LATEX_SYMBOLS[cmd];
          i = after;
          continue;
        }

        buf += `\\${cmd}`;
        i = after;
        continue;
      }

      const esc = expr[i + 1];
      if (esc === ',' || esc === ';' || esc === ':' || esc === ' ') {
        buf += ' ';
        i += 2;
        continue;
      }
      if (esc === '!') {
        i += 2;
        continue;
      }
      if (esc) {
        buf += esc;
        i += 2;
        continue;
      }
    }

    if (ch === '^' || ch === '_') {
      flush();
      const [arg, nextPos] = readLatexArg(expr, i + 1);
      const inner = renderStemMathNodes(arg, `${prefix}-s-${k}`, depth + 1);
      nodes.push(createElement(ch === '^' ? 'sup' : 'sub', { key: `${prefix}-${ch === '^' ? 'sup' : 'sub'}-${k++}` }, inner));
      i = nextPos;
      continue;
    }

    if (ch === '{') {
      flush();
      const [inner, nextPos] = readLatexArg(expr, i);
      nodes.push(createElement('span', { key: `${prefix}-g-${k++}` }, renderStemMathNodes(inner, `${prefix}-gn-${k}`, depth + 1)));
      i = nextPos;
      continue;
    }

    buf += ch;
    i += 1;
  }

  flush();
  return nodes;
}

export type StemFormulaMode = 'math' | 'chem' | 'unit' | 'si';

export function StemFormula({
  expr,
  display = false,
  mode = 'math',
  unit = '',
}: {
  expr: string;
  display?: boolean;
  mode?: StemFormulaMode;
  unit?: string;
}): ReactElement {
  const cleaned = expr.trim();
  const prefix = display ? 'dm' : 'im';
  let body: ReactNode[];
  let extraClass = '';
  let ariaLabel = cleaned;

  if (mode === 'chem') {
    body = renderChemistryNodes(cleaned, `${prefix}-ce`);
    extraClass = ' stem-chem';
  } else if (mode === 'unit') {
    body = renderPhysicsUnitNodes(cleaned, `${prefix}-pu`);
    extraClass = ' stem-unit';
  } else if (mode === 'si') {
    body = renderSINodes(cleaned, unit, `${prefix}-si`);
    extraClass = ' stem-unit';
    ariaLabel = `${cleaned} ${unit.trim()}`.trim();
  } else {
    body = renderStemMathNodes(cleaned, prefix);
  }

  const content = createElement(
    'span',
    { className: `katex stem-formula${extraClass}`, role: 'math', 'aria-label': ariaLabel },
    body,
  );

  return display ? createElement('div', { className: 'katex-display stem-block' }, content) : content;
}

/**
 * Finds the closing `$` for an inline math span starting at `start` (where `text[start] === '$'`).
 * Returns the index of the closing `$`, or -1 if this `$` looks like currency or unclosed.
 */
function findInlineDollarClose(text: string, start: number): number {
  if (text[start] !== '$') return -1;
  // Reject `$$` (display delimiter) and `\$` (escaped dollar)
  if (text[start + 1] === '$') return -1;
  if (start > 0 && text[start - 1] === '\\') return -1;
  // Opening `$` must not be followed by whitespace or newline
  const firstInner = text[start + 1];
  if (!firstInner || /\s/.test(firstInner)) return -1;

  for (let j = start + 1; j < text.length; j += 1) {
    if (text[j] === '\n') return -1;
    if (text[j] === '\\' && j + 1 < text.length) {
      j += 1;
      continue;
    }
    if (text[j] === '$') {
      // Closing `$` must not be preceded by whitespace, must not be `$$`, and must not be followed by a digit (currency like `$50-$80`)
      if (/\s/.test(text[j - 1])) return -1;
      if (text[j + 1] === '$') return -1;
      if (text[j + 1] && /[0-9]/.test(text[j + 1])) return -1;
      if (j === start + 1) return -1;
      return j;
    }
  }
  return -1;
}

/**
 * Tokenizes inline markdown (`code`, `**bold**`, `*italic*`) together with
 * inline STEM formulas (`$...$`, `\(...\)`, standalone `\ce{...}`, `\pu{...}`, `\SI{val}{unit}`, `\unit{...}`, `\vec{...}`).
 * 100% XSS-safe (pure React nodes) and preserves Vietnamese prose & currency (`$100`, `$50 - $80`, `50.000đ`).
 */
export function renderInlineStemMarkdown(text: string, keyPrefix = 'in', depth = 0): ReactNode[] {
  if (depth > 4) return [text];
  const nodes: ReactNode[] = [];
  let buf = '';
  let i = 0;
  let k = 0;

  const flush = () => {
    if (buf) {
      nodes.push(createElement('span', { key: `${keyPrefix}-t-${k++}` }, buf));
      buf = '';
    }
  };

  while (i < text.length) {
    const ch = text[i];

    // Inline code `...`
    if (ch === '`') {
      const close = text.indexOf('`', i + 1);
      if (close > i + 1) {
        flush();
        nodes.push(createElement('code', { key: `${keyPrefix}-c-${k++}` }, text.slice(i + 1, close)));
        i = close + 1;
        continue;
      }
    }

    // Backslash-initiated inline formulas: \(...\), \ce{...}, \pu{...}, \unit{...}, \SI{...}{...}, \vec{...}
    if (ch === '\\') {
      if (text[i + 1] === '(') {
        const close = text.indexOf('\\)', i + 2);
        if (close > i + 2) {
          flush();
          nodes.push(createElement(StemFormula, { key: `${keyPrefix}-p-${k++}`, expr: text.slice(i + 2, close), mode: 'math' }));
          i = close + 2;
          continue;
        }
      }

      const cmdMatch = text.slice(i + 1).match(/^(ce|pu|unit|SI|qty|vec)\b/);
      if (cmdMatch) {
        const cmd = cmdMatch[1];
        const afterCmd = i + 1 + cmd.length;
        if (cmd === 'SI' || cmd === 'qty') {
          const arg1 = readBalancedBraces(text, afterCmd);
          if (arg1) {
            const arg2 = readBalancedBraces(text, arg1[1]);
            if (arg2) {
              flush();
              nodes.push(createElement(StemFormula, { key: `${keyPrefix}-si-${k++}`, expr: arg1[0], unit: arg2[0], mode: 'si' }));
              i = arg2[1];
              continue;
            }
          }
        } else {
          const arg = readBalancedBraces(text, afterCmd);
          if (arg) {
            flush();
            if (cmd === 'ce') {
              nodes.push(createElement(StemFormula, { key: `${keyPrefix}-ce-${k++}`, expr: arg[0], mode: 'chem' }));
            } else if (cmd === 'pu' || cmd === 'unit') {
              nodes.push(createElement(StemFormula, { key: `${keyPrefix}-pu-${k++}`, expr: arg[0], mode: 'unit' }));
            } else if (cmd === 'vec') {
              nodes.push(createElement(StemFormula, { key: `${keyPrefix}-vec-${k++}`, expr: `\\vec{${arg[0]}}`, mode: 'math' }));
            }
            i = arg[1];
            continue;
          }
        }
      }
    }

    // Inline math $...$ (currency-safe)
    if (ch === '$') {
      const close = findInlineDollarClose(text, i);
      if (close !== -1) {
        flush();
        nodes.push(createElement(StemFormula, { key: `${keyPrefix}-d-${k++}`, expr: text.slice(i + 1, close), mode: 'math' }));
        i = close + 1;
        continue;
      }
    }

    // Bold **...**
    if (ch === '*' && text[i + 1] === '*') {
      const close = text.indexOf('**', i + 2);
      if (close > i + 2 && !text.slice(i + 2, close).includes('\n')) {
        flush();
        const inner = text.slice(i + 2, close);
        nodes.push(
          createElement('strong', { key: `${keyPrefix}-b-${k++}` }, createElement(Fragment, null, renderInlineStemMarkdown(inner, `${keyPrefix}-bi-${k}`, depth + 1))),
        );
        i = close + 2;
        continue;
      }
    }

    // Italic *...*
    if (ch === '*' && text[i + 1] && !/\s/.test(text[i + 1]) && text[i + 1] !== '*') {
      const close = text.indexOf('*', i + 1);
      if (close > i + 1 && !/\s/.test(text[close - 1]) && !text.slice(i + 1, close).includes('\n')) {
        flush();
        const inner = text.slice(i + 1, close);
        nodes.push(
          createElement('em', { key: `${keyPrefix}-em-${k++}` }, createElement(Fragment, null, renderInlineStemMarkdown(inner, `${keyPrefix}-emi-${k}`, depth + 1))),
        );
        i = close + 1;
        continue;
      }
    }

    buf += ch;
    i += 1;
  }

  flush();
  return nodes;
}
