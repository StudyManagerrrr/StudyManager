"""Private filesystem storage and page-aware text extraction for AI reference PDFs."""

from __future__ import annotations

import math
import re
import unicodedata
from pathlib import Path

from pypdf import PdfReader

from app.services.ocr import OCRError, OCRService, OCRUnavailable


class PDFProcessingError(ValueError):
    def __init__(self, code: str):
        self.code = code
        super().__init__(code)


class PrivatePDFStorage:
    """Generated-key filesystem adapter. The root must not be web-served."""

    def __init__(self, root: str | Path):
        self.root = Path(root).expanduser().resolve()

    def path_for(self, storage_key: str) -> Path:
        if not re.fullmatch(r'[0-9a-f-]{36}\.pdf', storage_key):
            raise ValueError('Invalid private storage key')
        path = (self.root / storage_key).resolve()
        if path.parent != self.root:
            raise ValueError('Storage key escaped the private root')
        return path

    def write(self, storage_key: str, content: bytes) -> Path:
        self.root.mkdir(mode=0o700, parents=True, exist_ok=True)
        try:
            self.root.chmod(0o700)
        except OSError:
            pass
        path = self.path_for(storage_key)
        temporary = path.with_suffix('.tmp')
        try:
            with temporary.open('xb') as target:
                target.write(content)
            temporary.replace(path)
            try:
                path.chmod(0o600)
            except OSError:
                pass
        finally:
            temporary.unlink(missing_ok=True)
        return path

    def delete(self, storage_key: str) -> None:
        self.path_for(storage_key).unlink(missing_ok=True)


def _load_pdf_reader(path: str | Path, *, max_pages: int) -> tuple[int, PdfReader]:
    reader = PdfReader(str(path), strict=False)
    if reader.is_encrypted:
        raise PDFProcessingError('PDF_PASSWORD_PROTECTED')
    page_count = len(reader.pages)
    if page_count == 0:
        raise PDFProcessingError('PDF_EMPTY')
    if page_count > max_pages:
        raise PDFProcessingError('PDF_TOO_MANY_PAGES')
    return page_count, reader


