import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'

// fonts.js imports the woff2 files through Vite (?url), so the test reads it as text
const src = readFileSync(new URL('./fonts.js', import.meta.url), 'utf8')
const tokens = readFileSync(new URL('./css/soothing/tokens.css', import.meta.url), 'utf8')

test('the registered faces match the @font-face rules of tokens.css', () => {
	const faces = [...tokens.matchAll(/@font-face\s*\{([^}]*)\}/g)].map(([, body]) => ({
		family: /font-family:\s*"([^"]+)"/.exec(body)[1],
		weight: /font-weight:\s*(\d+)/.exec(body)[1],
		file: /url\("fonts\/([^"]+)"\)/.exec(body)[1],
		range: /unicode-range:\s*([^;]+);/.exec(body)[1].trim(),
	}))
	assert.equal(faces.length, 2)
	const family = /FAMILY = '([^']+)'/.exec(src)[1]
	const range = /UNICODE_RANGE = '([^']+)'/.exec(src)[1]
	for (const face of faces) {
		assert.equal(face.family, family)
		assert.equal(face.range, range)
		assert.match(src, new RegExp(`\\['${face.weight}', mono${face.weight}\\]`))
		assert.match(src, new RegExp(`fonts/${face.file.replace('.', '\\.')}\\?url'`))
		assert.ok(existsSync(new URL(`./css/soothing/fonts/${face.file}`, import.meta.url)), face.file)
	}
})
