/**
 * BoardView — column-grid infinite canvas.
 *
 * Layout model
 * ────────────
 *  Each branch occupies one vertical column.  Branches are ordered left-to-right
 *  by creation time (tree by tree, then branch by branch within a tree).
 *
 *  X is locked to the column; Y is free (drag up/down).
 *
 * Zoom snap
 * ─────────
 *  Magnetically snaps to N ∈ {1, 2, 3, 5} columns visible.
 *  At N=1 the node fills the viewport — traditional single-chat view.
 *
 * Node interactions
 * ─────────────────
 *  • Inline input at bottom of every leaf card  → continue conversation
 *  • ⎇ button (right edge)                      → fork into next column
 *  • Left handle drag                            → custom context connection
 *  • Double-click card                           → snap to 1-col view on this branch
 */

import React, { useCallback, useEffect, useRef, useState } from "react";
import ReactFlow, {
  Node as RFNode,
  Edge as RFEdge,
  Background,
  BackgroundVariant,
  Controls,
  MiniMap,
  Handle,
  Position,
  NodeProps,
  Viewport,
  MarkerType,
  ReactFlowProvider,
  useReactFlow,
  useNodesState,
  useEdgesState,
  Connection,
  NodeDragHandler,
  NodeChange,
  PanOnScrollMode,
} from "reactflow";
import "reactflow/dist/style.css";

import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

import { useTreeStore } from "../store/treeStore";
import { ConversationNode } from "../types";
import type { Branch, Tree } from "../types";
import { crossBranchSimilarities } from "../lib/placementEngine";

// ── Layout constants ──────────────────────────────────────────────────────────

const COLUMN_W = 520; // canvas units per column
const NODE_W = 440; // node card width in canvas units
const COL_PAD = (COLUMN_W - NODE_W) / 2; // = 40

// Estimated height for layout spacing only (nodes grow freely beyond this)
const NODE_H_EST = 220;
const V_GAP = 32; // vertical gap between nodes in same branch

const SNAP_COLS = [1, 2, 3, 5];
const SNAP_THRESH = 0.28;

// ── Layout helpers ────────────────────────────────────────────────────────────

function assignBranchColumns(
  trees:       Record<string, Tree>,
  branches:    Record<string, Branch>,
  branchOrder: string[],   // user-defined column ordering; unknowns appended naturally
): Map<string, number> {
  // Build natural order (creation time)
  const natural: string[] = [];
  for (const tree of Object.values(trees).sort((a, b) => a.createdAt - b.createdAt)) {
    for (const bid of tree.branchIds) {
      if (branches[bid]) natural.push(bid);
    }
  }
  // Merge: user order first (skip stale ids), then remaining in natural order
  const seen    = new Set<string>();
  const ordered: string[] = [];
  for (const bid of branchOrder) {
    if (branches[bid] && !seen.has(bid)) { ordered.push(bid); seen.add(bid); }
  }
  for (const bid of natural) {
    if (!seen.has(bid)) { ordered.push(bid); seen.add(bid); }
  }
  const colMap = new Map<string, number>();
  ordered.forEach((bid, i) => colMap.set(bid, i));
  return colMap;
}

function computeNodeYPositions(
  nodes: Record<string, ConversationNode>,
): Map<string, number> {
  const yMap = new Map<string, number>();
  function getY(id: string): number {
    if (yMap.has(id)) return yMap.get(id)!;
    const n = nodes[id];
    if (!n) {
      yMap.set(id, 0);
      return 0;
    }
    const y = n.parentNodeId ? getY(n.parentNodeId) + NODE_H_EST + V_GAP : 0;
    yMap.set(id, y);
    return y;
  }
  for (const id of Object.keys(nodes)) getY(id);
  return yMap;
}

// ── Node data types ───────────────────────────────────────────────────────────

interface ConvNodeData {
  node: ConversationNode;
  onFork: (nodeId: string) => void;
  onFitToTree: (nodeId: string) => void;
  isActiveTree: boolean;
  isLeaf: boolean;
  submitRef: React.MutableRefObject<
    (q: string, pid: string, fork: boolean) => void
  >;
}

interface InputNodeData {
  parentNodeId: string;
  isFork: boolean;
  submitRef: React.MutableRefObject<
    (q: string, pid: string, fork: boolean) => void
  >;
  cancelRef: React.MutableRefObject<() => void>;
}

