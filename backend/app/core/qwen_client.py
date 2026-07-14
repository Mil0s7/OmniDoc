from openai import OpenAI
from typing import Optional
import logging

logger = logging.getLogger(__name__)


class QwenClient:
    def __init__(
        self,
        api_base: str,
        model: str,
        api_key: str = "omnidoc-local-key",
        timeout: float = 900,
        disable_thinking: bool = True,
    ):
        self.client = OpenAI(
            base_url=api_base,
            api_key=api_key,
            timeout=timeout,
        )
        self.model = model
        self.disable_thinking = disable_thinking

    def generate(
        self,
        messages: list[dict],
        temperature: float = 0.1,
        max_tokens: int = 4096,
        response_format: Optional[dict] = None,
    ) -> str:
        params = {
            "model": self.model,
            "messages": messages,
            "temperature": temperature,
            "max_tokens": max_tokens,
        }
        if self.disable_thinking:
            params["extra_body"] = {"chat_template_kwargs": {"enable_thinking": False}}

        try:
            messages = params["messages"]
            if not any(m.get("role") == "system" for m in messages):
                messages.insert(0, {"role": "system", "content": "CRITICAL: You must respond with ONLY the final answer. NEVER output any reasoning, thinking process, analysis, or step-by-step explanations. Do not use phrases like 'Here's a thinking process', 'Let me think', 'Step 1', 'Analysis:', etc. Provide direct, concise answers only. If asked for JSON, output ONLY valid JSON with no other text."})
            response = self.client.chat.completions.create(**params)
            msg = response.choices[0].message
            content = msg.content or ""
            if not content and hasattr(msg, 'reasoning_content') and msg.reasoning_content:
                content = msg.reasoning_content
            # Strip thinking/reasoning prefix - remove all reasoning steps
            import re
            # Remove numbered reasoning steps at the start
            content = re.sub(r'^\d+\.\s+\*\*?\w+[^:]*:?\s*', '', content, count=5, flags=re.MULTILINE)
            content = re.sub(r'^Here\'?s a thinking process:?[\s\S]*?(?=\n\d+\.\s+\*\*)', '', content, flags=re.MULTILINE)
            content = re.sub(r'^Thinking Process:?\s*', '', content, flags=re.IGNORECASE)
            content = content.strip()
            logger.info(f"Qwen generated {len(content)} chars")
            return content
        except Exception as e:
            logger.error(f"Qwen API error: {e}")
            raise

    def generate_stream(
        self,
        messages: list[dict],
        temperature: float = 0.1,
        max_tokens: int = 4096,
    ):
        try:
            extra_body = None
            if self.disable_thinking:
                extra_body = {"chat_template_kwargs": {"enable_thinking": False}}
            response = self.client.chat.completions.create(
                model=self.model,
                messages=messages,
                temperature=temperature,
                max_tokens=max_tokens,
                stream=True,
                extra_body=extra_body,
            )
            for chunk in response:
                if chunk.choices and chunk.choices[0].delta.content:
                    yield chunk.choices[0].delta.content
        except Exception as e:
            logger.error(f"Qwen streaming error: {e}")
            raise

qwen_client: Optional[QwenClient] = None


def get_qwen() -> QwenClient:
    global qwen_client
    if qwen_client is None:
        from app.core.config import get_settings
        settings = get_settings()
        qwen_client = QwenClient(
            api_base=settings.qwen_api_base,
            model=settings.qwen_model,
            api_key=settings.qwen_api_key,
            timeout=settings.qwen_timeout,
            disable_thinking=settings.qwen_disable_thinking,
        )
    return qwen_client
