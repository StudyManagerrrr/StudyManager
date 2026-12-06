// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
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

const guardian = { id: 'guardian-1', username: 'parent.one', full_name: 'Parent One', role: 'GUARDIAN' };

function apiResponse(path: string) {
  if (path === '/auth/me') return guardian;
  if (path === '/study-sessions/active') return null;
  if (path === '/study-sessions/history' || path === '/relationships' || path === '/subjects' || path === '/settings') return [];
  if (path === '/dashboard/guardian') return { metrics: {}, schedules: [], tasks: [] };
  return [];
}

function renderApp() {
  return render(<I18nProvider><NotificationProvider><App /></NotificationProvider></I18nProvider>);
}

async function openSettings() {
  await screen.findByText('Parent One');
  fireEvent.click(screen.getByRole('button', { name: 'Cài đặt' }));
  await screen.findByText('Giao diện & ngôn ngữ');
}

describe('Settings page', () => {
  beforeEach(() => {
    localStorage.clear();
    mocks.refresh.mockResolvedValue({ access_token: 'test-access-token' });
    mocks.api.mockImplementation(async (path: string) => apiResponse(path));
  });
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
    localStorage.clear();
  });

  it('renders translated fields, switches languages and synchronizes the selected theme', async () => {
    renderApp();
    await openSettings();

    expect(screen.getByLabelText(/Tên đăng nhập/)).toBeTruthy();
    expect(screen.getByText('Mật khẩu học sinh')).toBeTruthy();
    expect(screen.getByText(/Tên đăng nhập gồm 3–32/)).toBeTruthy();
    expect(screen.queryByText(/^settings\./)).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Tối' }));
    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(screen.getByRole('button', { name: 'Tối' }).getAttribute('aria-pressed')).toBe('true');
    expect(await screen.findByText('Đã cập nhật giao diện.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Sáng' }));
    expect(document.documentElement.dataset.theme).toBe('light');

    fireEvent.click(screen.getAllByRole('button', { name: 'English' })[0]);
    expect(await screen.findByText('Appearance & language')).toBeTruthy();
    expect(await screen.findByText('Language updated.')).toBeTruthy();
    expect(screen.getByText('Student password')).toBeTruthy();
    expect(screen.getByText(/3–32 letters/)).toBeTruthy();
    expect(screen.queryByText(/^settings\./)).toBeNull();
  });

  it('validates required fields, toggles password visibility and sends the existing API payload', async () => {
    renderApp();
    await openSettings();

    const form = screen.getByRole('button', { name: 'Tạo tài khoản học sinh' }).closest('form')!;
    expect(form.querySelectorAll('input[required]')).toHaveLength(4);
    expect((form as HTMLFormElement).checkValidity()).toBe(false);
    const password = screen.getByLabelText(/Mật khẩu học sinh/) as HTMLInputElement;
    expect(password.type).toBe('password');
    fireEvent.click(screen.getByRole('button', { name: 'Hiện mật khẩu' }));
    expect(password.type).toBe('text');
    fireEvent.click(screen.getByRole('button', { name: 'Ẩn mật khẩu' }));
    expect(password.type).toBe('password');

    fireEvent.change(screen.getByLabelText('Họ và tên'), { target: { value: 'Learner Two' } });
    fireEvent.change(screen.getByLabelText(/Tên đăng nhập/), { target: { value: 'learner.two' } });
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'learner@example.test' } });
    fireEvent.change(password, { target: { value: 'a-long-valid-password' } });
    expect((form as HTMLFormElement).checkValidity()).toBe(true);
    mocks.api.mockImplementation(async (path: string) => path === '/auth/students'
      ? { status: 'created', role: 'STUDENT', student: { id: 'student-2', username: 'learner.two', email: 'learner@example.test', full_name: 'Learner Two' } }
      : apiResponse(path));
    fireEvent.submit(form);

    await waitFor(() => expect(mocks.api).toHaveBeenCalledWith('/auth/students', 'test-access-token', expect.objectContaining({
      method: 'POST',
      body: JSON.stringify({ username: 'learner.two', email: 'learner@example.test', full_name: 'Learner Two', password: 'a-long-valid-password' }),
    })));
    expect(await screen.findByText('Đã tạo tài khoản học sinh Learner Two.')).toBeTruthy();
  });

  it('shows a contextual server error with request ID inside expandable debug details', async () => {
    renderApp();
    await openSettings();
    mocks.api.mockImplementation(async (path: string) => {
      if (path === '/auth/students') {
        const { ApiError } = await import('./services/api');
        throw new ApiError('', 'RESOURCE_NOT_FOUND', 404, 'debug-request-123456789', undefined, '/auth/students');
      }
      return apiResponse(path);
    });
    const form = screen.getByRole('button', { name: 'Tạo tài khoản học sinh' }).closest('form')!;
    fireEvent.change(screen.getByLabelText('Họ và tên'), { target: { value: 'Learner Two' } });
    fireEvent.change(screen.getByLabelText(/Tên đăng nhập/), { target: { value: 'learner.two' } });
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'learner@example.test' } });
    fireEvent.change(screen.getByLabelText(/Mật khẩu học sinh/), { target: { value: 'a-long-valid-password' } });
    fireEvent.submit(form);

    expect(await screen.findByText(/Máy chủ không nhận diện đường dẫn tạo tài khoản học sinh/)).toBeTruthy();
    const error = screen.getByRole('alert');
    expect(error.querySelector(':scope > span')?.textContent).not.toContain('debug-request-123456789');
    fireEvent.click(screen.getByText('Chi tiết gỡ lỗi'));
    expect(error.querySelector('details')?.open).toBe(true);
    expect(error.querySelector('details')?.textContent).toContain('debug-request-123456789');
  });

  it('logs out a Guardian from the Settings page, calls POST /auth/logout, and returns to login', async () => {
    mocks.api.mockImplementation(async (path: string, _token: string, options?: RequestInit) => {
      if (path === '/auth/logout' && options?.method === 'POST') return { status: 'logged_out' };
      return apiResponse(path);
    });

    renderApp();
    await openSettings();

    fireEvent.click(screen.getByRole('button', { name: 'Tối' }));
    expect(await screen.findByText('Đã cập nhật giao diện.')).toBeTruthy();

    const logoutBtn = document.querySelector('.profile-card .settings-account-actions .settings-logout-btn') as HTMLButtonElement;
    expect(logoutBtn).toBeTruthy();
    expect(logoutBtn.textContent).toContain('Đăng xuất');

    fireEvent.click(logoutBtn);
    const dialog = await screen.findByRole('alertdialog');
    expect(dialog.textContent).toContain('Bạn có chắc muốn đăng xuất?');
    fireEvent.click(dialog.querySelector('button.primary') as HTMLElement);

    await waitFor(() => expect(mocks.api).toHaveBeenCalledWith('/auth/logout', 'test-access-token', { method: 'POST' }));
    expect(await screen.findByRole('button', { name: 'Đăng nhập' })).toBeTruthy();
    expect(screen.getByText('Đã đăng xuất.')).toBeTruthy();
    expect(screen.queryByText('Đã cập nhật giao diện.')).toBeNull();
  });

  it('logs out a Student from the Settings page, calls POST /auth/logout, and returns to login', async () => {
    const student = { id: 'student-1', username: 'student.one', full_name: 'Student One', role: 'STUDENT' };
    mocks.api.mockImplementation(async (path: string, _token: string, options?: RequestInit) => {
      if (path === '/auth/me') return student;
      if (path === '/dashboard/student') return { metrics: {}, schedules: [], tasks: [] };
      if (path === '/auth/logout' && options?.method === 'POST') return { status: 'logged_out' };
      return apiResponse(path);
    });

    renderApp();
    await screen.findByText('Student One');
    fireEvent.click(screen.getByRole('button', { name: 'Cài đặt' }));
    await screen.findByText('Giao diện & ngôn ngữ');

    const logoutBtn = document.querySelector('.profile-card .settings-account-actions .settings-logout-btn') as HTMLButtonElement;
    expect(logoutBtn).toBeTruthy();
    expect(logoutBtn.textContent).toContain('Đăng xuất');

    fireEvent.click(logoutBtn);
    const dialog = await screen.findByRole('alertdialog');
    fireEvent.click(dialog.querySelector('button.primary') as HTMLElement);

    await waitFor(() => expect(mocks.api).toHaveBeenCalledWith('/auth/logout', 'test-access-token', { method: 'POST' }));
    expect(await screen.findByRole('button', { name: 'Đăng nhập' })).toBeTruthy();
    expect(screen.getByText('Đã đăng xuất.')).toBeTruthy();
  });

  it('keeps the session intact and shows an error notification if POST /auth/logout fails', async () => {
    mocks.api.mockImplementation(async (path: string, _token: string, options?: RequestInit) => {
      if (path === '/auth/logout' && options?.method === 'POST') {
        const { ApiError } = await import('./services/api');
        throw new ApiError('Logout failed', 'INTERNAL_SERVER_ERROR', 500, 'req-logout-500');
      }
      return apiResponse(path);
    });

    renderApp();
    await openSettings();

    const logoutBtn = document.querySelector('.profile-card .settings-account-actions .settings-logout-btn') as HTMLButtonElement;
    fireEvent.click(logoutBtn);
    const dialog = await screen.findByRole('alertdialog');
    fireEvent.click(dialog.querySelector('button.primary') as HTMLElement);

    expect(await screen.findByText('Đã xảy ra lỗi hệ thống. Vui lòng thử lại sau.')).toBeTruthy();
    expect(screen.getByText('Giao diện & ngôn ngữ')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Đăng nhập' })).toBeNull();
  });

  it('does not call /settings on open or refresh for Student or Guardian', async () => {
    const studentUser = { id: 'student-1', username: 'student.one', full_name: 'Student One', role: 'STUDENT' };
    mocks.api.mockImplementation(async (path: string) => {
      if (path === '/auth/me') return studentUser;
      if (path === '/dashboard/student') return { metrics: {}, schedules: [], tasks: [] };
      if (path === '/settings') {
        const { ApiError } = await import('./services/api');
        throw new ApiError('Unknown resource', 'RESOURCE_NOT_FOUND', 404, 'req-settings-404');
      }
      return apiResponse(path);
    });

    renderApp();
    await screen.findByText('Student One');
    fireEvent.click(screen.getByRole('button', { name: 'Cài đặt' }));
    await screen.findByText('Giao diện & ngôn ngữ');
    fireEvent.click(screen.getByRole('button', { name: 'Làm mới' }));

    expect(mocks.api).not.toHaveBeenCalledWith('/settings', expect.anything());
    expect(screen.queryByText(/RESOURCE_NOT_FOUND/)).toBeNull();
  });
});
