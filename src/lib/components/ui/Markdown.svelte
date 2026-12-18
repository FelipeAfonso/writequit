<script module lang="ts">
	import { Marked } from 'marked';
	import DOMPurify from 'dompurify';
	import type { BundledLanguage, Highlighter } from 'shiki';

	type ShikiModule = typeof import('shiki');

	const SANITIZE_CONFIG = {
		ADD_ATTR: ['style'] // shiki uses inline styles for colors
	};

	function escapeHtml(text: string): string {
		return text
			.replace(/&/g, '&amp;')
			.replace(/</g, '&lt;')
			.replace(/>/g, '&gt;');
	}

	function renderPlainCode(text: string): string {
		return `<pre><code>${escapeHtml(text)}</code></pre>`;
	}

	function normalizeLang(lang?: string): string {
		if (!lang) return '';
		const token = lang.trim().split(/\s+/)[0]?.toLowerCase() ?? '';
		if (
			!token ||
			token === 'text' ||
			token === 'plaintext' ||
			token === 'txt'
		) {
			return '';
		}
		return token;
	}

	// Cached plain Marked instance for markdown without highlighted code blocks
	const plainMarked = new Marked();
	plainMarked.use({
		renderer: {
			code({ text }) {
				return renderPlainCode(text);
			}
		}
	});

	// Shared Shiki module, highlighter, Marked renderer, and per-language load caches
	let shikiModulePromise: Promise<ShikiModule> | null = null;
	let highlighterPromise: Promise<Highlighter> | null = null;
	let shikiMarked: Marked | null = null;
	// eslint-disable-next-line svelte/prefer-svelte-reactivity -- module-level non-reactive cache
	const loadedLanguagePromises = new Map<string, Promise<boolean>>();

	function getShikiModule(): Promise<ShikiModule> {
		if (!shikiModulePromise) {
			shikiModulePromise = import('shiki').catch((err) => {
				shikiModulePromise = null;
				throw err;
			});
		}
		return shikiModulePromise;
	}

	function getHighlighter(): Promise<Highlighter> {
		if (!highlighterPromise) {
			highlighterPromise = getShikiModule()
				.then(({ createHighlighter }) =>
					createHighlighter({
						themes: ['tokyo-night'],
						langs: []
					})
				)
				.catch((err) => {
					highlighterPromise = null;
					throw err;
				});
		}
		return highlighterPromise;
	}

	function ensureLanguage(
		highlighter: Highlighter,
		lang: string
	): Promise<boolean> {
		if (highlighter.getLoadedLanguages().includes(lang)) {
			return Promise.resolve(true);
		}

		const existing = loadedLanguagePromises.get(lang);
		if (existing) return existing;

		const promise = getShikiModule()
			.then(async ({ bundledLanguages }) => {
				if (!(lang in bundledLanguages)) {
					return false;
				}
				await highlighter.loadLanguage(lang as BundledLanguage);
				return true;
			})
			.catch(() => {
				loadedLanguagePromises.delete(lang);
				return false;
			});

		loadedLanguagePromises.set(lang, promise);
		return promise;
	}

	function getShikiMarked(highlighter: Highlighter): Marked {
		if (!shikiMarked) {
			shikiMarked = new Marked();
			shikiMarked.use({
				renderer: {
					code({ text, lang }) {
						const normalized = normalizeLang(lang);
						if (
							!normalized ||
							!highlighter.getLoadedLanguages().includes(normalized)
						) {
							return renderPlainCode(text);
						}

						return highlighter.codeToHtml(text, {
							lang: normalized,
							theme: 'tokyo-night'
						});
					}
				}
			});
		}
		return shikiMarked;
	}

	async function renderMarkdown(source: string): Promise<string> {
		// Fast path: skip Shiki completely when there are no fenced code blocks
		if (!source.includes('```') && !source.includes('~~~')) {
			const raw = await plainMarked.parse(source);
			return DOMPurify.sanitize(raw, SANITIZE_CONFIG);
		}

		const tokens = plainMarked.lexer(source);
		// eslint-disable-next-line svelte/prefer-svelte-reactivity -- local non-reactive collection
		const langs = new Set<string>();
		plainMarked.walkTokens(tokens, (token) => {
			if (
				token.type === 'code' &&
				'lang' in token &&
				typeof token.lang === 'string'
			) {
				const normalized = normalizeLang(token.lang);
				if (normalized) langs.add(normalized);
			}
		});

		if (langs.size === 0) {
			const raw = plainMarked.parser(tokens);
			return DOMPurify.sanitize(raw, SANITIZE_CONFIG);
		}

		let highlighter: Highlighter;
		try {
			highlighter = await getHighlighter();
		} catch {
			const raw = plainMarked.parser(tokens);
			return DOMPurify.sanitize(raw, SANITIZE_CONFIG);
		}

		await Promise.all(
			[...langs].map((lang) => ensureLanguage(highlighter, lang))
		);

		const raw = getShikiMarked(highlighter).parser(tokens);
		return DOMPurify.sanitize(raw, SANITIZE_CONFIG);
	}
