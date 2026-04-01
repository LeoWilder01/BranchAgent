/**
 * Global Zustand store — new direct-placement flow.
 *
 * Flow (no modal):
 *  sendMessage(question, userParentNodeId, isFork?)
 *    → creates node immediately with isLoading=true
 *    → computes aiPlacementNodeId (B-line) synchronously
 *    → calls AI in background; patches node with answer when done
 *
 * Persisted: nodes, branches, trees, apiKey, provider, model, viewMode
 * NOT persisted: lastAddedNodeId, error (ephemeral signals)
 */

import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';

import {
  ConversationNode,
  Branch,
  Tree,
  ViewMode,
  PlacementSuggestion,
} from '../types';
import { findPlacement } from '../lib/placementEngine';
import { buildVocab } from '../lib/embeddings';
import { callAI, Provider, DEFAULT_MODELS } from '../lib/claudeClient';
import { getAncestorChain, buildMessages } from '../lib/contextRouter';

function uid(): string { return crypto.randomUUID(); }

function isLeafOfBranch(nodeId: string, branch: Branch): boolean {
  return branch.nodeIds[branch.nodeIds.length - 1] === nodeId;
}

// ── Store interface ───────────────────────────────────────────────────────────

interface TreeStore {
  // Persisted
  nodes:       Record<string, ConversationNode>;
  branches:    Record<string, Branch>;
  trees:       Record<string, Tree>;
  apiKey:      string;
  provider:    Provider;
  model:       string;
  viewMode:    ViewMode;
  branchOrder: string[];   // user-defined column ordering (array of branchIds)

  // Ephemeral
  lastAddedNodeId: string | null;
  error: string | null;

  // Settings
  setApiKey:      (key: string) => void;
  setProvider:    (p: Provider) => void;
  setModel:       (m: string) => void;
  setViewMode:    (mode: ViewMode) => void;
  setBranchOrder: (order: string[]) => void;
  clearError:     () => void;

  /**
   * The single entry point for all new messages.
   *
   * @param question          The user's text.
   * @param userParentNodeId  The node the user placed this under (null = new tree).
   * @param isFork            Force a new branch even if parent is the current leaf.
   */
  sendMessage: (
    question: string,
    userParentNodeId: string | null,
    isFork?: boolean,
  ) => Promise<void>;

  /** Add a manual context connection: `fromNodeId` will be prepended to
   *  `toNodeId`'s context when the AI is called for its children. */
  addCustomConnection: (fromNodeId: string, toNodeId: string) => void;
  removeCustomConnection: (fromNodeId: string, toNodeId: string) => void;

  /** Rebuild embedding vocab from stored texts (call once on mount). */
  initVocab: () => void;
}

// ── Implementation ────────────────────────────────────────────────────────────

