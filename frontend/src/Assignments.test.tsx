// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { I18nProvider } from './i18n';
import { NotificationProvider } from './notifications';

const mocks = vi.hoisted(() => ({ api: vi.fn(), refresh: vi.fn() }));

vi.mock('./services/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./services/api')>();
  return {
    ...actual,
    api: mocks.api,
    refreshAccessToken: mocks.refresh,
    setApiLanguage: vi.fn(),
    setAccessTokenUpdated: vi.fn(),
    setAuthFailureHandler: vi.fn(),
  };
});

import App from './App';
import { ApiError } from './services/api';

const student = { id: 'student-1', username: 'student', full_name: 'Student One', role: 'STUDENT' };
const guardian = { id: 'guardian-1', username: 'guardian', full_name: 'Guardian One', role: 'GUARDIAN' };

function renderApp() {
  return render(<I18nProvider><NotificationProvider><App /></NotificationProvider></I18nProvider>);
}

async function openAssignmentsPage(name: string) {
  await screen.findByText(name);
  fireEvent.click(screen.getByRole('button', { name: 'Nhiệm vụ học tập' }));
}

describe('Assignment & submission UI', () => {
  beforeEach(() => {
    localStorage.clear();
    mocks.refresh.mockResolvedValue({ access_token: 'token-1' });
  });
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
    localStorage.clear();
  });

  it('lets a Student validate, save and submit work and then shows the locked submitted state', async () => {
    const history: any[] = [];
    const task = { id: 'task-1', title: 'Bài luận', description: 'Viết 300 chữ', status: 'IN_PROGRESS', due_at: null };
    mocks.api.mockImplementation(async (path: string, _token: string, options?: RequestInit) => {
      if (path === '/auth/me') return student;
      if (path === '/study-sessions/active') return null;
      if (path === '/study-sessions/history') return [];
      if (path === '/dashboard/student') return { metrics: {}, schedules: [], tasks: [] };
      if (path === '/assignments') return [task];
      if (path === '/assignments/task-1/submissions') return history.slice();
      if (path === '/assignments/task-1/submissions/draft') {
        const body = JSON.parse(String(options?.body));
        if (!history.length) history.unshift({ id: 'sub-1', revision_number: 1, status: 'DRAFT', content: body.content });
        else history[0] = { ...history[0], content: body.content };
        return history[0];
      }
      if (path === '/assignments/task-1/submissions/submit') {
        history[0] = { ...history[0], status: 'SUBMITTED', submitted_at: '2026-12-03T10:00:00Z' };
        task.status = 'SUBMITTED';
        return history[0];
      }
      return [];
    });

    renderApp();
    await openAssignmentsPage('Student One');
    fireEvent.click(await screen.findByRole('button', { name: 'Mở bài nộp' }));
    const dialog = await screen.findByRole('dialog');
    expect(await within(dialog).findByText('Bạn chưa lưu hoặc nộp bài cho nhiệm vụ này.')).toBeTruthy();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Nộp bài' }));
    expect(await within(dialog).findByText('Vui lòng nhập nội dung bài làm trước khi nộp.')).toBeTruthy();
    expect(mocks.api).not.toHaveBeenCalledWith('/assignments/task-1/submissions/submit', expect.anything(), expect.anything());

    fireEvent.change(within(dialog).getByLabelText('Bài làm'), { target: { value: 'Nội dung bài luận' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Lưu bản nháp' }));
    await waitFor(() => expect(within(dialog).getByText('Bản nháp')).toBeTruthy());
    expect(await screen.findByText('Đã lưu bản nháp bài nộp.')).toBeTruthy();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Nộp bài' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Xác nhận' }));
    await waitFor(() => expect(mocks.api).toHaveBeenCalledWith('/assignments/task-1/submissions/submit', 'token-1', expect.objectContaining({ method: 'POST' })));
    expect(await screen.findByText('Đã nộp bài.')).toBeTruthy();
    expect(await within(dialog).findByText('Bài đã nộp và đang chờ phụ huynh duyệt.')).toBeTruthy();
    expect(within(dialog).queryByLabelText('Bài làm')).toBeNull();
    expect(within(dialog).getByText('Nội dung bài luận')).toBeTruthy();
  });

  it('requires Guardian feedback before requesting a revision and only offers review on the latest submitted revision', async () => {
    const history: any[] = [
      { id: 'sub-2', revision_number: 2, status: 'SUBMITTED', content: 'Bản sửa', submitted_at: '2026-12-03T11:00:00Z' },
      { id: 'sub-1', revision_number: 1, status: 'NEEDS_REVISION', content: 'Bản đầu', feedback: 'Thêm dẫn chứng' },
    ];
    mocks.api.mockImplementation(async (path: string, _token: string, options?: RequestInit) => {
      if (path === '/auth/me') return guardian;
      if (path === '/study-sessions/active') return null;
      if (path === '/study-sessions/history' || path === '/relationships' || path === '/subjects') return [];
      if (path === '/dashboard/guardian') return { metrics: {}, schedules: [], tasks: [] };
      if (path === '/assignments') return [{ id: 'task-2', title: 'Bài luận', status: 'SUBMITTED' }];
      if (path === '/assignments/task-2/submissions') return history.slice();
      if (path === '/assignments/task-2/submissions/sub-2/review') {
        const body = JSON.parse(String(options?.body));
        history[0] = { ...history[0], status: body.status, feedback: body.feedback };
        return history[0];
      }
      return [];
    });

    renderApp();
    await openAssignmentsPage('Guardian One');
    expect(await screen.findByText(/Đang chờ phụ huynh duyệt/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Xem bài nộp' }));
    const dialog = await screen.findByRole('dialog');
    await within(dialog).findByText('Bản sửa');
    expect(within(dialog).getAllByRole('button', { name: 'Yêu cầu chỉnh sửa' })).toHaveLength(1);

    fireEvent.click(within(dialog).getByRole('button', { name: 'Yêu cầu chỉnh sửa' }));
    expect(await within(dialog).findByText('Vui lòng nhập nhận xét khi yêu cầu chỉnh sửa.')).toBeTruthy();
    expect(mocks.api).not.toHaveBeenCalledWith('/assignments/task-2/submissions/sub-2/review', expect.anything(), expect.anything());

    fireEvent.change(within(dialog).getByLabelText('Nhận xét của phụ huynh'), { target: { value: 'Cần thêm kết luận' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Yêu cầu chỉnh sửa' }));
    await waitFor(() => expect(mocks.api).toHaveBeenCalledWith('/assignments/task-2/submissions/sub-2/review', 'token-1', expect.objectContaining({
      method: 'POST', body: JSON.stringify({ status: 'NEEDS_REVISION', feedback: 'Cần thêm kết luận' }),
    })));
    expect(await within(dialog).findByText('Cần thêm kết luận')).toBeTruthy();
    expect(await screen.findByText('Đã lưu đánh giá bài nộp.')).toBeTruthy();
    expect(within(dialog).queryByRole('button', { name: 'Yêu cầu chỉnh sửa' })).toBeNull();
  });

  it('shows the localized migration hint instead of a fake success when submission storage is missing', async () => {
    mocks.api.mockImplementation(async (path: string) => {
      if (path === '/auth/me') return student;
      if (path === '/study-sessions/active') return null;
      if (path === '/study-sessions/history') return [];
      if (path === '/dashboard/student') return { metrics: {}, schedules: [], tasks: [] };
      if (path === '/assignments') return [{ id: 'task-3', title: 'Bài tập', status: 'TODO' }];
      if (path === '/assignments/task-3/submissions') {
        throw new ApiError('', 'SUBMISSION_STORAGE_UNAVAILABLE', 503, 'req-503', { migration: 'backend/migrations/20261130_assignment_submissions.sql' }, path);
      }
      return [];
    });

    renderApp();
    await openAssignmentsPage('Student One');
    fireEvent.click(await screen.findByRole('button', { name: 'Mở bài nộp' }));
    const dialog = await screen.findByRole('dialog');
    expect(await within(dialog).findByText('Kho lưu trữ bài nộp chưa sẵn sàng. Cần áp dụng migration phát triển.')).toBeTruthy();
    expect(within(dialog).getByText(/20261130_assignment_submissions\.sql/)).toBeTruthy();
    expect(within(dialog).queryByRole('button', { name: 'Nộp bài' })).toBeNull();
    expect(document.querySelector('.toast-success')).toBeNull();
  });

  it('shows a role-specific empty state when there are no assignments', async () => {
    mocks.api.mockImplementation(async (path: string) => {
      if (path === '/auth/me') return guardian;
      if (path === '/study-sessions/active') return null;
      if (path === '/dashboard/guardian') return { metrics: {}, schedules: [], tasks: [] };
      return [];
    });
    renderApp();
    await openAssignmentsPage('Guardian One');
    expect(await screen.findByText('Tạo nhiệm vụ đầu tiên để giao cho học sinh đã liên kết.')).toBeTruthy();
  });
});
