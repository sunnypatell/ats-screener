<script lang="ts">
	import '../app.css';
	import { untrack } from 'svelte';
	import Navbar from '$components/ui/Navbar.svelte';
	import { authStore } from '$stores/auth.svelte';
	import { scoresStore } from '$stores/scores.svelte';
	import { resumeStore } from '$stores/resume.svelte';
	import { installErrorReporter } from '$lib/error-reporter';
	import { installWebVitals } from '$lib/web-vitals';

	let { children, data } = $props();

	// bridge the server-resolved auth mode + ldap user into the auth store on the
	// CLIENT only. hydrateFromServer is a no-op during SSR by design: writing
	// per-request user data into a module-level singleton on the server could leak
	// one request's identity into another's html. the $effect re-runs on client
	// navigation; SSR renders from the store's constructor defaults.
	$effect(() => {
		authStore.hydrateFromServer(data);
	});

	// another tab can switch the account too. pre, so it runs before a page loads the next history
	let lastUserId: string | null = null;
	$effect.pre(() => {
		const userId = authStore.ldapSub ?? authStore.user?.uid ?? null;
		if (lastUserId !== null && userId !== lastUserId) {
			untrack(() => {
				scoresStore.reset();
				scoresStore.scanHistory = [];
				resumeStore.reset();
			});
		}
		lastUserId = userId;
	});

	// install the sampled client-side error reporter and the web-vitals
	// collector once per page lifetime. both run in the browser only; ssr
	// is a no-op via the browser guards inside each module.
	$effect(() => {
		installErrorReporter();
		installWebVitals();
	});

	// the service worker is registered by sveltekit itself (kit.serviceWorker.register). doing it
	// again here with a different `type` made the browser reinstall it on every page load
</script>

<svelte:head>
	<title>ATS Screener</title>
	{#if authStore.mode === 'firebase'}
		<!-- dns-prefetch for firebase auth hosts, emitted only when firebase is the
		     active auth mode so a self-host without firebase never resolves these.
		     lighter than preconnect: warms DNS for visitors who end up signing in,
		     without the TLS-handshake cost for those who never do. -->
		<link rel="dns-prefetch" href="//accounts.google.com" />
		<link rel="dns-prefetch" href="//apis.google.com" />
		<link rel="dns-prefetch" href="//securetoken.googleapis.com" />
		<link rel="dns-prefetch" href="//identitytoolkit.googleapis.com" />
		<link rel="dns-prefetch" href="//firestore.googleapis.com" />
	{/if}
</svelte:head>

<!--
	skip link bypasses the navbar for keyboard and screen-reader users.
	visually hidden until focused, slides into view from the top edge.
	target is the wrapper div, not each page's own <main>, so the skip
	works on every route without per-page coordination.
-->
<a class="skip-link" href="#content">Skip to content</a>
<Navbar />
<div id="content" tabindex="-1">
	{@render children()}
</div>

<style>
	.skip-link {
		position: absolute;
		top: 0;
		left: 0;
		padding: 0.75rem 1.25rem;
		background: var(--accent-cyan, #06b6d4);
		color: #0a0a1a;
		font-weight: 600;
		text-decoration: none;
		border-radius: 0 0 8px 0;
		transform: translateY(-200%);
		transition: transform 0.15s ease;
		z-index: 1000;
	}

	.skip-link:focus,
	.skip-link:focus-visible {
		transform: translateY(0);
		outline: 2px solid #0a0a1a;
		outline-offset: -4px;
	}

	/* respect users who asked for less motion: no slide-in animation */
	@media (prefers-reduced-motion: reduce) {
		.skip-link {
			transition: none;
		}
	}

	/*
		the wrapper receives focus only programmatically via the skip link,
		so a default outline around the whole page would be visual noise
		without accessibility benefit. focus moves on to the first
		focusable child as soon as the user tabs.
	*/
	#content {
		outline: none;
	}
</style>
