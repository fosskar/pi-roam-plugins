// The map: the machines on a floor, each on its plate, a server with its own parts. The floor moves under a drag or two
// fingers and zooms with the wheel or a pinch. A press selects a machine and says how it stands; a second one opens it;
// a drag puts it elsewhere, and the places are kept on this device.
import {
	AddIcon,
	CloseIcon,
	ContextMenu,
	useMessages,
	useNarrowViewport,
	usePageSlot,
	usePopup,
} from "@earendil-works/pi-roam/v1/web";
import {
	type CSSProperties,
	type ReactNode,
	type PointerEvent as ReactPointerEvent,
	useEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import { ComputerPicture } from "./computer-picture.tsx";
import { consolesOf, deviceOf, GRAFANA, inGrafana, labelOfHost, partOf } from "./config.ts";
import { ConsoleLinks, DeviceLink, useDeviceWord } from "./console-links.tsx";
import type { Hardware, Machine } from "./contract.ts";
import styles from "./homelab.module.css";
import type { MachinesProps } from "./machines-screen.tsx";
import { messages } from "./messages.ts";
import { Meters, SignalDot, useHealthWord, useMachineLine } from "./parts.tsx";
import { type Cell, cellBy, cellsOf, FRAME, floorOf, put, tallCells } from "./places.ts";
import { grouped, type Status, statusOf } from "./status.ts";
import { MapPlaces } from "./web-plugin.ts";

type Camera = { readonly x: number; readonly y: number; readonly zoom: number };
const HOME: Camera = { x: 0, y: 0, zoom: 1 };
const ZOOM = { least: 0.4, most: 3, step: 1.25 };

/** How far the pointer goes before a press is a drag. */
const SLACK = 5;

type Drag = { readonly name: string; readonly x: number; readonly y: number };

export function MachinesMap(props: MachinesProps) {
	const { fleet, alerts, hardware, working, onOpen, onAsk } = props;
	const { t } = useMessages(messages);
	const [moved, setMoved] = usePageSlot(MapPlaces);
	const [camera, setCamera] = useState(HOME);
	const [selected, setSelected] = useState<string>();
	const [drag, setDrag] = useState<Drag>();
	const view = useRef<HTMLDivElement>(null);
	const ground = useRef<HTMLDivElement>(null);
	const machines = useMemo(
		() =>
			grouped(fleet.machines)
				.flatMap((each) => each.machines)
				// A part is drawn on its server's plate.
				.filter(({ name }) => partOf(name) === undefined),
		[fleet.machines],
	);
	const narrow = useNarrowViewport();
	const cells = useMemo(() => {
		const names = machines.map(({ name }) => name);
		return narrow ? tallCells(names) : cellsOf(names, moved);
	}, [machines, moved, narrow]);
	const floor = useMemo(() => floorOf(cells), [cells]);
	const chosen = machines.find(({ name }) => name === selected);
	useWheel(view, setCamera);
	// What a second finger ends: the first one's drag.
	const following = useRef<AbortController>(undefined);
	// A drag ends in a click too, which must not select.
	const dragged = useRef(false);
	usePinch(view, setCamera, following, dragged);
	useEffect(() => () => following.current?.abort(), []);

	/** Follows a pointer from its press until its release; `end` hears whether it went anywhere. */
	const follow = (event: ReactPointerEvent, move: (x: number, y: number) => void, end: (went: boolean) => void) => {
		const { clientX, clientY, pointerId } = event;
		let went = false;
		following.current?.abort();
		const ending = new AbortController();
		following.current = ending;
		const on = { signal: ending.signal };
		const moves = (now: PointerEvent) => {
			if (now.pointerId !== pointerId) return;
			const x = now.clientX - clientX;
			const y = now.clientY - clientY;
			went ||= Math.hypot(x, y) > SLACK;
			if (went) move(x, y);
		};
		const ends = (now: PointerEvent) => {
			if (now.pointerId !== pointerId) return;
			ending.abort();
			end(went && now.type === "pointerup");
		};
		window.addEventListener("pointermove", moves, on);
		window.addEventListener("pointerup", ends, on);
		window.addEventListener("pointercancel", ends, on);
	};

	const dragFloor = (event: ReactPointerEvent) => {
		// A second finger pinches (`usePinch`).
		if (!event.isPrimary || (event.button !== 0 && event.button !== 1)) return;
		let last = { x: 0, y: 0 };
		const onMachine = event.target instanceof Element && event.target.closest("[data-homelab-machine]") !== null;
		follow(
			event,
			(x, y) => {
				const dx = x - last.x;
				const dy = y - last.y;
				last = { x, y };
				dragged.current = true;
				setCamera((now) => ({ ...now, x: now.x + dx, y: now.y + dy }));
			},
			(went) => {
				// The click this ends in comes first.
				setTimeout(() => {
					dragged.current = false;
				});
				if (!went && !onMachine) setSelected(undefined);
			},
		);
	};

	const dragMachine = (event: ReactPointerEvent, name: string, from: Cell) => {
		// A finger on a machine moves the floor: the map fills a phone, and a tap should never misplace one.
		if (event.button !== 0 || event.pointerType === "touch") {
			dragged.current = false;
			return;
		}
		event.stopPropagation();
		dragged.current = false;
		const measured = ground.current?.getBoundingClientRect().width ?? 0;
		const scale = measured > 0 && floor.width > 0 ? measured / floor.width : 1;
		let by = { x: 0, y: 0 };
		follow(
			event,
			(x, y) => {
				dragged.current = true;
				by = { x: x / scale, y: y / scale };
				setDrag({ name, ...by });
			},
			(went) => {
				setDrag(undefined);
				if (!went) return;
				const to = cellBy(from, by.x, by.y);
				if (to.column !== from.column || to.row !== from.row) setMoved(put(cells, name, to));
			},
		);
	};
	const press = (name: string) => {
		if (dragged.current) {
			dragged.current = false;
			return;
		}
		if (selected === name) onOpen(name);
		else setSelected(name);
	};

	return (
		// biome-ignore lint/a11y/noStaticElementInteractions: the floor's drag has buttons beside it, and Escape is a shortcut.
		<div
			className={styles.map}
			onKeyDown={(event) => {
				if (event.key !== "Escape" || selected === undefined) return;
				event.stopPropagation();
				setSelected(undefined);
			}}
			onPointerDown={dragFloor}
			ref={view}
		>
			<div
				className={styles.ground}
				data-dragging={drag !== undefined}
				ref={ground}
				style={
					{
						"--label-scale": 1 / Math.max(1, camera.zoom),
						aspectRatio: `${floor.width} / ${floor.height}`,
						inlineSize: `min(${narrow ? "100cqw - 20px" : "100cqw - 48px"}, 1040px, (100cqh - 32px) * ${floor.width / floor.height})`,
						transform: `translate(${camera.x}px, ${camera.y}px) scale(${camera.zoom})`,
					} as CSSProperties
				}
			>
				{machines.map((machine) => {
					const { name } = machine;
					const cell = cells[name];
					if (cell === undefined) return null;
					const at = floor.at(cell);
					const held = drag?.name === name ? drag : undefined;
					const place: CSSProperties = {
						insetInlineStart: `${((at.left + (held?.x ?? 0)) / floor.width) * 100}%`,
						insetBlockStart: `${((at.top + (held?.y ?? 0)) / floor.height) * 100}%`,
						inlineSize: `${(FRAME.width / floor.width) * 100}%`,
						zIndex: held === undefined ? cell.column + cell.row + 100 : 1000,
					};
					return (
						<Tile
							held={held !== undefined}
							key={name}
							machine={machine}
							onAsk={() => onAsk(name)}
							onOpen={() => onOpen(name)}
							onPointerDown={(event) => dragMachine(event, name, cell)}
							onPress={() => press(name)}
							onSelect={() => setSelected(name)}
							place={place}
							selected={selected === name}
							status={statusOf(machine, alerts, t("offline"))}
							working={working.has(name)}
						/>
					);
				})}
			</div>
			{chosen === undefined ? null : (
				<Chosen
					hardware={hardware.find((each) => each.name === chosen.name)}
					machine={chosen}
					onAsk={() => onAsk(chosen.name)}
					onClose={() => setSelected(undefined)}
					onOpen={() => onOpen(chosen.name)}
					status={statusOf(chosen, alerts, t("offline"))}
				/>
			)}
			<div
				className={styles.zoom}
				onPointerDown={(event) => event.stopPropagation()}
				role="toolbar"
				aria-label={t("map")}
			>
				{narrow || Object.keys(moved).length === 0 ? null : (
					<button onClick={() => setMoved({})} type="button">
						{t("resetPlaces")}
					</button>
				)}
				<button
					aria-label={t("zoomOut")}
					onClick={() => setCamera((now) => zoomed(now, 1 / ZOOM.step))}
					type="button"
				>
					−
				</button>
				<button aria-label={t("centre")} onClick={() => setCamera(HOME)} title={t("centre")} type="button">
					{t("percent", Math.round(camera.zoom * 100))}
				</button>
				<button aria-label={t("zoomIn")} onClick={() => setCamera((now) => zoomed(now, ZOOM.step))} type="button">
					<AddIcon />
				</button>
			</div>
		</div>
	);
}

/** `camera` zoomed by `by` around a point, from the view's middle: what is under it stays there. */
function zoomed(camera: Camera, by: number, x = 0, y = 0): Camera {
	const zoom = Math.min(ZOOM.most, Math.max(ZOOM.least, camera.zoom * by));
	const ratio = zoom / camera.zoom;
	return { zoom, x: x - (x - camera.x) * ratio, y: y - (y - camera.y) * ratio };
}

/** Two fingers move the floor; a pinch, or a mouse's wheel, zooms it where the pointer is. */
function useWheel(
	view: { readonly current: HTMLDivElement | null },
	setCamera: (next: (now: Camera) => Camera) => void,
) {
	useEffect(() => {
		const element = view.current;
		if (element === null) return;
		const turned = (event: WheelEvent) => {
			event.preventDefault();
			const { deltaX, deltaY, deltaMode, ctrlKey, metaKey } = event;
			// A mouse's wheel turns in lines, or in whole notches straight up and down.
			const notch = deltaMode !== 0 || (deltaX === 0 && Math.abs(deltaY) >= 100 && Number.isInteger(deltaY));
			if (!(ctrlKey || metaKey || notch))
				return setCamera((now) => ({ ...now, x: now.x - deltaX, y: now.y - deltaY }));
			const box = element.getBoundingClientRect();
			const by = notch ? (deltaY < 0 ? ZOOM.step : 1 / ZOOM.step) : Math.exp(-deltaY / 100);
			setCamera((now) =>
				zoomed(now, by, event.clientX - box.left - box.width / 2, event.clientY - box.top - box.height / 2),
			);
		};
		// React's own wheel listener can't keep the page from zooming.
		element.addEventListener("wheel", turned, { passive: false });
		return () => element.removeEventListener("wheel", turned);
	}, [view, setCamera]);
}

/** Two fingers on a touch screen: they zoom the floor, and move it with their middle. */
function usePinch(
	view: { readonly current: HTMLDivElement | null },
	setCamera: (next: (now: Camera) => Camera) => void,
	following: { readonly current: AbortController | undefined },
	dragged: { current: boolean },
) {
	useEffect(() => {
		const element = view.current;
		if (element === null) return;
		let last: { readonly x: number; readonly y: number; readonly apart: number } | undefined;
		const read = ({ touches: [a, b] }: TouchEvent) => {
			if (a === undefined || b === undefined) return undefined;
			const box = element.getBoundingClientRect();
			return {
				x: (a.clientX + b.clientX) / 2 - box.left - box.width / 2,
				y: (a.clientY + b.clientY) / 2 - box.top - box.height / 2,
				apart: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY),
			};
		};
		const begins = (event: TouchEvent) => {
			last = read(event);
			if (last !== undefined) {
				following.current?.abort();
				dragged.current = false;
			}
		};
		const moves = (event: TouchEvent) => {
			const now = read(event);
			const before = last;
			last = now;
			if (now === undefined || before === undefined || before.apart === 0) return;
			setCamera((camera) => {
				const near = zoomed(camera, now.apart / before.apart, before.x, before.y);
				return { ...near, x: near.x + now.x - before.x, y: near.y + now.y - before.y };
			});
		};
		const ends = (event: TouchEvent) => {
			last = read(event);
		};
		const on = new AbortController();
		const passive = { passive: true, signal: on.signal } as const;
		element.addEventListener("touchstart", begins, passive);
		element.addEventListener("touchmove", moves, passive);
		element.addEventListener("touchend", ends, passive);
		element.addEventListener("touchcancel", ends, passive);
		return () => on.abort();
	}, [view, setCamera, following, dragged]);
}

