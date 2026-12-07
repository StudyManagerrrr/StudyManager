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
VERTEX_EXPRESS_BASE = 'https://aiplatform.googleapis.com/v1/publishers/google/models'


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

    def _is_vertex_express(self):
        key = (self.key or '').strip()
        base = (self.base or '').lower()
        return key.startswith('AQ.') or 'aiplatform.googleapis.com' in base

    def _extract_content(self, response):
        response.raise_for_status()
        content = response.json()['choices'][0]['message']['content']
        if not isinstance(content, str) or not content.strip():
            raise AIProviderError('AI provider returned an empty response')
        return content.strip()

    def _extract_vertex_content(self, response):
        response.raise_for_status()
        data = response.json()
        candidates = data.get('candidates') or []
        if not candidates:
            raise AIProviderError('AI provider returned an empty response')
        parts = (candidates[0].get('content') or {}).get('parts') or []
        texts = [p.get('text', '') for p in parts if isinstance(p, dict) and isinstance(p.get('text'), str)]
        content = ''.join(texts).strip()
        if not content:
            raise AIProviderError('AI provider returned an empty response')
        return content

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

    async def _post_with_retry(self, url, *, headers=None, params=None, payload=None, extractor=None):
        self._configured()
        extract = extractor or self._extract_content
        last_exc = None
        for attempt in range(max(0, int(self.max_retries)) + 1):
            try:
                async with httpx.AsyncClient(timeout=httpx.Timeout(self.timeout, connect=5)) as c:
                    kwargs = {'json': payload}
                    if headers is not None:
                        kwargs['headers'] = headers
                    if params is not None:
                        kwargs['params'] = params
                    r = await c.post(url, **kwargs)
                if r.status_code in TRANSIENT_HTTP_STATUSES and attempt < self.max_retries:
                    await asyncio.sleep(self.retry_backoff * (attempt + 1))
                    continue
                return extract(r)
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

    def _vertex_url(self):
        model_name = self.model.strip()
        if model_name.startswith('models/'):
            model_name = model_name[len('models/'):]
        base = self.base.rstrip('/')
        if 'aiplatform.googleapis.com' in base.lower():
            return f'{base}/{model_name}:generateContent'
        return f'{VERTEX_EXPRESS_BASE}/{model_name}:generateContent'

    def _vertex_payload(self, messages, system=None, max_tokens=1200, json_mode=False):
        contents = [
            {
                'role': 'model' if item['role'] == 'assistant' else 'user',
                'parts': [{'text': item['content']}],
            }
            for item in messages
        ]
        gen_cfg = {'maxOutputTokens': max_tokens}
        if json_mode:
            gen_cfg['responseMimeType'] = 'application/json'
        payload = {'contents': contents, 'generationConfig': gen_cfg}
        if system:
            payload['systemInstruction'] = {'parts': [{'text': system}]}
        return payload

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
        if self._is_vertex_express():
            return await self._post_with_retry(
                self._vertex_url(),
                params={'key': self.key.strip()},
                payload=self._vertex_payload(messages, system=system, max_tokens=max_tokens, json_mode=False),
                extractor=self._extract_vertex_content,
            )
        payload_messages = []
        if system:
            payload_messages.append({'role': 'system', 'content': system})
        payload_messages.extend(messages)
        return await self._post_with_retry(
            self.base.rstrip('/') + '/chat/completions',
            headers={'Authorization': 'Bearer ' + self.key},
            payload={
                'model': self.model,
                'messages': payload_messages,
                'max_tokens': max_tokens,
            },
        )

    async def complete_json(self, system, prompt):
        self._configured()
        if self._is_vertex_express():
            return await self._post_with_retry(
                self._vertex_url(),
                params={'key': self.key.strip()},
                payload=self._vertex_payload(
                    [{'role': 'user', 'content': prompt}],
                    system=system,
                    max_tokens=2048,
                    json_mode=True,
                ),
                extractor=self._extract_vertex_content,
            )
        return await self._post_with_retry(
            self.base.rstrip('/') + '/chat/completions',
            headers={'Authorization': 'Bearer ' + self.key},
            payload={
                'model': self.model,
                'messages': [
                    {'role': 'system', 'content': system},
                    {'role': 'user', 'content': prompt},
                ],
                'response_format': {'type': 'json_object'},
            },
        )
