<template>
	<span class="fr-status so-chip" :class="TONE_CHIP[tone]">{{ label }}</span>
</template>

<script setup>
defineProps({
	/** delete | sim | due | old | skip | error, see CATEGORY_TONE */
	tone: { type: String, required: true },
	label: { type: String, required: true },
})

/*
 * Soothing chip, shape + word: deleted = ■ (done), would delete / due = ▲, error = ✕,
 * skipped = no mark, superseded = dashed frame without a mark (no longer applies).
 */
const TONE_CHIP = {
	delete: 'so-chip--closed',
	sim: 'so-chip--warn',
	due: 'so-chip--warn',
	old: 'so-chip--plain so-chip--inherited fr-status--old',
	skip: 'so-chip--plain',
	error: 'so-chip--danger',
}
</script>

<style scoped>
.fr-status--old {
	color: var(--muted);
}
</style>
