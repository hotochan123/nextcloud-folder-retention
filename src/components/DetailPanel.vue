<template>
	<section ref="root"
		class="fr-detail so-panel"
		:class="{ 'fr-detail--pinned': pinned }"
		aria-labelledby="fr-detail-title"
		@scroll.passive="measure"
		@pointerdown="press"
		@focusin="revealFocus">
		<header class="fr-detail__head">
			<h3 id="fr-detail-title">
				{{ title }}
			</h3>
			<p class="fr-detail__path">
				{{ subtitle }}
			</p>
			<!-- the account ID for tickets and support: selectable, also on touch where tooltips do not exist -->
			<p v-if="node?.isRoot && node.accountId" class="fr-detail__account-id">
				{{ accountIdLabel(node.accountId) }}
			</p>
		</header>

		<!-- Soothing notice: full frame and quiet tint, the state in glyph + chip + words – no coloured edge -->
		<div class="fr-effect so-notice" :class="[`fr-effect--${tone}`, { 'so-notice--warn': tone === 'delete' }]" role="status">
			<svg v-if="tone === 'delete'"
				class="so-glyph"
				viewBox="0 0 24 24"
				aria-hidden="true"><path d="M12 3 2 20h20L12 3z" /><path d="M12 10v4M12 17v.01" /></svg>
			<svg v-else
				class="so-glyph"
				viewBox="0 0 24 24"
				aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M12 11v6M12 7.5v.01" /></svg>
			<div class="fr-effect__body">
				<RuleBadge :eff="eff" />
				<p>
					{{ effectText(eff) }}
					<template v-if="!eff.isOwn">
						<br><span class="fr-muted">{{ inheritedFrom(eff) }}</span>
					</template>
					<template v-else-if="own?.scope === 'here' && hasChildren">
						<br><strong>{{ t('folder_retention', 'This level only:') }}</strong> {{ t('folder_retention', 'This rule does not apply to files in subfolders.') }}
					</template>
				</p>
			</div>
		</div>

		<!-- Account: personal or workspace -->
		<div v-if="node?.isRoot && node.accountId" class="fr-account">
			<NcCheckboxRadioSwitch type="switch"
				:model-value="node.kind === 'workspace'"
				:loading="accountBusy"
				:disabled="accountBusy"
				@update:model-value="onWorkspace">
				{{ t('folder_retention', 'Workspace account') }}
			</NcCheckboxRadioSwitch>
			<p class="fr-muted">
				<template v-if="node.kind === 'workspace'">
					{{ t('folder_retention', 'The files of this account (account “{account}”) count as shared storage: the default rule applies unless a folder rule takes effect. Deleted files end up in the trash of this account.', { account: node.name }) }}
				</template>
				<template v-else>
					{{ t('folder_retention', 'For functional accounts whose folders are shared with groups. Their files are then governed by the default rule like team folders instead of being treated as personal files.') }}
				</template>
			</p>
		</div>

		<!-- Rule for this folder -->
		<fieldset class="fr-group">
			<legend>{{ ruleLegend }}</legend>
			<div class="fr-toggles fr-toggles--grid so-seg so-seg--grid" role="group" :aria-label="ruleLegend">
				<button v-for="p in presets"
					:key="p.id"
					type="button"
					class="fr-toggle"
					:class="{ 'fr-toggle--never': p.unit === 'never' }"
					:aria-pressed="pressed === p.id ? 'true' : 'false'"
					@click="choosePreset(p)">
					{{ presetLabel(p) }}
				</button>
			</div>
			<div class="fr-custom">
				<label :for="`fr-custom-value`">{{ t('folder_retention', 'Custom period') }}</label>
				<input id="fr-custom-value"
					v-model.number="customValue"
					class="so-num"
					type="number"
					min="1"
					max="3650"
					step="1"
					inputmode="numeric"
					:aria-invalid="customInvalid ? 'true' : 'false'"
					aria-describedby="fr-custom-hint"
					@change="applyCustom">
				<select v-model="customUnit" :aria-label="t('folder_retention', 'Unit')" @change="applyCustom">
					<option value="day">
						{{ t('folder_retention', 'Days') }}
					</option>
					<option value="week">
						{{ t('folder_retention', 'Weeks') }}
					</option>
					<option value="month">
						{{ t('folder_retention', 'Months') }}
					</option>
				</select>
				<span id="fr-custom-hint" class="fr-muted" :class="{ 'fr-error': customInvalid }">
					{{ customInvalid ? t('folder_retention', 'Please enter a whole number from 1 to 3650.') : (pressed === 'custom' ? t('folder_retention', 'Custom period active') : '') }}
				</span>
			</div>
		</fieldset>

		<!-- Applies to -->
		<fieldset v-if="own && !isDefault && hasChildren" class="fr-group">
			<legend>{{ t('folder_retention', 'Applies to') }}</legend>
			<div class="fr-toggles so-seg" role="group" :aria-label="t('folder_retention', 'Applies to')">
				<button type="button"
					class="fr-toggle"
					:aria-pressed="own.scope === 'inherit' ? 'true' : 'false'"
					@click="patch({ scope: 'inherit' })">
					{{ t('folder_retention', 'Subfolders too') }}
				</button>
				<button type="button"
					class="fr-toggle"
					:aria-pressed="own.scope === 'here' ? 'true' : 'false'"
					@click="patch({ scope: 'here' })">
					{{ t('folder_retention', 'This level only') }}
				</button>
			</div>
		</fieldset>

		<p v-if="impactLine" class="fr-impact">
			{{ impactLine }}
		</p>

		<div v-if="overrides.length" class="fr-overrides">
			<h4>{{ t('folder_retention', 'Deviating rules below') }}</h4>
			<ul>
				<li v-for="o in overrides" :key="o.key">
					<button type="button" class="fr-link so-reset-btn" @click="select(o.key)">
						<!-- Prefer breaking after "/", not in the middle of a folder name -->
						<!-- one line: line breaks in the template would be rendered as spaces -->
						<template v-for="(part, i) in o.path.split('/')" :key="i">{{ i > 0 ? '/' : '' }}<wbr v-if="i > 0">{{ part }}</template>
					</button>
					<RuleBadge :eff="o.eff" />
					<span class="fr-muted">{{ o.scope === 'here' ? t('folder_retention', 'this level only') : '' }}{{ o.dirty ? ' · ' + t('folder_retention', 'unsaved') : '' }}</span>
				</li>
			</ul>
		</div>

		<!-- Period counts from -->
		<fieldset v-if="own && !neverOwn" class="fr-group">
			<legend>{{ t('folder_retention', 'Period counts from') }}</legend>
			<div class="fr-toggles so-seg" role="group" :aria-label="t('folder_retention', 'Period counts from')">
				<button type="button"
					class="fr-toggle"
					:aria-pressed="own.basis !== 'modified' ? 'true' : 'false'"
					@click="patch({ basis: 'created' })">
					{{ t('folder_retention', 'Upload to Nextcloud') }}
				</button>
				<button type="button"
					class="fr-toggle"
					:aria-pressed="own.basis === 'modified' ? 'true' : 'false'"
					@click="patch({ basis: 'modified' })">
					{{ t('folder_retention', 'Last modification') }}
				</button>
			</div>
		</fieldset>

		<!-- with 1 day the rule description above says that files stay a day after the notice -->
		<div v-if="own && !neverOwn" class="fr-notify">
			<NcCheckboxRadioSwitch :model-value="!!own.notify"
				@update:model-value="patch({ notify: $event })">
				{{ t('folder_retention', 'Notify the people who worked on the files one day before deletion') }}
			</NcCheckboxRadioSwitch>
		</div>

		<NcNoteCard v-if="saveError" type="error" class="fr-save-error">
			<strong>{{ t('folder_retention', 'Not saved:') }}</strong> {{ saveError }}
		</NcNoteCard>

		<div class="fr-actions" :class="{ 'fr-actions--more': more }">
			<NcButton ref="previewButton" variant="secondary" @click="previewOpen = true">
				{{ t('folder_retention', 'Show affected files') }}
			</NcButton>
			<NcButton v-if="dirty" variant="tertiary" @click="discard(key)">
				{{ t('folder_retention', 'Discard') }}
			</NcButton>
			<NcButton variant="primary"
				:disabled="!dirty || state.saving || customInvalid"
				@click="onSave">
				<template #icon>
					<NcLoadingIcon v-if="state.saving" :size="20" />
				</template>
				{{ t('folder_retention', 'Save') }}
			</NcButton>
		</div>

		<PreviewDialog v-if="previewOpen"
			:node-key="key"
			:title="title"
			:dirty="dirty"
			@close="closePreview" />
	</section>
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, onUpdated, ref, watch } from 'vue'
import NcButton from '@nextcloud/vue/components/NcButton'
import NcCheckboxRadioSwitch from '@nextcloud/vue/components/NcCheckboxRadioSwitch'
import NcLoadingIcon from '@nextcloud/vue/components/NcLoadingIcon'
import NcNoteCard from '@nextcloud/vue/components/NcNoteCard'
import { showError, showSuccess } from '@nextcloud/dialogs'
import RuleBadge from './RuleBadge.vue'
import PreviewDialog from './PreviewDialog.vue'
import {
	PERSONAL_KEY, currentRule, isDefaultKey, descendantIds, discard, effective, isDirty, loadSubtree,
	isPersonalPath, nameOf, pathOf, save, setDraft, setWorkspace, shownPathOf, state,
} from '../store.js'
import { accountIdLabel, effectText, isNever, periodLabel } from '../format.js'
import { locale, t } from '../l10n.js'
import { panelMaxHeight } from '../panelHeight.js'

