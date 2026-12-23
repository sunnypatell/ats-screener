<script lang="ts">
	import { onMount, tick } from 'svelte';
	import { firebaseConfigured, getFirebase } from '$lib/firebase';
	import FlipWords from '$components/ui/FlipWords.svelte';
	import SparklesText from '$components/ui/SparklesText.svelte';
	import NumberFlow from '@number-flow/svelte';
	import TextGenerateEffect from '$components/ui/TextGenerateEffect.svelte';
	import MovingBorder from '$components/ui/MovingBorder.svelte';
	import EncryptedText from '$components/ui/EncryptedText.svelte';

	// delays fade-in until hydrated to prevent flash
	let mounted = $state(false);
	// mouse position as % for the radial glow gradient
	let mouseX = $state(50);
	let mouseY = $state(50);

	// live user count from Firestore
	let userCount = $state(0);
	let displayCount = $state(0);
	let isVisible = $state(false);
	let hasAnimated = false;
	let statsEl = $state<HTMLElement | null>(null);

	// observe stats strip for scroll-triggered animation.
	// threshold 0.1: only 10% of the strip needs to be visible to fire,
	// which is reliable on all viewport sizes and avoids the strip being
	// counted as "never visible" on short screens where 50% is off-screen.
	// must be a $effect (not onMount) because bind:this resolves after onMount in svelte 5.
	$effect(() => {
		if (!statsEl) return;
		const observer = new IntersectionObserver(
			(entries) => {
				if (entries[0].isIntersecting) isVisible = true;
			},
			{ threshold: 0.1 }
		);
		observer.observe(statsEl);

		// safety net: if the user deep-linked or fast-scrolled past the strip
		// before the observer fires, trigger the animation after 1500ms anyway
		// (only when a count has already loaded).
		const safetyTimer = setTimeout(() => {
			if (userCount > 0 && !hasAnimated) {
				isVisible = true;
			}
		}, 1500);

		return () => {
			observer.disconnect();
			clearTimeout(safetyTimer);
		};
	});

	// trigger count-up animation when both visible and count is loaded
	$effect(() => {
		if (isVisible && userCount > 0 && !hasAnimated) {
			hasAnimated = true;
			animateCount(userCount);
		}
	});

	function animateCount(target: number) {
		const duration = 2500;
		const start = performance.now();

		function tick(now: number) {
			const elapsed = now - start;
			const progress = Math.min(elapsed / duration, 1);
			// easeOutExpo for smooth deceleration
			const eased = progress === 1 ? 1 : 1 - Math.pow(2, -12 * progress);
			displayCount = Math.floor(eased * target);
			if (progress < 1) requestAnimationFrame(tick);
		}
		requestAnimationFrame(tick);
	}

	onMount(() => {
		mounted = true;

		// fetch live user count. skipped entirely on self-host (firebase not
		// configured): the strip omits the Users Served stat upstream, so
		// pulling the count would just throw and clutter the error reporter.
		// on hosted builds we lazy-import firebase so landing-only visitors
		// don't pull the SDK into the critical bundle.
		if (!firebaseConfigured) return;
		(async () => {
			try {
				const { db } = await getFirebase();
				const { doc, getDoc } = await import('firebase/firestore');
				const snap = await getDoc(doc(db, 'stats', 'public'));
				if (snap.exists()) {
					userCount = snap.data().userCount ?? 0;
				}
			} catch {
				// non-critical; counter falls back to 0
			}
		})();
	});

	// the hero's loops cost main-thread time every frame, so they pause once it is scrolled away
	let heroEl: HTMLElement;
	let onScreen = $state(true);
	onMount(() => {
		const observer = new IntersectionObserver((entries) => {
			onScreen = entries[entries.length - 1].isIntersecting;
		});
		observer.observe(heroEl);
		return () => observer.disconnect();
	});

	// converts pixel coords to percentage of hero bounds for the glow
	function handleMouseMove(e: MouseEvent) {
		const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
		mouseX = ((e.clientX - rect.left) / rect.width) * 100;
		mouseY = ((e.clientY - rect.top) / rect.height) * 100;
	}

	// ATS system names for the FlipWords component (short names only to prevent layout shift)
	const systems = ['Workday', 'Taleo', 'iCIMS', 'Greenhouse', 'Lever', 'SAP SF'];
	const longestSystem = systems.reduce((a, b) => (b.length > a.length ? b : a));
	const descriptionRest =
		'and other enterprise HCMS platforms parse, filter, and score your resume. Powered by documented ATS behavior, not generic algorithms.';

	// randomize mock scores on each page load so they don't look predetermined.
	function randScore(min: number, max: number): number {
		return Math.floor(Math.random() * (max - min + 1)) + min;
	}
	let mockWorkday = $state(89);
	let mockTaleo = $state(71);
	let mockGreenhouse = $state(85);
	onMount(async () => {
		// number-flow mounts on the defaults first, so the digits still roll
		await tick();
		mockWorkday = randScore(82, 96);
		mockTaleo = randScore(62, 78);
		mockGreenhouse = randScore(78, 92);
	});
