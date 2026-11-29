import { readFile, stat, writeFile } from 'node:fs/promises';
import { basename, extname, relative, sep } from 'node:path';
import { defineTool, type Tool, type ToolOutput } from '@wawjs/ai-core';
import {
	AssetraClient,
	AssetraError,
	DEFAULT_SITE_URL,
	MAX_IMAGE_MB,
	MAX_UPLOAD_MB,
	formatBytes,
	type AssetraAsset,
	type AssetraCollection,
	type AssetraModel,
	type Fetch,
} from './client.js';
import { folderInsideCwd, insideCwd, safeFileName } from './paths.js';

export interface AssetraToolsOptions {
	/** The API server of Assetra. Default `https://it.webart.work`. */
	apiUrl?: string;
	/** The Assetra site, for relative image paths of catalog assets. Default `https://assetra.itkamianets.com`. */
	siteUrl?: string;
	/** Firebase project of the catalog (Firestore `assets`). Default `vroom-8ef42`. */
	firebaseProject?: string;
	/** Public web API key of that project. Defaults to the one the Assetra site ships. */
	firebaseApiKey?: string;
	/**
	 * Firebase ID token of the Assetra sign-in (project vroom-8ef42), or a function that returns a fresh one.
	 * Only `assetra.upload` uses it, and only when it is set is that tool included. It stays on the agent host.
	 */
	idToken?: string | (() => string | Promise<string>);
	/** Default folder for downloads, relative to the agent's folder. Default `assetra`. */
	downloadFolder?: string;
	/** Largest file a download accepts. Default 100 MB. */
	maxDownloadMb?: number;
	/** For tests or proxies. Default: the global `fetch`. */
	fetch?: Fetch;
}

type Source = 'models' | 'catalog' | 'all';

interface SearchInput {
	query?: string;
	tags?: string[];
	collection?: string;
	maxSizeMb?: number;
	maxPolygons?: number;
	source?: Source;
	limit?: number;
}

interface DownloadInput {
	id: string;
	folder?: string;
	low?: boolean;
	image?: boolean;
	overwrite?: boolean;
}

interface UploadInput {
	file: string;
	title: string;
	description?: string;
	category?: string;
	collection?: string;
	lowFile?: string;
	image?: string;
}

const IMAGE_TYPES: Record<string, string> = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp' };

