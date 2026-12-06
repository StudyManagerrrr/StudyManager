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

describe('Quiz & Reports/Analytics UI', () => {
  beforeEach(() => {
    localStorage.clear();
    mocks.refresh.mockResolvedValue({ access_token: 'token-1' });
  });

  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
    localStorage.clear();
  });

  it('lets a Student take a quiz, handles pending_review vs objective score, and shows ApiErrorDetails on 409', async () => {
    let attemptCount = 0;
    mocks.api.mockImplementation(async (path: string, _token: string, options?: RequestInit) => {
      if (path === '/auth/me') return student;
      if (path === '/study-sessions/active') return null;
      if (path === '/study-sessions/history') return [];
      if (path === '/dashboard/student') return { metrics: {}, schedules: [], tasks: [] };
      if (path === '/quizzes') {
        return [
          {
            id: 'quiz-1',
            title: 'Kiểm tra Toán',
            description: 'Đại số cơ bản',
            difficulty: 'MEDIUM',
            question_count: 2,
            passing_score: 70,
            is_active: true,
          },
        ];
      }
      if (path === '/quizzes/quiz-1' && (!options?.method || options.method === 'GET')) {
        return {
          id: 'quiz-1',
          title: 'Kiểm tra Toán',
          passing_score: 70,
          questions: [
            {
              id: 'q-1',
              question_text: '2 + 2 = ?',
              question_type: 'MULTIPLE_CHOICE',
              points: 1,
              options: [
                { id: 'opt-1', option_label: 'A', option_text: '4' },
                { id: 'opt-2', option_label: 'B', option_text: '5' },
              ],
            },
            {
              id: 'q-2',
              question_text: 'Giải thích ngắn',
              question_type: 'SHORT_ANSWER',
              points: 1,
              options: [],
            },
          ],
        };
      }
      if (path === '/quizzes/quiz-1/attempts' && options?.method === 'POST') {
        attemptCount += 1;
        if (attemptCount > 1) {
          throw new ApiError('Attempt limit reached', 'CONFLICT', 409, 'req-quiz-409');
        }
        return { id: 'att-1', quiz_id: 'quiz-1', status: 'IN_PROGRESS' };
      }
      if (path === '/quiz-attempts/att-1/submit' && options?.method === 'POST') {
        return {
          attempt_id: 'att-1',
          score: 50,
          correct_count: 1,
          total_count: 2,
          passed: null,
          pending_review: true,
          passing_score: 70,
          note: 'Free-response answers require Guardian review.',
        };
      }
      return [];
    });

    renderApp();
    await screen.findByText('Student One');
    fireEvent.click(screen.getByRole('button', { name: 'Bài kiểm tra' }));

    expect(await screen.findByText('Kiểm tra Toán')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Bắt đầu kiểm tra' }));

    expect(await screen.findByText('Câu 1. 2 + 2 = ?')).toBeTruthy();
    fireEvent.click(screen.getByLabelText('A. 4'));
    fireEvent.change(screen.getByPlaceholderText('Nhập câu trả lời để phụ huynh xem xét'), {
      target: { value: 'Vì 2 cộng 2 bằng 4' },
    });

    fireEvent.click(screen.getByRole('button', { name: 'Nộp bài kiểm tra' }));
    const dialog = await screen.findByRole('alertdialog');
    fireEvent.click(dialog.querySelector('button.primary') as HTMLElement);

    expect(await screen.findByText(/Chờ phụ huynh chấm điểm/)).toBeTruthy();
    expect(await screen.findByText('Đã nộp bài kiểm tra.')).toBeTruthy();
    expect(screen.getByText(/Free-response answers require Guardian review\./)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Quay lại bài kiểm tra' }));
    expect(await screen.findByText('Kiểm tra Toán')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Bắt đầu kiểm tra' }));
    expect(await screen.findByText(/req-quiz-409/)).toBeTruthy();
  });

  it('lets a Guardian validate, create, view attempts, edit, and archive a quiz', async () => {
    let quizzesList: any[] = [];

    mocks.api.mockImplementation(async (path: string, _token: string, options?: RequestInit) => {
      if (path === '/auth/me') return guardian;
      if (path === '/study-sessions/active') return null;
      if (path === '/study-sessions/history') return [];
      if (path === '/dashboard/guardian') return { metrics: {}, schedules: [], tasks: [] };
      if (path === '/relationships') return linkedStudents;
      if (path === '/subjects') return [{ id: 'sub-1', student_id: 'student-1', name: 'Toán' }];
      if (path === '/quizzes' && (!options?.method || options.method === 'GET')) {
        return quizzesList;
      }
      if (path === '/quizzes' && options?.method === 'POST') {
        const body = JSON.parse(String(options.body));
        const created = {
          id: 'quiz-new',
          title: body.title,
          description: body.description,
          difficulty: body.difficulty,
          question_count: body.questions.length,
          passing_score: body.passing_score,
          max_attempts: body.max_attempts,
          is_active: true,
        };
        quizzesList = [created];
        return created;
      }
      if (path === '/quizzes/quiz-new/attempts') {
        return {
          quiz_id: 'quiz-new',
          attempts: [
            {
              id: 'att-9',
              quiz_id: 'quiz-new',
              student_id: 'student-1',
              student_name: 'An Nguyễn',
              attempt_number: 1,
              score: 100,
              correct_count: 1,
              total_count: 1,
              status: 'COMPLETED',
              completed_at: '2026-12-04T08:00:00Z',
            },
          ],
        };
      }
      if (path === '/quizzes/quiz-new' && options?.method === 'PATCH') {
        const body = JSON.parse(String(options.body));
        quizzesList = [{ ...quizzesList[0], ...body.data }];
        return quizzesList[0];
      }
      if (path === '/quizzes/quiz-new' && options?.method === 'DELETE') {
        quizzesList = [];
        return { id: 'quiz-new', status: 'ARCHIVED' };
      }
      return [];
    });

    renderApp();
    await screen.findByText('Guardian One');
    fireEvent.click(screen.getByRole('button', { name: 'Bài kiểm tra' }));

    expect(await screen.findByText('Chưa có bài kiểm tra được phát hành')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Tạo bài kiểm tra' }));

    // Validation when title is empty
    fireEvent.click(screen.getByRole('button', { name: 'Lưu vào không gian học tập' }));
    expect(await screen.findByRole('alert')).toBeTruthy();

    fireEvent.change(screen.getByLabelText('Tiêu đề'), { target: { value: 'Kiểm tra Hình học' } });
    fireEvent.change(screen.getByLabelText('Nội dung câu hỏi'), { target: { value: 'Tam giác có mấy cạnh?' } });
    fireEvent.change(screen.getByPlaceholderText('Nội dung lựa chọn A'), { target: { value: '3 cạnh' } });
    fireEvent.change(screen.getByPlaceholderText('Nội dung lựa chọn B'), { target: { value: '4 cạnh' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu vào không gian học tập' }));

    expect(await screen.findByText('Kiểm tra Hình học')).toBeTruthy();
    expect(await screen.findByText('Đã tạo bài kiểm tra.')).toBeTruthy();

    // View attempts
    fireEvent.click(screen.getByRole('button', { name: 'Lượt làm bài' }));
    expect(await screen.findByText(/An Nguyễn/)).toBeTruthy();
    expect(screen.getByText(/100% \(1\/1\)/)).toBeTruthy();

    // Edit quiz metadata
    fireEvent.click(screen.getByRole('button', { name: 'Chỉnh sửa' }));
    fireEvent.change(screen.getByLabelText('Tiêu đề'), { target: { value: 'Kiểm tra Hình học Nâng cao' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu vào không gian học tập' }));
    expect(await screen.findByText('Kiểm tra Hình học Nâng cao')).toBeTruthy();
    expect(await screen.findByText('Đã cập nhật bài kiểm tra.')).toBeTruthy();

    // Archive quiz
    fireEvent.click(screen.getByRole('button', { name: 'Lưu trữ' }));
    const confirmDialog = await screen.findByRole('alertdialog');
    fireEvent.click(confirmDialog.querySelector('button.primary') as HTMLElement);
    await waitFor(() => expect(screen.queryByText('Kiểm tra Hình học Nâng cao')).toBeNull());
    expect(await screen.findByText('Đã lưu trữ bài kiểm tra.')).toBeTruthy();
  });

  it('displays real analytics metrics, filters by Guardian student, and surfaces ApiErrorDetails', async () => {
    let failOnce = false;
    mocks.api.mockImplementation(async (path: string) => {
      if (path === '/auth/me') return guardian;
      if (path === '/study-sessions/active') return null;
      if (path === '/study-sessions/history') return [];
      if (path === '/dashboard/guardian') return { metrics: {}, schedules: [], tasks: [] };
      if (path === '/relationships') return linkedStudents;
      if (path === '/subjects') return [];
      if (path.startsWith('/analytics?')) {
        if (failOnce) {
          failOnce = false;
          throw new ApiError('Analytics unavailable', 'ANALYTICS_DOWN', 503, 'req-ana-503');
        }
        const url = new URL(`http://localhost${path}`);
        const studentId = url.searchParams.get('student_id');
        if (studentId === 'student-2') {
          return {
            student_id: 'student-2',
            student_ids: ['student-2'],
            summary: {
              total_sessions: 0,
              completed_sessions: 0,
              total_study_seconds: 0,
              valid_study_seconds: 0,
              break_seconds: 0,
              total_tasks: 0,
              completed_tasks: 0,
              in_progress_tasks: 0,
              todo_tasks: 0,
              task_completion_rate: 0,
              total_quiz_attempts: 0,
              completed_quiz_attempts: 0,
              average_quiz_score: null,
            },
            daily_reports: [],
            daily_breakdown: [],
            recent_quiz_attempts: [],
          };
        }
        return {
          student_id: null,
          student_ids: ['student-1', 'student-2'],
          summary: {
            total_sessions: 4,
            completed_sessions: 3,
            total_study_seconds: 7200,
            valid_study_seconds: 5400,
            break_seconds: 600,
            total_tasks: 5,
            completed_tasks: 4,
            in_progress_tasks: 1,
            todo_tasks: 0,
            task_completion_rate: 80,
            total_quiz_attempts: 2,
            completed_quiz_attempts: 2,
            average_quiz_score: 87.5,
          },
          daily_reports: [],
          daily_breakdown: [
            {
              date: '2026-12-04',
              total_study_seconds: 3600,
              valid_study_seconds: 3000,
              break_seconds: 300,
              sessions_count: 2,
              completed_tasks: 2,
              quiz_attempts_count: 1,
              average_quiz_score: 90,
            },
          ],
          recent_quiz_attempts: [
            {
              id: 'att-1',
              quiz_id: 'quiz-1',
              quiz_title: 'Kiểm tra Toán',
              attempt_number: 1,
              score: 90,
              correct_count: 9,
              total_count: 10,
              status: 'COMPLETED',
              completed_at: '2026-12-04T08:00:00Z',
            },
          ],
        };
      }
      return [];
    });

    renderApp();
    await screen.findByText('Guardian One');
    fireEvent.click(screen.getByRole('button', { name: 'Phân tích học tập' }));

    expect(await screen.findByText('80%')).toBeTruthy();
    expect(screen.getByText('87,5%')).toBeTruthy();
    expect(screen.getByText('Chi tiết theo ngày')).toBeTruthy();
    expect(screen.getByText(/Kiểm tra Toán/)).toBeTruthy();

    // Switch student to student-2 (empty state)
    fireEvent.change(screen.getByLabelText('Học sinh'), { target: { value: 'student-2' } });
    expect(await screen.findByText('Chưa có dữ liệu hoạt động')).toBeTruthy();

    // Trigger 503 error on period change and verify ApiErrorDetails + retry
    failOnce = true;
    fireEvent.change(screen.getByLabelText('Học sinh'), { target: { value: '' } });
    expect(await screen.findByText(/req-ana-503/)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Thử lại' }));
    expect(await screen.findByText('80%')).toBeTruthy();
  });

  it('lets Guardian generate AI quiz draft questions, edit them, save, and shows ApiErrorDetails on AI failure', async () => {
    let failDraft = true;
    let savedPayload: any = null;
    mocks.api.mockImplementation(async (path: string, _token: string, options?: RequestInit) => {
      if (path === '/auth/me') return guardian;
      if (path === '/study-sessions/active') return null;
      if (path === '/study-sessions/history') return [];
      if (path === '/dashboard/guardian') return { metrics: {}, schedules: [], tasks: [] };
      if (path === '/relationships') return linkedStudents;
      if (path === '/subjects') return [];
      if (path === '/quizzes' && (!options?.method || options.method === 'GET')) return [];
      if (path === '/quizzes/generate-draft' && options?.method === 'POST') {
        if (failDraft) {
          failDraft = false;
          throw new ApiError('AI timeout', 'AI_REQUEST_TIMEOUT', 504, 'req-ai-504');
        }
        return {
          status: 'DRAFT',
          published: false,
          topic: 'Phân số',
          difficulty: 'MEDIUM',
          language: 'vi',
          title: 'Ôn tập phân số',
          description: 'Câu hỏi nháp AI',
          question_count: 1,
          questions: [
            {
              question_text: '1/2 + 1/2 = ?',
              question_type: 'MULTIPLE_CHOICE',
              difficulty: 'MEDIUM',
              explanation: 'Tổng hai nửa là 1.',
              points: 2,
              options: [
                { option_text: '1', option_label: 'A', is_correct: true },
                { option_text: '2', option_label: 'B', is_correct: false },
              ],
            },
          ],
        };
      }
      if (path === '/quizzes' && options?.method === 'POST') {
        savedPayload = JSON.parse(String(options.body));
        return { id: 'quiz-ai-1', ...savedPayload };
      }
      return [];
    });

    renderApp();
    await screen.findByText('Guardian One');
    fireEvent.click(screen.getByRole('button', { name: 'Bài kiểm tra' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Tạo bài kiểm tra' }));

    fireEvent.change(screen.getByLabelText('Chủ đề'), { target: { value: 'Phân số' } });
    fireEvent.click(screen.getByRole('button', { name: 'Tạo bản nháp AI' }));

    expect(await screen.findByText(/req-ai-504/)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Tạo bản nháp AI' }));
    expect((await screen.findAllByText(/Đã tạo 1 câu hỏi nháp/)).length).toBeGreaterThan(0);
    expect(await screen.findByText('Đã tạo bản nháp bài kiểm tra AI.')).toBeTruthy();

    const questionInput = screen.getByDisplayValue('1/2 + 1/2 = ?');
    fireEvent.change(questionInput, { target: { value: '1/2 + 1/2 bằng bao nhiêu?' } });

    fireEvent.click(screen.getByRole('button', { name: 'Lưu vào không gian học tập' }));
    await waitFor(() => expect(savedPayload).not.toBeNull());
    expect(savedPayload.title).toBe('Ôn tập phân số');
    expect(savedPayload.questions[0].question_text).toBe('1/2 + 1/2 bằng bao nhiêu?');
  });

  it('renders quiz completion status badges and best score on quiz list for both Student and Guardian', async () => {
    const sampleQuizzes = [
      {
        id: 'quiz-passed',
        title: 'Bài kiểm tra Đạt',
        description: 'Chương 1',
        difficulty: 'EASY',
        question_count: 5,
        passing_score: 70,
        is_active: true,
        attempts_count: 2,
        best_score: 90,
        is_passed: true,
        completion_status: 'COMPLETED',
      },
      {
        id: 'quiz-failed',
        title: 'Bài kiểm tra Chưa đạt',
        description: 'Chương 2',
        difficulty: 'MEDIUM',
        question_count: 5,
        passing_score: 70,
        is_active: true,
        attempts_count: 1,
        best_score: 40,
        is_passed: false,
        completion_status: 'NOT_PASSED',
      },
      {
        id: 'quiz-pending',
        title: 'Bài kiểm tra Chờ chấm',
        description: 'Chương 3',
        difficulty: 'HARD',
        question_count: 3,
        passing_score: 70,
        is_active: true,
        attempts_count: 1,
        best_score: null,
        is_passed: false,
        completion_status: 'PENDING_REVIEW',
      },
      {
        id: 'quiz-new',
        title: 'Bài kiểm tra Chưa làm',
        description: 'Chương 4',
        difficulty: 'MEDIUM',
        question_count: 4,
        passing_score: 70,
        is_active: true,
      },
    ];

    // Student view
    mocks.api.mockImplementation(async (path: string) => {
      if (path === '/auth/me') return student;
      if (path === '/study-sessions/active') return null;
      if (path === '/study-sessions/history') return [];
      if (path === '/dashboard/student') return { metrics: {}, schedules: [], tasks: [] };
      if (path === '/quizzes') return sampleQuizzes;
      return [];
    });

    const { container } = renderApp();
    await screen.findByText('Student One');
    fireEvent.click(screen.getByRole('button', { name: 'Bài kiểm tra' }));

    expect(await screen.findByText('Bài kiểm tra Đạt')).toBeTruthy();
    expect(screen.getByText('Hoàn thành · Đạt yêu cầu')).toBeTruthy();
    expect(screen.getByText('Chưa đạt')).toBeTruthy();
    expect(screen.getByText('Chờ chấm')).toBeTruthy();
    expect(screen.getByText('Chưa làm')).toBeTruthy();
    expect(screen.getByText(/Điểm cao nhất: 90%/)).toBeTruthy();
    expect(screen.getByText(/Điểm cao nhất: 40%/)).toBeTruthy();
    expect(container.querySelectorAll('article.quiz-record.quiz-record-completed')).toHaveLength(1);
    expect(container.querySelector('.quiz-status-badge.passed')).toBeTruthy();
    expect(container.querySelector('.quiz-status-badge.failed')).toBeTruthy();
    expect(container.querySelector('.quiz-status-badge.pending')).toBeTruthy();
    expect(container.querySelector('.quiz-status-badge.not-started')).toBeTruthy();

    cleanup();

    // Guardian view
    mocks.api.mockImplementation(async (path: string) => {
      if (path === '/auth/me') return guardian;
      if (path === '/study-sessions/active') return null;
      if (path === '/study-sessions/history') return [];
      if (path === '/dashboard/guardian') return { metrics: {}, schedules: [], tasks: [] };
      if (path === '/relationships') return linkedStudents;
      if (path === '/subjects') return [];
      if (path === '/quizzes') return sampleQuizzes;
      return [];
    });

    const guardianView = renderApp();
    await screen.findByText('Guardian One');
    fireEvent.click(screen.getByRole('button', { name: 'Bài kiểm tra' }));

    expect(await screen.findByText('Bài kiểm tra Đạt')).toBeTruthy();
    expect(screen.getByText('Hoàn thành · Đạt yêu cầu')).toBeTruthy();
    expect(screen.getByText('Chưa đạt')).toBeTruthy();
    expect(screen.getByText('Chờ chấm')).toBeTruthy();
    expect(screen.getByText('Chưa làm')).toBeTruthy();
    expect(screen.getByText(/Điểm cao nhất: 90%/)).toBeTruthy();
    expect(guardianView.container.querySelectorAll('article.quiz-record.quiz-record-completed')).toHaveLength(1);
  });

  it('marks Student submit result as passed, does not mark pending_review as passed, and refreshes quiz list', async () => {
    let quizListFetches = 0;
    let submittedPassed = false;
    let submitMode: 'passed' | 'pending' = 'passed';

    mocks.api.mockImplementation(async (path: string, _token: string, options?: RequestInit) => {
      if (path === '/auth/me') return student;
      if (path === '/study-sessions/active') return null;
      if (path === '/study-sessions/history') return [];
      if (path === '/dashboard/student') return { metrics: {}, schedules: [], tasks: [] };
      if (path === '/quizzes') {
        quizListFetches += 1;
        return [
          {
            id: 'quiz-pass-1',
            title: 'Trắc nghiệm Vật lý',
            difficulty: 'EASY',
            question_count: 1,
            passing_score: 70,
            is_active: true,
            attempts_count: submittedPassed ? 1 : 0,
            best_score: submittedPassed ? 100 : null,
            is_passed: submittedPassed,
            completion_status: submittedPassed ? 'COMPLETED' : 'NOT_STARTED',
          },
        ];
      }
      if (path === '/quizzes/quiz-pass-1') {
        return {
          id: 'quiz-pass-1',
          title: 'Trắc nghiệm Vật lý',
          passing_score: 70,
          questions: [
            {
              id: 'q-1',
              question_text: 'Đơn vị của lực?',
              question_type: 'MULTIPLE_CHOICE',
              points: 1,
              options: [
                { id: 'opt-n', option_label: 'A', option_text: 'Newton' },
                { id: 'opt-j', option_label: 'B', option_text: 'Joule' },
              ],
            },
          ],
        };
      }
      if (path === '/quizzes/quiz-pass-1/attempts' && options?.method === 'POST') {
        return { id: 'att-pass-1', quiz_id: 'quiz-pass-1', status: 'IN_PROGRESS' };
      }
      if (path === '/quiz-attempts/att-pass-1/submit' && options?.method === 'POST') {
        if (submitMode === 'passed') {
          submittedPassed = true;
          return {
            attempt_id: 'att-pass-1',
            score: 100,
            correct_count: 1,
            total_count: 1,
            passed: true,
            pending_review: false,
            passing_score: 70,
          };
        }
        return {
          attempt_id: 'att-pass-1',
          score: 100,
          correct_count: 1,
          total_count: 1,
          passed: null,
          pending_review: true,
          passing_score: 70,
        };
      }
      return [];
    });

    const { container } = renderApp();
    await screen.findByText('Student One');
    fireEvent.click(screen.getByRole('button', { name: 'Bài kiểm tra' }));
    expect(await screen.findByText('Trắc nghiệm Vật lý')).toBeTruthy();
    const fetchesBeforeSubmit = quizListFetches;

    fireEvent.click(screen.getByRole('button', { name: 'Bắt đầu kiểm tra' }));
    expect(await screen.findByText('Câu 1. Đơn vị của lực?')).toBeTruthy();
    fireEvent.click(screen.getByLabelText('A. Newton'));
    fireEvent.click(screen.getByRole('button', { name: 'Nộp bài kiểm tra' }));
    const dialog = await screen.findByRole('alertdialog');
    fireEvent.click(dialog.querySelector('button.primary') as HTMLElement);

    expect(await screen.findByText('Hoàn thành · Đạt yêu cầu')).toBeTruthy();
    expect(container.querySelector('.result .quiz-status-badge.passed')).toBeTruthy();
    await waitFor(() => expect(quizListFetches).toBeGreaterThan(fetchesBeforeSubmit));

    fireEvent.click(screen.getByRole('button', { name: 'Quay lại bài kiểm tra' }));
    expect(await screen.findByText('Hoàn thành · Đạt yêu cầu')).toBeTruthy();
    expect(container.querySelector('article.quiz-record-completed')).toBeTruthy();

    // Pending review must NOT be marked passed even if score >= passing_score
    submitMode = 'pending';
    fireEvent.click(screen.getByRole('button', { name: 'Bắt đầu kiểm tra' }));
    expect(await screen.findByText('Câu 1. Đơn vị của lực?')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Nộp bài kiểm tra' }));
    const dialog2 = await screen.findByRole('alertdialog');
    fireEvent.click(dialog2.querySelector('button.primary') as HTMLElement);

    expect(await screen.findByText('Chờ chấm')).toBeTruthy();
    expect(container.querySelector('.result .quiz-status-badge.pending')).toBeTruthy();
    expect(container.querySelector('.result .quiz-status-badge.passed')).toBeNull();
  });

  it('shows passed vs not-passed badges on Guardian attempts list', async () => {
    mocks.api.mockImplementation(async (path: string) => {
      if (path === '/auth/me') return guardian;
      if (path === '/study-sessions/active') return null;
      if (path === '/study-sessions/history') return [];
      if (path === '/dashboard/guardian') return { metrics: {}, schedules: [], tasks: [] };
      if (path === '/relationships') return linkedStudents;
      if (path === '/subjects') return [];
      if (path === '/quizzes') {
        return [
          {
            id: 'quiz-att-1',
            title: 'Kiểm tra Hóa học',
            difficulty: 'MEDIUM',
            question_count: 10,
            passing_score: 70,
            is_active: true,
            attempts_count: 2,
            best_score: 85,
            is_passed: true,
            completion_status: 'COMPLETED',
          },
        ];
      }
      if (path === '/quizzes/quiz-att-1/attempts') {
        return {
          quiz_id: 'quiz-att-1',
          attempts: [
            {
              id: 'att-pass',
              quiz_id: 'quiz-att-1',
              student_id: 'student-1',
              student_name: 'An Nguyễn',
              attempt_number: 2,
              score: 85,
              correct_count: 8,
              total_count: 10,
              status: 'COMPLETED',
              passed: true,
              passing_score: 70,
              completed_at: '2026-12-04T09:00:00Z',
            },
            {
              id: 'att-fail',
              quiz_id: 'quiz-att-1',
              student_id: 'student-1',
              student_name: 'An Nguyễn',
              attempt_number: 1,
              score: 50,
              correct_count: 5,
              total_count: 10,
              status: 'COMPLETED',
              passed: false,
              passing_score: 70,
              completed_at: '2026-12-04T08:00:00Z',
            },
          ],
        };
      }
      return [];
    });

    const { container } = renderApp();
    await screen.findByText('Guardian One');
    fireEvent.click(screen.getByRole('button', { name: 'Bài kiểm tra' }));
    expect(await screen.findByText('Kiểm tra Hóa học')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Lượt làm bài' }));
    expect(await screen.findByText(/85% \(8\/10\)/)).toBeTruthy();
    expect(screen.getByText(/50% \(5\/10\)/)).toBeTruthy();
    expect(container.querySelector('.quiz-attempts-panel .quiz-status-badge.passed')).toBeTruthy();
    expect(container.querySelector('.quiz-attempts-panel .quiz-status-badge.failed')).toBeTruthy();
    expect(screen.getAllByText('Hoàn thành · Đạt yêu cầu').length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText('Chưa đạt')).toBeTruthy();
  });

  it('shows quiz proctor bar, fullscreen fallback, and violation warnings for Student active quiz, and never for Guardian', async () => {
    mocks.api.mockImplementation(async (path: string, _token: string, options?: RequestInit) => {
      if (path === '/auth/me') return student;
      if (path === '/study-sessions/active') return null;
      if (path === '/study-sessions/history') return [];
      if (path === '/dashboard/student') return { metrics: {}, schedules: [], tasks: [] };
      if (path === '/quizzes') {
        return [
          {
            id: 'quiz-guard-1',
            title: 'Kiểm tra Tập trung',
            difficulty: 'MEDIUM',
            question_count: 1,
            passing_score: 70,
            is_active: true,
          },
        ];
      }
      if (path === '/quizzes/quiz-guard-1') {
        return {
          id: 'quiz-guard-1',
          title: 'Kiểm tra Tập trung',
          passing_score: 70,
          questions: [
            {
              id: 'q-g1',
              question_text: '3 x 3 = ?',
              question_type: 'MULTIPLE_CHOICE',
              points: 1,
              options: [
                { id: 'opt-9', option_label: 'A', option_text: '9' },
                { id: 'opt-6', option_label: 'B', option_text: '6' },
              ],
            },
          ],
        };
      }
      if (path === '/quizzes/quiz-guard-1/attempts' && options?.method === 'POST') {
        return { id: 'att-g1', quiz_id: 'quiz-guard-1', status: 'IN_PROGRESS' };
      }
      if (path === '/quiz-attempts/att-g1/submit' && options?.method === 'POST') {
        return {
          attempt_id: 'att-g1',
          score: 100,
          correct_count: 1,
          total_count: 1,
          passed: true,
          pending_review: false,
          passing_score: 70,
        };
      }
      return [];
    });

    // Simulate fullscreen API supported on documentElement, rejecting once to verify fallback warning.
    const requestFullscreen = vi.fn().mockRejectedValueOnce(new Error('blocked'));
    Object.defineProperty(HTMLElement.prototype, 'requestFullscreen', {
      value: requestFullscreen,
      configurable: true,
      writable: true,
    });
    Object.defineProperty(document, 'fullscreenEnabled', {
      value: true,
      configurable: true,
    });

    const { container } = renderApp();
    await screen.findByText('Student One');
    fireEvent.click(screen.getByRole('button', { name: 'Bài kiểm tra' }));
    expect(await screen.findByText('Kiểm tra Tập trung')).toBeTruthy();

    // Outside active quiz, proctor bar is not shown.
    expect(container.querySelector('.quiz-proctor-bar')).toBeNull();

    // Start quiz -> proctor bar appears inside .quiz-fullscreen-shell.
    fireEvent.click(screen.getByRole('button', { name: 'Bắt đầu kiểm tra' }));
    expect(await screen.findByText('Đang bật chế độ tập trung')).toBeTruthy();
    expect(container.querySelector('.quiz-fullscreen-shell .quiz-proctor-bar')).toBeTruthy();
    expect(screen.getByText('Cảnh báo: 0')).toBeTruthy();

    // Clicking fullscreen button when browser blocks it shows fallback notice without crashing.
    fireEvent.click(screen.getByRole('button', { name: 'Bật toàn màn hình' }));
    expect(await screen.findByText(/Trình duyệt đã chặn chế độ toàn màn hình/)).toBeTruthy();

    // Trigger pointer_leave on documentElement -> violation counter increments & warning appears.
    fireEvent.mouseLeave(document.documentElement);
    expect(await screen.findByText('Cảnh báo: 1')).toBeTruthy();
    expect(screen.getAllByText(/Con trỏ chuột đã rời khỏi cửa sổ làm bài kiểm tra/).length).toBeGreaterThan(0);

    // Trigger tab_switch -> violation counter increments to 2 (after debounce window).
    const nowSpy = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 2000);
    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
    fireEvent(document, new Event('visibilitychange'));
    expect(await screen.findByText('Cảnh báo: 2')).toBeTruthy();
    expect(screen.getAllByText(/chuyển khỏi tab làm bài kiểm tra/).length).toBeGreaterThan(0);
    Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
    nowSpy.mockRestore();

    // Submit quiz -> proctor bar disappears and violations reset.
    fireEvent.click(screen.getByLabelText('A. 9'));
    fireEvent.click(screen.getByRole('button', { name: 'Nộp bài kiểm tra' }));
    const confirmDialog = await screen.findByRole('alertdialog');
    fireEvent.click(confirmDialog.querySelector('button.primary') as HTMLElement);
    await waitFor(() => expect(container.querySelector('.quiz-proctor-bar')).toBeNull());

    cleanup();

    // Guardian must NEVER see the quiz proctor bar.
    mocks.api.mockImplementation(async (path: string) => {
      if (path === '/auth/me') return guardian;
      if (path === '/study-sessions/active') return null;
      if (path === '/study-sessions/history') return [];
      if (path === '/dashboard/guardian') return { metrics: {}, schedules: [], tasks: [] };
      if (path === '/relationships') return linkedStudents;
      if (path === '/subjects') return [];
      if (path === '/quizzes') return [{ id: 'quiz-guard-1', title: 'Kiểm tra Tập trung', difficulty: 'MEDIUM', question_count: 1, passing_score: 70, is_active: true }];
      return [];
    });
    const guardianRender = renderApp();
    await screen.findByText('Guardian One');
    fireEvent.click(screen.getByRole('button', { name: 'Bài kiểm tra' }));
    expect(await screen.findByText('Kiểm tra Tập trung')).toBeTruthy();
    expect(guardianRender.container.querySelector('.quiz-proctor-bar')).toBeNull();
  });

  it('auto-enters fullscreen on quiz start and blurs/locks quiz content when fullscreen is exited', async () => {
    let fsElement: Element | null = null;
    const requestFullscreen = vi.fn().mockImplementation(async function (this: Element) {
      fsElement = this;
      document.dispatchEvent(new Event('fullscreenchange'));
    });
    const exitFullscreen = vi.fn().mockImplementation(async () => {
      fsElement = null;
      document.dispatchEvent(new Event('fullscreenchange'));
    });
    Object.defineProperty(HTMLElement.prototype, 'requestFullscreen', {
      value: requestFullscreen,
      configurable: true,
      writable: true,
    });
    Object.defineProperty(document, 'fullscreenEnabled', {
      value: true,
      configurable: true,
    });
    Object.defineProperty(document, 'fullscreenElement', {
      get: () => fsElement,
      configurable: true,
    });
    Object.defineProperty(document, 'exitFullscreen', {
      value: exitFullscreen,
      configurable: true,
      writable: true,
    });

    mocks.api.mockImplementation(async (path: string, _token: string, options?: RequestInit) => {
      if (path === '/auth/me') return student;
      if (path === '/study-sessions/active') return null;
      if (path === '/study-sessions/history') return [];
      if (path === '/dashboard/student') return { metrics: {}, schedules: [], tasks: [] };
      if (path === '/quizzes') {
        return [{
          id: 'quiz-auto-fs',
          title: 'Kiểm tra Toàn màn hình',
          difficulty: 'MEDIUM',
          passing_score: 70,
          question_count: 1,
          is_active: true,
          completion_status: 'NOT_STARTED',
        }];
      }
      if (path === '/quizzes/quiz-auto-fs') {
        return {
          id: 'quiz-auto-fs',
          title: 'Kiểm tra Toàn màn hình',
          passing_score: 70,
          questions: [{
            id: 'q-fs-1',
            question_text: '2 + 2 = ?',
            question_type: 'MULTIPLE_CHOICE',
            options: [{ id: 'opt-4', option_label: 'A', option_text: '4' }],
          }],
        };
      }
      if (path === '/quizzes/quiz-auto-fs/attempts' && options?.method === 'POST') {
        return { id: 'attempt-auto-fs', status: 'IN_PROGRESS' };
      }
      return [];
    });

    const { container } = renderApp();
    await screen.findByText('Student One');
    fireEvent.click(screen.getByRole('button', { name: 'Bài kiểm tra' }));
    expect(await screen.findByText('Kiểm tra Toàn màn hình')).toBeTruthy();

    // Clicking start automatically enters fullscreen.
    fireEvent.click(screen.getByRole('button', { name: 'Bắt đầu kiểm tra' }));
    expect(await screen.findByText('Đang bật chế độ tập trung')).toBeTruthy();
    expect(requestFullscreen).toHaveBeenCalledTimes(1);
    expect(container.querySelector('.quiz-content-blurred')).toBeNull();

    // Exiting fullscreen blurs and locks quiz inputs/submit.
    fsElement = null;
    fireEvent(document, new Event('fullscreenchange'));
    expect(await screen.findByText('Cần bật toàn màn hình để tiếp tục làm bài')).toBeTruthy();
    expect(container.querySelector('.quiz-content-blurred')).toBeTruthy();
    expect((screen.getByLabelText('A. 4') as HTMLInputElement).disabled).toBe(true);
    expect((screen.getByRole('button', { name: 'Nộp bài kiểm tra', hidden: true }) as HTMLButtonElement).disabled).toBe(true);

    // Re-entering fullscreen unblurs and unlocks quiz.
    fireEvent.click(screen.getByRole('button', { name: 'Bật lại toàn màn hình' }));
    await waitFor(() => expect(container.querySelector('.quiz-content-blurred')).toBeNull());
    expect((screen.getByLabelText('A. 4') as HTMLInputElement).disabled).toBe(false);
  });

  it('shows floating chatbot for Student & Guardian, hides during active Student quiz, and skips /ai/documents for Guardian', async () => {
    // Ensure fullscreen is not active from previous tests.
    Object.defineProperty(HTMLElement.prototype, 'requestFullscreen', {
      value: undefined,
      configurable: true,
      writable: true,
    });
    Object.defineProperty(document, 'fullscreenElement', {
      get: () => null,
      configurable: true,
    });

    mocks.api.mockImplementation(async (path: string, _token: string, options?: RequestInit) => {
      if (path === '/auth/me') return student;
      if (path === '/study-sessions/active') return null;
      if (path === '/study-sessions/history') return [];
      if (path === '/dashboard/student') return { metrics: {}, schedules: [], tasks: [] };
      if (path === '/ai/conversations') return [];
      if (path === '/ai/documents') return [];
      if (path === '/quizzes') {
        return [{
          id: 'quiz-float-1',
          title: 'Kiểm tra Ẩn Chatbot',
          difficulty: 'MEDIUM',
          passing_score: 70,
          question_count: 1,
          is_active: true,
          completion_status: 'NOT_STARTED',
        }];
      }
      if (path === '/quizzes/quiz-float-1') {
        return {
          id: 'quiz-float-1',
          title: 'Kiểm tra Ẩn Chatbot',
          passing_score: 70,
          questions: [{
            id: 'q-fl-1',
            question_text: '1 + 1 = ?',
            question_type: 'MULTIPLE_CHOICE',
            options: [{ id: 'opt-2', option_label: 'A', option_text: '2' }],
          }],
        };
      }
      if (path === '/quizzes/quiz-float-1/attempts' && options?.method === 'POST') {
        return { id: 'attempt-fl-1', status: 'IN_PROGRESS' };
      }
      return [];
    });

    const { container } = renderApp();
    await screen.findByText('Student One');

    // Floating chatbot launcher is visible on dashboard and opens compact panel.
    const launcher = screen.getByRole('button', { name: 'Mở trợ lý AI nổi' });
    fireEvent.click(launcher);
    expect(await screen.findByRole('dialog', { name: 'Trợ lý học tập AI nhanh' })).toBeTruthy();

    // Navigating to Quizzes & starting an active quiz hides the floating chatbot.
    fireEvent.click(screen.getByRole('button', { name: 'Bài kiểm tra' }));
    expect(await screen.findByText('Kiểm tra Ẩn Chatbot')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Bắt đầu kiểm tra' }));
    expect(await screen.findByText('Đang bật chế độ tập trung')).toBeTruthy();
    await waitFor(() => expect(container.querySelector('.floating-chat-root')).toBeNull());

    // Exiting the quiz restores the floating chatbot launcher (collapsed).
    fireEvent.click(screen.getByRole('button', { name: 'Quay lại bài kiểm tra' }));
    expect(await screen.findByRole('button', { name: 'Mở trợ lý AI nổi' })).toBeTruthy();
    expect(screen.queryByRole('dialog', { name: 'Trợ lý học tập AI nhanh' })).toBeNull();

    cleanup();
    vi.clearAllMocks();

    // Guardian also has the floating chatbot and never calls Student-only /ai/documents.
    mocks.api.mockImplementation(async (path: string) => {
      if (path === '/auth/me') return guardian;
      if (path === '/study-sessions/active') return null;
      if (path === '/study-sessions/history') return [];
      if (path === '/dashboard/guardian') return { metrics: {}, schedules: [], tasks: [] };
      if (path === '/ai/conversations') return [];
      return [];
    });

    renderApp();
    await screen.findByText('Guardian One');
    fireEvent.click(screen.getByRole('button', { name: 'Mở trợ lý AI nổi' }));
    expect(await screen.findByRole('dialog', { name: 'Trợ lý học tập AI nhanh' })).toBeTruthy();
    expect(mocks.api).not.toHaveBeenCalledWith('/ai/documents', expect.anything());
  });
});
