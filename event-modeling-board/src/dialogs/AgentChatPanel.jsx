import { useEffect, useRef, useState } from 'react';
import { renderMarkdown, ScaleButtons } from './InfoDialog.jsx';
import { CommandSelect, formatCost, formatDuration, formatTotalCost, McpCheckbox, TaskStatusIcon, useMcpFlag } from './ModelingTasks.jsx';
import { SpeechInput, useTextEdit } from './SpeechInput.jsx';

export const CHAT_MIN_WIDTH = 300;
const CHAT_MAX_SHARE = 0.7;

const maxWidth = () => Math.max(CHAT_MIN_WIDTH, Math.floor(window.innerWidth * CHAT_MAX_SHARE));
export const clampChatWidth = (width) => Math.min(maxWidth(), Math.max(CHAT_MIN_WIDTH, Math.round(width)));

function Bubble({ own, author, children }) {
  return (
    <div className={`chat-bubble ${own ? 'own' : 'agent'}`}>
      <strong>{author}</strong>
      {children}
    </div>
  );
}

function Markdown({ text }) {
  return <div className="info-preview" dangerouslySetInnerHTML={{ __html: renderMarkdown(text) }} />;
}

function ChatMessages({ task }) {
  const end = useRef(null);
  const last = task.turns[task.turns.length - 1];
  useEffect(() => {
    end.current?.scrollIntoView({ block: 'end' });
  }, [task.id, task.turns.length, last?.response, last?.status]);
  return (
    <div className="chat-messages" role="log" aria-label={`Conversation ${task.title || task.label}`}>
      <div className="chat-scope">{task.scope.type} - {task.modeler}{task.model ? ` (${task.model})` : ''}</div>
      {task.turns.map((turn, index) => (
        <section className="chat-turn" key={turn.id} aria-label={`Message ${index + 1}`}>
          <Bubble own author="You"><Markdown text={turn.prompt} /></Bubble>
          {turn.response && <Bubble author={task.modeler}><Markdown text={turn.response} /></Bubble>}
          {turn.error && turn.error !== turn.response && <div className="chat-error" role="alert">{turn.error}</div>}
          <div className="chat-meta">
            <TaskStatusIcon status={turn.status} /> {formatDuration(turn)} - {formatCost(turn)}
          </div>
        </section>
      ))}
      <div ref={end} />
    </div>
  );
}

function ChatInput({ task, agents, alwaysMcp, onReply }) {
  const active = task.status === 'queued' || task.status === 'running';
  const [prompt, setPrompt] = useState('');
  const { input, apply } = useTextEdit(prompt, setPrompt);
  const [sending, setSending] = useState(false);
  const [mcp, setMcp] = useMcpFlag(alwaysMcp);
  const [error, setError] = useState('');
  const inFlight = useRef(false);
  const modeler = (agents ?? []).find((agent) => agent.agentType === 'modeler' &&
    agent.name.toLowerCase() === task.modeler.toLowerCase());
  const blocked = active || !modeler;
  const notice = active ? 'Wait for the current reply to finish.'
    : !modeler ? `Connect modeler "${task.modeler}" to continue this conversation.` : '';
  const send = async () => {
    if (inFlight.current || blocked || !prompt.trim()) return;
    inFlight.current = true;
    setSending(true);
    setError('');
    try {
      await onReply(task.id, prompt, mcp);
      setPrompt('');
    } catch (err) {
      setError(`Could not send message: ${err.message}`);
    } finally {
      inFlight.current = false;
      setSending(false);
    }
  };
  return (
    <div className="chat-input">
      {!active && <div className="modeling-task-skills">
        <CommandSelect text={prompt} onChange={setPrompt} disabled={blocked || sending} showLabel={false} />
        <SpeechInput onInsert={apply} disabled={blocked || sending} />
      </div>}
      {!active && <div className="chat-editor">
        <textarea
          ref={input}
          className="info-editor" value={prompt} onChange={(event) => setPrompt(event.target.value)}
          aria-label={`Reply to ${task.title || task.label}`} placeholder="Reply" disabled={blocked || sending}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing) return;
            if ((event.key === 'Enter' && !event.shiftKey && !event.ctrlKey && !event.metaKey && !event.altKey) ||
                ((event.ctrlKey || event.metaKey) && !event.shiftKey && !event.altKey && event.key.toLowerCase() === 's')) {
              event.preventDefault();
              if (!event.repeat) send();
            }
          }}
        />
      </div>}
      <div className="chat-send">
        <div className="chat-send-notices">
          {notice && <p className="modeling-task-empty">{notice}</p>}
          {error && <div className="chat-error" role="alert">{error}</div>}
        </div>
        {!active && <McpCheckbox checked={mcp} onChange={setMcp} disabled={blocked || sending} />}
        <button type="button" className="primary" title="Send (Enter or Ctrl+S)" disabled={blocked || sending || !prompt.trim()} onClick={send}>
          {sending ? 'Sending...' : 'Send'}
        </button>
      </div>
    </div>
  );
}

