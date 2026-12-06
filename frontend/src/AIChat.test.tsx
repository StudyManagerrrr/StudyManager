// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { I18nProvider } from './i18n';

const mocks = vi.hoisted(() => ({ api: vi.fn() }));
vi.mock('./services/api', async (importOriginal) => ({ ...(await importOriginal<typeof import('./services/api')>()), api: mocks.api }));

import { ApiError } from './services/api';
import AIChat from './AIChat';

const one = { id: 'conversation-1', title: 'Algebra', created_at: '2026-04-01T10:00:00Z', updated_at: '2026-04-01T10:00:00Z' };
const two = { id: 'conversation-2', title: 'Geometry', created_at: '2026-04-02T10:00:00Z', updated_at: '2026-04-02T10:00:00Z' };
const pdfDocument = { id: 'pdf-1', file_name: 'biology.pdf', mime_type: 'application/pdf', file_size_bytes: 128, status: 'READY', page_count: 2, extracted_char_count: 900, failure_code: null };
const message = (id: string, role: 'user' | 'assistant', content: string) => ({ id, role, content, created_at: '2026-04-01T10:00:00Z' });
function renderChat() { return render(<I18nProvider><AIChat token="student-token" /></I18nProvider>); }

describe('Student AI chat UI', () => {
  beforeEach(() => { localStorage.clear(); localStorage.setItem('guardian_language', 'en'); mocks.api.mockReset(); });
  afterEach(() => { cleanup(); vi.restoreAllMocks(); localStorage.clear(); });

  it('loads conversation history, opens an old conversation, and scopes requests with the current token', async () => {
    mocks.api.mockImplementation(async (path: string, token: string) => {
      expect(token).toBe('student-token');
      if (path === '/ai/conversations') return [one, two];
      if (path.endsWith('/conversation-1/messages')) return [message('m1', 'user', 'Explain fractions'), message('m2', 'assistant', 'A fraction is a part of a whole.')];
      if (path.endsWith('/conversation-2/messages')) return [message('m3', 'assistant', 'A triangle has three sides.')];
      if (path.endsWith('/conversation-1/documents')) return [pdfDocument];
      if (path === '/ai/documents') return [pdfDocument];
      return [];
    });
    renderChat();
    fireEvent.click(await screen.findByRole('button', { name: 'Algebra' }));
    expect(await screen.findByText('A fraction is a part of a whole.')).toBeTruthy();
    expect(document.querySelector('.ai-context-active')?.textContent).toContain('biology.pdf');
    fireEvent.click(screen.getByRole('button', { name: 'Geometry' }));
    expect(await screen.findByText('A triangle has three sides.')).toBeTruthy();
    expect(screen.queryByText('A fraction is a part of a whole.')).toBeNull();
    expect(document.querySelector('.ai-context-active')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Collapse conversation history' }));
    expect(document.querySelector('.ai-chat')?.classList.contains('history-collapsed')).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Expand conversation history' }));
    expect(document.querySelector('.ai-chat')?.classList.contains('history-collapsed')).toBe(false);
  });

  it('creates a conversation and sends a real API request, showing the persisted AI response', async () => {
    let created = false;
    mocks.api.mockImplementation(async (path: string, _token: string, options?: RequestInit) => {
      if (path === '/ai/conversations' && options?.method === 'POST') { created = true; return { ...one, title: 'Help with algebra' }; }
      if (path === '/ai/conversations' && !options?.method) return created ? [{ ...one, title: 'Help with algebra' }] : [];
      if (path.endsWith('/messages') && options?.method === 'POST') return {
        conversation_id: one.id,
        user_message: message('u1', 'user', 'Explain x + 2 = 5'),
        assistant_message: message('a1', 'assistant', 'Subtract **2** from both sides.\n\n```text\nx = 3\n```'),
      };
      return [];
    });
    renderChat();
    const input = await screen.findByRole('textbox', { name: 'Ask your AI tutor...' });
    fireEvent.change(input, { target: { value: 'Explain x + 2 = 5' } });
    fireEvent.keyDown(input, { key: 'Enter', code: 'Enter' });
    await waitFor(() => expect(document.querySelector('.ai-message.assistant .chat-markdown p')?.textContent).toBe('Subtract 2 from both sides.'));
    expect(document.querySelector('.chat-markdown pre')?.textContent?.trim()).toBe('x = 3');
    expect(mocks.api).toHaveBeenCalledWith('/ai/conversations', 'student-token', { method: 'POST', body: JSON.stringify({ title: 'Explain x + 2 = 5' }) });
    expect(mocks.api).toHaveBeenCalledWith(`/ai/conversations/${one.id}/messages`, 'student-token', { method: 'POST', body: JSON.stringify({ content: 'Explain x + 2 = 5' }) });
  });

  it('keeps Shift+Enter in the draft and confirms deletion for supported conversations', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    mocks.api.mockImplementation(async (path: string, _token: string, options?: RequestInit) => {
      if (path === '/ai/conversations' && options?.method === 'DELETE') return { id: one.id, deleted: true };
      if (path === '/ai/conversations' && options?.method !== 'DELETE') return options?.method === 'DELETE' ? null : [one];
      if (path.endsWith('/messages')) return [];
      return [];
    });
    renderChat();
    const removeButton = await screen.findByRole('button', { name: 'Delete Algebra' });
    fireEvent.click(removeButton);
    expect(confirm).toHaveBeenCalled();
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Algebra' })).toBeNull());
    const input = screen.getByRole('textbox', { name: 'Ask your AI tutor...' });
    fireEvent.change(input, { target: { value: 'Line one' } });
    fireEvent.keyDown(input, { key: 'Enter', shiftKey: true });
    expect((input as HTMLTextAreaElement).value).toBe('Line one');
  });

  it('shows processing state and recovers from a localized rate limit error with retry', async () => {
    let sendCount = 0;
    let release!: (value: any) => void;
    mocks.api.mockImplementation((path: string, _token: string, options?: RequestInit) => {
      if (path === '/ai/conversations') return Promise.resolve([one]);
      if (path.endsWith('/messages') && !options?.method) return Promise.resolve([]);
      if (path.endsWith('/messages') && options?.method === 'POST') {
        sendCount += 1;
        if (sendCount === 1) return Promise.reject(new ApiError('', 'RATE_LIMIT_EXCEEDED', 429));
        return new Promise((resolve) => { release = resolve; });
      }
      return Promise.resolve([]);
    });
    renderChat();
    fireEvent.click(await screen.findByRole('button', { name: 'Algebra' }));
    await waitFor(() => expect(screen.queryByText('Loading conversation...')).toBeNull());
    const input = screen.getByRole('textbox', { name: 'Ask your AI tutor...' });
    fireEvent.change(input, { target: { value: 'A question' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect(await screen.findByText('You are doing that too often. Please try again later.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Thinking...')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Sending...' }).hasAttribute('disabled')).toBe(true);
    release({ user_message: message('u2', 'user', 'A question'), assistant_message: message('a2', 'assistant', 'An answer.'), conversation_id: one.id });
    expect(await screen.findByText('An answer.')).toBeTruthy();
  });

  it('renders AI-provided HTML as text rather than executable markup', async () => {
    mocks.api.mockImplementation(async (path: string) => path === '/ai/conversations' ? [one] : path === '/ai/documents' ? [] : [message('m1', 'assistant', '<script>window.pwned=true</script>')]);
    renderChat();
    fireEvent.click(await screen.findByRole('button', { name: 'Algebra' }));
    expect(await screen.findByText('<script>window.pwned=true</script>')).toBeTruthy();
    expect(document.querySelector('script')).toBeNull();
  });

  it('shows development migration guidance when conversation storage is missing', async () => {
    mocks.api.mockRejectedValue(new ApiError('AI chat storage is unavailable; apply the reviewed development migration', 'DATABASE_UNAVAILABLE', 503));
    renderChat();
    expect(await screen.findByText(/Apply backend\/migrations\/20261129_ai_chat_conversations\.sql to a development database/)).toBeTruthy();
  });

  it('uploads a PDF, selects it for chat context, sends its ID, and renders persisted page citations', async () => {
    const pdf = pdfDocument;
    mocks.api.mockImplementation(async (path: string, _token: string, options?: RequestInit) => {
      if (path === '/ai/documents' && options?.method === 'POST') { expect(options.body).toBeInstanceOf(FormData); return pdf; }
      if (path === '/ai/documents') return [pdf];
      if (path === '/ai/conversations' && options?.method === 'POST') return one;
      if (path.endsWith('/messages') && options?.method === 'POST') {
        expect(JSON.parse(String(options.body))).toEqual({ content: 'How does photosynthesis work?', document_ids: ['pdf-1'] });
        return { conversation_id: one.id, user_message: message('u1', 'user', 'How does photosynthesis work?'), assistant_message: { ...message('a1', 'assistant', 'It converts light energy.'), sources: [{ document_id: 'pdf-1', file_name: 'biology.pdf', page_number: 2, excerpt: 'Photosynthesis converts light energy.' }] } };
      }
      if (path === '/ai/conversations') return [];
      return [];
    });
    renderChat();
    const upload = screen.getByLabelText('Attach PDF') as HTMLInputElement;
    fireEvent.change(upload, { target: { files: [new File(['%PDF-1.4'], 'biology.pdf', { type: 'application/pdf' })] } });
    const documentChoice = await screen.findByRole('checkbox', { name: /biology\.pdf/ });
    fireEvent.click(documentChoice);
    expect(screen.getByText('Using PDF context:')).toBeTruthy();
    const input = screen.getByRole('textbox', { name: 'Ask your AI tutor...' });
    fireEvent.change(input, { target: { value: 'How does photosynthesis work?' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect(await screen.findByText('biology.pdf · page 2')).toBeTruthy();
  });

  it('shows uploading, failed PDF processing, and retry states', async () => {
    let releaseUpload!: (value: any) => void;
    let status: 'FAILED' | 'PROCESSING' = 'FAILED';
    let uploaded = false;
    const document = { id: 'scan-1', file_name: 'scan.pdf', mime_type: 'application/pdf', file_size_bytes: 88, status, page_count: 1, extracted_char_count: 0, failure_code: 'PDF_NO_TEXT' };
    mocks.api.mockImplementation((path: string, _token: string, options?: RequestInit) => {
      if (path === '/ai/conversations') return Promise.resolve([]);
      if (path === '/ai/documents' && options?.method === 'POST') { uploaded = true; return new Promise((resolve) => { releaseUpload = resolve; }); }
      if (path === '/ai/documents' && !options?.method) return Promise.resolve(uploaded ? [{ ...document, status }] : []);
      if (path.endsWith('/retry')) { status = 'PROCESSING'; return Promise.resolve({ ...document, status }); }
      return Promise.resolve([]);
    });
    renderChat();
    const upload = screen.getByLabelText('Attach PDF') as HTMLInputElement;
    fireEvent.change(upload, { target: { files: [new File(['%PDF-1.4'], 'scan.pdf', { type: 'application/pdf' })] } });
    expect(await screen.findByRole('button', { name: 'Uploading...' })).toBeTruthy();
    releaseUpload({ ...document, status: 'PROCESSING' });
    expect(await screen.findByText('Processing failed')).toBeTruthy();
    expect(screen.getByText('No readable text could be extracted from this PDF.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Retry processing scan.pdf' }));
    expect(await screen.findByText('Processing document...')).toBeTruthy();
  });

  it('shows localized OCR_UNAVAILABLE error for scanned PDF when OCR is unconfigured', async () => {
    const scanned = { id: 'scan-2', file_name: 'scanned-notes.pdf', mime_type: 'application/pdf', file_size_bytes: 120, status: 'FAILED', page_count: 2, extracted_char_count: 0, failure_code: 'OCR_UNAVAILABLE' };
    mocks.api.mockImplementation((path: string) => {
      if (path === '/ai/conversations') return Promise.resolve([]);
      if (path === '/ai/documents') return Promise.resolve([scanned]);
      return Promise.resolve([]);
    });
    renderChat();
    expect(await screen.findByText('Scanned PDF OCR is not configured or available.')).toBeTruthy();
  });

  it('renders inline and display LaTeX math cleanly without mangling asterisks or currency', async () => {
    const mathContent = 'Pythagoras: $a^2 + b^2 = c^2$ and \\(2 * x * y\\), price $5 and $10.\n\n$$x = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}$$';
    mocks.api.mockImplementation(async (path: string) => {
      if (path === '/ai/conversations') return [one];
      if (path === '/ai/documents') return [];
      if (path.endsWith('/conversation-1/messages')) return [message('m-math', 'assistant', mathContent)];
      return [];
    });
    renderChat();
    fireEvent.click(await screen.findByRole('button', { name: 'Algebra' }));
    await waitFor(() => expect(document.querySelector('.katex-display .katex')).toBeTruthy());
    const mathEls = document.querySelectorAll('.chat-markdown .katex');
    expect(mathEls.length).toBe(3);
    expect(document.querySelector('.chat-markdown em')).toBeNull();
    expect(document.querySelector('.katex-display')?.textContent).toContain('±');
    expect(document.querySelector('.katex-display')?.textContent).toContain('√(');
    expect(document.querySelector('.chat-markdown')?.textContent).toContain('price $5 and $10.');
  });

  it('renders Math formulas with stacked fractions, roots, Greek symbols, and markdown tables', async () => {
    const content = [
      'Circle: \\(x^2 + y^2 = r^2\\) and limit $\\lim_{x \\to 0} \\frac{\\sin x}{x} = 1$, $\\Delta \\alpha \\pi \\bar{x} \\hat{i}$.',
      '',
      '$$\\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}$$',
      '',
      '| Đại lượng | Công thức |',
      '| --- | --- |',
      '| Tổng | $\\sum_{i=1}^{n} i^2$ |',
      '| Tích phân | $\\int_0^{\\infty} e^{-x} dx$ |',
    ].join('\n');
    mocks.api.mockImplementation(async (path: string) => {
      if (path === '/ai/conversations') return [one];
      if (path === '/ai/documents') return [];
      if (path.endsWith('/conversation-1/messages')) return [message('m-stem-math', 'assistant', content)];
      return [];
    });
    renderChat();
    fireEvent.click(await screen.findByRole('button', { name: 'Algebra' }));
    await waitFor(() => expect(document.querySelector('.katex-display.stem-block')).toBeTruthy());
    expect(document.querySelector('.katex-display.stem-block .stem-frac .stem-num')?.textContent).toContain('-b ± √(b2 - 4ac)');
    expect(document.querySelector('.katex-display.stem-block .stem-frac .stem-den')?.textContent).toBe('2a');
    expect(document.querySelector('.katex-display.stem-block .stem-sqrt')).toBeTruthy();
    expect(document.querySelector('.chat-markdown')?.textContent).toContain('x2 + y2 = r2');
    expect(document.querySelector('.chat-markdown')?.textContent).toContain('Δ');
    expect(document.querySelector('.chat-markdown')?.textContent).toContain('α');
    expect(document.querySelector('.chat-markdown')?.textContent).toContain('π');
    expect(document.querySelector('.chat-markdown table')?.textContent).toContain('∑');
    expect(document.querySelector('.chat-markdown table')?.textContent).toContain('∫');
    expect(document.querySelector('.chat-markdown table')?.textContent).toContain('∞');
  });

  it('renders Chemistry equations, ions, arrows, and gas/precipitate markers in .stem-chem', async () => {
    const content = [
      'Phản ứng cháy: \\ce{2H2 + O2 -> 2H2O} và cân bằng $\\ce{H2O <=> H+ + OH-}$.',
      'Ion: \\ce{Fe^{3+}}, \\ce{SO4^{2-}}, \\ce{Ca(OH)2}, \\ce{Na+ + Cl- -> NaCl}.',
      'Kết tủa và khí: \\ce{AgCl v} và \\ce{CO2 ^}.',
    ].join('\n');
    mocks.api.mockImplementation(async (path: string) => {
      if (path === '/ai/conversations') return [one];
      if (path === '/ai/documents') return [];
      if (path.endsWith('/conversation-1/messages')) return [message('m-chem', 'assistant', content)];
      return [];
    });
    renderChat();
    fireEvent.click(await screen.findByRole('button', { name: 'Algebra' }));
    await waitFor(() => expect(document.querySelectorAll('.stem-chem').length).toBeGreaterThanOrEqual(6));
    const fullText = document.querySelector('.chat-markdown')?.textContent || '';
    expect(fullText).toContain('2H2 + O2 → 2H2O');
    expect(fullText).toContain('H2O ⇌ H+ + OH-');
    expect(fullText).toContain('Fe3+');
    expect(fullText).toContain('SO42-');
    expect(fullText).toContain('Ca(OH)2');
    expect(fullText).toContain('AgCl ↓');
    expect(fullText).toContain('CO2 ↑');
    // Verify stoichiometric coefficient `2` in `2H2` is NOT subscripted, while molecular `2` IS subscripted
    const firstChem = document.querySelector('.stem-chem');
    const subs = Array.from(firstChem?.querySelectorAll('sub') || []).map((el) => el.textContent);
    expect(subs).toEqual(['2', '2', '2']);
    // Verify ion charge superscripts
    const allSups = Array.from(document.querySelectorAll('.stem-chem sup')).map((el) => el.textContent);
    expect(allSups).toContain('3+');
    expect(allSups).toContain('2-');
  });

  it('renders Physics vectors and SI/pu units cleanly both inside and outside math delimiters', async () => {
    const content = 'Định luật II Newton: $\\vec{F} = m\\vec{a}$, gia tốc \\SI{9.8}{m/s^2}, điện trở \\pu{10 \\Omega}, lực \\unit{kg*m/s^2}.';
    mocks.api.mockImplementation(async (path: string) => {
      if (path === '/ai/conversations') return [one];
      if (path === '/ai/documents') return [];
      if (path.endsWith('/conversation-1/messages')) return [message('m-phys', 'assistant', content)];
      return [];
    });
    renderChat();
    fireEvent.click(await screen.findByRole('button', { name: 'Algebra' }));
    await waitFor(() => expect(document.querySelector('.stem-vec')).toBeTruthy());
    const text = document.querySelector('.chat-markdown')?.textContent || '';
    expect(text).toContain('F\u20D7');
    expect(text).toContain('a\u20D7');
    expect(text).toContain('9.8\u00A0m/s2');
    expect(text).toContain('10 Ω');
    expect(text).toContain('kg·m/s2');
    const unitSups = Array.from(document.querySelectorAll('.stem-unit sup')).map((el) => el.textContent);
    expect(unitSups).toEqual(['2', '2']);
  });

  it('escapes XSS payloads inside STEM formulas and preserves Vietnamese prose and currency', async () => {
    const content = 'Giá $100 và $200 (hoặc $50 - $80, $50-$80, 50.000đ). Công thức kiểm thử: $<script>alert(1)</script>$ và \\ce{<img src=x onerror=alert(1)>}.';
    mocks.api.mockImplementation(async (path: string) => {
      if (path === '/ai/conversations') return [one];
      if (path === '/ai/documents') return [];
      if (path.endsWith('/conversation-1/messages')) return [message('m-xss', 'assistant', content)];
      return [];
    });
    renderChat();
    fireEvent.click(await screen.findByRole('button', { name: 'Algebra' }));
    await waitFor(() => expect(document.querySelector('.ai-chat-window .ai-messages')).toBeTruthy());
    expect(document.querySelector('script')).toBeNull();
    expect(document.querySelector('.chat-markdown img')).toBeNull();
    const text = document.querySelector('.chat-markdown')?.textContent || '';
    expect(text).toContain('Giá $100 và $200 (hoặc $50 - $80, $50-$80, 50.000đ).');
    expect(text).toContain('<script>alert(1)</script>');
    expect(text).toContain('<img src=x onerror=alert(1)>');
  });
});
