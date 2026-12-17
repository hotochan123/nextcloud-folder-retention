<template>
	<div class="fr-upcoming">
		<p class="fr-upcoming__intro">
			{{ t('folder_retention', 'Files the daily run will delete under the current rules, by due day and folder. Calculated live – a rule change shows up here at once.') }}
		</p>
		<NcNoteCard v-if="state.settings.simulation" type="warning">
			{{ t('folder_retention', 'Simulation mode active: nothing is actually deleted; the log records these files as “would delete”.') }}
		</NcNoteCard>
		<form class="fr-upcoming__filters" @submit.prevent="load">
			<input v-model="search"
				class="fr-upcoming__search"
				type="search"
				:aria-label="t('folder_retention', 'File contains')"
				:placeholder="t('folder_retention', 'Search files, e.g. Reports or .pdf')">
			<select v-model.number="days" :aria-label="t('folder_retention', 'Time span')" @change="load">
				<option :value="0">
					{{ t('folder_retention', 'Already due') }}
				</option>
				<option :value="7">
					{{ t('folder_retention', 'Next 7 days') }}
				</option>
				<option :value="30">
					{{ t('folder_retention', 'Next 30 days') }}
				</option>
				<option :value="90">
					{{ t('folder_retention', 'Next 90 days') }}
				</option>
				<option :value="365">
					{{ t('folder_retention', 'Next 365 days') }}
				</option>
			</select>
			<NcButton variant="tertiary"
				:aria-label="t('folder_retention', 'Refresh')"
				:title="t('folder_retention', 'Refresh')"
				:disabled="loading"
				@click="load">
				<template #icon>
					<NcIconSvgWrapper :path="mdiRefresh" />
				</template>
			</NcButton>
		</form>

		<p v-if="loading" class="fr-muted" role="status">
			{{ t('folder_retention', 'Loading …') }}
		</p>
		<NcNoteCard v-else-if="error" type="error">
			{{ error }}
		</NcNoteCard>
		<template v-else-if="result">
			<p class="fr-upcoming__summary" role="status">
				{{ summary }}
				<template v-if="result.truncated">
					{{ t('folder_retention', 'Showing the {count} earliest.', { count: result.items.length }) }}
				</template>
			</p>
			<NcNoteCard v-if="result.incomplete" type="warning">
				{{ t('folder_retention', 'The preview was aborted for time reasons and is incomplete.') }}
			</NcNoteCard>

			<div v-if="groups.length" class="fr-upcoming__days">
				<details v-for="(day, i) in groups"
					:key="day.key"
					class="fr-day"
					:open="open[day.key] ?? i === 0"
					@toggle="open[day.key] = $event.target.open">
					<summary class="fr-group fr-group--day">
						<NcIconSvgWrapper class="fr-chevron" :path="mdiChevronRight" :size="20" />
						<span class="fr-group__name">{{ day.overdue ? t('folder_retention', 'Already due – next run') : formatDay(day.key) }}</span>
						<span class="fr-chips">
							<StatusChip tone="due" :label="filesLabel(day.total)" />
							<span class="fr-muted so-num">{{ formatSize(day.size) }}</span>
						</span>
					</summary>
					<div class="fr-day__body">
						<details v-for="f in day.folders"
							:key="f.key"
							class="fr-folder"
							:open="open[`${day.key}\n${f.key}`] ?? day.folders.length === 1"
							@toggle="open[`${day.key}\n${f.key}`] = $event.target.open">
							<summary class="fr-group">
								<NcIconSvgWrapper class="fr-chevron" :path="mdiChevronRight" :size="20" />
								<NcIconSvgWrapper class="fr-folder__icon" :path="mdiFolderOutline" :size="20" />
								<span class="fr-group__name fr-path" :title="f.accountId ? accountIdLabel(f.accountId) : undefined">{{ f.displayFolder || t('folder_retention', 'No folder') }}</span>
								<span class="fr-chips">
									<span class="fr-muted">{{ filesLabel(f.total) }} · {{ formatSize(f.size) }}</span>
								</span>
							</summary>
							<div class="fr-files">
								<table class="fr-files__table so-table">
									<caption class="hidden-visually">
										{{ t('folder_retention', 'Files that would be deleted') }}
									</caption>
									<colgroup>
										<col>
										<col class="fr-col--rule">
										<col class="fr-col--date">
										<col class="fr-col--due">
										<col class="fr-col--size">
									</colgroup>
									<thead>
										<tr>
											<th scope="col">
												{{ t('folder_retention', 'File') }}
											</th>
											<th scope="col">
												{{ t('folder_retention', 'Rule') }}
											</th>
											<th scope="col">
												{{ t('folder_retention', 'Reference date') }}
											</th>
											<th scope="col">
												{{ t('folder_retention', 'Deletion from') }}
											</th>
											<th scope="col" class="so-col-num">
												{{ t('folder_retention', 'Size') }}
											</th>
										</tr>
									</thead>
									<tbody>
										<tr v-for="item in f.items" :key="item.fileId">
											<td class="fr-path">
												{{ baseName(item.path) }}
											</td>
											<td>
												{{ item.ruleLabel }}
												<div class="fr-muted fr-small">
													{{ t('folder_retention', 'from {source}', { source: item.ruleSource }) }}
												</div>
											</td>
											<td>
												<span class="so-num">{{ formatDate(item.referenceDate) }}</span>
												<div class="fr-muted fr-small">
													{{ sourceLabel(item.referenceSource) }}
												</div>
											</td>
											<td>
												<span v-if="item.overdue" class="so-chip so-chip--warn">{{ t('folder_retention', 'due') }}</span>
												<span v-else class="so-num">{{ formatDate(item.expiresAt) }}</span>
											</td>
											<td class="so-col-num">
												{{ formatSize(item.size) }}
											</td>
										</tr>
									</tbody>
								</table>
							</div>
						</details>
					</div>
				</details>
			</div>
			<p v-else class="fr-muted">
				{{ search.trim() ? t('folder_retention', 'No entries for these filters.') : t('folder_retention', 'Nothing is due in this time span.') }}
			</p>
		</template>
	</div>
