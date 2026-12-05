export type VoiceSurface = 'website' | 'phone';
export type VoiceProvider = 'openai' | 'sarvam';

export interface VoiceFeatureFlags {
  testMode: boolean;
  websiteEnabled: boolean;
  phoneEnabled: boolean;
  openaiEnabled: boolean;
  sarvamEnabled: boolean;
}

type Environment = Record<string, string | undefined>;

export function readVoiceFeatureFlags(env: Environment = process.env): VoiceFeatureFlags {
  const testMode = env.NEXORA_VOICE_TEST_MODE === 'true';
  return {
    testMode,
    websiteEnabled: testMode && env.NEXORA_VOICE_WEBSITE_ENABLED === 'true',
    phoneEnabled: testMode && env.NEXORA_VOICE_PHONE_ENABLED === 'true',
    openaiEnabled: testMode && env.NEXORA_VOICE_OPENAI_ENABLED === 'true',
    sarvamEnabled: testMode && env.NEXORA_VOICE_SARVAM_ENABLED === 'true',
  };
}

export function isVoiceSurfaceEnabled(surface: VoiceSurface, env: Environment = process.env): boolean {
  const flags = readVoiceFeatureFlags(env);
  return flags.testMode && (surface === 'website' ? flags.websiteEnabled : flags.phoneEnabled);
}

export function isVoiceProviderEnabled(provider: VoiceProvider, env: Environment = process.env): boolean {
  const flags = readVoiceFeatureFlags(env);
  return flags.testMode && (provider === 'openai' ? flags.openaiEnabled : flags.sarvamEnabled);
}

export function isAnyVoiceSurfaceEnabled(env: Environment = process.env): boolean {
  const flags = readVoiceFeatureFlags(env);
  return flags.testMode && (flags.websiteEnabled || flags.phoneEnabled);
}

export function isVoiceSalonAllowed(slug: string, env: Environment = process.env): boolean {
  const allowed = (env.NEXORA_VOICE_TEST_SALON_SLUGS || '')
    .split(',')
    .map((value) => value.trim().toLowerCase())
    .filter(Boolean);
  return /^[a-z0-9][a-z0-9-]{1,79}$/.test(slug) && allowed.includes(slug.toLowerCase());
}

/**
 * Do not publish the Sarvam browser provider until its official package is
 * pinned in package.json/package-lock.json and the SDK contract tests pass.
 */
export function isSarvamBrowserSdkReady(env: Environment = process.env): boolean {
  return env.NEXORA_VOICE_TEST_MODE === 'true'
    && env.NEXORA_VOICE_SARVAM_ENABLED === 'true'
    && env.NEXORA_VOICE_SARVAM_BROWSER_SDK_READY === 'true';
}