/** The Assetra tools for `createAgent`: search, get and download always; upload when `idToken` is set. */
export function assetraTools(options: AssetraToolsOptions = {}): Tool[] {
	const client = new AssetraClient(options);
	const siteUrl = (options.siteUrl ?? DEFAULT_SITE_URL).replace(/\/+$/, '');
	const downloadFolder = options.downloadFolder ?? 'assetra';
	const maxDownload = (options.maxDownloadMb ?? 100) * 1024 * 1024;

	const search = defineTool<SearchInput>({
		name: 'assetra.search',
		description:
			'Searches Assetra, the shared library of 3D models of IT Kamianets games. Sources: "models" (the library games fill their placeholders from) and "catalog" (assets published on assetra.itkamianets.com). ' +
			'Filters by words in the title and description, tags, collection, file size and polygons. Answers one line per model with its id for assetra.get and assetra.download.',
		input: {
			type: 'object',
			properties: {
				query: { type: 'string', description: 'Words that must all appear, for example "wooden bench".' },
				tags: { type: 'array', items: { type: 'string' }, description: 'Catalog tags (models match their category or collection).' },
				collection: { type: 'string', description: 'A collection id or title.' },
				maxSizeMb: { type: 'number', minimum: 0, description: 'Largest file size in MB.' },
				maxPolygons: { type: 'integer', minimum: 0, description: 'Most polygons (only catalog assets list them).' },
				source: { type: 'string', enum: ['models', 'catalog', 'all'], description: 'Default "all".' },
				limit: { type: 'integer', minimum: 1, maximum: 50, description: 'Default 10.' },
			},
			additionalProperties: false,
		},
		access: ['read'],
		run: (input, { signal }) => guard(() => runSearch(input, signal)),
	});

	const get = defineTool<{ id: string }>({
		name: 'assetra.get',
		description: 'Shows all metadata of one Assetra model by the id assetra.search gave (model:<id> or asset:<slug>).',
		input: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'], additionalProperties: false },
		access: ['read'],
		run: ({ id }, { signal }) =>
			guard(async () => {
				const ref = parseId(id);
				if (ref.kind === 'model') {
					const model = await client.getModel(ref.key, signal);
					const collections = model.collectionId ? await client.listCollections(signal).catch(() => []) : [];
					return describeModel(model, collections);
				}
				return describeAsset(await client.getAsset(ref.key, signal), (path) => absoluteUrl(path, siteUrl));
			}),
	});

	const download = defineTool<DownloadInput>({
		name: 'assetra.download',
		description:
			`Downloads an Assetra model (GLB) into a folder of the project (default "${downloadFolder}") and answers with the saved paths. ` +
			'Optionally also the low-poly version and the preview image. Never writes outside the project and never replaces a file unless overwrite is true.',
		input: {
			type: 'object',
			properties: {
				id: { type: 'string', description: 'model:<id> or asset:<slug> from assetra.search.' },
				folder: { type: 'string', description: `Folder inside the project. Default "${downloadFolder}".` },
				low: { type: 'boolean', description: 'Also download the low-poly file when there is one.' },
				image: { type: 'boolean', description: 'Also download the preview image.' },
				overwrite: { type: 'boolean', description: 'Replace files that already exist. Default false.' },
			},
			required: ['id'],
			additionalProperties: false,
		},
		access: ['write'],
		summary: (input) => `Download Assetra ${input.id} into ${input.folder ?? downloadFolder}/${input.overwrite ? ' (replacing files)' : ''}`,
		run: (input, { cwd, signal }) => guard(() => runDownload(input, cwd, signal)),
	});

	const upload = defineTool<UploadInput>({
		name: 'assetra.upload',
		description:
			`Publishes a GLB model from the project to the Assetra library with its metadata, so every game can use it. The file must be up to ${MAX_UPLOAD_MB} MB. ` +
			'Needs the user approval and an Assetra admin sign-in on the agent host.',
		input: {
			type: 'object',
			properties: {
				file: { type: 'string', description: 'Path of the .glb file inside the project.' },
				title: { type: 'string', minLength: 1, maxLength: 120 },
				description: { type: 'string', maxLength: 2000 },
				category: { type: 'string', maxLength: 60, description: 'For example "props" or "characters".' },
				collection: { type: 'string', maxLength: 40, description: 'A collection id from assetra.search results.' },
				lowFile: { type: 'string', description: 'Optional low-poly .glb of the same model, inside the project.' },
				image: { type: 'string', description: `Optional preview image (png, jpg, webp, up to ${MAX_IMAGE_MB} MB) inside the project.` },
			},
			required: ['file', 'title'],
			additionalProperties: false,
		},
		access: ['publish'],
		summary: (input) => `Publish ${input.file} to the Assetra library as "${input.title}"`,
		run: (input, { cwd, signal }) => guard(() => runUpload(input, cwd, signal)),
	});

	async function runSearch(input: SearchInput, signal: AbortSignal): Promise<ToolOutput> {
		const source = input.source ?? 'all';
		const limit = Math.min(Math.max(input.limit ?? 10, 1), 50);
		const words = (input.query ?? '').toLowerCase().split(/\s+/).filter(Boolean);
		const tags = (input.tags ?? []).map((tag) => tag.toLowerCase());
		const notes: string[] = [];
		const lines: string[] = [];

		// Library models list no polygons, so a polygon limit searches the catalog only.
		if (source !== 'catalog' && input.maxPolygons === undefined) {
			try {
				const collections = await client.listCollections(signal).catch(() => [] as AssetraCollection[]);
				const wanted = input.collection ? findCollection(collections, input.collection) : undefined;
				if (input.collection && !wanted) notes.push(`no library collection "${input.collection}"`);
				const models = input.collection && !wanted ? [] : await client.listModels({ collectionId: wanted?.id }, signal);
				const titleOf = (id?: string) => collections.find((c) => c.id === id)?.title ?? '';
				for (const model of models) {
					if (input.maxSizeMb !== undefined && !(typeof model.size === 'number' && model.size <= input.maxSizeMb * 1024 * 1024)) continue;
					const collection = titleOf(model.collectionId);
					const text = [model.title, model.description, model.category, model.fileName, collection].join(' ').toLowerCase();
					if (!words.every((word) => text.includes(word))) continue;
					const labels = [model.category, collection].map((label) => (label ?? '').toLowerCase());
					if (!tags.every((tag) => labels.includes(tag))) continue;
					lines.push(modelLine(model, collection));
				}
			} catch (error) {
				if (source === 'models') throw error;
				notes.push(`the library did not answer (${errorText(error)})`);
			}
		}

		if (source !== 'models') {
			try {
				const assets = await client.listAssets(signal);
				for (const asset of assets) {
					if (input.collection && asset.collection?.toLowerCase() !== input.collection.toLowerCase()) continue;
					if (input.maxPolygons !== undefined && !(asset.polygons && asset.polygons <= input.maxPolygons)) continue;
					if (input.maxSizeMb !== undefined) {
						const bytes = parseSize(asset.archiveSize);
						if (bytes === undefined || bytes > input.maxSizeMb * 1024 * 1024) continue;
					}
					const assetTags = (asset.tags ?? []).map((tag) => tag.toLowerCase());
					const text = [asset.title, asset.short, asset.description, asset.category, asset.collection, ...assetTags, ...(asset.formats ?? [])].join(' ').toLowerCase();
					if (!words.every((word) => text.includes(word))) continue;
					if (!tags.every((tag) => assetTags.includes(tag))) continue;
					lines.push(assetLine(asset));
				}
			} catch (error) {
				if (source === 'catalog') throw error;
				notes.push(`the catalog did not answer (${errorText(error)})`);
			}
		}

		const shown = lines.slice(0, limit);
		const head = lines.length === 0 ? 'No Assetra models match.' : `${lines.length} match${lines.length === 1 ? '' : 'es'}${lines.length > shown.length ? `, the first ${shown.length}` : ''}:`;
		return [head, ...shown, ...(notes.length ? [`Note: ${notes.join('; ')}.`] : [])].join('\n');
	}

	async function runDownload(input: DownloadInput, cwd: string, signal: AbortSignal): Promise<ToolOutput> {
		const ref = parseId(input.id);
		const files: { url: string; name: string }[] = [];
		let title: string;
		if (ref.kind === 'model') {
			const model = await client.getModel(ref.key, signal);
			title = model.title;
			const base = safeFileName(model.fileName || `${model.title}.glb`, `${ref.key}.glb`);
			const stem = base.replace(/\.[^.]+$/, '');
			files.push({ url: model.modelUrl, name: extname(base) ? base : `${base}.glb` });
			if (input.low && model.lowModelUrl) files.push({ url: model.lowModelUrl, name: `${stem}-low.glb` });
			if (input.image && model.imageUrl) files.push({ url: model.imageUrl, name: `${stem}${extOf(model.imageUrl, '.jpg')}` });
		} else {
			const asset = await client.getAsset(ref.key, signal);
			title = asset.title;
			const stem = safeFileName(asset.slug || ref.key, 'model');
			if (!asset.model) return { output: `${input.id} has no model file to download.`, isError: true };
			files.push({ url: absoluteUrl(asset.model, siteUrl), name: `${stem}${extOf(asset.model, '.glb')}` });
			if (input.low && asset.modelLow) files.push({ url: absoluteUrl(asset.modelLow, siteUrl), name: `${stem}-low${extOf(asset.modelLow, '.glb')}` });
			const image = asset.images?.[0];
			if (input.image && image) files.push({ url: absoluteUrl(image, siteUrl), name: `${stem}${extOf(image, '.jpg')}` });
		}
		for (const file of files) {
			if (!/^https?:$/.test(new URL(file.url).protocol)) return { output: `${input.id} points to ${file.url}, which is not an http(s) url.`, isError: true };
		}

		const folder = await folderInsideCwd(cwd, input.folder ?? downloadFolder);
		const saved: string[] = [];
		const skipped: string[] = [];
		for (const file of files) {
			const path = await insideCwd(folder, file.name);
			const shown = relative(cwd, path).split(sep).join('/');
			if (!input.overwrite && (await stat(path).catch(() => undefined))) {
				skipped.push(shown);
				continue;
			}
			const data = await client.download(file.url, maxDownload, signal);
			await writeFile(path, data, { flag: input.overwrite ? 'w' : 'wx' });
			saved.push(`${shown} (${formatBytes(data.byteLength)})`);
		}
		const lines = [saved.length ? `Downloaded "${title}" to:` : `Nothing downloaded for "${title}".`, ...saved.map((s) => `- ${s}`)];
		if (skipped.length) lines.push(`Already there, not replaced (use overwrite): ${skipped.join(', ')}`);
		return lines.join('\n');
	}

	async function runUpload(input: UploadInput, cwd: string, signal: AbortSignal): Promise<ToolOutput> {
		if (!options.idToken) return { output: 'Uploading needs an Assetra sign-in configured on the agent host.', isError: true };
		const model = await readUpload(cwd, input.file, ['.glb'], MAX_UPLOAD_MB);
		const low = input.lowFile ? await readUpload(cwd, input.lowFile, ['.glb'], MAX_UPLOAD_MB) : undefined;
		const image = input.image ? await readUpload(cwd, input.image, Object.keys(IMAGE_TYPES), MAX_IMAGE_MB) : undefined;
		const token = typeof options.idToken === 'function' ? await options.idToken() : options.idToken;
		if (!token) return { output: 'Uploading needs an Assetra sign-in configured on the agent host.', isError: true };

		const uploaded: { id: string; publicUrl: string }[] = [];
		const put = async (file: { data: Uint8Array; name: string }, mime: string) => {
			const result = await client.uploadFile({ data: file.data, name: file.name, mime }, token, signal);
			uploaded.push(result);
			return result;
		};
		try {
			const modelFile = await put(model, 'model/gltf-binary');
			const lowFile = low ? await put(low, 'model/gltf-binary') : undefined;
			const imageFile = image ? await put(image, IMAGE_TYPES[extname(image.name).toLowerCase()]!) : undefined;
			const created = await client.createModel(
				{
					title: input.title.trim(),
					description: input.description?.trim() ?? '',
					category: input.category?.trim() ?? '',
					collectionId: input.collection?.trim() ?? '',
					modelUrl: modelFile.publicUrl,
					modelFileId: modelFile.id,
					lowModelUrl: lowFile?.publicUrl ?? '',
					lowModelFileId: lowFile?.id ?? '',
					imageUrl: imageFile?.publicUrl ?? '',
					imageFileId: imageFile?.id ?? '',
					fileName: model.name,
					size: model.data.byteLength,
				},
				token,
				signal,
			);
			return `Published model:${created.id} "${created.title}" (${formatBytes(model.data.byteLength)}) to the Assetra library: ${created.modelUrl}`;
		} catch (error) {
			await Promise.all(uploaded.map((file) => client.deleteFile(file.id, token)));
			if (error instanceof AssetraError && error.status === 401) {
				return { output: 'Assetra refused the sign-in (HTTP 401): the token on the agent host is missing, expired or not of the Assetra project. Ask the user to sign in again.', isError: true };
			}
			if (error instanceof AssetraError && error.status === 403) {
				return { output: 'Assetra refused the upload (HTTP 403): adding models to the library needs an Assetra admin account. Ask the user to upload it on assetra.itkamianets.com instead.', isError: true };
			}
			throw error;
		}
	}

	return options.idToken ? [search, get, download, upload] : [search, get, download];
}

