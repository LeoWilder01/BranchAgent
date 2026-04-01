/**
 * BranchHint — a semi-transparent "ghost" preview of an adjacent branch,
 * shown on the left or right side of the TreeView.
 *
 * Clicking it switches the active path to that branch.
 */

import React from 'react';
import { ConversationNode } from '../types';

interface Props {
  /** The first node of the alternate branch (to preview). */
  previewNode: ConversationNode;
  /** Which side to anchor on. */
  side: 'left' | 'right';
  /** How many more nodes exist in that branch beyond the preview. */
  extraCount: number;
  onClick: () => void;
}

export default function BranchHint({ previewNode, side, extraCount, onClick }: Props) {
  const isLeft = side === 'left';

  const container: React.CSSProperties = {
    position: 'absolute',
    top: 0,
    bottom: 0,
    [isLeft ? 'left' : 'right']: 0,
    width: 140,
    display: 'flex',
    flexDirection: 'column',
    justifyContent: 'center',
    alignItems: isLeft ? 'flex-start' : 'flex-end',
    padding: '0 8px',
    pointerEvents: 'none',
    zIndex: 10,
  };

  const hintCard: React.CSSProperties = {
    background: 'rgba(124,58,237,0.08)',
    border: '1px dashed rgba(124,58,237,0.3)',
    borderRadius: 12,
    padding: '10px 12px',
    maxWidth: 128,
    cursor: 'pointer',
    pointerEvents: 'all',
    opacity: 0.75,
    transition: 'opacity 0.15s, transform 0.15s',
    textAlign: isLeft ? 'left' : 'right',
  };

  const arrow = isLeft ? '← ' : ' →';
  const label = isLeft ? `${arrow}Branch` : `Branch${arrow}`;

  return (
    <div style={container}>
      <div
        style={hintCard}
        onClick={onClick}
        onMouseEnter={e => {
          (e.currentTarget as HTMLElement).style.opacity = '1';
          (e.currentTarget as HTMLElement).style.transform = isLeft
            ? 'translateX(4px)'
            : 'translateX(-4px)';
        }}
        onMouseLeave={e => {
          (e.currentTarget as HTMLElement).style.opacity = '0.75';
          (e.currentTarget as HTMLElement).style.transform = 'translateX(0)';
        }}
        title="Switch to this branch"
      >
        <div style={{ fontSize: 10, color: 'var(--accent)', marginBottom: 4, fontWeight: 600 }}>
          {label}
        </div>
        <div style={{ fontSize: 12, color: 'var(--text-muted)', overflow: 'hidden', maxHeight: 52, lineHeight: 1.4 }}>
          {previewNode.question.slice(0, 60)}{previewNode.question.length > 60 ? '…' : ''}
        </div>
        {extraCount > 0 && (
          <div style={{ fontSize: 10, color: 'var(--text-muted)', marginTop: 4 }}>
            +{extraCount} more
          </div>
        )}
      </div>
    </div>
  );
}