type TileProps = {
	readonly machine: Machine;
	readonly status: Status;
	readonly place: CSSProperties;
	readonly selected: boolean;
	readonly held: boolean;
	readonly working: boolean;
	readonly onPointerDown: (event: ReactPointerEvent) => void;
	readonly onPress: () => void;
	readonly onSelect: () => void;
	readonly onOpen: () => void;
	readonly onAsk: () => void;
};

function Tile(props: TileProps) {
	const { machine, status, place, selected, held, working, onPointerDown, onPress, onSelect } = props;
	const { t } = useMessages(messages);
	const popup = usePopup();
	return (
		<ContextMenu.Root
			popup={{
				...popup,
				onOpenChange: (open: boolean) => {
					if (open) onSelect();
					popup.onOpenChange(open);
				},
			}}
		>
			<ContextMenu.Trigger
				render={
					<button
						aria-pressed={selected}
						className={styles.tile}
						data-held={held}
						data-homelab-machine={machine.name}
						onClick={onPress}
						onPointerDown={onPointerDown}
						style={place}
						type="button"
					/>
				}
			>
				<ComputerPicture name={machine.name} signal={status.signal} />
				<span className={styles.tileLabel} data-signal={status.signal}>
					{machine.name}
					{working ? (
						<span className={styles.atWork}>{t("agentAtWork")}</span>
					) : status.signal === "needs" ? (
						<span>{status.problems[0]}</span>
					) : (
						<SignalDot signal={status.signal} />
					)}
				</span>
			</ContextMenu.Trigger>
			<ContextMenu.Portal>
				<ContextMenu.Positioner>
					<ContextMenu.Popup>
						<MachineActions {...props} />
					</ContextMenu.Popup>
				</ContextMenu.Positioner>
			</ContextMenu.Portal>
		</ContextMenu.Root>
	);
}

