<template>
	<li class="fr-node" :class="{ 'fr-node--selected': selected }">
		<div class="fr-row" :style="{ '--depth': depth }">
			<div class="fr-row__main">
				<button v-if="expandable"
					type="button"
					class="fr-chevron so-reset-btn"
					:class="{ 'fr-chevron--open': expanded }"
					:aria-expanded="expanded ? 'true' : 'false'"
					:aria-label="expanded ? t('folder_retention', 'Collapse {name}', { name: label }) : t('folder_retention', 'Expand {name}', { name: label })"
					@click="onToggle">
					<NcLoadingIcon v-if="loadingChildren" :size="16" />
					<NcIconSvgWrapper v-else :path="mdiChevronRight" :size="20" />
				</button>
				<span v-else class="fr-chevron fr-chevron--none" />
				<NcIconSvgWrapper class="fr-icon" :path="icon" :size="20" />
				<button v-if="selectable"
					type="button"
					class="fr-name so-reset-btn"
					:title="tooltip"
					:aria-current="selected ? 'true' : undefined"
					@click="state.selected = nodeKey">
					<!-- names wrap instead of being cut: what tells two folders apart often sits at the end (a year);
						an account root is never cut, its shortened ID that tells two equal names apart is last -->
					<!-- a break may follow each "_" (the browser breaks after spaces and hyphens by itself) -->
					<span class="fr-name__text" :class="{ 'fr-name__text--whole': isAccountRoot }"><template v-for="(part, i) in labelParts" :key="i">{{ part }}<wbr v-if="i < labelParts.length - 1"></template></span>
					<span v-if="dirty" class="fr-dirty" :title="t('folder_retention', 'Unsaved change')">
						<span aria-hidden="true">●</span><span class="hidden-visually">{{ t('folder_retention', '(unsaved)') }}</span>
					</span>
				</button>
				<span v-else class="fr-name fr-name--static">{{ label }}</span>
			</div>
			<!-- on a phone the chip stands on its own line under the name: a tap there chooses the folder too -->
			<div class="fr-row__badge" @click="selectable && (state.selected = nodeKey)">
				<RuleBadge v-if="eff" :eff="eff" />
			</div>
			<!-- a tap on the source line (under the name in a narrow tree) chooses the folder too; keys use the name -->
			<div class="fr-row__source" :title="source" @click="selectable && (state.selected = nodeKey)">
				{{ source }}
			</div>
		</div>
		<ul v-if="expandable && expanded && childIds" class="fr-children">
			<TreeNode v-for="id in childIds"
				:key="id"
				:node-key="id"
				:depth="depth + 1" />
			<li v-if="childIds.length === 0" class="fr-empty" :style="{ '--depth': depth + 1 }">
				{{ t('folder_retention', 'No subfolders') }}
			</li>
		</ul>
	</li>
</template>

<script setup>
import { computed } from 'vue'
import { mdiAccount, mdiAccountGroup, mdiAccountMultiple, mdiChevronRight, mdiFolder, mdiFolderAccount, mdiFolderClock } from '@mdi/js'
import NcIconSvgWrapper from '@nextcloud/vue/components/NcIconSvgWrapper'
import NcLoadingIcon from '@nextcloud/vue/components/NcLoadingIcon'
import RuleBadge from './RuleBadge.vue'
import { DEFAULT_KEY, PERSONAL_KEY, effective, isDirty, nameOf, state, toggle } from '../store.js'
import { accountIdLabel, sourceText } from '../format.js'
import { t } from '../l10n.js'

defineOptions({ name: 'TreeNode' })

const props = defineProps({
	nodeKey: { type: [Number, String], required: true },
	depth: { type: Number, default: 0 },
})

const isDefault = computed(() => props.nodeKey === DEFAULT_KEY)
const isPersonalGroup = computed(() => props.nodeKey === PERSONAL_KEY)
const node = computed(() => typeof props.nodeKey === 'number' ? state.nodes[props.nodeKey] : null)

const label = computed(() => {
	if (isDefault.value) {
		return t('folder_retention', 'Default rule · all other files')
	}
	if (isPersonalGroup.value) {
		return t('folder_retention', 'Personal folders ({count})', { count: state.children[PERSONAL_KEY]?.length ?? 0 })
	}
	// personal root: "Personal · <display name>" from the server (account IDs of OIDC logins are long hex strings)
	return node.value?.name
})

/** The name in parts that each end after an underscore, so a long snake_case name can wrap there */
const labelParts = computed(() => String(label.value ?? '').split(/(?<=_)/))

