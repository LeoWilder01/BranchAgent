/**
 * App — top-level shell.
 *
 * Layout:
 *  ┌──────────────────── TopBar ─────────────────────────┐
 *  │ logo │ provider │ api-key │ [model] │ A/B toggle     │
 *  ├─────────────────────────────────────────────────────┤
 *  │                                                     │
 *  │              BoardView  (infinite canvas)           │
 *  │                                                     │
 *  ├─────────────────────────────────────────────────────┤
 *  │              New-tree input bar                     │
 *  └─────────────────────────────────────────────────────┘
 */

import React, { useEffect, useRef, useState, useCallback } from 'react';
import { useTreeStore } from './store/treeStore';
import BoardView from './components/BoardView';

// ── Provider metadata ─────────────────────────────────────────────────────────

const PROVIDER_META = {
  anthropic: {
    keyPlaceholder: 'sk-ant-…',
    keyHint:        'Anthropic API key',
    modelFixed:     true,
    modelDisplay:   'claude-haiku-4-5',
  },
  openrouter: {
    keyPlaceholder: 'sk-or-…',
    keyHint:        'OpenRouter API key',
    modelFixed:     false,
    modelDisplay:   '',
  },
} as const;

// ── Top Bar ───────────────────────────────────────────────────────────────────

function TopBar() {
  const {
    apiKey, setApiKey,
    provider, setProvider,
    model, setModel,
    viewMode, setViewMode,
    trees,
  } = useTreeStore();

  const treeCount = Object.keys(trees).length;
  const meta      = PROVIDER_META[provider];

  return (
    <div style={barStyle}>
      {/* Logo */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 7, flexShrink: 0 }}>
        <svg width="18" height="18" viewBox="0 0 18 18" fill="none">
          <circle cx="9" cy="4" r="2.5" fill="var(--accent)" />
          <circle cx="4" cy="13" r="2.5" fill="var(--accent)" opacity="0.7" />
          <circle cx="14" cy="13" r="2.5" fill="var(--accent)" opacity="0.7" />
          <line x1="9" y1="6.5" x2="4" y2="10.5" stroke="var(--accent)" strokeWidth="1.2" opacity="0.6" />
          <line x1="9" y1="6.5" x2="14" y2="10.5" stroke="var(--accent)" strokeWidth="1.2" opacity="0.6" />
        </svg>
        <span style={{ fontWeight: 650, fontSize: 14, color: 'var(--text)', letterSpacing: '-0.01em' }}>
          TreeAgent
        </span>
      </div>

      <div style={{ width: 1, height: 18, background: 'var(--border)', flexShrink: 0 }} />

      {/* Provider select */}
      <select
        value={provider}
        onChange={e => setProvider(e.target.value as 'anthropic' | 'openrouter')}
        style={selectStyle}
      >
        <option value="anthropic">Anthropic</option>
        <option value="openrouter">OpenRouter</option>
      </select>

      {/* API key */}
      <input
        type="password"
        placeholder={meta.keyPlaceholder}
        title={meta.keyHint}
        value={apiKey}
        onChange={e => setApiKey(e.target.value)}
        style={{ ...inputStyle, flex: 1, maxWidth: 260, fontFamily: 'monospace' }}
        spellCheck={false}
      />

      {/* Model */}
      {meta.modelFixed ? (
        <span style={modelTagStyle}>{meta.modelDisplay}</span>
      ) : (
        <input
          type="text"
          placeholder="model, e.g. minimax/minimax-m1"
          title="OpenRouter model ID"
          value={model}
          onChange={e => setModel(e.target.value)}
          style={{ ...inputStyle, width: 210 }}
          spellCheck={false}
        />
      )}

      <div style={{ flex: 1 }} />

      {/* A / B toggle */}
      <div
        style={toggleWrap}
        title="A = your placement · B = AI similarity placement"
      >
        <button
          style={{ ...toggleBtn, ...(viewMode === 'user' ? toggleActive : {}) }}
          onClick={() => setViewMode('user')}
        >
          A · You
        </button>
        <button
          style={{ ...toggleBtn, ...(viewMode === 'ai' ? toggleActive : {}) }}
          onClick={() => setViewMode('ai')}
        >
          B · AI
        </button>
      </div>

      {treeCount > 0 && (
        <span style={{ fontSize: 11, color: 'var(--text-dim)', whiteSpace: 'nowrap' }}>
          {treeCount} {treeCount === 1 ? 'tree' : 'trees'}
        </span>
      )}
    </div>
  );
}

