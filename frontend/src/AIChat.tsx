import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from 'react';
import { MessageSquare, Plus, Send, Trash2, Bot, UserRound, LoaderCircle, PanelLeftClose, PanelLeftOpen, RotateCw, Paperclip, FileText, X, Check } from 'lucide-react';
import { api, ApiError, localizedApiMessage } from './services/api';
import { useI18n } from './i18n';
import { useNotifications } from './notifications';
import { StemFormula, renderInlineStemMarkdown } from './stemMath';

type ChatMessage = { id: string; role: 'user' | 'assistant'; content: string; created_at: string; sources?: PDFSource[] };
type Conversation = { id: string; title: string; updated_at: string; created_at: string };
type PDFDocument = { id: string; file_name: string; mime_type: string; file_size_bytes: number; status: 'PROCESSING' | 'READY' | 'FAILED'; page_count: number | null; extracted_char_count: number | null; failure_code: string | null };
type PDFSource = { document_id: string; file_name: string; page_number: number; excerpt: string };

function InlineMarkdown({ text }: { text: string }) {
  return <>{renderInlineStemMarkdown(text)}</>;
}

function isTableSeparator(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed.includes('|')) return false;
  const cells = trimmed.replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim());
  return cells.length >= 2 && cells.every((cell) => /^:?-{3,}:?$/.test(cell));
}

function splitTableRow(line: string): string[] {
  return line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((cell) => cell.trim());
}

function SafeMarkdown({ content }: { content: string }) {
  const blocks = content.split(/```([^\n]*)\n([\s\S]*?)```/g);
  return <div className="chat-markdown">{blocks.map((block, index) => {
    if (index % 3 === 1) return null;
    if (index % 3 === 2) return <pre key={index}><code>{block}</code></pre>;
    const segments = block.split(/(\$\$[\s\S]+?\$\$|\\\[[\s\S]+?\\\])/g);
    return <div key={index}>{segments.map((segment, segIdx) => {
      if (!segment) return null;
      if (segment.startsWith('$$') && segment.endsWith('$$') && segment.length > 4) {
        return <StemFormula key={segIdx} expr={segment.slice(2, -2)} display />;
      }
      if (segment.startsWith('\\[') && segment.endsWith('\\]') && segment.length > 4) {
        return <StemFormula key={segIdx} expr={segment.slice(2, -2)} display />;
      }
      const lines = segment.split('\n');
      const nodes: ReactNode[] = [];
      let paragraph: string[] = [];
      let unorderedList: string[] = [];
      let orderedList: string[] = [];
      const flushParagraph = () => {
        if (paragraph.length) {
          nodes.push(<p key={`p-${nodes.length}`}>{paragraph.map((line, i) => <span key={i}>{i > 0 && <br />}<InlineMarkdown text={line} /></span>)}</p>);
          paragraph = [];
        }
      };
      const flushUnordered = () => {
        if (unorderedList.length) {
          nodes.push(<ul key={`ul-${nodes.length}`}>{unorderedList.map((line, i) => <li key={i}><InlineMarkdown text={line} /></li>)}</ul>);
          unorderedList = [];
        }
      };
      const flushOrdered = () => {
        if (orderedList.length) {
          nodes.push(<ol key={`ol-${nodes.length}`}>{orderedList.map((line, i) => <li key={i}><InlineMarkdown text={line} /></li>)}</ol>);
          orderedList = [];
        }
      };
      const flushAll = () => { flushParagraph(); flushUnordered(); flushOrdered(); };

      for (let lineIdx = 0; lineIdx < lines.length; lineIdx += 1) {
        const line = lines[lineIdx];
        // Markdown table detection: header row + separator row + body rows
        if (line.includes('|') && lineIdx + 1 < lines.length && isTableSeparator(lines[lineIdx + 1])) {
          flushAll();
          const headers = splitTableRow(line);
          const rows: string[][] = [];
          lineIdx += 2;
          while (lineIdx < lines.length && lines[lineIdx].trim() && lines[lineIdx].includes('|')) {
            rows.push(splitTableRow(lines[lineIdx]));
            lineIdx += 1;
          }
          lineIdx -= 1;
          nodes.push(
            <div className="chat-table-wrap" key={`tbl-${nodes.length}`}>
              <table>
                <thead>
                  <tr>{headers.map((cell, ci) => <th key={ci}><InlineMarkdown text={cell} /></th>)}</tr>
                </thead>
                <tbody>
                  {rows.map((row, ri) => <tr key={ri}>{headers.map((_, ci) => <td key={ci}><InlineMarkdown text={row[ci] ?? ''} /></td>)}</tr>)}
                </tbody>
              </table>
            </div>,
          );
          continue;
        }
        const ulItem = line.match(/^\s*[-*]\s+(.+)$/);
        const olItem = line.match(/^\s*\d+\.\s+(.+)$/);
        if (ulItem) { flushParagraph(); flushOrdered(); unorderedList.push(ulItem[1]); }
        else if (olItem) { flushParagraph(); flushUnordered(); orderedList.push(olItem[1]); }
        else if (!line.trim()) { flushAll(); }
        else { flushUnordered(); flushOrdered(); paragraph.push(line); }
      }
      flushAll();
      return <div key={segIdx}>{nodes}</div>;
    })}</div>;
  })}</div>;
}