const PRESETS = [
	{ id: 'inherit' },
	{ id: 'day-1', unit: 'day', value: 1 },
	{ id: 'week-1', unit: 'week', value: 1 },
	{ id: 'week-2', unit: 'week', value: 2 },
	{ id: 'month-1', unit: 'month', value: 1 },
	{ id: 'never', unit: 'never' },
]

/** "Inherit", "1 day", … "Never delete" */
function presetLabel(p) {
	return p.id === 'inherit'
		? t('folder_retention', 'Inherit')
		: periodLabel({ periodUnit: p.unit, periodValue: p.value ?? null })
}

const key = computed(() => state.selected)
/** one of the two default rules (general or personal folders) */
const isDefault = computed(() => isDefaultKey(key.value))
const isPersonalDefault = computed(() => key.value === PERSONAL_KEY)
const node = computed(() => isDefault.value ? null : state.nodes[key.value])
const own = computed(() => currentRule(key.value))
const neverOwn = computed(() => own.value && isNever(own.value))
const eff = computed(() => effective(key.value))
const dirty = computed(() => isDirty(key.value))
const hasChildren = computed(() => (node.value?.childCount ?? 0) > 0)
const presets = computed(() => isDefault.value ? PRESETS.filter(p => p.id !== 'inherit') : PRESETS)
const previewOpen = ref(false)
const previewButton = ref(null)
/** Close the preview and give the focus back to its button, so Enter opens it again (the dialog leaves it on the page) */
async function closePreview() {
	previewOpen.value = false
	await nextTick()
	previewButton.value?.$el?.focus({ preventScroll: true })
}

