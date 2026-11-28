/**
 * The Assetra API as the Assetra site and the Unity package use it:
 *
 * - `GET  {apiUrl}/api/assetra/model[/:id]`, `GET {apiUrl}/api/assetra/collection`: the shared library,
 *   public to read (server/assetra/api.js of it.webart.work).
 * - Firestore `assets` of project vroom-8ef42 through the Firestore REST API: the catalog the site shows,
 *   public to read by its firestore.rules (the API route `/api/assetra/asset` needs a sign-in).
 * - `POST {apiUrl}/api/cloudflare/upload-base64` and `POST {apiUrl}/api/assetra/model`: publishing, with
 *   the Firebase ID token of the Assetra sign-in; adding a model to the library is admin only.
 */

/** Where the Assetra site and the Unity package send requests. */
export const DEFAULT_API_URL = 'https://it.webart.work';
/** The site; relative image paths of catalog assets are resolved against it. */
export const DEFAULT_SITE_URL = 'https://assetra.itkamianets.com';
/** The Firebase project of Assetra. */
export const DEFAULT_FIREBASE_PROJECT = 'vroom-8ef42';
/** Public web API key of that project (environment.prod.ts of the site; not a secret, Firestore rules decide). */
export const DEFAULT_FIREBASE_API_KEY = 'AIzaSyDDvvPlZfa7RSmpZUaqHTHqu7LK9yXgQxc';
/** The Cloudflare container uploaded models go to; the API accepts only its CDN urls in a model. */
export const UPLOAD_CONTAINER = 'assetka';
/** The API server takes request bodies up to about 10 MB and base64 adds a third (site and Unity: 7 MB). */
export const MAX_UPLOAD_MB = 7;
export const MAX_IMAGE_MB = 2;

export type Fetch = typeof fetch;

/** A model of the shared library (Firestore `models`, `/api/assetra/model`). */
export interface AssetraModel {
	id: string;
	uid?: string;
	title: string;
	description?: string;
	category?: string;
	collectionId?: string;
	modelUrl: string;
	modelFileId?: string;
	lowModelUrl?: string;
	lowModelFileId?: string;
	imageUrl?: string;
	imageFileId?: string;
	fileName?: string;
	/** Bytes of the model file. */
	size?: number;
	createdAt?: number;
}

/** A collection of library models (`/api/assetra/collection`). */
export interface AssetraCollection {
	id: string;
	title: string;
	description?: string;
	imageUrl?: string;
	uid?: string;
	createdAt?: number;
}

/** A catalog asset (Firestore `assets/{slug}`, `Product` of the site). Only the fields the tools use are typed. */
export interface AssetraAsset {
	slug: string;
	title: string;
	category?: string;
	seller?: string;
	price?: number;
	short?: string;
	description?: string;
	images?: string[];
	model?: string;
	modelLow?: string;
	purpose?: string[];
	polygons?: number;
	textures?: string;
	rigged?: boolean;
	animated?: boolean;
	tags?: string[];
	formats?: string[];
	archiveSize?: string;
	collection?: string;
	details?: Record<string, unknown>;
	uid?: string;
	updatedAt?: number;
}

/** An answer of the Assetra API that was not 2xx. `message` never holds the token. */
export class AssetraError extends Error {
	constructor(
		readonly status: number,
		message: string,
	) {
		super(message);
		this.name = 'AssetraError';
	}
}

export interface ClientOptions {
	apiUrl?: string;
	firebaseProject?: string;
	firebaseApiKey?: string;
	fetch?: Fetch;
}

/** A small client on `fetch` for the calls above. */
export class AssetraClient {
	readonly apiUrl: string;
	readonly firebaseProject: string;
	readonly firebaseApiKey: string;
	private readonly _fetch: Fetch;

