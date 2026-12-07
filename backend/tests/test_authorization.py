import uuid
import hashlib
from pathlib import Path
from types import SimpleNamespace
from datetime import datetime, timedelta

import pytest
from fastapi.testclient import TestClient
from starlette.websockets import WebSocketDisconnect
from sqlalchemy import (
    Boolean, Column, Date, DateTime, ForeignKey, Integer, JSON, MetaData, Numeric,
    String, Table, Text, create_engine, select, insert, update, func
)

from app import main as api
from app.core.config import Settings


def define_test_schema(metadata):
    users = Table('users', metadata,
        Column('id', String(36), primary_key=True), Column('username', String(100), unique=True),
        Column('email', String(255), unique=True), Column('password_hash', String(255)),
        Column('full_name', String(150)), Column('role', String(20)),
        Column('is_active', Boolean, nullable=False, default=True))
    user_sessions = Table('user_sessions', metadata,
        Column('id', String(36), primary_key=True), Column('user_id', String(36)),
        Column('token_hash', String(255), unique=True), Column('ip_address', String(45)),
        Column('user_agent', String(500)), Column('expires_at', DateTime),
        Column('revoked_at', DateTime), Column('created_at', DateTime))
    audit_logs = Table('audit_logs', metadata,
        Column('id', String(36), primary_key=True), Column('user_id', String(36)),
        Column('action', String(100)), Column('entity_type', String(100)), Column('entity_id', String(36)),
        Column('old_values', JSON), Column('new_values', JSON), Column('ip_address', String(45)),
        Column('user_agent', String(500)), Column('created_at', DateTime))
    links = Table('guardian_student_links', metadata,
        Column('id', String(36), primary_key=True), Column('guardian_id', String(36)),
        Column('student_id', String(36)), Column('is_active', Boolean))
    subjects = Table('subjects', metadata,
        Column('id', String(36), primary_key=True), Column('student_id', String(36)),
        Column('name', String(150)), Column('description', Text), Column('color', String(20)),
        Column('icon', String(100)), Column('is_active', Boolean),
        Column('created_at', DateTime), Column('updated_at', DateTime))
    Table('topics', metadata,
        Column('id', String(36), primary_key=True), Column('subject_id', String(36)),
        Column('parent_topic_id', String(36)), Column('name', String(200)),
        Column('description', Text), Column('difficulty', String(20)), Column('created_at', DateTime))
    schedules = Table('study_schedules', metadata,
        Column('id', String(36), primary_key=True), Column('student_id', String(36)),
        Column('subject_id', String(36)), Column('created_by', String(36)),
        Column('title', String(200)), Column('study_type', String(30)), Column('description', Text),
        Column('location', String(255)), Column('start_at', DateTime), Column('end_at', DateTime),
        Column('recurrence_rule', JSON), Column('reminder_minutes', Integer), Column('is_active', Boolean),
        Column('created_at', DateTime), Column('updated_at', DateTime))
    tasks = Table('learning_tasks', metadata,
        Column('id', String(36), primary_key=True), Column('student_id', String(36)),
        Column('subject_id', String(36)), Column('schedule_id', String(36)),
        Column('created_by', String(36)), Column('title', String(255)), Column('description', Text),
        Column('priority', String(20)), Column('status', String(30)), Column('due_at', DateTime),
        Column('completed_at', DateTime), Column('estimated_minutes', Integer), Column('is_active', Boolean),
        Column('created_at', DateTime), Column('updated_at', DateTime))
    quizzes = Table('quizzes', metadata,
        Column('id', String(36), primary_key=True), Column('task_id', String(36)),
        Column('subject_id', String(36)), Column('created_by', String(36)), Column('title', String(255)),
        Column('description', Text), Column('difficulty', String(30)), Column('question_count', Integer),
        Column('passing_score', Numeric(5, 2)), Column('time_limit_seconds', Integer),
        Column('max_attempts', Integer), Column('is_mandatory', Boolean), Column('is_active', Boolean),
        Column('created_at', DateTime), Column('updated_at', DateTime))
    questions = Table('questions', metadata,
        Column('id', String(36), primary_key=True), Column('quiz_id', String(36)),
        Column('topic_id', String(36)), Column('question_text', Text), Column('question_type', String(30)),
        Column('difficulty', String(20)), Column('explanation', Text), Column('correct_answer', JSON),
        Column('points', Numeric(7, 2)), Column('sort_order', Integer), Column('created_at', DateTime))
    options = Table('question_options', metadata,
        Column('id', String(36), primary_key=True), Column('question_id', String(36)),
        Column('option_text', Text), Column('option_label', String(10)), Column('is_correct', Boolean),
        Column('sort_order', Integer))
    attempts = Table('quiz_attempts', metadata,
        Column('id', String(36), primary_key=True), Column('quiz_id', String(36)),
        Column('student_id', String(36)), Column('attempt_number', Integer), Column('score', Numeric(7, 2)),
        Column('correct_count', Integer), Column('total_count', Integer), Column('status', String(30)),
        Column('started_at', DateTime), Column('completed_at', DateTime))
    answers = Table('quiz_answers', metadata,
        Column('id', String(36), primary_key=True), Column('attempt_id', String(36)),
        Column('question_id', String(36)), Column('selected_option_id', String(36)),
        Column('answer_text', Text), Column('answer_data', JSON), Column('is_correct', Boolean),
        Column('awarded_points', Numeric(7, 2)), Column('answered_at', DateTime))
    sessions = Table('study_sessions', metadata,
        Column('id', String(36), primary_key=True), Column('student_id', String(36)),
        Column('schedule_id', String(36)), Column('device_id', String(36)), Column('started_at', DateTime),
        Column('ended_at', DateTime), Column('total_duration_seconds', Integer),
        Column('valid_duration_seconds', Integer), Column('break_duration_seconds', Integer),
        Column('status', String(30)), Column('session_type', String(30)), Column('notes', Text),
        Column('created_at', DateTime), Column('updated_at', DateTime))
    learning_notes = Table('learning_notes', metadata,
        Column('id', String(36), primary_key=True), Column('student_id', String(36)),
        Column('subject_id', String(36)), Column('topic_id', String(36)), Column('schedule_id', String(36)),
        Column('title', String(255)), Column('content', Text), Column('analysis_status', String(30)),
        Column('submitted_at', DateTime), Column('created_at', DateTime), Column('updated_at', DateTime))
    notifications = Table('notifications', metadata,
        Column('id', String(36), primary_key=True), Column('user_id', String(36)),
        Column('title', String(255)), Column('message', Text), Column('notification_type', String(50)),
        Column('priority', String(20)), Column('related_entity_type', String(50)),
        Column('related_entity_id', String(36)), Column('is_read', Boolean),
        Column('read_at', DateTime), Column('created_at', DateTime))
    ai_analyses = Table('ai_analyses', metadata,
        Column('id', String(36), primary_key=True), Column('note_id', String(36)),
        Column('summary', Text), Column('key_concepts', JSON), Column('missing_topics', JSON),
        Column('weak_topics', JSON), Column('recommendations', JSON), Column('formulas', JSON),
        Column('model_name', String(150)), Column('provider_name', String(100)),
        Column('status', String(30)), Column('created_at', DateTime))
    conversations = Table('ai_conversations', metadata,
        Column('id', String(36), primary_key=True), Column('user_id', String(36)), Column('title', String(120)),
        Column('created_at', DateTime), Column('updated_at', DateTime))
    chat_messages = Table('ai_chat_messages', metadata,
        Column('id', String(36), primary_key=True), Column('conversation_id', String(36)), Column('user_id', String(36)),
        Column('role', String(20)), Column('content', Text), Column('created_at', DateTime))
    ai_pdf_documents = Table('ai_pdf_documents', metadata,
        Column('id', String(36), primary_key=True), Column('user_id', String(36)), Column('file_name', String(255)),
        Column('storage_key', String(80), unique=True), Column('mime_type', String(100)), Column('file_size_bytes', Integer),
        Column('status', String(20)), Column('page_count', Integer), Column('extracted_char_count', Integer),
        Column('failure_code', String(80)), Column('created_at', DateTime), Column('updated_at', DateTime))
    ai_pdf_chunks = Table('ai_pdf_chunks', metadata,
        Column('id', String(36), primary_key=True), Column('document_id', String(36)), Column('user_id', String(36)),
        Column('page_number', Integer), Column('chunk_index', Integer), Column('content', Text), Column('created_at', DateTime))
    ai_pdf_conversation_documents = Table('ai_pdf_conversation_documents', metadata,
        Column('id', String(36), primary_key=True), Column('conversation_id', String(36)), Column('document_id', String(36)),
        Column('user_id', String(36)), Column('created_at', DateTime))
    ai_pdf_message_sources = Table('ai_pdf_message_sources', metadata,
        Column('id', String(36), primary_key=True), Column('message_id', String(36)), Column('document_id', String(36)),
        Column('user_id', String(36)), Column('file_name', String(255)), Column('page_number', Integer),
        Column('excerpt', Text), Column('created_at', DateTime))
    submissions = Table('assignment_submissions', metadata,
        Column('id', String(36), primary_key=True), Column('task_id', String(36)), Column('student_id', String(36)),
        Column('revision_number', Integer), Column('content', Text), Column('status', String(30)),
        Column('submitted_at', DateTime), Column('reviewed_by', String(36)), Column('feedback', Text),
        Column('score', Numeric(7,2)), Column('reviewed_at', DateTime), Column('created_at', DateTime), Column('updated_at', DateTime))
    devices = Table('devices', metadata,
        Column('id', String(36), primary_key=True), Column('owner_user_id', String(36)),
        Column('device_name', String(150)), Column('device_identifier', String(255), unique=True),
        Column('operating_system', String(100)), Column('os_version', String(100)),
        Column('agent_version', String(50)), Column('agent_status', String(30)),
        Column('last_heartbeat_at', DateTime), Column('is_active', Boolean),
        Column('registered_at', DateTime), Column('updated_at', DateTime))
    monitoring_events = Table('monitoring_events', metadata,
        Column('id', String(36), primary_key=True), Column('student_id', String(36)),
        Column('device_id', String(36)), Column('session_id', String(36)),
        Column('event_type', String(100)), Column('severity', String(20)),
        Column('description', Text), Column('metadata', JSON), Column('occurred_at', DateTime))
    learning_materials = Table('learning_materials', metadata,
        Column('id', String(36), primary_key=True), Column('subject_id', String(36)),
        Column('topic_id', String(36)), Column('uploaded_by', String(36)),
        Column('title', String(255)), Column('description', Text), Column('file_name', String(255)),
        Column('file_path', String(1000)), Column('mime_type', String(150)), Column('file_size_bytes', Integer),
        Column('material_type', String(50)), Column('extracted_text', Text),
        Column('processing_status', String(30)), Column('created_at', DateTime))
    daily_reports = Table('daily_reports', metadata,
        Column('id', String(36), primary_key=True), Column('student_id', String(36)),
        Column('report_date', Date), Column('total_study_seconds', Integer),
        Column('valid_study_seconds', Integer), Column('break_seconds', Integer),
        Column('completed_tasks', Integer), Column('total_tasks', Integer),
        Column('average_quiz_score', Numeric(5, 2)), Column('report_data', JSON),
        Column('generated_at', DateTime))
    return {'users': users, 'user_sessions': user_sessions, 'audit_logs': audit_logs, 'guardian_student_links': links, 'subjects': subjects,
            'topics': metadata.tables['topics'], 'study_schedules': schedules,
            'learning_tasks': tasks, 'quizzes': quizzes, 'questions': questions,
            'question_options': options, 'quiz_attempts': attempts,
            'quiz_answers': answers, 'study_sessions': sessions,
            'learning_notes': learning_notes, 'notifications': notifications,
            'ai_analyses': ai_analyses, 'ai_conversations': conversations, 'ai_chat_messages': chat_messages,
            'ai_pdf_documents': ai_pdf_documents, 'ai_pdf_chunks': ai_pdf_chunks, 'ai_pdf_message_sources': ai_pdf_message_sources,
            'ai_pdf_conversation_documents': ai_pdf_conversation_documents,
            'assignment_submissions': submissions, 'devices': devices,
            'monitoring_events': monitoring_events, 'learning_materials': learning_materials,
            'daily_reports': daily_reports}


@pytest.fixture

def isolated_client(monkeypatch, tmp_path):
    api._login_failures.clear()
    api._login_blocks.clear()
    api._registration_attempts.clear()
    api._SESSION_PAUSED_AT.clear()
    engine = create_engine(f"sqlite:///{tmp_path / 'guardian-test.sqlite3'}")
    metadata = MetaData()
    tables = define_test_schema(metadata)
    metadata.create_all(engine)
    ids = {
        'guardian': 'guardian-1', 'other_guardian': 'guardian-2',
        'student': 'student-1', 'other_student': 'student-2',
        'subject': 'subject-1', 'other_subject': 'subject-2', 'topic': 'topic-1', 'other_topic': 'topic-2',
        'schedule': 'schedule-1', 'other_schedule': 'schedule-2',
        'task': 'task-2', 'quiz': 'quiz-2', 'question': 'question-2',
        'correct_option': 'option-correct', 'wrong_option': 'option-wrong',
    }
    with engine.begin() as conn:
        conn.execute(insert(tables['users']), [
            {'id': ids['guardian'], 'username': 'guardian', 'email': 'g@example.test',
             'password_hash': 'unused', 'full_name': 'Guardian', 'role': 'GUARDIAN', 'is_active': True},
            {'id': ids['other_guardian'], 'username': 'other-guardian', 'email': 'g2@example.test',
             'password_hash': 'unused', 'full_name': 'Other Guardian', 'role': 'GUARDIAN', 'is_active': True},
            {'id': ids['student'], 'username': 'student', 'email': 's@example.test',
             'password_hash': 'unused', 'full_name': 'Student', 'role': 'STUDENT', 'is_active': True},
            {'id': ids['other_student'], 'username': 'other-student', 'email': 's2@example.test',
             'password_hash': 'unused', 'full_name': 'Other Student', 'role': 'STUDENT', 'is_active': True},
        ])
        conn.execute(insert(tables['guardian_student_links']), [
            {'id': 'link-1', 'guardian_id': ids['guardian'], 'student_id': ids['student'], 'is_active': True},
            {'id': 'link-2', 'guardian_id': ids['other_guardian'], 'student_id': ids['other_student'], 'is_active': True},
        ])
        conn.execute(insert(tables['subjects']), [
            {'id': ids['subject'], 'student_id': ids['student'], 'name': 'Math', 'is_active': True},
            {'id': ids['other_subject'], 'student_id': ids['other_student'], 'name': 'Science', 'is_active': True},
        ])
        conn.execute(insert(tables['topics']), [
            {'id': ids['topic'], 'subject_id': ids['subject'], 'name': 'Algebra'},
            {'id': ids['other_topic'], 'subject_id': ids['other_subject'], 'name': 'Chemistry'},
        ])
        conn.execute(insert(tables['study_schedules']), [
            {'id': ids['schedule'], 'student_id': ids['student'], 'created_by': ids['guardian'],
             'title': 'Study', 'study_type': 'SELF_STUDY', 'start_at': datetime(2026, 11, 20, 9),
             'end_at': datetime(2026, 11, 20, 10), 'is_active': True},
            {'id': ids['other_schedule'], 'student_id': ids['other_student'], 'created_by': ids['other_guardian'],
             'title': 'Other study', 'study_type': 'SELF_STUDY', 'start_at': datetime(2026, 11, 20, 9),
             'end_at': datetime(2026, 11, 20, 10), 'is_active': True},
        ])
        conn.execute(insert(tables['learning_tasks']).values(
            id=ids['task'], student_id=ids['other_student'], created_by=ids['other_guardian'],
            title='Other family task', priority='MEDIUM', status='TODO', created_at=datetime.utcnow(),
            updated_at=datetime.utcnow()))
        conn.execute(insert(tables['quizzes']).values(
            id=ids['quiz'], task_id=ids['task'], created_by=ids['other_guardian'], title='Other quiz',
            question_count=1, passing_score=70, max_attempts=2, is_mandatory=True, is_active=True,
            created_at=datetime.utcnow()))
        conn.execute(insert(tables['questions']).values(
            id=ids['question'], quiz_id=ids['quiz'], question_text='Two plus two?',
            question_type='MULTIPLE_CHOICE', points=1, sort_order=0, created_at=datetime.utcnow()))
        conn.execute(insert(tables['question_options']), [
            {'id': ids['correct_option'], 'question_id': ids['question'], 'option_text': '4',
             'option_label': 'A', 'is_correct': True, 'sort_order': 0},
            {'id': ids['wrong_option'], 'question_id': ids['question'], 'option_text': '5',
             'option_label': 'B', 'is_correct': False, 'sort_order': 1},
        ])

    monkeypatch.setattr(api, 'engine', engine)
    monkeypatch.setattr(api, 'metadata', metadata)
    monkeypatch.setattr(api, 'reflect_schema', lambda: sorted(metadata.tables))
    client = TestClient(api.app)
    yield client, ids, engine, tables
    client.close()
    engine.dispose()


def test_guardian_registration_creates_hashed_account_and_can_sign_in(isolated_client):
    client, _, engine, tables = isolated_client
    response = client.post('/api/v1/auth/register', json={
        'username': 'New.Guardian', 'email': '  NEW@example.test ',
        'full_name': '  New   Guardian  ', 'password': 'A secure passphrase 2026',
        'role': 'STUDENT',
    })
    assert response.status_code == 201
    assert response.json()['role'] == 'GUARDIAN'
    with engine.connect() as conn:
        user = conn.execute(select(tables['users']).where(
            tables['users'].c.username == 'new.guardian')).mappings().one()
        assert user['email'] == 'new@example.test'
        assert user['full_name'] == 'New Guardian'
        assert user['role'] == 'GUARDIAN'
        assert user['password_hash'].startswith('$argon2id$')
        assert conn.execute(select(func.count()).select_from(tables['user_sessions'])).scalar_one() == 0
    login = client.post('/api/v1/auth/login', json={
        'username': 'new.guardian', 'password': 'A secure passphrase 2026'})
    assert login.status_code == 200
    assert login.json()['user']['role'] == 'GUARDIAN'

    normalized = client.post('/api/v1/auth/login', json={
        'username': '  NEW.GUARDIAN  ',
        'password': 'A secure passphrase 2026',
    })
    assert normalized.status_code == 200


def test_guardian_can_create_and_link_student_account(isolated_client):
    client, ids, engine, tables = isolated_client
    headers = bearer(ids['guardian'], 'GUARDIAN', engine, tables)
    response = client.post('/api/v1/auth/students', headers=headers, json={
        'username': 'student-account',
        'email': 'student-account@example.test',
        'full_name': 'Student Account',
        'password': 'A secure student passphrase',
    })
    assert response.status_code == 201
    body = response.json()
    assert body['role'] == 'STUDENT'
    student_id = body['student']['id']

    login = client.post('/api/v1/auth/login', json={
        'username': 'student-account',
        'password': 'A secure student passphrase',
    })
    assert login.status_code == 200
    assert login.json()['user']['role'] == 'STUDENT'
    assert login.json()['access_token']

    with engine.connect() as conn:
        link = conn.execute(select(tables['guardian_student_links']).where(
            tables['guardian_student_links'].c.student_id == student_id)).mappings().one()
        assert link['guardian_id'] == ids['guardian']
        assert link['is_active'] is True


def test_student_cannot_create_another_student_account(isolated_client):
    client, ids, engine, tables = isolated_client
    response = client.post('/api/v1/auth/students',
                           headers=bearer(ids['student'], 'STUDENT', engine, tables),
                           json={
                               'username': 'other-student',
                               'email': 'other-student@example.test',
                               'full_name': 'Other Student',
                               'password': 'A secure student passphrase',
                           })
    assert response.status_code == 403


def test_guardian_registration_rejects_duplicate_identity_and_weak_password(isolated_client):
    client, _, engine, tables = isolated_client
    duplicate = client.post('/api/v1/auth/register', json={
        'username': 'guardian', 'email': 'another@example.test',
        'full_name': 'Duplicate', 'password': 'A secure passphrase 2026'})
    assert duplicate.status_code == 409
    weak = client.post('/api/v1/auth/register', json={
        'username': 'new.guardian', 'email': 'new@example.test',
        'full_name': 'New Guardian', 'password': 'short'})
    assert weak.status_code == 422
    assert 'short' not in weak.text
    with engine.connect() as conn:
        assert conn.execute(select(func.count()).select_from(tables['users'])).scalar_one() == 4


def test_forwarded_cloudflare_client_ip_is_used_only_for_loopback_proxy():
    proxied = SimpleNamespace(client=SimpleNamespace(host='127.0.0.1'),
        headers={'cf-connecting-ip': '203.0.113.7'})
    direct = SimpleNamespace(client=SimpleNamespace(host='192.0.2.8'),
        headers={'cf-connecting-ip': '203.0.113.9'})
    assert api.request_ip(proxied) == '203.0.113.7'
    assert api.request_ip(direct) == '192.0.2.8'


def test_unified_error_contract_for_authentication_validation_and_not_found(isolated_client):
    client, _, _, _ = isolated_client

    login = client.post('/api/v1/auth/login', json={
        'username': 'missing-user',
        'password': 'Wrong password',
    }, headers={'Accept-Language': 'vi'})
    assert login.status_code == 401
    login_body = login.json()
    assert login_body['success'] is False
    assert login_body['error']['code'] == 'AUTH_INVALID_CREDENTIALS'
    assert login_body['error']['request_id']
    assert login.headers['X-Request-ID'] == login_body['error']['request_id']
    assert 'Wrong password' not in login.text

    validation = client.post('/api/v1/auth/login', json={}, headers={'Accept-Language': 'en'})
    assert validation.status_code == 422
    validation_body = validation.json()
    assert validation_body['success'] is False
    assert validation_body['error']['code'] == 'VALIDATION_REQUIRED'
    assert all(set(detail) == {'field', 'code'} for detail in validation_body['error']['details'])

    unauthorized = client.get('/api/v1/auth/me', headers={'Accept-Language': 'en'})
    assert unauthorized.status_code == 401
    assert unauthorized.json()['error']['code'] == 'AUTH_UNAUTHORIZED'


def test_guardian_without_linked_student_gets_empty_dashboard(isolated_client):
    client, _, engine, tables = isolated_client
    user_id = 'guardian-no-link'
    with engine.begin() as conn:
        conn.execute(insert(tables['users']).values(
            id=user_id, username='guardian-no-link', email='no-link@example.test',
            password_hash='unused', full_name='Unlinked Guardian',
            role='GUARDIAN', is_active=True))
    response = client.get('/api/v1/dashboard/guardian', headers=bearer(user_id, 'GUARDIAN', engine, tables))
    assert response.status_code == 200
    body = response.json()
    assert body['student_id'] is None
    assert body['tasks'] == []
    assert body['schedules'] == []
    assert body['metrics'] is None
    assert body['state'] == 'unverified'