// ── New-tree input bar ────────────────────────────────────────────────────────

function NewTreeBar() {
  const { sendMessage, apiKey } = useTreeStore();
  const [draft, setDraft]       = useState('');
  const taRef = useRef<HTMLTextAreaElement>(null);

  const submit = useCallback(() => {
    const q = draft.trim();
    if (!q) return;
    if (!apiKey.trim()) { alert('Enter an API key in the top bar first.'); return; }
    setDraft('');
    sendMessage(q, null);
  }, [draft, apiKey, sendMessage]);

  const handleKey = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); submit(); }
  };

  useEffect(() => {
    const ta = taRef.current;
    if (!ta) return;
    ta.style.height = 'auto';
    ta.style.height = Math.min(ta.scrollHeight, 120) + 'px';
  }, [draft]);

  const hasInput = draft.trim().length > 0;

  return (
    <div style={newTreeBarStyle}>
      <div style={inputWrapStyle}>
        <textarea
          ref={taRef}
          value={draft}
          onChange={e => setDraft(e.target.value)}
          onKeyDown={handleKey}
          placeholder="Start a new conversation thread…"
          rows={1}
          style={textareaStyle}
        />
        <button
          onClick={submit}
          disabled={!hasInput}
          style={{
            ...sendBtnStyle,
            background:  hasInput ? 'var(--accent)' : 'var(--surface3)',
            color:       hasInput ? '#fff'           : 'var(--text-dim)',
            cursor:      hasInput ? 'pointer'        : 'default',
          }}
          title="Send (Enter)"
        >
          <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
            <path d="M7 12V2M7 2L3 6M7 2L11 6" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
      </div>
      <p style={{ textAlign: 'center', fontSize: 10.5, color: 'var(--text-dim)', marginTop: 5 }}>
        Enter ↵ to send · Shift+Enter for newline · click ⎇ on any node to branch
      </p>
    </div>
  );
}

// ── Error toast ───────────────────────────────────────────────────────────────

function ErrorToast() {
  const { error, clearError } = useTreeStore();
  if (!error) return null;
  return (
    <div style={{
      position: 'fixed', bottom: 90, left: '50%', transform: 'translateX(-50%)',
      background: '#2a1515', border: '1px solid #7f1d1d', borderRadius: 12,
      padding: '10px 18px', color: '#fca5a5', fontSize: 12.5, zIndex: 200,
      maxWidth: 480, display: 'flex', gap: 12, alignItems: 'center',
      boxShadow: '0 8px 32px rgba(0,0,0,0.6)',
    }}>
      <span style={{ flex: 1 }}>{error}</span>
      <button
        onClick={clearError}
        style={{ background: 'transparent', color: '#fca5a5', fontSize: 18, lineHeight: 1, border: 'none', cursor: 'pointer', opacity: 0.7 }}
      >
        ×
      </button>
    </div>
  );
}

// ── Legend ────────────────────────────────────────────────────────────────────

function Legend() {
  const [open, setOpen] = useState(false);
  return (
    <div style={{ position: 'fixed', top: 50, right: 12, zIndex: 50 }}>
      <button
        onClick={() => setOpen(o => !o)}
        style={{
          background: 'var(--surface)', border: '1px solid var(--border)',
          borderRadius: 8, padding: '4px 11px', fontSize: 11,
          color: 'var(--text-muted)', cursor: 'pointer',
          boxShadow: '0 2px 8px rgba(0,0,0,0.3)',
        }}
      >
        {open ? '✕' : '?'} Legend
      </button>
      {open && (
        <div style={{
          marginTop: 6, background: 'var(--surface)', border: '1px solid var(--border)',
          borderRadius: 12, padding: '14px 18px', fontSize: 11.5, color: 'var(--text)',
          display: 'flex', flexDirection: 'column', gap: 8, minWidth: 250,
          boxShadow: '0 8px 32px rgba(0,0,0,0.5)',
        }}>
          <LegendRow color="var(--border)"  dash={false} label="Solid — primary branch edge" />
          <LegendRow color="#c96442"        dash={true}  label="Amber dashed — AI similarity path" />
          <LegendRow color="#3b82f6"        dash={true}  label="Blue dashed — user path overlay" />
          <LegendRow color="#4ade80"        dash={true}  label="Green dotted — manual context link" />
          <div style={{ borderTop: '1px solid var(--border)', paddingTop: 8, color: 'var(--text-muted)', lineHeight: 1.7 }}>
            <div>🟢 Left handle → drag to wire context</div>
            <div>⎇ Right button → fork new branch</div>
            <div>Dashed box below → continue chat</div>
            <div>Double-click → snap tree to view</div>
            <div>Drag node → moves whole subtree</div>
          </div>
        </div>
      )}
    </div>
  );
}

