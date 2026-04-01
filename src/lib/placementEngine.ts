/**
 * Placement engine: given a new user question, find the best branch/node
 * to attach it to based on cosine similarity of TF-IDF embeddings.
 *
 * Algorithm:
 *  1. Build / refresh vocab from all existing node texts.
 *  2. Compute query vector.
 *  3. For each branch, compute aggregate vector and cosine similarity.
 *  4. If max similarity ≥ THRESHOLD → enter that branch, find best node within it.
 *  5. Otherwise → suggest creating a new tree.
 */

import { ConversationNode, Branch, Tree, PlacementSuggestion } from '../types';
import {
  buildVocab,
  computeVector,
  computeBranchVector,
  cosineSimilarity,
} from './embeddings';

/** Minimum branch-level similarity required to reuse an existing tree. */
const BRANCH_THRESHOLD = 0.6;

export function findPlacement(
  question: string,
  nodes: Record<string, ConversationNode>,
  branches: Record<string, Branch>,
  _trees: Record<string, Tree>,
): PlacementSuggestion {
  const branchList = Object.values(branches).filter(b => b.nodeIds.length > 0);

  // No existing content → always create a new tree
  if (branchList.length === 0) {
    return { targetBranchId: null, targetNodeId: null, similarity: 0, isNewTree: true };
  }

  // Build vocab from all stored text + the new question so vectors are comparable
  const allTexts = Object.values(nodes).map(n => `${n.question} ${n.answer}`);
  buildVocab([question, ...allTexts]);

  const queryVec = computeVector(question);
  if (queryVec.length === 0 || queryVec.every(v => v === 0)) {
    return { targetBranchId: null, targetNodeId: null, similarity: 0, isNewTree: true };
  }

  // ── Step 1: find the most similar branch ─────────────────────────────────
  let bestBranch: Branch | null = null;
  let bestBranchSim = 0;

  for (const branch of branchList) {
    const nodeTexts = branch.nodeIds
      .map(id => nodes[id])
      .filter(Boolean)
      .map(n => `${n.question} ${n.answer}`);

    const branchVec = computeBranchVector(nodeTexts);
    if (branchVec.length === 0) continue;

    const sim = cosineSimilarity(queryVec, branchVec);
    if (sim > bestBranchSim) {
      bestBranchSim = sim;
      bestBranch = branch;
    }
  }

  if (!bestBranch || bestBranchSim < BRANCH_THRESHOLD) {
    return {
      targetBranchId: null,
      targetNodeId: null,
      similarity: bestBranchSim,
      isNewTree: true,
    };
  }

  // ── Step 2: within the winning branch, find the most similar individual node ──
  let bestNodeId: string | null = null;
  let bestNodeSim = -1;

  for (const nodeId of bestBranch.nodeIds) {
    const node = nodes[nodeId];
    if (!node) continue;
    const nodeVec = computeVector(`${node.question} ${node.answer}`);
    const sim = cosineSimilarity(queryVec, nodeVec);
    if (sim > bestNodeSim) {
      bestNodeSim = sim;
      bestNodeId = nodeId;
    }
  }

  // Fallback: last node in branch (most recent context)
  if (!bestNodeId) {
    bestNodeId = bestBranch.nodeIds[bestBranch.nodeIds.length - 1] ?? null;
  }

  return {
    targetBranchId: bestBranch.id,
    targetNodeId: bestNodeId,
    similarity: bestBranchSim,
    isNewTree: false,
  };
}

/**
 * Compute pairwise branch-to-branch similarities.
 * Used by BoardView to draw cross-branch connection lines.
 * Returns pairs where similarity ≥ minSim.
 */
export function crossBranchSimilarities(
  branches: Record<string, Branch>,
  nodes: Record<string, ConversationNode>,
  minSim = 0.4,
): Array<{ branchA: string; branchB: string; similarity: number }> {
  const branchList = Object.values(branches).filter(b => b.nodeIds.length > 0);
  const result: Array<{ branchA: string; branchB: string; similarity: number }> = [];

  // Precompute vectors
  const vecs = new Map<string, number[]>();
  for (const branch of branchList) {
    const texts = branch.nodeIds
      .map(id => nodes[id])
      .filter(Boolean)
      .map(n => `${n.question} ${n.answer}`);
    vecs.set(branch.id, computeBranchVector(texts));
  }

  for (let i = 0; i < branchList.length; i++) {
    for (let j = i + 1; j < branchList.length; j++) {
      const a = branchList[i];
      const b = branchList[j];
      if (a.treeId === b.treeId) continue; // only cross-tree edges
      const va = vecs.get(a.id) ?? [];
      const vb = vecs.get(b.id) ?? [];
      const sim = cosineSimilarity(va, vb);
      if (sim >= minSim) result.push({ branchA: a.id, branchB: b.id, similarity: sim });
    }
  }

  return result;
}
