/**
 * Core data types for TreeAgent.
 *
 * Hierarchy: Board → Tree → Branch → Node
 */

export interface ConversationNode {
  id: string;
  question: string;
  /** Empty string while the AI is generating the response. */
  answer: string;
  /** True while waiting for the AI reply. */
  isLoading: boolean;

  /**
   * Structural parent used for context generation AND as the default
   * source of truth for history.  Equals userPlacementNodeId (the node
   * the user actually typed under).
   */
  parentNodeId: string | null;

  /** The node the user chose as parent (drives A-line / "User" layout). */
  userPlacementNodeId: string | null;

  /** The node the AI embedding engine suggested (drives B-line / "AI" layout). */
  aiPlacementNodeId: string | null;

  branchId: string;
  treeId: string;
  timestamp: number;

  /**
   * IDs of nodes manually connected via the left-side handle.
   * These nodes are prepended to the context sent to the AI.
   */
  customContextNodeIds: string[];
}

export interface Branch {
  id: string;
  treeId: string;
  nodeIds: string[];
  /** Not persisted — recomputed from node texts on startup. */
  aggregateVector?: number[];
}

export interface Tree {
  id: string;
  branchIds: string[];
  rootNodeId: string | null;
  createdAt: number;
}

/** Which placement line is used as the primary tree layout. */
export type ViewMode = 'ai' | 'user';

/** Result of the placement engine (still used internally for B-line). */
export interface PlacementSuggestion {
  targetBranchId: string | null;
  targetNodeId: string | null;
  similarity: number;
  isNewTree: boolean;
}
