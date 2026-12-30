// Homelab's Home tile, title-bar alert badge and app launcher: a Home tile for anyone let in on the fleet, a compact
// alert badge in the title bar while alerts need you, and an app launcher popover on every page.
import { Popover } from "@earendil-works/elanor-react";
import { idOf, PI_WORKSPACE, type ViewId, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { CodingApp } from "@earendil-works/pi-roam/v1/coding";
import { HomeApp } from "@earendil-works/pi-roam/v1/home";
import {
	Apps,
	AppsIcon,
	CheckIcon,
	CodeIcon,
	HomeIcon,
	homePath,
	LanIcon,
	useLinkHref,
	useMessages,
	useMessageText,
	usePageView,
	usePopup,
	useRegistry,
	useThing,
	useThings,
	useWorkspace,
} from "@earendil-works/pi-roam/v1/web";
import { TitleBarItem } from "@earendil-works/pi-roam/v1/web/chrome";
import type { HomeTileProps, PixelGlyph } from "@earendil-works/pi-roam/v1/web/home";
import { TimeAgo } from "@earendil-works/pi-roam/v1/web/sessions";
import { type ComponentType, useLayoutEffect } from "react";
import styles from "./app-switch.module.css";
import { type Alert, FleetKind, HomelabApp } from "./contract.ts";
import { messages } from "./messages.ts";
import { homelabPlugin } from "./plugin.ts";
import { homelabRoute, type Screen } from "./route.ts";
import { needing, shortName } from "./status.ts";

const INFO = ["info"] as const;
const ALERTS = ["alerts"] as const;

/** Homelab's icon on Home's tile: a network node tree on the brand's 5x5 pixel grid, in the logo's colours. */
const HOMELAB_GLYPH: PixelGlyph = {
	columns: 5,
	cells: [
		[0, 1, "coral"],
		[0, 2, "coral"],
		[0, 3, "coral"],
		[1, 2, "yellow"],
		[2, 1, "yellow"],
		[2, 2, "yellow"],
		[2, 3, "yellow"],
		[3, 0, "blue"],
		[3, 1, "blue"],
		[3, 3, "cyan"],
		[3, 4, "cyan"],
		[4, 0, "blue"],
		[4, 1, "blue"],
		[4, 3, "cyan"],
		[4, 4, "cyan"],
	],
};

/** Homelab as a Home tile, offered only to a reader let in on the fleet. */
export function HomelabTile({ onTile }: HomeTileProps) {
	const pi = useWorkspace(PI_WORKSPACE, INFO);
	const ready = pi.kind === "ready";
	useLayoutEffect(() => {
		if (!ready) onTile(null);
	}, [onTile, ready]);
	return ready ? <HomelabTileAt onTile={onTile} pi={pi.held.data.info.workspace} /> : null;
}

function HomelabTileAt({ onTile, pi }: HomeTileProps & { readonly pi: WorkspaceId }) {
	const { t } = useMessages(messages);
	const fleet = useAlerts(pi);
	const shown = fleet.kind === "ready";
	const title = t("app");
	useLayoutEffect(() => {
		onTile(shown ? { title, glyph: HOMELAB_GLYPH, path: homePath([], HomelabApp) } : null);
	}, [onTile, shown, title]);
	return null;
}

export function AppSwitch() {
	const pi = useWorkspace(PI_WORKSPACE, INFO);
	return (
		<TitleBarItem id={homelabPlugin.id("switch")}>
			{pi.kind === "ready" ? (
				<SwitchBar pi={pi.held.data.info.workspace} />
			) : (
				<div className={styles.bar}>
					<AppLauncher showHomelab={false} />
				</div>
			)}
		</TitleBarItem>
	);
}

/** The title bar's alert badge (while alerts need someone) beside the app launcher. */
function SwitchBar({ pi }: { readonly pi: WorkspaceId }) {
	const fleet = useAlerts(pi);
	const alerts = fleet.kind === "ready" ? needing(fleet.held.data.alerts) : [];
	return (
		<div className={styles.bar}>
			{alerts.length > 0 ? <AlertBadge alerts={alerts} /> : null}
			<AppLauncher showHomelab={fleet.kind === "ready"} />
		</div>
	);
}

type LauncherItem = {
	readonly id: ViewId;
	readonly title: string;
	readonly path: string;
	readonly icon: ComponentType;
};

const BUILT_IN_APPS = new Set<ViewId>([HomeApp, CodingApp, HomelabApp]);

export type AppLauncherProps = {
	/** Whether the reader has access to the Homelab fleet. */
	readonly showHomelab?: boolean;
};

/** Compact 40x40 app-launcher button that opens a popover listing Home, Coding, Homelab (when accessible) and other listed apps. */
export function AppLauncher({ showHomelab = false }: AppLauncherProps) {
	const { t } = useMessages(messages);
	const text = useMessageText();
	const href = useLinkHref();
	const popup = usePopup();
	const apps = useRegistry(Apps);
	const page = usePageView();
	const currentApp = page.kind === "app" ? page.app.id : undefined;

	const items: LauncherItem[] = [
		{ id: HomeApp, title: t("home"), path: homePath([], HomeApp), icon: HomeIcon },
		{ id: CodingApp, title: t("coding"), path: homePath([], CodingApp), icon: CodeIcon },
	];
	if (showHomelab) {
		items.push({ id: HomelabApp, title: t("app"), path: homePath([], HomelabApp), icon: LanIcon });
	}
	if (apps !== undefined) {
		for (const { value: app } of apps.byId.values()) {
			if (!app.listed || BUILT_IN_APPS.has(app.id)) continue;
			items.push({ id: app.id, title: text(app.title), path: homePath([], app.id), icon: app.icon });
		}
	}

	const close = () => popup.onOpenChange(false);

	return (
		<Popover.Root {...popup}>
			<Popover.Trigger
				render={
					<button aria-label={t("switchApp")} className={styles.trigger} title={t("switchApp")} type="button" />
				}
			>
				<AppsIcon />
			</Popover.Trigger>
			<Popover.Portal>
				<Popover.Positioner align="end" sideOffset={8}>
					<Popover.Popup aria-label={t("switchApp")}>
						<nav aria-label={t("switchApp")} className={styles.menu}>
							{items.map((item) => {
								const Icon = item.icon;
								const current = currentApp === item.id;
								return (
									<a
										aria-current={current ? "page" : undefined}
										className={styles.item}
										href={href(item.path)}
										key={item.id}
										onClick={close}
									>
										<span aria-hidden className={styles.itemIcon}>
											<Icon />
										</span>
										<span className={styles.itemLabel}>{item.title}</span>
										{current ? (
											<span aria-hidden className={styles.itemCheck}>
												<CheckIcon />
											</span>
										) : null}
									</a>
								);
							})}
						</nav>
					</Popover.Popup>
				</Popover.Positioner>
			</Popover.Portal>
		</Popover.Root>
	);
}

/** The fleet's alerts, for a reader let in on it. */
function useAlerts(pi: WorkspaceId) {
	const list = useThings(pi, { kind: FleetKind });
	const thing = list.kind === "ready" ? list.rows.map((row) => idOf(FleetKind, row)).find(Boolean) : undefined;
	return useThing(FleetKind, pi, thing, ALERTS);
}

const countOf = (count: number) => (count > 9 ? "9+" : count);

/** How many alerts the list names; the rest are behind All alerts. */
const LISTED = 6;

export type AlertBadgeProps = {
	/** The alerts that need someone now. */
	readonly alerts: readonly Alert[];
};

/** Compact alert badge button with LanIcon + red count; a press lists the alerts, each a link to its machine. */
export function AlertBadge({ alerts }: AlertBadgeProps) {
	const { t } = useMessages(messages);
	const href = useLinkHref();
	const popup = usePopup();
	if (alerts.length === 0) return null;
	const to = (screen: Screen) => href(homePath(homelabRoute.format(screen), HomelabApp));
	const close = () => popup.onOpenChange(false);
	return (
		<Popover.Root {...popup}>
			<Popover.Trigger
				render={
					<button
						aria-label={t("showNeeds", alerts.length)}
						className={styles.badge}
						title={t("app")}
						type="button"
					/>
				}
			>
				<LanIcon />
				<span className={styles.count}>{countOf(alerts.length)}</span>
			</Popover.Trigger>
			<Popover.Portal>
				<Popover.Positioner align="end" sideOffset={8}>
					<Popover.Popup aria-label={t("needsYou")}>
						<div className={styles.peek}>
							{alerts.slice(0, LISTED).map((alert) => (
								<a
									href={to(
										alert.machine === "" ? { kind: "alerts" } : { kind: "machine", name: alert.machine },
									)}
									key={alert.id}
									onClick={close}
								>
									<b>{shortName(alert)}</b>
									<small>
										{alert.machine === "" ? null : `${alert.machine} · `}
										<TimeAgo at={alert.startedAt} />
									</small>
								</a>
							))}
							<a className={styles.all} href={to({ kind: "alerts" })} onClick={close}>
								{t("allAlerts")}
							</a>
						</div>
					</Popover.Popup>
				</Popover.Positioner>
			</Popover.Portal>
		</Popover.Root>
	);
}