def _chunk_page_text(
    text: str,
    *,
    page_number: int,
    chunk_chars: int,
    step: int,
    total_chars: int,
    max_chars: int,
) -> tuple[int, list[dict]]:
    total_chars += len(text)
    if total_chars > max_chars:
        raise PDFProcessingError('PDF_TEXT_TOO_LARGE')
    page_chunks: list[dict] = []
    start = 0
    chunk_index = 0
    while start < len(text):
        end = min(len(text), start + chunk_chars)
        if end < len(text):
            boundary = text.rfind(' ', start + chunk_chars // 2, end)
            if boundary > start:
                end = boundary
        content = text[start:end].strip()
        if content:
            page_chunks.append({'page_number': page_number, 'chunk_index': chunk_index, 'content': content})
            chunk_index += 1
        if end >= len(text):
            break
        start = max(start + 1, end - (chunk_chars - step))
    return total_chars, page_chunks


def extract_pdf_chunks(path: str | Path, *, chunk_chars: int, overlap: int, max_pages: int, max_chars: int) -> tuple[int, int, list[dict]]:
    try:
        page_count, reader = _load_pdf_reader(path, max_pages=max_pages)
        chunks: list[dict] = []
        total_chars = 0
        step = max(1, chunk_chars - min(overlap, chunk_chars - 1))
        for page_number, page in enumerate(reader.pages, start=1):
            text = (page.extract_text() or '').replace('\x00', '').strip()
            if not text:
                continue
            total_chars, page_chunks = _chunk_page_text(
                text,
                page_number=page_number,
                chunk_chars=chunk_chars,
                step=step,
                total_chars=total_chars,
                max_chars=max_chars,
            )
            chunks.extend(page_chunks)
        if not chunks:
            raise PDFProcessingError('PDF_NO_TEXT')
        return page_count, total_chars, chunks
    except PDFProcessingError:
        raise
    except Exception as exc:
        raise PDFProcessingError('PDF_INVALID') from exc


async def extract_pdf_chunks_async(
    path: str | Path,
    *,
    chunk_chars: int,
    overlap: int,
    max_pages: int,
    max_chars: int,
    ocr_max_pages: int = 10,
    ocr_max_images_per_page: int = 5,
    ocr_service: OCRService | None = None,
) -> tuple[int, int, list[dict]]:
    """Extract text chunks from a PDF, falling back to OCR on image-only pages."""
    try:
        page_count, reader = _load_pdf_reader(path, max_pages=max_pages)
        chunks: list[dict] = []
        total_chars = 0
        step = max(1, chunk_chars - min(overlap, chunk_chars - 1))
        ocr_pages_attempted = 0
        saw_ocr_unavailable = False
        ocr = ocr_service or OCRService()

        for page_number, page in enumerate(reader.pages, start=1):
            text = (page.extract_text() or '').replace('\x00', '').strip()
            if not text and ocr_pages_attempted < ocr_max_pages:
                try:
                    images = list(page.images)[:ocr_max_images_per_page]
                except Exception:
                    images = []
                if images:
                    ocr_pages_attempted += 1
                    ocr_parts: list[str] = []
                    for img in images:
                        try:
                            extracted = await ocr.extract_text(img.data, allow_convert=True)
                            if extracted:
                                ocr_parts.append(extracted)
                        except OCRUnavailable:
                            saw_ocr_unavailable = True
                            break
                        except OCRError:
                            continue
                    text = '\n'.join(ocr_parts).replace('\x00', '').strip()
            if not text:
                continue
            total_chars, page_chunks = _chunk_page_text(
                text,
                page_number=page_number,
                chunk_chars=chunk_chars,
                step=step,
                total_chars=total_chars,
                max_chars=max_chars,
            )
            chunks.extend(page_chunks)

        if not chunks:
            if saw_ocr_unavailable:
                raise PDFProcessingError('OCR_UNAVAILABLE')
            raise PDFProcessingError('PDF_NO_TEXT')
        return page_count, total_chars, chunks
    except PDFProcessingError:
        raise
    except Exception as exc:
        raise PDFProcessingError('PDF_INVALID') from exc


_STOP_WORDS = {
    'the', 'and', 'for', 'with', 'from', 'that', 'this', 'what', 'when', 'where', 'which', 'who', 'why', 'how',
    'are', 'was', 'were', 'will', 'would', 'could', 'should', 'have', 'has', 'had', 'can', 'into', 'about', 'please',
    'cua', 'la', 'nhung', 'mot', 'cac', 'cho', 'voi', 'trong', 'tren', 'duoi', 'nhu', 'nao', 'gi', 'tai',
}


def _tokens(value: str) -> list[str]:
    normalized = unicodedata.normalize('NFD', value.casefold())
    normalized = ''.join(char for char in normalized if unicodedata.category(char) != 'Mn')
    normalized = normalized.replace('đ', 'd')
    return [token for token in re.findall(r'[a-z0-9]{2,}', normalized) if token not in _STOP_WORDS]


def rank_pdf_chunks(query: str, chunks: list[dict], *, limit: int = 6, max_context_chars: int = 10000) -> list[dict]:
    terms = set(_tokens(query))
    if not terms:
        return []
    ranked = []
    for chunk in chunks:
        words = _tokens(chunk.get('content', ''))
        counts = {term: words.count(term) for term in terms}
        score = sum(math.log1p(count) for count in counts.values() if count)
        if score > 0:
            ranked.append((score, chunk))
    ranked.sort(key=lambda row: (-row[0], row[1].get('document_id', ''), row[1].get('page_number', 0), row[1].get('chunk_index', 0)))
    selected = []
    remaining = max_context_chars
    for _score, chunk in ranked:
        content = chunk['content']
        if remaining <= 0:
            break
        if len(content) > remaining:
            content = content[:remaining]
        selected.append({**chunk, 'content': content})
        remaining -= len(content)
        if len(selected) >= limit:
            break
    return selected
