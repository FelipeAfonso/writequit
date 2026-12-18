<script lang="ts">
	import { onMount } from 'svelte';
	import { goto } from '$app/navigation';
	import { useAuthActions } from '$lib/auth';

	let { data } = $props();

	const { signIn } = useAuthActions();

	const softwareAppSchema = JSON.stringify({
		'@context': 'https://schema.org',
		'@type': 'SoftwareApplication',
		name: 'writequit',
		alternateName: ':wq',
		url: 'https://writequit.dev',
		applicationCategory: 'BusinessApplication',
		operatingSystem: 'Web',
		description:
			'A task manager, time tracker, and invoice generator built for freelance developers. Features vim keybindings, markdown tasks, and a terminal-style interface.',
		offers: {
			'@type': 'Offer',
			price: '0',
			priceCurrency: 'USD',
			description: 'Free during beta',
			availability: 'https://schema.org/InStock'
		},
		featureList: [
			'Vim-native keyboard navigation',
			'Markdown task descriptions',
			'Built-in time tracking',
			'Invoice generation with PDF export',
			'Inline tag system',
			'Project and client reports',
			'Shared password-protected client boards',
			'Live client chat and per-task comments'
		],
		screenshot: [
			'https://writequit.dev/screenshots/01-tasks-board.webp',
			'https://writequit.dev/screenshots/14-board-detail.webp',
			'https://writequit.dev/screenshots/11-reports-invoices.webp'
		],
		author: {
			'@type': 'Organization',
			name: 'writequit',
			url: 'https://writequit.dev'
		},
		datePublished: '2025-01-01',
		softwareVersion: 'beta',
		applicationSubCategory: 'Project Management'
	});

	const websiteSchema = JSON.stringify({
		'@context': 'https://schema.org',
		'@type': 'WebSite',
		name: 'writequit',
		alternateName: ':wq',
		url: 'https://writequit.dev',
		description:
			'Task manager, time tracker, and invoice generator for freelance developers.',
		publisher: {
			'@type': 'Organization',
			name: 'writequit',
			url: 'https://writequit.dev',
			logo: {
				'@type': 'ImageObject',
				url: 'https://writequit.dev/favicon-192x192.png',
				width: 192,
				height: 192
			}
		}
	});

	const faqSchema = JSON.stringify({
		'@context': 'https://schema.org',
		'@type': 'FAQPage',
		mainEntity: [
			{
				'@type': 'Question',
				name: 'What is writequit?',
				acceptedAnswer: {
					'@type': 'Answer',
					text: 'writequit is a task manager, time tracker, and invoice generator designed for freelance developers. It combines vim-style keybindings with a terminal aesthetic so you can manage tasks, log hours, and generate invoices without leaving a keyboard-driven workflow.'
				}
			},
			{
				'@type': 'Question',
				name: 'How does writequit handle time tracking?',
				acceptedAnswer: {
					'@type': 'Answer',
					text: 'Type :track to start a timer and :stop to end it. Sessions are linked to tasks and projects automatically. When it is time to bill, select the sessions you need and generate a PDF invoice directly from your tracked hours.'
				}
			},
			{
				'@type': 'Question',
				name: 'Do I need to know vim to use writequit?',
				acceptedAnswer: {
					'@type': 'Answer',
					text: 'No. writequit borrows familiar vim patterns like j/k navigation and colon commands, but everything also works with a mouse and standard UI interactions. The vim keybindings are a power-user shortcut, not a requirement.'
				}
			},
			{
				'@type': 'Question',
				name: 'Is writequit free?',
				acceptedAnswer: {
					'@type': 'Answer',
					text: 'writequit is free during the beta period. No credit card is required to sign up. Pricing for future plans has not been announced yet.'
				}
			},
			{
				'@type': 'Question',
				name: 'How does invoicing work in writequit?',
				acceptedAnswer: {
					'@type': 'Answer',
					text: 'Select time sessions, set your hourly rate, and run :invoice. writequit generates a PDF invoice that downloads directly to your machine. No third-party payment processors or integrations required.'
				}
			},
			{
				'@type': 'Question',
				name: 'What is the difference between writequit and Jira or Asana?',
				acceptedAnswer: {
					'@type': 'Answer',
					text: 'Jira and Asana are team project management tools built for managers. writequit is built for individual freelance developers who need a single interface for tasks, time tracking, and invoicing. There are no sprints, Gantt charts, or manager dashboards. The only board is a shared client board: a read-only, password-protected view you send to a client, with a live chat panel. You type commands, track time, and generate invoices from one keyboard-driven UI.'
				}
			},
			{
				'@type': 'Question',
				name: 'Can I use writequit on my phone?',
				acceptedAnswer: {
					'@type': 'Answer',
					text: 'writequit is a web application that works in any modern browser, including mobile browsers. The interface is responsive, but the keyboard-driven workflow is designed for desktop use. You can view tasks and track time on mobile, but the full vim keybinding experience works best with a physical keyboard.'
				}
			},
			{
				'@type': 'Question',
				name: 'How do I tag tasks in writequit?',
				acceptedAnswer: {
					'@type': 'Answer',
					text: 'Tags are inline, typed directly into your task text. Use +tagname to add a tag (like +frontend or +urgent) and @clientname to assign a client. There are no dropdowns or separate tag management screens. Tags are parsed automatically and can be used to filter your task list instantly.'
				}
			},
			{
				'@type': 'Question',
				name: 'Can I share my work with clients in writequit?',
				acceptedAnswer: {
					'@type': 'Answer',
					text: 'Yes. writequit lets you create shared client boards: pick the tasks a client should see, protect the board with a password, and send them a single URL. Clients view task status without an account or a paid seat, leave comments on individual tasks, and message you in a live chat panel built into the board. It is a lightweight client portal that lives next to your tasks.'
				}
			}
		]
	});

	const howToSchema = JSON.stringify({
		'@context': 'https://schema.org',
		'@type': 'HowTo',
		name: 'How to track time and generate invoices with writequit',
		description:
			'A step-by-step guide to tracking billable hours and generating PDF invoices using writequit, the terminal-style task manager for freelance developers.',
		step: [
			{
				'@type': 'HowToStep',
				position: 1,
				name: 'Create a task',
				text: 'Open writequit and type your task description in the editor. Add inline tags like +frontend or @clientname to categorize it.'
			},
			{
				'@type': 'HowToStep',
				position: 2,
				name: 'Start tracking time',
				text: 'Run the :track command to start a time session linked to your current task. The timer runs in the background while you work.'
			},
			{
				'@type': 'HowToStep',
				position: 3,
				name: 'Stop the timer',
				text: 'Run :stop when you finish working. The session is saved with start time, end time, and duration.'
			},
			{
				'@type': 'HowToStep',
				position: 4,
				name: 'Generate an invoice',
				text: 'Select the time sessions you want to bill, set your hourly rate, and run :invoice. A PDF invoice downloads to your machine.'
			}
		],
		totalTime: 'PT5M'
	});

	let typedLines = $state<string[]>([]);
	let currentLine = $state(0);
	let currentChar = $state(0);
	let showCursor = $state(true);
	let bootComplete = $state(false);
	let showContent = $state(false);

	const bootSequence = [
		'$ writequit --init',
		'loading modules.......... OK',
		'scanning /dev/productivity.. OK',
		'mounting task-engine v3.1.4. OK',
		'binding :wq to everything.. OK',
		'',
		'  ██╗    ██╗ ██████╗ ',
		'█ ██║    ██║██╔═══██╗',
		'  ██║ █╗ ██║██║   ██║',
		'  ██║███╗██║██║▄▄ ██║',
		'█ ╚███╔███╔╝╚██████╔╝',
		'   ╚══╝╚══╝  ╚══▀▀═╝ ',
		'',
		'  write. quit. ship.',
		'> ready_'
	];

	const BOOT_SEEN_KEY = 'wq:boot-seen';
	const TYPING2_DURATION_MS = 1000;
	const typing2TotalTicks = bootSequence
		.slice(1)
		.reduce((sum, line) => sum + line.length + 1, 0);

	// Phase 1: 1s — type first line (19 ticks @ 53ms)
	// Phase 2: 0.5s — hold with cursor blinking
	// Phase 3: 1s — type remaining lines via requestAnimationFrame
	// Phase 4: 1.5s — hold final state, then fade to content

	let phase = $state<'typing1' | 'pause' | 'typing2' | 'hold' | 'done'>(
		'typing1'
	);

	function markBootSeen() {
		try {
			sessionStorage.setItem(BOOT_SEEN_KEY, '1');
		} catch {
			// Ignore storage errors
		}
	}

	function hasSeenBoot(): boolean {
		try {
			return sessionStorage.getItem(BOOT_SEEN_KEY) === '1';
		} catch {
			return false;
		}
	}

	function skipAnimation() {
		if (phase === 'done') return;
		// Fill all lines instantly
		typedLines = [...bootSequence];
		currentLine = bootSequence.length;
		currentChar = 0;
		bootComplete = true;
		phase = 'done';
		markBootSeen();
		// Transition immediately to final state
		if (data.isLoggedIn) {
			goto('/app');
		} else {
			showContent = true;
		}
	}

	onMount(() => {
		const prefersReducedMotion = window.matchMedia(
			'(prefers-reduced-motion: reduce)'
		).matches;
		if (prefersReducedMotion || hasSeenBoot()) {
			skipAnimation();
		}
	});

	function advanceTick() {
		if (currentLine < bootSequence.length) {
			const line = bootSequence[currentLine];
			if (currentChar < line.length) {
				if (!typedLines[currentLine]) {
					typedLines[currentLine] = '';
				}
				typedLines[currentLine] += line[currentChar];
				currentChar++;
				typedLines = [...typedLines];
			} else {
				currentLine++;
				currentChar = 0;
				typedLines = [...typedLines, ''];
			}
		}
	}

	$effect(() => {
		let timer: ReturnType<typeof setInterval> | undefined;

		if (phase === 'typing1') {
			// Type first line at 53ms per tick
			timer = setInterval(() => {
				advanceTick();
				// After finishing line 0 (currentLine advances to 1)
				if (currentLine >= 1) {
					clearInterval(timer);
					phase = 'pause';
				}
			}, 53);
		} else if (phase === 'pause') {
			// Hold for 500ms
			const t = setTimeout(() => {
				phase = 'typing2';
			}, 500);
			return () => clearTimeout(t);
		} else if (phase === 'typing2') {
			// Type remaining lines over ~1s using requestAnimationFrame
			let rafId = 0;
			let startTime: number | null = null;
			let ticksApplied = 0;
			let lineIdx = 1;
			let charIdx = 0;
			const lines = [bootSequence[0], ''];

			const step = (now: number) => {
				if (startTime === null) startTime = now;
				const elapsed = now - startTime;
				const progress = Math.min(1, elapsed / TYPING2_DURATION_MS);
				const targetTicks = Math.floor(progress * typing2TotalTicks);

				if (targetTicks > ticksApplied) {
					while (ticksApplied < targetTicks && lineIdx < bootSequence.length) {
						const line = bootSequence[lineIdx];
						if (charIdx < line.length) {
							const remainingInLine = line.length - charIdx;
							const take = Math.min(
								remainingInLine,
								targetTicks - ticksApplied
							);
							lines[lineIdx] =
								(lines[lineIdx] ?? '') + line.slice(charIdx, charIdx + take);
							charIdx += take;
							ticksApplied += take;
						} else {
							lineIdx++;
							charIdx = 0;
							if (lineIdx < bootSequence.length) {
								lines.push('');
							}
							ticksApplied++;
						}
					}
					typedLines = [...lines];
					currentLine = lineIdx;
					currentChar = charIdx;
				}

				if (lineIdx >= bootSequence.length) {
					bootComplete = true;
					phase = 'hold';
					return;
				}

				rafId = requestAnimationFrame(step);
			};

			rafId = requestAnimationFrame(step);
			return () => cancelAnimationFrame(rafId);
		} else if (phase === 'hold') {
			// Hold final state for 1.5s, then redirect or show landing
			const t = setTimeout(() => {
				markBootSeen();
				phase = 'done';
				if (data.isLoggedIn) {
					goto('/app');
				} else {
					showContent = true;
				}
			}, 1500);
			return () => clearTimeout(t);
		}

		return () => {
			if (timer) clearInterval(timer);
		};
	});

	$effect(() => {
		if (bootComplete) return;
		const cursorBlink = setInterval(() => {
			showCursor = !showCursor;
		}, 530);

		return () => clearInterval(cursorBlink);
	});
