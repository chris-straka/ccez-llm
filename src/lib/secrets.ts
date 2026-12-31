import { invoke } from "@tauri-apps/api/core";
import type { AppSettings } from "./settings";
import { KEY_SAVE_FAILURE_COPY, reportSaveFailure } from "./save-failure";
import { rememberDeepSeekDefaults } from "./providers/deepseek";

/**
 * Keep credentials separate from settings. The Tauri shell delegates
 * storage to Rust, which selects the platform backend. Browser builds
 * and tests use the same interface with a localStorage fallback.
 *
 * Browser credentials use AES-GCM with a non-extractable key in
 * IndexedDB. When either encryption or persistence fails, the new
 * credential stays in this tab only. Older plaintext entries migrate
 * when they are read.
 */

const FALLBACK_PREFIX = "ccez-keychain:";
/** Prefix marking an AES-GCM envelope (see above). */
const ENVELOPE_V1 = "gcm1:";

/**
 * Keychain identity shared with the Rust backend: the service name for
 * every `keychain_*` entry. Must stay identical to `KEYCHAIN_SERVICE`
 * in `src-tauri/src/lib.rs` and the bundle `identifier` in
 * `src-tauri/tauri.conf.json` (locked by the identity-stability test
 * below in `secrets.test.ts`). macOS looks stored secrets up by
 * service and gates them on the binary's code identity, so a service
 * drift silently orphans every stored API key — the same mass
 * re-prompt symptom as the ad-hoc dev-rebuild issue. Dev rebuilds
 * must be re-signed with the persistent local self-signed "Ccez Dev"
 * cert (`codesign -s`); that identity lives only on the dev machine
 * and is never committed. Automated by `scripts/tauri-dev.sh` (launch)
 * and `scripts/sign-dev-binary.sh` (re-sign after Rust rebuilds).
 */
export const KEYCHAIN_SERVICE = "studio.ccez.app";

export function secretAccount(providerId: string): string {
	return `provider:${providerId}`;
}

/**
 * One Keychain item for every provider key (instead of one item per
 * provider): macOS prompts once per item it cannot yet read, so N
 * providers meant N consecutive "wants to use your confidential
 * information" dialogs on every hydrate and every save. The bundle
 * holds canonical JSON (`{[providerId]: key}`, sorted keys,
 * non-empty values only). Legacy per-provider items are still read
 * once for migration (see `hydrateSecrets`) and then removed.
 */
export const SECRET_BUNDLE_ACCOUNT = "providers";

type SecretBundle = Record<string, string>;

/** Canonical bundle encoding: sorted keys so string comparison is stable. */
export function encodeSecretBundle(bundle: SecretBundle): string {
	const sorted: SecretBundle = {};
	for (const id of Object.keys(bundle).sort()) {
		const value = bundle[id];
		if (typeof value === "string" && value) sorted[id] = value;
	}
	return JSON.stringify(sorted);
}

/** Parse a stored bundle; corrupt or non-object payloads read as empty. */
export function decodeSecretBundle(
	raw: string | null,
	onDefaults?: (value: unknown) => void
): SecretBundle {
	if (!raw) return {};
	try {
		const parsed: unknown = JSON.parse(raw);
		if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed))
			return {};
		const out: SecretBundle = {};
		for (const [id, value] of Object.entries(
			parsed as Record<string, unknown>
		)) {
			if (typeof value === "string" && value) out[id] = value;
			// Android attaches transient metadata to this read only. It is
			// never a provider key and doesn't go back into the saved bundle.
			else if (id === "modelDefaults") onDefaults?.(value);
		}
		return out;
	} catch {
		return {};
	}
}

/**
 * Last bundle value known to match secret storage (populated by
 * hydrate/persist). `persistSecrets` skips the write while the freshly
 * built bundle still equals this — an unchanged save touches no
 * Keychain item at all, so routine settings saves never re-prompt.
 * `undefined` means no hydrate has completed yet this session (see the
 * startup-race guard in `persistSecrets`).
 */
let lastKnownBundle: string | undefined = undefined;

