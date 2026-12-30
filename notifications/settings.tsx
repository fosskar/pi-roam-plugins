// The section in the person's own settings: the switch for this browser, and a test.
import { Button } from "@earendil-works/elanor-react";
import { RowList, SwitchRow, useMessages, usePageSlot } from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import { messages } from "./messages.ts";
import { permission, show } from "./notify.ts";
import { Enabled } from "./watch.tsx";

export function NotificationSettings() {
	const { t } = useMessages(messages);
	const [enabled, setEnabled] = usePageSlot(Enabled);
	const [allowed, setAllowed] = useState(permission);
	const on = enabled && allowed === "granted";
	const change = async (next: boolean) => {
		if (!next) return setEnabled(false);
		// The browser asks only in answer to a press.
		const answer = await Notification.requestPermission();
		setAllowed(answer);
		setEnabled(answer === "granted");
	};
	const usable = allowed !== "unsupported" && allowed !== "denied";
	return (
		<>
			<RowList>
				<SwitchRow
					checked={on}
					description={t(allowed === "unsupported" ? "unsupported" : allowed === "denied" ? "blocked" : "about")}
					label={t("enable")}
					onChange={usable ? (next) => void change(next) : undefined}
				/>
			</RowList>
			{on ? (
				<Button hierarchy="tertiary" onClick={() => show(t("title"), t("testBody"), `test:${Date.now()}`)}>
					{t("test")}
				</Button>
			) : null}
		</>
	);
}
