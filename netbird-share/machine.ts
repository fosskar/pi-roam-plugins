// The machine's side, from nixfiles' pi-roam feature: `/etc/pi-roam-share.json` says at which public origin NetBird's
// proxy serves the gate, and on which interface and port the gate listens for it.
import { readFile } from "node:fs/promises";
import { networkInterfaces } from "node:os";

const CONFIG = "/etc/pi-roam-share.json";

export type ShareConfig = {
	/** The public address, a permanent service in NetBird. */
	readonly origin: string;
	readonly port: number;
	readonly interface: string;
};

/** What the plugin needs of the machine; a test brings its own. */
export type Machine = {
	/** `undefined`: this machine has no public address for shares. */
	config(): Promise<ShareConfig | undefined>;
	/** The IPv4 address the gate listens on, `undefined` while NetBird's interface is down. */
	address(config: ShareConfig): string | undefined;
};

export const thisMachine: Machine = {
	config: async () => {
		let text: string;
		try {
			text = await readFile(CONFIG, "utf8");
		} catch (error) {
			if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
			throw error;
		}
		return JSON.parse(text) as ShareConfig;
	},
	address: (config) => networkInterfaces()[config.interface]?.find(({ family }) => family === "IPv4")?.address,
};