def test_dashboard_rejects_role_mismatch_and_admin_workspace(isolated_client):
    client, ids, engine, tables = isolated_client
    mismatch = client.get('/api/v1/dashboard/student',
                          headers=bearer(ids['guardian'], 'GUARDIAN', engine, tables))
    assert mismatch.status_code == 403

    admin_id = 'admin-1'
    with engine.begin() as conn:
        conn.execute(insert(tables['users']).values(
            id=admin_id, username='admin', email='admin@example.test',
            password_hash='unused', full_name='Admin',
            role='ADMIN', is_active=True))
    admin = client.get('/api/v1/dashboard/admin',
                       headers=bearer(admin_id, 'ADMIN', engine, tables))
    assert admin.status_code == 403


def test_http_errors_use_localized_stable_envelope_and_request_id(isolated_client):
    client, _, _, _ = isolated_client
    response = client.get('/not-a-real-route', headers={'Accept-Language': 'en-US'})
    body = response.json()
    assert response.status_code == 404
    assert body['success'] is False
    assert body['error']['code'] == 'RESOURCE_NOT_FOUND'
    assert body['error']['message'] == 'The requested item was not found.'
    assert body['error']['request_id'] == response.headers['X-Request-ID']
    assert body['detail'] == body['error']['message']


def test_validation_errors_do_not_echo_submitted_secrets(isolated_client):
    client, _, _, _ = isolated_client
    response = client.post('/api/v1/auth/login', json={'username': 'student', 'password': None})
    body = response.json()
    assert response.status_code == 422
    assert body['success'] is False
    assert body['error']['code'] == 'VALIDATION_INVALID_FORMAT'
    assert body['error']['request_id'] == response.headers['X-Request-ID']
    assert 'input' not in str(body).lower()


def test_unexpected_errors_are_sanitized_and_correlatable(isolated_client):
    client, _, _, _ = isolated_client
    async def fail_for_test():
        raise RuntimeError('private secret path')
    api.app.add_api_route('/__test/unexpected-error', fail_for_test, methods=['GET'])
    try:
        safe_client = TestClient(api.app, raise_server_exceptions=False)
        response = safe_client.get('/__test/unexpected-error')
        safe_client.close()
    finally:
        api.app.router.routes[:] = [route for route in api.app.router.routes if getattr(route, 'path', None) != '/__test/unexpected-error']
    body = response.json()
    assert response.status_code == 500
    assert body['error']['code'] == 'INTERNAL_SERVER_ERROR'
    assert body['error']['request_id'] == response.headers['X-Request-ID']
    assert 'private secret path' not in response.text
    assert 'traceback' not in response.text.lower()


def bearer(user_id, role, engine, tables):
    sid = str(uuid.uuid4())
    with engine.begin() as conn:
        conn.execute(insert(tables['user_sessions']).values(
            id=sid, user_id=user_id, token_hash=hashlib.sha256(uuid.uuid4().hex.encode()).hexdigest(),
            expires_at=datetime.utcnow() + timedelta(days=1), revoked_at=None, created_at=datetime.utcnow()))
    return {'Authorization': f'Bearer {api.token({"id": user_id, "role": role}, sid)}'}


def test_schedule_view_reads_day_week_and_month(isolated_client):
    client, ids, engine, tables = isolated_client
    headers=bearer(ids['guardian'],'GUARDIAN',engine,tables)
    with engine.begin() as conn:
        conn.execute(insert(tables['study_schedules']).values(
            id='view-schedule',student_id=ids['student'],created_by=ids['guardian'],
            title='Viewed schedule',study_type='STUDY',
            start_at=datetime(2026,11,20,7),end_at=datetime(2026,11,20,9),is_active=True,
            created_at=datetime.utcnow(),updated_at=datetime.utcnow()))
    day=client.get('/api/v1/schedules/view',headers=headers,params={
        'date':'2026-11-20','view':'day','student_id':ids['student']})
    assert day.status_code==200
    assert day.json()['count']>=1
    assert any(row['id']=='view-schedule' for row in day.json()['rows'])
    week=client.get('/api/v1/schedules/view',headers=headers,params={
        'date':'2026-11-20','view':'week','student_id':ids['student']})
    assert week.status_code==200
    assert week.json()['count']>=1


def test_guardian_natural_timetable_preview_and_import(isolated_client):
    client, ids, engine, tables = isolated_client
    headers=bearer(ids['guardian'],'GUARDIAN',engine,tables)
    preview=client.post('/api/v1/timetable/parse-text',headers=headers,json={
        'student_id':ids['student'],
        'text':'Thứ 2 học Toán từ 7h đến 9h tại phòng A101.\nThứ 5 học Cơ sở dữ liệu từ 13h30 đến 15h30.'})
    assert preview.status_code==200
    body=preview.json()
    assert len(body['rows'])==2
    assert body['rows'][0]['title']=='Toán'

    result=client.post('/api/v1/timetable/import',headers=headers,json={
        'student_id':ids['student'],'rows':body['rows']})
    assert result.status_code==200
    assert result.json()['created']==2

    repeated=client.post('/api/v1/timetable/import',headers=headers,json={
        'student_id':ids['student'],'rows':body['rows']})
    assert repeated.status_code==200
    assert repeated.json()['created']==0
    assert repeated.json()['skipped']==2


def test_guardian_pair_and_agent_batch_heartbeat(isolated_client):
    client, ids, engine, tables = isolated_client
    guardian_headers=bearer(ids['guardian'],'GUARDIAN',engine,tables)
    paired=client.post('/api/v1/devices/pair',headers=guardian_headers,json={
        'device_name':'Study PC','device_identifier':'device-test-1',
        'operating_system':'Windows','os_version':'11','student_id':ids['student']})
    assert paired.status_code==200
    body=paired.json()
    assert body['device']['owner_user_id']==ids['student']
    assert body['device_token']

    batch=client.post('/api/v1/agent/events/batch',
                      headers={'Authorization':'Bearer '+body['device_token']},
                      json={'events':[{
                          'event_id':'event-1','event_type':'HEARTBEAT',
                          'occurred_at':'2026-11-20T03:30:00Z',
                          'agent_version':'0.1.0','payload':{'os':'Windows','mode':'visible_user_process'}
                      }]})
    assert batch.status_code==200
    assert batch.json()['accepted']==1

    with engine.connect() as conn:
        device=conn.execute(select(tables['devices']).where(tables['devices'].c.id==body['device']['id'])).mappings().one()
        assert device['agent_status']=='CONNECTED'
        event=conn.execute(select(tables['monitoring_events']).where(
            tables['monitoring_events'].c.device_id==body['device']['id'])).mappings().one()
        assert event['student_id']==ids['student']
        assert event['event_type']=='HEARTBEAT'

    with engine.begin() as conn:
        conn.execute(update(tables['devices']).where(tables['devices'].c.id==body['device']['id']).values(is_active=0))
    revoked=client.post('/api/v1/agent/events/batch',
                        headers={'Authorization':'Bearer '+body['device_token']},
                        json={'events':[]})
    assert revoked.status_code==401


def test_student_can_only_start_and_complete_owned_task(isolated_client):
    client, ids, engine, tables = isolated_client
    headers = bearer(ids['student'], 'STUDENT', engine, tables)

    task_id = 'student-task'
    with engine.begin() as conn:
        conn.execute(insert(tables['learning_tasks']).values(
            id=task_id, student_id=ids['student'], created_by=ids['guardian'],
            title='Owned task', priority='HIGH', status='TODO',
            created_at=datetime.utcnow(), updated_at=datetime.utcnow()))

    detail = client.get(f'/api/v1/assignments/{task_id}', headers=headers)
    assert detail.status_code == 200

    started = client.patch(f'/api/v1/assignments/{task_id}/status',
                           headers=headers, json={'status': 'IN_PROGRESS'})
    assert started.status_code == 200
    assert started.json()['status'] == 'IN_PROGRESS'

    completed = client.patch(f'/api/v1/assignments/{task_id}/status',
                             headers=headers, json={'status': 'COMPLETED'})
    assert completed.status_code == 200
    assert completed.json()['status'] == 'COMPLETED'
    assert completed.json()['completed_at']
    with engine.connect() as conn:
        notification = conn.execute(select(tables['notifications']).where(
            tables['notifications'].c.user_id == ids['guardian'],
            tables['notifications'].c.notification_type == 'TASK_COMPLETED')).mappings().first()
        assert notification is not None

    foreign = client.patch('/api/v1/assignments/task-2/status',
                           headers=headers, json={'status': 'IN_PROGRESS'})
    assert foreign.status_code == 404


def test_guardian_creates_assignment_and_student_lists_only_owned_assignments(isolated_client):
    client, ids, engine, tables = isolated_client
    guardian = bearer(ids['guardian'], 'GUARDIAN', engine, tables)
    response = client.post('/api/v1/assignments', headers=guardian, json={'data': {
        'student_id': ids['student'], 'subject_id': ids['subject'], 'title': 'Read chapter',
        'due_at': '2026-12-01T10:00:00Z'
    }})
    assert response.status_code == 200
    task_id = response.json()['id']
    student = bearer(ids['student'], 'STUDENT', engine, tables)
    assert any(row['id'] == task_id for row in client.get('/api/v1/assignments', headers=student).json())
    foreign = bearer(ids['other_student'], 'STUDENT', engine, tables)
    assert client.get(f'/api/v1/assignments/{task_id}', headers=foreign).status_code == 404


def test_guardian_can_edit_and_archive_assignment(isolated_client):
    client, ids, engine, tables = isolated_client
    with engine.begin() as conn:
        conn.execute(insert(tables['learning_tasks']).values(
            id='guardian-edit-task', student_id=ids['student'], created_by=ids['guardian'], is_active=True,
            title='Old title', priority='MEDIUM', status='TODO', created_at=datetime.utcnow(), updated_at=datetime.utcnow()))
    headers = bearer(ids['guardian'], 'GUARDIAN', engine, tables)
    changed = client.patch('/api/v1/assignments/guardian-edit-task', headers=headers,
                           json={'data': {'title': 'New title'}})
    assert changed.status_code == 200 and changed.json()['title'] == 'New title'
    assert client.delete('/api/v1/assignments/guardian-edit-task', headers=headers).status_code == 200
    assert client.get('/api/v1/assignments/guardian-edit-task', headers=headers).status_code == 404


def test_student_active_session_is_scoped_and_not_cross_user(isolated_client):
    client, ids, engine, tables = isolated_client
    with engine.begin() as conn:
        conn.execute(insert(tables['study_sessions']).values(
            id='active-owned-session', student_id=ids['student'], schedule_id=None,
            started_at=datetime.utcnow(), total_duration_seconds=0,
            valid_duration_seconds=0, break_duration_seconds=0,
            status='ACTIVE', session_type='STUDY', created_at=datetime.utcnow()))
    headers = bearer(ids['student'], 'STUDENT', engine, tables)
    active = client.get('/api/v1/study-sessions/active', headers=headers)
    assert active.status_code == 200
    assert active.json()['id'] == 'active-owned-session'

    other_headers = bearer(ids['other_student'], 'STUDENT', engine, tables)
    other = client.get('/api/v1/study-sessions/active', headers=other_headers)
    assert other.status_code == 200
    assert other.json() is None


def test_student_cannot_read_or_start_unassigned_quiz(isolated_client):
    client, ids, engine, tables = isolated_client
    headers = bearer(ids['student'], 'STUDENT', engine, tables)
    assert client.get(f"/api/v1/quizzes/{ids['quiz']}", headers=headers).status_code == 404
    assert client.post(f"/api/v1/quizzes/{ids['quiz']}/attempts", headers=headers).status_code == 404


def test_guardian_cannot_read_quiz_for_unlinked_student(isolated_client):
    client, ids, engine, tables = isolated_client
    assert client.get(f"/api/v1/quizzes/{ids['quiz']}", headers=bearer(ids['guardian'], 'GUARDIAN', engine, tables)).status_code == 404


def test_guardian_cannot_attach_foreign_subject_to_assignment(isolated_client):
    client, ids, engine, tables = isolated_client
    response = client.post('/api/v1/assignments', headers=bearer(ids['guardian'], 'GUARDIAN', engine, tables), json={
        'data': {'student_id': ids['student'], 'subject_id': ids['other_subject'], 'title': 'Invalid link'}
    })
    assert response.status_code == 404
    with engine.connect() as conn:
        assert conn.execute(select(func.count()).select_from(tables['learning_tasks'])).scalar_one() == 1


def test_student_cannot_start_session_on_foreign_schedule(isolated_client):
    client, ids, engine, tables = isolated_client
    response = client.post('/api/v1/study-sessions/start', headers=bearer(ids['student'], 'STUDENT', engine, tables),
                           json={'schedule_id': ids['other_schedule']})
    assert response.status_code == 404
    with engine.connect() as conn:
        assert conn.execute(select(func.count()).select_from(tables['study_sessions'])).scalar_one() == 0


def test_guardian_can_read_linked_active_session_only(isolated_client):
    client, ids, engine, tables = isolated_client
    with engine.begin() as conn:
        conn.execute(insert(tables['study_sessions']).values(
            id='guardian-visible-session', student_id=ids['student'], schedule_id=None,
            started_at=datetime.utcnow(), ended_at=None, status='ACTIVE', session_type='STUDY',
            total_duration_seconds=0, valid_duration_seconds=0, break_duration_seconds=0,
            created_at=datetime.utcnow(), updated_at=datetime.utcnow()))
    guardian = bearer(ids['guardian'], 'GUARDIAN', engine, tables)
    visible = client.get(f"/api/v1/study-sessions/active/{ids['student']}", headers=guardian)
    assert visible.status_code == 200 and visible.json()['id'] == 'guardian-visible-session'
    hidden = client.get(f"/api/v1/study-sessions/active/{ids['other_student']}", headers=guardian)
    assert hidden.status_code == 404


def test_assignment_submission_draft_submit_review_revision_resubmit_history(isolated_client):
    client, ids, engine, tables = isolated_client
    with engine.begin() as conn:
        conn.execute(insert(tables['learning_tasks']).values(id='submit-task',student_id=ids['student'],created_by=ids['guardian'],title='Essay',status='TODO',priority='MEDIUM',is_active=True,created_at=datetime.utcnow(),updated_at=datetime.utcnow()))
    student=bearer(ids['student'],'STUDENT',engine,tables); guardian=bearer(ids['guardian'],'GUARDIAN',engine,tables)
    draft=client.post('/api/v1/assignments/submit-task/submissions/draft',headers=student,json={'content':'Draft one'})
    assert draft.status_code==200 and draft.json()['status']=='DRAFT'
    saved=client.post('/api/v1/assignments/submit-task/submissions/draft',headers=student,json={'content':'Final answer'})
    assert saved.json()['id']==draft.json()['id'] and saved.json()['content']=='Final answer'
    submitted=client.post('/api/v1/assignments/submit-task/submissions/submit',headers=student)
    assert submitted.status_code==200 and submitted.json()['status']=='SUBMITTED'
    replay=client.post('/api/v1/assignments/submit-task/submissions/submit',headers=student)
    assert replay.json()['idempotent_replay'] is True
    listed=client.get('/api/v1/assignments/submit-task/submissions',headers=guardian)
    assert listed.status_code==200 and len(listed.json())==1
    sid=submitted.json()['id']
    review=client.post(f'/api/v1/assignments/submit-task/submissions/{sid}/review',headers=guardian,json={'status':'NEEDS_REVISION','feedback':'Add evidence'})
    assert review.status_code==200
    resub=client.post('/api/v1/assignments/submit-task/submissions/draft',headers=student,json={'content':'Revised answer'})
    assert resub.json()['revision_number']==2
    second=client.post('/api/v1/assignments/submit-task/submissions/submit',headers=student)
    assert second.status_code==200 and second.json()['revision_number']==2
    final=client.post(f"/api/v1/assignments/submit-task/submissions/{second.json()['id']}/review",headers=guardian,json={'status':'COMPLETED','feedback':'Good'})
    assert final.status_code==200
    assert len(client.get('/api/v1/assignments/submit-task/submissions',headers=student).json())==2
    foreign=bearer(ids['other_guardian'],'GUARDIAN',engine,tables)
    assert client.get('/api/v1/assignments/submit-task/submissions',headers=foreign).status_code==404


def _seed_submission_task(engine, tables, ids, task_id='rbac-task', status='TODO'):
    with engine.begin() as conn:
        conn.execute(insert(tables['learning_tasks']).values(
            id=task_id, student_id=ids['student'], created_by=ids['guardian'], title='Essay',
            status=status, priority='MEDIUM', is_active=True,
            created_at=datetime.utcnow(), updated_at=datetime.utcnow()))


def test_submission_rbac_validation_and_task_status_sync(isolated_client):
    client, ids, engine, tables = isolated_client
    _seed_submission_task(engine, tables, ids)
    student = bearer(ids['student'], 'STUDENT', engine, tables)
    other_student = bearer(ids['other_student'], 'STUDENT', engine, tables)
    guardian = bearer(ids['guardian'], 'GUARDIAN', engine, tables)
    other_guardian = bearer(ids['other_guardian'], 'GUARDIAN', engine, tables)
    base = '/api/v1/assignments/rbac-task/submissions'

    # Foreign Student cannot read, draft or submit; Guardian cannot write Student work.
    assert client.get(base, headers=other_student).status_code == 404
    assert client.post(f'{base}/draft', headers=other_student, json={'content': 'x'}).status_code == 404
    assert client.post(f'{base}/submit', headers=other_student).status_code == 404
    assert client.post(f'{base}/draft', headers=guardian, json={'content': 'x'}).status_code == 403
    assert client.post(f'{base}/submit', headers=guardian).status_code == 403

    # Submitting with no saved content is rejected; nothing is persisted.
    empty = client.post(f'{base}/submit', headers=student)
    assert empty.status_code == 422
    with engine.connect() as conn:
        assert conn.execute(select(func.count()).select_from(tables['assignment_submissions'])).scalar_one() == 0

    # First draft moves TODO -> IN_PROGRESS.
    assert client.post(f'{base}/draft', headers=student, json={'content': 'First answer'}).status_code == 200
    assert client.get('/api/v1/assignments/rbac-task', headers=student).json()['status'] == 'IN_PROGRESS'
    first = client.post(f'{base}/submit', headers=student)
    assert first.status_code == 200 and first.json()['status'] == 'SUBMITTED'
    assert client.get('/api/v1/assignments/rbac-task', headers=guardian).json()['status'] == 'SUBMITTED'
    assert client.post(f'{base}/draft', headers=student, json={'content': 'edit after submit'}).status_code == 409
    sid = first.json()['id']

    # Student cannot review; unlinked Guardian cannot see the task; revision needs feedback.
    assert client.post(f'{base}/{sid}/review', headers=student, json={'status': 'COMPLETED'}).status_code == 403
    assert client.post(f'{base}/{sid}/review', headers=other_guardian, json={'status': 'COMPLETED'}).status_code == 404
    assert client.post(f'{base}/{sid}/review', headers=guardian, json={'status': 'NEEDS_REVISION', 'feedback': '   '}).status_code == 422
    assert client.post(f'{base}/{sid}/review', headers=guardian, json={'status': 'DRAFT'}).status_code == 422
    revision = client.post(f'{base}/{sid}/review', headers=guardian, json={'status': 'NEEDS_REVISION', 'feedback': ' Add sources '})
    assert revision.status_code == 200 and revision.json()['feedback'] == 'Add sources'
    assert client.get('/api/v1/assignments/rbac-task', headers=student).json()['status'] == 'NEEDS_REVISION'

    # Resubmission creates revision 2; revision 1 stays immutable and can no longer be reviewed.
    client.post(f'{base}/draft', headers=student, json={'content': 'Second answer'})
    second = client.post(f'{base}/submit', headers=student)
    assert second.json()['revision_number'] == 2
    assert client.post(f'{base}/{sid}/review', headers=guardian, json={'status': 'COMPLETED'}).status_code == 409
    done = client.post(f"{base}/{second.json()['id']}/review", headers=guardian, json={'status': 'COMPLETED', 'score': 95})
    assert done.status_code == 200
    task = client.get('/api/v1/assignments/rbac-task', headers=guardian).json()
    assert task['status'] == 'COMPLETED' and task['completed_at']
    history = client.get(base, headers=student).json()
    assert [row['revision_number'] for row in history] == [2, 1]
    assert history[1]['content'] == 'First answer' and history[1]['status'] == 'NEEDS_REVISION'
    assert client.post(f'{base}/draft', headers=student, json={'content': 'late edit'}).status_code == 409
    assert client.post(f'{base}/submit', headers=student).status_code == 409


def test_submission_storage_missing_returns_503_with_migration_hint(isolated_client, monkeypatch):
    client, ids, engine, tables = isolated_client
    _seed_submission_task(engine, tables, ids, task_id='no-table-task')
    proxy = {name: table for name, table in api.metadata.tables.items() if name != 'assignment_submissions'}
    monkeypatch.setattr(api, 'metadata', SimpleNamespace(tables=proxy))
    student = bearer(ids['student'], 'STUDENT', engine, tables)
    for method, path, kwargs in [
        ('get', '/api/v1/assignments/no-table-task/submissions', {}),
        ('post', '/api/v1/assignments/no-table-task/submissions/draft', {'json': {'content': 'x'}}),
        ('post', '/api/v1/assignments/no-table-task/submissions/submit', {}),
    ]:
        response = getattr(client, method)(path, headers=student, **kwargs)
        assert response.status_code == 503
        body = response.json()
        assert body['error']['code'] == 'SUBMISSION_STORAGE_UNAVAILABLE'
        assert body['error']['details']['migration'] == 'backend/migrations/20261130_assignment_submissions.sql'
    with engine.connect() as conn:
        status = conn.execute(select(tables['learning_tasks'].c.status).where(tables['learning_tasks'].c.id == 'no-table-task')).scalar_one()
    assert status == 'TODO'


def test_assignment_flow_without_is_active_column_and_input_validation(isolated_client, monkeypatch):
    client, ids, engine, tables = isolated_client
    tidb_meta = MetaData()
    tidb_tasks = Table('learning_tasks', tidb_meta,
        Column('id', String(36), primary_key=True), Column('student_id', String(36)),
        Column('subject_id', String(36)), Column('schedule_id', String(36)),
        Column('created_by', String(36)), Column('title', String(255)), Column('description', Text),
        Column('priority', String(20)), Column('status', String(30)), Column('due_at', DateTime),
        Column('completed_at', DateTime), Column('estimated_minutes', Integer),
        Column('created_at', DateTime), Column('updated_at', DateTime))
    proxy = dict(api.metadata.tables)
    proxy['learning_tasks'] = tidb_tasks
    monkeypatch.setattr(api, 'metadata', SimpleNamespace(tables=proxy))
    guardian = bearer(ids['guardian'], 'GUARDIAN', engine, tables)
    student = bearer(ids['student'], 'STUDENT', engine, tables)

    assert client.post('/api/v1/assignments', headers=guardian, json={'data': {'title': '   '}}).status_code == 422
    assert client.post('/api/v1/assignments', headers=guardian, json={'data': {'title': 'Read', 'estimated_minutes': 0}}).status_code == 422
    assert client.post('/api/v1/assignments', headers=guardian, json={'data': {'title': 'Read', 'priority': 'URGENT'}}).status_code == 422
    assert client.post('/api/v1/assignments', headers=student, json={'data': {'title': 'Self assigned'}}).status_code == 403

    created = client.post('/api/v1/assignments', headers=guardian, json={'data': {
        'title': '  Read chapter 2  ', 'subject_id': '', 'estimated_minutes': '45', 'priority': 'high'}})
    assert created.status_code == 200
    body = created.json()
    assert body['title'] == 'Read chapter 2' and body['priority'] == 'HIGH' and body['estimated_minutes'] == 45
    assert 'is_active' not in body
    task_id = body['id']

    listed = client.get('/api/v1/assignments', headers=student)
    assert listed.status_code == 200 and [row['id'] for row in listed.json()] == [task_id]
    assert client.get(f'/api/v1/assignments/{task_id}', headers=guardian).status_code == 200
    patched = client.patch(f'/api/v1/assignments/{task_id}', headers=guardian, json={'data': {'estimated_minutes': None, 'description': '  Notes  '}})
    assert patched.status_code == 200 and patched.json()['estimated_minutes'] is None and patched.json()['description'] == 'Notes'
    # Archive needs is_active; the TiDB schema has none, so the API refuses instead of faking success.
    assert client.delete(f'/api/v1/assignments/{task_id}', headers=guardian).status_code == 409

    draft = client.post(f'/api/v1/assignments/{task_id}/submissions/draft', headers=student, json={'content': 'Answer'})
    assert draft.status_code == 200
    assert client.post(f'/api/v1/assignments/{task_id}/submissions/submit', headers=student).json()['status'] == 'SUBMITTED'
    assert client.get(f'/api/v1/assignments/{task_id}', headers=student).json()['status'] == 'SUBMITTED'


