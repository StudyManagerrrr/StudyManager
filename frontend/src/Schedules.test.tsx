// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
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
const student = { id: 'student-1', username: 'student', full_name: 'Student One', role: 'STUDENT' };
const linkedStudents = [
  { id: 'student-1', username: 'student1', full_name: 'An Nguyễn' },
  { id: 'student-2', username: 'student2', full_name: 'Bình Trần' },
];

function renderApp() {
  return render(<I18nProvider><NotificationProvider><App /></NotificationProvider></I18nProvider>);
}

async function openSchedulesPage(name: string) {
  await screen.findByText(name);
  fireEvent.click(screen.getByRole('button', { name: 'Lịch học' }));
}

describe('Schedule Management & Smart Timetable Import UI', () => {
  beforeEach(() => {
    localStorage.clear();
    mocks.refresh.mockResolvedValue({ access_token: 'token-1' });
  });

  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
    localStorage.clear();
  });

  it('switches day/week/month views, selects Guardian student, and edits/archives a schedule', async () => {
    let rows = [
      {
        id: 'sch-1',
        student_id: 'student-1',
        title: 'Toán nâng cao',
        study_type: 'STUDY',
        location: 'Phòng A101',
        start_at: '2026-12-04T07:00:00Z',
        end_at: '2026-12-04T09:00:00Z',
      },
    ];

    mocks.api.mockImplementation(async (path: string, _token: string, options?: RequestInit) => {
      if (path === '/auth/me') return guardian;
      if (path === '/study-sessions/active') return null;
      if (path === '/study-sessions/history') return [];
      if (path === '/dashboard/guardian') return { metrics: {}, schedules: [], tasks: [] };
      if (path === '/relationships') return linkedStudents;
      if (path === '/subjects') return [{ id: 'sub-1', student_id: 'student-1', name: 'Toán' }];
      if (path.startsWith('/schedules/view?')) {
        const url = new URL(`http://localhost${path}`);
        const view = url.searchParams.get('view');
        const studentId = url.searchParams.get('student_id');
        if (studentId === 'student-2') {
          return { student_id: 'student-2', view, start: '2026-12-01', end: '2026-12-07', rows: [], count: 0 };
        }
        return { student_id: 'student-1', view, start: '2026-12-01', end: '2026-12-07', rows, count: rows.length };
      }
      if (path === '/schedules/sch-1' && (!options?.method || options.method === 'GET')) {
        return rows[0];
      }
      if (path === '/schedules/sch-1' && options?.method === 'PATCH') {
        const body = JSON.parse(String(options.body));
        rows = [{ ...rows[0], ...body.data }];
        return rows[0];
      }
      if (path === '/schedules/sch-1' && options?.method === 'DELETE') {
        rows = [];
        return { id: 'sch-1', status: 'ARCHIVED' };
      }
      return [];
    });

    renderApp();
    await openSchedulesPage('Guardian One');

    expect(await screen.findByText('Toán nâng cao')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Ngày' }));
    await waitFor(() => expect(mocks.api).toHaveBeenCalledWith(expect.stringContaining('view=day'), 'token-1'));

    fireEvent.click(screen.getByRole('button', { name: 'Tháng' }));
    await waitFor(() => expect(mocks.api).toHaveBeenCalledWith(expect.stringContaining('view=month'), 'token-1'));

    fireEvent.change(screen.getByLabelText('Chọn học sinh'), { target: { value: 'student-2' } });
    expect(await screen.findByText('Không có lịch trong khoảng này')).toBeTruthy();

    fireEvent.change(screen.getByLabelText('Chọn học sinh'), { target: { value: 'student-1' } });
    expect(await screen.findByText('Toán nâng cao')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Chỉnh sửa' }));
    const editTitle = await screen.findByDisplayValue('Toán nâng cao');
    const modal = editTitle.closest('form')!;
    fireEvent.change(within(modal).getByLabelText('Kết thúc'), { target: { value: '2026-12-04T06:00' } });
    fireEvent.change(within(modal).getByLabelText('Bắt đầu'), { target: { value: '2026-12-04T08:00' } });
    fireEvent.click(within(modal).getByRole('button', { name: 'Lưu vào không gian học tập' }));
    expect(await within(modal).findByText('Thời gian kết thúc phải sau thời gian bắt đầu.')).toBeTruthy();

    fireEvent.change(within(modal).getByLabelText('Kết thúc'), { target: { value: '2026-12-04T10:00' } });
    fireEvent.change(editTitle, { target: { value: 'Toán hình học' } });
    fireEvent.click(within(modal).getByRole('button', { name: 'Lưu vào không gian học tập' }));
    expect(await screen.findByText('Toán hình học')).toBeTruthy();
    expect(await screen.findByText('Đã cập nhật lịch học.')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Lưu trữ' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Xác nhận' }));
    await waitFor(() => expect(mocks.api).toHaveBeenCalledWith('/schedules/sch-1', 'token-1', expect.objectContaining({ method: 'DELETE' })));
    expect(await screen.findByText('Không có lịch trong khoảng này')).toBeTruthy();
  });

  it('previews text and file timetables, surfaces 415 ApiErrorDetails, and confirms import', async () => {
    let viewRows: any[] = [];
    mocks.api.mockImplementation(async (path: string, _token: string, options?: RequestInit) => {
      if (path === '/auth/me') return guardian;
      if (path === '/study-sessions/active') return null;
      if (path === '/study-sessions/history') return [];
      if (path === '/dashboard/guardian') return { metrics: {}, schedules: [], tasks: [] };
      if (path === '/relationships') return linkedStudents;
      if (path === '/subjects') return [];
      if (path.startsWith('/schedules/view?')) {
        return { student_id: 'student-1', view: 'week', start: '2026-12-01', end: '2026-12-07', rows: viewRows, count: viewRows.length };
      }
      if (path === '/timetable/parse-text') {
        return {
          student_id: 'student-1',
          rows: [
            { weekday: 0, date: '2026-12-07', title: 'Toán', start_at: '07:00', end_at: '09:00', location: 'A101', status: 'ready' },
            { weekday: 1, date: '2026-12-08', title: 'Văn', start_at: '09:00', end_at: '10:30', location: null, status: 'duplicate' },
          ],
          errors: [{ line: 3, message: 'Could not detect weekday and time range' }],
          duplicate_count: 1,
          ready_count: 1,
        };
      }
      if (path.startsWith('/timetable/parse-file')) {
        throw new ApiError('Unsupported timetable file type', 'UNKNOWN', 415, 'req-415');
      }
      if (path === '/timetable/import') {
        const body = JSON.parse(String(options?.body));
        viewRows = body.rows.map((r: any, idx: number) => ({
          id: `imp-${idx}`,
          title: r.title,
          location: r.location,
          study_type: 'STUDY',
          start_at: `${r.date}T${r.start_at}:00Z`,
          end_at: `${r.date}T${r.end_at}:00Z`,
        }));
        return { created: 1, skipped: 0, errors: [] };
      }
      return [];
    });

    renderApp();
    await openSchedulesPage('Guardian One');

    fireEvent.click(await screen.findByRole('button', { name: 'Tạo bản xem trước' }));
    expect(await screen.findByText('Vui lòng nhập nội dung thời khóa biểu trước khi tạo bản xem trước.')).toBeTruthy();

    fireEvent.change(screen.getByLabelText('Dán văn bản thời khóa biểu'), {
      target: { value: 'Thứ 2 học Toán từ 7h đến 9h tại phòng A101' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Tạo bản xem trước' }));

    expect((await screen.findAllByText('Đã tạo bản xem trước thời khóa biểu.')).length).toBeGreaterThan(0);
    expect(screen.getByText('Có 1 dòng chưa thể xử lý.')).toBeTruthy();
    expect(screen.getByText('Sẵn sàng')).toBeTruthy();
    expect(screen.getByText('Trùng lịch')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận tạo lịch' }));
    await waitFor(() => expect(mocks.api).toHaveBeenCalledWith('/timetable/import', 'token-1', expect.objectContaining({ method: 'POST' })));
    expect((await screen.findAllByText('Đã tạo 1 lịch; bỏ qua 0 lịch trùng.')).length).toBeGreaterThan(0);
    expect(await screen.findByText('Toán')).toBeTruthy();

    const fileInput = screen.getByLabelText('Tải lên CSV, Excel, PDF, Word, văn bản hoặc ảnh') as HTMLInputElement;
    expect(fileInput.accept).toContain('.png,.jpg,.jpeg,.webp');
    const badFile = new File(['zip-bytes'], 'archive.zip', { type: 'application/zip' });
    fireEvent.change(fileInput, { target: { files: [badFile] } });
    fireEvent.click(screen.getByRole('button', { name: 'Đọc lịch từ tệp' }));
    expect(await screen.findByText('Định dạng tệp này chưa được hỗ trợ.')).toBeTruthy();
    expect(screen.getByText(/Request ID: req-415|Mã yêu cầu: req-415/)).toBeTruthy();
  });

  it('lets a Student view schedules and preview text without Guardian import/edit controls', async () => {
    mocks.api.mockImplementation(async (path: string) => {
      if (path === '/auth/me') return student;
      if (path === '/study-sessions/active') return null;
      if (path === '/study-sessions/history') return [];
      if (path === '/dashboard/student') return { metrics: {}, schedules: [], tasks: [] };
      if (path.startsWith('/schedules/view?')) {
        return {
          student_id: 'student-1',
          view: 'week',
          start: '2026-12-01',
          end: '2026-12-07',
          rows: [{ id: 'sch-2', title: 'Tiếng Anh', study_type: 'STUDY', location: 'B202', start_at: '2026-12-04T14:00:00Z', end_at: '2026-12-04T15:30:00Z' }],
          count: 1,
        };
      }
      if (path === '/timetable/parse-text') {
        return {
          student_id: 'student-1',
          rows: [{ weekday: 2, date: '2026-12-09', title: 'Lý', start_at: '08:00', end_at: '09:30', location: 'C301', status: 'ready' }],
          errors: [],
          duplicate_count: 0,
          ready_count: 1,
        };
      }
      return [];
    });

    renderApp();
    await openSchedulesPage('Student One');

    expect(await screen.findByText('Tiếng Anh')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Chỉnh sửa' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Lưu trữ' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Xác nhận tạo lịch' })).toBeNull();

    fireEvent.change(screen.getByLabelText('Dán văn bản thời khóa biểu'), {
      target: { value: 'Thứ 4 học Lý từ 8h đến 9h30 tại phòng C301' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Tạo bản xem trước' }));
    expect(await screen.findByText('Lý')).toBeTruthy();
  });

  it('exports schedules as CSV and ICS with Bearer auth and renders ApiErrorDetails on failure', async () => {
    const createObjectURL = vi.fn(() => 'blob:mock-url');
    const revokeObjectURL = vi.fn();
    Object.defineProperty(URL, 'createObjectURL', { writable: true, value: createObjectURL });
    Object.defineProperty(URL, 'revokeObjectURL', { writable: true, value: revokeObjectURL });

    mocks.api.mockImplementation(async (path: string) => {
      if (path === '/auth/me') return guardian;
      if (path === '/study-sessions/active') return null;
      if (path === '/study-sessions/history') return [];
      if (path === '/dashboard/guardian') return { metrics: {}, schedules: [], tasks: [] };
      if (path === '/relationships') return linkedStudents;
      if (path === '/subjects') return [];
      if (path.startsWith('/schedules/view?')) {
        return { student_id: 'student-1', view: 'week', start: '2026-12-01', end: '2026-12-07', rows: [], count: 0 };
      }
      return [];
    });

    mocks.apiDownload
      .mockResolvedValueOnce({ blob: new Blob(['csv']), filename: 'schedules.csv' })
      .mockResolvedValueOnce({ blob: new Blob(['ics']), filename: 'schedules.ics' })
      .mockRejectedValueOnce(new ApiError('Export failed', 'INTERNAL_SERVER_ERROR', 500, 'req-export-500'));

    renderApp();
    await openSchedulesPage('Guardian One');

    fireEvent.click(await screen.findByRole('button', { name: 'Xuất CSV' }));
    await waitFor(() => {
      expect(mocks.apiDownload).toHaveBeenCalledWith(
        expect.stringContaining('/schedules/export?format=csv'),
        'token-1',
        expect.stringMatching(/\.csv$/),
      );
    });

    fireEvent.click(screen.getByRole('button', { name: 'Xuất ICS' }));
    await waitFor(() => {
      expect(mocks.apiDownload).toHaveBeenCalledWith(
        expect.stringContaining('/schedules/export?format=ics'),
        'token-1',
        expect.stringMatching(/\.ics$/),
      );
    });

    fireEvent.click(screen.getByRole('button', { name: 'Xuất CSV' }));
    expect(await screen.findByText(/req-export-500/)).toBeTruthy();
  });

  it('previews timetable image via OCR and renders OCR_UNAVAILABLE and OCR_FAILED via ApiErrorDetails', async () => {
    let parseCall = 0;
    mocks.api.mockImplementation(async (path: string) => {
      if (path === '/auth/me') return guardian;
      if (path === '/study-sessions/active') return null;
      if (path === '/study-sessions/history') return [];
      if (path === '/dashboard/guardian') return { metrics: {}, schedules: [], tasks: [] };
      if (path === '/relationships') return linkedStudents;
      if (path === '/subjects') return [];
      if (path.startsWith('/schedules/view?')) {
        return { student_id: 'student-1', view: 'week', start: '2026-12-01', end: '2026-12-07', rows: [], count: 0 };
      }
      if (path.startsWith('/timetable/parse-file')) {
        parseCall += 1;
        if (parseCall === 1) {
          return {
            student_id: 'student-1',
            rows: [{ weekday: 0, date: '2026-12-07', title: 'Hóa học', start_at: '08:00', end_at: '09:30', location: 'B102', status: 'ready' }],
            errors: [],
            duplicate_count: 0,
            ready_count: 1,
          };
        }
        if (parseCall === 2) {
          throw new ApiError('OCR not configured', 'OCR_UNAVAILABLE', 503, 'req-ocr-503');
        }
        throw new ApiError('Unreadable image', 'OCR_FAILED', 422, 'req-ocr-422');
      }
      return [];
    });

    renderApp();
    await openSchedulesPage('Guardian One');

    const fileInput = await screen.findByLabelText('Tải lên CSV, Excel, PDF, Word, văn bản hoặc ảnh') as HTMLInputElement;
    expect(fileInput.accept).toBe('.csv,.xlsx,.txt,.pdf,.docx,.png,.jpg,.jpeg,.webp');

    const imageFile = new File(['png-bytes'], 'timetable.png', { type: 'image/png' });
    fireEvent.change(fileInput, { target: { files: [imageFile] } });
    fireEvent.click(screen.getByRole('button', { name: 'Đọc lịch từ tệp' }));
    expect(await screen.findByText('Hóa học')).toBeTruthy();

    fireEvent.change(fileInput, { target: { files: [imageFile] } });
    fireEvent.click(screen.getByRole('button', { name: 'Đọc lịch từ tệp' }));
    expect(await screen.findByText('Tính năng OCR nhận diện ảnh chưa được cấu hình hoặc tạm thời không khả dụng.')).toBeTruthy();
    expect(screen.getByText(/HTTP 503 · OCR_UNAVAILABLE/)).toBeTruthy();
    expect(screen.getByText(/req-ocr-503/)).toBeTruthy();

    fireEvent.change(fileInput, { target: { files: [imageFile] } });
    fireEvent.click(screen.getByRole('button', { name: 'Đọc lịch từ tệp' }));
    expect(await screen.findByText('Không thể đọc văn bản từ ảnh. Vui lòng tải lên ảnh rõ nét hơn.')).toBeTruthy();
    expect(screen.getByText(/HTTP 422 · OCR_FAILED/)).toBeTruthy();
    expect(screen.getByText(/req-ocr-422/)).toBeTruthy();
  });

  it('shows linked-student empty state without firing a 403 /schedules/view call when Guardian has no students', async () => {
    mocks.api.mockImplementation(async (path: string) => {
      if (path === '/auth/me') return guardian;
      if (path === '/study-sessions/active') return null;
      if (path === '/study-sessions/history') return [];
      if (path === '/dashboard/guardian') return { metrics: {}, schedules: [], tasks: [] };
      if (path === '/relationships') return [];
      if (path === '/subjects') return [];
      return [];
    });
    renderApp();
    await openSchedulesPage('Guardian One');
    expect(await screen.findByText('Chưa có học sinh nào được liên kết')).toBeTruthy();
    expect(mocks.api).not.toHaveBeenCalledWith(expect.stringContaining('/schedules/view'), expect.anything());
  });
});
