/**
 * NodeBubble — renders one Q&A conversation turn.
 *
 * Layout:
 *   [User question]         ← right-aligned blue bubble
 *   [AI answer]             ← left-aligned dark bubble
 *   [branch icon]           ← shown when the node has multiple children (fork point)
 */

import React from 'react';
import { ConversationNode } from '../types';

interface Props {
  node: ConversationNode;
  /** Number of child nodes (for showing the fork indicator). */
  childCount: number;
  /** Highlight this node (e.g. it is the aiPlacement suggestion). */
  highlighted?: boolean;
  onClick?: () => void;
}

const styles: Record<string, React.CSSProperties> = {
  wrapper: {
    display: 'flex',
    flexDirection: 'column',
    gap: 8,
    padding: '4px 0',
  },
  questionRow: {
    display: 'flex',
    justifyContent: 'flex-end',
    paddingLeft: 60,
  },
  questionBubble: {
    background: 'var(--user-bg)',
    color: 'var(--user-text)',
    borderRadius: '16px 16px 4px 16px',
    padding: '10px 14px',
    maxWidth: 560,
    whiteSpace: 'pre-wrap',
    wordBreak: 'break-word',
    fontSize: 14,
    lineHeight: 1.55,
  },
  answerRow: {
    display: 'flex',
    justifyContent: 'flex-start',
    paddingRight: 60,
  },
  answerBubble: {
    background: 'var(--ai-bg)',
    color: 'var(--ai-text)',
    border: '1px solid var(--border)',
    borderRadius: '16px 16px 16px 4px',
    padding: '10px 14px',
    maxWidth: 560,
    whiteSpace: 'pre-wrap',
    wordBreak: 'break-word',
    fontSize: 14,
    lineHeight: 1.55,
  },
  forkBadge: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: 4,
    fontSize: 11,
    color: 'var(--accent)',
    background: 'var(--accent-dim)',
    borderRadius: 6,
    padding: '2px 7px',
    marginLeft: 8,
    flexShrink: 0,
  },
  highlight: {
    outline: '2px solid var(--accent)',
    outlineOffset: 2,
    borderRadius: 8,
  },
};

export default function NodeBubble({ node, childCount, highlighted, onClick }: Props) {
  return (
    <div
      style={{
        ...styles.wrapper,
        ...(highlighted ? styles.highlight : {}),
        cursor: onClick ? 'pointer' : 'default',
      }}
      onClick={onClick}
      title={highlighted ? 'AI suggested placement' : undefined}
    >
      {/* User question */}
      <div style={styles.questionRow}>
        <div style={styles.questionBubble}>{node.question}</div>
      </div>

      {/* AI answer with optional fork indicator */}
      <div style={styles.answerRow}>
        <div style={styles.answerBubble}>{node.answer}</div>
        {childCount > 1 && (
          <span style={styles.forkBadge} title={`${childCount} branches fork here`}>
            ⑂ {childCount}
          </span>
        )}
      </div>
    </div>
  );
}
