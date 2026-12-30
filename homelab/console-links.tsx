// The way to a device's own page: from the device, and from the server it is the console of.
import { OpenInNewIcon, useMessages } from "@earendil-works/pi-roam/v1/web";
import { consolesOf, type Device, deviceOf } from "./config.ts";
import styles from "./homelab.module.css";
import { messages } from "./messages.ts";

/** What the link to a device's page says. */
export function useDeviceWord(): (device: Device) => string {
	const { t } = useMessages(messages);
	return ({ kind }) => t(kind === "printer" ? "openPrinter" : "openConsole");
}

/** The link to the page of device `name`; nothing for a machine that has none. */
export function DeviceLink({ name, primary }: { readonly name: string; readonly primary?: boolean }) {
	const word = useDeviceWord();
	const device = deviceOf(name);
	if (device === undefined) return null;
	return (
		<a className={styles.button} data-primary={primary} href={device.url} rel="noreferrer" target="_blank">
			{word(device)}
			<OpenInNewIcon />
		</a>
	);
}

/** The consoles of server `name`, each a link. */
export function ConsoleLinks({ name }: { readonly name: string }) {
	const { t } = useMessages(messages);
	return consolesOf(name).map(([device, { kind, url }]) => (
		<a className={styles.button} href={url} key={device} rel="noreferrer" target="_blank" title={device}>
			{t(kind === "bmc" ? "bmcConsole" : "kvmConsole")}
			<OpenInNewIcon />
		</a>
	));
}