async function readUpload(cwd: string, path: string, extensions: string[], maxMb: number) {
	const full = await insideCwd(cwd, path);
	const ext = extname(full).toLowerCase();
	if (!extensions.includes(ext)) throw new Error(`${path} must be ${extensions.join(', ')}`);
	const info = await stat(full).catch(() => undefined);
	if (!info?.isFile()) throw new Error(`${path} is not a file`);
	if (info.size > maxMb * 1024 * 1024) throw new Error(`${path} is ${formatBytes(info.size)}, above the ${maxMb} MB upload limit of Assetra`);
	return { data: new Uint8Array(await readFile(full)), name: safeFileName(basename(full), `file${ext}`) };
}

/** Runs a tool body; expected failures go back to the model as errors. */
async function guard(run: () => Promise<ToolOutput>): Promise<ToolOutput> {
	try {
		return await run();
	} catch (error) {
		if (error instanceof AssetraError && error.status === 404) return { output: 'Assetra has no such model (HTTP 404). Check the id from assetra.search.', isError: true };
		return { output: errorText(error), isError: true };
	}
}

function errorText(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}

/** `model:<id>`, `asset:<slug>`, or a bare library model id. */
export function parseId(id: string): { kind: 'model' | 'asset'; key: string } {
	const match = /^(model|asset):(.+)$/.exec(id.trim());
	const ref = match ? { kind: match[1] as 'model' | 'asset', key: match[2]!.trim() } : { kind: 'model' as const, key: id.trim() };
	if (!ref.key || ref.key.includes('/')) throw new Error(`"${id}" is not an Assetra id; use model:<id> or asset:<slug> from assetra.search`);
	return ref;
}