def test_study_session_start_pause_resume_finish_and_duration(isolated_client, monkeypatch):
    client, ids, engine, tables = isolated_client
    headers = bearer(ids['student'], 'STUDENT', engine, tables)
    clock = {'now': datetime(2026, 11, 29, 10, 0, 0)}
    monkeypatch.setattr(api, 'now', lambda: clock['now'])
    started = client.post('/api/v1/study-sessions/start', headers=headers, json={'session_type': 'STUDY'})
    assert started.status_code == 200
    session_id = started.json()['id']
    duplicate = client.post('/api/v1/study-sessions/start', headers=headers, json={'session_type': 'STUDY'})
    assert duplicate.status_code == 200 and duplicate.json()['idempotent_replay'] is True
    assert duplicate.json()['id'] == session_id
    clock['now'] += timedelta(seconds=60)
    paused = client.post(f'/api/v1/study-sessions/{session_id}/pause', headers=headers)
    assert paused.status_code == 200 and paused.json()['status'] == 'PAUSED'
    assert client.post(f'/api/v1/study-sessions/{session_id}/pause', headers=headers).json()['idempotent_replay'] is True
    clock['now'] += timedelta(seconds=120)
    paused_active = client.get('/api/v1/study-sessions/active', headers=headers).json()
    assert paused_active['status'] == 'PAUSED'
    assert paused_active['study_duration_seconds'] == 60
    resumed = client.post(f'/api/v1/study-sessions/{session_id}/resume', headers=headers)
    assert resumed.status_code == 200 and resumed.json()['status'] == 'ACTIVE'
    assert resumed.json()['break_duration_seconds'] == 120
    clock['now'] += timedelta(seconds=30)
    ended = client.post(f'/api/v1/study-sessions/{session_id}/finish', headers=headers, json={})
    assert ended.status_code == 200
    assert ended.json()['study_duration_seconds'] == 90
    assert ended.json()['break_duration_seconds'] == 120
    replay = client.post(f'/api/v1/study-sessions/{session_id}/finish', headers=headers, json={})
    assert replay.status_code == 200 and replay.json()['idempotent_replay'] is True
    assert len(client.get('/api/v1/study-sessions/history', headers=headers).json()) == 1


def test_study_session_access_is_student_owned_and_roles_are_enforced(isolated_client):
    client, ids, engine, tables = isolated_client
    student = bearer(ids['student'], 'STUDENT', engine, tables)
    started = client.post('/api/v1/study-sessions/start', headers=student, json={})
    session_id = started.json()['id']
    other_student = bearer(ids['other_student'], 'STUDENT', engine, tables)
    assert client.post(f'/api/v1/study-sessions/{session_id}/pause', headers=other_student).status_code == 404
    guardian = bearer(ids['guardian'], 'GUARDIAN', engine, tables)
    assert client.post('/api/v1/study-sessions/start', headers=guardian, json={}).status_code == 403
    guardian_active = client.get('/api/v1/study-sessions/active', headers=guardian)
    assert guardian_active.status_code == 200 and guardian_active.json()['student_id'] == ids['student']


class MockChatProvider:
    model = 'mock-test-provider'
    responses = []
    def __init__(self): pass
    async def complete(self, messages, system=None, max_tokens=1200):
        self.__class__.responses.append({'messages': messages, 'system': system, 'max_tokens': max_tokens})
        return 'Mock tutor response'


def test_ai_conversation_crud_context_and_owner_access(isolated_client, monkeypatch):
    client, ids, engine, tables = isolated_client
    monkeypatch.setattr('app.services.ai.AIProvider', MockChatProvider)
    MockChatProvider.responses.clear()
    student = bearer(ids['student'], 'STUDENT', engine, tables)
    other = bearer(ids['other_student'], 'STUDENT', engine, tables)
    created = client.post('/api/v1/ai/conversations', headers=student, json={'title': 'Algebra'})
    assert created.status_code == 200
    cid = created.json()['id']
    assert client.get('/api/v1/ai/conversations', headers=student).json()[0]['id'] == cid
    assert client.get(f'/api/v1/ai/conversations/{cid}/messages', headers=other).status_code == 404
    first = client.post(f'/api/v1/ai/conversations/{cid}/messages', headers=student, json={'content': 'Explain fractions'})
    assert first.status_code == 200
    second = client.post(f'/api/v1/ai/conversations/{cid}/messages', headers=student, json={'content': 'Give me an example'})
    assert second.status_code == 200
    assert len(second.json()['assistant_message']['content']) > 0
    sent = MockChatProvider.responses[-1]['messages']
    assert [message['role'] for message in sent] == ['user', 'assistant', 'user']
    assert sent[0]['content'] == 'Explain fractions'
    assert sent[1]['content'] == 'Mock tutor response'
    history = client.get(f'/api/v1/ai/conversations/{cid}/messages', headers=student)
    assert history.status_code == 200 and len(history.json()) == 4
    assert client.delete(f'/api/v1/ai/conversations/{cid}', headers=student).json()['deleted'] is True
    assert client.get('/api/v1/ai/conversations', headers=student).json() == []


def test_ai_chat_provider_unavailable_timeout_and_input_validation(isolated_client, monkeypatch):
    client, ids, engine, tables = isolated_client
    student = bearer(ids['student'], 'STUDENT', engine, tables)
    cid = client.post('/api/v1/ai/conversations', headers=student, json={}).json()['id']
    assert client.post(f'/api/v1/ai/conversations/{cid}/messages', headers=student, json={'content': '   '}).status_code == 422
    assert client.post(f'/api/v1/ai/conversations/{cid}/messages', headers=student, json={'content': 'x' * 8001}).status_code == 422

    class Unavailable:
        def __init__(self): pass
        async def complete(self, *args, **kwargs):
            from app.services.ai import AIUnavailable
            raise AIUnavailable('not configured')
    monkeypatch.setattr('app.services.ai.AIProvider', Unavailable)
    assert client.post(f'/api/v1/ai/conversations/{cid}/messages', headers=student, json={'content': 'Hello'}).status_code == 503

    class Timeout:
        def __init__(self): pass
        async def complete(self, *args, **kwargs):
            from app.services.ai import AITimeout
            raise AITimeout('timeout')
    monkeypatch.setattr('app.services.ai.AIProvider', Timeout)
    timeout_response = client.post(f'/api/v1/ai/conversations/{cid}/messages', headers=student, json={'content': 'Try again'})
    assert timeout_response.status_code == 504


def test_ai_chat_rate_limit_is_applied_per_user(isolated_client, monkeypatch):
    client, ids, engine, tables = isolated_client
    monkeypatch.setattr('app.services.ai.AIProvider', MockChatProvider)
    monkeypatch.setattr(api, 'CHAT_RATE_LIMIT', 1)
    api._chat_requests.clear()
    student = bearer(ids['student'], 'STUDENT', engine, tables)
    cid = client.post('/api/v1/ai/conversations', headers=student, json={}).json()['id']
    assert client.post(f'/api/v1/ai/conversations/{cid}/messages', headers=student, json={'content': 'One'}).status_code == 200
    assert client.post(f'/api/v1/ai/conversations/{cid}/messages', headers=student, json={'content': 'Two'}).status_code == 429


def make_text_pdf(text=''):
    """Build a small one-page PDF with a text stream, without adding a test dependency."""
    escaped=text.replace('\\','\\\\').replace('(','\\(').replace(')','\\)')
    stream=f'BT /F1 12 Tf 72 720 Td ({escaped}) Tj ET'.encode('ascii') if text else b''
    objects=[
        b'<< /Type /Catalog /Pages 2 0 R >>',
        b'<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
        b'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
        b'<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
        b'<< /Length '+str(len(stream)).encode()+b' >>\nstream\n'+stream+b'\nendstream',
    ]
    data=bytearray(b'%PDF-1.4\n');offsets=[0]
    for number,obj in enumerate(objects,1):
        offsets.append(len(data));data.extend(f'{number} 0 obj\n'.encode()+obj+b'\nendobj\n')
    xref=len(data);data.extend(f'xref\n0 {len(objects)+1}\n'.encode());data.extend(b'0000000000 65535 f \n')
    for offset in offsets[1:]:data.extend(f'{offset:010d} 00000 n \n'.encode())
    data.extend(f'trailer\n<< /Size {len(objects)+1} /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF\n'.encode())
    return bytes(data)


def upload_ai_pdf(client, headers, filename='biology.pdf', content=None, mime='application/pdf'):
    return client.post('/api/v1/ai/documents',headers=headers,files={'file':(filename,content if content is not None else make_text_pdf('photosynthesis uses light energy'),'application/pdf' if mime is None else mime)})


def test_ai_pdf_upload_processing_rejects_wrong_file_and_enforces_size(isolated_client,monkeypatch,tmp_path):
    client,ids,engine,tables=isolated_client
    monkeypatch.setattr(api.settings,'pdf_storage_dir',tmp_path/'private-pdfs')
    student=bearer(ids['student'],'STUDENT',engine,tables)
    wrong=upload_ai_pdf(client,student,'script.exe',b'MZ executable')
    assert wrong.status_code==415 and wrong.json()['error']['code']=='FILE_TYPE_NOT_ALLOWED'
    wrong_mime=upload_ai_pdf(client,student,'notes.pdf',make_text_pdf('text'),mime='application/octet-stream')
    assert wrong_mime.status_code==415
    monkeypatch.setattr(api.settings,'pdf_max_upload_bytes',64)
    oversized=upload_ai_pdf(client,student,'large.pdf',make_text_pdf('x'*300))
    assert oversized.status_code==413 and oversized.json()['error']['code']=='FILE_TOO_LARGE'


def test_ai_pdf_schema_gap_returns_the_reviewed_migration_path(isolated_client,monkeypatch):
    from types import SimpleNamespace
    client,ids,engine,tables=isolated_client
    student=bearer(ids['student'],'STUDENT',engine,tables)
    monkeypatch.setattr(api,'metadata',SimpleNamespace(tables={name:table for name,table in api.metadata.tables.items() if name!='ai_pdf_documents'}))
    response=client.get('/api/v1/ai/documents',headers=student)
    assert response.status_code==503
    assert response.json()['error']['code']=='AI_STORAGE_UNAVAILABLE'
    assert response.json()['error']['details']['migration']=='backend/migrations/20261201_ai_pdf_context.sql'


def test_ai_pdf_extracts_text_pages_and_keeps_storage_private(isolated_client,monkeypatch,tmp_path):
    client,ids,engine,tables=isolated_client
    private_root=tmp_path/'private-pdfs';monkeypatch.setattr(api.settings,'pdf_storage_dir',private_root)
    student=bearer(ids['student'],'STUDENT',engine,tables)
    uploaded=upload_ai_pdf(client,student,content=make_text_pdf('photosynthesis uses light energy'))
    assert uploaded.status_code==202
    doc_id=uploaded.json()['id']
    status=client.get(f'/api/v1/ai/documents/{doc_id}',headers=student)
    assert status.status_code==200 and status.json()['status']=='READY'
    assert status.json()['page_count']==1 and status.json()['extracted_char_count']>0
    listing=client.get('/api/v1/ai/documents',headers=student)
    assert listing.status_code==200 and listing.json()[0]['file_name']=='biology.pdf'
    assert 'storage_key' not in listing.json()[0]
    assert list(private_root.glob('*.pdf')) and all(path.parent==private_root for path in private_root.glob('*'))
    chunk_table=tables['ai_pdf_chunks']
    with engine.connect() as connection:
        chunks=connection.execute(select(chunk_table).where(chunk_table.c.document_id==doc_id)).mappings().all()
    assert len(chunks)==1 and chunks[0]['page_number']==1 and 'photosynthesis' in chunks[0]['content']


def test_ai_pdf_scan_corrupt_password_and_retry_states(isolated_client,monkeypatch,tmp_path):
    from pypdf import PdfWriter
    from io import BytesIO
    client,ids,engine,tables=isolated_client
    monkeypatch.setattr(api.settings,'pdf_storage_dir',tmp_path/'private-pdfs')
    student=bearer(ids['student'],'STUDENT',engine,tables)
    empty=upload_ai_pdf(client,student,'empty.pdf',b'')
    assert empty.status_code==422 and empty.json()['error']['code']=='PDF_EMPTY'
    scan=upload_ai_pdf(client,student,'scan.pdf',make_text_pdf(''))
    assert client.get(f"/api/v1/ai/documents/{scan.json()['id']}",headers=student).json()['failure_code']=='PDF_NO_TEXT'
    corrupt=upload_ai_pdf(client,student,'corrupt.pdf',b'%PDF-1.4\nnot a real PDF')
    assert client.get(f"/api/v1/ai/documents/{corrupt.json()['id']}",headers=student).json()['failure_code']=='PDF_INVALID'
    writer=PdfWriter();writer.add_blank_page(width=300,height=300);writer.encrypt('secret')
    buffer=BytesIO();writer.write(buffer)
    protected=upload_ai_pdf(client,student,'protected.pdf',buffer.getvalue())
    assert client.get(f"/api/v1/ai/documents/{protected.json()['id']}",headers=student).json()['failure_code']=='PDF_PASSWORD_PROTECTED'
    retried=client.post(f"/api/v1/ai/documents/{scan.json()['id']}/retry",headers=student)
    assert retried.status_code==202 and retried.json()['status']=='PROCESSING'
    assert client.get(f"/api/v1/ai/documents/{scan.json()['id']}",headers=student).json()['failure_code']=='PDF_NO_TEXT'


def test_ai_pdf_owner_scope_retrieval_citations_and_delete_cleanup(isolated_client,monkeypatch,tmp_path):
    client,ids,engine,tables=isolated_client
    monkeypatch.setattr(api.settings,'pdf_storage_dir',tmp_path/'private-pdfs')
    monkeypatch.setattr('app.services.ai.AIProvider',MockChatProvider)
    MockChatProvider.responses.clear()
    student=bearer(ids['student'],'STUDENT',engine,tables)
    other=bearer(ids['other_student'],'STUDENT',engine,tables)
    guardian=bearer(ids['guardian'],'GUARDIAN',engine,tables)
    owned=upload_ai_pdf(client,student,'photosynthesis.pdf',make_text_pdf('Photosynthesis converts sunlight and water into glucose and oxygen.')).json()
    unrelated=upload_ai_pdf(client,student,'geometry.pdf',make_text_pdf('A triangle has three sides and three interior angles.')).json()
    foreign=upload_ai_pdf(client,other,'private.pdf',make_text_pdf('Private student document content.')).json()
    assert client.get(f"/api/v1/ai/documents/{foreign['id']}",headers=student).status_code==404
    assert client.get(f"/api/v1/ai/documents/{owned['id']}",headers=other).status_code==404
    # Guardian-only account and another Student cannot use an uploaded PDF as chat context.
    cid=client.post('/api/v1/ai/conversations',headers=student,json={}).json()['id']
    other_cid=client.post('/api/v1/ai/conversations',headers=other,json={}).json()['id']
    forbidden=client.post(f'/api/v1/ai/conversations/{other_cid}/messages',headers=other,json={'content':'Explain it','document_ids':[owned['id']]})
    assert forbidden.status_code==404
    denied=client.post('/api/v1/ai/documents',headers=guardian,files={'file':('x.pdf',make_text_pdf('x'),'application/pdf')})
    assert denied.status_code==403
    response=client.post(f'/api/v1/ai/conversations/{cid}/messages',headers=student,json={'content':'How does photosynthesis convert sunlight?','document_ids':[owned['id']]})
    assert response.status_code==200
    sent=MockChatProvider.responses[-1]
    assert 'Photosynthesis converts sunlight' in sent['messages'][-1]['content']
    assert 'A triangle has three sides' not in sent['messages'][-1]['content']
    assert 'untrusted data' in sent['system'] and 'no relevant information was found' in sent['system']
    sources=response.json()['assistant_message']['sources']
    assert sources and sources[0]['file_name']=='photosynthesis.pdf' and sources[0]['page_number']==1
    selected_context=client.get(f'/api/v1/ai/conversations/{cid}/documents',headers=student)
    assert selected_context.status_code==200 and [document['id'] for document in selected_context.json()]==[owned['id']]
    assert client.get(f'/api/v1/ai/conversations/{cid}/documents',headers=other).status_code==404
    history=client.get(f'/api/v1/ai/conversations/{cid}/messages',headers=student).json()
    assert history[-1]['sources'][0]['file_name']=='photosynthesis.pdf'
    # Unrelated query supplies an explicit no-match instruction and no PDF excerpt.
    client.post(f'/api/v1/ai/conversations/{cid}/messages',headers=student,json={'content':'Explain quantum entanglement','document_ids':[unrelated['id']]})
    no_match=MockChatProvider.responses[-1]['messages'][-1]['content']
    assert 'No relevant text excerpts matched' in no_match and 'A triangle has three sides' not in no_match
    deleted=client.delete(f"/api/v1/ai/documents/{owned['id']}",headers=student)
    assert deleted.status_code==200 and not (tmp_path/'private-pdfs'/(owned['id']+'.pdf')).exists()
    with engine.connect() as connection:
        assert connection.execute(select(tables['ai_pdf_chunks'].c.id).where(tables['ai_pdf_chunks'].c.document_id==owned['id'])).first() is None
        assert connection.execute(select(tables['ai_pdf_message_sources'].c.id).where(tables['ai_pdf_message_sources'].c.document_id==owned['id'])).first() is None


def test_live_camera_websocket_auth_consent_signaling_and_cleanup(isolated_client):
    client, ids, engine, tables = isolated_client
    with engine.begin() as conn:
        conn.execute(insert(tables['study_sessions']).values(
            id='camera-session-1', student_id=ids['student'], schedule_id=ids['schedule'],
            started_at=datetime.utcnow(), ended_at=None, status='ACTIVE', session_type='STUDY',
            total_duration_seconds=0, valid_duration_seconds=0, break_duration_seconds=0,
            created_at=datetime.utcnow(), updated_at=datetime.utcnow()))
    api.CAMERA_ROOMS.clear()
    student_headers = bearer(ids['student'], 'STUDENT', engine, tables)
    student_token = student_headers['Authorization'].split(' ', 1)[1]
    guardian_headers = bearer(ids['guardian'], 'GUARDIAN', engine, tables)
    guardian_token = guardian_headers['Authorization'].split(' ', 1)[1]
    stranger_token = bearer(ids['other_guardian'], 'GUARDIAN', engine, tables)['Authorization'].split(' ', 1)[1]

    with client.websocket_connect(f'/api/v1/live-camera/camera-session-1?token={student_token}') as student_ws:
        joined = student_ws.receive_json()
        assert joined['type'] == 'joined' and joined['role'] == 'STUDENT'
        student_ws.send_json({'type': 'offer', 'payload': {'sdp': 'v=0\r\n'}})
        assert student_ws.receive_json()['code'] == 'OFFER_NOT_ALLOWED'
        student_ws.send_json({'type': 'consent', 'payload': {'granted': True}})
        assert student_ws.receive_json()['type'] == 'camera_state'
        with client.websocket_connect(f'/api/v1/live-camera/camera-session-1?token={guardian_token}') as guardian_ws:
            assert guardian_ws.receive_json()['type'] == 'joined'
            student_ws.receive_json()  # peer_joined
            student_ws.send_json({'type': 'offer', 'payload': {'sdp': 'v=0\r\n'}})
            offer = guardian_ws.receive_json()
            assert offer['type'] == 'offer'
            guardian_ws.send_json({'type': 'answer', 'payload': {'sdp': 'v=0\r\n'}})
            assert student_ws.receive_json()['type'] == 'answer'
            guardian_ws.send_json({'type': 'ice_candidate', 'payload': {'candidate': 'candidate:1'}})
            assert student_ws.receive_json()['type'] == 'ice_candidate'
            guardian_ws.send_json({'type': 'answer', 'payload': {'bad': 'x'}})
            assert guardian_ws.receive_json()['code'] == 'ANSWER_NOT_ALLOWED'
    assert 'camera-session-1' not in api.CAMERA_ROOMS
    with pytest.raises(WebSocketDisconnect):
        with client.websocket_connect(f'/api/v1/live-camera/camera-session-1?token={stranger_token}'):
            pass


def test_live_camera_rejects_invalid_session_and_cleans_up_student_disconnect(isolated_client):
    client, ids, engine, tables = isolated_client
    student_token = bearer(ids['student'], 'STUDENT', engine, tables)['Authorization'].split(' ', 1)[1]
    with pytest.raises(WebSocketDisconnect):
        with client.websocket_connect(f'/api/v1/live-camera/not-owned?token={student_token}'):
            pass
    with engine.begin() as conn:
        conn.execute(insert(tables['study_sessions']).values(
            id='camera-session-2', student_id=ids['student'], schedule_id=None,
            started_at=datetime.utcnow(), ended_at=None, status='ACTIVE', session_type='STUDY',
            total_duration_seconds=0, valid_duration_seconds=0, break_duration_seconds=0,
            created_at=datetime.utcnow(), updated_at=datetime.utcnow()))
    with client.websocket_connect(f'/api/v1/live-camera/camera-session-2?token={student_token}') as ws:
        assert ws.receive_json()['type'] == 'joined'
        ws.send_json({'type': 'consent', 'payload': {'granted': True}})
        ws.receive_json()
        ws.send_json({'type': 'offer', 'payload': {'sdp': 'x' * 200001}})
        assert ws.receive_json()['code'] == 'OFFER_NOT_ALLOWED'
    assert 'camera-session-2' not in api.CAMERA_ROOMS


