"""Real OCR service supporting local Tesseract and Gemini Vision."""

from __future__ import annotations

import asyncio
import base64
import importlib.util
import io
import shutil
import subprocess

import httpx
from PIL import Image, UnidentifiedImageError

from app.core.config import settings

SUPPORTED_IMAGE_EXTENSIONS = {'.png', '.jpg', '.jpeg', '.webp'}
SUPPORTED_IMAGE_MIME_TYPES = {'image/png', 'image/jpeg', 'image/webp'}
_FORMAT_TO_MIME = {'PNG': 'image/png', 'JPEG': 'image/jpeg', 'WEBP': 'image/webp'}
_DEFAULT_GEMINI_MODEL = 'gemini-2.5-flash'
_GEMINI_GENERATE_CONTENT_URL = 'https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent'

_DEFAULT_OCR_PROMPT = (
    'Transcribe all readable text verbatim from this image, preserving line breaks '
    'and table/schedule rows. Output only the extracted text without commentary.'
)
_TIMETABLE_OCR_PROMPT = (
    'Extract the study timetable/schedule text verbatim from this image. Preserve weekdays, '
    'dates, subject names, start/end times (HH:MM), and room/location on clear lines. '
    'Output only the extracted text without commentary.'
)


class OCRUnavailable(RuntimeError):
    """Raised when no OCR backend is configured or the upstream OCR service is unavailable."""


class OCRError(RuntimeError):
    """Raised when the image is invalid/oversized or yields no readable text."""


def _tesseract_available() -> bool:
    return bool(shutil.which('tesseract'))


def _pytesseract_available() -> bool:
    return importlib.util.find_spec('pytesseract') is not None


def _is_missing_tesseract_resource(message: str) -> bool:
    lowered = (message or '').lower()
    return any(
        marker in lowered
        for marker in (
            'failed loading language',
            'error opening data file',
            'tessdata',
            'tesseract is not installed',
            'not found',
        )
    )


def _normalize_image(
    image_bytes: bytes, *, max_bytes: int, allow_convert: bool = False
) -> tuple[bytes, str, Image.Image]:
    """Validate image bytes and return (bytes, mime_type, opened PIL Image)."""
    if not image_bytes:
        raise OCRError('Image file is empty')
    if len(image_bytes) > max_bytes:
        raise OCRError('Image exceeds maximum allowed size for OCR')
    try:
        with Image.open(io.BytesIO(image_bytes)) as verified:
            verified.verify()
        img = Image.open(io.BytesIO(image_bytes))
        img.load()
    except (UnidentifiedImageError, OSError, ValueError) as exc:
        raise OCRError('Invalid or unreadable image file') from exc

    fmt = (img.format or '').upper()
    mime_type = _FORMAT_TO_MIME.get(fmt)
    if mime_type is None:
        if not allow_convert:
            img.close()
            raise OCRError('Unsupported image format for OCR')
        converted = io.BytesIO()
        rgb = img.convert('RGB') if img.mode not in {'RGB', 'RGBA', 'L'} else img
        rgb.save(converted, format='PNG')
        image_bytes = converted.getvalue()
        mime_type = 'image/png'
    return image_bytes, mime_type, img