</script>

<svelte:window onkeydown={skipAnimation} onclick={skipAnimation} />

<svelte:head>
	<title>
		writequit | Task Manager, Time Tracker & Invoicing for Freelance Devs
	</title>
	<meta
		name="description"
		content="writequit is a task manager, time tracker, and invoice generator for freelance developers. Vim keybindings, markdown tasks, terminal UI. Track time, bill clients, and share password-protected client boards with live chat."
	/>
	<link rel="canonical" href="https://writequit.dev/" />

	<!-- Open Graph -->
	<meta property="og:type" content="website" />
	<meta property="og:url" content="https://writequit.dev/" />
	<meta property="og:locale" content="en_US" />
	<meta
		property="og:title"
		content="writequit | Tasks, Time Tracking & Invoices for Dev Freelancers"
	/>
	<meta
		property="og:description"
		content="Vim keybindings. Markdown tasks. Terminal aesthetics. Tasks, time tracking, invoices — plus shared client boards with live chat. A tool, not a lifestyle."
	/>
	<meta property="og:site_name" content="writequit" />
	<meta property="og:image" content="https://writequit.dev/ogbanner.webp" />
	<meta property="og:image:width" content="1200" />
	<meta property="og:image:height" content="630" />
	<meta property="og:image:type" content="image/webp" />
	<meta
		property="og:image:alt"
		content="writequit — terminal-style task manager with vim keybindings for freelance developers"
	/>

	<!-- Twitter Card -->
	<meta name="twitter:card" content="summary_large_image" />
	<meta
		name="twitter:title"
		content="writequit | Tasks, Time Tracking & Invoices for Dev Freelancers"
	/>
	<meta
		name="twitter:description"
		content="Vim keybindings. Markdown tasks. Terminal aesthetics. Tasks, time tracking, invoices — plus shared client boards with live chat. A tool, not a lifestyle."
	/>
	<meta name="twitter:image" content="https://writequit.dev/ogbanner.webp" />
	<meta
		name="twitter:image:alt"
		content="writequit — terminal-style task manager with vim keybindings for freelance developers"
	/>

	<!-- Additional SEO -->
	<meta
		name="robots"
		content="index, follow, max-snippet:-1, max-image-preview:large, max-video-preview:-1"
	/>
	<meta
		name="keywords"
		content="freelance task manager, time tracker for developers, developer invoice tool, vim task manager, terminal task manager, freelance time tracking, developer productivity, freelance invoicing software, markdown task manager, keyboard-driven project management, shared client board, client portal for freelancers"
	/>

	<!-- JSON-LD: SoftwareApplication -->
	<!-- eslint-disable-next-line svelte/no-at-html-tags -->
	{@html '<scr' +
		'ipt type="application/ld+json">' +
		softwareAppSchema +
		'</scr' +
		'ipt>'}

	<!-- JSON-LD: WebSite + Organization -->
	<!-- eslint-disable-next-line svelte/no-at-html-tags -->
	{@html '<scr' +
		'ipt type="application/ld+json">' +
		websiteSchema +
		'</scr' +
		'ipt>'}

	<!-- JSON-LD: FAQPage -->
	<!-- eslint-disable-next-line svelte/no-at-html-tags -->
	{@html '<scr' +
		'ipt type="application/ld+json">' +
		faqSchema +
		'</scr' +
		'ipt>'}

	<!-- JSON-LD: HowTo -->
	<!-- eslint-disable-next-line svelte/no-at-html-tags -->
	{@html '<scr' +
		'ipt type="application/ld+json">' +
		howToSchema +
		'</scr' +
		'ipt>'}

	<link rel="preconnect" href="https://fonts.googleapis.com" />
	<link
		rel="preconnect"
		href="https://fonts.gstatic.com"
		crossorigin="anonymous"
	/>
	<link
		href="https://fonts.googleapis.com/css2?family=JetBrains+Mono:ital,wght@0,300;0,400;0,500;0,600;0,700;1,400&display=swap"
		rel="stylesheet"
	/>