const title = computed(() => isPersonalDefault.value
	? t('folder_retention', 'Default rule · personal folders')
	: isDefault.value ? t('folder_retention', 'Default rule') : node.value?.name ?? '')
const ruleLegend = computed(() => isDefault.value
	? t('folder_retention', 'Default period')
	: t('folder_retention', 'Rule for this folder'))
const subtitle = computed(() => {
	if (isPersonalDefault.value) {
		return t('folder_retention', 'Applies to all files in personal folders that are not covered by a folder rule')
	}
	if (isDefault.value) {
		return t('folder_retention', 'Applies to all files in team folders and workspaces that are not covered by a folder rule')
	}
	return node.value?.displayPath ?? node.value?.path ?? ''
})

const tone = computed(() => isNever(eff.value.rule) ? 'keep' : 'delete')

/** "Inherited from the default rule." / "… for personal folders." / "Inherited from "Folder"." */
function inheritedFrom(e) {
	if (e.isDefault) {
		return e.isPersonal
			? t('folder_retention', 'Inherited from the default rule for personal folders.')
			: t('folder_retention', 'Inherited from the default rule.')
	}
	return t('folder_retention', 'Inherited from “{name}”.', { name: nameOf(e.sourceId) })
}

const pressed = computed(() => {
	const r = own.value
	if (!r) {
		return 'inherit'
	}
	if (r.periodUnit === 'never') {
		return 'never'
	}
	const match = PRESETS.find(p => p.unit === r.periodUnit && p.value === Number(r.periodValue))
	return match ? match.id : 'custom'
})