// The Agent Tasks as chats, docked left or right of the board. One task is one chat. Esc never closes it.
export function AgentChatPanel({ queue, agents, alwaysMcp, side, width, onSide, onWidth, onGoTo, onClose }) {
  const [selectedId, setSelectedId] = useState(null);
  const [showList, setShowList] = useState(false);
  const [error, setError] = useState('');
  const knownIds = useRef(null);
  const ids = queue.tasks.map((task) => task.id).join('\n');
  useEffect(() => {
    const current = ids ? ids.split('\n') : [];
    const fresh = knownIds.current ? current.find((id) => !knownIds.current.has(id)) : null;
    knownIds.current = new Set(current);
    setSelectedId((id) => fresh ?? (current.includes(id) ? id : current[0] ?? null));
    if (fresh) setShowList(false);
  }, [ids]);
  const task = queue.tasks.find((item) => item.id === selectedId);
  const openTask = showList ? null : task;

  const startResize = (event) => {
    event.preventDefault();
    const handle = event.currentTarget;
    handle.setPointerCapture(event.pointerId);
    const move = (e) => onWidth(clampChatWidth(side === 'right' ? window.innerWidth - e.clientX : e.clientX));
    const stop = () => {
      handle.removeEventListener('pointermove', move);
      handle.removeEventListener('pointerup', stop);
      handle.removeEventListener('pointercancel', stop);
    };
    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', stop);
    handle.addEventListener('pointercancel', stop);
  };

  const remove = async (item) => {
    if (item.status === 'queued' || item.status === 'running' || !window.confirm(`Delete task "${item.title || item.label}"?`)) return;
    try {
      await queue.remove(item.id);
    } catch (err) {
      setError(`Could not delete task: ${err.message}`);
    }
  };

  return (
    <aside
      className={`agent-chat ${side}`} style={{ width }} aria-label="Agent Chat"
      onKeyDown={(e) => e.stopPropagation()}
    >
      <div
        className="agent-chat-resize" role="separator" aria-orientation="vertical" aria-label="Resize Agent Chat"
        onPointerDown={startResize}
      />
      <div className="agent-chat-header">
        {openTask && (
          <button
            type="button" className="agent-chat-button agent-chat-back" title="Back to chats" aria-label="Back to chats"
            onClick={() => setShowList(true)}
          >
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M7 3L2 8l5 5M2 8h12" />
            </svg>
          </button>
        )}
        {openTask && <TaskStatusIcon status={openTask.status} />}
        <div className="agent-chat-heading">
          <span className="agent-chat-title" title={openTask?.label}>{openTask ? openTask.title || openTask.label : 'Agent Chat'}</span>
          <div className="agent-chat-controls">
            {openTask && openTask.scope.type !== 'context' && (
              <button
                type="button" className="agent-chat-button" title="Go to target on the board"
                aria-label="Go to target on the board" onClick={() => onGoTo(openTask.scope)}
              >
                <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden="true">
                  <circle cx="8" cy="8" r="4.5" />
                  <circle cx="8" cy="8" r="1" fill="currentColor" />
                  <path d="M8 .8v2.4M8 12.8v2.4M.8 8h2.4M12.8 8h2.4" />
                </svg>
              </button>
            )}
            <ScaleButtons />
            <button
              type="button" className="agent-chat-button"
              title={side === 'right' ? 'Pin to the left' : 'Pin to the right'}
              aria-label={side === 'right' ? 'Pin to the left' : 'Pin to the right'}
              onClick={() => onSide(side === 'right' ? 'left' : 'right')}
            >
              <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
                <rect x="1.75" y="2.75" width="12.5" height="10.5" rx="1.5" />
                <path d={side === 'right' ? 'M5.5 2.75v10.5' : 'M10.5 2.75v10.5'} />
              </svg>
            </button>
            <button type="button" className="agent-chat-button" title="Close" aria-label="Close" onClick={onClose}>
              <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                <path d="M3.5 3.5l9 9M12.5 3.5l-9 9" />
              </svg>
            </button>
          </div>
        </div>
        {openTask && <span className="chat-cost">{formatTotalCost(openTask.turns)}</span>}
      </div>
      {queue.error && <div className="chat-error" role="alert">{queue.error}</div>}
      {error && <div className="chat-error" role="alert">{error}</div>}
      {openTask ? (
        <>
          <ChatMessages task={task} />
          <ChatInput key={task.id} task={task} agents={agents} alwaysMcp={alwaysMcp} onReply={queue.reply} />
        </>
      ) : queue.tasks.length ? (
        <nav className="agent-chat-list" aria-label="Chats">
          {queue.tasks.map((item) => {
            const active = item.status === 'queued' || item.status === 'running';
            return (
              <div key={item.id} className="agent-chat-list-item">
                <button
                  type="button" className="agent-chat-list-open"
                  onClick={() => {
                    setSelectedId(item.id);
                    setShowList(false);
                  }}
                >
                  <TaskStatusIcon status={item.status} />
                  <span className="agent-chat-list-title" title={item.label}>{item.title || item.label}</span>
                  <span className="chat-cost">{formatTotalCost(item.turns)}</span>
                </button>
                <button
                  type="button" className="agent-chat-button" aria-label={`Delete ${item.title || item.label}`}
                  title={active ? 'Wait for the current reply to finish' : 'Delete task'}
                  disabled={active} onClick={() => remove(item)}
                >
                  <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M2.5 4h11M6 4V2.5h4V4M4 4l.7 9.5h6.6L12 4M6.5 6.5v4M9.5 6.5v4" />
                  </svg>
                </button>
              </div>
            );
          })}
        </nav>
      ) : <p className="chat-empty">No agent tasks.</p>}
    </aside>
  );
}
