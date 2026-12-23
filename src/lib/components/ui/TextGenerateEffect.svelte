<script lang="ts">
	import { onMount } from 'svelte';

	// the full text to reveal word-by-word
	let {
		text,
		class: className = '',
		delay = 0
	}: { text: string; class?: string; delay?: number } = $props();

	// splits into words, each fades in sequentially
	const words = $derived(text.split(' '));
	let visibleCount = $state(0);
	let started = $state(false);

	onMount(() => {
		let interval: ReturnType<typeof setInterval>;
		const timeout = setTimeout(() => {
			started = true;
			interval = setInterval(() => {
				visibleCount++;
				if (visibleCount >= words.length) clearInterval(interval);
			}, 40);
		}, delay);
		return () => {
			clearTimeout(timeout);
			clearInterval(interval);
		};
	});
</script>

<span class="text-generate {className}">
	{#each words as word, i}
		<!-- eslint-disable-next-line svelte/no-useless-mustaches -- forces a space svelte would otherwise collapse -->
		<span class="word" class:visible={started && i < visibleCount}>{word}{' '}</span>
	{/each}
</span>

<style>
	.text-generate {
		display: inline;
	}

	.word {
		opacity: 0;
		transform: translateY(4px);
		transition:
			opacity 0.25s ease,
			transform 0.25s ease;
		display: inline;
	}

	.word.visible {
		opacity: 1;
		transform: translateY(0);
	}
</style>
