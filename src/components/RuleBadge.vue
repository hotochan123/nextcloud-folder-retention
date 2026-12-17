<template>
	<span class="fr-badge so-chip"
		:class="[`fr-badge--${tone}`, TONE_CHIP[tone], own ? 'fr-badge--own' : 'fr-badge--inherited so-chip--inherited']"
		:title="own ? t('folder_retention', 'Own rule') : t('folder_retention', 'Inherited rule')">
		{{ label }}
		<span class="hidden-visually">{{ own ? t('folder_retention', '(own rule)') : t('folder_retention', '(inherited)') }}</span>
	</span>
</template>

<script setup>
import { computed } from 'vue'
import { isNever, periodLabel } from '../format.js'
import { t } from '../l10n.js'

const props = defineProps({
	/** Result of store.effective() */
	eff: { type: Object, required: true },
})

/*
 * Soothing chip: the shape says what happens, the frame where the rule comes from.
 * Deletion period = ▲ (warning), never delete = ■ (neutral), no deletion = no mark;
 * solid frame = own rule, dashed = inherited.
 */
const TONE_CHIP = { delete: 'so-chip--warn', keep: 'so-chip--closed', off: 'so-chip--plain' }

const own = computed(() => props.eff.isOwn && !props.eff.inactive)
const tone = computed(() => {
	if (props.eff.inactive) {
		return 'off'
	}
	return isNever(props.eff.rule) ? 'keep' : 'delete'
})
const label = computed(() => props.eff.inactive ? t('folder_retention', 'No deletion') : periodLabel(props.eff.rule))
</script>

<style scoped>
/* the tree's rule column lines up */
.fr-badge {
	justify-content: center;
	min-width: 7.5em;
}

.fr-badge--off {
	color: var(--muted);
	font-weight: 400;
}
</style>
