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
