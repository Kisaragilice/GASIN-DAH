/**
 * Titik masuk tunggal Construction Knowledge Engine untuk dipakai agen,
 * orkestrator, route, atau skrip.
 */
export {
  KnowledgeEngine, KnowledgeNotReadyError, getKnowledgeEngine, resetKnowledgeEngine,
  detectIntent, formatContext, parseAhspText, INTENTS,
} from './retrieve.js';
export { buildKnowledgeIndex } from './build.js';
export { createEmbedder, isLocalModelAvailable } from './embedder.js';
export { CATEGORIES } from './dataset.js';
