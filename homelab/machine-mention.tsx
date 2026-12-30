// `@nixbox` on the page: the machines the message box offers in a Homelab chat, from the desk that chat has.
import { idOf } from "@earendil-works/pi-roam/v1";
import { rankLabel } from "@earendil-works/pi-roam/v1/mentions";
import { useThing, useThings } from "@earendil-works/pi-roam/v1/web";
import type { SourceProps } from "@earendil-works/pi-roam/v1/web/mentions";
import { useEffect } from "react";
import { DeskKind, type MachineSubject } from "./contract.ts";

const FLEET = ["fleet"] as const;

/** Reports the machines matching the query; nothing outside the room and its chats. */
export function MachineSource({ query, scope, base, report }: SourceProps<MachineSubject>) {
	const { workspace } = scope;
	const things = useThings(workspace, { kind: DeskKind });
	const desk = things.kind === "ready" ? things.rows.map((row) => idOf(DeskKind, row)).find(Boolean) : undefined;
	const hold = useThing(DeskKind, workspace, base ? desk : undefined, FLEET);
	const machines = hold.kind === "ready" ? hold.held.data.fleet.machines : undefined;
	const loading = base && (things.kind === "loading" || (desk !== undefined && hold.kind === "loading"));
	useEffect(() => {
		const items =
			desk === undefined
				? []
				: (machines ?? []).flatMap(({ name, profile, class: system }) => {
						const score = query.trim() === "" ? 100 : rankLabel(query, name);
						if (score <= 0) return [];
						return [
							{
								key: name,
								subject: { workspace, desk, machine: name },
								label: name,
								hint: profile ?? system,
								score,
							},
						];
					});
		report({ query, items: items.toSorted((a, b) => b.score - a.score).slice(0, 20), done: !loading });
	}, [query, workspace, desk, machines, loading, report]);
	return null;
}