// Custom input follows the current rule
const customValue = ref(1)
const customUnit = ref('month')
watch(own, (r) => {
	if (r && r.periodUnit !== 'never') {
		customValue.value = Number(r.periodValue)
		customUnit.value = r.periodUnit
	}
}, { immediate: true })
const customInvalid = computed(() => !Number.isInteger(customValue.value) || customValue.value < 1 || customValue.value > 3650)

/** Initial values for a new own rule: taken over from what applied so far */
function baseRule() {
	return own.value ?? {
		scope: 'inherit',
		basis: eff.value.rule?.basis ?? 'created',
		notify: eff.value.rule?.notify ?? false,
	}
}

function choosePreset(p) {
	if (p.id === 'inherit') {
		setDraft(key.value, null)
		return
	}
	setDraft(key.value, { ...baseRule(), periodUnit: p.unit, periodValue: p.value ?? null })
}

function applyCustom() {
	if (customInvalid.value) {
		return
	}
	setDraft(key.value, { ...baseRule(), periodUnit: customUnit.value, periodValue: customValue.value })
}

function patch(fields) {
	if (own.value) {
		setDraft(key.value, { ...own.value, ...fields })
	}
}

function select(k) {
	state.selected = k
}

/*
 * Pinned panel (wide layout, App.vue makes it sticky): it never reaches past the visible part of the
 * page's scroll area, also while the page is at the top and the panel starts lower (panelHeight.js),
 * it scrolls inside instead, its action bar stays at its bottom and casts a shadow
 * while more content follows below (also where the system hides scroll bars).
 */
const root = ref(null)
const pinned = ref(false)
const more = ref(false)

/** the nearest ancestor that scrolls vertically, null for the document */
function scroller(el) {
	for (let p = el.parentElement; p && p !== document.body && p !== document.documentElement; p = p.parentElement) {
		if (/(auto|scroll)/.test(getComputedStyle(p).overflowY)) {
			return p
		}
	}
	return null
}

function measure() {
	const el = root.value
	if (!el) {
		return
	}
	const css = getComputedStyle(el)
	pinned.value = css.position === 'sticky'
	if (!pinned.value) {
		el.style.maxHeight = ''
		more.value = false
		return
	}
	const box = scroller(el)
	const r = box ? box.getBoundingClientRect() : { top: 0, bottom: window.innerHeight }
	// from where the panel starts now: lower than where it sticks while the page is still at the top
	const height = `${panelMaxHeight({
		areaTop: Math.max(r.top, 0),
		areaBottom: r.bottom,
		panelTop: el.getBoundingClientRect().top,
		innerHeight: window.innerHeight,
		gap: parseFloat(css.top) || 0,
	})}px`
	if (el.style.maxHeight !== height) {
		el.style.maxHeight = height
	}
	// a field the browser scrolls to (focus, find) stops above the bar, not behind it
	el.style.scrollPaddingBottom = `${el.querySelector('.fr-actions')?.offsetHeight ?? 0}px`
	more.value = el.scrollTop + el.clientHeight < el.scrollHeight - 1
}

// a mouse button, pen or finger is down on the panel: focus then comes from a click, not the keyboard
let pointerDown = false
function press() {
	pointerDown = true
}
function release() {
	pointerDown = false
}

/**
 * Keyboard focus inside the pinned panel: bring the focused control (for a switch its whole row, its
 * input is invisible and the browser may not scroll to it) fully above the action bar. Never for focus
 * from a click or tap: the browser focuses on mousedown, and a scroll before mouseup would make the
 * click land elsewhere and do nothing.
 */
function revealFocus(e) {
	const el = root.value
	if (!pinned.value || !el || pointerDown || !e.target.matches(':focus-visible') || e.target.closest('.fr-actions')) {
		return
	}
	requestAnimationFrame(() => {
		const shown = e.target.closest('.checkbox-radio-switch') ?? e.target
		const r = shown.getBoundingClientRect()
		const top = el.getBoundingClientRect().top
		const bottom = el.querySelector('.fr-actions').getBoundingClientRect().top
		if (r.bottom > bottom) {
			el.scrollTop += r.bottom - bottom + 8
		} else if (r.top < top) {
			el.scrollTop -= top - r.top + 8
		}
	})
}

