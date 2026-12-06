import asyncio
import httpx
from app.core.config import settings


class AIUnavailable(RuntimeError):
    pass


class AITimeout(AIUnavailable):
    pass


class AIRateLimitError(AIUnavailable):
    pass


class AIProviderError(AIUnavailable):
    pass


TRANSIENT_HTTP_STATUSES = {502, 503, 504}


class AIProvider:
    def __init__(self):
        self.key = settings.ai_api_key
        self.base = settings.ai_base_url
        self.model = settings.ai_model
        self.timeout = getattr(settings, 'ai_timeout_seconds', 30)
        self.max_retries = getattr(settings, 'ai_max_retries', 1)
        self.retry_backoff = 0.8

    def _configured(self):
        if not self.key or not self.base or not self.model:
            raise AIUnavailable('Configure AI_API_KEY, AI_BASE_URL, and AI_MODEL to enable AI features.')

    def _extract_content(self, response):
        response.raise_for_status()
        content = response.json()['choices'][0]['message']['content']
        if not isinstance(content, str) or not content.strip():
            raise AIProviderError('AI provider returned an empty response')
        return content.strip()

    def _raise_http_error(self, exc):
        if isinstance(exc, httpx.TimeoutException):
            raise AITimeout('AI provider request timed out') from exc
        if isinstance(exc, httpx.HTTPStatusError):
            status = exc.response.status_code
            if status == 429:
                raise AIRateLimitError('AI provider rate limit exceeded') from exc
            raise AIProviderError(f'AI provider returned HTTP {status}') from exc
        if isinstance(exc, httpx.HTTPError):
            raise AIUnavailable('AI provider is currently unavailable') from exc
        raise AIProviderError('AI provider returned an invalid response') from exc

    async def _post_chat(self, payload):
        self._configured()
        url = self.base.rstrip('/') + '/chat/completions'
        headers = {'Authorization': 'Bearer ' + self.key}
        last_exc = None
        for attempt in range(max(0, int(self.max_retries)) + 1):
            try:
                async with httpx.AsyncClient(timeout=httpx.Timeout(self.timeout, connect=5)) as c:
                    r = await c.post(url, headers=headers, json=payload)
                if r.status_code in TRANSIENT_HTTP_STATUSES and attempt < self.max_retries:
                    await asyncio.sleep(self.retry_backoff * (attempt + 1))
                    continue
                return self._extract_content(r)
            except AIUnavailable:
                raise
            except httpx.TimeoutException as exc:
                last_exc = exc
                if attempt < self.max_retries:
                    await asyncio.sleep(self.retry_backoff * (attempt + 1))
                    continue
                self._raise_http_error(exc)
            except (httpx.HTTPError, ValueError, KeyError, IndexError, TypeError) as exc:
                self._raise_http_error(exc)
        if last_exc is not None:
            self._raise_http_error(last_exc)

    async def complete(self, messages, system=None, max_tokens=1200):
        self._configured()
        if not isinstance(messages, list) or not messages:
            raise ValueError('At least one chat message is required')
        if any(
            not isinstance(item, dict)
            or item.get('role') not in {'user', 'assistant'}
            or not isinstance(item.get('content'), str)
            for item in messages
        ):
            raise ValueError('Chat messages must contain a valid role and text content')
        payload_messages = []
        if system:
            payload_messages.append({'role': 'system', 'content': system})
        payload_messages.extend(messages)
        return await self._post_chat({
            'model': self.model,
            'messages': payload_messages,
            'max_tokens': max_tokens,
        })

    async def complete_json(self, system, prompt):
        self._configured()
        return await self._post_chat({
            'model': self.model,
            'messages': [
                {'role': 'system', 'content': system},
                {'role': 'user', 'content': prompt},
            ],
            'response_format': {'type': 'json_object'},
        })
