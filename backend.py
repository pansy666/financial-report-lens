"""WSGI endpoint for Report Lens. Run one threaded Gunicorn worker."""
import asyncio
import json
import os
import sys
import threading
import time
from collections import deque
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

if (Path(__file__).parent / "dist").is_dir():
    sys.path.insert(0, str(Path(__file__).parent / "dist"))
from engine import ask

ORIGIN = "https://pansy666.github.io"
calls = deque()
lock = threading.Lock()


def reserve() -> bool:
    with lock:
        now = time.monotonic()
        while calls and calls[0] <= now - 3600:
            calls.popleft()
        if len(calls) >= 30:
            return False
        calls.append(now)
        return True


def bounded_string(value, limit: int) -> bool:
    return isinstance(value, str) and bool(value.strip()) and len(value) <= limit


def parse_input(data: dict) -> tuple:
    if not isinstance(data, dict) or set(data) != {"question", "history", "evidence"}:
        raise ValueError
    question, history, evidence = data["question"], data["history"], data["evidence"]
    if not bounded_string(question, 1200) or not isinstance(history, list) or len(history) > 4:
        raise ValueError
    if not all(isinstance(pair, list) and len(pair) == 2 and bounded_string(pair[0],1200)
               and bounded_string(pair[1],2400) for pair in history):
        raise ValueError
    if not isinstance(evidence, list) or len(evidence) > 8:
        raise ValueError
    for hit in evidence:
        if (not isinstance(hit, dict) or set(hit) != {"page","text"} or type(hit["page"]) is not int
                or not 1 <= hit["page"] <= 800 or not bounded_string(hit["text"],1280)):
            raise ValueError
    return question, history, evidence


async def deepseek(config: dict, payload: dict) -> dict:
    request = Request("https://api.deepseek.com/chat/completions",
        data=json.dumps({**payload,"thinking":{"type":"disabled"},"max_tokens":1100}).encode(),
        headers={"Content-Type":"application/json","Authorization":"Bearer "+config["key"]})
    with urlopen(request, timeout=65) as response:
        return json.load(response)


def application(env, start_response):
    headers = [("Content-Type","application/json; charset=utf-8"),("Cache-Control","no-store"),
               ("Vary","Origin")]
    def reply(status, data):
        start_response(status, headers)
        return [json.dumps(data, ensure_ascii=False).encode()]

    origin = env.get("HTTP_ORIGIN")
    if origin and origin != ORIGIN:
        return reply("403 Forbidden", {"error":"来源不受支持。"})
    headers.extend([("Access-Control-Allow-Origin",ORIGIN),("Access-Control-Allow-Methods","POST, OPTIONS"),
                    ("Access-Control-Allow-Headers","Content-Type")])
    path, method = env["PATH_INFO"], env["REQUEST_METHOD"]
    if path == "/health" and method == "GET":
        return reply("200 OK", {"ok":True})
    if path != "/api/chat":
        return reply("404 Not Found", {"error":"接口不存在。"})
    if method == "OPTIONS":
        return reply("200 OK", {})
    if method != "POST":
        return reply("405 Method Not Allowed", {"error":"仅接受 POST 请求。"})
    key = os.getenv("DEEPSEEK_API_KEY")
    if os.getenv("CHAT_ENABLED") != "1" or not key:
        return reply("503 Service Unavailable", {"error":"站点管理员已暂停模型问答。原文检索仍可使用。"})
    if env.get("CONTENT_TYPE","").split(";")[0] != "application/json":
        return reply("415 Unsupported Media Type", {"error":"需要 JSON。"})
    try:
        length = int(env.get("CONTENT_LENGTH") or 0)
        if not 0 < length <= 100000:
            return reply("413 Payload Too Large", {"error":"请求大小超限。"})
        question, history, hits = parse_input(json.loads(env["wsgi.input"].read(length)))
    except (ValueError, RecursionError):
        return reply("400 Bad Request", {"error":"问题、历史或引用片段格式错误。"})
    if hits and not reserve():
        return reply("429 Too Many Requests", {"error":"本站本小时问答额度已用完，请稍后再试。"})
    try:
        config = {"model":"deepseek-flash","key":key}
        result = asyncio.run(ask(question, history, hits, config, deepseek))
    except HTTPError as exc:
        hint = {401:"密钥无效",402:"账户余额不足",429:"模型服务限流"}.get(exc.code,"模型服务异常")
        return reply("502 Bad Gateway", {"error":"模型调用失败：" + hint + "。请联系管理员。"})
    except (URLError, TimeoutError, OSError):
        return reply("502 Bad Gateway", {"error":"模型服务暂时无法连接，请稍后重试。"})
    except ValueError:
        return reply("502 Bad Gateway", {"error":"模型未及时返回合格的回答，请稍后重试。"})
    return reply("200 OK", result)