let observer = null
// the page's scroll area: while it scrolls, the pinned panel moves up to where it sticks and grows with it
let area = null
onMounted(() => {
	observer = new ResizeObserver(() => measure())
	observer.observe(root.value)
	// measured right in the handler, not a frame later: the panel's bottom edge stays still while the page scrolls
	area = scroller(root.value) ?? window
	area.addEventListener('scroll', measure, { passive: true })
	window.addEventListener('resize', measure)
	window.addEventListener('pointerup', release, true)
	window.addEventListener('pointercancel', release, true)
	measure()
})
onBeforeUnmount(() => {
	observer?.disconnect()
	area?.removeEventListener('scroll', measure, { passive: true })
	window.removeEventListener('resize', measure)
	window.removeEventListener('pointerup', release, true)
	window.removeEventListener('pointercancel', release, true)
})
// content that grows past the height limit leaves the panel's box unchanged: re-measure after each render
onUpdated(() => measure())

// Load the subtree so that counts and exceptions can be computed live
watch(key, async (k) => {
	previewOpen.value = false
	if (root.value) {
		// a newly selected folder starts at its name
		root.value.scrollTop = 0
		nextTick(measure)
	}
	if (!isDefaultKey(k) && (state.nodes[k]?.childCount ?? 0) > 0) {
		try {
			await loadSubtree(k)
		} catch (e) {
			// the count is then omitted – editing is not aborted
		}
	}
}, { immediate: true })

const descendants = computed(() => isDefault.value ? [] : descendantIds(key.value))

const impactLine = computed(() => {
	if (isDefault.value || !hasChildren.value) {
		return ''
	}
	if (!state.subtreeLoaded[key.value]) {
		return t('folder_retention', 'Counting subfolders …')
	}
	const total = descendants.value.length
	if (own.value?.scope === 'here') {
		const inherited = effective(key.value, true)
		const period = periodLabel(inherited.rule)
		if (!inherited.isDefault) {
			return t('folder_retention', 'Subfolders continue to inherit from “{name}” ({period}).', { name: nameOf(inherited.sourceId), period })
		}
		return inherited.isPersonal
			? t('folder_retention', 'Subfolders continue to inherit from the default rule for personal folders ({period}).', { period })
			: t('folder_retention', 'Subfolders continue to inherit from the default rule ({period}).', { period })
	}
	const target = Number(key.value)
	const n = descendants.value.filter(id => {
		const e = effective(id)
		return !e.isDefault && e.sourceId === target
	}).length
	if (!own.value) {
		return ''
	}
	return t('folder_retention', '{count} of {total} subfolders adopt this rule.', { count: n, total })
})

const overrides = computed(() => {
	// For the default rules: all folder rules of the respective area (personal or the rest)
	const keys = isDefault.value
		? [...new Set([...Object.keys(state.saved), ...Object.keys(state.drafts)])]
			.filter(k => !isDefaultKey(k))
			.map(Number)
			.filter(id => isPersonalPath(pathOf(id)) === isPersonalDefault.value)
		: descendants.value
	return keys
		.filter(id => currentRule(id))
		.map(id => ({
			key: id,
			path: shownPathOf(id),
			scope: currentRule(id).scope,
			dirty: isDirty(id),
			eff: { rule: currentRule(id), isOwn: true, isDefault: false },
		}))
		.sort((a, b) => a.path.localeCompare(b.path, locale()))
})

const accountBusy = ref(false)

async function onWorkspace(value) {
	accountBusy.value = true
	try {
		await setWorkspace(node.value.accountId, value)
		showSuccess(value ? t('folder_retention', 'Account is treated as a workspace') : t('folder_retention', 'Account is treated as personal again'))
	} catch (e) {
		// Cancelling the password confirmation is not an error
		if (e?.response) {
			showError(e.response.data?.message ?? t('folder_retention', 'Setting could not be saved'))
		}
	} finally {
		accountBusy.value = false
	}
}

/** Error of the last save attempt – stays visible until saving again or switching */
const saveError = ref(null)
watch([key, dirty], () => {
	saveError.value = null
})

async function onSave() {
	saveError.value = null
	try {
		await save(key.value)
		showSuccess(t('folder_retention', 'Rule saved'))
	} catch (e) {
		if (e?.cancelled) {
			return // password dialog closed – draft is kept
		}
		const status = e?.response?.status
		saveError.value = e?.response?.data?.message
			?? (status === 403 ? t('folder_retention', 'No permission – has the session expired? Reload the page.') : null)
			?? (e?.response ? t('folder_retention', 'Server error (HTTP {status}).', { status }) : t('folder_retention', 'No connection to the server.'))
		showError(t('folder_retention', 'Saving failed'))
	}
}
</script>