class OCRService:
    """Real OCR service using local Tesseract or Gemini Vision."""

    def __init__(self):
        self.provider = (settings.ocr_provider or '').strip().lower()
        self.tesseract_lang = (settings.ocr_tesseract_lang or 'vie+eng').strip() or 'vie+eng'
        self.gemini_api_key = (settings.ocr_gemini_api_key or settings.ai_api_key or '').strip()
        raw_model = (settings.ocr_gemini_model or settings.ai_model or _DEFAULT_GEMINI_MODEL).strip()
        self.gemini_model = raw_model.removeprefix('models/') or _DEFAULT_GEMINI_MODEL
        self.max_image_bytes = settings.ocr_max_image_bytes
        self.timeout = settings.ocr_timeout_seconds

    def _resolve_backends(self) -> list[str]:
        if self.provider in {'none', 'disabled'}:
            raise OCRUnavailable('OCR is disabled by configuration.')
        if self.provider == 'tesseract':
            if not _tesseract_available():
                raise OCRUnavailable('Tesseract OCR binary is not installed.')
            return ['tesseract']
        if self.provider == 'gemini_vision':
            if not self.gemini_api_key:
                raise OCRUnavailable('Configure OCR_GEMINI_API_KEY or AI_API_KEY to enable Gemini Vision OCR.')
            return ['gemini_vision']
        if self.provider in {'', 'auto'}:
            backends: list[str] = []
            if _tesseract_available():
                backends.append('tesseract')
            if self.gemini_api_key:
                backends.append('gemini_vision')
            if backends:
                return backends
            raise OCRUnavailable(
                'OCR is not configured. Install Tesseract OCR or configure OCR_GEMINI_API_KEY / AI_API_KEY.'
            )
        raise OCRUnavailable(f'Unsupported OCR provider: {self.provider}')

    def _run_tesseract(self, img: Image.Image, image_bytes: bytes) -> str:
        if _pytesseract_available():
            import pytesseract

            try:
                text = pytesseract.image_to_string(
                    img, lang=self.tesseract_lang, timeout=self.timeout
                )
            except pytesseract.TesseractNotFoundError as exc:
                raise OCRUnavailable('Tesseract OCR binary is not installed.') from exc
            except pytesseract.TesseractError as exc:
                if _is_missing_tesseract_resource(str(exc)):
                    raise OCRUnavailable(
                        f'Tesseract language data "{self.tesseract_lang}" is not installed.'
                    ) from exc
                raise OCRError('Local Tesseract OCR failed to read the image') from exc
            except RuntimeError as exc:
                if 'timeout' in str(exc).lower():
                    raise OCRError('Local Tesseract OCR timed out') from exc
                raise OCRError('Local Tesseract OCR failed to read the image') from exc
            except Exception as exc:
                raise OCRError('Local Tesseract OCR failed to read the image') from exc
        else:
            executable = shutil.which('tesseract')
            if not executable:
                raise OCRUnavailable('Tesseract OCR binary is not installed.')
            try:
                proc = subprocess.run(
                    [executable, 'stdin', 'stdout', '-l', self.tesseract_lang],
                    input=image_bytes,
                    capture_output=True,
                    timeout=self.timeout,
                    check=False,
                )
            except FileNotFoundError as exc:
                raise OCRUnavailable('Tesseract OCR binary is not installed.') from exc
            except subprocess.TimeoutExpired as exc:
                raise OCRError('Local Tesseract OCR timed out') from exc
            except OSError as exc:
                raise OCRUnavailable('Local Tesseract OCR failed to start') from exc

            if proc.returncode != 0:
                stderr = (proc.stderr or b'').decode('utf-8', errors='replace')
                if _is_missing_tesseract_resource(stderr):
                    raise OCRUnavailable(
                        f'Tesseract language data "{self.tesseract_lang}" is not installed.'
                    )
                raise OCRError('Local Tesseract OCR failed to read the image')
            text = (proc.stdout or b'').decode('utf-8', errors='replace')

        cleaned = (text or '').strip()
        if not cleaned:
            raise OCRError('No readable text detected in image')
        return cleaned

    def _build_gemini_payload(
        self, image_bytes: bytes, mime_type: str, prompt: str, max_tokens: int
    ) -> dict:
        b64 = base64.b64encode(image_bytes).decode('ascii')
        return {
            'contents': [
                {
                    'parts': [
                        {'text': prompt},
                        {'inline_data': {'mime_type': mime_type, 'data': b64}},
                    ]
                }
            ],
            'generationConfig': {
                'temperature': 0,
                'maxOutputTokens': max_tokens,
            },
        }

    def _parse_gemini_response(self, response: httpx.Response) -> str:
        response.raise_for_status()
        data = response.json()
        if not isinstance(data, dict):
            raise OCRError('Gemini Vision OCR returned an invalid response')

        prompt_feedback = data.get('promptFeedback')
        if isinstance(prompt_feedback, dict) and prompt_feedback.get('blockReason'):
            raise OCRError('Gemini Vision OCR response was blocked')

        candidates = data.get('candidates')
        if not isinstance(candidates, list) or not candidates or not isinstance(candidates[0], dict):
            raise OCRError('Gemini Vision OCR returned no readable text')

        first = candidates[0]
        parts = ((first.get('content') or {}).get('parts')) if isinstance(first.get('content'), dict) else None
        text_chunks: list[str] = []
        if isinstance(parts, list):
            for part in parts:
                if isinstance(part, dict) and isinstance(part.get('text'), str):
                    text_chunks.append(part['text'])

        cleaned = ''.join(text_chunks).strip()
        if not cleaned:
            finish_reason = str(first.get('finishReason') or '').upper()
            if finish_reason in {'SAFETY', 'RECITATION', 'PROHIBITED_CONTENT', 'BLOCKLIST', 'SPII'}:
                raise OCRError('Gemini Vision OCR response was blocked')
            raise OCRError('Gemini Vision OCR returned no readable text')
        return cleaned

    async def _run_gemini_vision(
        self, image_bytes: bytes, mime_type: str, prompt: str, max_tokens: int
    ) -> str:
        if not self.gemini_api_key:
            raise OCRUnavailable('Configure OCR_GEMINI_API_KEY or AI_API_KEY to enable Gemini Vision OCR.')

        url = _GEMINI_GENERATE_CONTENT_URL.format(model=self.gemini_model)
        payload = self._build_gemini_payload(image_bytes, mime_type, prompt, max_tokens)
        try:
            async with httpx.AsyncClient(timeout=httpx.Timeout(self.timeout, connect=5)) as client:
                response = await client.post(
                    url,
                    headers={'x-goog-api-key': self.gemini_api_key},
                    json=payload,
                )
            return self._parse_gemini_response(response)
        except (OCRUnavailable, OCRError):
            raise
        except httpx.TimeoutException as exc:
            raise OCRError('Gemini Vision OCR request timed out') from exc
        except httpx.HTTPStatusError as exc:
            status = exc.response.status_code
            if status == 429:
                raise OCRError('Gemini Vision OCR quota exceeded (HTTP 429)') from exc
            if status >= 500:
                raise OCRError(f'Gemini Vision OCR upstream error (HTTP {status})') from exc
            raise OCRError(f'Gemini Vision OCR rejected image with HTTP {status}') from exc
        except httpx.HTTPError as exc:
            raise OCRUnavailable('Gemini Vision OCR is currently unavailable') from exc
        except (ValueError, KeyError, IndexError, TypeError) as exc:
            raise OCRError('Gemini Vision OCR returned an invalid response') from exc

    async def extract_text(
        self,
        image_bytes: bytes,
        *,
        timetable: bool = False,
        allow_convert: bool = False,
        max_tokens: int = 1600,
    ) -> str:
        """Validate image bytes and extract text using the active real OCR backend."""
        backends = self._resolve_backends()
        normalized_bytes, mime_type, img = _normalize_image(
            image_bytes, max_bytes=self.max_image_bytes, allow_convert=allow_convert
        )
        try:
            if backends[0] == 'tesseract':
                try:
                    return await asyncio.to_thread(self._run_tesseract, img, normalized_bytes)
                except OCRUnavailable:
                    if 'gemini_vision' not in backends:
                        raise
        finally:
            img.close()

        prompt = _TIMETABLE_OCR_PROMPT if timetable else _DEFAULT_OCR_PROMPT
        return await self._run_gemini_vision(normalized_bytes, mime_type, prompt, max_tokens)