/** Account roots: the full name (also for touch: the details show it as well) and the account ID; folders their path */
const tooltip = computed(() => node.value?.isRoot && node.value.accountId
	? `${label.value}\n${accountIdLabel(node.value.accountId)}`
	: node.value?.displayPath ?? label.value)

/** Root of an account (personal or workspace): its name is never cut */
const isAccountRoot = computed(() => !!(node.value?.isRoot && node.value.accountId))

const icon = computed(() => {
	if (isDefault.value) {
		return mdiFolderClock
	}
	if (isPersonalGroup.value) {
		return mdiAccountMultiple
	}
	if (node.value?.isRoot) {
		return { team: mdiFolderAccount, workspace: mdiAccountGroup }[node.value.kind] ?? mdiAccount
	}
	return mdiFolder
})

const selectable = computed(() => true)
const selected = computed(() => state.selected === props.nodeKey)
const dirty = computed(() => selectable.value && isDirty(props.nodeKey))
const expanded = computed(() => !!state.expanded[props.nodeKey])
const loadingChildren = computed(() => !!state.loadingChildren[props.nodeKey])

const childIds = computed(() => {
	if (isDefault.value) {
		const teams = state.children[DEFAULT_KEY] ?? []
		return (state.children[PERSONAL_KEY]?.length ?? 0) > 0 ? [...teams, PERSONAL_KEY] : teams
	}
	return state.children[props.nodeKey] ?? null
})

const expandable = computed(() => {
	if (isDefault.value || isPersonalGroup.value) {
		return true
	}
	return (node.value?.childCount ?? 0) > 0
})

const eff = computed(() => effective(props.nodeKey))

const source = computed(() => {
	if (isDefault.value || isPersonalGroup.value) {
		return t('folder_retention', 'Own rule')
	}
	return sourceText(eff.value, (node.value?.childCount ?? 0) > 0, nameOf)
})

function onToggle() {
	toggle(props.nodeKey)
}
</script>

<style scoped lang="scss">
.fr-node {
	// indent per level of the tree (less on a phone, below)
	--fr-indent: 20px;
	list-style: none;
}

// Soothing register row: hairline above, flat; selection = accent tint + 2px inset edge.
// The row's first line is one box of --fr-box (32px, a finger's 44px on touch) in the middle of a
// --so-row high row: chevron, icon, the name's first line, the period chip and the source sit on its
// middle; a name that wraps adds lines below it (L2).
.fr-row {
	--fr-box: 32px;
	display: grid;
	// --fr-period (App.vue): as wide as the widest period chip, the same in the column heads
	grid-template-columns: minmax(0, 1fr) var(--fr-period) 13em;
	align-items: start;
	gap: var(--space-2);
	min-height: var(--so-row);
	padding-block: calc((var(--so-row) - var(--fr-box)) / 2);
	padding-inline-end: var(--space-3);
	border-top: 1px solid var(--border-soft);
	transition: background var(--motion-fast) var(--ease-standard);

	&:hover {
		background: var(--color-background-hover);
	}

	.fr-node--selected > & {
		background: var(--so-accent-tint);
		box-shadow: inset 2px 0 0 var(--accent);
	}

	&__main {
		display: flex;
		align-items: flex-start;
		gap: var(--space-1);
		min-width: 0;
		padding-inline-start: calc(var(--depth) * var(--fr-indent));
	}

	&__badge {
		display: flex;
		align-items: center;
		min-height: var(--fr-box);

		// every chip as wide as the column: the widest one there can be (App.vue; not on a phone, below)
		:deep(.fr-badge) {
			width: 100%;
		}

		@media (max-width: 700px) {
			:deep(.fr-badge) {
				width: auto;
			}
		}
	}

	&__source {
		overflow: hidden;
		// one line in the middle of the first line's box
		line-height: var(--fr-box);
		color: var(--muted);
		font-size: var(--text-sm);
		text-overflow: ellipsis;
		white-space: nowrap;
	}
}

// the top level of the list already sits under the panel head's line
.fr-tree__list > .fr-node:first-child > .fr-row {
	border-top: 0;
}

