// A group of the sidebar under its title, folded or open as the reader left it on this device.
import { bool } from "@earendil-works/pi-roam/v1";
import { KeyboardArrowDownIcon, plugin, usePageSlot } from "@earendil-works/pi-roam/v1/web";
import { type ReactNode, useId } from "react";
import styles from "./live-rail.module.css";

/** The groups the reader folded or opened, kept on this device. */
export const Folds = plugin("fosskar.live-rail").pageSlot<boolean | null>("fold", {
	initial: null,
	stored: { version: 1, schema: bool() },
});

/** A group under its title, which folds it (`folded`: until the reader opens it); folded, it says how many it holds. */
export function Fold({
	name,
	title,
	count,
	folded = false,
	children,
}: {
	readonly name: string;
	readonly title: string;
	readonly count?: number;
	readonly folded?: boolean;
	readonly children: ReactNode;
}) {
	const [kept, keep] = usePageSlot(Folds, name);
	const open = kept ?? !folded;
	const id = useId();
	return (
		<section aria-labelledby={id} data-live-group={name}>
			<button aria-expanded={open} className={styles.title} id={id} onClick={() => keep(!open)} type="button">
				{title}
				{open || count === undefined ? null : <span>{count}</span>}
				<KeyboardArrowDownIcon />
			</button>
			{open ? children : null}
		</section>
	);
}