export const useTreeStore = create<TreeStore>()(
  persist(
    (set, get) => ({
      nodes:       {},
      branches:    {},
      trees:       {},
      apiKey:      '',
      provider:    'anthropic' as Provider,
      model:       DEFAULT_MODELS['anthropic'],
      viewMode:    'user',
      branchOrder: [],
      lastAddedNodeId: null,
      error: null,

      setApiKey:      (key)   => set({ apiKey: key }),
      setProvider:    (p)     => set({ provider: p, model: DEFAULT_MODELS[p] }),
      setModel:       (m)     => set({ model: m }),
      setViewMode:    (mode)  => set({ viewMode: mode }),
      setBranchOrder: (order) => set({ branchOrder: order }),
      clearError:     ()      => set({ error: null }),

      initVocab: () => {
        const texts = Object.values(get().nodes).map(n => `${n.question} ${n.answer}`);
        if (texts.length > 0) buildVocab(texts);
      },

      // ── Core message flow ─────────────────────────────────────────────────
      sendMessage: async (question, userParentNodeId, isFork = false) => {
        const { nodes, branches, trees, apiKey, provider, model } = get();

        // ── 1. Determine tree + branch ──────────────────────────────────────
        let treeId:   string;
        let branchId: string;

        if (userParentNodeId === null) {
          // Brand-new tree
          treeId   = uid();
          branchId = uid();
          set(s => ({
            trees: {
              ...s.trees,
              [treeId]: { id: treeId, branchIds: [branchId], rootNodeId: null, createdAt: Date.now() },
            },
            branches: {
              ...s.branches,
              [branchId]: { id: branchId, treeId, nodeIds: [] },
            },
          }));
        } else {
          const parentNode = nodes[userParentNodeId];
          if (!parentNode) return;

          treeId = parentNode.treeId;
          const parentBranch = branches[parentNode.branchId];
          const parentIsLeaf = parentBranch
            ? isLeafOfBranch(userParentNodeId, parentBranch)
            : true;

          if (parentIsLeaf && !isFork) {
            // Extend existing branch
            branchId = parentNode.branchId;
          } else {
            // Fork: new branch in the same tree
            branchId = uid();
            set(s => ({
              branches: {
                ...s.branches,
                [branchId]: { id: branchId, treeId, nodeIds: [] },
              },
              trees: {
                ...s.trees,
                [treeId]: {
                  ...s.trees[treeId],
                  branchIds: [...s.trees[treeId].branchIds, branchId],
                },
              },
            }));
          }
        }

        // ── 2. Compute AI placement (B-line) ────────────────────────────────
        const freshState = get();
        const aiSuggestion: PlacementSuggestion = findPlacement(
          question,
          freshState.nodes,
          freshState.branches,
          freshState.trees,
        );
        const aiPlacementNodeId = aiSuggestion.isNewTree ? null : aiSuggestion.targetNodeId;

        // ── 3. Create node immediately (isLoading = true) ───────────────────
        const nodeId = uid();
        const newNode: ConversationNode = {
          id:                   nodeId,
          question,
          answer:               '',
          isLoading:            true,
          parentNodeId:         userParentNodeId,
          userPlacementNodeId:  userParentNodeId,
          aiPlacementNodeId,
          branchId,
          treeId,
          timestamp:            Date.now(),
          customContextNodeIds: [],
        };

        set(s => {
          const updatedBranch: Branch = {
            ...s.branches[branchId],
            nodeIds: [...(s.branches[branchId]?.nodeIds ?? []), nodeId],
          };
          const updatedTree: Tree = s.trees[treeId]?.rootNodeId
            ? s.trees[treeId]
            : { ...s.trees[treeId], rootNodeId: nodeId };

          return {
            nodes:           { ...s.nodes, [nodeId]: newNode },
            branches:        { ...s.branches, [branchId]: updatedBranch },
            trees:           { ...s.trees, [treeId]: updatedTree },
            lastAddedNodeId: nodeId,
          };
        });

        // ── 4. Call AI asynchronously ───────────────────────────────────────
        try {
          const cur = get();
          const ancestors = userParentNodeId
            ? getAncestorChain(userParentNodeId, cur.nodes)
            : [];

          // Gather custom context nodes referenced anywhere in the ancestor chain
          const extraContext = ancestors
            .flatMap(n => (n.customContextNodeIds ?? []).map(cid => cur.nodes[cid]))
            .filter((n): n is ConversationNode => !!n && !n.isLoading);

          const messages = buildMessages(ancestors, question, extraContext);
          const answer   = await callAI(messages, apiKey, provider, model);

          set(s => ({
            nodes: {
              ...s.nodes,
              [nodeId]: { ...s.nodes[nodeId], answer, isLoading: false },
            },
          }));
        } catch (err) {
          set(s => ({
            nodes: {
              ...s.nodes,
              [nodeId]: {
                ...s.nodes[nodeId],
                answer:    `⚠ ${(err as Error).message}`,
                isLoading: false,
              },
            },
            error: (err as Error).message,
          }));
        }
      },

      // ── Custom context connections ────────────────────────────────────────
      addCustomConnection: (fromNodeId, toNodeId) => {
        set(s => {
          const node = s.nodes[toNodeId];
          if (!node) return s;
          if ((node.customContextNodeIds ?? []).includes(fromNodeId)) return s;
          return {
            nodes: {
              ...s.nodes,
              [toNodeId]: {
                ...node,
                customContextNodeIds: [...(node.customContextNodeIds ?? []), fromNodeId],
              },
            },
          };
        });
      },

      removeCustomConnection: (fromNodeId, toNodeId) => {
        set(s => {
          const node = s.nodes[toNodeId];
          if (!node) return s;
          return {
            nodes: {
              ...s.nodes,
              [toNodeId]: {
                ...node,
                customContextNodeIds: (node.customContextNodeIds ?? []).filter(id => id !== fromNodeId),
              },
            },
          };
        });
      },
    }),

    {
      name: 'tree-agent-v2',
      storage: createJSONStorage(() => localStorage),
      partialize: (s) => ({
        nodes:       s.nodes,
        branches:    s.branches,
        trees:       s.trees,
        apiKey:      s.apiKey,
        provider:    s.provider,
        model:       s.model,
        viewMode:    s.viewMode,
        branchOrder: s.branchOrder,
      }),
    },
  ),
);