// ── ConvFlowNode ──────────────────────────────────────────────────────────────

function ConvFlowNode({ data }: NodeProps<ConvNodeData>) {
  const { node, onFork, onFitToTree, isActiveTree, isLeaf, submitRef } = data;
  const [draft, setDraft] = useState("");
  const [inputFocused, setInputFocused] = useState(false);
  const taRef = useRef<HTMLTextAreaElement>(null);

  const submitDraft = () => {
    const q = draft.trim();
    if (!q) return;
    submitRef.current(q, node.id, false);
    setDraft("");
  };

  const handleDraftKey = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      submitDraft();
    }
  };

  return (
    /* Outer wrapper — transparent; ReactFlow measures this whole element.
       Top/bottom handles attach here so they stay at the true top and bottom
       of the combined card + input. */
    <div style={{ width: NODE_W, position: "relative", userSelect: "none" }}>
      {/* Top handle — structural edge enters here */}
      <Handle
        type="target"
        id="top"
        position={Position.Top}
        style={{
          width: 7,
          height: 7,
          background: "var(--border)",
          border: "1.5px solid var(--surface2)",
        }}
      />

      {/* ── Main card ── */}
      <div
        style={{
          background: "var(--surface)",
          border: `1px solid ${isActiveTree ? "var(--accent)" : "var(--border)"}`,
          borderRadius: 14,
          boxShadow: isActiveTree
            ? "0 0 0 3px var(--accent-glow), 0 4px 20px rgba(0,0,0,0.6)"
            : "var(--shadow-card)",
          display: "flex",
          flexDirection: "column",
          cursor: "default",
          position: "relative",
          transition: "border-color 0.2s, box-shadow 0.2s",
        }}
        onDoubleClick={() => onFitToTree(node.id)}
        title="Double-click to focus this branch"
      >
        {/* Left handle — context out — mid-card */}
        <Handle
          type="source"
          id="ctx"
          position={Position.Left}
          style={{
            width: 9,
            height: 9,
            background: "var(--green)",
            left: -5,
            top: "50%",
            border: "1.5px solid var(--surface)",
            cursor: "crosshair",
          }}
          title="Drag to another node to add as context"
        />

        {/* Right invisible handle — source for fork / cross-column edges */}
        <Handle
          type="source"
          id="fork-right"
          position={Position.Right}
          style={{ opacity: 0, pointerEvents: "none", right: -4, top: "50%" }}
        />

        {/* Right handle — context in — receives manual context connections */}
        <Handle
          type="target"
          id="ctx-in"
          position={Position.Right}
          style={{
            width: 9,
            height: 9,
            background: "var(--accent)",
            right: -5,
            top: "70%",
            border: "1.5px solid var(--surface)",
            cursor: "crosshair",
          }}
          title="Drop context edge here"
        />

        {/* Fork button — right of card */}
        <div
          style={{
            position: "absolute",
            right: -30,
            top: "50%",
            transform: "translateY(-50%)",
            width: 22,
            height: 22,
            borderRadius: "50%",
            background: "var(--surface2)",
            border: "1px solid var(--border)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            cursor: "pointer",
            fontSize: 13,
            color: "var(--text-muted)",
            zIndex: 20,
            transition: "background 0.12s, color 0.12s, border-color 0.12s",
          }}
          onMouseEnter={(e) => {
            const el = e.currentTarget as HTMLDivElement;
            el.style.background = "var(--accent)";
            el.style.color = "#fff";
            el.style.borderColor = "var(--accent)";
          }}
          onMouseLeave={(e) => {
            const el = e.currentTarget as HTMLDivElement;
            el.style.background = "var(--surface2)";
            el.style.color = "var(--text-muted)";
            el.style.borderColor = "var(--border)";
          }}
          onMouseDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            onFork(node.id);
          }}
          title="Branch from here"
        >
          ⎇
        </div>

        {/* You */}
        <div style={{ padding: "11px 14px 9px" }}>
          <div
            style={{
              fontSize: 10,
              fontWeight: 600,
              color: "var(--label-you)",
              textTransform: "uppercase",
              letterSpacing: "0.07em",
              marginBottom: 5,
            }}
          >
            You
          </div>
          <div style={{ fontSize: 13, color: "var(--text)", lineHeight: 1.45 }}>
            {node.question}
          </div>
        </div>

        <div
          style={{
            height: 1,
            background: "var(--border-sub)",
            margin: "0 10px",
          }}
        />

        {/* Claude */}
        <div style={{ padding: "9px 14px 11px" }}>
          <div
            style={{
              fontSize: 10,
              fontWeight: 600,
              color: node.isLoading ? "var(--text-dim)" : "var(--label-ai)",
              textTransform: "uppercase",
              letterSpacing: "0.07em",
              marginBottom: 5,
            }}
          >
            {node.isLoading ? "Thinking" : "Claude"}
          </div>
          {node.isLoading ? (
            <div
              style={{
                fontSize: 12.5,
                color: "var(--text-dim)",
                fontStyle: "italic",
              }}
            >
              …
            </div>
          ) : (
            <div className="node-md">
              <ReactMarkdown remarkPlugins={[remarkGfm]}>
                {node.answer}
              </ReactMarkdown>
            </div>
          )}
        </div>

        {/* Footer */}
        <div
          style={{
            padding: "4px 14px 6px",
            borderTop: "1px solid var(--border-sub)",
            fontSize: 10,
            color: "var(--text-dim)",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
          }}
        >
          <span style={{ fontFamily: "monospace" }} title={node.branchId}>
            ⎇ {node.branchId.slice(0, 7)}
          </span>
          <span>
            {new Date(node.timestamp).toLocaleTimeString([], {
              hour: "2-digit",
              minute: "2-digit",
            })}
          </span>
        </div>
      </div>
      {/* ── end main card ── */}

      {/* ── Continue input — only on the leaf node, hangs below the card ── */}
      {isLeaf && (
        <>
          {/* Visual connector: thin line from card bottom to input */}
          <div
            style={{
              width: 1,
              height: 10,
              background: "var(--border)",
              margin: "0 auto",
              opacity: 0.5,
            }}
          />

          <div
            onMouseDown={(e) => e.stopPropagation()}
            onPointerDown={(e) => e.stopPropagation()}
            style={{
              background: inputFocused ? "var(--surface)" : "var(--surface2)",
              border: `1px solid ${inputFocused ? "var(--accent)" : "var(--border)"}`,
              borderRadius: 12,
              padding: "8px 8px 8px 14px",
              display: "flex",
              alignItems: "flex-end",
              gap: 6,
              transition:
                "border-color 0.15s, background 0.15s, box-shadow 0.15s",
              boxShadow: inputFocused ? "0 0 0 3px var(--accent-glow)" : "none",
            }}
          >
            <textarea
              ref={taRef}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={handleDraftKey}
              onFocus={() => setInputFocused(true)}
              onBlur={() => setInputFocused(false)}
              placeholder="Continue the conversation…"
              rows={1}
              style={{
                flex: 1,
                background: "transparent",
                border: "none",
                outline: "none",
                color: "var(--text)",
                fontSize: 13,
                resize: "none",
                lineHeight: 1.5,
                minHeight: 26,
                cursor: "text",
                userSelect: "text",
              }}
            />
            <button
              onClick={submitDraft}
              disabled={!draft.trim()}
              style={{
                width: 28,
                height: 28,
                borderRadius: 8,
                border: "none",
                background: draft.trim() ? "var(--accent)" : "transparent",
                color: draft.trim() ? "#fff" : "var(--text-dim)",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                cursor: draft.trim() ? "pointer" : "default",
                flexShrink: 0,
                transition: "background 0.12s, color 0.12s",
              }}
            >
              <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
                <path
                  d="M6 10V2M6 2L2 6M6 2L10 6"
                  stroke="currentColor"
                  strokeWidth="1.6"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </button>
          </div>
        </>
      )}

      {/* Bottom handle — same-column continuation exits here */}
      <Handle
        type="source"
        id="down"
        position={Position.Bottom}
        style={{
          width: 7,
          height: 7,
          background: "var(--border)",
          border: "1.5px solid var(--surface2)",
        }}
      />
    </div>
  );
}