function findCollection(collections: AssetraCollection[], wanted: string) {
	const lower = wanted.toLowerCase();
	return collections.find((c) => c.id === wanted) ?? collections.find((c) => c.title?.toLowerCase() === lower);
}

function modelLine(model: AssetraModel, collection: string): string {
	const facts = [model.category, typeof model.size === 'number' ? formatBytes(model.size) : '', collection ? `collection "${collection}"` : '', model.lowModelUrl ? 'low-poly file' : '', model.imageUrl ? 'image' : ''];
	return `model:${model.id} "${model.title}" ${facts.filter(Boolean).join(', ')}`.trim();
}

function assetLine(asset: AssetraAsset): string {
	const facts = [
		asset.category,
		asset.polygons ? `${asset.polygons} polygons` : '',
		asset.archiveSize,
		asset.formats?.join('/'),
		asset.rigged ? 'rigged' : '',
		asset.animated ? 'animated' : '',
		asset.tags?.length ? `tags: ${asset.tags.slice(0, 6).join(', ')}` : '',
	];
	return `asset:${asset.slug} "${asset.title}" ${facts.filter(Boolean).join(', ')}`.trim();
}

function describeModel(model: AssetraModel, collections: AssetraCollection[]): string {
	const collection = collections.find((c) => c.id === model.collectionId);
	return lines([
		['id', `model:${model.id}`],
		['title', model.title],
		['description', model.description],
		['category', model.category],
		['collection', model.collectionId ? `${collection?.title ?? ''} (${model.collectionId})`.trim() : ''],
		['file', model.fileName],
		['size', typeof model.size === 'number' ? formatBytes(model.size) : ''],
		['model', model.modelUrl],
		['low-poly', model.lowModelUrl],
		['image', model.imageUrl],
		['added', model.createdAt ? new Date(model.createdAt).toISOString().slice(0, 10) : ''],
	]);
}