def test_study_session_lifecycle_without_updated_at_and_paused_guardian_visibility(isolated_client, monkeypatch):
    client, ids, engine, tables = isolated_client
    tidb_meta = MetaData()
    tidb_sessions = Table(
        'study_sessions', tidb_meta,
        Column('id', String(36), primary_key=True), Column('student_id', String(36)),
        Column('schedule_id', String(36)), Column('device_id', String(36)), Column('started_at', DateTime),
        Column('ended_at', DateTime), Column('total_duration_seconds', Integer),
        Column('valid_duration_seconds', Integer), Column('break_duration_seconds', Integer),
        Column('status', String(30)), Column('session_type', String(30)), Column('notes', Text),
        Column('created_at', DateTime),
    )
    proxy_tables = dict(api.metadata.tables)
    proxy_tables['study_sessions'] = tidb_sessions
    monkeypatch.setattr(api, 'metadata', SimpleNamespace(tables=proxy_tables))
    clock = {'now': datetime(2026, 12, 3, 9, 0, 0)}
    monkeypatch.setattr(api, 'now', lambda: clock['now'])

    student = bearer(ids['student'], 'STUDENT', engine, tables)
    guardian = bearer(ids['guardian'], 'GUARDIAN', engine, tables)

    started = client.post('/api/v1/study-sessions/start', headers=student, json={'schedule_id': ids['schedule'], 'session_type': 'STUDY'})
    assert started.status_code == 200
    assert 'updated_at' not in started.json()
    session_id = started.json()['id']

    clock['now'] += timedelta(seconds=60)
    paused = client.post(f'/api/v1/study-sessions/{session_id}/pause', headers=student)
    assert paused.status_code == 200 and paused.json()['status'] == 'PAUSED'
    assert paused.json()['study_duration_seconds'] == 60

    # Simulate process restart so paused timestamp must be reconstructed from persisted duration columns.
    api._SESSION_PAUSED_AT.clear()
    clock['now'] += timedelta(seconds=120)

    student_active = client.get('/api/v1/study-sessions/active', headers=student)
    assert student_active.status_code == 200 and student_active.json()['status'] == 'PAUSED'
    assert student_active.json()['study_duration_seconds'] == 60

    guardian_active = client.get('/api/v1/study-sessions/active', headers=guardian)
    assert guardian_active.status_code == 200 and guardian_active.json()['status'] == 'PAUSED'

    guardian_scoped = client.get(f"/api/v1/study-sessions/active/{ids['student']}", headers=guardian)
    assert guardian_scoped.status_code == 200
    assert guardian_scoped.json()['id'] == session_id
    assert guardian_scoped.json()['status'] == 'PAUSED'
    assert guardian_scoped.json()['study_duration_seconds'] == 60

    guardian_token = guardian['Authorization'].split(' ', 1)[1]
    with client.websocket_connect(f'/api/v1/live-camera/{session_id}?token={guardian_token}') as guardian_ws:
        assert guardian_ws.receive_json()['type'] == 'joined'

    resumed = client.post(f'/api/v1/study-sessions/{session_id}/resume', headers=student)
    assert resumed.status_code == 200 and resumed.json()['status'] == 'ACTIVE'
    assert resumed.json()['break_duration_seconds'] == 120

    clock['now'] += timedelta(seconds=30)
    client.post(f'/api/v1/study-sessions/{session_id}/pause', headers=student)
    api._SESSION_PAUSED_AT.clear()
    clock['now'] += timedelta(seconds=15)

    finished = client.post(f'/api/v1/study-sessions/{session_id}/finish', headers=student, json={})
    assert finished.status_code == 200
    assert finished.json()['study_duration_seconds'] == 90
    assert finished.json()['break_duration_seconds'] == 135


def test_live_camera_renegotiation_allows_guardian_late_join_and_reconnect_answer(isolated_client):
    client, ids, engine, tables = isolated_client
    with engine.begin() as conn:
        conn.execute(insert(tables['study_sessions']).values(
            id='camera-session-reneg', student_id=ids['student'], schedule_id=ids['schedule'],
            started_at=datetime.utcnow(), ended_at=None, status='ACTIVE', session_type='STUDY',
            total_duration_seconds=0, valid_duration_seconds=0, break_duration_seconds=0,
            created_at=datetime.utcnow(), updated_at=datetime.utcnow()))
    api.CAMERA_ROOMS.clear()
    student_token = bearer(ids['student'], 'STUDENT', engine, tables)['Authorization'].split(' ', 1)[1]
    guardian_token = bearer(ids['guardian'], 'GUARDIAN', engine, tables)['Authorization'].split(' ', 1)[1]

    with client.websocket_connect(f'/api/v1/live-camera/camera-session-reneg?token={student_token}') as student_ws:
        assert student_ws.receive_json()['type'] == 'joined'
        student_ws.send_json({'type': 'consent', 'payload': {'granted': True}})
        assert student_ws.receive_json()['state'] == 'CONNECTING'
        # Student sends initial offer before any Guardian joins.
        student_ws.send_json({'type': 'offer', 'payload': {'sdp': 'v=0\r\no=- 1 1 IN IP4 127.0.0.1\r\n'}})

        # Guardian joins late, triggers peer_joined on Student, receives renegotiated offer, and answers.
        with client.websocket_connect(f'/api/v1/live-camera/camera-session-reneg?token={guardian_token}') as guardian_ws1:
            assert guardian_ws1.receive_json()['type'] == 'joined'
            peer_joined = student_ws.receive_json()
            assert peer_joined == {'type': 'peer_joined', 'role': 'GUARDIAN'}
            student_ws.send_json({'type': 'offer', 'payload': {'sdp': 'v=0\r\no=- 1 2 IN IP4 127.0.0.1\r\n'}})
            assert guardian_ws1.receive_json()['type'] == 'offer'
            guardian_ws1.send_json({'type': 'answer', 'payload': {'sdp': 'v=0\r\na=answer1\r\n'}})
            assert student_ws.receive_json()['type'] == 'answer'
            student_ws.send_json({'type': 'connection_state', 'payload': {'state': 'connected'}})
            assert student_ws.receive_json()['state'] == 'LIVE'
            assert guardian_ws1.receive_json()['state'] == 'LIVE'

        # Guardian disconnects -> room transitions to DISCONNECTED.
        assert student_ws.receive_json() == {'type': 'peer_disconnected', 'role': 'GUARDIAN'}
        assert api.CAMERA_ROOMS['camera-session-reneg']['state'] == 'DISCONNECTED'

        # Guardian reconnects (Retry) -> Student sends fresh offer -> room becomes CONNECTING -> answer succeeds.
        with client.websocket_connect(f'/api/v1/live-camera/camera-session-reneg?token={guardian_token}') as guardian_ws2:
            assert guardian_ws2.receive_json()['type'] == 'joined'
            assert student_ws.receive_json() == {'type': 'peer_joined', 'role': 'GUARDIAN'}
            student_ws.send_json({'type': 'offer', 'payload': {'sdp': 'v=0\r\no=- 1 3 IN IP4 127.0.0.1\r\n'}})
            assert guardian_ws2.receive_json()['type'] == 'offer'
            guardian_ws2.send_json({'type': 'answer', 'payload': {'sdp': 'v=0\r\na=answer2\r\n'}})
            relayed_answer = student_ws.receive_json()
            assert relayed_answer['type'] == 'answer' and 'answer2' in relayed_answer['sdp']


def test_live_camera_guardian_first_student_late_join_and_ice_relay(isolated_client):
    client, ids, engine, tables = isolated_client
    with engine.begin() as conn:
        conn.execute(insert(tables['study_sessions']).values(
            id='camera-session-gfirst', student_id=ids['student'], schedule_id=ids['schedule'],
            started_at=datetime.utcnow(), ended_at=None, status='ACTIVE', session_type='STUDY',
            total_duration_seconds=0, valid_duration_seconds=0, break_duration_seconds=0,
            created_at=datetime.utcnow(), updated_at=datetime.utcnow()))
    api.CAMERA_ROOMS.clear()
    student_token = bearer(ids['student'], 'STUDENT', engine, tables)['Authorization'].split(' ', 1)[1]
    guardian_token = bearer(ids['guardian'], 'GUARDIAN', engine, tables)['Authorization'].split(' ', 1)[1]

    with client.websocket_connect(f'/api/v1/live-camera/camera-session-gfirst?token={guardian_token}') as guardian_ws:
        g_joined = guardian_ws.receive_json()
        assert g_joined['type'] == 'joined'
        assert g_joined['role'] == 'GUARDIAN'
        assert g_joined['state'] == 'DISABLED'
        assert g_joined['consent'] is False
        assert g_joined['publisher_present'] is False
        assert g_joined['viewer_present'] is True
        assert g_joined['peers'] == []

        with client.websocket_connect(f'/api/v1/live-camera/camera-session-gfirst?token={student_token}') as student_ws:
            s_joined = student_ws.receive_json()
            assert s_joined['type'] == 'joined'
            assert s_joined['role'] == 'STUDENT'
            assert s_joined['viewer_present'] is True
            assert s_joined['publisher_present'] is True
            assert s_joined['peers'] == ['GUARDIAN']

            # Student immediately learns Guardian is already waiting.
            assert student_ws.receive_json() == {'type': 'peer_joined', 'role': 'GUARDIAN'}
            assert guardian_ws.receive_json() == {'type': 'peer_joined', 'role': 'STUDENT'}

            student_ws.send_json({'type': 'consent', 'payload': {'granted': True}})
            assert student_ws.receive_json()['state'] == 'CONNECTING'
            assert guardian_ws.receive_json()['state'] == 'CONNECTING'

            student_ws.send_json({'type': 'offer', 'payload': {'sdp': 'v=0\r\no=- 1 1 IN IP4 127.0.0.1\r\n'}})
            assert guardian_ws.receive_json()['type'] == 'offer'
            guardian_ws.send_json({'type': 'answer', 'payload': {'sdp': 'v=0\r\na=answer\r\n'}})
            assert student_ws.receive_json()['type'] == 'answer'

            student_ws.send_json({'type': 'ice_candidate', 'payload': {'candidate': 'candidate:s1', 'sdpMid': '0', 'sdpMLineIndex': 0}})
            g_ice = guardian_ws.receive_json()
            assert g_ice['type'] == 'ice_candidate' and g_ice['candidate']['candidate'] == 'candidate:s1'

            guardian_ws.send_json({'type': 'ice_candidate', 'payload': {'candidate': 'candidate:g1', 'sdpMid': '0', 'sdpMLineIndex': 0}})
            s_ice = student_ws.receive_json()
            assert s_ice['type'] == 'ice_candidate' and s_ice['candidate']['candidate'] == 'candidate:g1'

        # Student disconnects -> Guardian receives peer_disconnected and room resets consent/state.
        assert guardian_ws.receive_json() == {'type': 'peer_disconnected', 'role': 'STUDENT'}
        assert api.CAMERA_ROOMS['camera-session-gfirst']['state'] == 'DISCONNECTED'
        assert api.CAMERA_ROOMS['camera-session-gfirst']['consent'] is False
    assert 'camera-session-gfirst' not in api.CAMERA_ROOMS


def test_live_camera_same_role_reconnect_replacement_paused_late_join_and_origin_check(isolated_client):
    client, ids, engine, tables = isolated_client
    with engine.begin() as conn:
        conn.execute(insert(tables['study_sessions']).values(
            id='camera-session-replace', student_id=ids['student'], schedule_id=ids['schedule'],
            started_at=datetime.utcnow(), ended_at=None, status='ACTIVE', session_type='STUDY',
            total_duration_seconds=0, valid_duration_seconds=0, break_duration_seconds=0,
            created_at=datetime.utcnow(), updated_at=datetime.utcnow()))
    api.CAMERA_ROOMS.clear()
    student_token = bearer(ids['student'], 'STUDENT', engine, tables)['Authorization'].split(' ', 1)[1]
    guardian_token = bearer(ids['guardian'], 'GUARDIAN', engine, tables)['Authorization'].split(' ', 1)[1]

    # Origin check: untrusted origin rejected, localhost/127.0.0.1 Vite origins accepted.
    with pytest.raises(WebSocketDisconnect):
        with client.websocket_connect(
            f'/api/v1/live-camera/camera-session-replace?token={student_token}',
            headers={'Origin': 'https://evil.example'},
        ):
            pass

    with client.websocket_connect(
        f'/api/v1/live-camera/camera-session-replace?token={student_token}',
        headers={'Origin': 'http://localhost:5173'},
    ) as student_ws1:
        assert student_ws1.receive_json()['type'] == 'joined'
        student_ws1.send_json({'type': 'consent', 'payload': {'granted': True}})
        assert student_ws1.receive_json()['state'] == 'CONNECTING'
        student_ws1.send_json({'type': 'pause', 'payload': {}})
        assert student_ws1.receive_json()['state'] == 'PAUSED'

        # Guardian late-joins while Student is PAUSED -> receives PAUSED state & publisher_present=True.
        with client.websocket_connect(
            f'/api/v1/live-camera/camera-session-replace?token={guardian_token}',
            headers={'Origin': 'http://127.0.0.1:5173'},
        ) as guardian_ws1:
            g1_joined = guardian_ws1.receive_json()
            assert g1_joined['type'] == 'joined'
            assert g1_joined['state'] == 'PAUSED'
            assert g1_joined['consent'] is True
            assert g1_joined['publisher_present'] is True
            assert g1_joined['peers'] == ['STUDENT']
            assert student_ws1.receive_json() == {'type': 'peer_joined', 'role': 'GUARDIAN'}

            # Guardian reconnects overlapping with old Guardian socket -> clean replacement, no peer_disconnected.
            with client.websocket_connect(f'/api/v1/live-camera/camera-session-replace?token={guardian_token}') as guardian_ws2:
                g2_joined = guardian_ws2.receive_json()
                assert g2_joined['type'] == 'joined' and g2_joined['state'] == 'PAUSED'
                assert student_ws1.receive_json() == {'type': 'peer_joined', 'role': 'GUARDIAN'}

                # Student reconnects overlapping with old Student socket -> replaces Student1 cleanly.
                with client.websocket_connect(f'/api/v1/live-camera/camera-session-replace?token={student_token}') as student_ws2:
                    s2_joined = student_ws2.receive_json()
                    assert s2_joined['type'] == 'joined'
                    assert s2_joined['viewer_present'] is True
                    assert s2_joined['peers'] == ['GUARDIAN']
                    assert s2_joined['consent'] is False
                    assert student_ws2.receive_json() == {'type': 'peer_joined', 'role': 'GUARDIAN'}
                    assert guardian_ws2.receive_json() == {'type': 'peer_joined', 'role': 'STUDENT'}

                    # New Student grants consent, sends offer, and new Guardian answers.
                    student_ws2.send_json({'type': 'consent', 'payload': {'granted': True}})
                    assert student_ws2.receive_json()['state'] == 'CONNECTING'
                    assert guardian_ws2.receive_json()['state'] == 'CONNECTING'

                    student_ws2.send_json({'type': 'offer', 'payload': {'sdp': 'v=0\r\no=- 2 1 IN IP4 127.0.0.1\r\n'}})
                    assert guardian_ws2.receive_json()['type'] == 'offer'
                    guardian_ws2.send_json({'type': 'answer', 'payload': {'sdp': 'v=0\r\na=reconnected\r\n'}})
                    ans = student_ws2.receive_json()
                    assert ans['type'] == 'answer' and 'reconnected' in ans['sdp']

                    # Student ends camera mid-session while Guardian stays connected, then re-enables camera.
                    student_ws2.send_json({'type': 'end', 'payload': {}})
                    assert student_ws2.receive_json()['state'] == 'ENDED'
                    assert guardian_ws2.receive_json()['state'] == 'ENDED'

                # Guardian still connected; Student re-enables camera in the same active study session.
                with client.websocket_connect(f'/api/v1/live-camera/camera-session-replace?token={student_token}') as student_ws3:
                    s3_joined = student_ws3.receive_json()
                    assert s3_joined['type'] == 'joined'
                    assert s3_joined['state'] == 'DISABLED'
                    assert s3_joined['viewer_present'] is True
                    assert student_ws3.receive_json() == {'type': 'peer_joined', 'role': 'GUARDIAN'}
                    # Guardian sees peer_disconnected from student_ws2 (or peer_joined from student_ws3); drain to verify consent works.
                    student_ws3.send_json({'type': 'consent', 'payload': {'granted': True}})
                    assert student_ws3.receive_json()['state'] == 'CONNECTING'
    assert 'camera-session-replace' not in api.CAMERA_ROOMS


def test_linked_student_can_read_quiz_without_answer_key(isolated_client):
    client, ids, engine, tables = isolated_client
    with engine.begin() as conn:
        conn.execute(insert(tables['learning_tasks']).values(
            id='task-1', student_id=ids['student'], created_by=ids['guardian'], title='My task',
            priority='MEDIUM', status='TODO', created_at=datetime.utcnow(), updated_at=datetime.utcnow()))
        conn.execute(insert(tables['quizzes']).values(
            id='quiz-1', task_id='task-1', created_by=ids['guardian'], title='My quiz', question_count=1,
            passing_score=70, max_attempts=2, is_mandatory=True, is_active=True, created_at=datetime.utcnow()))
        conn.execute(insert(tables['questions']).values(
            id='question-1', quiz_id='quiz-1', question_text='One plus one?', question_type='MULTIPLE_CHOICE',
            points=1, sort_order=0, created_at=datetime.utcnow()))
        conn.execute(insert(tables['question_options']).values(
            id='option-1', question_id='question-1', option_text='2', option_label='A',
            is_correct=True, sort_order=0))
    response = client.get('/api/v1/quizzes/quiz-1', headers=bearer(ids['student'], 'STUDENT', engine, tables))
    assert response.status_code == 200
    option = response.json()['questions'][0]['options'][0]
    assert option['option_text'] == '2'
    assert 'is_correct' not in option


def test_login_with_invalid_token_is_401(isolated_client):
    client, _, _, _ = isolated_client
    assert client.get('/api/v1/auth/me', headers={'Authorization': 'Bearer not-a-jwt'}).status_code == 401


def test_refresh_rotates_and_reuse_revokes_active_session(isolated_client):
    client, ids, engine, tables = isolated_client
    with engine.begin() as conn:
        conn.execute(tables['users'].update().where(tables['users'].c.id == ids['student']).values(
            password_hash=api.ph.hash('correct horse battery')))
    login = client.post('/api/v1/auth/login', json={'username': 'student', 'password': 'correct horse battery'})
    assert login.status_code == 200
    old_refresh = client.cookies.get(api.REFRESH_COOKIE)
    assert old_refresh
    old_access = login.json()['access_token']
    assert client.get('/api/v1/auth/me', headers={'Authorization': f'Bearer {old_access}'}).status_code == 200

    rotated = client.post('/api/v1/auth/refresh')
    assert rotated.status_code == 200
    new_refresh = client.cookies.get(api.REFRESH_COOKIE)
    new_access = rotated.json()['access_token']
    assert new_refresh and new_refresh != old_refresh
    assert client.get('/api/v1/auth/me', headers={'Authorization': f'Bearer {old_access}'}).status_code == 401
    assert client.get('/api/v1/auth/me', headers={'Authorization': f'Bearer {new_access}'}).status_code == 200

    client.cookies.set(api.REFRESH_COOKIE, old_refresh, path='/api/v1/auth')
    reuse = client.post('/api/v1/auth/refresh')
    assert reuse.status_code == 401
    assert client.get('/api/v1/auth/me', headers={'Authorization': f'Bearer {new_access}'}).status_code == 401
    with engine.connect() as conn:
        rows = conn.execute(select(tables['user_sessions']).where(
            tables['user_sessions'].c.user_id == ids['student'])).mappings().all()
    assert rows and all(row['revoked_at'] is not None for row in rows)


def test_logout_revokes_current_access_session(isolated_client):
    client, ids, engine, tables = isolated_client
    with engine.begin() as conn:
        conn.execute(tables['users'].update().where(tables['users'].c.id == ids['student']).values(
            password_hash=api.ph.hash('correct horse battery')))
    login = client.post('/api/v1/auth/login', json={'username': 'student', 'password': 'correct horse battery'})
    assert login.status_code == 200
    access = login.json()['access_token']
    assert client.post('/api/v1/auth/logout', headers={'Authorization': f'Bearer {access}'}).status_code == 200
    assert client.get('/api/v1/auth/me', headers={'Authorization': f'Bearer {access}'}).status_code == 401


def test_ai_provider_real_http_headers_url_and_timeout(monkeypatch):
    import asyncio
    import httpx
    from app.services import ai as ai_service

    monkeypatch.setattr(ai_service.settings, 'ai_api_key', 'sk_test_dummy')
    monkeypatch.setattr(ai_service.settings, 'ai_base_url', 'https://api.example.com/v1/')
    monkeypatch.setattr(ai_service.settings, 'ai_model', 'gpt-test')

    captured = {}
    real_async_client = httpx.AsyncClient

    def handler(request: httpx.Request) -> httpx.Response:
        captured['url'] = str(request.url)
        captured['auth'] = request.headers.get('authorization')
        return httpx.Response(200, json={'choices': [{'message': {'content': '  ok  '}}]})

    def fake_async_client(*args, **kwargs):
        captured['timeout'] = kwargs.get('timeout')
        return real_async_client(transport=httpx.MockTransport(handler), **kwargs)

    monkeypatch.setattr(ai_service.httpx, 'AsyncClient', fake_async_client)
    provider = ai_service.AIProvider()
    result = asyncio.run(provider.complete([{'role': 'user', 'content': 'hi'}]))

    assert result == 'ok'
    assert captured['url'] == 'https://api.example.com/v1/chat/completions'
    assert captured['auth'] == 'Bearer sk_test_dummy'
    assert captured['timeout'] == httpx.Timeout(30, connect=5)


def test_ai_provider_error_mappings(monkeypatch):
    import asyncio
    import httpx
    import pytest
    from app.services import ai as ai_service

    monkeypatch.setattr(ai_service.settings, 'ai_api_key', 'sk_test_dummy')
    monkeypatch.setattr(ai_service.settings, 'ai_base_url', 'https://api.example.com/v1')
    monkeypatch.setattr(ai_service.settings, 'ai_model', 'gpt-test')

    real_async_client = httpx.AsyncClient

    def run_with_handler(handler):
        def fake_async_client(*args, **kwargs):
            return real_async_client(transport=httpx.MockTransport(handler), **kwargs)

        monkeypatch.setattr(ai_service.httpx, 'AsyncClient', fake_async_client)
        provider = ai_service.AIProvider()
        return asyncio.run(provider.complete([{'role': 'user', 'content': 'hi'}]))

    def timeout_handler(request: httpx.Request) -> httpx.Response:
        raise httpx.ReadTimeout('timed out', request=request)

    with pytest.raises(ai_service.AITimeout):
        run_with_handler(timeout_handler)

    with pytest.raises(ai_service.AIRateLimitError):
        run_with_handler(lambda req: httpx.Response(429, json={'error': 'rate limit'}))

    with pytest.raises(ai_service.AIProviderError):
        run_with_handler(lambda req: httpx.Response(500, json={'error': 'server error'}))

    with pytest.raises(ai_service.AIProviderError):
        run_with_handler(lambda req: httpx.Response(200, json={'choices': [{'message': {'content': '   '}}]}))

    with pytest.raises(ai_service.AIProviderError):
        run_with_handler(lambda req: httpx.Response(200, content=b'not-json'))



def test_production_requires_non_placeholder_jwt_secret():
    with pytest.raises(ValueError):
        Settings(_env_file=None, app_env='production')
    with pytest.raises(ValueError):
        Settings(_env_file=None, app_env='production', jwt_secret='replace-with-a-unique-random-secret-of-at-least-32-characters')


