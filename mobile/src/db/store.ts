import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/op-sqlite";
import * as Crypto from "expo-crypto";
import { isSQLCipher, open } from "@op-engineering/op-sqlite";

import {
  initialOnboarding,
  normalizeOnboarding,
  type OnboardingSnapshot,
} from "@/features/onboarding";
import { getSecret, setSecret, SECURE_KEYS } from "@/lib/secure-storage";

import { adaptClientForDrizzle } from "./drizzle-client";
import { applyLocalMigrations } from "./migrator";
import { onboardingState, profiles, schema } from "./schema";
import type { LocalProfile, LocalStore } from "./types";

const DB_NAME = "marketologai.db";
const DB_KEY_PATTERN = /^[0-9a-f]{64}$/;

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function getOrCreateDbKey(): Promise<string> {
  const existing = await getSecret(SECURE_KEYS.dbKey);
  if (existing && DB_KEY_PATTERN.test(existing)) return existing;
  const created = bytesToHex(Crypto.getRandomBytes(32));
  await setSecret(SECURE_KEYS.dbKey, created);
  return created;
}

async function createNativeStore(): Promise<LocalStore> {
  if (!isSQLCipher()) {
    throw new Error(
      "В этой сборке недоступно шифрование базы (SQLCipher). Установите APK, собранный в CI.",
    );
  }
  const encryptionKey = await getOrCreateDbKey();
  const client = open({ name: DB_NAME, encryptionKey });
  await client.execute("PRAGMA foreign_keys = ON");
  await applyLocalMigrations(client);

  const db = drizzle(adaptClientForDrizzle(client), { schema });

  const store: LocalStore = {
    encrypted: true,

    async getOnboarding(): Promise<OnboardingSnapshot> {
      const row = await db
        .select()
        .from(onboardingState)
        .where(eq(onboardingState.id, 1))
        .get();
      if (!row) return initialOnboarding();
      let completedSteps: unknown = [];
      try {
        completedSteps = JSON.parse(row.completedSteps);
      } catch {
        completedSteps = [];
      }
      return normalizeOnboarding({
        currentStep: row.currentStep,
        completedSteps,
        completed: row.completed,
      });
    },

    async saveOnboarding(snapshot: OnboardingSnapshot): Promise<void> {
      const now = Date.now();
      const values = {
        currentStep: snapshot.currentStep,
        completedSteps: JSON.stringify(snapshot.completedSteps),
        completed: snapshot.completed,
        updatedAt: now,
      };
      await db
        .insert(onboardingState)
        .values({ id: 1, ...values })
        .onConflictDoUpdate({ target: onboardingState.id, set: values });
    },

    async getProfile(): Promise<LocalProfile | null> {
      const row = await db.select().from(profiles).where(eq(profiles.id, 1)).get();
      if (!row) return null;
      return {
        displayName: row.displayName,
        role: row.role,
        updatedAt: row.updatedAt,
      };
    },

    async saveProfile(profile): Promise<void> {
      const now = Date.now();
      await db
        .insert(profiles)
        .values({
          id: 1,
          displayName: profile.displayName,
          role: profile.role,
          createdAt: now,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: profiles.id,
          set: {
            displayName: profile.displayName,
            role: profile.role,
            updatedAt: now,
          },
        });
    },

    async resetOnboarding(): Promise<void> {
      await store.saveOnboarding(initialOnboarding());
    },

    async close(): Promise<void> {
      await client.closeAsync();
    },
  };

  return store;
}

let storePromise: Promise<LocalStore> | null = null;

export function getLocalStore(): Promise<LocalStore> {
  if (!storePromise) {
    storePromise = createNativeStore().catch((error: unknown) => {
      storePromise = null;
      throw error;
    });
  }
  return storePromise;
}
