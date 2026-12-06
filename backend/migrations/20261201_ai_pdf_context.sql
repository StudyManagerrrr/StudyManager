-- Development migration proposal. Review and apply only to a non-production database.
-- Requires ai_conversations and ai_chat_messages from 20261129_ai_chat_conversations.sql.
CREATE TABLE ai_pdf_documents (
  id CHAR(36) NOT NULL PRIMARY KEY,
  user_id CHAR(36) NOT NULL,
  file_name VARCHAR(255) NOT NULL,
  storage_key VARCHAR(80) NOT NULL UNIQUE,
  mime_type VARCHAR(100) NOT NULL,
  file_size_bytes BIGINT NOT NULL,
  status VARCHAR(20) NOT NULL,
  page_count INT NULL,
  extracted_char_count INT NULL,
  failure_code VARCHAR(80) NULL,
  created_at DATETIME NOT NULL,
  updated_at DATETIME NOT NULL,
  INDEX idx_ai_pdf_documents_owner_created (user_id, created_at),
  CONSTRAINT fk_ai_pdf_documents_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE ai_pdf_chunks (
  id CHAR(36) NOT NULL PRIMARY KEY,
  document_id CHAR(36) NOT NULL,
  user_id CHAR(36) NOT NULL,
  page_number INT NOT NULL,
  chunk_index INT NOT NULL,
  content TEXT NOT NULL,
  created_at DATETIME NOT NULL,
  INDEX idx_ai_pdf_chunks_document_page (document_id, page_number, chunk_index),
  INDEX idx_ai_pdf_chunks_owner_document (user_id, document_id),
  CONSTRAINT fk_ai_pdf_chunks_document FOREIGN KEY (document_id) REFERENCES ai_pdf_documents(id) ON DELETE CASCADE,
  CONSTRAINT fk_ai_pdf_chunks_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE ai_pdf_conversation_documents (
  id CHAR(36) NOT NULL PRIMARY KEY,
  conversation_id CHAR(36) NOT NULL,
  document_id CHAR(36) NOT NULL,
  user_id CHAR(36) NOT NULL,
  created_at DATETIME NOT NULL,
  UNIQUE KEY uq_ai_pdf_conversation_document (conversation_id, document_id),
  INDEX idx_ai_pdf_conversation_documents_owner (user_id, conversation_id),
  CONSTRAINT fk_ai_pdf_context_conversation FOREIGN KEY (conversation_id) REFERENCES ai_conversations(id) ON DELETE CASCADE,
  CONSTRAINT fk_ai_pdf_context_document FOREIGN KEY (document_id) REFERENCES ai_pdf_documents(id) ON DELETE CASCADE,
  CONSTRAINT fk_ai_pdf_context_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE ai_pdf_message_sources (
  id CHAR(36) NOT NULL PRIMARY KEY,
  message_id CHAR(36) NOT NULL,
  document_id CHAR(36) NOT NULL,
  user_id CHAR(36) NOT NULL,
  file_name VARCHAR(255) NOT NULL,
  page_number INT NOT NULL,
  excerpt TEXT NOT NULL,
  created_at DATETIME NOT NULL,
  INDEX idx_ai_pdf_message_sources_message (message_id),
  INDEX idx_ai_pdf_message_sources_owner (user_id, document_id),
  CONSTRAINT fk_ai_pdf_sources_message FOREIGN KEY (message_id) REFERENCES ai_chat_messages(id) ON DELETE CASCADE,
  CONSTRAINT fk_ai_pdf_sources_document FOREIGN KEY (document_id) REFERENCES ai_pdf_documents(id) ON DELETE CASCADE,
  CONSTRAINT fk_ai_pdf_sources_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
