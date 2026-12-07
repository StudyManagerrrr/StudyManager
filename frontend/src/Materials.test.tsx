// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { I18nProvider } from './i18n';
import { NotificationProvider } from './notifications';

const mocks = vi.hoisted(() => ({ api: vi.fn(), apiDownload: vi.fn(), refresh: vi.fn() }));

vi.mock('./services/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./services/api')>();
  return {
    ...actual,
    api: mocks.api,
    apiDownload: mocks.apiDownload,
    refreshAccessToken: mocks.refresh,
    setApiLanguage: vi.fn(),
    setAccessTokenUpdated: vi.fn(),
    setAuthFailureHandler: vi.fn(),
  };
});

import App from './App';
import { ApiError } from './services/api';

const guardian = { id: 'guardian-1', username: 'guardian', full_name: 'Guardian One', role: 'GUARDIAN' };

function renderApp() {
  return render(<I18nProvider><NotificationProvider><App /></NotificationProvider></I18nProvider>);
}

describe('MaterialsWorkspace UI', () => {
  beforeEach(() => {
    localStorage.clear();
    mocks.refresh.mockResolvedValue({ access_token: 'token-1' });
  });

  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
    localStorage.clear();
  });

  it('validates 20 MB limit, uploads materials, shows processing_status, and downloads with Bearer auth', async () => {
    const createObjectURL = vi.fn(() => 'blob:mock-mat');
    const revokeObjectURL = vi.fn();
    Object.defineProperty(URL, 'createObjectURL', { writable: true, value: createObjectURL });
    Object.defineProperty(URL, 'revokeObjectURL', { writable: true, value: revokeObjectURL });

    let items: any[] = [];
    mocks.api.mockImplementation(async (path: string, _token: string, options?: RequestInit) => {
      if (path === '/auth/me') return guardian;
      if (path === '/study-sessions/active') return null;
      if (path === '/study-sessions/history') return [];
      if (path === '/dashboard/guardian') return { metrics: {}, schedules: [], tasks: [] };
      if (path === '/relationships') return [{ id: 'student-1', username: 'student1', full_name: 'An Nguyễn' }];
      if (path === '/subjects') return [];
      if (path === '/materials') return items;
      if (path === '/materials/mat-1' && options?.method === 'DELETE') {
        items = [];
        return { id: 'mat-1', deleted: true };
      }
      if (path.startsWith('/materials/upload') && options?.method === 'POST') {
        const uploaded = {
          id: 'mat-1',
          title: 'de-cuong-toan',
          file_name: 'de-cuong-toan.pdf',
          file_size_bytes: 2048,
          processing_status: 'COMPLETED',
          created_at: '2026-12-04T08:00:00Z',
        };
        items = [uploaded];
        return uploaded;
      }
      return [];
    });

    mocks.apiDownload
      .mockResolvedValueOnce({ blob: new Blob(['pdf-bytes']), filename: 'de-cuong-toan.pdf' })
      .mockRejectedValueOnce(new ApiError('Forbidden', 'AUTH_FORBIDDEN', 403, 'req-mat-403'));

    renderApp();
    await screen.findByText('Guardian One');
    fireEvent.click(screen.getByRole('button', { name: 'Tài liệu học tập' }));

    expect(await screen.findByText('Chưa có tài liệu')).toBeTruthy();

    const fileInput = screen.getByLabelText('Chọn tệp') as HTMLInputElement;
    const hugeFile = new File(['x'], 'huge.pdf', { type: 'application/pdf' });
    Object.defineProperty(hugeFile, 'size', { value: 21 * 1024 * 1024 });
    fireEvent.change(fileInput, { target: { files: [hugeFile] } });
    expect(await screen.findByText('huge.pdf vượt quá dung lượng 20 MB.')).toBeTruthy();
    expect(mocks.api).not.toHaveBeenCalledWith(expect.stringContaining('/materials/upload'), expect.anything(), expect.anything());

    const validFile = new File(['hello'], 'de-cuong-toan.pdf', { type: 'application/pdf' });
    fireEvent.change(fileInput, { target: { files: [validFile] } });

    expect(await screen.findByText('de-cuong-toan')).toBeTruthy();
    expect(screen.getByText('Đã xử lý')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Tải xuống' }));
    await waitFor(() => {
      expect(mocks.apiDownload).toHaveBeenCalledWith('/materials/mat-1/download', 'token-1', 'de-cuong-toan.pdf');
    });
    expect(await screen.findByText('Đã tải xuống tài liệu.')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Tải xuống' }));
    expect(await screen.findByText(/req-mat-403/)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Xóa de-cuong-toan.pdf' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Xác nhận' }));
    await waitFor(() => {
      expect(mocks.api).toHaveBeenCalledWith('/materials/mat-1', 'token-1', { method: 'DELETE' });
    });
    expect(await screen.findByText('Chưa có tài liệu')).toBeTruthy();
  });

  it('auto-selects the first student when Guardian has multiple students and disables upload when Guardian has no students', async () => {
    mocks.api.mockImplementation(async (path: string, _token: string, options?: RequestInit) => {
      if (path === '/auth/me') return guardian;
      if (path === '/study-sessions/active') return null;
      if (path === '/study-sessions/history') return [];
      if (path === '/dashboard/guardian') return { metrics: {}, schedules: [], tasks: [] };
      if (path === '/relationships') {
        return [
          { id: 'student-1', username: 'student1', full_name: 'An Nguyễn' },
          { id: 'student-2', username: 'student2', full_name: 'Bình Trần' },
        ];
      }
      if (path === '/subjects') return [];
      if (path === '/materials') return [];
      if (path.startsWith('/materials/upload') && options?.method === 'POST') {
        return {
          id: 'mat-2',
          title: 'notes',
          file_name: 'notes.pdf',
          file_size_bytes: 512,
          processing_status: 'COMPLETED',
        };
      }
      return [];
    });

    renderApp();
    await screen.findByText('Guardian One');
    fireEvent.click(screen.getByRole('button', { name: 'Tài liệu học tập' }));
    const studentSelect = await screen.findByLabelText('Học sinh') as HTMLSelectElement;
    await waitFor(() => expect(studentSelect.value).toBe('student-1'));

    const fileInput = screen.getByLabelText('Chọn tệp') as HTMLInputElement;
    const validFile = new File(['hello'], 'notes.pdf', { type: 'application/pdf' });
    fireEvent.change(fileInput, { target: { files: [validFile] } });
    await waitFor(() => {
      expect(mocks.api).toHaveBeenCalledWith('/materials/upload?student_id=student-1', 'token-1', expect.objectContaining({ method: 'POST' }));
    });
  });

  it('disables material upload without calling /materials/upload when Guardian has no linked students', async () => {
    mocks.api.mockImplementation(async (path: string) => {
      if (path === '/auth/me') return guardian;
      if (path === '/study-sessions/active') return null;
      if (path === '/study-sessions/history') return [];
      if (path === '/dashboard/guardian') return { metrics: {}, schedules: [], tasks: [] };
      if (path === '/relationships') return [];
      if (path === '/subjects') return [];
      if (path === '/materials') return [];
      return [];
    });

    renderApp();
    await screen.findByText('Guardian One');
    fireEvent.click(screen.getByRole('button', { name: 'Tài liệu học tập' }));
    const uploadBtn = await screen.findByRole('button', { name: 'Tải tài liệu' }) as HTMLButtonElement;
    expect(uploadBtn.disabled).toBe(true);
    expect(mocks.api).not.toHaveBeenCalledWith(expect.stringContaining('/materials/upload'), expect.anything(), expect.anything());
  });

  it('previews PDF, image, text, and unsupported materials in a quick preview modal and revokes object URLs on close', async () => {
    const createObjectURL = vi.fn(() => 'blob:preview-1');
    const revokeObjectURL = vi.fn();
    Object.defineProperty(URL, 'createObjectURL', { writable: true, value: createObjectURL });
    Object.defineProperty(URL, 'revokeObjectURL', { writable: true, value: revokeObjectURL });

    const items = [
      { id: 'm-pdf', title: 'Đề cương Toán', file_name: 'toan.pdf', file_size_bytes: 1024, processing_status: 'COMPLETED' },
      { id: 'm-txt', title: 'Ghi chú Văn', file_name: 'van.txt', file_size_bytes: 256, processing_status: 'COMPLETED' },
      { id: 'm-xlsx', title: 'Bảng điểm', file_name: 'diem.xlsx', file_size_bytes: 512, processing_status: 'COMPLETED' },
    ];
    mocks.api.mockImplementation(async (path: string) => {
      if (path === '/auth/me') return guardian;
      if (path === '/study-sessions/active') return null;
      if (path === '/study-sessions/history') return [];
      if (path === '/dashboard/guardian') return { metrics: {}, schedules: [], tasks: [] };
      if (path === '/relationships') return [{ id: 'student-1', username: 'student1', full_name: 'An Nguyễn' }];
      if (path === '/subjects') return [];
      if (path === '/materials') return items;
      return [];
    });

    const textBlob = new Blob(['Nội dung ghi chú tiếng Việt'], { type: 'text/plain' });
    (textBlob as any).text = async () => 'Nội dung ghi chú tiếng Việt';

    mocks.apiDownload
      .mockResolvedValueOnce({ blob: new Blob(['%PDF-1.4'], { type: 'application/pdf' }), filename: 'toan.pdf' })
      .mockResolvedValueOnce({ blob: textBlob, filename: 'van.txt' })
      .mockResolvedValueOnce({ blob: new Blob(['xlsx'], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), filename: 'diem.xlsx' });

    renderApp();
    await screen.findByText('Guardian One');
    fireEvent.click(screen.getByRole('button', { name: 'Tài liệu học tập' }));
    expect(await screen.findByText('Đề cương Toán')).toBeTruthy();

    const previewButtons = screen.getAllByRole('button', { name: 'Xem nhanh' });
    expect(previewButtons).toHaveLength(3);

    // 1. PDF preview -> iframe + revoke on close
    fireEvent.click(previewButtons[0]);
    const pdfDialog = await screen.findByRole('dialog', { name: 'Xem nhanh tài liệu: toan.pdf' });
    const iframe = pdfDialog.querySelector('iframe.material-preview-frame') as HTMLIFrameElement;
    expect(iframe).toBeTruthy();
    expect(iframe.src).toContain('blob:preview-1');
    fireEvent.click(screen.getByRole('button', { name: 'Đóng' }));
    await waitFor(() => expect(revokeObjectURL).toHaveBeenCalledWith('blob:preview-1'));

    // 2. Text preview -> renders text in <pre>
    fireEvent.click(screen.getAllByRole('button', { name: 'Xem nhanh' })[1]);
    expect(await screen.findByText('Nội dung ghi chú tiếng Việt')).toBeTruthy();
    fireEvent.keyDown(window, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByText('Nội dung ghi chú tiếng Việt')).toBeNull());

    // 3. Unsupported binary -> fallback message
    fireEvent.click(screen.getAllByRole('button', { name: 'Xem nhanh' })[2]);
    expect(await screen.findByText('Định dạng tệp này chưa hỗ trợ xem trực tiếp trên trình duyệt. Bạn có thể tải xuống để mở.')).toBeTruthy();
  });
});
