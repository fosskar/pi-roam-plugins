// Where the machines stand on the map: cells of a floor, a person's own or the usual ones. Pure.

export type Cell = { readonly column: number; readonly row: number };
export type Cells = Readonly<Record<string, Cell>>;

/** A picture's frame, and the way from one plate to the next, in the pictures' units. */
export const FRAME = { width: 200, height: 150 };
const STEP = { x: 147.5, y: 85 };
/** The room above a picture for its name. */
const ABOVE = 34;

/** How many machines stand in a row unless they were moved. */
const COLUMNS = 4;

/** The usual cells on a phone: one and two in turn, so the floor is tall. */
export function tallCells(names: readonly string[]): Cells {
	const cells: Record<string, Cell> = {};
	names.forEach((name, index) => {
		const down = 2 * Math.floor(index / 3) + (index % 3 === 0 ? 0 : 1);
		const across = index % 3 === 0 ? 0 : index % 3 === 1 ? -1 : 1;
		cells[name] = { column: (down + across) / 2, row: (down - across) / 2 };
	});
	return cells;
}

/** Every machine's cell: where it was put, else the first free one. */
export function cellsOf(names: readonly string[], moved: Cells): Cells {
	const cells: Record<string, Cell> = {};
	const taken = new Set<string>();
	const take = (name: string, cell: Cell) => {
		cells[name] = cell;
		taken.add(`${cell.column},${cell.row}`);
	};
	for (const name of names) {
		const cell = Object.hasOwn(moved, name) ? moved[name] : undefined;
		if (cell !== undefined && !taken.has(`${cell.column},${cell.row}`)) take(name, cell);
	}
	let next = 0;
	for (const name of names) {
		if (Object.hasOwn(cells, name)) continue;
		while (taken.has(`${next % COLUMNS},${Math.floor(next / COLUMNS)}`)) next++;
		take(name, { column: next % COLUMNS, row: Math.floor(next / COLUMNS) });
	}
	return cells;
}

/** The floor all `cells` need, and where on it a cell's frame stands. */
export function floorOf(cells: Cells) {
	const all = Object.values(cells);
	const across = all.map(({ column, row }) => column - row);
	const down = all.map(({ column, row }) => column + row);
	const left = Math.min(...across);
	const top = Math.min(...down);
	return {
		width: (Math.max(...across) - left) * STEP.x + FRAME.width,
		height: (Math.max(...down) - top) * STEP.y + FRAME.height + ABOVE,
		at: ({ column, row }: Cell) => ({
			left: (column - row - left) * STEP.x,
			top: (column + row - top) * STEP.y + ABOVE,
		}),
	};
}

/** The cell nearest to `from` moved by `x` and `y` units. */
export function cellBy(from: Cell, x: number, y: number): Cell {
	const across = x / STEP.x;
	const down = y / STEP.y;
	return {
		column: from.column + Math.round((down + across) / 2) || 0,
		row: from.row + Math.round((down - across) / 2) || 0,
	};
}

/** The cells once `name` is put on `to`: a machine standing there takes its place. */
export function put(cells: Cells, name: string, to: Cell): Cells {
	const from = cells[name];
	if (from === undefined) return cells;
	const other = Object.keys(cells).find((each) => cells[each]?.column === to.column && cells[each]?.row === to.row);
	return { ...cells, ...(other === undefined ? {} : { [other]: from }), [name]: to };
}
