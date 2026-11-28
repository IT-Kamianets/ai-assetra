/**
 * A fake Assetra for tests, as an injected `fetch`. It mirrors the real shapes:
 * - `/api/assetra/model[/:id]` and `/api/assetra/collection` of server/assetra/api.js (it.webart.work),
 * - Firestore REST documents of `assets` (project vroom-8ef42),
 * - `/api/cloudflare/upload-base64` and `DELETE /api/cloudflare/:id`,
 * - file downloads from the CDN.
 */

export const API = 'https://api.test';
export const FIRESTORE = 'https://firestore.googleapis.com/v1/projects/vroom-8ef42/databases/(default)/documents';
export const CDN = 'https://cdn-it.webart.work/assetka';
const CDN_RE = /^https:\/\/cdn-it\.webart\.work\/assetka\//;

/** Plain JSON into Firestore REST fields. */
export function toFields(object) {
	return Object.fromEntries(Object.entries(object).map(([key, value]) => [key, toValue(value)]));
}

function toValue(value) {
	if (value === null || value === undefined) return { nullValue: null };
	if (typeof value === 'string') return { stringValue: value };
	if (typeof value === 'boolean') return { booleanValue: value };
	if (typeof value === 'number') return Number.isInteger(value) ? { integerValue: String(value) } : { doubleValue: value };
	if (Array.isArray(value)) return { arrayValue: { values: value.map(toValue) } };
	return { mapValue: { fields: toFields(value) } };
}

export const sampleModels = () => [
	{ id: 'm1', uid: 'u1', title: 'Wooden bench', description: 'Park bench, stylized', category: 'props', collectionId: 'c1', modelUrl: `${CDN}/1/bench.glb`, lowModelUrl: `${CDN}/1/bench-low.glb`, imageUrl: `${CDN}/1/bench.png`, fileName: 'bench.glb', size: 1_200_000, createdAt: 3 },
	{ id: 'm2', uid: 'u1', title: 'Street lamp', description: 'Iron lamp', category: 'props', collectionId: '', modelUrl: `${CDN}/2/model.glb`, fileName: 'lamp.glb', size: 9_000_000, createdAt: 2 },
	{ id: 'm3', uid: 'u2', title: 'Runner kid', description: 'Main character', category: 'characters', collectionId: '', modelUrl: `${CDN}/3/model.glb`, fileName: '../../evil name.glb', size: 500_000, createdAt: 1 },
];

export const sampleCollections = () => [{ id: 'c1', title: 'Park', description: '', uid: 'u1', createdAt: 1 }];

export const sampleAssets = () => [
	{ slug: 'cesium-man', title: 'CesiumMan', category: 'characters', short: 'Rigged walking character', images: ['models/cesium-man-1.jpg'], model: 'https://raw.githubusercontent.com/KhronosGroup/glTF-Sample-Assets/main/Models/CesiumMan/glTF-Binary/CesiumMan.glb', polygons: 4600, rigged: true, animated: true, tags: ['персонаж', 'low-poly'], formats: ['GLB'], archiveSize: '3 MB', price: 0, details: { bones: 19 }, uid: 'a1', updatedAt: 5 },
	{ slug: 'castle', title: 'Stone castle', category: 'buildings', short: 'Big castle', images: [], model: `${CDN}/castle.glb`, polygons: 250000, tags: ['castle'], formats: ['GLB', 'FBX'], archiveSize: '40 MB', uid: 'a1', updatedAt: 4 },
];