<style scoped lang="scss">
// Soothing register (.so-panel frame); the body keeps its own rhythm
.fr-detail {
	display: flex;
	flex-direction: column;
	gap: var(--space-4);
	padding: var(--space-4);
	color: var(--fg);

	h3 {
		margin: 0;
		font-size: var(--text-lg);
		font-weight: 600;
		overflow-wrap: anywhere;
	}

	h4 {
		margin: 0 0 var(--space-1);
		font-size: var(--text-sm);
		font-weight: 600;
	}

	&__account-id {
		margin: 2px 0 0;
		color: var(--color-text-maxcontrast);
		font-size: 0.9em;
		overflow-wrap: anywhere;
		user-select: text;
		cursor: text;
	}

	&__path {
		margin: 2px 0 0;
		color: var(--muted);
		font-size: var(--text-sm);
		overflow-wrap: anywhere;
	}
}

.fr-effect {
	font-size: var(--text-base);

	&__body {
		display: grid;
		justify-items: start;
		gap: var(--space-2);
		min-width: 0;
	}

	p {
		// NC settings grey every .section p; the notice sets its own text colour
		color: inherit;
		overflow-wrap: anywhere;
	}
}

.fr-account {
	padding-bottom: var(--space-3);
	border-bottom: 1px solid var(--border-soft);

	p {
		margin: var(--space-1) 0 0;
		font-size: var(--text-sm);
	}
}

.fr-group {
	margin: 0;
	padding: 0;
	border: none;

	legend {
		margin-bottom: 6px;
		font-size: var(--text-sm);
		font-weight: 600;
	}
}

.fr-custom {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	gap: var(--space-2);
	margin-top: 10px;

	label {
		font-size: var(--text-sm);
	}

	input {
		width: 6em;
		margin: 0;
	}

	select {
		margin: 0;
	}
}

.fr-impact {
	margin: 0;
	padding: var(--space-2) var(--space-3);
	border: 1px solid var(--border);
	border-radius: var(--radius-md);
	background: var(--surface-warm);
	font-size: var(--text-sm);
}

// exceptions as hairline rows, like a register
.fr-overrides ul {
	display: flex;
	flex-direction: column;
	margin: 0;
	padding: 0;
	list-style: none;
	border-top: 1px solid var(--border-soft);

	li {
		display: grid;
		grid-template-columns: minmax(0, 1fr) auto;
		align-items: center;
		gap: 2px var(--space-2);
		padding: var(--space-1) 0;
		border-bottom: 1px solid var(--border-soft);
	}

	.fr-muted:not(:empty) {
		grid-column: 1 / -1;
		font-size: var(--text-sm);
	}
}

// .so-reset-btn takes NC core's button look away; the list selector outranks its guard
.fr-overrides .fr-link {
	padding: 2px 4px;
	color: var(--fg);
	text-align: start;
	text-decoration: underline;
	overflow-wrap: break-word;
}

.fr-actions {
	display: flex;
	flex-wrap: wrap;
	justify-content: flex-end;
	gap: var(--space-2);
	margin: 0 calc(-1 * var(--space-4)) calc(-1 * var(--space-4));
	padding: var(--space-2) var(--space-4);
	border-top: 1px solid var(--border);
	background: var(--surface-warm);
}

// pinned panel: the bar stays at the bottom of the panel's own scroll area
.fr-detail--pinned .fr-actions {
	position: sticky;
	// the scroll area ends at the panel padding; the bar sits flush with the panel edge like unpinned
	bottom: calc(-1 * var(--space-4));
	z-index: 1;
	transition: box-shadow 0.15s ease;
}

// more content below the bar: a soft shadow over it and a stronger edge, visible in light and dark
.fr-detail--pinned .fr-actions--more {
	border-top-color: var(--so-rule);
	box-shadow: 0 -12px 14px -10px rgba(var(--color-box-shadow-rgb), 0.45);
}

// NcNoteCard brings its own outer margin; the panel gap does the spacing
.fr-detail .fr-save-error {
	margin: 0;
}

.fr-muted {
	color: var(--muted);
}

.fr-error {
	color: var(--so-danger-text);
}
</style>
