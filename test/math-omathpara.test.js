import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as txml from 'txml/txml'
import { simplifyLostLess } from '../src/readXmlFile.js'
import { getInlineMathRuns } from '../src/math.js'

const colorOf = fill => '#' + fill['a:srgbClr'].attrs.val
const parseSlideXml = xml =>
  simplifyLostLess(txml.parse(xml, { keepWhitespace: true, decodeEntities: true }))

test('oMathPara display fraction becomes \\frac not concatenated digits', () => {
  const xml =
    '<a:p>' +
    '<a14:m>' +
    '<m:oMathPara>' +
    '<m:oMathParaPr><m:jc m:val="centerGroup"/></m:oMathParaPr>' +
    '<m:oMath><m:f><m:fPr><m:type m:val="bar"/></m:fPr>' +
    '<m:num><m:r><m:t>3</m:t></m:r></m:num>' +
    '<m:den><m:r><m:t>8</m:t></m:r></m:den>' +
    '</m:f></m:oMath></m:oMathPara></a14:m></a:p>'

  const simplified = parseSlideXml(xml)
  const pNode = simplified['a:p']
  const runs = getInlineMathRuns(pNode)
  assert.equal(runs.length, 1)
  assert.equal(runs[0].latex, '\\frac{3}{8}')
})

test('comparison operator in oMath is < not a leftover \\\\<', () => {
  const xml =
    '<a:p><a14:m><m:oMathPara><m:oMath>' +
    '<m:f><m:fPr><m:type m:val="bar"/></m:fPr>' +
    '<m:num><m:r><m:t>3</m:t></m:r></m:num>' +
    '<m:den><m:r><m:t>8</m:t></m:r></m:den></m:f>' +
    '<m:r><m:t>&lt;</m:t></m:r>' +
    '<m:f><m:fPr><m:type m:val="bar"/></m:fPr>' +
    '<m:num><m:r><m:t>5</m:t></m:r></m:num>' +
    '<m:den><m:r><m:t>8</m:t></m:r></m:den></m:f>' +
    '</m:oMath></m:oMathPara></a14:m></a:p>'

  const runs = getInlineMathRuns(parseSlideXml(xml)['a:p'], colorOf)
  assert.equal(runs.length, 1)
  assert.equal(runs[0].latex, '\\frac{3}{8}<\\frac{5}{8}')
})

test('accented text above a labelled arrow stays Unicode, not a text-mode accent macro', () => {
  // Photosynthesis equation as PowerPoint writes it: the reaction condition
  // sits in m:limUpp over the arrow. "světlo" used to come out as
  // sv{\v{e}}tlo, which math renderers reject and drop on re-export.
  const xml =
    '<a:p><a14:m><m:oMath>' +
    '<m:r><m:t xml:space="preserve">6C</m:t></m:r>' +
    '<m:sSub><m:e><m:r><m:t>O</m:t></m:r></m:e><m:sub><m:r><m:t>2</m:t></m:r></m:sub></m:sSub>' +
    '<m:r><m:t xml:space="preserve">+6</m:t></m:r>' +
    '<m:sSub><m:e><m:r><m:t>H</m:t></m:r></m:e><m:sub><m:r><m:t>2</m:t></m:r></m:sub></m:sSub>' +
    '<m:r><m:t>O</m:t></m:r>' +
    '<m:limUpp><m:e><m:r><m:t>→</m:t></m:r></m:e>' +
    '<m:lim><m:r><m:t>světlo,chlorofyl</m:t></m:r><m:r><m:t xml:space="preserve"> </m:t></m:r></m:lim></m:limUpp>' +
    '<m:sSub><m:e><m:r><m:t>C</m:t></m:r></m:e><m:sub><m:r><m:t>6</m:t></m:r></m:sub></m:sSub>' +
    '</m:oMath></a14:m></a:p>'

  const runs = getInlineMathRuns(parseSlideXml(xml)['a:p'], colorOf)
  assert.equal(runs.length, 1)
  assert.equal(runs[0].latex, '6CO_{2}+6H_{2}O\\overset{světlo,chlorofyl\\ }{\\rightarrow }C_{6}')
})