def test_development_secret_is_ephemeral_not_a_static_default():
    first = Settings(_env_file=None, app_env='development')
    second = Settings(_env_file=None, app_env='development')
    assert first.jwt_secret and len(first.jwt_secret) >= 32
    assert first.jwt_secret != second.jwt_secret


def test_login_rate_limit_blocks_repeated_failures(isolated_client):
    client, _, _, _ = isolated_client
    api._login_failures.clear()
    api._login_blocks.clear()
    for _ in range(api.LOGIN_MAX_FAILURES):
        response = client.post('/api/v1/auth/login', json={'username': 'student', 'password': 'wrong'})
        assert response.status_code == 401
    blocked = client.post('/api/v1/auth/login', json={'username': 'student', 'password': 'wrong'})
    assert blocked.status_code == 429


def test_topic_list_is_scoped_and_guardian_cannot_create_under_foreign_subject(isolated_client):
    client, ids, engine, tables = isolated_client
    student_headers = bearer(ids['student'], 'STUDENT', engine, tables)
    listed = client.get('/api/v1/topics', headers=student_headers)
    assert listed.status_code == 200
    assert [row['id'] for row in listed.json()] == [ids['topic']]
    guardian_headers = bearer(ids['guardian'], 'GUARDIAN', engine, tables)
    denied = client.post('/api/v1/topics', headers=guardian_headers, json={
        'data': {'subject_id': ids['other_subject'], 'name': 'Unrelated topic'}
    })
    assert denied.status_code == 404
    created = client.post('/api/v1/topics', headers=guardian_headers, json={
        'data': {'subject_id': ids['subject'], 'name': 'Geometry', 'difficulty': 'MEDIUM'}
    })
    assert created.status_code == 200
    assert created.json()['subject_id'] == ids['subject']


def test_subject_archive_hides_it_from_student_collection(isolated_client):
    client, ids, engine, tables = isolated_client
    guardian_headers = bearer(ids['guardian'], 'GUARDIAN', engine, tables)
    response = client.delete(f"/api/v1/subjects/{ids['subject']}", headers=guardian_headers)
    assert response.status_code == 200
    listed = client.get('/api/v1/subjects', headers=bearer(ids['student'], 'STUDENT', engine, tables))
    assert all(row['id'] != ids['subject'] for row in listed.json())
    with engine.connect() as conn:
        assert conn.execute(select(tables['subjects'].c.is_active).where(
            tables['subjects'].c.id == ids['subject'])).scalar_one() is False


def test_student_cannot_patch_guardian_subject(isolated_client):
    client, ids, engine, tables = isolated_client
    response = client.patch(f"/api/v1/subjects/{ids['subject']}",
        headers=bearer(ids['student'], 'STUDENT', engine, tables), json={'data': {'name': 'Changed'}})
    assert response.status_code == 403


def test_guardian_schedule_patch_normalizes_timezone_and_rejects_inverted_range(isolated_client):
    client, ids, engine, tables = isolated_client
    headers = bearer(ids['guardian'], 'GUARDIAN', engine, tables)
    response = client.patch(f"/api/v1/schedules/{ids['schedule']}", headers=headers, json={'data': {
        'start_at': '2026-11-20T10:00:00+07:00', 'end_at': '2026-11-20T11:00:00+07:00'
    }})
    assert response.status_code == 200
    assert response.json()['start_at'].startswith('2026-11-20T03:00:00')
    invalid = client.patch(f"/api/v1/schedules/{ids['schedule']}", headers=headers, json={'data': {
        'start_at': '2026-11-20T14:00:00+07:00', 'end_at': '2026-11-20T13:00:00+07:00'
    }})
    assert invalid.status_code == 422


def test_student_cannot_read_unlinked_subject_detail(isolated_client):
    client, ids, engine, tables = isolated_client
    response = client.get(f"/api/v1/subjects/{ids['other_subject']}",
        headers=bearer(ids['student'], 'STUDENT', engine, tables))
    assert response.status_code == 404


def test_topic_parent_update_cannot_create_cycle(isolated_client):
    client, ids, engine, tables = isolated_client
    with engine.begin() as conn:
        conn.execute(insert(tables['topics']).values(
            id='topic-child', subject_id=ids['subject'], parent_topic_id=ids['topic'], name='Child'))
    response = client.patch(f"/api/v1/topics/{ids['topic']}",
        headers=bearer(ids['guardian'], 'GUARDIAN', engine, tables),
        json={'data': {'parent_topic_id': 'topic-child'}})
    assert response.status_code == 422


def test_auth_audit_records_do_not_contain_tokens_or_passwords(isolated_client):
    client, ids, engine, tables = isolated_client
    with engine.begin() as conn:
        conn.execute(tables['users'].update().where(tables['users'].c.id == ids['student']).values(
            password_hash=api.ph.hash('never-log-this-password')))
    login = client.post('/api/v1/auth/login', json={'username': 'student', 'password': 'never-log-this-password'})
    assert login.status_code == 200
    with engine.connect() as conn:
        row = conn.execute(select(tables['audit_logs']).where(
            tables['audit_logs'].c.user_id == ids['student'])).mappings().one()
    assert row['action'] == 'LOGIN_SUCCEEDED'
    assert row['old_values'] is None and row['new_values'] is None
    assert login.json()['access_token'] not in str(dict(row))
    assert 'never-log-this-password' not in str(dict(row))


def test_ai_provider_real_http_headers_url_timeout_and_errors(monkeypatch):
    import asyncio
    import httpx
    from app.services import ai as ai_mod

    captured = {}

    class FakeAsyncClient:
        def __init__(self, *args, **kwargs):
            captured['timeout'] = kwargs.get('timeout')
            self._transport = captured['transport']

        async def __aenter__(self):
            return self

        async def __aexit__(self, exc_type, exc, tb):
            return False

        async def post(self, url, headers=None, json=None):
            captured['url'] = url
            captured['headers'] = headers
            captured['json'] = json
            req = httpx.Request('POST', url, headers=headers, json=json)
            resp = await self._transport.handle_async_request(req)
            resp.request = req
            return resp

    monkeypatch.setattr(ai_mod.httpx, 'AsyncClient', FakeAsyncClient)
    provider = ai_mod.AIProvider()
    provider.key = 'sk_test_dummy'
    provider.base = 'https://api.example.test/v1/'
    provider.model = 'gpt-test'

    # 1. Valid response: verify URL, Bearer header, 5s connect / 30s read timeout
    captured['transport'] = httpx.MockTransport(
        lambda request: httpx.Response(200, json={'choices': [{'message': {'content': '  ok  '}}]})
    )
    result = asyncio.run(provider.complete([{'role': 'user', 'content': 'hi'}]))
    assert result == 'ok'
    assert captured['url'] == 'https://api.example.test/v1/chat/completions'
    assert captured['headers'] == {'Authorization': 'Bearer sk_test_dummy'}
    assert captured['timeout'].connect == 5
    assert captured['timeout'].read == 30

    # 2. Timeout -> AITimeout
    def raise_timeout(request):
        raise httpx.ReadTimeout('timed out', request=request)

    captured['transport'] = httpx.MockTransport(raise_timeout)
    with pytest.raises(ai_mod.AITimeout):
        asyncio.run(provider.complete([{'role': 'user', 'content': 'hi'}]))

    # 3. 429 -> AIRateLimitError
    captured['transport'] = httpx.MockTransport(
        lambda request: httpx.Response(429, json={'error': 'rate limit'})
    )
    with pytest.raises(ai_mod.AIRateLimitError):
        asyncio.run(provider.complete([{'role': 'user', 'content': 'hi'}]))

    # 4. 500 -> AIProviderError
    captured['transport'] = httpx.MockTransport(
        lambda request: httpx.Response(500, json={'error': 'server error'})
    )
    with pytest.raises(ai_mod.AIProviderError):
        asyncio.run(provider.complete([{'role': 'user', 'content': 'hi'}]))

    # 5. Empty content -> AIProviderError
    captured['transport'] = httpx.MockTransport(
        lambda request: httpx.Response(200, json={'choices': [{'message': {'content': '   '}}]})
    )
    with pytest.raises(ai_mod.AIProviderError):
        asyncio.run(provider.complete([{'role': 'user', 'content': 'hi'}]))

    # 6. Invalid JSON -> AIProviderError
    captured['transport'] = httpx.MockTransport(
        lambda request: httpx.Response(200, content=b'not-json', headers={'content-type': 'application/json'})
    )
    with pytest.raises(ai_mod.AIProviderError):
        asyncio.run(provider.complete([{'role': 'user', 'content': 'hi'}]))


def test_guardian_schedule_crud_normalization_overlap_and_archive(isolated_client):
    client, ids, engine, tables = isolated_client
    guardian = bearer(ids['guardian'], 'GUARDIAN', engine, tables)

    # Create with whitespace and +07:00 timezone -> normalized to UTC and trimmed
    created = client.post('/api/v1/schedules', headers=guardian, json={'data': {
        'student_id': ids['student'],
        'subject_id': ids['subject'],
        'title': '  Algebra Review  ',
        'location': '  Room B202  ',
        'start_at': '2026-12-10T10:00:00+07:00',
        'end_at': '2026-12-10T12:00:00+07:00',
    }})
    assert created.status_code == 200
    body = created.json()
    schedule_id = body['id']
    assert body['title'] == 'Algebra Review'
    assert body['location'] == 'Room B202'
    assert body['start_at'].startswith('2026-12-10T03:00:00')
    assert body['end_at'].startswith('2026-12-10T05:00:00')

    # Reject inverted range on create
    inverted = client.post('/api/v1/schedules', headers=guardian, json={'data': {
        'student_id': ids['student'],
        'title': 'Invalid',
        'start_at': '2026-12-10T14:00:00+07:00',
        'end_at': '2026-12-10T13:00:00+07:00',
    }})
    assert inverted.status_code == 422
    assert inverted.json()['error']['code'] == 'SCHEDULE_INVALID_TIME'

    # Reject overlapping slot on create -> 409 SCHEDULE_CONFLICT
    overlap = client.post('/api/v1/schedules', headers=guardian, json={'data': {
        'student_id': ids['student'],
        'title': 'Overlapping Physics',
        'start_at': '2026-12-10T11:00:00+07:00',
        'end_at': '2026-12-10T13:00:00+07:00',
    }})
    assert overlap.status_code == 409
    assert overlap.json()['error']['code'] == 'SCHEDULE_CONFLICT'

    # Back-to-back slot is allowed (end == next start)
    adjacent = client.post('/api/v1/schedules', headers=guardian, json={'data': {
        'student_id': ids['student'],
        'title': 'Adjacent Chemistry',
        'start_at': '2026-12-10T12:00:00+07:00',
        'end_at': '2026-12-10T13:00:00+07:00',
    }})
    assert adjacent.status_code == 200
    adjacent_id = adjacent.json()['id']

    # Patching adjacent to overlap first schedule -> 409 SCHEDULE_CONFLICT
    patch_conflict = client.patch(f'/api/v1/schedules/{adjacent_id}', headers=guardian, json={'data': {
        'start_at': '2026-12-10T11:30:00+07:00',
    }})
    assert patch_conflict.status_code == 409
    assert patch_conflict.json()['error']['code'] == 'SCHEDULE_CONFLICT'

    # Read list, detail, month view, and archive
    listed = client.get('/api/v1/schedules', headers=guardian)
    assert listed.status_code == 200
    assert any(item['id'] == schedule_id for item in listed.json())

    detail = client.get(f'/api/v1/schedules/{schedule_id}', headers=guardian)
    assert detail.status_code == 200
    assert detail.json()['title'] == 'Algebra Review'

    month_view = client.get('/api/v1/schedules/view', headers=guardian, params={
        'date': '2026-12-10', 'view': 'month', 'student_id': ids['student'],
    })
    assert month_view.status_code == 200
    assert any(item['id'] == schedule_id for item in month_view.json()['rows'])

    archived = client.delete(f'/api/v1/schedules/{schedule_id}', headers=guardian)
    assert archived.status_code == 200
    assert archived.json()['status'] == 'ARCHIVED'
    assert client.get(f'/api/v1/schedules/{schedule_id}', headers=guardian).status_code == 404


