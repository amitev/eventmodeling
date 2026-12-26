import { useEffect, useRef, useState } from 'react';
import { renderMarkdown, ScaleButtons } from './InfoDialog.jsx';
import { DockCloseButton, DockPanel, DockSideButton } from './DockPanel.jsx';
import { CommandSelect, formatCost, formatDuration, formatTotalCost, McpCheckbox, TaskStatusIcon, useMcpFlag } from './ModelingTasks.jsx';
import { SpeechInput, useTextEdit } from './SpeechInput.jsx';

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

function ChatInput({ task, connected, alwaysMcp, onReply }) {
  const active = task.status === 'queued' || task.status === 'running';
  const [prompt, setPrompt] = useState('');
  const { input, apply } = useTextEdit(prompt, setPrompt);
  const [sending, setSending] = useState(false);
  const [mcp, setMcp] = useMcpFlag(alwaysMcp);
  const [error, setError] = useState('');
  const inFlight = useRef(false);
  const blocked = active || !connected;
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
          {active && <p className="modeling-task-empty">Wait for the current reply to finish.</p>}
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

function ChatHeader({ task, side, onSide, onBack, onGoTo, onClose }) {
  const title = task ? task.title || task.label : 'Agent Chat';
  return (
    <header className="chat-header">
      <div className="chat-title-row">
        {task && (
          <button type="button" className="agent-chat-button agent-chat-back" title="Back to chats" aria-label="Back to chats" onClick={onBack}>
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M7 3L2 8l5 5M2 8h12" />
            </svg>
          </button>
        )}
        {task && <TaskStatusIcon status={task.status} />}
        <h2 className="chat-title" title={title}>{title}</h2>
        <details className="chat-options" onBlur={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open = false;
        }} onKeyDown={(event) => {
          if (event.key !== 'Escape' || !event.currentTarget.open) return;
          event.preventDefault();
          event.currentTarget.open = false;
          event.currentTarget.querySelector('summary').focus();
        }}>
          <summary className="agent-chat-button" title="Chat options" aria-label="Chat options">
            <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
              <circle cx="3" cy="8" r="1.3" />
              <circle cx="8" cy="8" r="1.3" />
              <circle cx="13" cy="8" r="1.3" />
            </svg>
          </summary>
          <div className="chat-option-controls">
            <ScaleButtons />
            <DockSideButton side={side} onSide={onSide} />
          </div>
        </details>
        <DockCloseButton onClose={onClose} />
      </div>
      {task && (
        <div className="chat-target-row">
          {task.scope.type === 'context' ? (
            <span className="chat-target" title={task.label}>{task.label}</span>
          ) : (
            <button
              type="button" className="chat-target" title={`Go to target on the board: ${task.label}`}
              aria-label={`Go to target on the board: ${task.label}`} onClick={() => onGoTo(task.scope)}
            >
              <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden="true">
                <circle cx="8" cy="8" r="4.5" />
                <circle cx="8" cy="8" r="1" fill="currentColor" />
                <path d="M8 .8v2.4M8 12.8v2.4M.8 8h2.4M12.8 8h2.4" />
              </svg>
              <span>{task.label}</span>
            </button>
          )}
          <span className="chat-cost">{formatTotalCost(task.turns)}</span>
        </div>
      )}
    </header>
  );
}

// The Agent Tasks as chats, docked left or right of the board. One task is one chat. Esc never closes it.
export function AgentChatPanel({ queue, agents, alwaysMcp, side, width, onSide, onWidth, onGoTo, onClose, hidden = false }) {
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
  const connected = !!openTask && (agents ?? []).some((agent) => agent.agentType === 'modeler' &&
    agent.name.toLowerCase() === openTask.modeler.toLowerCase());

  const remove = async (item) => {
    if (item.status === 'queued' || item.status === 'running' || !window.confirm(`Delete task "${item.title || item.label}"?`)) return;
    try {
      await queue.remove(item.id);
    } catch (err) {
      setError(`Could not delete task: ${err.message}`);
    }
  };

  return (
    <DockPanel label="Agent Chat" side={side} width={width} onWidth={onWidth} hidden={hidden}>
      <ChatHeader task={openTask} side={side} onSide={onSide} onBack={() => setShowList(true)} onGoTo={onGoTo} onClose={onClose} />
      {queue.error && <div className="chat-error" role="alert">{queue.error}</div>}
      {error && <div className="chat-error" role="alert">{error}</div>}
      {openTask ? (
        <>
          <div role="status" className={connected ? undefined : 'chat-connection-notice'}>
            {!connected && <><strong>{openTask.modeler} disconnected</strong> Connect this modeler to reply.</>}
          </div>
          <ChatMessages task={openTask} />
          <ChatInput key={openTask.id} task={openTask} connected={connected} alwaysMcp={alwaysMcp} onReply={queue.reply} />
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
    </DockPanel>
  );
}