	constructor(options: ClientOptions = {}) {
		this.apiUrl = (options.apiUrl ?? DEFAULT_API_URL).replace(/\/+$/, '');
		this.firebaseProject = options.firebaseProject ?? DEFAULT_FIREBASE_PROJECT;
		this.firebaseApiKey = options.firebaseApiKey ?? DEFAULT_FIREBASE_API_KEY;
		this._fetch = options.fetch ?? fetch;
	}

	/** Library models, newest first. The API filters only by collection and author; text search is local. */
	listModels(query: { collectionId?: string; uid?: string; limit?: number } = {}, signal?: AbortSignal): Promise<AssetraModel[]> {
		const params = new URLSearchParams();
		if (query.collectionId) params.set('collectionId', query.collectionId);
		if (query.uid) params.set('uid', query.uid);
		params.set('limit', String(query.limit ?? 500));
		return this._json('GET', `/api/assetra/model?${params}`, { signal });
	}

	getModel(id: string, signal?: AbortSignal): Promise<AssetraModel> {
		return this._json('GET', `/api/assetra/model/${encodeURIComponent(id)}`, { signal });
	}

	listCollections(signal?: AbortSignal): Promise<AssetraCollection[]> {
		return this._json('GET', '/api/assetra/collection?limit=500', { signal });
	}

	/** Catalog assets published from the site's admin, read from Firestore (public read). */
	async listAssets(signal?: AbortSignal): Promise<AssetraAsset[]> {
		const assets: AssetraAsset[] = [];
		let pageToken = '';
		for (let page = 0; page < 10; page++) {
			const params = new URLSearchParams({ pageSize: '300' });
			if (this.firebaseApiKey) params.set('key', this.firebaseApiKey);
			if (pageToken) params.set('pageToken', pageToken);
			const body = (await this._request('GET', `${this._firestore()}/assets?${params}`, { signal })) as FirestoreList;
			for (const doc of body.documents ?? []) assets.push(fromFields(doc.fields ?? {}) as unknown as AssetraAsset);
			pageToken = body.nextPageToken ?? '';
			if (!pageToken) break;
		}
		return assets.filter((asset) => typeof asset.slug === 'string' && typeof asset.title === 'string');
	}

	async getAsset(slug: string, signal?: AbortSignal): Promise<AssetraAsset> {
		const params = this.firebaseApiKey ? `?key=${encodeURIComponent(this.firebaseApiKey)}` : '';
		const doc = (await this._request('GET', `${this._firestore()}/assets/${encodeURIComponent(slug)}${params}`, { signal })) as FirestoreDoc;
		const asset = fromFields(doc.fields ?? {}) as unknown as AssetraAsset;
		return { ...asset, slug: asset.slug || slug };
	}

	/** Uploads one file to the Assetra container; answers with its Cloudflare id and public CDN url. */
	async uploadFile(file: { data: Uint8Array; name: string; mime: string }, token: string, signal?: AbortSignal): Promise<{ id: string; publicUrl: string }> {
		const body = (await this._json('POST', '/api/cloudflare/upload-base64', {
			token,
			signal,
			body: { container: UPLOAD_CONTAINER, name: file.name, mime: file.mime, base64: Buffer.from(file.data).toString('base64') },
		})) as { ok?: boolean; id?: string; publicUrl?: string };
		if (!body?.publicUrl) throw new AssetraError(502, 'the upload answered without a public url');
		return { id: body.id ?? '', publicUrl: body.publicUrl };
	}

	/** Best effort, like the site: the API remembers uploads only until it restarts. */
	async deleteFile(id: string, token: string): Promise<void> {
		if (!id) return;
		await this._request('DELETE', `${this.apiUrl}/api/cloudflare/${encodeURIComponent(id)}`, { token }).catch(() => undefined);
	}

	/** Adds a model to the library (admin only); `modelUrl` must be an Assetra CDN url. */
	createModel(model: Omit<AssetraModel, 'id'>, token: string, signal?: AbortSignal): Promise<AssetraModel> {
		return this._json('POST', '/api/assetra/model', { token, signal, body: model });
	}