function MachineActions({ machine, onAsk, onOpen }: Pick<TileProps, "machine" | "onAsk" | "onOpen">) {
	const { t } = useMessages(messages);
	const device = deviceOf(machine.name);
	const word = useDeviceWord();
	const measured = (machine.health === "up" || machine.health === "down") && inGrafana(machine.name);
	return (
		<>
			<ContextMenu.Item onClick={onAsk}>{t("askAbout", machine.name)}</ContextMenu.Item>
			<ContextMenu.Item onClick={onOpen}>{t("open")}</ContextMenu.Item>
			{device === undefined ? null : (
				<ContextMenu.Item onClick={() => window.open(device.url, "_blank", "noreferrer")}>
					{word(device)}
				</ContextMenu.Item>
			)}
			{consolesOf(machine.name).map(([name, { kind, url }]) => (
				<ContextMenu.Item key={name} onClick={() => window.open(url, "_blank", "noreferrer")}>
					{t(kind === "bmc" ? "bmcConsole" : "kvmConsole")}
				</ContextMenu.Item>
			))}
			{measured ? (
				<ContextMenu.Item onClick={() => window.open(grafanaOf(machine.name), "_blank", "noreferrer")}>
					{t("openGrafana")}
				</ContextMenu.Item>
			) : null}
			{machine.clan ? (
				<ContextMenu.Item onClick={() => void navigator.clipboard.writeText(`clan ssh ${machine.name}`)}>
					{t("copySsh")}
				</ContextMenu.Item>
			) : null}
		</>
	);
}