test('alternate equations keep their position and use one representation per run', () => {
  const text = value => `<a:r><a:t>${value}</a:t></a:r>`
  const math = value => `<a14:m><m:oMathPara><m:oMath><m:r><m:t>${value}</m:t></m:r></m:oMath></m:oMathPara></a14:m>`
  const alternate = value => '<mc:AlternateContent>' +
    '<mc:Choice Requires="future a14">' + math('unsupported') + '</mc:Choice>' +
    '<mc:Choice Requires="a14">' + math(value) + '</mc:Choice>' +
    '<mc:Fallback>' + text('preview') + '</mc:Fallback></mc:AlternateContent>'
  const p = parseSlideXml('<a:p>' + text('before') + alternate('x') + text('between') +
    alternate('y') + math('z') + text('after') + '</a:p>')['a:p']
  const runs = [...p['a:r'], ...getInlineMathRuns(p, colorOf)].sort((a, b) => a.attrs.order - b.attrs.order)
  assert.deepEqual(runs.map(run => run.latex || run['a:t']), ['before', 'x', 'between', 'y', 'z', 'after'])
})

test('unsupported paragraph alternatives preserve readable text without flattening slide alternatives', () => {
  const xml = '<mc:AlternateContent><mc:Choice Requires="future"><future:shape/></mc:Choice>' +
    '<mc:Fallback><a:r><a:t>plain</a:t></a:r></mc:Fallback></mc:AlternateContent>'
  const p = parseSlideXml('<a:p>' + xml + '</a:p>')['a:p']
  assert.equal(p['a:r']['a:t'], 'plain')
  assert.deepEqual(getInlineMathRuns(p, colorOf), [])
  assert.ok(parseSlideXml('<p:spTree>' + xml + '</p:spTree>')['p:spTree']['mc:AlternateContent'])
})

const run = (text, { math = '', color = '', attrs = '' } = {}) => {
  const fill = color && '<a:solidFill>' + (color.startsWith('<') ? color : '<a:srgbClr val="' + color + '"/>') + '</a:solidFill>'
  return '<m:r>' + (math && '<m:rPr>' + math + '</m:rPr>') +
    '<a:rPr lang="cs-CZ"' + attrs + '>' + fill + '<a:latin typeface="Cambria Math"/></a:rPr>' +
    '<m:t>' + text + '</m:t></m:r>'
}
const paragraph = math => parseSlideXml('<a:p><a14:m><m:oMathPara><m:oMath>' + math + '</m:oMath></m:oMathPara></a14:m></a:p>')
const latexOf = math => getInlineMathRuns(paragraph(math)['a:p'], colorOf).map(item => item.latex)

test('the LaTeX is exact: text, letter styles, spaces and decimal commas', () => {
  assert.deepEqual(latexOf(run('S=3,14') + run(' cm', { math: '<m:nor/>' })), ['S=3{,}14\\text{ cm}'])
  assert.deepEqual(latexOf(run('d', { math: '<m:sty m:val="p"/>' }) + run('x')), ['\\mathrm{d}x'])
  assert.deepEqual(latexOf(run('x= ')), ['x='])
  assert.deepEqual(latexOf(run('x\u2208\u211d')), ['x\\in \\mathbb{R}'])
  assert.deepEqual(latexOf(run('text', { math: '<m:nor/>', attrs: ' b="1"' })), ['\\textbf{text}'])
  assert.deepEqual(latexOf(run('a &lt; b &amp; c', { math: '<m:nor/>' })), ['\\text{a < b \\& c}'])
})

test('matrices keep their columns and accents their base', () => {
  const cell = text => '<m:e>' + run(text) + '</m:e>'
  const column = side => '<m:mc><m:mcPr><m:count m:val="1"/><m:mcJc m:val="' + side + '"/></m:mcPr></m:mc>'
  assert.deepEqual(latexOf('<m:m><m:mPr><m:mcs>' + column('left') + column('right') + '</m:mcs></m:mPr><m:mr>' + cell('a') + cell('b') + '</m:mr></m:m>'),
    ['\\begin{array}{lr}a&b\\end{array}'])
  assert.deepEqual(latexOf('<m:acc><m:accPr><m:chr m:val="\u030c"/></m:accPr><m:e>' + run('c') + '</m:e></m:acc>'), ['\\check{c}'])
})
