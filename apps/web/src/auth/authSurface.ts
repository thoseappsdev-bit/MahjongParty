export type AuthLaunchSurface = "web" | "telegram" | "discord";

export interface AuthSurfaceLocationLike {
  search?: string;
  hash?: string;
}

const storageKeyPrefix = "mahjong-party-auth";

export function detectAuthLaunchSurface(
  location: AuthSurfaceLocationLike = runtimeLocation(),
  hasTelegramWebApp = runtimeHasTelegramWebApp(),
): AuthLaunchSurface {
  const search = location.search ?? "";
  const hash = location.hash ?? "";
  const searchParams = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
  const hashParams = new URLSearchParams(hash.startsWith("#") ? hash.slice(1) : hash);

  if (searchParams.has("frame_id") && searchParams.has("instance_id") && searchParams.has("platform")) {
    return "discord";
  }

  if (
    hasTelegramWebApp ||
    searchParams.has("tgWebAppData") ||
    searchParams.has("tgWebAppPlatform") ||
    hashParams.has("tgWebAppData") ||
    hashParams.has("tgWebAppPlatform")
  ) {
    return "telegram";
  }

  return "web";
}

export function supabaseAuthStorageKey(surface: AuthLaunchSurface = detectAuthLaunchSurface()): string {
  return `${storageKeyPrefix}:${surface}`;
}

function runtimeLocation(): AuthSurfaceLocationLike {
  if (typeof globalThis.location === "undefined") {
    return {};
  }
  return { search: globalThis.location.search, hash: globalThis.location.hash };
}

function runtimeHasTelegramWebApp(): boolean {
  const maybeGlobal = globalThis as typeof globalThis & { Telegram?: { WebApp?: unknown } };
  return Boolean(maybeGlobal.Telegram?.WebApp);
}