/** Test-only reset for the write-skip cache above. */
export function resetSecretCacheForTests(): void {
	lastKnownBundle = undefined;
	webKeyPromise = null;
	sessionSecrets.clear();
}

/** True inside the Tauri webview, where the Rust commands exist. */
export function tauriBackendAvailable(): boolean {
	try {
		if (typeof window === "undefined") return false;
		// Tauri v2 exposes __TAURI_INTERNALS__ (__TAURI__ was v1). Checking
		// only the v1 name silently disabled every tauri-gated branch in the
		// real app (traffic clearance, Keychain, shell UI).
		return (
			window.__TAURI_INTERNALS__ !== undefined || window.__TAURI__ !== undefined
		);
	} catch {
		return false;
	}
}

function fallbackStore(): Storage | null {
	try {
		if (typeof localStorage === "undefined") return null;
		return localStorage;
	} catch {
		return null;
	}
}

function webSubtle(): SubtleCrypto | null {
	try {
		const subtle = globalThis.crypto?.subtle ?? null;
		return subtle ?? null;
	} catch {
		return null;
	}
}

function bytesToB64(bytes: Uint8Array): string {
	let binary = "";
	for (const byte of bytes) binary += String.fromCharCode(byte);
	return btoa(binary);
}

function b64ToBytes(b64: string): Uint8Array<ArrayBuffer> {
	const binary = atob(b64);
	const out = new Uint8Array(binary.length);
	for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
	return out;
}

function idbDatabase(): Promise<IDBDatabase> {
	return new Promise((resolve, reject) => {
		try {
			if (typeof indexedDB === "undefined") throw new Error("no IndexedDB");
			const request = indexedDB.open("ccez-keychain", 1);
			request.onupgradeneeded = () => {
				if (!request.result.objectStoreNames.contains("keys")) {
					request.result.createObjectStore("keys");
				}
			};
			request.onsuccess = () => resolve(request.result);
			request.onblocked = () => reject(new Error("Key storage blocked"));
			request.onerror = () =>
				reject(request.error ?? new Error("IndexedDB open failed"));
		} catch (error) {
			reject(error instanceof Error ? error : new Error(String(error)));
		}
	});
}

/** Check again inside the write transaction. Two fresh tabs must
 * share a key even if both generated one before either could save it. */
async function storedKey(candidate?: CryptoKey): Promise<CryptoKey | null> {
	const db = await idbDatabase();
	try {
		return await new Promise<CryptoKey | null>((resolve, reject) => {
			const tx = db.transaction("keys", candidate ? "readwrite" : "readonly");
			const keys = tx.objectStore("keys");
			const request = keys.get("web-kek");
			let key: CryptoKey | null = null;
			request.onsuccess = () => {
				key = (request.result as CryptoKey | undefined) ?? null;
				if (!key && candidate) {
					try {
						keys.add(candidate, "web-kek");
						key = candidate;
					} catch (e) {
						reject(e instanceof Error ? e : new Error("Key write failed"));
					}
				}
			};
			tx.oncomplete = () => resolve(key);
			tx.onabort = () =>
				reject(tx.error ?? new Error("Key storage unavailable"));
			tx.onerror = () => reject(tx.error ?? new Error("Key storage failed"));
		});
	} finally {
		db.close();
	}
}

const sessionSecrets = new Map<string, string>();
let webKeyPromise: Promise<CryptoKey | null> | null = null;

async function webDataKey(subtle: SubtleCrypto): Promise<CryptoKey | null> {
	webKeyPromise ??= (async () => {
		const saved = await storedKey();
		if (saved) return saved;
		const candidate = await subtle.generateKey(
			{ name: "AES-GCM", length: 256 },
			false,
			["encrypt", "decrypt"]
		);
		return storedKey(candidate);
	})();
	try {
		return await webKeyPromise;
	} catch {
		// Let a subsequent settings save retry a temporarily blocked database.
		webKeyPromise = null;
		return null;
	}
}

