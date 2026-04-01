/**
 * Context routing — assembles the messages array passed to the AI.
 *
 * Context sources (in order, oldest first):
 *  1. Extra context nodes manually wired by the user (customContextNodeIds)
 *  2. The ancestor chain of the parent node (standard conversation history)
 *  3. The new question
 */

import { ConversationNode } from '../types';

/** Walk parentNodeId links from `nodeId` all the way to the root. */
export function getAncestorChain(
  nodeId: string,
  nodes: Record<string, ConversationNode>,
): ConversationNode[] {
  const chain: ConversationNode[] = [];
  let currentId: string | null = nodeId;
  const visited = new Set<string>();

  while (currentId !== null) {
    if (visited.has(currentId)) break;
    visited.add(currentId);
    const node: ConversationNode | undefined = nodes[currentId];
    if (!node) break;
    chain.unshift(node);
    currentId = node.parentNodeId;
  }

  return chain;
}

export interface ClaudeMessage {
  role: 'user' | 'assistant';
  content: string;
}

/**
 * Build the messages array for the AI.
 *
 * @param ancestorChain  Standard conversation history (root → parent).
 * @param newQuestion    The question being asked right now.
 * @param extraContext   Additional nodes wired via custom connections
 *                       (prepended as background context, deduplicated).
 */
export function buildMessages(
  ancestorChain: ConversationNode[],
  newQuestion: string,
  extraContext: ConversationNode[] = [],
): ClaudeMessage[] {
  const messages: ClaudeMessage[] = [];
  const seen = new Set<string>();

  // 1. Extra/custom context nodes (skip if already in ancestor chain)
  const ancestorIds = new Set(ancestorChain.map(n => n.id));
  for (const node of extraContext) {
    if (seen.has(node.id) || ancestorIds.has(node.id)) continue;
    if (!node.question || node.isLoading) continue;
    seen.add(node.id);
    messages.push({ role: 'user',      content: node.question });
    messages.push({ role: 'assistant', content: node.answer || '…' });
  }

  // 2. Ancestor chain
  for (const node of ancestorChain) {
    if (!node.question) continue;
    messages.push({ role: 'user', content: node.question });
    if (node.answer && !node.isLoading) {
      messages.push({ role: 'assistant', content: node.answer });
    }
  }

  // 3. New question
  messages.push({ role: 'user', content: newQuestion });
  return messages;
}
