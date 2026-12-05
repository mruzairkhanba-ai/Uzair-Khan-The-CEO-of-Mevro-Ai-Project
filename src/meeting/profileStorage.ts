import { MEETING_AGENTS } from './agentRegistry';
import type {
  AgentProfileImageMap,
  AgentSettingsMap,
  GeminiVoiceName,
  MeetingAgentId,
} from './types';

const DB_NAME = 'mevro_ai_meeting_profiles_v1';
const DB_VERSION = 1;
const STORE_AVATARS = 'agent_avatars';
const LS_AVATARS_KEY = 'mevro_meeting_agent_avatars_v1';
const LS_SETTINGS_KEY = 'mevro_meeting_agent_settings_v1';

const MAX_UPLOAD_BYTES = 5 * 1024 * 1024; // 5 MB source cap
const ALLOWED_MIME_TYPES = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp']);
const VALID_DATA_URL_REGEX = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/;
const VALID_VOICES = new Set<GeminiVoiceName>(['Puck', 'Charon', 'Kore', 'Fenrir', 'Zephyr']);
const VALID_AGENT_IDS = new Set<string>(MEETING_AGENTS.map((a) => a.id));

function isSafeImageDataUrl(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 600_000 && VALID_DATA_URL_REGEX.test(value);
}

/**
 * Validates binary file header magic bytes to confirm genuine JPG, PNG, or WEBP
 * images (rejects spoofed extensions, SVGs, or embedded scripts).
 */
async function hasValidImageMagicBytes(file: File): Promise<boolean> {
  const header = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  if (header.length < 12) return false;

  // JPEG: FF D8 FF
  const isJpeg = header[0] === 0xff && header[1] === 0xd8 && header[2] === 0xff;
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  const isPng =
    header[0] === 0x89 &&
    header[1] === 0x50 &&
    header[2] === 0x4e &&
    header[3] === 0x47 &&
    header[4] === 0x0d &&
    header[5] === 0x0a &&
    header[6] === 0x1a &&
    header[7] === 0x0a;
  // WEBP: RIFF....WEBP
  const isWebp =
    header[0] === 0x52 &&
    header[1] === 0x49 &&
    header[2] === 0x46 &&
    header[3] === 0x46 &&
    header[8] === 0x57 &&
    header[9] === 0x45 &&
    header[10] === 0x42 &&
    header[11] === 0x50;

  return isJpeg || isPng || isWebp;
}

/**
 * Validates, center-crops, and re-encodes an uploaded profile picture to a crisp
 * 256x256 square image via offscreen canvas (strips EXIF metadata & trailing bytes).
 */
export async function processProfileImageFile(file: File): Promise<string> {
  const lowerName = file.name.toLowerCase();
  const extOk = /\.(jpe?g|png|webp)$/i.test(lowerName);
  const mimeOk = ALLOWED_MIME_TYPES.has(file.type.toLowerCase());

  if (!mimeOk && !extOk) {
    throw new Error('Unsupported format. Please upload a JPG, JPEG, PNG, or WEBP image.');
  }
  if (file.size === 0 || file.size > MAX_UPLOAD_BYTES) {
    throw new Error('Image must be smaller than 5 MB.');
  }

  const magicOk = await hasValidImageMagicBytes(file);
  if (!magicOk) {
    throw new Error('This file does not appear to be a valid JPG, PNG, or WEBP image.');
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not decode the selected image file.'));
      el.src = objectUrl;
    });

    const targetSize = 256;
    const canvas = document.createElement('canvas');
    canvas.width = targetSize;
    canvas.height = targetSize;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Browser canvas is unavailable for image processing.');
    }

    // Center-crop to square
    const side = Math.min(img.naturalWidth || img.width, img.naturalHeight || img.height);
    const sx = Math.max(0, ((img.naturalWidth || img.width) - side) / 2);
    const sy = Math.max(0, ((img.naturalHeight || img.height) - side) / 2);

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, sx, sy, side, side, 0, 0, targetSize, targetSize);

    // Prefer WebP for compact crisp quality; fall back to JPEG
    let dataUrl = canvas.toDataURL('image/webp', 0.86);
    if (!dataUrl.startsWith('data:image/webp;base64,')) {
      dataUrl = canvas.toDataURL('image/jpeg', 0.88);
    }

    if (!isSafeImageDataUrl(dataUrl)) {
      throw new Error('Processed image exceeded safe size limits. Try a smaller photo.');
    }

    return dataUrl;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

