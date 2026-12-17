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
					<!-- account roots wrap instead of being cut: the shortened ID that tells two equal names apart sits at the end -->
					<span class="fr-name__text" :class="{ 'fr-name__text--wrap': isAccountRoot }">{{ label }}</span>
					<span v-if="dirty" class="fr-dirty" :title="t('folder_retention', 'Unsaved change')">
						<span aria-hidden="true">●</span><span class="hidden-visually">{{ t('folder_retention', '(unsaved)') }}</span>
					</span>
				</button>
				<span v-else class="fr-name fr-name--static">{{ label }}</span>
			</div>
			<div class="fr-row__badge">
				<RuleBadge v-if="eff" :eff="eff" />
			</div>
			<div class="fr-row__source">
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

/** Account roots: the full name (also for touch: the details show it as well) and the account ID; folders their path */
const tooltip = computed(() => node.value?.isRoot && node.value.accountId
	? `${label.value}\n${accountIdLabel(node.value.accountId)}`
	: node.value?.displayPath ?? label.value)

/** Root of an account (personal or workspace): its name wraps */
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
	list-style: none;
}

// Soothing register row: hairline above, flat; selection = accent tint + 2px inset edge
.fr-row {
	display: grid;
	grid-template-columns: minmax(0, 1fr) 9em 13em;
	align-items: center;
	gap: var(--space-2);
	min-height: var(--so-row);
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
		align-items: center;
		gap: var(--space-1);
		min-width: 0;
		padding-inline-start: calc(var(--depth) * 20px);
	}

	&__source {
		color: var(--muted);
		font-size: var(--text-sm);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
}

// the top level of the list already sits under the panel head's line
.fr-tree__list > .fr-node:first-child > .fr-row {
	border-top: 0;
}

// .so-reset-btn takes NC core's button look away; the row selector outranks its guard
.fr-row .fr-chevron {
	display: inline-flex;
	align-items: center;
	justify-content: center;
	flex: 0 0 32px;
	width: 32px;
	height: 32px;
	border-radius: var(--radius-sm);
	color: var(--muted);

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

.fr-icon {
	flex: 0 0 auto;
	color: var(--muted);
}

.fr-row .fr-name {
	display: flex;
	flex: 1 1 auto;
	align-items: center;
	gap: 6px;
	min-width: 0;
	max-width: 100%;
	min-height: 32px;
	padding: 0 6px;
	border-radius: var(--radius-sm);
	color: var(--fg);
	text-align: start;

	&__text {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	// account names wrap instead of being cut (L2): "Personal · " and the shortened ID stay readable
	&__text--wrap {
		white-space: normal;
		overflow-wrap: break-word;
		padding-block: 4px;
	}

	&[aria-current='true'] {
		font-weight: 600;
	}

	&--static {
		cursor: default;
		color: var(--muted);
	}
}

.fr-dirty {
	color: var(--so-warn-text);
	font-size: 0.8em;
}

.fr-children {
	margin: 0;
	padding: 0;
}

.fr-empty {
	list-style: none;
	min-height: 32px;
	padding-inline-start: calc(var(--depth) * 20px + 60px);
	border-top: 1px solid var(--border-soft);
	color: var(--muted);
	font-size: var(--text-sm);
	line-height: 32px;
}

@media (max-width: 700px) {
	.fr-row {
		grid-template-columns: minmax(0, 1fr) auto;

		&__source {
			display: none;
		}
	}
}
</style>