</template>

<script setup>
import { computed, onMounted, reactive, ref } from 'vue'
import { mdiChevronRight, mdiFolderOutline, mdiRefresh } from '@mdi/js'
import NcButton from '@nextcloud/vue/components/NcButton'
import NcIconSvgWrapper from '@nextcloud/vue/components/NcIconSvgWrapper'
import NcNoteCard from '@nextcloud/vue/components/NcNoteCard'
import StatusChip from './StatusChip.vue'
import { fetchPreview, state } from '../store.js'
import { accountIdLabel, baseName, formatDate, formatDay, formatSize, groupUpcoming, sourceLabel } from '../format.js'
import { n, t } from '../l10n.js'

const days = ref(30)
const search = ref('')
const loading = ref(false)
const error = ref(null)
const result = ref(null)
/** expanded state per day and per day + folder; unset = default (first day, single folder) */
const open = reactive({})
/** Discard responses from before a newer request */
let generation = 0

const filesLabel = (count) => n('folder_retention', '%n file', '%n files', count)

const items = computed(() => {
	const q = search.value.trim().toLowerCase()
	const all = result.value?.items ?? []
	return q ? all.filter(i => i.path.toLowerCase().includes(q) || (i.displayPath ?? '').toLowerCase().includes(q)) : all
})
const groups = computed(() => groupUpcoming(items.value))

const summary = computed(() => {
	const total = result.value?.total ?? 0
	const size = (result.value?.items ?? []).reduce((sum, i) => sum + i.size, 0)
	const text = days.value === 0
		? n('folder_retention', '%n file is already due.', '%n files are already due.', total)
		: n('folder_retention', '%n file becomes due in the next {days} days (including those already due).', '%n files become due in the next {days} days (including those already due).', total, { days: days.value })
	return total > 0 && !result.value.truncated ? `${text} ${formatSize(size)}` : text
})

async function load() {
	const gen = ++generation
	loading.value = true
	error.value = null
	try {
		const data = await fetchPreview('all', days.value)
		if (gen !== generation) return
		result.value = data
		for (const k of Object.keys(open)) delete open[k]
	} catch (e) {
		if (gen === generation) error.value = e?.response?.data?.message ?? t('folder_retention', 'Preview could not be loaded')
	} finally {
		if (gen === generation) loading.value = false
	}
}

onMounted(load)
</script>

<style scoped lang="scss">
.fr-upcoming {
	&__intro {
		margin-bottom: var(--space-3);
		color: var(--muted);
	}

	&__filters {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-2);
		margin: var(--space-2) 0;

		input,
		select {
			margin: 0;
		}
	}

	&__search {
		flex: 1 1 16em;
		max-width: 32em;
	}

	&__summary {
		margin: var(--space-2) 0;
	}

	// days as a register: framed, hairline rows
	&__days {
		border: 1px solid var(--border);
		border-radius: var(--radius-md);
		overflow: hidden;
	}
}

.fr-day + .fr-day {
	border-top: 1px solid var(--border);
}

.fr-day > summary {
	background: var(--surface-warm);
}

.fr-day[open] > summary {
	border-bottom: 1px solid var(--border-soft);
}

.fr-day__body {
	padding: 0 var(--space-2) var(--space-2) 28px;
}

.fr-folder + .fr-folder {
	border-top: 1px solid var(--border-soft);
}

.fr-group {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	gap: var(--space-1) var(--space-2);
	min-height: var(--so-row);
	padding: var(--space-1) var(--space-2);
	cursor: pointer;
	list-style: none;

	&::-webkit-details-marker {
		display: none;
	}

	&:hover {
		background: var(--color-background-hover);
	}

	&:focus-visible {
		outline: none;
		box-shadow: inset 0 0 0 2px var(--accent);
	}

	&--day .fr-group__name {
		font-weight: 600;
	}
}

.fr-chevron {
	color: var(--muted);
	transition: transform var(--motion-fast) var(--ease-standard);
}

details[open] > summary .fr-chevron {
	transform: rotate(90deg);
}

.fr-folder__icon {
	color: var(--muted);
}

.fr-chips {
	display: inline-flex;
	flex-wrap: wrap;
	align-items: center;
	gap: var(--space-1) var(--space-2);
}

.fr-files {
	padding: 0 0 var(--space-2) 28px;
	overflow-x: auto;

	// Soothing table (.so-table: rubric head, hairline rows, .so-col-num right-aligned in mono)
	&__table {
		// the fixed columns take 44em; below this the file name column would shrink to nothing (phones)
		min-width: max(640px, 58em);
		table-layout: fixed;
		border: 1px solid var(--border);

		th,
		td {
			padding: var(--space-1) var(--space-2);
			vertical-align: top;
		}

		td {
			height: auto;
			white-space: normal;
		}
	}
}

.fr-col--rule {
	width: 12em;
}

// date and time on one line ("Jun 15, 2026, 5:35 AM")
.fr-col--date {
	width: 14em;
}

.fr-col--due {
	width: 12em;
}

.fr-col--size {
	width: 6em;
}

.fr-path {
	overflow-wrap: anywhere;
}

.fr-muted {
	color: var(--muted);
}

.fr-small {
	font-size: var(--text-xs);
}

/* figures in mono, the column head stays in the rubric font */
th.so-col-num {
	font-family: var(--font-body);
}
</style>