// ── InputNode (fork input only — appears in next column) ──────────────────────

function InputNode({ data }: NodeProps<InputNodeData>) {
  const { parentNodeId, isFork, submitRef, cancelRef } = data;
  const [value, setValue] = useState("");
  const [focused, setFocused] = useState(false);
  const taRef      = useRef<HTMLTextAreaElement>(null);
  const wrapperRef = useRef<HTMLDivElement>(null);

  const submit = () => {
    const q = value.trim();
    if (!q) return;
    submitRef.current(q, parentNodeId, isFork);
    setValue("");
  };

  const handleKey = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      submit();
    }
    if (e.key === "Escape") {
      setValue("");
      cancelRef.current();
    }
  };

  // Native listeners registered directly on the wrapper div stop events
  // BEFORE ReactFlow's own native listeners on the node-wrapper parent.
  // React 17 synthetic stopPropagation fires too late (at the root) for this.
  useEffect(() => {
    const el = wrapperRef.current;
    if (!el) return;
    const stop = (e: Event) => e.stopPropagation();
    el.addEventListener('mousedown',  stop);
    el.addEventListener('pointerdown', stop);
    return () => {
      el.removeEventListener('mousedown',  stop);
      el.removeEventListener('pointerdown', stop);
    };
  }, []);

  // Delay focus slightly so ReactFlow finishes processing the ⎇ click first
  useEffect(() => {
    const t = setTimeout(() => taRef.current?.focus(), 80);
    return () => clearTimeout(t);
  }, []);

  return (
    <div
      ref={wrapperRef}
      className="nodrag nopan"
      style={{
        width: NODE_W,
        border: `1px ${focused ? "solid" : "dashed"} var(--accent)`,
        borderRadius: 14,
        padding: "10px 12px 8px",
        background: focused ? "var(--surface)" : "rgba(30,27,22,0.5)",
        cursor: "text",
        transition: "background 0.15s, box-shadow 0.15s",
        boxShadow: focused
          ? "0 0 0 3px var(--accent-glow), 0 4px 16px rgba(0,0,0,0.4)"
          : "none",
        backdropFilter: "blur(6px)",
      }}
      onClick={() => taRef.current?.focus()}
    >
      <Handle
        type="target"
        id="top"
        position={Position.Top}
        style={{ opacity: 0, pointerEvents: "none" }}
      />

      <div
        style={{
          fontSize: 10,
          fontWeight: 600,
          color: "var(--accent)",
          textTransform: "uppercase",
          letterSpacing: "0.07em",
          marginBottom: 6,
        }}
      >
        ⎇ New branch
      </div>

      <textarea
        ref={taRef}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={handleKey}
        onFocus={() => setFocused(true)}
        onBlur={() => {
          setFocused(false);
          if (!value) cancelRef.current();
        }}
        onMouseDown={e => e.stopPropagation()}
        onPointerDown={e => e.stopPropagation()}
        placeholder="Ask something different…"
        style={{
          width: "100%",
          background: "transparent",
          border: "none",
          color: "var(--text)",
          fontSize: 13,
          resize: "none",
          outline: "none",
          minHeight: 40,
          lineHeight: 1.5,
          cursor: "text",
          userSelect: "text",
        }}
        rows={2}
      />
      {focused && value.trim() && (
        <div style={{ fontSize: 10, color: "var(--text-dim)", marginTop: 4 }}>
          Enter ↵ · Shift+Enter newline · Esc cancel
        </div>
      )}
    </div>
  );
}