</script>

<!-- number-flow's server markup can't hydrate, and one mismatch rebuilds the whole page -->
{#snippet mockScore(value: number)}
	{#if mounted}
		<NumberFlow {value} />
	{:else}
		<span class="flow-fallback">{value}</span>
	{/if}
{/snippet}

<!-- svelte-ignore a11y_no_static_element_interactions -->
<section
	class="hero"
	class:mounted
	class:away={!onScreen}
	bind:this={heroEl}
	onmousemove={handleMouseMove}
>
	<!-- animated mesh gradient background orbs -->
	<div class="hero-bg">
		<div class="mesh-orb orb-1"></div>
		<div class="mesh-orb orb-2"></div>
		<div class="mesh-orb orb-3"></div>
	</div>

	<!-- mouse-following glow -->
	<div class="hero-glow" style="--mx: {mouseX}%; --my: {mouseY}%;"></div>

	<!-- grid pattern overlay for depth -->
	<div class="grid-overlay"></div>

	<!-- floating particles (reduced for performance) -->
	<div class="particles" aria-hidden="true">
		{#each [0, 1, 2] as i (i)}
			<div class="particle" style="--i: {i}"></div>
		{/each}
	</div>

	<div class="hero-content">
		<!-- trust badge -->
		<div class="badge">
			<span class="badge-dot"></span>
			<span>Free Forever &bull; Open Source &bull; No Limits</span>
		</div>

		<!-- encrypted text reveal tagline (cycles through phrases) -->
		<div class="encrypted-tagline">
			<EncryptedText
				paused={!onScreen}
				phrases={[
					'Crack the screening.',
					'Beat the algorithms.',
					'Know your real score.',
					'Stop guessing. Start scoring.'
				]}
			/>
		</div>

		<!-- main heading with sparkles effect on the gradient text -->
		<h1 class="hero-title">
			Your Resume vs.
			<br />
			<SparklesText>
				<span class="gradient-text animated-gradient">Real ATS Systems</span>
			</SparklesText>
		</h1>

		<!-- description with FlipWords cycling through ATS names -->
		<p class="hero-description">
			<span>
				<TextGenerateEffect text="See how" delay={400} />
				<strong class="flip-system">
					<FlipWords words={systems} interval={2200} paused={!onScreen} />
				</strong>
				<TextGenerateEffect text={descriptionRest} delay={600} />
			</span>
			<!-- the longest name can add a line, so an invisible copy reserves its height -->
			<span class="description-sizer" aria-hidden="true">
				See how <strong>{longestSystem}</strong>
				{descriptionRest}
			</span>
		</p>

		<!-- CTA buttons -->
		<div class="hero-actions">
			<a href="/scanner" class="btn-primary">
				<span class="btn-shimmer"></span>
				<svg
					width="20"
					height="20"
					viewBox="0 0 24 24"
					fill="none"
					stroke="currentColor"
					stroke-width="2"
				>
					<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
					<polyline points="14,2 14,8 20,8" />
					<path d="M12 18v-6" />
					<path d="M9 15l3 3 3-3" />
				</svg>
				Scan Your Resume
			</a>
			<a href="#features" class="btn-secondary-link">
				Learn How It Works
				<svg
					width="16"
					height="16"
					viewBox="0 0 24 24"
					fill="none"
					stroke="currentColor"
					stroke-width="2"
				>
					<path d="M6 9l6 6 6-6" />
				</svg>
			</a>
		</div>

		<!-- floating score preview cards with MovingBorder and NumberTicker -->
		<div class="score-preview">
			<MovingBorder borderRadius="12px" duration={4000}>
				<div class="preview-card-inner">
					<span class="preview-system">Workday</span>
					<span class="preview-score score-high">
						{@render mockScore(mockWorkday)}
					</span>
				</div>
			</MovingBorder>
			<MovingBorder borderRadius="12px" duration={5000}>
				<div class="preview-card-inner">
					<span class="preview-system">Taleo</span>
					<span class="preview-score score-mid">
						{@render mockScore(mockTaleo)}
					</span>
				</div>
			</MovingBorder>
			<MovingBorder borderRadius="12px" duration={3500}>
				<div class="preview-card-inner">
					<span class="preview-system">Greenhouse</span>
					<span class="preview-score score-high">
						{@render mockScore(mockGreenhouse)}
					</span>
				</div>
			</MovingBorder>
		</div>

		<!-- stats strip. on self-host (firebase not configured) the Users
		     Served counter is meaningless (no firestore to read from), so the
		     entire stat + trailing divider are omitted. the rest of the strip
		     is universally true and renders identically across both builds. -->
		<div class="hero-stats" bind:this={statsEl}>
			{#if firebaseConfigured}
				<div class="stat">
					<span class="stat-number">{displayCount.toLocaleString()}</span>
					<span class="stat-label stat-live">
						<span class="live-dot"></span>
						Users Served
					</span>
				</div>
				<div class="stat-divider"></div>
			{/if}
			<div class="stat">
				<span class="stat-number">6</span>
				<span class="stat-label">ATS Platforms</span>
			</div>
			<div class="stat-divider"></div>
			<div class="stat">
				<span class="stat-number">100%</span>
				<span class="stat-label">Free & Open Source</span>
			</div>
			<div class="stat-divider"></div>
			<div class="stat">
				<span class="stat-number">Any</span>
				<span class="stat-label">Industry or Role</span>
			</div>
		</div>
	</div>
</section>

<style>
	.hero {
		position: relative;
		min-height: 100vh;
		display: flex;
		align-items: center;
		justify-content: center;
		padding: 7rem 2rem 5rem;
		overflow: hidden;
	}

	.hero.away :global(*),
	.hero.away :global(*::before),
	.hero.away :global(*::after) {
		animation-play-state: paused;
	}

	/* animated mesh gradient orbs for the background */
	.hero-bg {
		position: absolute;
		inset: 0;
		overflow: hidden;
	}

	.mesh-orb {
		position: absolute;
		border-radius: 50%;
		filter: blur(100px);
		animation: float 20s ease-in-out infinite;
		will-change: transform;
		transform: translateZ(0);
	}

	.orb-1 {
		width: 600px;
		height: 600px;
		background: rgba(6, 182, 212, 0.12);
		top: -10%;
		left: -10%;
		animation-delay: 0s;
	}

	.orb-2 {
		width: 500px;
		height: 500px;
		background: rgba(59, 130, 246, 0.1);
		top: 40%;
		right: -15%;
		animation-delay: -7s;
	}

	.orb-3 {
		width: 400px;
		height: 400px;
		background: rgba(139, 92, 246, 0.08);
		bottom: -10%;
		left: 30%;
		animation-delay: -14s;
	}

	@keyframes float {
		0%,
		100% {
			transform: translate(0, 0) scale(1);
		}
		25% {
			transform: translate(30px, -40px) scale(1.05);
		}
		50% {
			transform: translate(-20px, 20px) scale(0.95);
		}
		75% {
			transform: translate(15px, 30px) scale(1.02);
		}
	}

	/* floating particles for ambient depth */
	.particles {
		position: absolute;
		inset: 0;
		pointer-events: none;
	}

	.particle {
		position: absolute;
		width: 3px;
		height: 3px;
		border-radius: 50%;
		background: rgba(6, 182, 212, 0.3);
		animation: particle-float 15s ease-in-out infinite;
		animation-delay: calc(var(--i) * -2.5s);
		left: calc(15% + var(--i) * 12%);
		top: calc(20% + var(--i) * 8%);
	}

	@keyframes particle-float {
		0%,
		100% {
			transform: translateY(0) translateX(0);
			opacity: 0;
		}
		10% {
			opacity: 1;
		}
		50% {
			transform: translateY(-80px) translateX(30px);
			opacity: 0.5;
		}
		90% {
			opacity: 0;
		}
	}

	/* subtle grid pattern for enterprise depth */
	.grid-overlay {
		position: absolute;
		inset: 0;
		background-image:
			linear-gradient(rgba(255, 255, 255, 0.02) 1px, transparent 1px),
			linear-gradient(90deg, rgba(255, 255, 255, 0.02) 1px, transparent 1px);
		background-size: 60px 60px;
		mask-image: radial-gradient(ellipse 80% 60% at 50% 40%, black, transparent);
		pointer-events: none;
	}

	.hero-glow {
		position: absolute;
		inset: 0;
		background: radial-gradient(
			800px circle at var(--mx, 50%) var(--my, 50%),
			rgba(6, 182, 212, 0.06),
			transparent 50%
		);
		transition: background 0.3s ease;
		pointer-events: none;
	}

	.hero-content {
		position: relative;
		max-width: 1100px;
		text-align: center;
		opacity: 0;
		transform: translateY(40px);
		transition:
			opacity 1s cubic-bezier(0.16, 1, 0.3, 1),
			transform 1s cubic-bezier(0.16, 1, 0.3, 1);
	}

	.mounted .hero-content {
		opacity: 1;
		transform: translateY(0);
	}

	.badge {
		display: inline-flex;
		align-items: center;
		gap: 0.6rem;
		padding: 0.5rem 1.25rem;
		background: var(--glass-bg);
		border: 1px solid var(--glass-border);
		border-radius: var(--radius-full);
		font-size: 0.85rem;
		color: var(--text-secondary);
		margin-bottom: 2.5rem;
		backdrop-filter: blur(12px);
		letter-spacing: 0.02em;
	}

	.badge-dot {
		width: 7px;
		height: 7px;
		border-radius: 50%;
		background: var(--accent-green);
		box-shadow: 0 0 8px rgba(16, 185, 129, 0.6);
		animation: pulse 2s ease-in-out infinite;
	}

	@keyframes pulse {
		0%,
		100% {
			opacity: 1;
			box-shadow: 0 0 8px rgba(16, 185, 129, 0.6);
		}
		50% {
			opacity: 0.7;
			box-shadow: 0 0 16px rgba(16, 185, 129, 0.3);
		}
	}

	.encrypted-tagline {
		font-size: clamp(0.85rem, 1.5vw, 1rem);
		color: var(--accent-cyan);
		text-transform: uppercase;
		letter-spacing: 0.15em;
		font-weight: 600;
		margin-bottom: 1rem;
		opacity: 0.9;
	}

	.hero-title {
		font-size: clamp(2.75rem, 8vw, 5.5rem);
		font-weight: 800;
		line-height: 1.05;
		margin-bottom: 1.75rem;
		letter-spacing: -0.035em;
		color: var(--text-primary);
	}

	.gradient-text {
		background: var(--gradient-primary);
		-webkit-background-clip: text;
		-webkit-text-fill-color: transparent;
		background-clip: text;
	}

	.animated-gradient {
		background-size: 200% auto;
		animation: gradient-shift 4s ease infinite;
	}

	@keyframes gradient-shift {
		0% {
			background-position: 0% center;
		}
		50% {
			background-position: 100% center;
		}
		100% {
			background-position: 0% center;
		}
	}

	.hero-description {
		font-size: clamp(1.05rem, 2vw, 1.3rem);
		color: var(--text-secondary);
		/* the longest name needs 774px to stay on two lines */
		max-width: 780px;
		margin: 0 auto 2.5rem;
		line-height: 1.7;
		display: grid;
	}

	.hero-description > span {
		grid-area: 1 / 1;
	}

	.description-sizer {
		visibility: hidden;
	}

	.description-sizer strong {
		font-weight: 700;
	}

	.flip-system {
		color: var(--accent-cyan);
		font-weight: 700;
		display: inline-block;
		text-align: left;
	}

	.hero-actions {
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 1.5rem;
		margin-bottom: 3.5rem;
	}

	.btn-primary {
		position: relative;
		display: inline-flex;
		align-items: center;
		gap: 0.6rem;
		padding: 1rem 2.25rem;
		font-size: 1.05rem;
		font-weight: 600;
		color: var(--color-bg-primary);
		background: var(--gradient-primary);
		border: none;
		border-radius: var(--radius-lg);
		cursor: pointer;
		text-decoration: none;
		overflow: hidden;
		transition:
			transform 0.25s ease,
			box-shadow 0.25s ease;
	}

	.btn-primary:hover {
		transform: translateY(-3px);
		box-shadow:
			0 0 40px rgba(6, 182, 212, 0.35),
			0 0 80px rgba(59, 130, 246, 0.15);
		color: var(--color-bg-primary);
	}

	.btn-shimmer {
		position: absolute;
		inset: 0;
		background: linear-gradient(90deg, transparent, rgba(255, 255, 255, 0.2), transparent);
		animation: shimmer 3s ease-in-out infinite;
	}

	@keyframes shimmer {
		0% {
			transform: translateX(-100%);
		}
		100% {
			transform: translateX(100%);
		}
	}

	.btn-secondary-link {
		display: inline-flex;
		align-items: center;
		gap: 0.4rem;
		padding: 1rem 1.5rem;
		font-size: 1rem;
		font-weight: 500;
		color: var(--text-secondary);
		text-decoration: none;
		border-radius: var(--radius-lg);
		transition: color 0.2s ease;
	}

	.btn-secondary-link:hover {
		color: var(--text-primary);
	}

	/* floating score preview cards with moving border effect */
	.score-preview {
		display: flex;
		justify-content: center;
		gap: 1.5rem;
		margin-bottom: 3rem;
	}

	.preview-card-inner {
		display: flex;
		align-items: center;
		gap: 0.75rem;
		padding: 0.85rem 1.5rem;
		backdrop-filter: blur(16px);
	}

	.preview-system {
		font-size: 0.85rem;
		font-weight: 500;
		color: var(--text-secondary);
	}

	.preview-score {
		font-size: 1.35rem;
		font-weight: 800;
		font-variant-numeric: tabular-nums;
	}

	/* same box as number-flow, so the swap after hydration moves nothing */
	.flow-fallback {
		display: inline-block;
		line-height: 1;
		padding: calc(round(nearest, 0.125em, 1px) * 2) 0;
	}

	.score-high {
		color: #22c55e;
	}

	.score-mid {
		color: #eab308;
	}

	.hero-stats {
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 2.5rem;
		padding: 1.5rem 2.5rem;
		background: var(--glass-bg);
		border: 1px solid var(--glass-border);
		border-radius: var(--radius-xl);
		backdrop-filter: blur(var(--glass-blur));
	}

	.stat {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 0.25rem;
	}

	.stat-number {
		font-size: 1.5rem;
		font-weight: 800;
		background: var(--gradient-primary);
		-webkit-background-clip: text;
		-webkit-text-fill-color: transparent;
		background-clip: text;
	}

	.stat-label {
		font-size: 0.78rem;
		color: var(--text-tertiary);
		text-transform: uppercase;
		letter-spacing: 0.06em;
		font-weight: 500;
	}

	.stat-live {
		display: inline-flex;
		align-items: center;
		gap: 0.35rem;
	}

	.live-dot {
		width: 6px;
		height: 6px;
		border-radius: 50%;
		background: var(--accent-green);
		box-shadow: 0 0 8px rgba(16, 185, 129, 0.6);
		animation: pulse 2s ease-in-out infinite;
		flex-shrink: 0;
	}

	.stat-divider {
		width: 1px;
		height: 2.5rem;
		background: var(--glass-border);
	}

	@media (max-width: 768px) {
		.hero {
			padding: 5rem 1.5rem 3rem;
		}

		.hero-actions {
			flex-direction: column;
			gap: 1rem;
		}

		.score-preview {
			flex-direction: column;
			align-items: center;
			gap: 0.75rem;
		}

		.hero-stats {
			flex-direction: column;
			gap: 1.25rem;
			padding: 1.5rem;
		}

		.stat-divider {
			width: 3rem;
			height: 1px;
		}

		.particles {
			display: none;
		}
	}
</style>
