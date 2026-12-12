import type { Wallet } from "@mahjong/shared-types";

export interface WalletStorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

const walletStorageKey = "mahjong-party-wallet";

function keyFor(ownerId?: string | null): string {
  return ownerId ? `${walletStorageKey}:${ownerId}` : walletStorageKey;
}

export function loadStoredWallet(storage: WalletStorageLike | undefined, ownerId?: string | null): Wallet | null {
  if (!storage) {
    return null;
  }

  const raw = storage.getItem(keyFor(ownerId));
  if (!raw) {
    return null;
  }

  try {
    const parsed = JSON.parse(raw) as Partial<Wallet>;
    if (!isValidCurrency(parsed.coins) || !isValidCurrency(parsed.gems)) {
      return null;
    }

    return { coins: parsed.coins, gems: parsed.gems };
  } catch {
    return null;
  }
}

export function saveStoredWallet(storage: WalletStorageLike | undefined, wallet: Wallet, ownerId?: string | null): void {
  if (!storage) {
    return;
  }

  storage.setItem(keyFor(ownerId), JSON.stringify(wallet));
}

function isValidCurrency(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0;
}