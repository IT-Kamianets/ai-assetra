import { mkdir, realpath } from 'node:fs/promises';
import { dirname, isAbsolute, relative, resolve } from 'node:path';

/** True when `target` is `root` or inside it. Both must be absolute. */
export function isInside(root: string, target: string): boolean {
	const rel = relative(root, target);
	return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel));
}

/**
 * Resolves `path` against the agent's folder and refuses anything outside it, also through symlinks.
 * Throws a message for the model when the path leaves the folder.
 */
export async function insideCwd(cwd: string, path: string): Promise<string> {
	const root = resolve(cwd);
	const target = resolve(root, path);
	if (!isInside(root, target)) throw new Error(`${path} is outside the project folder; use a path inside it`);
	if (!isInside(await realpath(root), await realExisting(target))) throw new Error(`${path} leads outside the project folder through a link`);
	return target;
}

/** The real path of `target`, or of its nearest existing parent with the rest appended. */
async function realExisting(target: string): Promise<string> {
	let existing = target;
	while (true) {
		try {
			return resolve(await realpath(existing), relative(existing, target));
		} catch {
			const parent = dirname(existing);
			if (parent === existing) return target;
			existing = parent;
		}
	}
}

/** Creates a folder inside the agent's folder and answers with its absolute path. */
export async function folderInsideCwd(cwd: string, folder: string): Promise<string> {
	const target = await insideCwd(cwd, folder);
	await mkdir(target, { recursive: true });
	// Checked again: a link could have been in the way while the folders were created.
	if (!isInside(await realpath(resolve(cwd)), await realpath(target))) throw new Error(`${folder} leads outside the project folder through a link`);
	return target;
}

/** A safe file name from a name Assetra stores (no folders, no odd characters). */
export function safeFileName(name: string, fallback: string): string {
	const base = name.split(/[\\/]/).pop() ?? '';
	const clean = base
		.normalize('NFKD')
		.replace(/[^\w.-]+/g, '-')
		.replace(/^[-.]+|-+$/g, '')
		.slice(0, 120);
	return clean || fallback;
}