</script>

<script lang="ts">
	interface Props {
		/** Raw markdown string to render. */
		content: string;
	}

	let { content }: Props = $props();

	let html = $state('');

	$effect(() => {
		let cancelled = false;
		const source = content;
		renderMarkdown(source).then((result) => {
			if (!cancelled) {
				html = result;
			}
		});
		return () => {
			cancelled = true;
		};
	});
</script>

<!-- eslint-disable svelte/no-at-html-tags -- sanitized with DOMPurify -->
<div class="markdown font-mono text-sm leading-relaxed text-fg-dark">
	{@html html}
</div>

<style>
	.markdown :global(h1) {
		font-size: 1.4em;
		font-weight: bold;
		color: var(--color-blue);
		margin: 0.5em 0 0.25em;
	}

	.markdown :global(h2) {
		font-size: 1.2em;
		font-weight: bold;
		color: var(--color-cyan);
		margin: 0.5em 0 0.25em;
	}

	.markdown :global(h3) {
		font-size: 1.1em;
		font-weight: bold;
		color: var(--color-magenta);
		margin: 0.5em 0 0.25em;
	}

	.markdown :global(h4),
	.markdown :global(h5),
	.markdown :global(h6) {
		font-weight: bold;
		color: var(--color-purple);
		margin: 0.5em 0 0.25em;
	}

	.markdown :global(p) {
		margin: 0.4em 0;
	}

	.markdown :global(a) {
		color: var(--color-blue);
		text-decoration: underline;
		text-underline-offset: 2px;
	}

	.markdown :global(a:hover) {
		color: var(--color-cyan);
	}

	.markdown :global(strong) {
		color: var(--color-fg);
		font-weight: bold;
	}

	.markdown :global(em) {
		color: var(--color-fg);
		font-style: italic;
	}

	.markdown :global(del) {
		color: var(--color-fg-muted);
		text-decoration: line-through;
	}

	.markdown :global(code) {
		background-color: var(--color-surface-2);
		border: 1px solid var(--color-border);
		padding: 0.1em 0.35em;
		font-size: 0.9em;
		color: var(--color-green);
	}

	.markdown :global(pre) {
		background-color: var(--color-bg-dark);
		border: 1px solid var(--color-border);
		padding: 0.75em 1em;
		overflow-x: auto;
		margin: 0.5em 0;
	}

	/* shiki generates a pre > code structure */
	.markdown :global(pre code) {
		background: none;
		border: none;
		padding: 0;
		color: var(--color-fg-dark);
		font-size: inherit;
	}

	/* shiki wraps code in .shiki pre — override its bg to match */
	.markdown :global(.shiki) {
		background-color: var(--color-bg-dark) !important;
		border: 1px solid var(--color-border);
		padding: 0.75em 1em;
		overflow-x: auto;
		margin: 0.5em 0;
		font-family: 'Iosevka', ui-monospace, monospace;
		font-size: inherit;
		line-height: 1.6;
	}

	.markdown :global(.shiki code) {
		background: none;
		border: none;
		padding: 0;
		font-size: inherit;
	}

	.markdown :global(blockquote) {
		border-left: 2px solid var(--color-border-highlight);
		padding-left: 0.75em;
		color: var(--color-fg-muted);
		font-style: italic;
		margin: 0.5em 0;
	}

	.markdown :global(ul),
	.markdown :global(ol) {
		padding-left: 1.5em;
		margin: 0.4em 0;
	}

	.markdown :global(ul) {
		list-style-type: disc;
	}

	.markdown :global(ol) {
		list-style-type: decimal;
	}

	.markdown :global(li) {
		margin: 0.15em 0;
	}

	.markdown :global(li::marker) {
		color: var(--color-orange);
	}

	.markdown :global(hr) {
		border: none;
		border-top: 1px solid var(--color-border);
		margin: 0.75em 0;
	}

	.markdown :global(table) {
		border-collapse: collapse;
		width: 100%;
		margin: 0.5em 0;
	}

	.markdown :global(th),
	.markdown :global(td) {
		border: 1px solid var(--color-border);
		padding: 0.3em 0.6em;
		text-align: left;
	}

	.markdown :global(th) {
		background-color: var(--color-surface-2);
		color: var(--color-fg);
		font-weight: bold;
	}

	.markdown :global(img) {
		max-width: 100%;
	}

	/* Remove margin on first/last children for tighter layout */
	.markdown :global(:first-child) {
		margin-top: 0;
	}

	.markdown :global(:last-child) {
		margin-bottom: 0;
	}
</style>