async function fallbackGet(account: string): Promise<string | null> {
	const memory = sessionSecrets.get(account);
	if (memory !== undefined) return memory;
	const store = fallbackStore();
	const name = FALLBACK_PREFIX + account;
	const raw = store?.getItem(name);
	if (!raw) return null;
	if (!raw.startsWith(ENVELOPE_V1)) {
		try {
			await fallbackSet(account, raw);
		} catch {
			if (store?.getItem(name) === raw) store.removeItem(name);
			reportSaveFailure(KEY_SAVE_FAILURE_COPY);
		}
		return raw;
	}
	const subtle = webSubtle();
	const key = subtle && (await webDataKey(subtle));
	// A locked store is different from an empty one. A later settings
	// write must not replace an unread bundle with a partial one.
	if (!subtle || !key) throw new Error("Cannot read saved credentials");
	const envelope = JSON.parse(raw.slice(ENVELOPE_V1.length)) as {
		iv: string;
		data: string;
	};
	const plain = await subtle.decrypt(
		{ name: "AES-GCM", iv: b64ToBytes(envelope.iv) },
		key,
		b64ToBytes(envelope.data)
	);
	return new TextDecoder().decode(plain);
}

async function fallbackSet(account: string, secret: string): Promise<void> {
	try {
		const store = fallbackStore();
		const subtle = webSubtle();
		const key = subtle && (await webDataKey(subtle));
		if (!store || !subtle || !key) throw new Error("Cannot save credentials");
		const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
		const cipher = await subtle.encrypt(
			{ name: "AES-GCM", iv },
			key,
			new TextEncoder().encode(secret)
		);
		const value =
			ENVELOPE_V1 +
			JSON.stringify({
				iv: bytesToB64(iv),
				data: bytesToB64(new Uint8Array(cipher))
			});
		store.setItem(FALLBACK_PREFIX + account, value);
		sessionSecrets.delete(account);
	} catch (e) {
		sessionSecrets.set(account, secret);
		throw e;
	}
}

/** Like getSecret, but a failed shell read (locked or denied Keychain,
no Secret Service) throws instead of reading as "nothing stored". */
async function readSecret(account: string): Promise<string | null> {
	if (tauriBackendAvailable())
		return await invoke<string | null>("keychain_get", { account });
	return fallbackGet(account);
}

export async function getSecret(account: string): Promise<string | null> {
	try {
		return await readSecret(account);
	} catch {
		return null;
	}
}

/** Store a secret; throws when the store refused it (locked keychain,
full or private-mode storage). */
async function writeSecret(account: string, secret: string): Promise<void> {
	if (tauriBackendAvailable()) {
		await invoke("keychain_set", { account, secret });
		return;
	}
	await fallbackSet(account, secret);
}

export async function setSecret(
	account: string,
	secret: string
): Promise<void> {
	try {
		await writeSecret(account, secret);
	} catch {
		// Locked keychain or full storage: the key stays session-only.
	}
}

export async function deleteSecret(account: string): Promise<void> {
	if (tauriBackendAvailable()) {
		try {
			await invoke("keychain_delete", { account });
		} catch {
			// Already gone or locked; the in-memory key is what matters.
		}
		return;
	}
	try {
		sessionSecrets.delete(account);
		fallbackStore()?.removeItem(FALLBACK_PREFIX + account);
	} catch {
		// Nothing to clean up.
	}
}

/**
 * Fill blank in-memory provider keys from secret storage. Returns the ids
 * that were hydrated (so callers can re-render). Never throws.
 *
 * One stored read (the bundle), so at most one Keychain prompt at launch
 * no matter how many providers exist — never a per-provider fan-out.
 * Legacy per-provider items are NOT touched here; the caller
 * migrates the active provider's via migrateLegacySecret.
 */