const nodeTypes = { convNode: ConvFlowNode, inputNode: InputNode };

// ── BoardCanvas ───────────────────────────────────────────────────────────────

function BoardCanvas() {
  const {
    nodes: storeNodes,
    branches,
    trees,
    viewMode,
    branchOrder,
    lastAddedNodeId,
    sendMessage,
    addCustomConnection,
    removeCustomConnection,
    setBranchOrder,
  } = useTreeStore();

  const rfInstance = useReactFlow();
  const containerRef = useRef<HTMLDivElement>(null);

  const [rfNodes, setRfNodes, onNodesChange] = useNodesState([]);
  const [rfEdges, setRfEdges, onEdgesChange] = useEdgesState([]);
  const [forkParentId, setForkParentId] = useState<string | null>(null);

  const nodeColRef      = useRef<Map<string, number>>(new Map()); // nodeId → col
  const branchColMapRef = useRef<Map<string, number>>(new Map()); // branchId → col
  const nodeHeightsRef  = useRef<Map<string, number>>(new Map());
  const isSnappingRef   = useRef(false);
  const lastZoomRef     = useRef(1);

  // ── Fit to branch: 1-col zoom, center on node's column ───────────────────
  const fitImplRef = useRef<(nodeId: string) => void>(() => {});
  useEffect(() => {
    fitImplRef.current = (nodeId: string) => {
      const col = nodeColRef.current.get(nodeId);
      if (col === undefined) return;
      const W = containerRef.current?.clientWidth ?? 1200;
      const zoom = W / COLUMN_W;
      const newX = W / 2 - (col * COLUMN_W + COLUMN_W / 2) * zoom;
      isSnappingRef.current = true;
      rfInstance.setViewport({ x: newX, y: 0, zoom }, { duration: 500 });
      setTimeout(() => {
        isSnappingRef.current = false;
      }, 640);
    };
  }, [rfInstance]);

  const stableFitToTree = useCallback((nodeId: string) => {
    fitImplRef.current(nodeId);
  }, []);

  // ── Submit / cancel refs for InputNode and inline input ───────────────────
  const submitRef = useRef<(q: string, pid: string, fork: boolean) => void>(
    () => {},
  );
  const cancelRef = useRef<() => void>(() => {});

  useEffect(() => {
    submitRef.current = (q, pid, fork) => {
      sendMessage(q, pid, fork);
      if (fork) setForkParentId(null);
    };
  }, [sendMessage]);

  useEffect(() => {
    cancelRef.current = () => setForkParentId(null);
  }, []);

  // Track actual measured node heights for accurate Y placement
  const handleNodesChange = useCallback(
    (changes: NodeChange[]) => {
      for (const change of changes) {
        if (
          change.type === "dimensions" &&
          "dimensions" in change &&
          change.dimensions
        ) {
          nodeHeightsRef.current.set(change.id, change.dimensions.height);
        }
      }
      onNodesChange(changes);
    },
    [onNodesChange],
  );

  const handleFork = useCallback((nodeId: string) => {
    setForkParentId((prev) => (prev === nodeId ? null : nodeId));
  }, []);

  // ── Build layout ──────────────────────────────────────────────────────────
  useEffect(() => {
    const branchColMap = assignBranchColumns(trees, branches, branchOrder);
    branchColMapRef.current = branchColMap;
    const nodeYMap = computeNodeYPositions(storeNodes);

    const newNodes: RFNode[] = [];
    const newEdges: RFEdge[] = [];
    const newNodeCol = new Map<string, number>();
    const branchFirst = new Map<string, string>();

    const hasChildren = new Set<string>();
    for (const n of Object.values(storeNodes)) {
      if (n.parentNodeId) hasChildren.add(n.parentNodeId);
    }

    const activeTreeId = lastAddedNodeId
      ? storeNodes[lastAddedNodeId]?.treeId
      : null;

    for (const node of Object.values(storeNodes)) {
      const col = branchColMap.get(node.branchId);
      if (col === undefined) continue;

      const x = col * COLUMN_W + COL_PAD;
      const y = nodeYMap.get(node.id) ?? 0;

      newNodeCol.set(node.id, col);
      if (!branchFirst.has(node.branchId))
        branchFirst.set(node.branchId, node.id);

      newNodes.push({
        id: node.id,
        type: "convNode",
        position: { x, y },
        draggable: true,
        data: {
          node,
          onFork: handleFork,
          onFitToTree: stableFitToTree,
          isActiveTree: node.treeId === activeTreeId,
          isLeaf: !hasChildren.has(node.id),
          submitRef,
        } as ConvNodeData,
        style: { width: NODE_W },
      });

      // Parent → child edge
      if (node.parentNodeId && storeNodes[node.parentNodeId]) {
        const parentCol = branchColMap.get(
          storeNodes[node.parentNodeId].branchId,
        );
        const isCrossCol = parentCol !== col;
        newEdges.push({
          id: `e-${node.parentNodeId}-${node.id}`,
          source: node.parentNodeId,
          target: node.id,
          type: isCrossCol ? "default" : "smoothstep",
          sourceHandle: isCrossCol ? "fork-right" : "down",
          targetHandle: "top",
          deletable: false,
          style: { stroke: "var(--border)", strokeWidth: 1.5 },
          markerEnd: {
            type: MarkerType.Arrow,
            color: "var(--border)",
            width: 14,
            height: 14,
          },
        });
      }

      // Overlay edge (A/B opposite line)
      const primaryPid =
        viewMode === "user"
          ? (node.userPlacementNodeId ?? node.parentNodeId)
          : node.parentNodeId;
      const overlayPid =
        viewMode === "user"
          ? node.aiPlacementNodeId
          : (node.userPlacementNodeId ?? node.parentNodeId);

      if (overlayPid && overlayPid !== primaryPid && storeNodes[overlayPid]) {
        newEdges.push({
          id: `overlay-${overlayPid}-${node.id}`,
          source: overlayPid,
          target: node.id,
          type: "straight",
          deletable: false,
          style: {
            stroke: viewMode === "user" ? "#c96442" : "#3b82f6",
            strokeWidth: 1,
            strokeDasharray: "5 4",
            opacity: 0.4,
          },
          markerEnd: {
            type: MarkerType.Arrow,
            color: viewMode === "user" ? "#c96442" : "#3b82f6",
            width: 12,
            height: 12,
          },
          label: viewMode === "user" ? "B·AI" : "A·You",
          labelStyle: { fontSize: 8.5, fill: "var(--text-dim)" },
          labelBgStyle: { fill: "var(--bg)", opacity: 0.7 },
        });
      }

      // Custom context edges — selectable + deletable (click to select, Delete to remove)
      for (const ctxId of node.customContextNodeIds ?? []) {
        newEdges.push({
          id: `ctx-${ctxId}-${node.id}`,
          source: ctxId,
          target: node.id,
          sourceHandle: "ctx",
          targetHandle: "ctx-in",
          type: "straight",
          deletable: true,
          style: {
            stroke: "var(--green)",
            strokeWidth: 1.5,
            strokeDasharray: "3 4",
            opacity: 0.6,
          },
          markerEnd: {
            type: MarkerType.Arrow,
            color: "var(--green)",
            width: 12,
            height: 12,
          },
          label: "ctx",
          labelStyle: { fontSize: 8, fill: "var(--green)" },
          labelBgStyle: { fill: "var(--bg)", opacity: 0.7 },
        });
      }
    }

    // Cross-branch similarity edges (AI view)
    if (viewMode === "ai") {
      for (const { branchA, branchB, similarity } of crossBranchSimilarities(
        branches,
        storeNodes,
        0.4,
      )) {
        const srcId = branchFirst.get(branchA);
        const tgtId = branchFirst.get(branchB);
        if (!srcId || !tgtId) continue;
        const opacity = 0.2 + similarity * 0.6;
        const hue = Math.round(similarity * 120);
        newEdges.push({
          id: `cross-${branchA}-${branchB}`,
          source: srcId,
          target: tgtId,
          type: "straight",
          style: {
            stroke: `hsla(${hue},80%,60%,${opacity})`,
            strokeWidth: 1,
            strokeDasharray: "5 5",
          },
          label: `${Math.round(similarity * 100)}%`,
          labelStyle: { fontSize: 9, fill: `hsla(${hue},80%,70%,${opacity})` },
          labelBgStyle: { fill: "var(--bg)", opacity: 0.65 },
        });
      }
    }

    // Fork input (next available column)
    if (forkParentId) {
      const parentRF = newNodes.find((n) => n.id === forkParentId);
      if (parentRF) {
        const nextCol = branchColMap.size;
        const forkId = `fork-${forkParentId}`;
        newNodes.push({
          id: forkId,
          type: "inputNode",
          position: { x: nextCol * COLUMN_W + COL_PAD, y: parentRF.position.y },
          draggable: false,
          data: {
            parentNodeId: forkParentId,
            isFork: true,
            submitRef,
            cancelRef,
          } as InputNodeData,
          style: { width: NODE_W },
        });
        newEdges.push({
          id: `fork-edge-${forkParentId}`,
          source: forkParentId,
          target: forkId,
          sourceHandle: "fork-right",
          targetHandle: "top",
          style: {
            stroke: "var(--accent)",
            strokeWidth: 1.5,
            strokeDasharray: "5 3",
            opacity: 0.8,
          },
          markerEnd: {
            type: MarkerType.Arrow,
            color: "var(--accent)",
            width: 14,
            height: 14,
          },
        });
      }
    }

    nodeColRef.current = newNodeCol;

    // Preserve user-dragged Y; enforce column X; use actual height for new node placement
    setRfNodes((prev) => {
      const prevMap = new Map(
        prev
          .filter((n) => n.type === "convNode")
          .map((n) => [n.id, n.position]),
      );
      return newNodes.map((n) => {
        if (n.type !== "convNode") return n;
        const col = newNodeCol.get(n.id);
        const lockedX =
          col !== undefined ? col * COLUMN_W + COL_PAD : n.position.x;

        if (prevMap.has(n.id)) {
          // Existing node: keep dragged Y, lock X
          return { ...n, position: { x: lockedX, y: prevMap.get(n.id)!.y } };
        }

        // New node: use parent's actual measured height if available
        const sNode = storeNodes[n.id];
        if (sNode?.parentNodeId) {
          const measuredH = nodeHeightsRef.current.get(sNode.parentNodeId);
          const parentPos = prevMap.get(sNode.parentNodeId);
          if (measuredH !== undefined && parentPos !== undefined) {
            return {
              ...n,
              position: { x: lockedX, y: parentPos.y + measuredH + V_GAP },
            };
          }
        }

        return { ...n, position: { x: lockedX, y: n.position.y } };
      });
    });
    setRfEdges(newEdges);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    storeNodes,
    branches,
    trees,
    viewMode,
    branchOrder,
    forkParentId,
    lastAddedNodeId,
    handleFork,
    stableFitToTree,
  ]);

  // ── Pan to new node's column on send ─────────────────────────────────────
  useEffect(() => {
    if (!lastAddedNodeId) return;
    const t = setTimeout(() => {
      const col = nodeColRef.current.get(lastAddedNodeId);
      if (col === undefined) return;
      const vp = rfInstance.getViewport();
      const W = containerRef.current?.clientWidth ?? 1200;
      rfInstance.setViewport(
        {
          x: W / 2 - (col * COLUMN_W + COLUMN_W / 2) * vp.zoom,
          y: vp.y,
          zoom: vp.zoom,
        },
        { duration: 400 },
      );
    }, 100);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lastAddedNodeId]);

  // ── N-column magnetic zoom snap ───────────────────────────────────────────
  const handleMoveEnd = useCallback(
    (_: unknown, viewport: Viewport) => {
      if (isSnappingRef.current) return;
      const prevZoom = lastZoomRef.current;
      lastZoomRef.current = viewport.zoom;
      if (Math.abs(viewport.zoom - prevZoom) < 0.01) return;

      const W = containerRef.current?.clientWidth ?? 1200;
      const H = containerRef.current?.clientHeight ?? 800;

      const snapOptions = SNAP_COLS.map((n) => ({
        n,
        zoom: W / (n * COLUMN_W),
      })).filter((s) => s.zoom >= 0.05 && s.zoom <= 4.0);
      if (!snapOptions.length) return;

      const nearest = snapOptions.reduce((best, s) =>
        Math.abs(s.zoom - viewport.zoom) < Math.abs(best.zoom - viewport.zoom)
          ? s
          : best,
      );
      if (Math.abs(nearest.zoom - viewport.zoom) / nearest.zoom > SNAP_THRESH)
        return;

      const cx = (-viewport.x + W / 2) / viewport.zoom;
      const cy = (-viewport.y + H / 2) / viewport.zoom;

      isSnappingRef.current = true;
      rfInstance.setViewport(
        {
          x: W / 2 - cx * nearest.zoom,
          y: H / 2 - cy * nearest.zoom,
          zoom: nearest.zoom,
        },
        { duration: 350 },
      );
      setTimeout(() => {
        isSnappingRef.current = false;
      }, 480);
    },
    [rfInstance],
  );

  // ── Drag: snap to nearest column grid (any column), y free ──────────────
  const handleDrag: NodeDragHandler = useCallback((_e, node) => {
    if (node.type !== "convNode") return;
    // Snap X to nearest column multiple for clear visual feedback
    const snapCol = Math.round((node.position.x - COL_PAD) / COLUMN_W);
    const snapX   = Math.max(0, snapCol) * COLUMN_W + COL_PAD;
    if (Math.abs(node.position.x - snapX) > 2) {
      setRfNodes((prev) =>
        prev.map((n) =>
          n.id === node.id ? { ...n, position: { x: snapX, y: node.position.y } } : n,
        ),
      );
    }
  }, []);

  // ── Drag stop: if column changed, reorder that branch ────────────────────
  const handleDragStop: NodeDragHandler = useCallback((_e, node) => {
    if (node.type !== "convNode") return;
    const storeNode = storeNodes[node.id];
    if (!storeNode) return;

    const targetCol  = Math.round((node.position.x - COL_PAD) / COLUMN_W);
    const currentCol = nodeColRef.current.get(node.id);
    if (targetCol === currentCol) return; // no column change

    // Build the current full ordered branch list from the live col map
    const orderedBranches = Array.from(branchColMapRef.current.entries())
      .sort(([, a], [, b]) => a - b)
      .map(([bid]) => bid);

    const fromIdx  = orderedBranches.indexOf(storeNode.branchId);
    if (fromIdx === -1) return;

    const clampedCol = Math.max(0, Math.min(targetCol, orderedBranches.length - 1));
    const newOrder   = [...orderedBranches];
    newOrder.splice(fromIdx, 1);
    newOrder.splice(clampedCol, 0, storeNode.branchId);

    setBranchOrder(newOrder);
  }, [storeNodes, setBranchOrder]);

  // ── Custom context connections ────────────────────────────────────────────
  const handleConnect = useCallback(
    (params: Connection) => {
      if (params.sourceHandle === "ctx" && params.source && params.target) {
        addCustomConnection(params.source, params.target);
      }
    },
    [addCustomConnection],
  );

  // Only ctx- edges are deletable; Delete/Backspace removes them from the store
  const handleEdgesDelete = useCallback(
    (deleted: RFEdge[]) => {
      for (const edge of deleted) {
        if (edge.id.startsWith("ctx-") && edge.source && edge.target) {
          removeCustomConnection(edge.source, edge.target);
        }
      }
    },
    [removeCustomConnection],
  );

  const isEmpty = Object.keys(trees).length === 0;

  return (
    <div
      ref={containerRef}
      style={{ width: "100%", height: "100%", position: "relative" }}
    >
      {isEmpty && (
        <div style={emptyStyle}>
          <svg
            width="40"
            height="40"
            viewBox="0 0 40 40"
            fill="none"
            style={{ marginBottom: 16, opacity: 0.35 }}
          >
            <circle cx="20" cy="9" r="5" fill="var(--accent)" />
            <circle cx="9" cy="30" r="5" fill="var(--accent)" />
            <circle cx="31" cy="30" r="5" fill="var(--accent)" />
            <line
              x1="20"
              y1="14"
              x2="9"
              y2="25"
              stroke="var(--accent)"
              strokeWidth="2"
            />
            <line
              x1="20"
              y1="14"
              x2="31"
              y2="25"
              stroke="var(--accent)"
              strokeWidth="2"
            />
          </svg>
          <div
            style={{
              fontSize: 16,
              fontWeight: 600,
              marginBottom: 6,
              color: "var(--text)",
            }}
          >
            No conversations yet
          </div>
          <div style={{ color: "var(--text-muted)", fontSize: 13 }}>
            Type below to start your first thread.
          </div>
        </div>
      )}

      <ReactFlow
        nodes={rfNodes}
        edges={rfEdges}
        nodeTypes={nodeTypes}
        onNodesChange={handleNodesChange}
        onEdgesChange={onEdgesChange}
        onConnect={handleConnect}
        onEdgesDelete={handleEdgesDelete}
        onMoveEnd={handleMoveEnd}
        deleteKeyCode={["Delete", "Backspace"]}
        onNodeDrag={handleDrag}
        onNodeDragStop={handleDragStop}
        fitView
        fitViewOptions={{ padding: 0.15 }}
        minZoom={0.05}
        maxZoom={4.0}
        zoomOnScroll={false}
        zoomOnPinch
        panOnScroll
        panOnScrollMode={PanOnScrollMode.Vertical}
        panOnDrag
        preventScrolling
        connectOnClick={false}
        attributionPosition="bottom-right"
      >
        <Background
          variant={BackgroundVariant.Dots}
          gap={28}
          size={1}
          color="var(--border-sub)"
        />
        <Controls />
        <MiniMap
          nodeColor={(n) =>
            n.type === "inputNode" ? "transparent" : "var(--accent-dim)"
          }
          maskColor="rgba(0,0,0,0.55)"
          style={{
            background: "var(--surface)",
            border: "1px solid var(--border)",
          }}
        />
      </ReactFlow>
    </div>
  );
}

export default function BoardView() {
  return (
    <ReactFlowProvider>
      <BoardCanvas />
    </ReactFlowProvider>
  );
}

const emptyStyle: React.CSSProperties = {
  position: "absolute",
  inset: 0,
  zIndex: 10,
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  justifyContent: "center",
  color: "var(--text)",
  pointerEvents: "none",
  userSelect: "none",
};
