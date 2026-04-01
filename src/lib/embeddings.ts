/**
 * Lightweight TF-IDF bag-of-words embeddings — no external model needed.
 *
 * Strategy:
 *  1. Maintain a global vocabulary that grows as new text arrives.
 *  2. Represent each text as a normalized term-frequency vector over that vocab.
 *  3. Branch aggregate = average of its node vectors (re-normalized).
 *  4. Similarity = cosine similarity between two normalized vectors.
 *
 * Vectors are NOT persisted. On app startup, call buildVocab() with all
 * stored node texts to reconstruct the vocabulary before doing any similarity.
 */

// Common English stop words to ignore
const STOPWORDS = new Set([
  'the', 'a', 'an', 'is', 'it', 'in', 'on', 'at', 'to', 'for', 'of',
  'and', 'or', 'but', 'i', 'you', 'he', 'she', 'we', 'they', 'me',
  'him', 'her', 'us', 'them', 'my', 'your', 'his', 'our', 'their', 'its',
  'what', 'how', 'why', 'when', 'where', 'who', 'which', 'this', 'that',
  'these', 'those', 'be', 'am', 'are', 'was', 'were', 'has', 'have', 'had',
  'do', 'does', 'did', 'will', 'would', 'could', 'should', 'can', 'may',
  'might', 'with', 'as', 'by', 'from', 'about', 'into', 'not', 'no',
  'so', 'if', 'then', 'than', 'also', 'just', 'very', 'much', 'some',
  'any', 'all', 'each', 'every', 'more', 'most', 'other', 'such',
  'only', 'own', 'same', 'too', 'well', 'even', 'still', 'get', 'go',
  'make', 'know', 'take', 'come', 'think', 'look', 'want', 'give', 'use',
  'find', 'tell', 'ask', 'seem', 'feel', 'try', 'leave', 'call', 'keep',
]);

// Global word-to-index mapping (grows monotonically as new text is seen)
const vocabulary = new Map<string, number>();

/**
 * Tokenize text into lowercase words/Chinese characters.
 * Strips punctuation, removes stop words and single-char English tokens.
 */
export function tokenize(text: string): string[] {
  const tokens: string[] = [];

  // Chinese characters: treat each as its own token
  const chineseChars = text.match(/[\u4e00-\u9fff]/g) ?? [];
  tokens.push(...chineseChars);

  // English/numeric words
  const words = text
    .toLowerCase()
    .replace(/[\u4e00-\u9fff]/g, ' ') // remove already-handled CJK
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(w => w.length > 1 && !STOPWORDS.has(w));
  tokens.push(...words);

  return tokens;
}

/** Extend the global vocabulary with tokens from the given texts. */
export function buildVocab(texts: string[]): void {
  for (const text of texts) {
    for (const token of tokenize(text)) {
      if (!vocabulary.has(token)) {
        vocabulary.set(token, vocabulary.size);
      }
    }
  }
}

/** Current vocabulary size (for diagnostics). */
export function vocabSize(): number {
  return vocabulary.size;
}

/**
 * Compute a normalized TF vector for `text` using the current vocabulary.
 * Unknown tokens are ignored (they won't affect cosine similarity).
 */
export function computeVector(text: string): number[] {
  const dim = vocabulary.size;
  if (dim === 0) return [];

  const vec = new Array<number>(dim).fill(0);
  for (const token of tokenize(text)) {
    const idx = vocabulary.get(token);
    if (idx !== undefined) vec[idx]++;
  }
  return normalizeVec(vec);
}

/** L2-normalize a vector in place and return it. */
function normalizeVec(vec: number[]): number[] {
  const mag = Math.sqrt(vec.reduce((s, v) => s + v * v, 0));
  if (mag === 0) return vec;
  return vec.map(v => v / mag);
}

/**
 * Cosine similarity between two (already-normalized) vectors.
 * Returns a value in [0, 1].
 */
export function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length === 0 || b.length === 0) return 0;
  const len = Math.min(a.length, b.length);
  let dot = 0;
  for (let i = 0; i < len; i++) dot += a[i] * b[i];
  return Math.max(0, Math.min(1, dot));
}

/**
 * Compute the aggregate vector for a branch by averaging its node vectors.
 * Call buildVocab() on the texts first to ensure coverage.
 */
export function computeBranchVector(nodeTexts: string[]): number[] {
  if (nodeTexts.length === 0) return [];
  buildVocab(nodeTexts); // ensure vocab is current

  const vecs = nodeTexts
    .map(t => computeVector(t))
    .filter(v => v.some(x => x !== 0));

  if (vecs.length === 0) return [];

  const dim = vecs[0].length;
  const avg = new Array<number>(dim).fill(0);
  for (const v of vecs) {
    for (let i = 0; i < dim; i++) avg[i] += v[i] / vecs.length;
  }
  return normalizeVec(avg);
}
