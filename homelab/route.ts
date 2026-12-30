// The app's piece of the address: the machines (as a map or a list), one machine, the alerts or the updates.
import type { RouteShape } from "@earendil-works/pi-roam/v1/web";

export type Screen =
	| { readonly kind: "machines"; readonly view: "map" | "list" }
	| { readonly kind: "machine"; readonly name: string }
	| { readonly kind: "alerts" }
	| { readonly kind: "updates" };

export const homelabRoute: RouteShape<Screen> = {
	parse: (segments) => {
		const [first, second] = segments;
		if (segments.length === 0) return { value: { kind: "machines", view: "map" }, inner: [] };
		if (first === "~machine" && second !== undefined && segments.length === 2)
			return { value: { kind: "machine", name: second }, inner: [] };
		if (segments.length !== 1) return undefined;
		if (first === "~list") return { value: { kind: "machines", view: "list" }, inner: [] };
		if (first === "~alerts") return { value: { kind: "alerts" }, inner: [] };
		if (first === "~updates") return { value: { kind: "updates" }, inner: [] };
		return undefined;
	},
	format: (screen) => {
		switch (screen.kind) {
			case "machines":
				return screen.view === "map" ? [] : ["~list"];
			case "machine":
				return ["~machine", screen.name];
			case "alerts":
				return ["~alerts"];
			case "updates":
				return ["~updates"];
		}
	},
};
