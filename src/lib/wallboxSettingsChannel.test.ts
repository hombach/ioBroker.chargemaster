import { strict as assert } from "node:assert";
import * as fs from "node:fs";
import * as path from "node:path";
import type * as utils from "@iobroker/adapter-core";
import { ProjectUtils } from "./projectUtils";

interface IRecordedCall {
	method: "setObjectNotExistsAsync" | "extendObject";
	id: string;
	obj: { type: string; common: { name?: string } };
}

/**
 * Minimal adapter stub that records object creations and keeps created objects in memory.
 *
 * @param objects - In-memory object store
 * @param calls - List that receives every object creation call
 * @returns Adapter stub
 */
function createAdapterStub(objects: Map<string, unknown>, calls: IRecordedCall[]): utils.AdapterInstance {
	const stub = {
		namespace: "chargemaster.0",
		log: { silly: () => {}, debug: () => {}, info: () => {}, warn: () => {}, error: () => {} },
		setObjectNotExistsAsync: (id: string, obj: IRecordedCall["obj"]) => {
			calls.push({ method: "setObjectNotExistsAsync", id, obj });
			if (!objects.has(id)) {
				objects.set(id, obj);
			}
			return Promise.resolve({});
		},
		extendObject: (id: string, obj: IRecordedCall["obj"]) => {
			calls.push({ method: "extendObject", id, obj });
			objects.set(id, obj);
			return Promise.resolve({});
		},
		getObjectAsync: (id: string) => Promise.resolve(objects.get(id) ?? null),
		getStateAsync: () => Promise.resolve(null),
		setState: () => Promise.resolve(undefined),
	};
	return stub as unknown as utils.AdapterInstance;
}

describe("main => wallbox settings parent channel", () => {
	const mainSource = fs.readFileSync(path.join(__dirname, "..", "..", "src", "main.ts"), "utf8");

	it("creates Settings.WB_<i> as channel before the wallbox settings states", () => {
		const channelPos = mainSource.indexOf("this.projectUtils.checkAndSetChannel(`Settings.WB_${i}`");
		assert.ok(channelPos > 0, "Settings.WB_<i> channel is not created in main.ts");
		for (const state of ["ChargeNOW", "ChargeManager", "ChargeCurrent"]) {
			const statePos = mainSource.indexOf(`\`Settings.WB_\${i}.${state}\``);
			assert.ok(statePos > 0, `Settings.WB_<i>.${state} not found in main.ts`);
			assert.ok(channelPos < statePos, `Settings.WB_<i> channel must be created before Settings.WB_<i>.${state}`);
		}
	});

	it("creates one channel Settings.WB_<i> per configured wallbox without overwriting existing objects", async () => {
		const objects = new Map<string, unknown>();
		const calls: IRecordedCall[] = [];
		const projectUtils = new ProjectUtils(createAdapterStub(objects, calls));

		// same calls as in the setup loop of onReady()
		for (let i = 0; i < 2; i++) {
			await projectUtils.checkAndSetChannel(`Settings.WB_${i}`, `Settings for wallbox ${i}`);
		}

		assert.deepEqual(
			calls.map(call => [call.method, call.id, call.obj.type, call.obj.common.name]),
			[
				["setObjectNotExistsAsync", "Settings.WB_0", "channel", "Settings for wallbox 0"],
				["setObjectNotExistsAsync", "Settings.WB_1", "channel", "Settings for wallbox 1"],
			],
		);
	});

	it("keeps an existing (e.g. user renamed) Settings.WB_<i> channel unchanged", async () => {
		const existing = { type: "channel", common: { name: "My wallbox" }, native: {} };
		const objects = new Map<string, unknown>([["Settings.WB_0", existing]]);
		const calls: IRecordedCall[] = [];
		const projectUtils = new ProjectUtils(createAdapterStub(objects, calls));

		await projectUtils.checkAndSetChannel(`Settings.WB_0`, `Settings for wallbox 0`);

		assert.equal(calls.length, 1);
		assert.equal(calls[0].method, "setObjectNotExistsAsync");
		assert.equal(objects.get("Settings.WB_0"), existing);
	});
});