/** A machine's dashboard in Grafana. */
export const grafanaOf = (name: string) => `${GRAFANA}/d/machines?var-machine=${encodeURIComponent(labelOfHost(name))}`;

type ChosenProps = {
	readonly hardware: Hardware | undefined;
	readonly machine: Machine;
	readonly status: Status;
	readonly onAsk: () => void;
	readonly onOpen: () => void;
	readonly onClose: () => void;
};

/** The machine selected, in a few words, and what to do with it. */
function Chosen({ machine, hardware, status, onAsk, onOpen, onClose }: ChosenProps): ReactNode {
	const { t } = useMessages(messages);
	const word = useHealthWord();
	const line = useMachineLine();
	return (
		<section aria-label={machine.name} className={styles.chosen} onPointerDown={(event) => event.stopPropagation()}>
			<SignalDot signal={status.signal} />
			<span className={styles.id}>
				<b>{machine.name}</b>
				<span>
					{status.problems[0] ?? word(machine)} · {line(machine)}
				</span>
			</span>
			<Meters hardware={hardware} machine={machine} />
			<DeviceLink name={machine.name} />
			<ConsoleLinks name={machine.name} />
			<button className={styles.button} onClick={onAsk} type="button">
				{t("ask")}
			</button>
			<button className={styles.button} data-primary="" onClick={onOpen} type="button">
				{t("open")}
			</button>
			<button aria-label={t("deselect")} className={styles.quiet} onClick={onClose} type="button">
				<CloseIcon />
			</button>
		</section>
	);
}
