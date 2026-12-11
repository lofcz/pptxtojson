import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as txml from 'txml/txml'
import { simplifyLostLess } from '../src/readXmlFile.js'
import { getInlineMathRuns, latexFormart } from '../src/math.js'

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

  const runs = getInlineMathRuns(parseSlideXml(xml)['a:p'])
  assert.equal(runs.length, 1)
  assert.equal(runs[0].latex, '\\frac{3}{8}<\\frac{5}{8}')
  assert.equal(latexFormart('a&lt;b&gt;c'), 'a<b>c')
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

  const runs = getInlineMathRuns(parseSlideXml(xml)['a:p'])
  assert.equal(runs.length, 1)
  assert.equal(runs[0].latex, '6CO_{2}+6H_{2}O\\overset{světlo,chlorofyl }{\\rightarrow }C_{6}')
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
  const runs = [...p['a:r'], ...getInlineMathRuns(p)].sort((a, b) => a.attrs.order - b.attrs.order)
  assert.deepEqual(runs.map(run => run.latex || run['a:t']), ['before', 'x', 'between', 'y', 'z', 'after'])
})

test('unsupported paragraph alternatives preserve readable text without flattening slide alternatives', () => {
  const xml = '<mc:AlternateContent><mc:Choice Requires="future"><future:shape/></mc:Choice>' +
    '<mc:Fallback><a:r><a:t>plain</a:t></a:r></mc:Fallback></mc:AlternateContent>'
  const p = parseSlideXml('<a:p>' + xml + '</a:p>')['a:p']
  assert.equal(p['a:r']['a:t'], 'plain')
  assert.deepEqual(getInlineMathRuns(p), [])
  assert.ok(parseSlideXml('<p:spTree>' + xml + '</p:spTree>')['p:spTree']['mc:AlternateContent'])
})
