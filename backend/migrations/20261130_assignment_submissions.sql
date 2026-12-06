-- Development migration proposal; do not run against production without review.
CREATE TABLE assignment_submissions (
 id CHAR(36) NOT NULL PRIMARY KEY,
 task_id CHAR(36) NOT NULL,
 student_id CHAR(36) NOT NULL,
 revision_number INT NOT NULL,
 content TEXT NOT NULL,
 status VARCHAR(30) NOT NULL,
 submitted_at DATETIME(3) NULL,
 reviewed_by CHAR(36) NULL,
 feedback TEXT NULL,
 score DECIMAL(7,2) NULL,
 reviewed_at DATETIME(3) NULL,
 created_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
 updated_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
 UNIQUE KEY uq_assignment_revision(task_id, revision_number),
 KEY idx_submission_owner(task_id, student_id, revision_number),
 KEY idx_submission_student_status(student_id, status),
 CONSTRAINT fk_submission_task FOREIGN KEY(task_id) REFERENCES learning_tasks(id),
 CONSTRAINT fk_submission_student FOREIGN KEY(student_id) REFERENCES users(id),
 CONSTRAINT fk_submission_reviewer FOREIGN KEY(reviewed_by) REFERENCES users(id)
);