function openProfileDb(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || !('indexedDB' in window)) {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const req = window.indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_AVATARS)) {
          db.createObjectStore(STORE_AVATARS);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

function readLocalStorageAvatars(): AgentProfileImageMap {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(LS_AVATARS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const safe: AgentProfileImageMap = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (VALID_AGENT_IDS.has(k) && isSafeImageDataUrl(v)) {
        safe[k as MeetingAgentId] = v;
      }
    }
    return safe;
  } catch {
    return {};
  }
}

function writeLocalStorageAvatars(map: AgentProfileImageMap): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(LS_AVATARS_KEY, JSON.stringify(map));
  } catch {
    // Quota exceeded on localStorage; IndexedDB still holds the authoritative copy
  }
}

export async function loadAllAgentProfileImages(): Promise<AgentProfileImageMap> {
  const result: AgentProfileImageMap = { ...readLocalStorageAvatars() };
  const db = await openProfileDb();
  if (!db) return result;

  try {
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_AVATARS, 'readonly');
      const store = tx.objectStore(STORE_AVATARS);
      const req = store.openCursor();
      req.onsuccess = () => {
        const cursor = req.result;
        if (cursor) {
          const key = String(cursor.key);
          if (VALID_AGENT_IDS.has(key) && isSafeImageDataUrl(cursor.value)) {
            result[key as MeetingAgentId] = cursor.value;
          }
          cursor.continue();
        } else {
          resolve();
        }
      };
      req.onerror = () => resolve();
    });
  } finally {
    db.close();
  }
  return result;
}

export async function saveAgentProfileImage(
  agentId: MeetingAgentId,
  dataUrl: string,
): Promise<void> {
  if (!VALID_AGENT_IDS.has(agentId) || !isSafeImageDataUrl(dataUrl)) {
    throw new Error('Invalid agent profile image data.');
  }

  const db = await openProfileDb();
  if (db) {
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_AVATARS, 'readwrite');
        tx.objectStore(STORE_AVATARS).put(dataUrl, agentId);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error || new Error('Failed to persist profile image.'));
      });
    } finally {
      db.close();
    }
  }

  const currentLs = readLocalStorageAvatars();
  currentLs[agentId] = dataUrl;
  writeLocalStorageAvatars(currentLs);
}

export async function removeAgentProfileImage(agentId: MeetingAgentId): Promise<void> {
  if (!VALID_AGENT_IDS.has(agentId)) return;

  const db = await openProfileDb();
  if (db) {
    try {
      await new Promise<void>((resolve) => {
        const tx = db.transaction(STORE_AVATARS, 'readwrite');
        tx.objectStore(STORE_AVATARS).delete(agentId);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      });
    } finally {
      db.close();
    }
  }

  const currentLs = readLocalStorageAvatars();
  delete currentLs[agentId];
  writeLocalStorageAvatars(currentLs);
}

export function loadPersistedAgentSettings(defaults: AgentSettingsMap): AgentSettingsMap {
  if (typeof window === 'undefined') return defaults;
  try {
    const raw = window.localStorage.getItem(LS_SETTINGS_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return defaults;

    const merged: AgentSettingsMap = { ...defaults };
    for (const agent of MEETING_AGENTS) {
      const item = parsed[agent.id];
      if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
      const rec = item as Record<string, unknown>;
      const enabled = typeof rec.enabled === 'boolean' ? rec.enabled : defaults[agent.id].enabled;
      const voiceName =
        typeof rec.voiceName === 'string' && VALID_VOICES.has(rec.voiceName as GeminiVoiceName)
          ? (rec.voiceName as GeminiVoiceName)
          : defaults[agent.id].voiceName;
      const aliases = Array.isArray(rec.aliases)
        ? rec.aliases
            .filter((a): a is string => typeof a === 'string' && a.trim().length >= 2)
            .map((a) => a.trim().toLowerCase().slice(0, 40))
            .slice(0, 14)
        : defaults[agent.id].aliases;

      merged[agent.id] = {
        enabled,
        voiceName,
        aliases: aliases.length > 0 ? aliases : defaults[agent.id].aliases,
      };
    }
    return merged;
  } catch {
    return defaults;
  }
}

export function persistAgentSettings(settings: AgentSettingsMap): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(LS_SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage quota errors gracefully
  }
}