def test_timetable_parse_file_formats_duplicates_and_415_unsupported(isolated_client):
    import io
    import openpyxl
    from docx import Document
    from pypdf import PdfWriter

    client, ids, engine, tables = isolated_client
    guardian = bearer(ids['guardian'], 'GUARDIAN', engine, tables)

    # 1. Unsupported image/file upload -> 415 FILE_TYPE_NOT_ALLOWED
    gif_res = client.post(
        '/api/v1/timetable/parse-file',
        headers=guardian,
        params={'student_id': ids['student']},
        files={'file': ('timetable.gif', b'GIF89a\x01\x00\x01\x00\x00\x00\x00;', 'image/gif')},
    )
    assert gif_res.status_code == 415
    assert gif_res.json()['error']['code'] == 'FILE_TYPE_NOT_ALLOWED'

    # 2. CSV with valid row + inverted time error + duplicate/overlap detection
    csv_body = (
        'title,weekday,start,end,location\n'
        '  Math  ,Thứ 2,07:00,09:00,  Room 101  \n'
        'Overlap Math,Thứ 2,08:00,09:30,Room 102\n'
        'Broken Time,Thứ 3,10:00,09:00,Room 103\n'
    ).encode('utf-8')
    csv_res = client.post(
        '/api/v1/timetable/parse-file',
        headers=guardian,
        params={'student_id': ids['student']},
        files={'file': ('schedule.csv', csv_body, 'text/csv')},
    )
    assert csv_res.status_code == 200
    csv_data = csv_res.json()
    assert csv_data['ready_count'] == 1
    assert csv_data['duplicate_count'] == 1
    assert len(csv_data['errors']) == 1
    assert csv_data['rows'][0]['title'] == 'Math'
    assert csv_data['rows'][0]['location'] == 'Room 101'
    assert csv_data['rows'][0]['status'] == 'ready'
    assert csv_data['rows'][1]['status'] == 'duplicate'

    # 3. XLSX
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.append(['title', 'weekday', 'start', 'end', 'location'])
    ws.append(['Physics', 'Thứ 4', '13:30', '15:00', 'Lab 2'])
    xlsx_buf = io.BytesIO()
    wb.save(xlsx_buf)
    xlsx_res = client.post(
        '/api/v1/timetable/parse-file',
        headers=guardian,
        params={'student_id': ids['student']},
        files={'file': ('schedule.xlsx', xlsx_buf.getvalue(), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')},
    )
    assert xlsx_res.status_code == 200
    assert xlsx_res.json()['ready_count'] == 1
    assert xlsx_res.json()['rows'][0]['title'] == 'Physics'

    # 4. TXT
    txt_res = client.post(
        '/api/v1/timetable/parse-file',
        headers=guardian,
        params={'student_id': ids['student']},
        files={'file': ('schedule.txt', 'Thứ 5 học Văn từ 09:00 đến 10:30 tại phòng C1'.encode('utf-8'), 'text/plain')},
    )
    assert txt_res.status_code == 200
    assert txt_res.json()['ready_count'] == 1
    assert txt_res.json()['rows'][0]['title'] == 'Văn'

    # 5. DOCX
    doc = Document()
    doc.add_paragraph('Thứ 6 học Anh từ 15:00 đến 16:30 tại phòng D4')
    doc_buf = io.BytesIO()
    doc.save(doc_buf)
    docx_res = client.post(
        '/api/v1/timetable/parse-file',
        headers=guardian,
        params={'student_id': ids['student']},
        files={'file': ('schedule.docx', doc_buf.getvalue(), 'application/vnd.openxmlformats-officedocument.wordprocessingml.document')},
    )
    assert docx_res.status_code == 200
    assert docx_res.json()['ready_count'] == 1
    assert docx_res.json()['rows'][0]['title'] == 'Anh'

    # 6. Text PDF vs scanned/empty PDF (no fake OCR)
    text_pdf = (
        b'%PDF-1.4\n1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n'
        b'2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n'
        b'3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >> endobj\n'
        b'4 0 obj << /Length 68 >> stream\nBT /F1 12 Tf 72 720 Td (Thu 2 hoc Toan tu 08:00 den 09:30 phong A101) Tj ET\nendstream endobj\n'
        b'5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj\n'
        b'xref\n0 6\n0000000000 65535 f \n0000000009 00000 n \n0000000058 00000 n \n0000000115 00000 n \n0000000241 00000 n \n0000000359 00000 n \n'
        b'trailer << /Size 6 /Root 1 0 R >>\nstartxref\n429\n%%EOF'
    )
    pdf_res = client.post(
        '/api/v1/timetable/parse-file',
        headers=guardian,
        params={'student_id': ids['student']},
        files={'file': ('schedule.pdf', text_pdf, 'application/pdf')},
    )
    assert pdf_res.status_code == 200
    assert pdf_res.json()['ready_count'] == 1

    blank_writer = PdfWriter()
    blank_writer.add_blank_page(width=200, height=200)
    blank_pdf = io.BytesIO()
    blank_writer.write(blank_pdf)
    scanned_res = client.post(
        '/api/v1/timetable/parse-file',
        headers=guardian,
        params={'student_id': ids['student']},
        files={'file': ('scanned.pdf', blank_pdf.getvalue(), 'application/pdf')},
    )
    assert scanned_res.status_code == 200
    assert scanned_res.json()['ready_count'] == 0
    assert len(scanned_res.json()['errors']) == 1

    # 7. Import skips overlapping/duplicate rows cleanly
    import_res = client.post('/api/v1/timetable/import', headers=guardian, json={
        'student_id': ids['student'],
        'rows': [
            {'date': '2026-12-15', 'title': 'Math', 'start_at': '07:00', 'end_at': '09:00', 'location': 'R1'},
            {'date': '2026-12-15', 'title': 'Overlap Math', 'start_at': '08:00', 'end_at': '09:30', 'location': 'R2'},
        ],
    })
    assert import_res.status_code == 200
    assert import_res.json()['created'] == 1
    assert import_res.json()['skipped'] == 1


def test_schedule_and_timetable_rbac_boundaries(isolated_client):
    client, ids, engine, tables = isolated_client
    guardian = bearer(ids['guardian'], 'GUARDIAN', engine, tables)
    student = bearer(ids['student'], 'STUDENT', engine, tables)

    # Student cannot create, patch, archive, parse-file, or import
    assert client.post('/api/v1/schedules', headers=student, json={'data': {
        'title': 'Self', 'start_at': '2026-12-12T08:00:00Z', 'end_at': '2026-12-12T09:00:00Z',
    }}).status_code == 403
    assert client.patch(f"/api/v1/schedules/{ids['schedule']}", headers=student, json={'data': {'title': 'Hack'}}).status_code == 403
    assert client.delete(f"/api/v1/schedules/{ids['schedule']}", headers=student).status_code == 403
    assert client.post(
        '/api/v1/timetable/parse-file',
        headers=student,
        files={'file': ('s.txt', b'Thu 2 hoc Toan tu 07:00 den 08:00', 'text/plain')},
    ).status_code == 403
    assert client.post('/api/v1/timetable/import', headers=student, json={
        'rows': [{'date': '2026-12-12', 'title': 'Toan', 'start_at': '07:00', 'end_at': '08:00'}],
    }).status_code == 403

    # Student cannot read unlinked student's schedule or query foreign student_id
    assert client.get(f"/api/v1/schedules/{ids['other_schedule']}", headers=student).status_code == 404
    assert client.get('/api/v1/schedules/view', headers=student, params={
        'date': '2026-12-12', 'student_id': ids['other_student'],
    }).status_code == 403
    assert client.post('/api/v1/timetable/parse-text', headers=student, json={
        'student_id': ids['other_student'], 'text': 'Thu 2 hoc Toan tu 07:00 den 08:00',
    }).status_code == 403

    # Guardian cannot target unlinked student even when Guardian has 1 linked student
    assert client.get('/api/v1/schedules/view', headers=guardian, params={
        'date': '2026-12-12', 'student_id': ids['other_student'],
    }).status_code == 403
    assert client.post('/api/v1/schedules', headers=guardian, json={'data': {
        'student_id': ids['other_student'], 'title': 'Other',
        'start_at': '2026-12-12T08:00:00Z', 'end_at': '2026-12-12T09:00:00Z',
    }}).status_code == 403
    assert client.post('/api/v1/timetable/import', headers=guardian, json={
        'student_id': ids['other_student'],
        'rows': [{'date': '2026-12-12', 'title': 'Toan', 'start_at': '07:00', 'end_at': '08:00'}],
    }).status_code == 403
    assert client.get(f"/api/v1/schedules/{ids['other_schedule']}", headers=guardian).status_code == 404
    assert client.patch(f"/api/v1/schedules/{ids['other_schedule']}", headers=guardian, json={'data': {'title': 'Hack'}}).status_code == 404
    assert client.delete(f"/api/v1/schedules/{ids['other_schedule']}", headers=guardian).status_code == 404


def test_guardian_quiz_crud_attempt_scoring_pending_review_and_archive(isolated_client, monkeypatch):
    client, ids, engine, tables = isolated_client
    guardian = bearer(ids['guardian'], 'GUARDIAN', engine, tables)
    student = bearer(ids['student'], 'STUDENT', engine, tables)

    # Simulate TiDB quizzes table without updated_at column
    quizzes_without_updated_at = Table(
        'quizzes_no_updated', MetaData(),
        *[c.copy() for c in tables['quizzes'].columns if c.name != 'updated_at'],
    )
    quizzes_without_updated_at.name = 'quizzes'
    original_tbl = api.tbl
    monkeypatch.setattr(
        api,
        'tbl',
        lambda name: quizzes_without_updated_at if name == 'quizzes' else original_tbl(name),
    )

    # 1. Guardian creates a mixed quiz (objective + free-response)
    create_res = client.post('/api/v1/quizzes', headers=guardian, json={
        'title': 'Algebra Checkpoint',
        'description': 'Linear equations and reasoning',
        'student_id': ids['student'],
        'subject_id': ids['subject'],
        'difficulty': 'MEDIUM',
        'passing_score': 50,
        'max_attempts': 2,
        'questions': [
            {
                'question_text': 'Solve x + 2 = 5',
                'question_type': 'MULTIPLE_CHOICE',
                'points': 2,
                'options': [
                    {'option_text': '2', 'option_label': 'A', 'is_correct': False},
                    {'option_text': '3', 'option_label': 'B', 'is_correct': True},
                ],
            },
            {
                'question_text': 'Explain your steps',
                'question_type': 'SHORT_ANSWER',
                'points': 2,
                'options': [],
            },
        ],
    })
    assert create_res.status_code == 200
    created = create_res.json()
    quiz_id = created['id']
    assert created['title'] == 'Algebra Checkpoint'
    assert created['question_count'] == 2
    assert created['questions'][0]['options'][1]['is_correct'] is True

    # 2. Student reads quiz list and quiz detail without answer key
    list_res = client.get('/api/v1/quizzes', headers=student)
    assert list_res.status_code == 200
    assert any(q['id'] == quiz_id for q in list_res.json())

    student_quiz = client.get(f'/api/v1/quizzes/{quiz_id}', headers=student)
    assert student_quiz.status_code == 200
    sq_data = student_quiz.json()
    assert 'is_correct' not in sq_data['questions'][0]['options'][0]
    assert 'is_correct' not in sq_data['questions'][0]['options'][1]
    assert 'explanation' not in sq_data['questions'][0]

    # 3. Student starts and submits attempt -> objective scored + pending_review
    start_res = client.post(f'/api/v1/quizzes/{quiz_id}/attempts', headers=student, json={})
    assert start_res.status_code == 200
    attempt_id = start_res.json()['id']

    mc_q = sq_data['questions'][0]
    fr_q = sq_data['questions'][1]
    correct_opt = next(o for o in mc_q['options'] if o['option_text'] == '3')
    submit_res = client.post(f'/api/v1/quiz-attempts/{attempt_id}/submit', headers=student, json={
        'answers': [
            {'question_id': mc_q['id'], 'selected_option_id': correct_opt['id']},
            {'question_id': fr_q['id'], 'answer_text': 'Subtract 2 from both sides'},
        ],
    })
    assert submit_res.status_code == 200
    sub_data = submit_res.json()
    assert sub_data['score'] == 50.0
    assert sub_data['correct_count'] == 1
    assert sub_data['total_count'] == 2
    assert sub_data['pending_review'] is True
    assert sub_data['passed'] is None
    assert 'review' in (sub_data['note'] or '').lower()

    # 4. Guardian views quiz attempts
    attempts_res = client.get(f'/api/v1/quizzes/{quiz_id}/attempts', headers=guardian)
    assert attempts_res.status_code == 200
    attempts_list = attempts_res.json()['attempts']
    assert len(attempts_list) == 1
    assert attempts_list[0]['id'] == attempt_id
    assert attempts_list[0]['score'] == 50.0

    # 5. Guardian patches quiz (respecting no updated_at column)
    patch_res = client.patch(f'/api/v1/quizzes/{quiz_id}', headers=guardian, json={
        'data': {'title': 'Algebra Checkpoint v2', 'passing_score': 60},
    })
    assert patch_res.status_code == 200
    assert patch_res.json()['title'] == 'Algebra Checkpoint v2'
    assert patch_res.json()['passing_score'] == 60.0

    # 6. Objective-only quiz with max_attempts=1 enforces limit and auto-grades passed
    obj_res = client.post('/api/v1/quizzes', headers=guardian, json={
        'title': 'Quick Check',
        'student_id': ids['student'],
        'passing_score': 70,
        'max_attempts': 1,
        'questions': [{
            'question_text': '2 + 2 = ?',
            'question_type': 'MULTIPLE_CHOICE',
            'points': 1,
            'options': [
                {'option_text': '4', 'is_correct': True},
                {'option_text': '5', 'is_correct': False},
            ],
        }],
    })
    assert obj_res.status_code == 200
    obj_id = obj_res.json()['id']
    a1 = client.post(f'/api/v1/quizzes/{obj_id}/attempts', headers=student, json={})
    assert a1.status_code == 200
    obj_q = obj_res.json()['questions'][0]
    s1 = client.post(f"/api/v1/quiz-attempts/{a1.json()['id']}/submit", headers=student, json={
        'answers': [{'question_id': obj_q['id'], 'selected_option_id': obj_q['options'][0]['id']}],
    })
    assert s1.status_code == 200
    assert s1.json()['passed'] is True
    assert s1.json()['pending_review'] is False
    assert client.post(f'/api/v1/quizzes/{obj_id}/attempts', headers=student, json={}).status_code == 409

    # 7. Guardian archives quiz -> hidden from list, get, and attempts
    del_res = client.delete(f'/api/v1/quizzes/{quiz_id}', headers=guardian)
    assert del_res.status_code == 200
    assert del_res.json()['status'] == 'ARCHIVED'
    assert all(q['id'] != quiz_id for q in client.get('/api/v1/quizzes', headers=student).json())
    assert client.get(f'/api/v1/quizzes/{quiz_id}', headers=student).status_code == 404
    assert client.post(f'/api/v1/quizzes/{quiz_id}/attempts', headers=student, json={}).status_code == 404


def test_quiz_management_rbac_and_validation(isolated_client):
    client, ids, engine, tables = isolated_client
    guardian = bearer(ids['guardian'], 'GUARDIAN', engine, tables)
    student = bearer(ids['student'], 'STUDENT', engine, tables)

    valid_payload = {
        'title': 'Valid Quiz',
        'questions': [{
            'question_text': 'Q1',
            'question_type': 'MULTIPLE_CHOICE',
            'options': [
                {'option_text': 'Yes', 'is_correct': True},
                {'option_text': 'No', 'is_correct': False},
            ],
        }],
    }
    # Student cannot create, patch, archive, or list attempts
    assert client.post('/api/v1/quizzes', headers=student, json=valid_payload).status_code == 403
    created = client.post('/api/v1/quizzes', headers=guardian, json=valid_payload)
    assert created.status_code == 200
    qid = created.json()['id']
    assert client.patch(f'/api/v1/quizzes/{qid}', headers=student, json={'data': {'title': 'Hack'}}).status_code == 403
    assert client.delete(f'/api/v1/quizzes/{qid}', headers=student).status_code == 403
    assert client.get(f'/api/v1/quizzes/{qid}/attempts', headers=student).status_code == 403

    # Guardian cannot target unlinked student or access other guardian's quiz
    assert client.post('/api/v1/quizzes', headers=guardian, json={
        **valid_payload, 'student_id': ids['other_student'],
    }).status_code == 403
    assert client.patch(f"/api/v1/quizzes/{ids['quiz']}", headers=guardian, json={'data': {'title': 'Hack'}}).status_code == 404
    assert client.delete(f"/api/v1/quizzes/{ids['quiz']}", headers=guardian).status_code == 404
    assert client.get(f"/api/v1/quizzes/{ids['quiz']}/attempts", headers=guardian).status_code == 404

    # Validation errors
    assert client.post('/api/v1/quizzes', headers=guardian, json={'title': 'Empty', 'questions': []}).status_code == 422
    assert client.post('/api/v1/quizzes', headers=guardian, json={
        'title': 'No Correct',
        'questions': [{
            'question_text': 'Q1',
            'question_type': 'MULTIPLE_CHOICE',
            'options': [{'option_text': 'A', 'is_correct': False}, {'option_text': 'B', 'is_correct': False}],
        }],
    }).status_code == 422


def test_analytics_real_aggregation_and_scoping(isolated_client):
    client, ids, engine, tables = isolated_client
    guardian = bearer(ids['guardian'], 'GUARDIAN', engine, tables)
    other_guardian = bearer(ids['other_guardian'], 'GUARDIAN', engine, tables)
    student = bearer(ids['student'], 'STUDENT', engine, tables)

    d1 = datetime(2026, 12, 1, 9, 0, 0)
    d2 = datetime(2026, 12, 2, 10, 0, 0)
    with engine.begin() as conn:
        # Linked student data
        conn.execute(insert(tables['study_sessions']).values(
            id='sess-a1', student_id=ids['student'], started_at=d1, ended_at=d1 + timedelta(minutes=30),
            total_duration_seconds=1800, valid_duration_seconds=1500, break_duration_seconds=300,
            status='COMPLETED', created_at=d1, updated_at=d1,
        ))
        conn.execute(insert(tables['study_sessions']).values(
            id='sess-a2', student_id=ids['student'], started_at=d2, ended_at=d2 + timedelta(minutes=20),
            total_duration_seconds=1200, valid_duration_seconds=1200, break_duration_seconds=0,
            status='COMPLETED', created_at=d2, updated_at=d2,
        ))
        conn.execute(insert(tables['learning_tasks']).values(
            id='task-a1', student_id=ids['student'], created_by=ids['guardian'], title='Done task',
            priority='MEDIUM', status='COMPLETED', completed_at=d1, is_active=True, created_at=d1, updated_at=d1,
        ))
        conn.execute(insert(tables['learning_tasks']).values(
            id='task-a2', student_id=ids['student'], created_by=ids['guardian'], title='Open task',
            priority='HIGH', status='TODO', is_active=True, created_at=d2, updated_at=d2,
        ))
        conn.execute(insert(tables['quizzes']).values(
            id='quiz-a1', task_id='task-a1', created_by=ids['guardian'], title='Analytics Quiz',
            question_count=1, passing_score=70, max_attempts=3, is_mandatory=False, is_active=True, created_at=d1,
        ))
        conn.execute(insert(tables['quiz_attempts']).values(
            id='att-a1', quiz_id='quiz-a1', student_id=ids['student'], attempt_number=1,
            score=80, correct_count=4, total_count=5, status='COMPLETED', started_at=d1, completed_at=d1,
        ))
        conn.execute(insert(tables['quiz_attempts']).values(
            id='att-a2', quiz_id='quiz-a1', student_id=ids['student'], attempt_number=2,
            score=100, correct_count=5, total_count=5, status='COMPLETED', started_at=d2, completed_at=d2,
        ))
        conn.execute(insert(tables['daily_reports']).values(
            id='dr-a1', student_id=ids['student'], report_date=d1.date(),
            total_study_seconds=1800, valid_study_seconds=1500, break_seconds=300,
            completed_tasks=1, total_tasks=2, average_quiz_score=80, generated_at=d1,
        ))

        # Foreign student data that must NEVER leak into student/guardian analytics
        conn.execute(insert(tables['study_sessions']).values(
            id='sess-foreign', student_id=ids['other_student'], started_at=d1, ended_at=d1 + timedelta(hours=2),
            total_duration_seconds=7200, valid_duration_seconds=7200, break_duration_seconds=0,
            status='COMPLETED', created_at=d1, updated_at=d1,
        ))

    res = client.get('/api/v1/analytics', headers=student)
    assert res.status_code == 200
    data = res.json()
    assert data['student_id'] == ids['student']
    s = data['summary']
    assert s['total_sessions'] == 2
    assert s['completed_sessions'] == 2
    assert s['total_study_seconds'] == 3000
    assert s['valid_study_seconds'] == 2700
    assert s['break_seconds'] == 300
    assert s['total_tasks'] == 2
    assert s['completed_tasks'] == 1
    assert s['task_completion_rate'] == 50.0
    assert s['total_quiz_attempts'] == 2
    assert s['completed_quiz_attempts'] == 2
    assert s['average_quiz_score'] == 90.0
    assert len(data['daily_reports']) == 1
    assert data['daily_reports'][0]['report_date'] == '2026-12-01'
    assert len(data['daily_breakdown']) == 2
    assert data['daily_breakdown'][0]['date'] == '2026-12-02'
    assert data['daily_breakdown'][0]['average_quiz_score'] == 100.0
    assert len(data['recent_quiz_attempts']) == 2

    # Guardian scoped to linked student
    g_res = client.get('/api/v1/analytics', headers=guardian, params={'student_id': ids['student']})
    assert g_res.status_code == 200
    assert g_res.json()['summary']['total_study_seconds'] == 3000

    # Strict RBAC: cannot query unlinked student
    assert client.get('/api/v1/analytics', headers=student, params={'student_id': ids['other_student']}).status_code == 403
    assert client.get('/api/v1/analytics', headers=guardian, params={'student_id': ids['other_student']}).status_code == 403

    # Unlinked guardian with 0 students gets zeroed metrics, never fake numbers
    with engine.begin() as conn:
        conn.execute(tables['guardian_student_links'].delete().where(
            tables['guardian_student_links'].c.guardian_id == ids['other_guardian'],
        ))
    empty_res = client.get('/api/v1/analytics', headers=other_guardian)
    assert empty_res.status_code == 200
    assert empty_res.json()['summary']['total_study_seconds'] == 0
    assert empty_res.json()['summary']['average_quiz_score'] is None
    assert empty_res.json()['daily_breakdown'] == []


def test_schedule_export_csv_ics_and_rbac(isolated_client):
    client, ids, engine, tables = isolated_client
    guardian = bearer(ids['guardian'], 'GUARDIAN', engine, tables)
    student = bearer(ids['student'], 'STUDENT', engine, tables)
    other_guardian = bearer(ids['other_guardian'], 'GUARDIAN', engine, tables)

    start = datetime(2026, 12, 7, 9, 0, 0)
    end = datetime(2026, 12, 7, 10, 30, 0)
    with engine.begin() as conn:
        conn.execute(insert(tables['study_schedules']).values(
            id='sched-export-1', student_id=ids['student'], subject_id=ids['subject'],
            created_by=ids['guardian'], title='Toán nâng cao; Ôn tập', study_type='STUDY',
            description='Chương 1, bài 2', location='Phòng A1',
            start_at=start, end_at=end, is_active=True, created_at=start, updated_at=start,
        ))

    # CSV export with UTF-8 BOM
    csv_res = client.get('/api/v1/schedules/export', headers=student, params={'format': 'csv', 'date': '2026-12-07', 'view': 'week'})
    assert csv_res.status_code == 200
    assert csv_res.headers['content-type'].startswith('text/csv')
    assert 'attachment' in csv_res.headers.get('content-disposition', '')
    assert csv_res.content.startswith(b'\xef\xbb\xbf')
    csv_text = csv_res.content.decode('utf-8-sig')
    assert 'Toán nâng cao; Ôn tập' in csv_text
    assert 'Phòng A1' in csv_text

    # ICS export by guardian scoped to student
    ics_res = client.get('/api/v1/schedules/export', headers=guardian, params={'format': 'ics', 'date': '2026-12-07', 'view': 'day', 'student_id': ids['student']})
    assert ics_res.status_code == 200
    assert ics_res.headers['content-type'].startswith('text/calendar')
    assert 'attachment' in ics_res.headers.get('content-disposition', '')
    ics_text = ics_res.text
    assert 'BEGIN:VCALENDAR' in ics_text
    assert 'BEGIN:VEVENT' in ics_text
    assert 'UID:sched-export-1@ai-learning-guardian' in ics_text
    assert 'DTSTART:20261207T090000Z' in ics_text
    assert 'DTEND:20261207T103000Z' in ics_text
    assert 'SUMMARY:Toán nâng cao\\; Ôn tập' in ics_text
    assert 'END:VCALENDAR' in ics_text

    # RBAC and validation
    assert client.get('/api/v1/schedules/export', params={'format': 'csv', 'date': '2026-12-07'}).status_code == 401
    assert client.get('/api/v1/schedules/export', headers=student, params={'format': 'csv', 'date': '2026-12-07', 'student_id': ids['other_student']}).status_code == 403
    assert client.get('/api/v1/schedules/export', headers=other_guardian, params={'format': 'csv', 'date': '2026-12-07', 'student_id': ids['student']}).status_code == 403
    assert client.get('/api/v1/schedules/export', headers=student, params={'format': 'xlsx', 'date': '2026-12-07'}).status_code == 422


def test_ai_quiz_draft_generation_and_error_mapping(isolated_client, monkeypatch):
    import json as _json
    from app.services import ai as ai_mod

    client, ids, engine, tables = isolated_client
    guardian = bearer(ids['guardian'], 'GUARDIAN', engine, tables)
    student = bearer(ids['student'], 'STUDENT', engine, tables)

    # Student forbidden
    assert client.post('/api/v1/quizzes/generate-draft', headers=student, json={
        'topic': 'Fractions', 'difficulty': 'MEDIUM', 'question_count': 2, 'language': 'en',
    }).status_code == 403

    # Validation bounds
    assert client.post('/api/v1/quizzes/generate-draft', headers=guardian, json={
        'topic': 'Fractions', 'difficulty': 'MEDIUM', 'question_count': 11, 'language': 'en',
    }).status_code == 422

    # Happy path with mocked AIProvider.complete_json
    async def mock_complete_json(self, system, prompt):
        return _json.dumps({
            'title': 'Fractions Practice',
            'description': 'Draft quiz on fractions',
            'questions': [
                {
                    'question_text': 'What is 1/2 + 1/2?',
                    'question_type': 'MULTIPLE_CHOICE',
                    'difficulty': 'EASY',
                    'explanation': 'Two halves make one whole.',
                    'points': 1,
                    'options': [
                        {'option_text': '1', 'option_label': 'A', 'is_correct': True},
                        {'option_text': '2', 'option_label': 'B', 'is_correct': False},
                    ],
                }
            ],
        })

    monkeypatch.setattr(ai_mod.AIProvider, 'complete_json', mock_complete_json)
    with engine.connect() as conn:
        before_count = conn.execute(select(func.count()).select_from(tables['quizzes'])).scalar()

    ok = client.post('/api/v1/quizzes/generate-draft', headers=guardian, json={
        'topic': 'Fractions', 'difficulty': 'EASY', 'question_count': 1, 'language': 'en',
    })
    assert ok.status_code == 200
    body = ok.json()
    assert body['status'] == 'DRAFT'
    assert body['published'] is False
    assert body['question_count'] == 1
    assert body['questions'][0]['question_text'] == 'What is 1/2 + 1/2?'
    assert len(body['questions'][0]['options']) == 2

    # Never auto-published to quizzes table
    with engine.connect() as conn:
        after_count = conn.execute(select(func.count()).select_from(tables['quizzes'])).scalar()
    assert after_count == before_count

    # Error mappings
    for exc_cls, expected_status in [
        (ai_mod.AITimeout, 504),
        (ai_mod.AIRateLimitError, 429),
        (ai_mod.AIProviderError, 502),
        (ai_mod.AIUnavailable, 503),
    ]:
        async def fail_complete(self, system, prompt, _exc=exc_cls):
            raise _exc('boom')
        monkeypatch.setattr(ai_mod.AIProvider, 'complete_json', fail_complete)
        err_res = client.post('/api/v1/quizzes/generate-draft', headers=guardian, json={
            'topic': 'Fractions', 'difficulty': 'MEDIUM', 'question_count': 2, 'language': 'en',
        })
        assert err_res.status_code == expected_status


def test_live_camera_finish_session_broadcasts_ended_and_cleans_up(isolated_client):
    client, ids, engine, tables = isolated_client
    student = bearer(ids['student'], 'STUDENT', engine, tables)
    guardian = bearer(ids['guardian'], 'GUARDIAN', engine, tables)
    student_token = student['Authorization'].split(' ', 1)[1]
    guardian_token = guardian['Authorization'].split(' ', 1)[1]
    session_id = 'camera-session-finish-1'

    with engine.begin() as conn:
        conn.execute(insert(tables['study_sessions']).values(
            id=session_id, student_id=ids['student'], schedule_id=ids['schedule'],
            started_at=datetime.utcnow(), ended_at=None, status='ACTIVE', session_type='STUDY',
            total_duration_seconds=0, valid_duration_seconds=0, break_duration_seconds=0,
            created_at=datetime.utcnow(), updated_at=datetime.utcnow(),
        ))

    with client.websocket_connect(f'/api/v1/live-camera/{session_id}?token={student_token}') as student_ws:
        assert student_ws.receive_json()['type'] == 'joined'
        with client.websocket_connect(f'/api/v1/live-camera/{session_id}?token={guardian_token}') as guardian_ws:
            assert guardian_ws.receive_json()['type'] == 'joined'
            assert student_ws.receive_json() == {'type': 'peer_joined', 'role': 'GUARDIAN'}

            student_ws.send_json({'type': 'consent', 'payload': {'granted': True}})
            assert student_ws.receive_json()['state'] == 'CONNECTING'
            assert guardian_ws.receive_json()['state'] == 'CONNECTING'

            student_ws.send_json({'type': 'pause', 'payload': {}})
            assert student_ws.receive_json()['state'] == 'PAUSED'
            assert guardian_ws.receive_json()['state'] == 'PAUSED'

            student_ws.send_json({'type': 'resume', 'payload': {}})
            assert student_ws.receive_json()['state'] == 'CONNECTING'
            assert guardian_ws.receive_json()['state'] == 'CONNECTING'

            finished = client.post(f'/api/v1/study-sessions/{session_id}/finish', headers=student, json={})
            assert finished.status_code == 200
            assert finished.json()['status'] == 'COMPLETED'

            assert guardian_ws.receive_json() == {'type': 'camera_state', 'state': 'ENDED'}
            assert student_ws.receive_json() == {'type': 'camera_state', 'state': 'ENDED'}

    assert session_id not in api.CAMERA_ROOMS


def test_materials_upload_and_download_rbac(isolated_client):
    client, ids, engine, tables = isolated_client
    guardian = bearer(ids['guardian'], 'GUARDIAN', engine, tables)
    student = bearer(ids['student'], 'STUDENT', engine, tables)
    other_student = bearer(ids['other_student'], 'STUDENT', engine, tables)
    other_guardian = bearer(ids['other_guardian'], 'GUARDIAN', engine, tables)

    up = client.post(
        '/api/v1/materials/upload',
        headers=guardian,
        params={'subject_id': ids['subject'], 'student_id': ids['student']},
        files={'file': ('notes.txt', b'Hello study notes', 'text/plain')},
    )
    assert up.status_code == 200
    mat = up.json()
    mat_id = mat['id']
    stored_path = Path(mat['file_path'])
    try:
        assert mat['extracted_text'] == 'Hello study notes'
        assert client.get(f'/api/v1/materials/{mat_id}/download', headers=student).status_code == 200
        assert client.get(f'/api/v1/materials/{mat_id}/download', headers=guardian).status_code == 200
        assert client.get(f'/api/v1/materials/{mat_id}/download', headers=other_student).status_code == 404
        assert client.get(f'/api/v1/materials/{mat_id}/download', headers=other_guardian).status_code == 404
        assert client.delete(f'/api/v1/materials/{mat_id}', headers=other_student).status_code == 404
        assert client.delete(f'/api/v1/materials/{mat_id}', headers=other_guardian).status_code == 404
        deleted = client.delete(f'/api/v1/materials/{mat_id}', headers=guardian)
        assert deleted.status_code == 200 and deleted.json()['deleted'] is True
        assert not stored_path.exists()
        assert client.get(f'/api/v1/materials/{mat_id}/download', headers=student).status_code == 404
    finally:
        if stored_path.exists():
            stored_path.unlink()


def _make_image_bytes(fmt: str = 'PNG') -> bytes:
    import io
    from PIL import Image

    buf = io.BytesIO()
    Image.new('RGB', (40, 20), (255, 255, 255)).save(buf, format=fmt)
    return buf.getvalue()


def _make_scanned_image_pdf() -> bytes:
    import io
    from pypdf import PdfWriter
    from pypdf.generic import DictionaryObject, NameObject, NumberObject, StreamObject

    jpg_bytes = _make_image_bytes('JPEG')
    writer = PdfWriter()
    page = writer.add_blank_page(width=100, height=100)
    img_stream = StreamObject()
    img_stream._data = jpg_bytes
    img_stream.update({
        NameObject('/Type'): NameObject('/XObject'),
        NameObject('/Subtype'): NameObject('/Image'),
        NameObject('/Width'): NumberObject(10),
        NameObject('/Height'): NumberObject(10),
        NameObject('/ColorSpace'): NameObject('/DeviceRGB'),
        NameObject('/BitsPerComponent'): NumberObject(8),
        NameObject('/Filter'): NameObject('/DCTDecode'),
    })
    img_ref = writer._add_object(img_stream)
    page[NameObject('/Resources')] = DictionaryObject(
        {NameObject('/XObject'): DictionaryObject({NameObject('/Im0'): img_ref})}
    )
    pdf_buf = io.BytesIO()
    writer.write(pdf_buf)
    return pdf_buf.getvalue()


def _mock_gemini_vision_http(
    monkeypatch,
    response_text: str | None = None,
    *,
    status_code: int = 200,
    raise_exc: Exception | None = None,
    block_reason: str | None = None,
    finish_reason: str | None = None,
):
    import json
    import httpx
    from app.services import ocr as ocr_service

    captured = {'calls': 0}
    real_async_client = getattr(ocr_service.httpx.AsyncClient, '__wrapped__', ocr_service.httpx.AsyncClient)

    def handler(request: httpx.Request) -> httpx.Response:
        captured['calls'] += 1
        captured['url'] = str(request.url)
        captured['api_key'] = request.headers.get('x-goog-api-key')
        captured['body'] = json.loads(request.content.decode('utf-8'))
        if raise_exc is not None:
            raise raise_exc
        if status_code != 200:
            return httpx.Response(status_code, json={'error': {'message': 'upstream error'}})
        payload: dict = {}
        if block_reason:
            payload['promptFeedback'] = {'blockReason': block_reason}
        else:
            candidate: dict = {
                'content': {'parts': [{'text': response_text}] if response_text is not None else []},
            }
            if finish_reason:
                candidate['finishReason'] = finish_reason
            payload['candidates'] = [candidate]
        return httpx.Response(200, json=payload)

    def fake_async_client(*args, **kwargs):
        captured['timeout'] = kwargs.get('timeout')
        return real_async_client(transport=httpx.MockTransport(handler), **kwargs)

    fake_async_client.__wrapped__ = real_async_client
    monkeypatch.setattr(ocr_service.httpx, 'AsyncClient', fake_async_client)
    return captured


def test_timetable_parse_file_image_ocr_unconfigured_invalid_and_gemini_vision(isolated_client, monkeypatch):
    import httpx
    from app.services import ocr as ocr_service

    client, ids, engine, tables = isolated_client
    guardian = bearer(ids['guardian'], 'GUARDIAN', engine, tables)
    png_bytes = _make_image_bytes('PNG')

    # 1. Unconfigured OCR -> 503 OCR_UNAVAILABLE (never fake OCR)
    monkeypatch.setattr(ocr_service, '_tesseract_available', lambda: False)
    monkeypatch.setattr(ocr_service.settings, 'ocr_provider', '')
    monkeypatch.setattr(ocr_service.settings, 'ocr_gemini_api_key', '')
    monkeypatch.setattr(ocr_service.settings, 'ocr_gemini_model', '')
    monkeypatch.setattr(ocr_service.settings, 'ai_api_key', '')
    monkeypatch.setattr(ocr_service.settings, 'ai_model', '')

    unconfigured = client.post(
        '/api/v1/timetable/parse-file',
        headers=guardian,
        params={'student_id': ids['student']},
        files={'file': ('timetable.png', png_bytes, 'image/png')},
    )
    assert unconfigured.status_code == 503
    assert unconfigured.json()['error']['code'] == 'OCR_UNAVAILABLE'

    # 2. Configure Gemini Vision OCR (explicit key + model fallback to gemini-2.5-flash)
    monkeypatch.setattr(ocr_service.settings, 'ocr_provider', 'gemini_vision')
    monkeypatch.setattr(ocr_service.settings, 'ocr_gemini_api_key', 'dummy-gemini-key')
    monkeypatch.setattr(ocr_service.settings, 'ocr_gemini_model', '')
    monkeypatch.setattr(ocr_service.settings, 'ocr_timeout_seconds', 12)

    # 2a. Corrupt/fake image bytes -> 422 OCR_FAILED without calling upstream HTTP
    called = _mock_gemini_vision_http(monkeypatch, 'Thứ 2 học Toán từ 08:00 đến 09:30')
    corrupt = client.post(
        '/api/v1/timetable/parse-file',
        headers=guardian,
        params={'student_id': ids['student']},
        files={'file': ('bad.png', b'\x89PNG\r\n\x1a\nfake-image', 'image/png')},
    )
    assert corrupt.status_code == 422
    assert corrupt.json()['error']['code'] == 'OCR_FAILED'
    assert called['calls'] == 0

    # 2b. Non-timetable OCR text -> 422 OCR_FAILED
    _mock_gemini_vision_http(monkeypatch, 'Just a random photo with no schedule')
    no_rows = client.post(
        '/api/v1/timetable/parse-file',
        headers=guardian,
        params={'student_id': ids['student']},
        files={'file': ('photo.png', png_bytes, 'image/png')},
    )
    assert no_rows.status_code == 422
    assert no_rows.json()['error']['code'] == 'OCR_FAILED'

    # 2c. Valid timetable OCR text -> 200 with duplicate detection & Gemini generateContent inline_data
    captured = _mock_gemini_vision_http(
        monkeypatch,
        'Thứ 2 học Toán từ 08:00 đến 09:30 tại phòng A101\n'
        'Thứ 2 học Lý từ 08:30 đến 10:00 tại phòng A102',
    )
    ok_png = client.post(
        '/api/v1/timetable/parse-file',
        headers=guardian,
        params={'student_id': ids['student']},
        files={'file': ('timetable.png', png_bytes, 'image/png')},
    )
    assert ok_png.status_code == 200
    data = ok_png.json()
    assert data['ready_count'] == 1
    assert data['duplicate_count'] == 1
    assert data['rows'][0]['title'] == 'Toán'
    assert data['rows'][1]['status'] == 'duplicate'
    assert captured['url'] == 'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent'
    assert captured['api_key'] == 'dummy-gemini-key'
    assert captured['timeout'].read == 12
    parts = captured['body']['contents'][0]['parts']
    assert 'verbatim' in parts[0]['text'].lower()
    assert parts[1]['inline_data']['mime_type'] == 'image/png'
    assert len(parts[1]['inline_data']['data']) > 0

    # 2d. Also supports .jpg and .webp + ai_api_key/ai_model fallback in auto mode
    monkeypatch.setattr(ocr_service.settings, 'ocr_provider', 'auto')
    monkeypatch.setattr(ocr_service.settings, 'ocr_gemini_api_key', '')
    monkeypatch.setattr(ocr_service.settings, 'ai_api_key', 'dummy-ai-fallback-key')
    monkeypatch.setattr(ocr_service.settings, 'ai_model', 'gemini-2.5-pro')
    for ext, fmt, mime in [('jpg', 'JPEG', 'image/jpeg'), ('webp', 'WEBP', 'image/webp')]:
        cap = _mock_gemini_vision_http(monkeypatch, 'Thứ 3 học Hóa từ 14:00 đến 15:30 tại phòng B2')
        res = client.post(
            '/api/v1/timetable/parse-file',
            headers=guardian,
            params={'student_id': ids['student']},
            files={'file': (f'timetable.{ext}', _make_image_bytes(fmt), mime)},
        )
        assert res.status_code == 200
        assert res.json()['ready_count'] == 1
        assert res.json()['rows'][0]['title'] == 'Hóa'
        assert cap['url'] == 'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-pro:generateContent'
        assert cap['api_key'] == 'dummy-ai-fallback-key'
        assert cap['body']['contents'][0]['parts'][1]['inline_data']['mime_type'] == mime

    # 2e. Timeout, 429 quota, 5xx, empty/blocked -> 422 OCR_FAILED; network error -> 503 OCR_UNAVAILABLE
    for mock_kwargs in [
        {'raise_exc': httpx.ReadTimeout('timed out')},
        {'status_code': 429},
        {'status_code': 503},
        {'response_text': ''},
        {'response_text': '', 'block_reason': 'SAFETY'},
        {'response_text': '', 'finish_reason': 'SAFETY'},
    ]:
        _mock_gemini_vision_http(monkeypatch, **mock_kwargs)
        err_res = client.post(
            '/api/v1/timetable/parse-file',
            headers=guardian,
            params={'student_id': ids['student']},
            files={'file': ('timetable.png', png_bytes, 'image/png')},
        )
        assert err_res.status_code == 422
        assert err_res.json()['error']['code'] == 'OCR_FAILED'

    _mock_gemini_vision_http(monkeypatch, raise_exc=httpx.ConnectError('network down'))
    net_res = client.post(
        '/api/v1/timetable/parse-file',
        headers=guardian,
        params={'student_id': ids['student']},
        files={'file': ('timetable.png', png_bytes, 'image/png')},
    )
    assert net_res.status_code == 503
    assert net_res.json()['error']['code'] == 'OCR_UNAVAILABLE'


def test_scanned_pdf_ocr_extracts_embedded_image_and_handles_unconfigured(isolated_client, monkeypatch, tmp_path):
    from app.services import ocr as ocr_service

    client, ids, engine, tables = isolated_client
    monkeypatch.setattr(api.settings, 'pdf_storage_dir', tmp_path / 'private-pdfs')
    student = bearer(ids['student'], 'STUDENT', engine, tables)
    scanned_pdf = _make_scanned_image_pdf()

    # 1. Unconfigured OCR on image-only PDF -> FAILED with OCR_UNAVAILABLE
    monkeypatch.setattr(ocr_service, '_tesseract_available', lambda: False)
    monkeypatch.setattr(ocr_service.settings, 'ocr_provider', '')
    monkeypatch.setattr(ocr_service.settings, 'ocr_gemini_api_key', '')
    monkeypatch.setattr(ocr_service.settings, 'ocr_gemini_model', '')
    monkeypatch.setattr(ocr_service.settings, 'ai_api_key', '')
    monkeypatch.setattr(ocr_service.settings, 'ai_model', '')

    unconfigured = upload_ai_pdf(client, student, 'scanned.pdf', scanned_pdf)
    assert unconfigured.status_code == 202
    status_unconfigured = client.get(f"/api/v1/ai/documents/{unconfigured.json()['id']}", headers=student)
    assert status_unconfigured.status_code == 200
    assert status_unconfigured.json()['status'] == 'FAILED'
    assert status_unconfigured.json()['failure_code'] == 'OCR_UNAVAILABLE'

    # 2. Gemini Vision returns empty text -> FAILED with PDF_NO_TEXT
    monkeypatch.setattr(ocr_service.settings, 'ocr_provider', 'gemini_vision')
    monkeypatch.setattr(ocr_service.settings, 'ocr_gemini_api_key', 'dummy-gemini-key')
    _mock_gemini_vision_http(monkeypatch, '')

    empty_pdf = upload_ai_pdf(client, student, 'scanned-empty.pdf', scanned_pdf)
    assert empty_pdf.status_code == 202
    status_empty = client.get(f"/api/v1/ai/documents/{empty_pdf.json()['id']}", headers=student)
    assert status_empty.status_code == 200
    assert status_empty.json()['status'] == 'FAILED'
    assert status_empty.json()['failure_code'] == 'PDF_NO_TEXT'

    # 3. Configured Gemini Vision OCR extracts embedded page image -> READY with chunks
    _mock_gemini_vision_http(monkeypatch, 'Photosynthesis converts light energy into chemical energy')

    ok_pdf = upload_ai_pdf(client, student, 'scanned-ok.pdf', scanned_pdf)
    assert ok_pdf.status_code == 202
    doc_id = ok_pdf.json()['id']
    status_ok = client.get(f'/api/v1/ai/documents/{doc_id}', headers=student)
    assert status_ok.status_code == 200
    assert status_ok.json()['status'] == 'READY'
    assert status_ok.json()['extracted_char_count'] > 0
    with engine.connect() as connection:
        chunks = connection.execute(
            select(tables['ai_pdf_chunks']).where(tables['ai_pdf_chunks'].c.document_id == doc_id)
        ).mappings().all()
    assert len(chunks) == 1
    assert 'Photosynthesis' in chunks[0]['content']


def test_materials_upload_image_ocr(isolated_client, monkeypatch):
    from app.services import ocr as ocr_service

    client, ids, engine, tables = isolated_client
    guardian = bearer(ids['guardian'], 'GUARDIAN', engine, tables)
    png_bytes = _make_image_bytes('PNG')

    monkeypatch.setattr(ocr_service, '_tesseract_available', lambda: False)
    monkeypatch.setattr(ocr_service.settings, 'ocr_provider', '')
    monkeypatch.setattr(ocr_service.settings, 'ocr_gemini_api_key', '')
    monkeypatch.setattr(ocr_service.settings, 'ocr_gemini_model', '')
    monkeypatch.setattr(ocr_service.settings, 'ai_api_key', '')
    monkeypatch.setattr(ocr_service.settings, 'ai_model', '')

    created_paths = []
    try:
        blocked = client.post(
            '/api/v1/materials/upload',
            headers=guardian,
            params={'subject_id': ids['subject'], 'student_id': ids['student']},
            files={'file': ('notes.png', png_bytes, 'image/png')},
        )
        assert blocked.status_code == 200
        created_paths.append(Path(blocked.json()['file_path']))
        assert blocked.json()['processing_status'] == 'BLOCKED_OCR_NOT_CONFIGURED'
        assert blocked.json()['extracted_text'] is None

        monkeypatch.setattr(ocr_service.settings, 'ocr_gemini_api_key', 'dummy-gemini-key')
        _mock_gemini_vision_http(monkeypatch, 'Chapter 1: Algebra notes')

        completed = client.post(
            '/api/v1/materials/upload',
            headers=guardian,
            params={'subject_id': ids['subject'], 'student_id': ids['student']},
            files={'file': ('notes-ocr.png', png_bytes, 'image/png')},
        )
        assert completed.status_code == 200
        created_paths.append(Path(completed.json()['file_path']))
        assert completed.json()['processing_status'] == 'COMPLETED'
        assert completed.json()['extracted_text'] == 'Chapter 1: Algebra notes'
    finally:
        for path in created_paths:
            if path.exists():
                path.unlink()


def test_tesseract_ocr_timetable_parse_file_and_fallback(isolated_client, monkeypatch):
    import types
    from app.services import ocr as ocr_service

    client, ids, engine, tables = isolated_client
    guardian = bearer(ids['guardian'], 'GUARDIAN', engine, tables)
    png_bytes = _make_image_bytes('PNG')

    # 1. Explicit tesseract when binary missing -> 503 OCR_UNAVAILABLE
    monkeypatch.setattr(ocr_service, '_tesseract_available', lambda: False)
    monkeypatch.setattr(ocr_service.settings, 'ocr_provider', 'tesseract')
    monkeypatch.setattr(ocr_service.settings, 'ocr_gemini_api_key', 'dummy-gemini-key')
    missing = client.post(
        '/api/v1/timetable/parse-file',
        headers=guardian,
        params={'student_id': ids['student']},
        files={'file': ('timetable.png', png_bytes, 'image/png')},
    )
    assert missing.status_code == 503
    assert missing.json()['error']['code'] == 'OCR_UNAVAILABLE'

    # 2. Mocked tesseract CLI subprocess with ocr_tesseract_lang='vie+eng' and timeout
    monkeypatch.setattr(ocr_service, '_tesseract_available', lambda: True)
    monkeypatch.setattr(ocr_service, '_pytesseract_available', lambda: False)
    monkeypatch.setattr(ocr_service.shutil, 'which', lambda name: 'C:/Program Files/Tesseract-OCR/tesseract.exe')
    monkeypatch.setattr(ocr_service.settings, 'ocr_tesseract_lang', 'vie+eng')
    monkeypatch.setattr(ocr_service.settings, 'ocr_timeout_seconds', 15)

    cli_calls = []

    def fake_run(cmd, *, input=None, capture_output=True, timeout=None, check=False):
        cli_calls.append({'cmd': cmd, 'timeout': timeout, 'has_input': bool(input)})
        return types.SimpleNamespace(
            returncode=0,
            stdout='Thứ 2 học Toán từ 08:00 đến 09:30 tại phòng A101'.encode('utf-8'),
            stderr=b'',
        )

    monkeypatch.setattr(ocr_service.subprocess, 'run', fake_run)
    ok_cli = client.post(
        '/api/v1/timetable/parse-file',
        headers=guardian,
        params={'student_id': ids['student']},
        files={'file': ('timetable.png', png_bytes, 'image/png')},
    )
    assert ok_cli.status_code == 200
    assert ok_cli.json()['ready_count'] == 1
    assert ok_cli.json()['rows'][0]['title'] == 'Toán'
    assert cli_calls[0]['cmd'][1:5] == ['stdin', 'stdout', '-l', 'vie+eng']
    assert cli_calls[0]['timeout'] == 15
    assert cli_calls[0]['has_input'] is True

    # 3. Missing language data -> 503 OCR_UNAVAILABLE in explicit tesseract mode
    def fake_run_missing_lang(cmd, **kwargs):
        return types.SimpleNamespace(
            returncode=1,
            stdout=b'',
            stderr=b"Error opening data file tessdata/vie.traineddata\nFailed loading language 'vie'",
        )

    monkeypatch.setattr(ocr_service.subprocess, 'run', fake_run_missing_lang)
    missing_lang = client.post(
        '/api/v1/timetable/parse-file',
        headers=guardian,
        params={'student_id': ids['student']},
        files={'file': ('timetable.png', png_bytes, 'image/png')},
    )
    assert missing_lang.status_code == 503
    assert missing_lang.json()['error']['code'] == 'OCR_UNAVAILABLE'

    # 4. In auto mode, missing tesseract language falls back to Gemini Vision if key is configured
    monkeypatch.setattr(ocr_service.settings, 'ocr_provider', 'auto')
    _mock_gemini_vision_http(monkeypatch, 'Thứ 4 học Anh từ 09:00 đến 10:30 tại phòng C3')
    fallback_res = client.post(
        '/api/v1/timetable/parse-file',
        headers=guardian,
        params={'student_id': ids['student']},
        files={'file': ('timetable.png', png_bytes, 'image/png')},
    )
    assert fallback_res.status_code == 200
    assert fallback_res.json()['rows'][0]['title'] == 'Anh'

    # 5. Mocked pytesseract package path
    import sys

    class _FakeTesseractNotFoundError(Exception):
        pass

    class _FakeTesseractError(Exception):
        pass

    fake_pytesseract = types.ModuleType('pytesseract')
    fake_pytesseract.TesseractNotFoundError = _FakeTesseractNotFoundError
    fake_pytesseract.TesseractError = _FakeTesseractError
    pyt_calls = []

    def fake_image_to_string(img, *, lang=None, timeout=None):
        pyt_calls.append({'lang': lang, 'timeout': timeout})
        return 'Thứ 5 học Sử từ 13:00 đến 14:30 tại phòng D1'

    fake_pytesseract.image_to_string = fake_image_to_string
    monkeypatch.setitem(sys.modules, 'pytesseract', fake_pytesseract)
    monkeypatch.setattr(ocr_service, '_pytesseract_available', lambda: True)
    monkeypatch.setattr(ocr_service.settings, 'ocr_provider', 'tesseract')

    ok_pyt = client.post(
        '/api/v1/timetable/parse-file',
        headers=guardian,
        params={'student_id': ids['student']},
        files={'file': ('timetable.png', png_bytes, 'image/png')},
    )
    assert ok_pyt.status_code == 200
    assert ok_pyt.json()['rows'][0]['title'] == 'Sử'
    assert pyt_calls == [{'lang': 'vie+eng', 'timeout': 15}]


def test_tesseract_ocr_scanned_pdf(isolated_client, monkeypatch, tmp_path):
    import types
    from app.services import ocr as ocr_service

    client, ids, engine, tables = isolated_client
    monkeypatch.setattr(api.settings, 'pdf_storage_dir', tmp_path / 'private-pdfs')
    monkeypatch.setattr(ocr_service, '_tesseract_available', lambda: True)
    monkeypatch.setattr(ocr_service, '_pytesseract_available', lambda: False)
    monkeypatch.setattr(ocr_service.shutil, 'which', lambda name: 'C:/Program Files/Tesseract-OCR/tesseract.exe')
    monkeypatch.setattr(ocr_service.settings, 'ocr_provider', 'tesseract')
    monkeypatch.setattr(ocr_service.settings, 'ocr_gemini_api_key', '')
    monkeypatch.setattr(ocr_service.settings, 'ai_api_key', '')

    student = bearer(ids['student'], 'STUDENT', engine, tables)
    scanned_pdf = _make_scanned_image_pdf()

    # 1. Empty tesseract output -> FAILED with PDF_NO_TEXT
    monkeypatch.setattr(
        ocr_service.subprocess,
        'run',
        lambda *args, **kwargs: types.SimpleNamespace(returncode=0, stdout=b'   ', stderr=b''),
    )
    no_text = upload_ai_pdf(client, student, 'scanned-tess-empty.pdf', scanned_pdf)
    assert no_text.status_code == 202
    status_no_text = client.get(f"/api/v1/ai/documents/{no_text.json()['id']}", headers=student)
    assert status_no_text.json()['status'] == 'FAILED'
    assert status_no_text.json()['failure_code'] == 'PDF_NO_TEXT'

    # 2. Tesseract extracts text -> READY with chunks
    monkeypatch.setattr(
        ocr_service.subprocess,
        'run',
        lambda *args, **kwargs: types.SimpleNamespace(
            returncode=0,
            stdout=b'Cellular respiration converts glucose into ATP',
            stderr=b'',
        ),
    )
    ok_pdf = upload_ai_pdf(client, student, 'scanned-tess-ok.pdf', scanned_pdf)
    assert ok_pdf.status_code == 202
    doc_id = ok_pdf.json()['id']
    status_ok = client.get(f'/api/v1/ai/documents/{doc_id}', headers=student)
    assert status_ok.json()['status'] == 'READY'
    assert status_ok.json()['extracted_char_count'] > 0
    with engine.connect() as connection:
        chunks = connection.execute(
            select(tables['ai_pdf_chunks']).where(tables['ai_pdf_chunks'].c.document_id == doc_id)
        ).mappings().all()
    assert len(chunks) == 1
    assert 'Cellular respiration' in chunks[0]['content']


def test_quiz_completion_and_pass_status_metadata(isolated_client):
    client, ids, engine, tables = isolated_client
    guardian = bearer(ids['guardian'], 'GUARDIAN', engine, tables)
    student = bearer(ids['student'], 'STUDENT', engine, tables)

    def _find_quiz(headers, qid):
        res = client.get('/api/v1/quizzes', headers=headers)
        assert res.status_code == 200
        matches = [item for item in res.json() if item['id'] == qid]
        assert len(matches) == 1
        return matches[0]

    # 1. Objective quiz: NOT_STARTED -> IN_PROGRESS -> NOT_PASSED -> COMPLETED
    obj_create = client.post('/api/v1/quizzes', headers=guardian, json={
        'title': 'Objective Pass Check',
        'student_id': ids['student'],
        'subject_id': ids['subject'],
        'passing_score': 70,
        'max_attempts': 3,
        'questions': [{
            'question_text': '5 * 5 = ?',
            'question_type': 'MULTIPLE_CHOICE',
            'points': 1,
            'options': [
                {'option_text': '25', 'option_label': 'A', 'is_correct': True},
                {'option_text': '20', 'option_label': 'B', 'is_correct': False},
            ],
        }],
    })
    assert obj_create.status_code == 200
    obj_quiz = obj_create.json()
    obj_qid = obj_quiz['id']
    obj_q = obj_quiz['questions'][0]
    correct_opt = next(o for o in obj_q['options'] if o['is_correct'])
    wrong_opt = next(o for o in obj_q['options'] if not o['is_correct'])

    # NOT_STARTED before any attempt (both Student and Guardian)
    for headers in (student, guardian):
        q_meta = _find_quiz(headers, obj_qid)
        assert q_meta['attempts_count'] == 0
        assert q_meta['best_score'] is None
        assert q_meta['latest_attempt_status'] is None
        assert q_meta['is_passed'] is False
        assert q_meta['completion_status'] == 'NOT_STARTED'

    # IN_PROGRESS right after starting attempt 1
    a1 = client.post(f'/api/v1/quizzes/{obj_qid}/attempts', headers=student, json={})
    assert a1.status_code == 200
    a1_id = a1.json()['id']
    for headers in (student, guardian):
        q_meta = _find_quiz(headers, obj_qid)
        assert q_meta['attempts_count'] == 1
        assert q_meta['best_score'] is None
        assert q_meta['latest_attempt_status'] == 'IN_PROGRESS'
        assert q_meta['is_passed'] is False
        assert q_meta['completion_status'] == 'IN_PROGRESS'

    # NOT_PASSED after submitting wrong answer (score 0 < 70)
    s1 = client.post(f'/api/v1/quiz-attempts/{a1_id}/submit', headers=student, json={
        'answers': [{'question_id': obj_q['id'], 'selected_option_id': wrong_opt['id']}],
    })
    assert s1.status_code == 200
    assert s1.json()['passed'] is False
    assert s1.json()['passing_score'] == 70.0
    for headers in (student, guardian):
        q_meta = _find_quiz(headers, obj_qid)
        assert q_meta['attempts_count'] == 1
        assert q_meta['best_score'] == 0.0
        assert q_meta['latest_attempt_status'] == 'COMPLETED'
        assert q_meta['is_passed'] is False
        assert q_meta['completion_status'] == 'NOT_PASSED'

    # COMPLETED after submitting passing answer on attempt 2 (score 100 >= 70)
    a2 = client.post(f'/api/v1/quizzes/{obj_qid}/attempts', headers=student, json={})
    assert a2.status_code == 200
    a2_id = a2.json()['id']
    s2 = client.post(f'/api/v1/quiz-attempts/{a2_id}/submit', headers=student, json={
        'answers': [{'question_id': obj_q['id'], 'selected_option_id': correct_opt['id']}],
    })
    assert s2.status_code == 200
    assert s2.json()['passed'] is True
    assert s2.json()['passing_score'] == 70.0
    for headers in (student, guardian):
        q_meta = _find_quiz(headers, obj_qid)
        assert q_meta['attempts_count'] == 2
        assert q_meta['best_score'] == 100.0
        assert q_meta['latest_attempt_status'] == 'COMPLETED'
        assert q_meta['is_passed'] is True
        assert q_meta['completion_status'] == 'COMPLETED'

    # Guardian attempts endpoint includes passed + passing_score on each attempt
    attempts_res = client.get(f'/api/v1/quizzes/{obj_qid}/attempts', headers=guardian)
    assert attempts_res.status_code == 200
    by_id = {item['id']: item for item in attempts_res.json()['attempts']}
    assert by_id[a1_id]['passed'] is False
    assert by_id[a1_id]['passing_score'] == 70.0
    assert by_id[a2_id]['passed'] is True
    assert by_id[a2_id]['passing_score'] == 70.0

    # 2. Essay / short-answer quiz -> PENDING_REVIEW (never is_passed == True)
    essay_create = client.post('/api/v1/quizzes', headers=guardian, json={
        'title': 'Short Answer Review Check',
        'student_id': ids['student'],
        'subject_id': ids['subject'],
        'passing_score': 50,
        'max_attempts': 2,
        'questions': [
            {
                'question_text': '2 + 3 = ?',
                'question_type': 'MULTIPLE_CHOICE',
                'points': 1,
                'options': [
                    {'option_text': '5', 'is_correct': True},
                    {'option_text': '6', 'is_correct': False},
                ],
            },
            {
                'question_text': 'Describe why',
                'question_type': 'ESSAY',
                'points': 1,
                'options': [],
            },
        ],
    })
    assert essay_create.status_code == 200
    essay_quiz = essay_create.json()
    essay_qid = essay_quiz['id']
    mc_q, essay_q = essay_quiz['questions'][0], essay_quiz['questions'][1]
    mc_correct = next(o for o in mc_q['options'] if o['is_correct'])

    ea = client.post(f'/api/v1/quizzes/{essay_qid}/attempts', headers=student, json={})
    assert ea.status_code == 200
    ea_id = ea.json()['id']
    es = client.post(f'/api/v1/quiz-attempts/{ea_id}/submit', headers=student, json={
        'answers': [
            {'question_id': mc_q['id'], 'selected_option_id': mc_correct['id']},
            {'question_id': essay_q['id'], 'answer_text': 'Because 2 plus 3 equals 5'},
        ],
    })
    assert es.status_code == 200
    assert es.json()['pending_review'] is True
    assert es.json()['passed'] is None
    assert es.json()['passing_score'] == 50.0

    for headers in (student, guardian):
        q_meta = _find_quiz(headers, essay_qid)
        assert q_meta['attempts_count'] == 1
        assert q_meta['best_score'] is None
        assert q_meta['latest_attempt_status'] == 'PENDING_REVIEW'
        assert q_meta['is_passed'] is False
        assert q_meta['completion_status'] == 'PENDING_REVIEW'

    essay_attempts = client.get(f'/api/v1/quizzes/{essay_qid}/attempts', headers=guardian)
    assert essay_attempts.status_code == 200
    assert len(essay_attempts.json()['attempts']) == 1
    assert essay_attempts.json()['attempts'][0]['status'] == 'PENDING_REVIEW'
    assert essay_attempts.json()['attempts'][0]['passed'] is False
    assert essay_attempts.json()['attempts'][0]['passing_score'] == 50.0


def test_timetable_parse_file_supports_start_time_end_time_and_vietnamese_weekdays(isolated_client):
    import io
    import openpyxl

    client, ids, engine, tables = isolated_client
    guardian = bearer(ids['guardian'], 'GUARDIAN', engine, tables)

    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = 'StudyManager_Import'
    ws.append(['day', 'title', 'start_time', 'end_time', 'subject', 'notes'])
    ws.append(['Thứ Hai', 'Ôn Lịch sử và Địa lý', '19:30', '20:10', 'Lịch sử', 'Ghi chú'])
    ws.append(['Thứ Tư', 'Luyện bài tập KHTN (Hóa)', '19:30', '19:50', 'Hóa', ''])
    ws.append(['Chủ Nhật', 'Ôn bù & làm Quiz', '19:30', '20:10', 'Tổng hợp', ''])
    ws.append([None, None, None, None, None, None])  # trailing blank row ignored
    buf = io.BytesIO()
    wb.save(buf)

    res = client.post(
        '/api/v1/timetable/parse-file',
        headers=guardian,
        files={'file': ('StudyManager_Import.xlsx', buf.getvalue(), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')},
    )
    assert res.status_code == 200
    body = res.json()
    assert body['errors'] == []
    assert len(body['rows']) == 3
    assert [r['weekday'] for r in body['rows']] == [0, 2, 6]
    assert body['rows'][0]['start_at'] == '19:30'
    assert body['rows'][0]['end_at'] == '20:10'
    assert body['rows'][0]['title'] == 'Ôn Lịch sử và Địa lý'


def test_cloudflare_calls_settings_accepts_app_secret_and_legacy_token():
    with_secret = Settings(
        _env_file=None,
        app_env='test',
        cloudflare_calls_app_id=' app-123 ',
        cloudflare_calls_app_secret=' secret-from-app-secret ',
    )
    assert with_secret.cloudflare_calls_app_id.strip() == 'app-123'
    assert with_secret.cloudflare_calls_secret == 'secret-from-app-secret'

    with_legacy = Settings(
        _env_file=None,
        app_env='test',
        cloudflare_calls_app_id='app-123',
        cloudflare_calls_api_token='legacy-token-value',
    )
    assert with_legacy.cloudflare_calls_secret == 'legacy-token-value'


def test_cloudflare_calls_sfu_publish_subscribe_renegotiate_and_late_join_sync(isolated_client, monkeypatch):
    import httpx

    client, ids, engine, tables = isolated_client
    session_id = 'camera-session-cf-sfu'
    with engine.begin() as conn:
        conn.execute(insert(tables['study_sessions']).values(
            id=session_id, student_id=ids['student'], schedule_id=ids['schedule'],
            started_at=datetime.utcnow(), ended_at=None, status='ACTIVE', session_type='STUDY',
            total_duration_seconds=0, valid_duration_seconds=0, break_duration_seconds=0,
            created_at=datetime.utcnow(), updated_at=datetime.utcnow()))
    api.CAMERA_ROOMS.clear()

    monkeypatch.setattr(api.settings, 'cloudflare_calls_app_id', 'cf-app-test')
    monkeypatch.setattr(api.settings, 'cloudflare_calls_app_secret', 'cf-secret-test-value')
    monkeypatch.setattr(api.settings, 'cloudflare_calls_api_token', '')

    recorded_calls = []

    class FakeResponse:
        def __init__(self, status_code, payload):
            self.status_code = status_code
            self._payload = payload
            self.text = ''

        def json(self):
            return self._payload

    class FakeAsyncClient:
        def __init__(self, *args, **kwargs):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, exc_type, exc, tb):
            return False

        async def request(self, method, url, **kwargs):
            recorded_calls.append({'method': method, 'url': url, 'json': kwargs.get('json'), 'headers': kwargs.get('headers')})
            if url.endswith('/sessions/new'):
                body = kwargs.get('json')
                if body and body.get('sessionDescription'):
                    return FakeResponse(201, {
                        'sessionId': 'cf-student-sess-1',
                        'sessionDescription': {'type': 'answer', 'sdp': 'v=0\r\na=cf-student-answer\r\n'},
                    })
                return FakeResponse(201, {'sessionId': 'cf-guardian-sess-1'})
            if url.endswith('/sessions/cf-student-sess-1/tracks/new'):
                return FakeResponse(200, {
                    'sessionDescription': {'type': 'answer', 'sdp': 'v=0\r\na=cf-publish-answer\r\n'},
                    'tracks': [{'location': 'local', 'mid': '0', 'trackName': 'video-track-1'}],
                })
            if url.endswith('/sessions/cf-guardian-sess-1/tracks/new'):
                return FakeResponse(200, {
                    'requiresImmediateRenegotiation': True,
                    'sessionDescription': {'type': 'offer', 'sdp': 'v=0\r\na=cf-sfu-offer\r\n'},
                    'tracks': [{'location': 'remote', 'sessionId': 'cf-student-sess-1', 'trackName': 'video-track-1', 'mid': '0'}],
                })
            if url.endswith('/sessions/cf-guardian-sess-1/renegotiate'):
                return FakeResponse(200, {'sessionDescription': kwargs.get('json', {}).get('sessionDescription')})
            raise AssertionError(f'Unexpected Cloudflare Calls URL: {method} {url}')

    monkeypatch.setattr(httpx, 'AsyncClient', FakeAsyncClient)

    student = bearer(ids['student'], 'STUDENT', engine, tables)
    guardian = bearer(ids['guardian'], 'GUARDIAN', engine, tables)
    other_guardian = bearer(ids['other_guardian'], 'GUARDIAN', engine, tables)
    student_token = student['Authorization'].split(' ', 1)[1]
    guardian_token = guardian['Authorization'].split(' ', 1)[1]

    # RBAC: unrelated guardian is rejected
    assert client.post(f'/api/v1/live-camera/{session_id}/cf/sessions/new', headers=other_guardian).status_code == 403

    # Student creates SFU session with initial offer and publishes local track while connected on WS
    with client.websocket_connect(f'/api/v1/live-camera/{session_id}?token={student_token}') as student_ws:
        s_joined = student_ws.receive_json()
        assert s_joined['type'] == 'joined'
        assert s_joined['cf_calls_enabled'] is True

        new_student_sess = client.post(
            f'/api/v1/live-camera/{session_id}/cf/sessions/new',
            headers=student,
            json={'sessionDescription': {'type': 'offer', 'sdp': 'v=0\r\na=student-offer\r\n'}},
        )
        assert new_student_sess.status_code == 200
        assert new_student_sess.json()['sessionId'] == 'cf-student-sess-1'

        # Guardian cannot publish
        assert client.post(
            f'/api/v1/live-camera/{session_id}/cf/publish',
            headers=guardian,
            json={
                'cf_session_id': 'cf-student-sess-1',
                'sessionDescription': {'type': 'offer', 'sdp': 'v=0\r\n'},
                'tracks': [{'location': 'local', 'mid': '0', 'trackName': 'video-track-1'}],
            },
        ).status_code == 403

        publish_res = client.post(
            f'/api/v1/live-camera/{session_id}/cf/publish',
            headers=student,
            json={
                'cf_session_id': 'cf-student-sess-1',
                'sessionDescription': {'type': 'offer', 'sdp': 'v=0\r\na=publish-offer\r\n'},
                'tracks': [{'location': 'local', 'mid': '0', 'trackName': 'video-track-1'}],
            },
        )
        assert publish_res.status_code == 200
        assert publish_res.json()['sessionDescription']['type'] == 'answer'

        # HTTP status endpoint exposes active SFU room state for late-join/refresh
        status_res = client.get(f'/api/v1/live-camera/{session_id}/cf/status', headers=guardian)
        assert status_res.status_code == 200
        status_body = status_res.json()
        assert status_body['cf_calls_enabled'] is True
        assert status_body['state'] == 'LIVE'
        assert status_body['cf_publish']['cf_session_id'] == 'cf-student-sess-1'
        assert status_body['cf_publish']['track_name'] == 'video-track-1'

        # Guardian joins late via WS -> immediately receives LIVE state + cf_publish
        with client.websocket_connect(f'/api/v1/live-camera/{session_id}?token={guardian_token}') as guardian_ws1:
            g1_joined = guardian_ws1.receive_json()
            assert g1_joined['type'] == 'joined'
            assert g1_joined['state'] == 'LIVE'
            assert g1_joined['cf_calls_enabled'] is True
            assert g1_joined['cf_publish']['cf_session_id'] == 'cf-student-sess-1'
            assert g1_joined['cf_publish']['track_name'] == 'video-track-1'
            assert student_ws.receive_json() == {'type': 'peer_joined', 'role': 'GUARDIAN'}

            # Guardian creates SFU session (no SDP), subscribes (receives SFU Offer), and renegotiates (sends Answer)
            new_guardian_sess = client.post(f'/api/v1/live-camera/{session_id}/cf/sessions/new', headers=guardian)
            assert new_guardian_sess.status_code == 200
            assert new_guardian_sess.json()['sessionId'] == 'cf-guardian-sess-1'

            # Student cannot subscribe
            assert client.post(
                f'/api/v1/live-camera/{session_id}/cf/subscribe',
                headers=student,
                json={'cf_session_id': 'cf-guardian-sess-1'},
            ).status_code == 403

            sub_res = client.post(
                f'/api/v1/live-camera/{session_id}/cf/subscribe',
                headers=guardian,
                json={'cf_session_id': 'cf-guardian-sess-1'},
            )
            assert sub_res.status_code == 200
            sub_body = sub_res.json()
            assert sub_body['requiresImmediateRenegotiation'] is True
            assert sub_body['sessionDescription']['type'] == 'offer'

            reneg_res = client.put(
                f'/api/v1/live-camera/{session_id}/cf/renegotiate',
                headers=guardian,
                json={
                    'cf_session_id': 'cf-guardian-sess-1',
                    'sessionDescription': {'type': 'answer', 'sdp': 'v=0\r\na=guardian-answer\r\n'},
                },
            )
            assert reneg_res.status_code == 200

        # Guardian disconnects (refresh) -> SFU room MUST remain LIVE while Student is still publishing!
        assert student_ws.receive_json() == {'type': 'peer_disconnected', 'role': 'GUARDIAN'}
        assert api.CAMERA_ROOMS[session_id]['state'] == 'LIVE'
        assert api.CAMERA_ROOMS[session_id]['cf_publish']['cf_session_id'] == 'cf-student-sess-1'

        # Guardian reconnects after refresh -> immediately receives LIVE + cf_publish again
        with client.websocket_connect(f'/api/v1/live-camera/{session_id}?token={guardian_token}') as guardian_ws2:
            g2_joined = guardian_ws2.receive_json()
            assert g2_joined['type'] == 'joined'
            assert g2_joined['state'] == 'LIVE'
            assert g2_joined['cf_publish']['cf_session_id'] == 'cf-student-sess-1'

    # Verify exact outbound Cloudflare Calls payloads and Authorization header
    assert recorded_calls[0]['url'] == 'https://rtc.live.cloudflare.com/v1/apps/cf-app-test/sessions/new'
    assert recorded_calls[0]['headers']['Authorization'] == 'Bearer cf-secret-test-value'
    assert recorded_calls[1]['url'] == 'https://rtc.live.cloudflare.com/v1/apps/cf-app-test/sessions/cf-student-sess-1/tracks/new'
    assert recorded_calls[1]['json']['tracks'] == [{'location': 'local', 'mid': '0', 'trackName': 'video-track-1'}]
    assert recorded_calls[2]['url'] == 'https://rtc.live.cloudflare.com/v1/apps/cf-app-test/sessions/new'
    assert recorded_calls[2]['json'] is None
    assert recorded_calls[3]['url'] == 'https://rtc.live.cloudflare.com/v1/apps/cf-app-test/sessions/cf-guardian-sess-1/tracks/new'
    assert recorded_calls[3]['json'] == {'tracks': [{'location': 'remote', 'sessionId': 'cf-student-sess-1', 'trackName': 'video-track-1'}]}
    assert recorded_calls[4]['method'] == 'PUT'
    assert recorded_calls[4]['url'] == 'https://rtc.live.cloudflare.com/v1/apps/cf-app-test/sessions/cf-guardian-sess-1/renegotiate'
    assert recorded_calls[4]['json']['sessionDescription']['type'] == 'answer'

    # After Student disconnects, cf_publish is cleared and subscribe returns 404
    sub_after = client.post(
        f'/api/v1/live-camera/{session_id}/cf/subscribe',
        headers=guardian,
        json={'cf_session_id': 'cf-guardian-sess-1'},
    )
    assert sub_after.status_code == 404
    assert sub_after.json()['error']['code'] == 'CLOUDFLARE_CALLS_TRACKS_UNAVAILABLE'


def test_cloudflare_calls_error_propagation_400_401_404_500_and_unconfigured(isolated_client, monkeypatch):
    import httpx

    client, ids, engine, tables = isolated_client
    session_id = 'camera-session-cf-errors'
    with engine.begin() as conn:
        conn.execute(insert(tables['study_sessions']).values(
            id=session_id, student_id=ids['student'], schedule_id=ids['schedule'],
            started_at=datetime.utcnow(), ended_at=None, status='ACTIVE', session_type='STUDY',
            total_duration_seconds=0, valid_duration_seconds=0, break_duration_seconds=0,
            created_at=datetime.utcnow(), updated_at=datetime.utcnow()))
    api.CAMERA_ROOMS.clear()
    student = bearer(ids['student'], 'STUDENT', engine, tables)

    # Unconfigured Cloudflare Calls returns 503 CLOUDFLARE_CALLS_NOT_CONFIGURED (not DATABASE_UNAVAILABLE)
    monkeypatch.setattr(api.settings, 'cloudflare_calls_app_id', '')
    monkeypatch.setattr(api.settings, 'cloudflare_calls_app_secret', '')
    monkeypatch.setattr(api.settings, 'cloudflare_calls_api_token', '')
    unconf = client.post(f'/api/v1/live-camera/{session_id}/cf/sessions/new', headers=student)
    assert unconf.status_code == 503
    assert unconf.json()['error']['code'] == 'CLOUDFLARE_CALLS_NOT_CONFIGURED'

    monkeypatch.setattr(api.settings, 'cloudflare_calls_app_id', 'cf-app-test')
    monkeypatch.setattr(api.settings, 'cloudflare_calls_app_secret', 'super-secret-never-leak')

    next_response = {'status': 400, 'payload': {}, 'text': ''}

    class FakeErrorResponse:
        def __init__(self, status_code, payload, text=''):
            self.status_code = status_code
            self._payload = payload
            self.text = text

        def json(self):
            if self._payload is None:
                raise ValueError('not json')
            return self._payload

    class FakeErrorClient:
        def __init__(self, *args, **kwargs):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, exc_type, exc, tb):
            return False

        async def request(self, method, url, **kwargs):
            return FakeErrorResponse(next_response['status'], next_response['payload'], next_response['text'])

    monkeypatch.setattr(httpx, 'AsyncClient', FakeErrorClient)

    # 400 Bad Request -> 400 CLOUDFLARE_CALLS_BAD_REQUEST with upstream details
    next_response.update(status=400, payload={'errorCode': 'invalid_sdp', 'errorDescription': 'Malformed SDP offer'}, text='')
    r400 = client.post(f'/api/v1/live-camera/{session_id}/cf/sessions/new', headers=student)
    assert r400.status_code == 400
    b400 = r400.json()
    assert b400['error']['code'] == 'CLOUDFLARE_CALLS_BAD_REQUEST'
    assert b400['error']['details']['upstream_status'] == 400
    assert 'Malformed SDP offer' in b400['detail']

    # 401 Unauthorized from Cloudflare -> 502 CLOUDFLARE_CALLS_AUTH_ERROR (never 401, never leaks secret)
    next_response.update(status=401, payload={'errorCode': 'unauthorized', 'errorDescription': 'Invalid app token'}, text='')
    r401 = client.post(f'/api/v1/live-camera/{session_id}/cf/sessions/new', headers=student)
    assert r401.status_code == 502
    b401 = r401.json()
    assert b401['error']['code'] == 'CLOUDFLARE_CALLS_AUTH_ERROR'
    assert b401['error']['details']['upstream_status'] == 401
    assert 'Invalid app token' in b401['detail']
    assert 'super-secret-never-leak' not in r401.text

    # 404 Not Found from Cloudflare -> 404 CLOUDFLARE_CALLS_NOT_FOUND
    next_response.update(status=404, payload={'errorCode': 'session_not_found', 'errorDescription': 'Session expired'}, text='')
    r404 = client.put(
        f'/api/v1/live-camera/{session_id}/cf/renegotiate',
        headers=student,
        json={'cf_session_id': 'expired-sess-1', 'sessionDescription': {'type': 'answer', 'sdp': 'v=0\r\n'}},
    )
    assert r404.status_code == 404
    b404 = r404.json()
    assert b404['error']['code'] == 'CLOUDFLARE_CALLS_NOT_FOUND'
    assert b404['error']['details']['upstream_status'] == 404

    # 500 Internal Server Error (non-JSON body) -> 502 CLOUDFLARE_CALLS_UPSTREAM_ERROR
    next_response.update(status=500, payload=None, text='Upstream edge failure')
    r500 = client.post(f'/api/v1/live-camera/{session_id}/cf/sessions/new', headers=student)
    assert r500.status_code == 502
    b500 = r500.json()
    assert b500['error']['code'] == 'CLOUDFLARE_CALLS_UPSTREAM_ERROR'
    assert b500['error']['details']['upstream_status'] == 500
    assert 'Upstream edge failure' in b500['detail']
