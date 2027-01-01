export interface SecurityHeaderOptions {
  upgradeInsecureRequests?: boolean;
  allowSameOriginFraming?: boolean;
  allowDograhWidget?: boolean;
  allowHomepageVoiceFrame?: boolean;
  allowBuilderVoiceFrame?: boolean;
  allowBookingVoiceFrame?: boolean;
  allowMicrophone?: boolean;
  allowOpenAIRealtime?: boolean;
  allowSarvamRealtime?: boolean;
  allowOfflineSupabasePreview?: boolean;
}

export function isDograhLandingRequest(rawUrl: string | URL, hostname: string, method?: string, allowPublicTenant?: boolean): boolean;
export function isFrameableRootRequest(rawUrl: string | URL, method?: string): boolean;
export function isDograhLandingRequest(rawUrl: string | URL, hostname: string, method?: string): boolean;
export function contentSecurityPolicy(options?: SecurityHeaderOptions): string;
export const PERMISSIONS_POLICY: string;
export const HSTS_VALUE: string;
export function securityHeaders(options?: SecurityHeaderOptions): Record<string, string>;

export function isKhushiBuilderVoiceRequest(rawUrl: string | URL, hostname: string, method?: string): boolean;


export function isBuilderVoiceFrameRequest(rawUrl:string|URL,hostname:string,method?:string):boolean;

export function isBookingVoiceFrameRequest(rawUrl:string|URL,hostname:string,method?:string):boolean;