// .so-reset-btn takes NC core's button look away; its guard is (0,2,1), these selectors outrank it
.fr-row .fr-row__main .fr-chevron {
	display: inline-flex;
	align-items: center;
	justify-content: center;
	flex: 0 0 32px;
	width: 32px;
	height: 32px;
	margin-block: calc((var(--fr-box) - 32px) / 2);
	border-radius: var(--radius-sm);
	color: var(--muted);

	// the icon wrapper is a block with a text line box: the glyph sat 4px above the button's middle
	:deep(.icon-vue) {
		display: flex;
		align-items: center;
		justify-content: center;
	}

	:deep(svg) {
		transition: transform var(--motion-fast) var(--ease-standard);
	}

	&--open :deep(svg) {
		transform: rotate(90deg);
	}

	&--none {
		cursor: default;
	}
}

.fr-row button.fr-chevron:is(:hover, :focus-visible) {
	background: var(--so-surface-sunk);
	color: var(--fg);
}

// .fr-row .fr-row__main outranks NcIconSvgWrapper's .icon-vue: its min-height (34px, the clickable area)
// made the box 2px taller than --fr-box and set the folder 1px below the chevron and the name
.fr-row .fr-row__main .fr-icon {
	flex: 0 0 auto;
	align-self: flex-start;
	height: var(--fr-box);
	min-height: 0;
	color: var(--muted);
}

// the name is the row's target: as tall as the first line's box (a finger's 44px and more on touch)
.fr-row .fr-row__main .fr-name {
	display: flex;
	flex: 1 1 auto;
	align-items: flex-start;
	gap: 6px;
	min-width: 0;
	max-width: 100%;
	min-height: var(--fr-box);
	// a wrapped name keeps its first line where a one-line name sits
	padding: calc((var(--fr-box) - 20px) / 2) 6px;
	border-radius: var(--radius-sm);
	color: var(--fg);
	text-align: start;

	// wrap first, "…" only after three lines (L2); the whole path is in the title and in the panel head
	&__text {
		display: -webkit-box;
		overflow: hidden;
		-webkit-box-orient: vertical;
		-webkit-line-clamp: 3;
		line-clamp: 3;
		line-height: 20px;
		white-space: normal;
		// only a word longer than the line is split; the others wrap between words (no hyphens: auto)
		overflow-wrap: break-word;
	}

	&__text--whole {
		-webkit-line-clamp: unset;
		line-clamp: none;
	}

	&[aria-current='true'] {
		font-weight: 600;
	}

	&--static {
		cursor: default;
		color: var(--muted);
	}
}

.fr-row__source {
	cursor: pointer;
}

@media (pointer: coarse) {
	.fr-row {
		--fr-box: var(--so-target);
	}
}

.fr-dirty {
	color: var(--so-warn-text);
	font-size: 0.8em;
	line-height: 20px;
}

.fr-children {
	margin: 0;
	padding: 0;
}

.fr-empty {
	list-style: none;
	min-height: 32px;
	padding-inline-start: calc(var(--depth) * var(--fr-indent) + 60px);
	border-top: 1px solid var(--border-soft);
	color: var(--muted);
	font-size: var(--text-sm);
	line-height: 32px;
}

// narrow tree (beside the detail panel): the source becomes a second, quiet line under the name,
// aligned with the name's text, so the name keeps its room (L2, L3)
@container fr-tree (max-width: 660px) {
	.fr-row {
		grid-template-columns: minmax(0, 1fr) var(--fr-period);
		grid-template-areas: 'main badge' 'source badge';
		row-gap: 0;
		padding-bottom: 0;

		&__main {
			grid-area: main;
		}

		&__badge {
			grid-area: badge;
		}

		&__source {
			grid-area: source;
			// depth indent + chevron 32px + icon box 34px + two gaps 4px + the name's own padding 6px
			padding-inline-start: calc(var(--depth) * var(--fr-indent) + 80px);
			padding-bottom: var(--space-1);
			line-height: 1.3;
		}
	}
}

// phone: the chip moves onto a line of its own under the name, aligned with the name's text, and the
// levels indent less, so a name on level 3 or 4 keeps some 230px (L2, L3)
@media (max-width: 700px) {
	.fr-node {
		--fr-indent: 12px;
	}

	.fr-row {
		grid-template-columns: minmax(0, 1fr);
		grid-template-areas: 'main' 'badge';
		row-gap: 0;
		padding-bottom: 0;

		&__main {
			grid-area: main;
		}

		&__badge {
			grid-area: badge;
			min-height: 0;
			// depth indent + chevron 32px + icon box 34px + two gaps 4px + the name's own padding 6px
			padding-inline-start: calc(var(--depth) * var(--fr-indent) + 80px);
			padding-bottom: var(--space-1);
			cursor: pointer;
		}

		&__source {
			display: none;
		}
	}
}
</style>
