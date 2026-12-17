import { readFileSync } from 'node:fs'
import { createAppConfig } from '@nextcloud/vite-config'

const SOOTHING_TOKENS = /src\/css\/soothing\/tokens\.css$/
const FONT_LICENSE = new URL('./src/css/soothing/fonts/LICENSE-IBMPlexMono.txt', import.meta.url)

/**
 * The Soothing mono (IBM Plex Mono, src/css/soothing/fonts/) ships as files in js/fonts/ and loads from the app
 * itself (font-src 'self'). The CSS is injected into the page as a <style> element, where the relative url() of
 * tokens.css would resolve against the page address; so its @font-face rules are dropped here (the file stays an
 * unchanged copy of Soothing) and src/fonts.js registers the same faces with the bundle's runtime URLs.
 */
function soothingFonts() {
	return {
		name: 'folder-retention-soothing-fonts',
		enforce: 'pre',
		transform(code, id) {
			if (SOOTHING_TOKENS.test(id.split('?')[0])) {
				return { code: code.replace(/@font-face\s*\{[^}]*\}/g, ''), map: null }
			}
			return null
		},
		generateBundle() {
			// the SIL Open Font License travels with the font files
			this.emitFile({ type: 'asset', fileName: 'js/fonts/LICENSE-IBMPlexMono.txt', source: readFileSync(FONT_LICENSE) })
		},
	}
}

export default createAppConfig({
	main: 'src/main.js',
	files: 'src/files.js',
}, {
	inlineCSS: { relativeCSSInjection: true },
	// next to the bundles: js/ is what the release archive ships
	assetFileNames: (info) => /\.woff2$/.test(info.names?.[0] ?? '') ? 'js/fonts/[name]-[hash][extname]' : undefined,
	config: {
		plugins: [soothingFonts()],
		build: {
			// never as a data: URI – one cached file per weight
			assetsInlineLimit: (file) => (/\.woff2$/.test(file) ? false : undefined),
			rollupOptions: {
				// files.js only registers a WebDAV property from @nextcloud/files/dav – without this,
				// the unused WebDAV client and its Node polyfills end up in every Files page
				treeshake: { moduleSideEffects: (id) => !/node_modules\/webdav\//.test(id) },
			},
		},
	},
})
