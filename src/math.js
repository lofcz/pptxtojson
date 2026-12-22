import { ommlNodeToLatex } from 'dwml-ts'
import { simplifyLostLess } from './readXmlFile.js'

export function findOMath(obj) {
  let results = []
  if (typeof obj !== 'object') return results
  if (obj['m:oMath']) results = results.concat(obj['m:oMath'])
  
  Object.values(obj).forEach(value => {
    if (Array.isArray(value) || typeof value === 'object') {
      results = results.concat(findOMath(value))
    }
  })
  return results
}

function localName(tag) {
  if (!tag) return ''
  const i = tag.indexOf(':')
  return i >= 0 ? tag.slice(i + 1) : tag
}

function firstRawOMath(node) {
  if (!node || typeof node !== 'object') return null
  if (localName(node.tagName) === 'oMath') return node
  for (const child of node.children || []) {
    if (typeof child === 'object') {
      const found = firstRawOMath(child)
      if (found) return found
    }
  }
  return null
}

const childNamed = (node, tagName) => (node.children || []).find(child => child.tagName === tagName)

/**
 * The glyph runs (`m:r`) of a raw math node with their properties and text
 * length. The signs of a structure (`m:ctrlPr`: bar, radical, brackets) count as
 * one character when they have a color.
 */
function glyphRuns(node) {
  if (typeof node !== 'object') return []
  if (localName(node.tagName) === 'ctrlPr') {
    const properties = childNamed(node, 'a:rPr')
    return properties && childNamed(properties, 'a:solidFill') ? [{ properties, length: 1 }] : []
  }
  if (localName(node.tagName) !== 'r') return (node.children || []).flatMap(glyphRuns)
  const text = childNamed(node, 'm:t')
  return [{
    properties: childNamed(node, 'a:rPr'),
    length: text ? text.children.join('').trim().length : 0,
  }]
}

/**
 * Color a run sets for itself as `#RRGGBB`, or '' when it inherits one.
 * `colorOf` resolves a simplified `a:solidFill` against the theme.
 */
function runColor(properties, colorOf) {
  const fill = properties && childNamed(properties, 'a:solidFill')
  if (!fill) return ''
  return colorOf(simplifyLostLess(fill.children || [])).slice(0, 7)
}

/**
 * The properties of the runs that have the color of the formula: what the text
 * around it has when a run names none, otherwise what most of the formula has.
 */
function mainProperties(math, colorOf) {
  const byColor = new Map()
  for (const { properties, length } of glyphRuns(math)) {
    const color = runColor(properties, colorOf)
    const group = byColor.get(color) || { properties, length: 0 }
    group.length += length
    byColor.set(color, group)
  }
  if (byColor.get('')?.length) return byColor.get('').properties
  return [...byColor.values()].reduce((main, group) => (!main || group.length > main.length ? group : main), null)?.properties
}

/**
 * The node as dwml-ts should read it: only runs that differ from the color of
 * the formula name one, resolved against the theme. dwml-ts would write the
 * color of the whole formula into every part of the LaTeX.
 */
function withOwnColors(node, color, colorOf) {
  if (typeof node !== 'object') return node
  if (node.tagName !== 'a:rPr') {
    return { ...node, children: (node.children || []).map(child => withOwnColors(child, color, colorOf)) }
  }
  const own = runColor(node, colorOf)
  const children = node.children.filter(child => child.tagName !== 'a:solidFill')
  if (own && own !== color) {
    children.push({
      tagName: 'a:solidFill',
      attributes: {},
      children: [{ tagName: 'a:srgbClr', attributes: { val: own.slice(1) }, children: [] }],
    })
  }
  return { ...node, children }
}

/**
 * Convert a simplified oMath/oMathPara node to bare LaTeX and the color of the
 * formula ('' when it inherits one).
 *
 * Conversion runs on the raw txml node retained by readXmlFile (`__rawNode`)
 * through dwml-ts — a port of the dwml OMML->LaTeX library — instead of the
 * lossy simplified tree. The LaTeX is edited and typeset again, so it is exact:
 * text, letter styles, spaces and colors of parts are kept. It is '' when the
 * node carries no convertible math. `colorOf` resolves a fill, see `runColor`.
 */
