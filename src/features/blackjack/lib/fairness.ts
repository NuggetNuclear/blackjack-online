// ========================
// Verifiable shuffle primitives
// ========================
// Every value is a lowercase hex string and every hash is SHA-256 over UTF-8
// text, so a revealed shoe can be recomputed with any other tool.
// @noble/hashes is used instead of crypto.subtle because the game engine is
// synchronous and subtle is missing on plain-http LAN origins.

import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js';

/** A joint draw. The host is bound to `commit` and to the contributor list
 *  before any contributor reveals a seed. */
export interface ShoeDraw {
  id: string;
  /** sha256 of the host secret, which stays private until the shoe ends. */
  commit: string;
  /** Seat id -> sha256 of that player's seed. */
  contributors: Record<string, string>;
  /** Seat id -> revealed seed. */
  seeds: Record<string, string>;
}

export interface RevealedShoe {
  drawId: string;
  secret: string;
}

export function hashText(text: string): string {
  return bytesToHex(sha256(utf8ToBytes(text)));
}

export function randomHex(bytes: number): string {
  return bytesToHex(crypto.getRandomValues(new Uint8Array(bytes)));
}

export function isDrawPending(draw: ShoeDraw | null | undefined): boolean {
  return !!draw && Object.keys(draw.contributors).some((id) => !draw.seeds[id]);
}

/** Key that fixes the whole shoe: draw id, host secret, then every seed by seat id. */
export function drawKey(draw: ShoeDraw, secret: string): string {
  const seeds = Object.keys(draw.contributors).toSorted().map((id) => `${id}:${draw.seeds[id]}`);
  return hashText(['blackjack-shoe-v1', draw.id, secret, ...seeds].join('|'));
}

/** Uniform integers from sha256(`key:0`), sha256(`key:1`)... read as big-endian
 *  uint32 values, with rejection sampling to avoid modulo bias. */
export function keyedRandomInt(key: string): (maxExclusive: number) => number {
  let counter = 0;
  let words: number[] = [];
  return (maxExclusive) => {
    const limit = Math.floor(0x1_0000_0000 / maxExclusive) * maxExclusive;
    for (;;) {
      if (!words.length) {
        const block = hashText(`${key}:${counter++}`);
        words = Array.from({ length: 8 }, (_, i) => Number.parseInt(block.slice(i * 8, i * 8 + 8), 16));
      }
      const word = words.shift()!;
      if (word < limit) return word % maxExclusive;
    }
  };
}
