import type { OnboardingSnapshot } from "@/features/onboarding";

export type LocalProfile = {
  displayName: string;
  role: string;
  updatedAt: number;
};

export interface LocalStore {
  /** True only when the database is actually encrypted with SQLCipher. */
  readonly encrypted: boolean;
  getOnboarding(): Promise<OnboardingSnapshot>;
  saveOnboarding(snapshot: OnboardingSnapshot): Promise<void>;
  getProfile(): Promise<LocalProfile | null>;
  saveProfile(profile: { displayName: string; role: string }): Promise<void>;
  resetOnboarding(): Promise<void>;
  close(): Promise<void>;
}
