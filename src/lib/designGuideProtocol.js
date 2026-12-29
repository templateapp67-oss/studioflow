/** Shared scope and strict capacity limits for consented redacted design frames. */
export const MAX_DESIGN_FRAME_CHARS=96000;
export const MAX_DESIGN_FRAME_EDGE=768;
export function isDesignGuideStage(stage) {
 return typeof stage==='string'&&['business','template','brand','about','services','team','gallery','sections','seo','offers','loyalty','policies','review','preview','publish'].includes(stage);
}