	/** Downloads a file an Assetra record points to. */
	async download(url: string, maxBytes: number, signal?: AbortSignal): Promise<Uint8Array> {
		const response = await this._fetch(url, { signal });
		if (!response.ok) throw new AssetraError(response.status, `download failed: HTTP ${response.status}`);
		const length = Number(response.headers.get('content-length') ?? 0);
		if (length > maxBytes) throw new AssetraError(413, `the file is ${formatBytes(length)}, above the ${formatBytes(maxBytes)} limit`);
		const data = new Uint8Array(await response.arrayBuffer());
		if (data.byteLength > maxBytes) throw new AssetraError(413, `the file is above the ${formatBytes(maxBytes)} limit`);
		return data;
	}

	private _firestore() {
		return `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(this.firebaseProject)}/databases/(default)/documents`;
	}

	private _json<T>(method: string, path: string, options: RequestOptions): Promise<T> {
		return this._request(method, this.apiUrl + path, options) as Promise<T>;
	}

	private async _request(method: string, url: string, options: RequestOptions): Promise<unknown> {
		const headers: Record<string, string> = { accept: 'application/json' };
		if (options.token) headers.authorization = `Bearer ${options.token}`;
		if (options.body !== undefined) headers['content-type'] = 'application/json';
		let response: Response;
		try {
			response = await this._fetch(url, {
				method,
				headers,
				body: options.body === undefined ? undefined : JSON.stringify(options.body),
				signal: options.signal,
			});
		} catch (error) {
			if (options.signal?.aborted) throw error;
			throw new AssetraError(0, `Assetra is not reachable (${new URL(url).host}): ${error instanceof Error ? error.message : String(error)}`);
		}
		const text = await response.text();
		let body: unknown;
		try {
			body = text ? JSON.parse(text) : undefined;
		} catch {
			body = undefined;
		}
		if (!response.ok) {
			const detail = (body as { error?: unknown; message?: unknown } | undefined)?.error;
			const message = typeof detail === 'string' ? detail : typeof (detail as { message?: unknown })?.message === 'string' ? (detail as { message: string }).message : text.slice(0, 200);
			throw new AssetraError(response.status, `HTTP ${response.status}${message ? `: ${message}` : ''}`);
		}
		return body;
	}
}

interface RequestOptions {
	token?: string;
	body?: unknown;
	signal?: AbortSignal | undefined;
}

interface FirestoreDoc {
	name?: string;
	fields?: Record<string, FirestoreValue>;
}

interface FirestoreList {
	documents?: FirestoreDoc[];
	nextPageToken?: string;
}

/** A Firestore REST value: exactly one of these keys is set. */
export interface FirestoreValue {
	nullValue?: null;
	booleanValue?: boolean;
	integerValue?: string;
	doubleValue?: number;
	timestampValue?: string;
	stringValue?: string;
	referenceValue?: string;
	arrayValue?: { values?: FirestoreValue[] };
	mapValue?: { fields?: Record<string, FirestoreValue> };
}

/** Turns Firestore REST fields into plain JSON. */
export function fromFields(fields: Record<string, FirestoreValue>): Record<string, unknown> {
	return Object.fromEntries(Object.entries(fields).map(([key, value]) => [key, fromValue(value)]));
}

function fromValue(value: FirestoreValue): unknown {
	if ('stringValue' in value) return value.stringValue;
	if ('integerValue' in value) return Number(value.integerValue);
	if ('doubleValue' in value) return value.doubleValue;
	if ('booleanValue' in value) return value.booleanValue;
	if ('timestampValue' in value) return value.timestampValue;
	if ('referenceValue' in value) return value.referenceValue;
	if ('arrayValue' in value) return (value.arrayValue?.values ?? []).map(fromValue);
	if ('mapValue' in value) return fromFields(value.mapValue?.fields ?? {});
	return null;
}

export function formatBytes(bytes: number): string {
	if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
	if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`;
	return `${bytes} B`;
}