function LegendRow({ color, dash, label }: { color: string; dash: boolean; label: string }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
      <div style={{
        width: 24, height: 2,
        background:  dash ? 'transparent' : color,
        borderTop:   dash ? `2px dashed ${color}` : 'none',
        flexShrink:  0,
      }} />
      <span style={{ color: 'var(--text-muted)' }}>{label}</span>
    </div>
  );
}

// ── Root App ──────────────────────────────────────────────────────────────────

export default function App() {
  const { initVocab } = useTreeStore();
  useEffect(() => { initVocab(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100vh', overflow: 'hidden' }}>
      <TopBar />
      <div style={{ flex: 1, position: 'relative', overflow: 'hidden' }}>
        <BoardView />
      </div>
      <NewTreeBar />
      <ErrorToast />
      <Legend />
    </div>
  );
}

// ── Shared styles ─────────────────────────────────────────────────────────────

const barStyle: React.CSSProperties = {
  display:    'flex',
  alignItems: 'center',
  gap:        10,
  padding:    '0 16px',
  height:     46,
  background: 'var(--surface)',
  borderBottom: '1px solid var(--border)',
  flexShrink: 0,
};

const selectStyle: React.CSSProperties = {
  padding:      '5px 8px',
  fontSize:     12,
  borderRadius: 8,
  border:       '1px solid var(--border)',
  background:   'var(--surface2)',
  color:        'var(--text)',
  flexShrink:   0,
  cursor:       'pointer',
};

const inputStyle: React.CSSProperties = {
  padding:      '5px 10px',
  fontSize:     12,
  borderRadius: 8,
  border:       '1px solid var(--border)',
  background:   'var(--surface2)',
  color:        'var(--text)',
};

const modelTagStyle: React.CSSProperties = {
  fontSize:     11,
  color:        'var(--text-dim)',
  background:   'var(--surface2)',
  border:       '1px solid var(--border)',
  borderRadius: 8,
  padding:      '4px 10px',
  whiteSpace:   'nowrap',
  fontFamily:   'monospace',
};

const toggleWrap: React.CSSProperties = {
  display:      'flex',
  border:       '1px solid var(--border)',
  borderRadius: 8,
  overflow:     'hidden',
  flexShrink:   0,
  background:   'var(--surface2)',
};

const toggleBtn: React.CSSProperties = {
  background: 'transparent',
  color:      'var(--text-muted)',
  padding:    '4px 13px',
  fontSize:   11.5,
  border:     'none',
  cursor:     'pointer',
  fontWeight: 500,
  transition: 'background 0.12s, color 0.12s',
};

const toggleActive: React.CSSProperties = {
  background: 'var(--accent)',
  color:      '#fff',
};

const newTreeBarStyle: React.CSSProperties = {
  padding:    '10px 16px 12px',
  borderTop:  '1px solid var(--border)',
  background: 'var(--surface)',
  flexShrink: 0,
};

const inputWrapStyle: React.CSSProperties = {
  display:      'flex',
  alignItems:   'flex-end',
  gap:          8,
  background:   'var(--surface2)',
  border:       '1px solid var(--border)',
  borderRadius: 12,
  padding:      '6px 6px 6px 14px',
  transition:   'border-color 0.15s, box-shadow 0.15s',
};

const textareaStyle: React.CSSProperties = {
  flex:       1,
  resize:     'none',
  padding:    '4px 0',
  fontSize:   13.5,
  border:     'none',
  background: 'transparent',
  color:      'var(--text)',
  lineHeight: 1.55,
  outline:    'none',
  overflow:   'hidden',
  minHeight:  28,
};

const sendBtnStyle: React.CSSProperties = {
  width:        32,
  height:       32,
  borderRadius: 8,
  border:       'none',
  display:      'flex',
  alignItems:   'center',
  justifyContent: 'center',
  flexShrink:   0,
  transition:   'background 0.12s',
};
