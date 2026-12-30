// A machine drawn: its 3D picture (layers, stacked) or, for a kind without one, a dashed outline; and its icon for a
// row. What runs is lit; what nothing measures, or is down, keeps its lamp and display dark.
import { useSyncExternalStore } from "react";
import styles from "./computer-picture.module.css";
import { DRAWN_AS } from "./config.ts";
import { ICONS, type Layers, PICTURES, PLATE } from "./pictures.ts";
import type { Signal } from "./status.ts";

const kindOf = (name: string) => (Object.hasOwn(DRAWN_AS, name) ? DRAWN_AS[name as keyof typeof DRAWN_AS] : undefined);

export function ComputerIcon({ name }: { readonly name: string }) {
	const icon = ICONS[kindOf(name) ?? "unknown"];
	return <img alt="" className={styles.icon} height={32} src={useDark() ? icon.dark : icon.light} width={32} />;
}

export function ComputerPicture({ name, signal }: { readonly name: string; readonly signal: Signal }) {
	const theme = useDark() ? "dark" : "light";
	const kind = kindOf(name);
	if (kind === undefined) return <Outline />;
	const layers: Layers = PICTURES[kind][theme];
	const lit = signal !== "off";
	const layer = (src: string) => <img alt="" className={styles.layer} src={src} />;
	return (
		<span aria-hidden="true" className={styles.picture} data-signal={signal}>
			{layer(PLATE[theme])}
			{layer(layers.shadow)}
			{layer(layers.mirror)}
			{layer(layers.body)}
			{lit && layers.screen !== undefined ? layer(layers.screen) : null}
			{lit && layers.lamp !== undefined ? (
				<span className={styles.lamp} style={{ maskImage: `url("${layers.lamp}")` }} />
			) : null}
		</span>
	);
}

/** A thing Pi only knows by name: a dashed plate and box. */
function Outline() {
	return (
		<svg aria-hidden="true" className={styles.outline} viewBox="0 0 200 150">
			<polygon points="100,55 192,108 100,146 8,108" />
			<path d="M100 62 L140 84 L140 106 L100 126 L60 106 L60 84 Z M60 84 L100 104 L140 84 M100 104 L100 126" />
		</svg>
	);
}

/** Whether the page is dark: the person's choice (on the document), else the system's. */
function useDark(): boolean {
	return useSyncExternalStore(followScheme, isDark);
}

const DARK = "(prefers-color-scheme: dark)";

function isDark(): boolean {
	const chosen = document.documentElement.dataset.colorScheme;
	return chosen === "dark" || (chosen !== "light" && matchMedia(DARK).matches);
}

function followScheme(changed: () => void): () => void {
	const system = matchMedia(DARK);
	const chosen = new MutationObserver(changed);
	chosen.observe(document.documentElement, { attributeFilter: ["data-color-scheme"] });
	system.addEventListener("change", changed);
	return () => {
		chosen.disconnect();
		system.removeEventListener("change", changed);
	};
}