export function readMath(simplifiedNode, colorOf) {
  const rawNode = simplifiedNode && simplifiedNode.__rawNode
  if (!rawNode) return { latex: '', color: '' }
  const math = firstRawOMath(rawNode) || rawNode
  const properties = mainProperties(math, colorOf)
  const color = runColor(properties, colorOf)
  return {
    // A space at the end is `\ `: trimmed as text it would leave the backslash
    latex: ommlNodeToLatex(withOwnColors(math, color, colorOf), { exact: true }).replace(/^\s+|(?:(?<!\\)\\ |\s)+$/g, ''),
    color,
    properties,
  }
}

const toArray = value => {
  if (!value) return []
  return Array.isArray(value) ? value : [value]
}

/**
 * Collect inline math runs of one `<a:p>` node: `<a14:m>` wrappers and bare
 * `<m:oMath>`/`<m:oMathPara>` siblings of the text runs. Each entry carries
 * the document-order attribute so it can be merged into the run list.
 */
function mathPayloads(container) {
  const direct = toArray(container && container['m:oMath'])
  if (direct.length) return direct
  const out = []
  for (const para of toArray(container && container['m:oMathPara'])) {
    const inner = toArray(para['m:oMath'])
    if (inner.length) out.push(...inner)
    else out.push(para)
  }
  return out
}

export function getInlineMathRuns(pNode, colorOf) {
  const runs = []
  const push = (node, order) => {
    const { latex, properties } = readMath(node, colorOf)
    if (latex) runs.push({ type: 'math', latex, node, properties, attrs: { order } })
  }

  for (const wrapper of toArray(pNode['a14:m'])) {
    const order = (wrapper && wrapper.attrs && wrapper.attrs.order) || 0
    for (const node of mathPayloads(wrapper)) push(node, order)
  }
  for (const node of mathPayloads(pNode)) {
    push(node, (node && node.attrs && node.attrs.order) || 0)
  }
  return runs
}

const findMathRunPr = (node, skipCtrlPr) => {
  if (!node || typeof node !== 'object') return null
  if (node['a:rPr']) {
    const rPr = node['a:rPr']
    return Array.isArray(rPr) ? rPr[0] : rPr
  }
  for (const [key, value] of Object.entries(node)) {
    if (key === 'attrs' || (skipCtrlPr && key === 'm:ctrlPr')) continue
    for (const child of toArray(value)) {
      const found = findMathRunPr(child, skipCtrlPr)
      if (found) return found
    }
  }
  return null
}

/**
 * Resolve the run properties that size/color an equation. Math glyph runs
 * (`m:r > a:rPr`) carry the visible size; `m:ctrlPr` is only a fallback since
 * it describes the control characters, not the rendered operands. Returns a
 * node shaped like a text run so the standard fontStyle resolution chain
 * (run -> paragraph -> layout -> master) applies unchanged.
 */
export function getMathRunStyleNode(mathRun) {
  const mathNode = mathRun && mathRun.node
  const rPr = findMathRunPr(mathNode, true) || findMathRunPr(mathNode, false)
  return rPr ? { 'a:rPr': rPr } : {}
}

/** Like `getMathRunStyleNode`, with the run that has the color of the formula. */
export function getMathRunColorNode(mathRun) {
  return mathRun.properties ? simplifyLostLess([mathRun.properties]) : getMathRunStyleNode(mathRun)
}

/** True when the math run's own properties pin a font size. */
export function mathRunHasOwnSize(styleNode) {
  const rPr = styleNode && styleNode['a:rPr']
  return !!(rPr && rPr.attrs && rPr.attrs.sz)
}

/** True when the math run's own properties pin a fill color. */
export function mathRunHasOwnColor(styleNode) {
  const rPr = styleNode && styleNode['a:rPr']
  return !!(rPr && (rPr['a:solidFill'] || rPr['a:gradFill'] || rPr['a:pattFill']))
}
