/**
 * ai-assetra: Assetra tools for the IT Kamianets AI Framework (AI ITKP): search, inspect, download and
 * publish 3D models of the shared library. https://ai.itkamianets.com/packages/ai-assetra
 */

export { assetraTools, parseId, type AssetraToolsOptions } from './tools.js';
export {
	AssetraClient,
	AssetraError,
	fromFields,
	formatBytes,
	DEFAULT_API_URL,
	DEFAULT_SITE_URL,
	DEFAULT_FIREBASE_PROJECT,
	DEFAULT_FIREBASE_API_KEY,
	UPLOAD_CONTAINER,
	MAX_UPLOAD_MB,
	MAX_IMAGE_MB,
	type AssetraModel,
	type AssetraCollection,
	type AssetraAsset,
	type ClientOptions,
	type Fetch,
	type FirestoreValue,
} from './client.js';
export { insideCwd, folderInsideCwd, isInside, safeFileName } from './paths.js';

/** The npm name of this package. */
export const packageName = '@wawjs/ai-assetra';