</svelte:head>

{#snippet shot(src: string, alt: string, label: string, eager = false)}
	<figure class="terminal-window shot-frame">
		<div class="terminal-inner">
			<div class="flex items-center gap-2 border-b border-border px-3 py-1.5">
				<span class="flex gap-1" aria-hidden="true">
					<span class="size-1.5 rounded-full bg-red/60"></span>
					<span class="size-1.5 rounded-full bg-warning/60"></span>
					<span class="size-1.5 rounded-full bg-green/60"></span>
				</span>
				<span class="font-mono text-[0.5rem] text-fg-muted">{label}</span>
			</div>
			<img
				{src}
				{alt}
				width="2048"
				height="1536"
				loading={eager ? 'eager' : 'lazy'}
				decoding="async"
				fetchpriority={eager ? 'high' : 'auto'}
				class="block h-auto w-full"
			/>
			<div class="shot-overlay" aria-hidden="true"></div>
		</div>
	</figure>
{/snippet}

<div
	class="relative min-h-screen overflow-x-hidden font-[JetBrains_Mono,monospace] text-[#b4befe]"
	style="background: #0a0a0e;"
>
	<!-- Grid background -->
	<div class="grid-bg"></div>
	<div class="grid-spotlight"></div>

	<!-- Scanline overlay -->
	<div class="scanlines"></div>

	<!-- Boot sequence -->
	<div
		class="fixed inset-0 z-50 flex items-center justify-center p-8 transition-opacity duration-600 ease-in-out"
		class:opacity-0={showContent}
		class:pointer-events-none={showContent}
		aria-hidden={showContent}
		style="background: #0a0a0e;"
	>
		<pre
			class="font-[JetBrains_Mono,monospace] text-[0.7rem] leading-relaxed whitespace-pre text-[#6e7a96]"
			style="max-width: 40ch;">{#each typedLines as line, idx (idx)}{line}
			{/each}{#if !bootComplete}<span
					class="cursor text-primary"
					class:blink={showCursor}>█</span>{/if}</pre>
		{#if !bootComplete}
			<span
				class="absolute right-4 bottom-4 z-101 font-[JetBrains_Mono,monospace] text-[0.65rem] text-[#6e7a96]"
			>
				press any key or click to skip
			</span>
		{/if}
	</div>

	<!-- Main content -->
	<div class="pb-20" inert={!showContent} aria-hidden={!showContent}>
		<!-- Header bar -->
		<header
			class="animate-fade-in flex items-center justify-between border-b border-primary/10 px-8 py-4"
			style="animation-delay: 0.1s;"
		>
			<a href="/" class="flex items-center gap-2" aria-label="writequit home">
				<span class="text-base font-bold -tracking-wide text-primary">:wq</span>
			</a>
			<nav aria-label="Primary navigation">
				<div class="flex items-center gap-2 text-[0.55rem]">
					{#if data.isLoggedIn}
						<a
							href="/app"
							class="border border-primary/30 px-2.5 py-1 text-primary transition-all duration-150 hover:border-primary hover:bg-primary/10"
						>
							:login
						</a>
					{:else}
						<button
							onclick={() => signIn()}
							class="cursor-pointer border border-primary/30 px-2.5 py-1 text-primary transition-all duration-150 hover:border-primary hover:bg-primary/10"
						>
							:login
						</button>
					{/if}
				</div>
			</nav>
		</header>

		<main>
			<!-- Hero -->
			<section
				class="animate-fade-in relative mx-auto max-w-208 px-8 pt-20 pb-16"
				style="animation-delay: 0.3s;"
			>
				<div class="hero-glow"></div>
				<div
					class="mb-6 inline-flex items-center gap-2 text-[0.55rem] tracking-[0.2em] text-[#6e7a96] uppercase"
				>
					<span class="label-dot size-1.5 rounded-full bg-green"></span>
					for developers who'd rather ship than organize
				</div>
				<div class="mb-4 flex items-baseline gap-2.5">
					<span class="hero-name-wq font-bold text-primary">:writequit</span>
				</div>
				<h1 class="hero-title mb-6 leading-[1.1] font-bold">
					<span class="block text-[#cdd6f4]">
						manage work, <br />
						not a workspace.
					</span>
					<span class="block text-primary">tasks. time. invoices.</span>
				</h1>
				<p class="mb-8 max-w-152 text-[0.75rem] leading-[1.8] text-[#6e7a96]">
					vim keybindings. markdown tasks. terminal aesthetics. a tool, not a
					lifestyle.
				</p>
				<div class="flex items-center gap-6 max-sm:flex-col max-sm:items-start">
					{#if data.isLoggedIn}
						<a href="/app" class="btn-primary">
							<span class="opacity-60">&gt;</span>
							get started
						</a>
					{:else}
						<button onclick={() => signIn()} class="btn-primary">
							<span class="opacity-60">&gt;</span>
							get started
						</button>
						<span class="text-[0.5rem] text-fg-muted">
							free during beta &middot; no credit card
						</span>
					{/if}
				</div>
			</section>

			<!-- Hero proof shot — eager, above the fold after boot -->
			<section
				class="animate-fade-in mx-auto max-w-4xl px-8 pb-4 max-sm:px-5"
				style="animation-delay: 0.4s;"
			>
				{@render shot(
					'/screenshots/01-tasks-board.webp',
					'writequit main task board: markdown task editor, status filters, colored tag chips, task cards, and a running-timer status bar',
					':wq — tasks',
					true
				)}
			</section>

			<!-- Feature grid -->
			<section
				class="animate-fade-in mx-auto max-w-5xl px-8 py-12 max-sm:px-5"
				style="animation-delay: 0.5s;"
				aria-label="Features"
			>
				<h2
					class="mb-6 text-[0.6rem] tracking-[0.15em] text-[#6e7a96] uppercase"
				>
					everything you need, nothing you don't
				</h2>
				<div
					class="grid grid-cols-[repeat(auto-fit,minmax(16rem,1fr))] gap-px border border-primary/8 bg-primary/8"
				>
					<div class="feature-card">
						<div class="mb-3 text-[0.8rem] font-semibold text-primary">
							[&gt;]
						</div>
						<h3 class="mb-2 text-[0.7rem] font-semibold text-[#cdd6f4]">
							Vim-native workflow
						</h3>
						<p class="feature-desc">
							<code>j/k</code>
							to navigate.
							<code>:</code>
							for commands.
							<code>:wq</code>
							when you're done. nothing new to learn.
						</p>
					</div>
					<div class="feature-card">
						<div class="mb-3 text-[0.8rem] font-semibold text-primary">[~]</div>
						<h3 class="mb-2 text-[0.7rem] font-semibold text-[#cdd6f4]">
							Time tracking
						</h3>
						<p class="feature-desc">
							<code>:track</code>
							to start.
							<code>:stop</code>
							to stop. hours logged, clients billed.
						</p>
					</div>
					<div class="feature-card">
						<div class="mb-3 text-[0.8rem] font-semibold text-primary">[$]</div>
						<h3 class="mb-2 text-[0.7rem] font-semibold text-[#cdd6f4]">
							Invoices &amp; reports
						</h3>
						<p class="feature-desc">
							select sessions, set a rate, <code>:invoice</code>
							&mdash; PDF in your downloads. plus breakdowns by project, tag, or client.
						</p>
					</div>
					<div class="feature-card">
						<div class="mb-3 text-[0.8rem] font-semibold text-primary">[+]</div>
						<h3 class="mb-2 text-[0.7rem] font-semibold text-[#cdd6f4]">
							Tag everything
						</h3>
						<p class="feature-desc">
							inline tags in task text: <code>+frontend</code>
							<code>+urgent</code>
							<code>+client-name</code>
							. filter instantly. no dropdowns.
						</p>
					</div>
					<div class="feature-card">
						<div class="mb-3 text-[0.8rem] font-semibold text-primary">[*]</div>
						<h3 class="mb-2 text-[0.7rem] font-semibold text-[#cdd6f4]">
							Markdown tasks
						</h3>
						<p class="feature-desc">
							full markdown with syntax highlighting. no rich text editors. just
							text that renders.
						</p>
					</div>
					<div class="feature-card">
						<div class="mb-3 text-[0.8rem] font-semibold text-primary">
							[&amp;]
						</div>
						<h3 class="mb-2 text-[0.7rem] font-semibold text-[#cdd6f4]">
							Shared client boards
						</h3>
						<p class="feature-desc">
							share a board by url. password it. clients see task status and a
							<code>live chat</code>
							&mdash; no account, no seat. comment per task.
						</p>
					</div>
				</div>
			</section>

			<!-- Product tour — real screenshots -->
			<section
				class="animate-fade-in mx-auto max-w-5xl px-8 py-12 max-sm:px-5"
				style="animation-delay: 0.7s;"
				aria-label="Product tour"
			>
				<h2
					class="mb-8 text-[0.6rem] tracking-[0.15em] text-[#6e7a96] uppercase"
				>
					see it in action
				</h2>

				<div class="flex flex-col gap-16">
					<!-- Row 1 — live task parsing -->
					<div class="shot-row">
						<div class="shot-copy">
							<h3 class="mb-3 text-[0.7rem] font-semibold text-[#cdd6f4]">
								type a task, it parses itself.
							</h3>
							<p class="feature-desc">
								<code>+tags</code>
								,
								<code>due:friday</code>
								, clients &mdash; highlighted live as you type. no forms, no dropdowns.
								just a line of text.
							</p>
						</div>
						{@render shot(
							'/screenshots/02-task-editor-typing.webp',
							'writequit task editor parsing +tags and due:friday inline as the user types',
							':wq — tasks'
						)}
					</div>

					<!-- Row 2 — time tracking -->
					<div class="shot-row shot-row--reverse">
						<div class="shot-copy">
							<h3 class="mb-3 text-[0.7rem] font-semibold text-[#cdd6f4]">
								time tracks itself.
							</h3>
							<p class="feature-desc">
								<code>:track</code>
								to start,
								<code>:stop</code>
								to stop. every session links back to its task and project. the running
								timer lives in your status bar.
							</p>
						</div>
						{@render shot(
							'/screenshots/08-sessions.webp',
							'writequit time-tracking sessions list with an active running timer and sessions grouped by day',
							':wq — sessions'
						)}
					</div>

					<!-- New feature — shared client boards (your view + client view) -->
					<h3
						class="mt-2 text-[0.6rem] tracking-[0.15em] text-primary uppercase"
					>
						new &middot; shared client boards
					</h3>

					<!-- Row 3 — board detail (freelancer view) -->
					<div class="shot-row">
						<div class="shot-copy">
							<h3 class="mb-3 text-[0.7rem] font-semibold text-[#cdd6f4]">
								share a board with your client.
							</h3>
							<p class="feature-desc">
								one password-protected url. they see the tasks you choose
								&mdash; and a
								<code>live chat</code>
								panel, right next to the work.
							</p>
						</div>
						{@render shot(
							'/screenshots/14-board-detail.webp',
							'writequit shared client board settings: share URL, password, filtered tasks, and a live chat panel with a client',
							':wq — boards'
						)}
					</div>

					<!-- Row 4 — public board (client view) -->
					<div class="shot-row shot-row--reverse">
						<div class="shot-copy">
							<h3 class="mb-3 text-[0.7rem] font-semibold text-[#cdd6f4]">
								what your client sees.
							</h3>
							<p class="feature-desc">
								no account, no app to install. just the board, the status of
								every task, and a chat thread with you. comment per task, reply
								in seconds.
							</p>
						</div>
						{@render shot(
							'/screenshots/20-public-board-unlocked.webp',
							"the client's view of a writequit shared board — task status with a live chat thread, no account required",
							'board — acme corp'
						)}
					</div>

					<!-- Row 5 — invoices -->
					<div class="shot-row">
						<div class="shot-copy">
							<h3 class="mb-3 text-[0.7rem] font-semibold text-[#cdd6f4]">
								invoices from tracked hours.
							</h3>
							<p class="feature-desc">
								pick a date range, pull the sessions, set a rate.
								<code>:invoice</code>
								&rarr; a PDF in your downloads. dark or light, plus a one-click follow-up.
							</p>
						</div>
						{@render shot(
							'/screenshots/11-reports-invoices.webp',
							'writequit reports view listing two draft invoices with dark, light, download, and follow-up actions',
							':wq — reports'
						)}
					</div>

					<!-- Row 6 — command palette -->
					<div class="shot-row shot-row--reverse">
						<div class="shot-copy">
							<h3 class="mb-3 text-[0.7rem] font-semibold text-[#cdd6f4]">
								everything is a command.
							</h3>
							<p class="feature-desc">
								<code>:</code>
								opens the palette.
								<code>tasks</code>
								,
								<code>search</code>
								,
								<code>wq</code>
								,
								<code>q!</code>
								&mdash; the same muscle memory you already have.
							</p>
						</div>
						{@render shot(
							'/screenshots/03-command-palette.webp',
							'writequit vim-style command palette listing :tasks, :tags, :search, :wq, :q and other commands',
							':wq — :'
						)}
					</div>
				</div>
			</section>

			<!-- What is writequit — AEO definition block -->
			<section
				class="animate-fade-in mx-auto max-w-3xl px-8 py-12 max-sm:px-5"
				style="animation-delay: 0.85s;"
			>
				<article>
					<h2
						class="mb-4 text-[0.75rem] font-semibold tracking-wide text-[#cdd6f4]"
					>
						What is writequit?
					</h2>
					<p class="mb-3 text-[0.6rem] leading-[1.9] text-[#6e7a96]">
						<strong class="text-[#8c93a8]">writequit</strong>
						is a task manager, time tracker, and invoice generator built for freelance
						developers. It combines vim-style keybindings with a terminal-inspired
						interface so you can manage projects, log hours, and bill clients without
						context-switching away from how you already work.
					</p>
					<p class="mb-3 text-[0.6rem] leading-[1.9] text-[#6e7a96]">
						Tasks use markdown. Navigation uses
						<code class="faq-code">j/k</code>
						. Commands start with
						<code class="faq-code">:</code>
						, the same muscle memory you use in your editor. Time tracking, tagging,
						and invoicing are all built in, not bolted on.
					</p>

					<h3
						class="mt-6 mb-3 text-[0.65rem] font-semibold tracking-wide text-[#cdd6f4]"
					>
						Who is writequit for?
					</h3>
					<p class="mb-3 text-[0.6rem] leading-[1.9] text-[#6e7a96]">
						writequit is for freelance developers, independent contractors, and
						solo consultants who bill clients by the hour. If you spend your day
						in a terminal or code editor and want task management that matches
						that workflow, writequit replaces the scattered combination of
						Todoist, Toggl, and spreadsheet invoices with one tool.
					</p>

					<h3
						class="mt-6 mb-3 text-[0.65rem] font-semibold tracking-wide text-[#cdd6f4]"
					>
						How does writequit work?
					</h3>
					<p class="text-[0.6rem] leading-[1.9] text-[#6e7a96]">
						You create tasks with inline tags (like
						<code class="faq-code">+frontend</code>
						or
						<code class="faq-code">@acme</code>
						), track time with the
						<code class="faq-code">:track</code>
						and
						<code class="faq-code">:stop</code>
						commands, and generate PDF invoices from your logged hours with
						<code class="faq-code">:invoice</code>
						. Everything is navigable with
						<code class="faq-code">j/k</code>
						keys, filterable by tag or project, and exportable as a PDF report.
					</p>
				</article>
			</section>

			<!-- FAQ — AEO-optimized -->
			<section
				class="animate-fade-in mx-auto max-w-3xl px-8 py-12 max-sm:px-5"
				style="animation-delay: 0.9s;"
			>
				<h2
					class="mb-6 text-[0.75rem] font-semibold tracking-wide text-[#cdd6f4]"
				>
					Frequently asked questions
				</h2>
				<div class="flex flex-col gap-5">
					<div>
						<h3 class="mb-2 text-[0.65rem] font-semibold text-primary">
							How does time tracking work?
						</h3>
						<p class="text-[0.55rem] leading-[1.9] text-[#6e7a96]">
							Type <code class="faq-code">:track</code>
							to start a session and
							<code class="faq-code">:stop</code>
							to end it. Sessions link to tasks and projects automatically. When you
							need to bill, select the sessions and generate a PDF invoice from your
							tracked hours.
						</p>
					</div>
					<div>
						<h3 class="mb-2 text-[0.65rem] font-semibold text-primary">
							Do I need to know vim?
						</h3>
						<p class="text-[0.55rem] leading-[1.9] text-[#6e7a96]">
							No. writequit borrows familiar vim patterns like
							<code class="faq-code">j/k</code>
							navigation and colon commands, but everything works with a mouse too.
							The keybindings are a power-user shortcut, not a requirement.
						</p>
					</div>
					<div>
						<h3 class="mb-2 text-[0.65rem] font-semibold text-primary">
							Is writequit free?
						</h3>
						<p class="text-[0.55rem] leading-[1.9] text-[#6e7a96]">
							writequit is free during the beta. No credit card required. Future
							pricing has not been announced yet.
						</p>
					</div>
					<div>
						<h3 class="mb-2 text-[0.65rem] font-semibold text-primary">
							How does invoicing work?
						</h3>
						<p class="text-[0.55rem] leading-[1.9] text-[#6e7a96]">
							Select time sessions, set your rate, and run
							<code class="faq-code">:invoice</code>
							. A PDF downloads directly to your machine. No third-party payment processors
							or integrations needed.
						</p>
					</div>
					<div>
						<h3 class="mb-2 text-[0.65rem] font-semibold text-primary">
							What makes writequit different from other task managers?
						</h3>
						<p class="text-[0.55rem] leading-[1.9] text-[#6e7a96]">
							Most project tools are built for managers, not makers. writequit
							is built for developers who want to track tasks, log time, and
							send invoices from one keyboard-driven interface. No Kanban
							swimlanes, no Gantt charts, no sprint ceremonies &mdash; the only
							board is the one you share with a client.
						</p>
					</div>
					<div>
						<h3 class="mb-2 text-[0.65rem] font-semibold text-primary">
							How is writequit different from Jira or Asana?
						</h3>
						<p class="text-[0.55rem] leading-[1.9] text-[#6e7a96]">
							Jira and Asana are team project management tools built for
							managers. writequit is built for individual freelance developers
							who need a single interface for tasks, time tracking, and
							invoicing. There are no sprints, Gantt charts, or manager
							dashboards. The one board you'll find is a shared
							<em>client</em>
							board &mdash; a read-only, password-protected view you send to a client,
							with live chat. You type commands, track time, and bill from one keyboard-driven
							UI.
						</p>
					</div>
					<div>
						<h3 class="mb-2 text-[0.65rem] font-semibold text-primary">
							Can I use writequit on mobile?
						</h3>
						<p class="text-[0.55rem] leading-[1.9] text-[#6e7a96]">
							writequit works in any modern browser, including mobile. The
							interface is responsive, but the keyboard-driven workflow is
							designed for desktop use. You can view tasks and track time on
							your phone, but vim keybindings work best with a physical
							keyboard.
						</p>
					</div>
					<div>
						<h3 class="mb-2 text-[0.65rem] font-semibold text-primary">
							How do I tag tasks in writequit?
						</h3>
						<p class="text-[0.55rem] leading-[1.9] text-[#6e7a96]">
							Tags are inline, typed directly into your task text. Use
							<code class="faq-code">+tagname</code>
							to add a tag (like
							<code class="faq-code">+frontend</code>
							or
							<code class="faq-code">+urgent</code>
							) and
							<code class="faq-code">@clientname</code>
							to assign a client. There are no dropdowns or separate tag screens.
							Tags are parsed automatically and can be used to filter your task list.
						</p>
					</div>
					<div>
						<h3 class="mb-2 text-[0.65rem] font-semibold text-primary">
							Can I share my work with clients?
						</h3>
						<p class="text-[0.55rem] leading-[1.9] text-[#6e7a96]">
							Yes. Create a shared board, pick which tasks the client sees, set
							a password, and send one URL. Clients view status, comment on
							tasks, and chat with you live &mdash; no account, no seat. A
							client portal that lives next to your work.
						</p>
					</div>
				</div>
			</section>

			<!-- CTA -->
			<section
				class="animate-fade-in px-8 py-16 max-sm:px-5"
				style="animation-delay: 0.95s;"
			>
				<div class="mx-auto max-w-3xl text-center">
					<p class="mb-6 text-[0.8rem] text-[#6e7a96]">
						<span class="text-primary">&gt;</span>
						spend less time managing. more time building.
					</p>
					{#if data.isLoggedIn}
						<a href="/app" class="btn-primary btn-primary-large">
							<span class="opacity-60">&gt;</span>
							start shipping
						</a>
					{:else}
						<button
							onclick={() => signIn()}
							class="btn-primary btn-primary-large"
						>
							<span class="opacity-60">&gt;</span>
							start shipping
						</button>
						<!-- else content here -->
					{/if}
				</div>
			</section>
		</main>

		<!-- Footer -->
		<footer
			class="border-t border-primary/6 px-8 py-6 text-[0.5rem] text-surface-3"
		>
			<div class="mx-auto flex max-w-3xl flex-col items-center gap-3">
				<div class="flex items-center gap-3">
					<span class="font-semibold text-fg-muted">:wq</span>
					<span class="text-primary/15">&middot;</span>
					<span>write. quit. ship.</span>
					<span class="text-primary/15">&middot;</span>
					<span>a tool, not a lifestyle</span>
				</div>
				<div class="flex items-center gap-3 text-[#4a5068]">
					<span>&copy; {new Date().getFullYear()} writequit</span>
				</div>
			</div>
		</footer>
	</div>
</div>

<style>
	/* --- Keyframe animations (can't be expressed in Tailwind) --- */
	@keyframes fadeIn {
		from {
			opacity: 0;
			transform: translateY(12px);
		}
		to {
			opacity: 1;
			transform: translateY(0);
		}
	}

	@keyframes scanline {
		0% {
			transform: translateY(-100%);
		}
		100% {
			transform: translateY(100vh);
		}
	}

	@keyframes blinkSlow {
		0%,
		100% {
			opacity: 1;
		}
		50% {
			opacity: 0.3;
		}
	}

	/* --- Animation utilities --- */
	.animate-fade-in {
		animation: fadeIn 0.6s ease both;
	}

	/* --- Dot grid background --- */
	.grid-bg {
		position: fixed;
		top: 0;
		left: 0;
		width: 100%;
		height: 100%;
		pointer-events: none;
		z-index: 0;
		background-image: radial-gradient(
			circle,
			rgba(122, 162, 247, 0.3) 1px,
			transparent 1px
		);
		background-size: 32px 32px;
		mask-image: radial-gradient(
			ellipse 80% 60% at 50% 40%,
			black 0%,
			transparent 70%
		);
		-webkit-mask-image: radial-gradient(
			ellipse 80% 60% at 50% 40%,
			black 0%,
			transparent 70%
		);
	}

	/* --- Spotlight that brightens grid dots as it drifts --- */
	.grid-spotlight {
		position: fixed;
		top: 0;
		left: 0;
		width: 100%;
		height: 100%;
		pointer-events: none;
		z-index: 1;
		overflow: hidden;
	}

	.grid-spotlight::after {
		content: '';
		position: absolute;
		width: 60vw;
		height: 60vh;
		top: 10%;
		left: 20%;
		background: radial-gradient(
			ellipse at center,
			rgba(122, 162, 247, 0.07) 0%,
			transparent 70%
		);
		animation: spotlightDrift 14s ease-in-out infinite;
	}

	@keyframes spotlightDrift {
		0% {
			transform: translate(0%, 0%);
			opacity: 0.4;
		}
		25% {
			transform: translate(15%, 5%);
			opacity: 1;
		}
		50% {
			transform: translate(5%, 15%);
			opacity: 0.5;
		}
		75% {
			transform: translate(-10%, 8%);
			opacity: 1;
		}
		100% {
			transform: translate(0%, 0%);
			opacity: 0.4;
		}
	}

	/* --- Hero radial glow --- */
	.hero-glow {
		position: absolute;
		top: -40%;
		left: 50%;
		transform: translateX(-50%);
		width: 120%;
		height: 180%;
		pointer-events: none;
		z-index: -1;
		background: radial-gradient(
			ellipse 50% 40% at 50% 45%,
			rgba(122, 162, 247, 0.06) 0%,
			rgba(122, 162, 247, 0.02) 40%,
			transparent 70%
		);
	}

	/* --- Scanline overlay (complex gradient + pseudo-element) --- */
	.scanlines {
		position: fixed;
		top: 0;
		left: 0;
		width: 100%;
		height: 100%;
		pointer-events: none;
		z-index: 100;
		background: repeating-linear-gradient(
			0deg,
			transparent,
			transparent 2px,
			rgba(0, 0, 0, 0.03) 2px,
			rgba(0, 0, 0, 0.03) 4px
		);
	}

	.scanlines::after {
		content: '';
		position: absolute;
		top: 0;
		left: 0;
		width: 100%;
		height: 33vh;
		background: linear-gradient(
			transparent,
			rgba(100, 140, 255, 0.03) 12%,
			rgba(100, 140, 255, 0.03) 88%,
			transparent
		);
		animation: scanline 8s linear infinite;
	}

	/* --- Hyprland-style terminal window --- */
	.terminal-window {
		padding: 2px;
		border-radius: 10px;
		background: rgba(122, 162, 247, 0.4);
	}

	.terminal-inner {
		position: relative;
		border-radius: 8px;
		background: #0d0d12;
		overflow: hidden;
	}

	/* --- Real-screenshot frame (reuses .terminal-window/.terminal-inner) --- */
	.shot-frame {
		margin: 0;
	}

	/* Subtle glass over real screenshots — vignette only, keeps the UI legible.
	   The global .scanlines overlay already supplies CRT texture page-wide. */
	.shot-overlay {
		position: absolute;
		inset: 0;
		pointer-events: none;
		z-index: 10;
		background: radial-gradient(
			ellipse 75% 70% at 50% 50%,
			transparent 60%,
			rgba(0, 0, 0, 0.18) 100%
		);
	}

	/* --- Alternating product-tour rows (copy ⇄ screenshot) --- */
	.shot-row {
		display: grid;
		grid-template-columns: 0.85fr 1.15fr;
		gap: 2.5rem;
		align-items: center;
	}

	.shot-row--reverse .shot-copy {
		order: 2;
	}

	.shot-copy {
		min-width: 0;
	}

	@media (max-width: 768px) {
		.shot-row {
			grid-template-columns: 1fr;
			gap: 1rem;
		}

		.shot-row--reverse .shot-copy {
			order: 0;
		}
	}

	/* --- Boot cursor toggle (conditional class:blink) --- */
	.cursor {
		opacity: 0;
		transition: opacity 0.05s;
	}

	.cursor.blink {
		opacity: 1;
	}

	/* --- Label dot blink --- */
	.label-dot {
		animation: blinkSlow 2s ease infinite;
	}

	/* --- Hero name + title (clamp font sizes) --- */
	.hero-name-wq {
		font-size: clamp(1.6rem, 4vw, 2.2rem);
		letter-spacing: -0.03em;
	}

	.hero-title {
		font-size: clamp(2rem, 6vw, 3.5rem);
		letter-spacing: -0.03em;
	}

	/* --- Primary button (hover transforms + box-shadow) --- */
	.btn-primary {
		display: inline-flex;
		align-items: center;
		gap: 0.5rem;
		padding: 0.6rem 1.5rem;
		background: var(--color-primary);
		color: #0a0a0e;
		text-decoration: none;
		font-family: 'JetBrains Mono', monospace;
		font-size: 0.65rem;
		font-weight: 600;
		letter-spacing: 0.02em;
		border: none;
		transition: all 0.15s;
		cursor: pointer;
	}

	.btn-primary:hover {
		background: #89b4fa;
		transform: translateY(-1px);
		box-shadow: 0 4px 20px rgba(122, 162, 247, 0.3);
	}

	.btn-primary-large {
		padding: 0.8rem 2rem;
		font-size: 0.75rem;
	}

	/* --- Feature card (hover bg transition) --- */
	.feature-card {
		padding: 1.5rem;
		background: #0a0a0e;
		transition: background 0.2s;
	}

	.feature-card:hover {
		background: #0d0d12;
	}

	/* --- Feature description + code styling --- */
	.feature-desc {
		font-size: 0.55rem;
		line-height: 1.8;
		color: #6e7a96;
		margin: 0;
	}

	.feature-desc code {
		color: var(--color-red);
		background: rgba(247, 118, 142, 0.08);
		padding: 0.05rem 0.2rem;
		font-size: 0.5rem;
	}

	/* --- FAQ inline code --- */
	.faq-code {
		color: var(--color-red);
		background: rgba(247, 118, 142, 0.08);
		padding: 0.05rem 0.25rem;
		font-size: inherit;
	}
</style>