function describeAsset(asset: AssetraAsset, url: (path: string) => string): string {
	const details = asset.details
		? Object.entries(asset.details)
				.filter(([, value]) => value !== undefined && value !== null && value !== '')
				.map(([key, value]) => `${key} ${typeof value === 'object' ? JSON.stringify(value) : String(value)}`)
				.join(', ')
		: '';
	return lines([
		['id', `asset:${asset.slug}`],
		['title', asset.title],
		['summary', asset.short],
		['description', asset.description],
		['category', asset.category],
		['collection', asset.collection],
		['polygons', asset.polygons ? String(asset.polygons) : ''],
		['textures', asset.textures],
		['rigged', asset.rigged ? 'yes' : ''],
		['animated', asset.animated ? 'yes' : ''],
		['purpose', asset.purpose?.join(', ')],
		['formats', asset.formats?.join(', ')],
		['tags', asset.tags?.join(', ')],
		['size', asset.archiveSize],
		['price', typeof asset.price === 'number' ? (asset.price === 0 ? 'free' : String(asset.price)) : ''],
		['details', details],
		['model', asset.model ? url(asset.model) : ''],
		['low-poly', asset.modelLow ? url(asset.modelLow) : ''],
		['images', asset.images?.map(url).join(', ')],
	]);
}

function lines(rows: [string, string | undefined][]): string {
	return rows
		.filter(([, value]) => value)
		.map(([key, value]) => `${key}: ${value}`)
		.join('\n');
}

function absoluteUrl(path: string, siteUrl: string): string {
	return new URL(path, `${siteUrl}/`).toString();
}

function extOf(url: string, fallback: string): string {
	let path = url;
	try {
		path = new URL(url, 'https://x/').pathname;
	} catch {
		// keep the raw text
	}
	const ext = extname(path).toLowerCase();
	return /^\.[a-z0-9]{2,5}$/.test(ext) ? ext : fallback;
}

/** "3 MB", "850 KB" into bytes. */
function parseSize(text: string | undefined): number | undefined {
	const match = /([\d.,]+)\s*(kb|mb|gb|кб|мб|гб)/i.exec(text ?? '');
	if (!match) return undefined;
	const value = Number(match[1]!.replace(',', '.'));
	const unit = match[2]!.toLowerCase();
	const power = unit.startsWith('k') || unit.startsWith('к') ? 1 : unit.startsWith('m') || unit.startsWith('м') ? 2 : 3;
	return value * 1024 ** power;
}
