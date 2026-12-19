/**
 * Files app: badge with the deletion date next to the file name and a sidebar tab with
 * date, rule and reference. Loaded as init script (lib/Listener/FilesScriptListener.php).
 * In a narrow list the app's tag and the date text step back for the file name (filesRoom.js).
 */
import { mdiDeleteClockOutline } from '@mdi/js'
import { getSidebar, registerFileAction, registerSidebarTab } from '@nextcloud/files'
import { registerDavProperty } from '@nextcloud/files/dav'
import { loadState } from '@nextcloud/initial-state'
import { badge, infoOf } from './filesInfo.js'
import { ROOM_ATTR, roomFor, roomStyle, shortStyle } from './filesRoom.js'
import { t } from './l10n.js'

const TAB_ID = 'folder_retention'
const TAG_NAME = 'folder_retention-files-sidebar-tab'
const ICON = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path fill="currentColor" d="${mdiDeleteClockOutline}"/></svg>`

registerDavProperty('nc:folder-retention', { nc: 'http://nextcloud.org/ns' })

const now = () => Math.floor(Date.now() / 1000)

registerFileAction({
	id: 'folder_retention-deletion-date',
	displayName: ({ nodes }) => {
		const info = badge(infoOf(nodes[0]), now())
		rememberShort(nodes[0]?.fileid, info?.short)
		return info?.text ?? ''
	},
	title: ({ nodes }) => badge(infoOf(nodes[0]), now())?.title ?? '',
	iconSvgInline: () => ICON,
	enabled: ({ nodes }) => nodes.length === 1 && badge(infoOf(nodes[0]), now()) !== null,
	inline: () => true,
	order: 90,
	async exec({ nodes }) {
		getSidebar().open(nodes[0], TAB_ID)
		return null
	},
})

registerSidebarTab({
	id: TAB_ID,
	// getter: the app's translations may load after this init script
	get displayName() {
		return t('folder_retention', 'Deletion')
	},
	iconSvgInline: ICON,
	order: 90,
	tagName: TAG_NAME,
	enabled: ({ node }) => infoOf(node) !== null,
	async onInit() {
		const { defineTab } = await import('./files/SidebarTab.js')
		defineTab(TAG_NAME)
	},
})

// Room for the file name (src/filesRoom.js): the app's tag and the date text step back in a narrow list
const style = document.createElement('style')
style.dataset.folderRetention = 'room'
style.textContent = roomStyle(loadState('folder_retention', 'tag-names', []))
document.head.appendChild(style)

// Short date texts per file id for the step "minimal" (filesRoom.js shortStyle): collected while the
// rows draw their badge, written in one go after the drawing and only when a text changed
const shortSheet = document.createElement('style')
shortSheet.dataset.folderRetention = 'short'
document.head.appendChild(shortSheet)
const shorts = new Map()
let shortQueued = false

function rememberShort(fileid, short) {
	if (fileid === undefined || fileid === null || shorts.get(fileid) === short) {
		return
	}
	if (short) {
		shorts.set(fileid, short)
	} else {
		shorts.delete(fileid)
	}
	if (!shortQueued) {
		shortQueued = true
		queueMicrotask(() => {
			shortQueued = false
			shortSheet.textContent = shortStyle(shorts)
		})
	}
}

let watched = null
let sidebarWasOpen = false
const observer = new ResizeObserver(() => applyRoom())

/** The file list (its width shrinks when the sidebar opens), else the app content */
function listElement() {
	return document.querySelector('.files-list') ?? document.querySelector('#app-content-vue')
}

/** Whether the Files sidebar is open; unknown counts as closed (the clock icon then stays in the row) */
function sidebarOpen() {
	try {
		return getSidebar().isOpen === true
	} catch {
		return false
	}
}

function applyRoom() {
	const el = listElement()
	if (el !== watched) {
		// Vue may mount a new list (other view, other folder): watch the current one
		if (watched) {
			observer.unobserve(watched)
		}
		if (el) {
			observer.observe(el)
		}
		watched = el
	}
	sidebarWasOpen = sidebarOpen()
	const room = roomFor(el?.getBoundingClientRect().width ?? 0, sidebarWasOpen)
	if (document.documentElement.getAttribute(ROOM_ATTR) !== room) {
		document.documentElement.setAttribute(ROOM_ATTR, room)
	}
}

// the list is mounted after this init script and may be replaced, and the sidebar mounts and
// unmounts its own DOM (its open state may flip after the list was resized): look again on DOM
// changes, cheap (one querySelector and one getter) and only acting when one of them changed
new MutationObserver(() => {
	if (listElement() !== watched || sidebarOpen() !== sidebarWasOpen) {
		applyRoom()
	}
}).observe(document.body, { childList: true, subtree: true })
applyRoom()