export async function hydrateSecrets(settings: AppSettings): Promise<string[]> {
	const hydrated: string[] = [];
	try {
		const raw = await readSecret(SECRET_BUNDLE_ACCOUNT);
		if (raw !== null) {
			const bundle = decodeSecretBundle(raw, (value) => {
				if (tauriBackendAvailable()) rememberDeepSeekDefaults(value, "keyring");
			});
			lastKnownBundle = sessionSecrets.has(SECRET_BUNDLE_ACCOUNT)
				? undefined
				: encodeSecretBundle(bundle);
			for (const id of Object.keys(settings.providers)) {
				const entry = settings.providers[id];
				if (!entry) continue;
				if (entry.apiKey.trim()) continue;
				const secret = bundle[id];
				if (secret) {
					entry.apiKey = secret;
					hydrated.push(id);
				}
			}
			return hydrated;
		}
	} catch {
		// Locked or denied Keychain: the user types the key instead.
		// What is stored stays unknown, so the cache stays unset and a
		// later save re-reads before it writes (never "nothing stored").
		return hydrated;
	}
	lastKnownBundle = encodeSecretBundle({});
	return hydrated;
}

/**
 * One legacy per-provider item, migrated when its provider becomes
 * active (launch, provider switch, or send): read once, folded into
 * the bundle, removed best-effort. Returns true when a key was
 * recovered. Never throws. Only the active provider is ever read, so
 * upgraders meet at most one prompt per legacy key — never a fan-out
 * across providers they may never use.
 */
export async function migrateLegacySecret(
	settings: AppSettings,
	id: string
): Promise<boolean> {
	const entry = settings.providers[id];
	if (!entry || entry.apiKey.trim()) return false;
	let secret: string | null;
	try {
		secret = await getSecret(secretAccount(id));
	} catch {
		return false;
	}
	if (!secret) return false;
	entry.apiKey = secret;
	try {
		await deleteSecret(secretAccount(id));
	} catch {
		// Stale legacy item survives; it is ignored once the bundle
		// holds the key and re-migrates harmlessly if deleted.
	}
	try {
		await persistSecrets(settings);
	} catch {
		// Keychain locked: the key stays session-only.
	}
	return true;
}

/**
 * Mirror non-empty in-memory keys into secret storage. Settings
 * always omit credentials, even if this write fails.
 *
 * Writes only when the bundle actually changed (tracked since the last
 * hydrate/persist): saving an unrelated setting touches no Keychain
 * item, so it can never re-prompt. Before the first hydrate of the
 * session the stored bundle is compared instead, and an empty bundle
 * is never written over a stored one — a save racing startup must not
 * clobber keys hydrate has not read yet.
 */
export async function persistSecrets(settings: AppSettings): Promise<void> {
	const next: SecretBundle = {};
	for (const id of Object.keys(settings.providers)) {
		const key = settings.providers[id]?.apiKey.trim();
		if (key) next[id] = key;
	}
	const encoded = encodeSecretBundle(next);
	if (lastKnownBundle !== undefined) {
		if (
			encoded === lastKnownBundle &&
			!sessionSecrets.has(SECRET_BUNDLE_ACCOUNT)
		)
			return;
	} else {
		try {
			const stored = await readSecret(SECRET_BUNDLE_ACCOUNT);
			if (
				stored !== null &&
				!sessionSecrets.has(SECRET_BUNDLE_ACCOUNT) &&
				encodeSecretBundle(decodeSecretBundle(stored)) === encoded
			) {
				lastKnownBundle = encoded;
				return;
			}
			if (encoded === encodeSecretBundle({})) {
				// Nothing to save and nothing learned: leave storage (and
				// the cache) alone rather than writing an empty bundle.
				return;
			}
		} catch {
			// Unreadable Keychain: writing now would replace a bundle we
			// can't see (every other provider's key) with this one. The
			// key stays session-only instead.
			if (Object.keys(next).length) reportSaveFailure(KEY_SAVE_FAILURE_COPY);
			return;
		}
	}
	try {
		await writeSecret(SECRET_BUNDLE_ACCOUNT, encoded);
		lastKnownBundle = encoded;
	} catch {
		// Keychain locked or storage full: nothing is stored, and the
		// blanked settings save below drops it. The cache stays as it
		// was, so the next save tries again, and the page warns.
		reportSaveFailure(KEY_SAVE_FAILURE_COPY);
	}
}