function ApiErrorDetails({ error, t }: { error: unknown; t: (key: string, values?: Record<string, string | number>) => string }) {
  if (!(error instanceof ApiError)) return null;
  return <details className="error-details">
    <summary>{t('errors.debugDetails')}</summary>
    <code>{error.status ? `HTTP ${error.status} · ` : ''}{error.code}</code>
    {error.requestId && <small>{t('errors.requestId', { id: error.requestId })}</small>}
  </details>;
}

export default function AIChat({
  token,
  allowPdfContext = true,
  compact = false,
  onClose,
}: {
  token: string;
  allowPdfContext?: boolean;
  compact?: boolean;
  onClose?: () => void;
}) {
  const { t, formatDateTime } = useI18n();
  const { notify } = useNotifications();
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [selectedId, setSelectedId] = useState('');
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState('');
  const [loadingList, setLoadingList] = useState(true);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [sending, setSending] = useState(false);
  const [creating, setCreating] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(!compact);
  const [error, setError] = useState<unknown>(null);
  const [retryText, setRetryText] = useState('');
  const [documents, setDocuments] = useState<PDFDocument[]>([]);
  const [selectedDocumentIds, setSelectedDocumentIds] = useState<string[]>([]);
  const [loadingDocuments, setLoadingDocuments] = useState(allowPdfContext);
  const [uploadingPDF, setUploadingPDF] = useState(false);
  const [pdfError, setPdfError] = useState<unknown>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const messagesRef = useRef<HTMLDivElement>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const listRequest = useRef(0);
  const historyRequest = useRef(0);

  const loadConversations = async () => {
    const requestId = ++listRequest.current;
    setLoadingList(true);
    try {
      const result = await api('/ai/conversations', token);
      if (requestId === listRequest.current) setConversations(Array.isArray(result) ? result : []);
    } catch (cause) {
      if (requestId === listRequest.current) setError(cause);
    } finally {
      if (requestId === listRequest.current) setLoadingList(false);
    }
  };

  useEffect(() => { void loadConversations(); }, [token]);
  const loadDocuments = async (showLoading = false) => {
    if (!allowPdfContext) {
      setDocuments([]);
      setLoadingDocuments(false);
      setPdfError(null);
      return;
    }
    if (showLoading) setLoadingDocuments(true);
    try {
      const result = await api('/ai/documents', token);
      setDocuments(Array.isArray(result) ? result : []);
      setPdfError(null);
    } catch (cause) { setPdfError(cause); }
    finally { if (showLoading) setLoadingDocuments(false); }
  };
  useEffect(() => {
    if (!allowPdfContext) {
      setDocuments([]);
      setSelectedDocumentIds([]);
      setLoadingDocuments(false);
      setPdfError(null);
      return;
    }
    void loadDocuments(true);
  }, [token, allowPdfContext]);
  useEffect(() => {
    if (!allowPdfContext || !documents.some((document) => document.status === 'PROCESSING')) return;
    const timer = window.setInterval(() => { void loadDocuments(); }, 1800);
    return () => window.clearInterval(timer);
  }, [documents, token, allowPdfContext]);
  useEffect(() => {
    if (messagesRef.current) {
      messagesRef.current.scrollTop = messagesRef.current.scrollHeight;
    }
    endRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'end' });
  }, [messages, sending, loadingMessages]);

  const openConversation = async (id: string) => {
    const requestId = ++historyRequest.current;
    setSelectedId(id);
    setMessages([]);
    setSelectedDocumentIds([]);
    setError(null);
    setRetryText('');
    setLoadingMessages(true);
    try {
      const [result, contexts] = await Promise.all([
        api(`/ai/conversations/${encodeURIComponent(id)}/messages`, token),
        allowPdfContext
          ? api(`/ai/conversations/${encodeURIComponent(id)}/documents`, token).catch((cause) => { if (requestId === historyRequest.current) setPdfError(cause); return []; })
          : Promise.resolve([]),
      ]);
      if (requestId === historyRequest.current) {
        setMessages(Array.isArray(result) ? result : []);
        setSelectedDocumentIds(Array.isArray(contexts) ? contexts.filter((document: PDFDocument) => document.status === 'READY').map((document: PDFDocument) => document.id) : []);
      }
    } catch (cause) {
      if (requestId === historyRequest.current) setError(cause);
    } finally {
      if (requestId === historyRequest.current) setLoadingMessages(false);
    }
  };

  const newConversation = async () => {
    setCreating(true);
    setError(null);
    try {
      const conversation = await api('/ai/conversations', token, { method: 'POST', body: JSON.stringify({}) }) as Conversation;
      setConversations((current) => [conversation, ...current.filter((item) => item.id !== conversation.id)]);
      ++historyRequest.current;
      setSelectedId(conversation.id);
      setMessages([]);
      setSelectedDocumentIds([]);
      setRetryText('');
      notify('success', t('toast.aiConversationCreated'));
    } catch (cause) { setError(cause); }
    finally { setCreating(false); }
  };

  const removeConversation = async (conversation: Conversation) => {
    if (!window.confirm(t('ai.deleteConfirm', { title: conversation.title }))) return;
    setError(null);
    try {
      await api(`/ai/conversations/${encodeURIComponent(conversation.id)}`, token, { method: 'DELETE' });
      const remaining = conversations.filter((item) => item.id !== conversation.id);
      setConversations(remaining);
      if (selectedId === conversation.id) {
        ++historyRequest.current;
        setSelectedId('');
        setMessages([]);
        setSelectedDocumentIds([]);
      }
      notify('success', t('toast.aiConversationDeleted'));
    } catch (cause) { setError(cause); }
  };

  const uploadPDF = async (file?: File) => {
    if (!file) return;
    setUploadingPDF(true);
    setPdfError(null);
    const body = new FormData();
    body.append('file', file);
    try {
      const document = await api('/ai/documents', token, { method: 'POST', body }) as PDFDocument;
      setDocuments((current) => [document, ...current.filter((item) => item.id !== document.id)]);
      notify('success', t('toast.aiPdfUploaded'));
      await loadDocuments();
    } catch (cause) { setPdfError(cause); }
    finally { setUploadingPDF(false); if (fileInput.current) fileInput.current.value = ''; }
  };

  const retryPDF = async (document: PDFDocument) => {
    setPdfError(null);
    try {
      const updated = await api(`/ai/documents/${encodeURIComponent(document.id)}/retry`, token, { method: 'POST' }) as PDFDocument;
      setDocuments((current) => current.map((item) => item.id === updated.id ? updated : item));
      notify('success', t('toast.aiPdfRetried'));
    } catch (cause) { setPdfError(cause); }
  };

  const removePDF = async (document: PDFDocument) => {
    if (!window.confirm(t('ai.pdfDeleteConfirm', { name: document.file_name }))) return;
    setPdfError(null);
    try {
      await api(`/ai/documents/${encodeURIComponent(document.id)}`, token, { method: 'DELETE' });
      setDocuments((current) => current.filter((item) => item.id !== document.id));
      setSelectedDocumentIds((current) => current.filter((id) => id !== document.id));
      notify('success', t('toast.aiPdfDeleted'));
    } catch (cause) { setPdfError(cause); }
  };

  const toggleDocument = (document: PDFDocument) => {
    if (document.status !== 'READY') return;
    setSelectedDocumentIds((current) => current.includes(document.id)
      ? current.filter((id) => id !== document.id)
      : current.length < 5 ? [...current, document.id] : current);
  };

  const send = async (content = draft) => {
    const text = content.trim();
    if (!text || sending) return;
    setSending(true);
    setError(null);
    setRetryText('');
    let conversationId = selectedId;
    try {
      if (!conversationId) {
        const conversation = await api('/ai/conversations', token, { method: 'POST', body: JSON.stringify({ title: text.slice(0, 120) }) }) as Conversation;
        conversationId = conversation.id;
        setSelectedId(conversationId);
        setMessages([]);
      }
      const result = await api(`/ai/conversations/${encodeURIComponent(conversationId)}/messages`, token, {
        method: 'POST', body: JSON.stringify({ content: text, ...(allowPdfContext && selectedDocumentIds.length ? { document_ids: selectedDocumentIds } : {}) }),
      }) as { user_message: ChatMessage; assistant_message: ChatMessage; conversation_id: string };
      if (selectedId === conversationId || !selectedId) setMessages((current) => [...current, result.user_message, result.assistant_message]);
      setDraft('');
      await loadConversations();
    } catch (cause) {
      setError(cause);
      setRetryText(text);
      if (conversationId) {
        const conversationsResult = await api('/ai/conversations', token).catch(() => null);
        if (Array.isArray(conversationsResult)) setConversations(conversationsResult);
      }
    } finally { setSending(false); }
  };

  const submit = (event: FormEvent) => { event.preventDefault(); void send(); };
  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); void send(); }
  };
  const activeConversation = conversations.find((conversation) => conversation.id === selectedId);
  const selectedDocuments = documents.filter((document) => selectedDocumentIds.includes(document.id) && document.status === 'READY');
  const needsMigration = error instanceof ApiError && error.status === 503 && (/AI chat storage|schema is incomplete/i.test(error.message) || error.code === 'AI_STORAGE_UNAVAILABLE');
  const errorMessage = needsMigration || (error instanceof ApiError && error.code === 'AI_STORAGE_UNAVAILABLE') ? t('errors.AI_STORAGE_UNAVAILABLE')
    : error instanceof ApiError && error.status === 503 ? t('errors.AI_PROVIDER_UNAVAILABLE')
    : error instanceof ApiError && error.status === 502 ? t('errors.AI_INVALID_RESPONSE')
      : error instanceof ApiError && error.status === 504 ? t('errors.AI_REQUEST_TIMEOUT')
        : localizedApiMessage(error, t);
  const pdfNeedsMigration = pdfError instanceof ApiError && pdfError.code === 'AI_STORAGE_UNAVAILABLE';
  const pdfErrorMessage = pdfNeedsMigration ? t('errors.AI_STORAGE_UNAVAILABLE') : localizedApiMessage(pdfError, t);

  const inputId = compact ? 'floating-ai-chat-input' : 'ai-chat-input';

  return <section className={`ai-chat ${compact ? 'ai-chat-compact' : ''} ${sidebarOpen ? '' : 'history-collapsed'}`} aria-label={t('ai.chatTitle')}>
    <aside className="ai-chat-history" aria-label={t('ai.history')}>
      <div className="ai-history-heading">
        <h3>{t('ai.history')}</h3>
        <button type="button" className="icon-btn" aria-label={t('ai.collapseHistory')} onClick={() => setSidebarOpen(false)}><PanelLeftClose size={17} /></button>
      </div>
      {allowPdfContext && <section className="ai-pdf-library" aria-label={t('ai.pdfLibrary')}>
        <div className="ai-pdf-library-heading"><div><b><FileText size={15} />{t('ai.pdfLibrary')}</b><small>{t('ai.pdfHelp')}</small></div><button type="button" className="secondary ai-pdf-upload" onClick={() => fileInput.current?.click()} disabled={uploadingPDF}><Paperclip size={14} />{uploadingPDF ? t('ai.pdfUploading') : t('ai.pdfAttach')}</button><input ref={fileInput} className="sr-only" type="file" accept=".pdf,application/pdf" aria-label={t('ai.pdfAttach')} onChange={(event) => void uploadPDF(event.target.files?.[0])} /></div>
        {Boolean(pdfError) && <div className="ai-pdf-error" role="alert"><div><span>{pdfErrorMessage}</span>{pdfNeedsMigration && <small>{t('ai.pdfMigrationHint')}</small>}<ApiErrorDetails error={pdfError} t={t} /></div></div>}
        {loadingDocuments ? <p className="ai-pdf-muted" role="status">{t('common.loading')}</p> : documents.length ? <ul className="ai-pdf-list">{documents.map((document) => {
          const failureKey = `ai.pdfError.${document.failure_code || 'PDF_PROCESSING_FAILED'}`;
          const failureLabel = t(failureKey);
          const resolvedFailure = failureLabel === failureKey ? t('ai.pdfError.PDF_PROCESSING_FAILED') : failureLabel;
          return <li key={document.id}>
          <label className="ai-pdf-document"><input type="checkbox" checked={selectedDocumentIds.includes(document.id)} disabled={document.status !== 'READY' || (!selectedDocumentIds.includes(document.id) && selectedDocumentIds.length >= 5)} onChange={() => toggleDocument(document)} /><FileText size={15} /><span className="ai-pdf-document-name"><b>{document.file_name}</b><small>{document.status === 'READY' ? t('ai.pdfStatus.ready', { pages: document.page_count || 0 }) : t(`ai.pdfStatus.${document.status.toLowerCase()}`)}</small>{document.status === 'FAILED' && <small className="ai-pdf-failure">{resolvedFailure}</small>}</span></label>
          <div className={`ai-pdf-status ${document.status.toLowerCase()}`}>{document.status === 'PROCESSING' ? <LoaderCircle size={14} className="spin" /> : document.status === 'READY' ? <Check size={14} /> : null}</div>
          {document.status === 'FAILED' && <button className="ai-pdf-action" type="button" aria-label={t('ai.pdfRetry', { name: document.file_name })} onClick={() => void retryPDF(document)}><RotateCw size={13} /></button>}
          <button className="ai-pdf-action" type="button" aria-label={t('ai.pdfDelete', { name: document.file_name })} onClick={() => void removePDF(document)}><X size={14} /></button>
        </li>;
        })}</ul> : <p className="ai-pdf-muted">{t('ai.pdfNoDocuments')}</p>}
      </section>}
      <button className="primary ai-new-chat" type="button" onClick={() => void newConversation()} disabled={creating || sending}><Plus size={16} />{t('ai.newConversation')}</button>
      {loadingList ? <p className="ai-muted" role="status">{t('common.loading')}</p> : conversations.length ? <ul className="ai-conversation-list">{conversations.map((conversation) => <li key={conversation.id} className={conversation.id === selectedId ? 'selected' : ''}>
        <button type="button" className="ai-conversation-open" onClick={() => void openConversation(conversation.id)}><MessageSquare size={15} /><span>{conversation.title || t('ai.untitled')}</span></button>
        <button type="button" className="ai-delete" aria-label={t('ai.deleteConversation', { title: conversation.title })} onClick={() => void removeConversation(conversation)}><Trash2 size={14} /></button>
      </li>)}</ul> : <p className="ai-muted">{t('ai.noConversations')}</p>}
    </aside>
    <div className="ai-chat-main ai-chat-window">
      <header className="ai-chat-header">
        {!sidebarOpen && <button type="button" className="icon-btn" aria-label={t('ai.expandHistory')} onClick={() => setSidebarOpen(true)}><PanelLeftOpen size={17} /></button>}
        <div><p className="eyebrow">{t('ai.chatEyebrow')}</p><h3>{activeConversation?.title || t('ai.chatTitle')}</h3></div>
        {selectedId && !compact && <span className="ai-secure-label"><Bot size={15} />{t('ai.privateConversation')}</span>}
        {onClose && <button type="button" className="icon-btn floating-chat-close" aria-label={t('ai.floatingClose')} onClick={onClose}><X size={17} /></button>}
      </header>
      {allowPdfContext && selectedDocuments.length>0 && <div className="ai-context-active"><span><Paperclip size={14}/>{t('ai.pdfContextActive')}</span>{selectedDocuments.map((document)=><button type="button" key={document.id} onClick={()=>toggleDocument(document)} title={t('ai.pdfRemoveContext',{name:document.file_name})}>{document.file_name}<X size={12}/></button>)}</div>}
      <div ref={messagesRef} className="ai-messages" aria-live="polite" aria-busy={loadingMessages || sending}>
        {!selectedId && !messages.length && <div className="ai-chat-empty"><div className="ai-chat-empty-icon"><Bot size={24} /></div><h4>{t('ai.welcomeTitle')}</h4><p>{t('ai.welcomeBody')}</p></div>}
        {loadingMessages && <div className="ai-chat-loading" role="status"><LoaderCircle className="spin" size={19} />{t('ai.loadingHistory')}</div>}
        {messages.map((message) => <article className={`ai-message ${message.role}`} key={message.id}>
          <div className="ai-message-avatar">{message.role === 'assistant' ? <Bot size={17} /> : <UserRound size={17} />}</div>
          <div className="ai-message-body"><div className="ai-message-meta"><b>{message.role === 'assistant' ? t('ai.assistant') : t('ai.you')}</b><time dateTime={message.created_at}>{formatDateTime(message.created_at)}</time></div><SafeMarkdown content={message.content} />{message.sources?.length ? <div className="ai-citations" aria-label={t('ai.pdfSources')}><b>{t('ai.pdfSources')}:</b>{message.sources.map((source,index)=><span className="ai-citation" key={`${source.document_id}-${source.page_number}-${index}`}><FileText size={13}/>{source.file_name} · {t('ai.pageCitation',{page:source.page_number})}</span>)}</div> : null}</div>
        </article>)}
        {sending && <div className="ai-message assistant" role="status"><div className="ai-message-avatar"><Bot size={17} /></div><div className="ai-message-body"><div className="ai-chat-loading"><LoaderCircle className="spin" size={18} />{t('ai.thinking')}</div></div></div>}
        <div ref={endRef} />
      </div>
      {Boolean(error) && <div className="ai-chat-error" role="alert"><div><span>{errorMessage}</span>{needsMigration && <small className="ai-migration-hint">{t('ai.migrationHint')}</small>}<ApiErrorDetails error={error} t={t} /></div>{retryText && <button type="button" className="secondary" disabled={sending} onClick={() => void send(retryText)}><RotateCw size={14} />{t('common.retry')}</button>}</div>}
      <form className="ai-composer" onSubmit={submit}>
        <label className="sr-only" htmlFor={inputId}>{t('ai.messagePlaceholder')}</label>
        <textarea id={inputId} value={draft} maxLength={8000} rows={compact ? 2 : 3} placeholder={t('ai.messagePlaceholder')} onChange={(event) => setDraft(event.target.value)} onKeyDown={handleKeyDown} disabled={sending} />
        <div className="ai-composer-footer"><span>{t('ai.enterHint')}</span><button type="submit" className="primary" disabled={sending || !draft.trim()}><Send size={15} />{sending ? t('ai.sending') : t('ai.send')}</button></div>
      </form>
    </div>
  </section>;
}
