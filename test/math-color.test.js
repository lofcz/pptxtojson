import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import JSZip from 'jszip'
import { parse } from '../dist/index.js'

const fixture = fileURLToPath(new URL('./fixtures/zlomky.pptx', import.meta.url))

const run = (text, fill = '') =>
  '<m:r><a:rPr lang="cs-CZ">' + (fill && '<a:solidFill>' + fill + '</a:solidFill>') +
  '<a:latin typeface="Cambria Math"/></a:rPr><m:t>' + text + '</m:t></m:r>'
const srgb = value => '<a:srgbClr val="' + value + '"/>'

/** Put paragraphs into the first text of a real deck, and a standalone formula beside it. */
async function parseMath(math, before = '') {
  const zip = await JSZip.loadAsync(readFileSync(fixture))
  const path = 'ppt/slides/slide2.xml'
  const xml = await zip.file(path).async('string')
  const a14 = '<a14:m xmlns:a14="http://schemas.microsoft.com/office/drawing/2010/main">' +
    '<m:oMath xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math">' + math + '</m:oMath></a14:m>'
  const shape = '<mc:AlternateContent xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006"><mc:Choice Requires="a14">' +
    '<p:sp><p:nvSpPr><p:cNvPr id="900" name="Formula"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="914400" cy="914400"/></a:xfrm></p:spPr>' +
    '<p:txBody><a:bodyPr/><a:p>' + a14 + '</a:p></p:txBody></p:sp></mc:Choice><mc:Fallback/></mc:AlternateContent>'
  zip.file(path, xml
    .replace(/<a:p>[\s\S]*?<\/a:p>/, () => '<a:p>' + before + a14 + '</a:p>')
    .replace('</p:spTree>', () => shape + '</p:spTree>'))
  const json = await parse(await zip.generateAsync({ type: 'arraybuffer' }), { imageMode: 'none' })
  const elements = json.slides[1].elements
  const html = elements.map(element => element.content || '').find(content => content.includes('omml-math'))
  const [, latex, style] = html.match(/<span class="omml-math" data-latex="([^"]*)"(?: style="([^"]*)")?/)
  return { latex, style, formula: elements.find(element => element.type === 'math') }
}

test('the color of a formula is on its span, not in the LaTeX', async () => {
  const { latex, style, formula } = await parseMath('<m:f><m:num>' + run('a', srgb('C00000')) + '</m:num><m:den>' + run('b', srgb('C00000')) + '</m:den></m:f>')
  assert.equal(latex, '\\frac{a}{b}')
  assert.match(style, /color: #C00000;/)
  assert.equal(formula.latex, '\\frac{a}{b}')
  assert.equal(formula.color, '#C00000')
})

test('a part of another color keeps it, theme colors included', async () => {
  const { latex, style, formula } = await parseMath(run('x', srgb('C00000')) + run('+y=1', srgb('0000FF')))
  assert.equal(latex, '\\textcolor{#C00000}{x}+y=1')
  assert.match(style, /color: #0000FF;/)
  assert.equal(formula.color, '#0000FF')

  // As many letters of each color: the bar decides
  const bar = '<m:fPr><m:ctrlPr><a:rPr><a:solidFill>' + srgb('0000FF') + '</a:solidFill></a:rPr></m:ctrlPr></m:fPr>'
  const fraction = await parseMath('<m:f>' + bar + '<m:num>' + run('a', srgb('C00000')) + '</m:num><m:den>' + run('b', srgb('0000FF')) + '</m:den></m:f>')
  assert.equal(fraction.latex, '\\frac{\\textcolor{#C00000}{a}}{b}')
  assert.equal(fraction.formula.color, '#0000FF')

  const theme = await parseMath(run('x', '<a:schemeClr val="accent1"/>') + run('+y=1', srgb('0000FF')))
  assert.equal(theme.latex, '\\textcolor{#4472C4}{x}+y=1')
})

test('a formula with a run without a color looks like the text around it', async () => {
  const before = '<a:r><a:rPr><a:solidFill>' + srgb('00AA00') + '</a:solidFill></a:rPr><a:t>text</a:t></a:r>'
  const { latex, style, formula } = await parseMath(run('xyz', srgb('C00000')) + run('+1'), before)
  assert.equal(latex, '\\textcolor{#C00000}{xyz}+1')
  assert.match(style, /color: #00AA00;/)
  assert.equal(formula.color, '')
})
