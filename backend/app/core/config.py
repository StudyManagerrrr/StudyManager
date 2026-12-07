from pathlib import Path
import secrets

from pydantic import Field, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

ROOT=Path(__file__).resolve().parents[3]

class Settings(BaseSettings):
    app_env: str = 'development'
    database_url: str = ''
    ai_provider: str = ''
    ai_api_key: str = ''
    ai_base_url: str = ''
    ai_model: str = ''
    ai_timeout_seconds: int = Field(default=30, ge=5, le=180)
    ai_max_retries: int = Field(default=1, ge=0, le=3)
    webrtc_stun_urls: str = 'stun:stun.l.google.com:19302'
    webrtc_turn_urls: str = ''
    webrtc_turn_username: str = ''
    webrtc_turn_credential: str = ''
    cloudflare_calls_app_id: str = ''
    cloudflare_calls_app_secret: str = ''
    cloudflare_calls_api_token: str = ''
    pdf_storage_dir: Path = ROOT / 'storage' / 'private-pdf'
    pdf_max_upload_bytes: int = Field(default=20 * 1024 * 1024, ge=1024, le=100 * 1024 * 1024)
    pdf_max_pages: int = Field(default=300, ge=1, le=5000)
    pdf_max_extracted_chars: int = Field(default=500_000, ge=1024, le=20_000_000)
    pdf_chunk_chars: int = Field(default=1200, ge=256, le=8000)
    pdf_chunk_overlap: int = Field(default=180, ge=0, le=2000)
    ocr_provider: str = ''
    ocr_tesseract_lang: str = 'vie+eng'
    ocr_gemini_model: str = ''
    ocr_gemini_api_key: str = ''
    ocr_max_image_bytes: int = Field(default=10 * 1024 * 1024, ge=1024, le=25 * 1024 * 1024)
    ocr_timeout_seconds: int = Field(default=30, ge=1, le=120)
    pdf_ocr_max_pages: int = Field(default=10, ge=1, le=100)
    pdf_ocr_max_images_per_page: int = Field(default=5, ge=1, le=20)
    host: str = '127.0.0.1'
    port: int = 8765
    log_level: str = 'INFO'
    jwt_secret: str | None = None
    frontend_origin: str = 'http://localhost:5173'

    model_config = SettingsConfigDict(
        env_file=ROOT / '.env', extra='ignore', case_sensitive=False
    )

    @property
    def cloudflare_calls_secret(self) -> str:
        return (self.cloudflare_calls_app_secret or self.cloudflare_calls_api_token).strip()

    @model_validator(mode='after')
    def validate_jwt_secret(self):
        environment = self.app_env.lower()
        if not self.jwt_secret:
            if environment not in {'development', 'dev', 'test'}:
                raise ValueError('JWT_SECRET must be configured outside development')
            # A random, process-local dev key avoids a reusable hard-coded signing key.
            self.jwt_secret = secrets.token_urlsafe(48)
        elif len(self.jwt_secret) < 32 or any(
            marker in self.jwt_secret.lower()
            for marker in ('change-me', 'replace-with', 'placeholder', 'example')
        ):
            raise ValueError('JWT_SECRET must contain at least 32 non-placeholder characters')
        return self

settings=Settings()
