// The map's floor: the usual cells, a machine moved, two swapped, and a new machine among moved ones.
import assert from "node:assert/strict";
import { it } from "node:test";
import { cellBy, cellsOf, floorOf, put, tallCells } from "../places.ts";

const NAMES = ["a", "b", "c", "d", "e"];

it("gives each machine a cell of its own, a new one the first free", () => {
	const cells = cellsOf(NAMES, {});
	assert.deepEqual(cells.e, { column: 0, row: 1 });
	const moved = put(cells, "a", { column: 5, row: 0 });
	assert.deepEqual(cellsOf([...NAMES, "new"], moved).new, { column: 0, row: 0 });
	assert.equal(new Set(Object.values(cellsOf([...NAMES, "new"], moved)).map((cell) => JSON.stringify(cell))).size, 6);
});

it("swaps with the machine standing there", () => {
	const cells = cellsOf(NAMES, {});
	const swapped = put(cells, "a", { column: 1, row: 0 });
	assert.deepEqual([swapped.a, swapped.b], [cells.b, cells.a]);
});

it("finds the cell a drag ends on, and keeps every frame on the floor", () => {
	const from = { column: 1, row: 1 };
	assert.deepEqual(cellBy(from, 147.5, 85), { column: 2, row: 1 });
	assert.deepEqual(cellBy(from, -147.5, 85), { column: 1, row: 2 });
	assert.deepEqual(cellBy(from, 20, 10), from);
	const cells = cellsOf(NAMES, { a: { column: -3, row: 2 } });
	const floor = floorOf(cells);
	for (const cell of Object.values(cells)) {
		const { left, top } = floor.at(cell);
		assert.ok(left >= 0 && top >= 0 && left + 200 <= floor.width && top + 150 <= floor.height);
	}
});

it("stands a phone's machines on a tall floor, each on a cell of its own", () => {
	const names = Array.from({ length: 12 }, (_, index) => String(index));
	const cells = tallCells(names);
	const floor = floorOf(cells);
	assert.ok(floor.height > 1.5 * floor.width);
	assert.equal(new Set(Object.values(cells).map((cell) => JSON.stringify(cell))).size, 12);
	assert.ok(Object.values(cells).every(({ column, row }) => Number.isInteger(column) && Number.isInteger(row)));
});
