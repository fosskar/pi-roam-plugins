// Via NetBird, in the sheet that makes an invite link: while it is on, Pi's own Create link makes the link at the
// public address, with the role, uses and validity chosen there. Off again once the sheet has made its link or closed.
// For whoever may turn sharing on; nothing for anyone else.
import { BACKGROUND_CONTEXT, idOf, PI_WORKSPACE, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import {
	ErrorLine,
	PickRow,
	RowList,
	SwitchRow,
	useAction,
	useMessages,
	useThing,
	useThings,
	useWorkspace,
} from "@earendil-works/pi-roam/v1/web";
import type { SharePartProps } from "@earendil-works/pi-roam/v1/web/things";
import { useEffect, useRef, useState } from "react";
import { DAYS, SharingKind } from "./contract.ts";
import { messages } from "./messages.ts";

const INFO = ["info"] as const;
const READ = ["status", "via"] as const;
/** How long sharing stays on unless chosen otherwise. */
const DEFAULT_DAYS = 7;

export function ViaNetbird(_props: SharePartProps) {
	const hold = useWorkspace(PI_WORKSPACE, INFO);
	const pi = hold.kind === "ready" && hold.held.data.info.present ? hold.held.data.info.workspace : undefined;
	return pi === undefined ? null : <InPi pi={pi} />;
}

function InPi({ pi }: { readonly pi: WorkspaceId }) {
	const { t } = useMessages(messages);
	const listed = useThings(pi, { kind: SharingKind });
	const found =
		listed.kind === "ready"
			? listed.rows.map((row) => idOf(SharingKind, row)).find((id) => id !== undefined)
			: undefined;
	// Before the hold below, so its cleanup runs while the thing is still held.
	const off = useRef<() => void>(undefined);
	useEffect(() => () => off.current?.(), []);
	const sharing = useThing(SharingKind, pi, found, READ);
	const edit = sharing.kind === "ready" ? sharing.held.can.edit : undefined;
	const status = sharing.kind === "ready" ? sharing.held.data.status : undefined;
	const via = sharing.kind === "ready" && sharing.held.data.via;
	const action = useAction(edit);
	const [days, setDays] = useState<number>(DEFAULT_DAYS);
	useEffect(() => {
		// A failure is nothing to say: the server turns it off by itself.
		off.current =
			via && edit !== undefined
				? () => void edit.setVia({ on: false, base: "", days }, BACKGROUND_CONTEXT).catch(() => {})
				: undefined;
	}, [via, edit, days]);
	if (edit === undefined || status === undefined || status === "unavailable") return null;
	return (
		<>
			<RowList>
				<SwitchRow
					data={{ "data-netbird-share-via": "" }}
					label={t("via")}
					description={t(action.pending && !via ? "viaStarting" : via ? "viaOn" : "viaOff")}
					checked={via}
					disabled={action.pending}
					onChange={(on) => void action.run((ctx) => edit.setVia({ on, base: location.origin, days }, ctx))}
				/>
				<PickRow
					data={{ "data-netbird-share-days": "" }}
					label={t("days")}
					description={t("daysHint")}
					options={DAYS.map((count) => ({ value: String(count), label: t("dayCount", count) }))}
					value={String(days)}
					{...(via || action.pending ? {} : { onPick: (picked: string) => setDays(Number(picked)) })}
				/>
			</RowList>
			<ErrorLine text={action.error} />
		</>
	);
}
