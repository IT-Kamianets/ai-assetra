import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, writeFile, symlink, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createAgent } from '@wawjs/ai-core';
import { scriptedProvider, textStep, toolStep } from '@wawjs/ai-core/testing';
import { assetraTools, parseId, fromFields, packageName } from '../dist/index.js';
import { fakeAssetra, toFields, API } from './fake-assetra.js';

const ctx = (cwd) => ({ sessionId: 's', callId: 'c', signal: new AbortController().signal, cwd });
const tool = (tools, name) => tools.find((t) => t.name === name);
const project = async () => mkdtemp(join(tmpdir(), 'ai-assetra-'));
const setup = (fakeOptions, options) => {
	const fake = fakeAssetra(fakeOptions);
	return { fake, tools: assetraTools({ apiUrl: API, fetch: fake.fetch, ...options }) };
};

test('the entry point exports the package name', async () => {
	const pkg = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
	assert.equal(packageName, pkg.name);
});

test('tools: names, access, and upload only with a sign-in', () => {
	const { tools } = setup();
	assert.deepEqual(tools.map((t) => [t.name, t.access]), [
		['assetra.search', ['read']],
		['assetra.get', ['read']],
		['assetra.download', ['write']],
	]);
	const withToken = setup({}, { idToken: 'admin' }).tools;
	const upload = tool(withToken, 'assetra.upload');
	assert.deepEqual(upload.access, ['publish']);
	assert.equal(upload.summary({ file: 'Assets/bench.glb', title: 'Bench' }), 'Publish Assets/bench.glb to the Assetra library as "Bench"');
	assert.match(tool(withToken, 'assetra.download').summary({ id: 'model:m1' }), /Download Assetra model:m1 into assetra\//);
});

test('ids and Firestore values', () => {
	assert.deepEqual(parseId('model:m1'), { kind: 'model', key: 'm1' });
	assert.deepEqual(parseId('asset:cesium-man'), { kind: 'asset', key: 'cesium-man' });
	assert.deepEqual(parseId('m1'), { kind: 'model', key: 'm1' });
	assert.throws(() => parseId('model:../x'));
	assert.deepEqual(fromFields(toFields({ a: 'x', n: 3, d: 1.5, b: true, l: ['q'], m: { k: null } })), { a: 'x', n: 3, d: 1.5, b: true, l: ['q'], m: { k: null } });
});

test('search: text over the library and the catalog', async () => {
	const { fake, tools } = setup();
	const search = tool(tools, 'assetra.search');
	const out = await search.run({ query: 'bench' }, ctx('.'));
	assert.match(out, /^1 match:/);
	assert.match(out, /model:m1 "Wooden bench" props, 1\.1 MB, collection "Park", low-poly file, image/);

	const all = await search.run({}, ctx('.'));
	assert.match(all, /^5 matches:/);
	assert.match(all, /asset:castle "Stone castle" buildings, 250000 polygons, 40 MB, GLB\/FBX/);
	// The catalog was read page by page with the public key.
	const pages = fake.requests.filter((r) => r.path.endsWith('/documents/assets'));
	assert.ok(pages.some((r) => r.query.pageToken === 'next'));
	assert.ok(pages.every((r) => r.query.key));

	assert.match(await search.run({ query: 'character', source: 'catalog' }, ctx('.')), /^1 match:\nasset:cesium-man/);
	assert.match(await search.run({ limit: 2 }, ctx('.')), /^5 matches, the first 2:/);
});

test('search: collection, tags, size and polygons', async () => {
	const { fake, tools } = setup();
	const search = tool(tools, 'assetra.search');
	const park = await search.run({ collection: 'park', source: 'models' }, ctx('.'));
	assert.match(park, /^1 match:\nmodel:m1/);
	assert.equal(fake.requests.find((r) => r.path === '/api/assetra/model').query.collectionId, 'c1');

	assert.match(await search.run({ collection: 'nope', source: 'models' }, ctx('.')), /No Assetra models match\.\nNote: no library collection "nope"/);
	assert.match(await search.run({ tags: ['low-poly'] }, ctx('.')), /^1 match:\nasset:cesium-man/);
	assert.match(await search.run({ tags: ['characters'], source: 'models' }, ctx('.')), /^1 match:\nmodel:m3/);

	const small = await search.run({ maxSizeMb: 5 }, ctx('.'));
	assert.match(small, /model:m1/);
	assert.match(small, /model:m3/);
	assert.match(small, /asset:cesium-man/);
	assert.doesNotMatch(small, /m2|castle/);

	const low = await search.run({ maxPolygons: 10000 }, ctx('.'));
	assert.match(low, /^1 match:\nasset:cesium-man/);
});

test('search: one source down still answers with the other', async () => {
	const { tools } = setup({ catalogDown: true });
	const out = await tool(tools, 'assetra.search').run({ query: 'lamp' }, ctx('.'));
	assert.match(out, /model:m2/);
	assert.match(out, /Note: the catalog did not answer \(HTTP 503: unavailable\)/);
	const only = await tool(tools, 'assetra.search').run({ source: 'catalog' }, ctx('.'));
	assert.equal(only.isError, true);
});

test('get: a library model and a catalog asset', async () => {
	const { tools } = setup();
	const get = tool(tools, 'assetra.get');
	const model = await get.run({ id: 'model:m1' }, ctx('.'));
	assert.match(model, /^id: model:m1\ntitle: Wooden bench/);
	assert.match(model, /collection: Park \(c1\)/);
	assert.match(model, /model: https:\/\/cdn-it\.webart\.work\/assetka\/1\/bench\.glb/);
	const asset = await get.run({ id: 'asset:cesium-man' }, ctx('.'));
	assert.match(asset, /polygons: 4600/);
	assert.match(asset, /details: bones 19/);
	assert.match(asset, /images: https:\/\/assetra\.itkamianets\.com\/models\/cesium-man-1\.jpg/);
	const missing = await get.run({ id: 'model:zz' }, ctx('.'));
	assert.equal(missing.isError, true);
	assert.match(missing.output, /HTTP 404/);
});

test('download: saves into the project and reports the paths', async () => {
	const cwd = await project();
	try {
		const { tools } = setup();
		const download = tool(tools, 'assetra.download');
		const out = await download.run({ id: 'model:m1', low: true, image: true }, ctx(cwd));
		assert.match(out, /Downloaded "Wooden bench" to:\n- assetra\/bench\.glb \(\d+ B\)\n- assetra\/bench-low\.glb .*\n- assetra\/bench\.png/);
		assert.equal(await readFile(join(cwd, 'assetra', 'bench.glb'), 'utf8'), 'glb:bench.glb');

		const again = await download.run({ id: 'model:m1' }, ctx(cwd));
		assert.match(again, /Nothing downloaded.*\nAlready there, not replaced \(use overwrite\): assetra\/bench\.glb/s);
		assert.match(await download.run({ id: 'model:m1', overwrite: true }, ctx(cwd)), /Downloaded/);

		// A stored file name cannot climb out of the folder.
		const evil = await download.run({ id: 'm3', folder: 'Assets/Models' }, ctx(cwd));
		assert.match(evil, /- Assets\/Models\/evil-name\.glb/);

		const asset = await download.run({ id: 'asset:cesium-man', folder: 'Assets/Models' }, ctx(cwd));
		assert.match(asset, /- Assets\/Models\/cesium-man\.glb/);
	} finally {
		await rm(cwd, { recursive: true, force: true });
	}
});

test('download: never writes outside the project', async () => {
	const root = await project();
	const cwd = join(root, 'game');
	const outside = join(root, 'outside');
	await mkdir(cwd);
	await mkdir(outside);
	try {
		const { fake, tools } = setup();
		const download = tool(tools, 'assetra.download');
		for (const folder of ['../outside', outside, 'a/../../outside']) {
			const out = await download.run({ id: 'model:m1', folder }, ctx(cwd));
			assert.equal(out.isError, true, folder);
			assert.match(out.output, /outside the project folder/);
		}
		await symlink(outside, join(cwd, 'link'), 'junction');
		const linked = await download.run({ id: 'model:m1', folder: 'link/models' }, ctx(cwd));
		assert.equal(linked.isError, true);
		assert.match(linked.output, /through a link/);
		await assert.rejects(stat(join(outside, 'bench.glb')));
		await assert.rejects(stat(join(outside, 'models')));
		assert.equal(fake.requests.filter((r) => r.path.endsWith('.glb')).length, 0);
	} finally {
		await rm(root, { recursive: true, force: true });
	}
});

test('upload: publishes a model with the token kept on the host', async () => {
	const cwd = await project();
	try {
		await mkdir(join(cwd, 'Assets'));
		await writeFile(join(cwd, 'Assets', 'bench.glb'), 'GLB-DATA');
		await writeFile(join(cwd, 'Assets', 'bench.png'), 'PNG');
		const { fake, tools } = setup({}, { idToken: async () => 'admin' });
		const upload = tool(tools, 'assetra.upload');
		const out = await upload.run({ file: 'Assets/bench.glb', title: ' Bench ', category: 'props', collection: 'c1', image: 'Assets/bench.png' }, ctx(cwd));
		assert.match(out, /^Published model:m4 "Bench" \(8 B\) to the Assetra library: https:\/\/cdn-it\.webart\.work\/assetka\/f1\/bench\.glb$/);
		assert.doesNotMatch(out, /admin/);

		const uploads = fake.requests.filter((r) => r.path === '/api/cloudflare/upload-base64');
		assert.equal(uploads.length, 2);
		assert.deepEqual({ ...uploads[0].body, base64: undefined }, { container: 'assetka', name: 'bench.glb', mime: 'model/gltf-binary', base64: undefined });
		assert.equal(Buffer.from(uploads[0].body.base64, 'base64').toString(), 'GLB-DATA');
		assert.equal(uploads[1].body.mime, 'image/png');
		const create = fake.requests.find((r) => r.path === '/api/assetra/model' && r.method === 'POST');
		assert.equal(create.headers.authorization, 'Bearer admin');
		assert.equal(create.body.title, 'Bench');
		assert.equal(create.body.modelFileId, 'f1');
		assert.equal(create.body.imageUrl, 'https://cdn-it.webart.work/assetka/f2/bench.png');
		assert.equal(create.body.size, 8);
	} finally {
		await rm(cwd, { recursive: true, force: true });
	}
});

test('upload: refuses files outside the project, wrong types, and non admins', async () => {
	const root = await project();
	const cwd = join(root, 'game');
	await mkdir(cwd);
	try {
		await writeFile(join(root, 'secret.glb'), 'x');
		await writeFile(join(cwd, 'notes.txt'), 'x');
		await writeFile(join(cwd, 'm.glb'), 'GLB');
		const admin = setup({}, { idToken: 'admin' });
		const upload = tool(admin.tools, 'assetra.upload');
		const outside = await upload.run({ file: '../secret.glb', title: 'x' }, ctx(cwd));
		assert.equal(outside.isError, true);
		assert.match(outside.output, /outside the project folder/);
		const wrong = await upload.run({ file: 'notes.txt', title: 'x' }, ctx(cwd));
		assert.match(wrong.output, /must be \.glb/);
		assert.equal(admin.fake.requests.length, 0);

		const user = setup({}, { idToken: 'user' });
		const denied = await tool(user.tools, 'assetra.upload').run({ file: 'm.glb', title: 'x' }, ctx(cwd));
		assert.equal(denied.isError, true);
		assert.match(denied.output, /HTTP 403.*admin account/);
		assert.deepEqual(user.fake.state.deleted, ['f1']); // the uploaded file is cleaned up

		const expired = setup({}, { idToken: 'old' });
		const refused = await tool(expired.tools, 'assetra.upload').run({ file: 'm.glb', title: 'x' }, ctx(cwd));
		assert.match(refused.output, /HTTP 401/);
		assert.doesNotMatch(refused.output, /old/);
	} finally {
		await rm(root, { recursive: true, force: true });
	}
});

test('upload needs the user approval in an agent', async () => {
	const cwd = await project();
	try {
		await writeFile(join(cwd, 'm.glb'), 'GLB');
		const run = async (approve) => {
			const { fake, tools } = setup({}, { idToken: 'admin' });
			const provider = scriptedProvider([toolStep('assetra.upload', { file: 'm.glb', title: 'Crate' }), textStep('Done.')]);
			const agent = createAgent({ name: 'test', provider, tools, cwd });
			const result = await agent.run('Publish m.glb', approve ? { approve } : {});
			return { fake, result };
		};

		const refused = await run();
		const ask = refused.result.events.find((e) => e.type === 'approval_request');
		assert.equal(ask.summary, 'Publish m.glb to the Assetra library as "Crate"');
		assert.deepEqual(ask.access, ['publish']);
		assert.equal(refused.result.events.find((e) => e.type === 'tool_result').isError, true);
		assert.equal(refused.fake.requests.length, 0);

		const asked = [];
		const approved = await run(async (request) => (asked.push(request.tool), { approved: true }));
		assert.deepEqual(asked, ['assetra.upload']);
		assert.match(approved.result.events.find((e) => e.type === 'tool_result').output, /Published model:m4 "Crate"/);
	} finally {
		await rm(cwd, { recursive: true, force: true });
	}
});

test('an agent finds a model and downloads it into the project', async () => {
	const cwd = await project();
	try {
		const { tools } = setup();
		const provider = scriptedProvider([
			toolStep('assetra.search', { query: 'bench' }),
			toolStep('assetra.download', { id: 'model:m1', folder: 'Assets/Models' }),
			textStep('The bench is in Assets/Models/bench.glb.'),
		]);
		const agent = createAgent({ name: 'test', provider, tools, cwd });
		const asked = [];
		const result = await agent.run('Find a bench and add it to the project', { approve: async (r) => (asked.push(r.tool), { approved: true }) });
		assert.equal(result.text, 'The bench is in Assets/Models/bench.glb.');
		assert.deepEqual(asked, ['assetra.download']); // search is read only, download writes
		const results = result.events.filter((e) => e.type === 'tool_result');
		assert.match(results[0].output, /model:m1 "Wooden bench"/);
		assert.match(results[1].output, /Assets\/Models\/bench\.glb/);
		assert.equal(await readFile(join(cwd, 'Assets', 'Models', 'bench.glb'), 'utf8'), 'glb:bench.glb');
		// The model saw the tools with their schemas.
		assert.ok(provider.requests[0].tools.some((t) => t.name === 'assetra.download'));
	} finally {
		await rm(cwd, { recursive: true, force: true });
	}
});