export function fakeAssetra({ models = sampleModels(), collections = sampleCollections(), assets = sampleAssets(), tokens = { admin: true, user: false }, catalogDown = false } = {}) {
	const requests = [];
	const state = { models: [...models], uploads: new Map(), deleted: [], nextUpload: 1 };

	const json = (status, value) => new Response(JSON.stringify(value), { status, headers: { 'content-type': 'application/json' } });
	const caller = (headers) => {
		const token = String(headers.authorization ?? '').replace(/^Bearer\s+/i, '');
		return token in tokens ? { token, isAdmin: tokens[token] } : undefined;
	};

	const fetch = async (input, init = {}) => {
		const url = new URL(String(input));
		const method = init.method ?? 'GET';
		const headers = Object.fromEntries(Object.entries(init.headers ?? {}).map(([k, v]) => [k.toLowerCase(), v]));
		const body = init.body ? JSON.parse(init.body) : undefined;
		requests.push({ method, url: url.toString(), path: url.pathname, query: Object.fromEntries(url.searchParams), headers, body });

		if (url.origin === API) {
			const path = url.pathname;
			if (method === 'GET' && path === '/api/assetra/model') {
				let list = state.models;
				if (url.searchParams.get('collectionId')) list = list.filter((m) => m.collectionId === url.searchParams.get('collectionId'));
				if (url.searchParams.get('uid')) list = list.filter((m) => m.uid === url.searchParams.get('uid'));
				const limit = Math.min(Math.max(parseInt(url.searchParams.get('limit'), 10) || 200, 1), 500);
				return json(200, list.slice(0, limit).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)));
			}
			let match = /^\/api\/assetra\/model\/([^/]+)$/.exec(path);
			if (method === 'GET' && match) {
				const model = state.models.find((m) => m.id === decodeURIComponent(match[1]));
				return model ? json(200, model) : json(404, { error: 'not found' });
			}
			if (method === 'GET' && path === '/api/assetra/collection') return json(200, collections);
			if (method === 'POST' && path === '/api/cloudflare/upload-base64') {
				if (!caller(headers)) return json(401, { error: 'invalid token' });
				if (!body?.container) return json(400, { error: 'container required' });
				const id = `f${state.nextUpload++}`;
				state.uploads.set(id, { ...body, bytes: Buffer.from(body.base64, 'base64').length });
				return json(200, { ok: true, id, publicUrl: `${CDN}/${id}/${body.name}` });
			}
			match = /^\/api\/cloudflare\/([^/]+)$/.exec(path);
			if (method === 'DELETE' && match) {
				if (!caller(headers)) return json(401, { error: 'invalid token' });
				state.deleted.push(match[1]);
				return json(200, { ok: true });
			}
			if (method === 'POST' && path === '/api/assetra/model') {
				const who = caller(headers);
				if (!who) return json(401, { error: 'invalid token' });
				if (!who.isAdmin) return json(403, { error: 'admin only' });
				if (!body?.title) return json(400, { error: 'title is required' });
				if (!CDN_RE.test(body.modelUrl ?? '')) return json(400, { error: 'modelUrl must be a https://cdn-it.webart.work/assetka/ url' });
				const record = { description: '', category: '', collectionId: '', ...body, uid: 'admin-uid', createdAt: Date.now(), id: `m${state.models.length + 1}` };
				state.models.push(record);
				return json(201, record);
			}
			return json(404, { error: 'no route' });
		}

		if (url.toString().startsWith(FIRESTORE)) {
			if (catalogDown) return json(503, { error: { code: 503, message: 'unavailable', status: 'UNAVAILABLE' } });
			const rest = url.toString().slice(FIRESTORE.length).split('?')[0];
			const doc = (asset) => ({ name: `projects/vroom-8ef42/databases/(default)/documents/assets/${asset.slug}`, fields: toFields(asset) });
			if (rest === '/assets') {
				// Two pages, so paging is exercised.
				const page = url.searchParams.get('pageToken') ? 1 : 0;
				const items = page === 0 ? assets.slice(0, 1) : assets.slice(1);
				return json(200, { documents: items.map(doc), ...(page === 0 && assets.length > 1 ? { nextPageToken: 'next' } : {}) });
			}
			const match = /^\/assets\/([^/]+)$/.exec(rest);
			const asset = match && assets.find((a) => a.slug === decodeURIComponent(match[1]));
			return asset ? json(200, doc(asset)) : json(404, { error: { code: 404, message: 'Document not found', status: 'NOT_FOUND' } });
		}

		// Any other url is a file download.
		const name = url.pathname.split('/').pop();
		return new Response(new TextEncoder().encode(`glb:${name}`), { status: 200, headers: { 'content-length': String(`glb:${name}`.length) } });
	};

	return { fetch, requests, state };
}
