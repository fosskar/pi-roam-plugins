// A command that waits for a yes. In a Homelab chat it stands above the message box, so it is never scrolled away; its
// card in the conversation then only shows the command. Elsewhere (Coding, the Inbox) the card has the buttons itself.
import { type RequestId, RequestInbox, type SessionId } from "@earendil-works/pi-roam/v1";
import { type RequestFormProps, useAction, useHeld, useMessages, useRequest } from "@earendil-works/pi-roam/v1/web";
import { createContext, useContext, useEffect, useState } from "react";
import { ChangeRequest } from "./contract.ts";
import styles from "./homelab.module.css";
import { messages } from "./messages.ts";

type Props = RequestFormProps<{ command: string; what: string }, { allow: boolean }>;

/** The request standing above the message box: its card in the conversation leaves the answer to it. */
const Docked = createContext<{ readonly request: RequestId | undefined; readonly here: boolean }>({
	request: undefined,
	here: false,
});
export const DockedProvider = Docked.Provider;

export function ChangeForm({ request, input, mine, canAnswer, pending, failed, answer }: Props) {
	const { t } = useMessages(messages);
	const docked = useContext(Docked);
	// Its command and its buttons stand above the message box.
	if (docked.request === request && !docked.here) return null;
	return (
		<div className={styles.change}>
			<pre>{input.command}</pre>
			{mine == null ? null : <small>{t(mine.allow ? "saidYes" : "saidNo")}</small>}
			{failed ? <p role="alert">{t("answerFailed")}</p> : null}
			{!canAnswer ? null : (
				<div className={styles.changeAnswers}>
					<button data-primary="" disabled={pending} onClick={() => void answer({ allow: true })} type="button">
						{yesTo(input.what) ?? t("runIt")}
					</button>
					<button disabled={pending} onClick={() => void answer({ allow: false })} type="button">
						{t("notNow")}
					</button>
				</div>
			)}
		</div>
	);
}

/** The button's word where what it does has one: "Deploy nixbox" is answered with Deploy. */
const yesTo = (what: string) => /^(?:Deploy|Generate|Reboot|Shut down)\b/.exec(what)?.[0];

/** The question the agent of `session` waits on; `undefined` while there is none. */
export function useWaiting(session: SessionId): RequestId | undefined {
	const inbox = useHeld(RequestInbox, {}, ["revision"]);
	const held = inbox.kind === "ready" ? inbox.held : undefined;
	const revision = held?.data.revision;
	const { overlap } = useAction(held);
	const [waiting, setWaiting] = useState<RequestId>();
	useEffect(() => {
		if (held === undefined || revision === undefined) return;
		let current = true;
		void overlap((ctx) => held.plain.actionablePage({ limit: 50 }, ctx)).then((reply) => {
			if (!current || reply.kind !== "done") return;
			// The oldest first: a second question comes once the first is answered.
			const own = reply.value.rows.filter(
				(row) => row.type === ChangeRequest.name && row.conversation?.session === session,
			);
			setWaiting(own.toSorted((a, b) => a.raisedAt - b.raisedAt)[0]?.request);
		});
		return () => {
			current = false;
		};
	}, [held, revision, overlap, session]);
	return waiting;
}

/** The question above the message box. */
export function Waiting({ request }: { readonly request: RequestId }) {
	const { t } = useMessages(messages);
	const state = useRequest(request);
	const { shown } = state;
	if (shown === undefined || !shown.available || shown.outcome !== null) return null;
	return (
		<section aria-label={t("waitingForYou")} className={styles.waiting}>
			<h3>{shown.description}</h3>
			<DockedProvider value={{ request, here: true }}>{state.renderForm()}</DockedProvider>
		</section>
	);
}
