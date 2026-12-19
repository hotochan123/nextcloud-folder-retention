import { test } from 'node:test'
import assert from 'node:assert/strict'
import { MIN_PANEL_HEIGHT, panelMaxHeight } from './panelHeight.js'

test('at the top of the page the panel ends gap above the window bottom, not 267 px below it', () => {
	// laptop 1366×768: scroll area from 50, the panel 267 px below the area's top, gap 12
	assert.equal(panelMaxHeight({ areaTop: 50, areaBottom: 768, panelTop: 317, innerHeight: 768, gap: 12 }), 768 - 12 - 317)
	assert.equal(panelMaxHeight({ areaTop: 50, areaBottom: 900, panelTop: 317, innerHeight: 900, gap: 12 }), 900 - 12 - 317)
})

test('stuck at the top the panel takes the visible area minus the gap above and below', () => {
	assert.equal(panelMaxHeight({ areaTop: 50, areaBottom: 768, panelTop: 62, innerHeight: 768, gap: 12 }), 768 - 50 - 24)
	// a panel top above the stuck place (mid-measure) counts as stuck
	assert.equal(panelMaxHeight({ areaTop: 50, areaBottom: 768, panelTop: 10, innerHeight: 768, gap: 12 }), 768 - 50 - 24)
})

test('an area that ends above the window bottom limits the panel', () => {
	assert.equal(panelMaxHeight({ areaTop: 50, areaBottom: 700, panelTop: 62, innerHeight: 768, gap: 12 }), 700 - 12 - 62)
})

test('the document as scroll area', () => {
	assert.equal(panelMaxHeight({ areaTop: 0, areaBottom: 768, panelTop: 200, innerHeight: 768, gap: 12 }), 768 - 12 - 200)
})

test('very little room gives the lower limit, never less', () => {
	assert.equal(panelMaxHeight({ areaTop: 50, areaBottom: 500, panelTop: 450, innerHeight: 500, gap: 12 }), MIN_PANEL_HEIGHT)
	// a low window with the panel ~270 px down still keeps the bar inside (E17: 500 px high)
	assert.equal(panelMaxHeight({ areaTop: 50, areaBottom: 500, panelTop: 317, innerHeight: 500, gap: 12 }), 171)
})

test('fractions are rounded down, so the bar never lies half a pixel below the window', () => {
	assert.equal(panelMaxHeight({ areaTop: 50.5, areaBottom: 768, panelTop: 317.4, innerHeight: 768, gap: 12 }), 438)
})
