// The sharing thing's Settings: whether the public address is on, and Stop for an Admin of Pi.
import { Button, Stack } from "@earendil-works/elanor-react";
import {
	ErrorLine,
	PublicIcon,
	RowList,
	RowNote,
	type ThingSettingsProps,
	useAction,
	useMessages,
	ValueRow,
} from "@earendil-works/pi-roam/v1/web";
import type { SharingKind } from "./contract.ts";
import { messages } from "./messages.ts";

export function SharingSettings({
	held,
	readOnly,
}: ThingSettingsProps<typeof SharingKind, readonly ["status", "origin", "until"]>) {
	const { status, origin, until } = held.data;
	const edit = readOnly ? undefined : held.can.edit;
	const action = useAction(held);
	const { t } = useMessages(messages);
	return (
		<Stack align="stretch" gap="small">
			<RowNote>{t("help")}</RowNote>
			{status === "on" || status === "waiting" ? (
				<RowList>
					<ValueRow
						Icon={PublicIcon}
						label={origin}
						description={status === "on" ? t("on", until) : t("waiting")}
						control={
							edit === undefined ? undefined : (
								<Button
									hierarchy="secondary"
									pending={action.pending}
									onClick={() => void action.run((ctx) => edit.stop({}, ctx))}
								>
									{t("stop")}
								</Button>
							)
						}
					/>
				</RowList>
			) : (
				<RowNote>{t(status)}</RowNote>
			)}
			<ErrorLine text={action.error} />
		</Stack>
	);
}
