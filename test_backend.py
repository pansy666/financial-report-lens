import io
import json
import pytest
import backend

def post(data):
    body = json.dumps(data).encode()
    env = {"REQUEST_METHOD":"POST","PATH_INFO":"/api/chat","CONTENT_TYPE":"application/json",
           "CONTENT_LENGTH":str(len(body)),"wsgi.input":io.BytesIO(body),"HTTP_ORIGIN":backend.ORIGIN}
    status = []
    res = backend.application(env, lambda code,headers: status.append(code))
    return status[0], json.loads(res[0])

@pytest.fixture
def request_data(monkeypatch):
    monkeypatch.setenv("CHAT_ENABLED","1")
    monkeypatch.setenv("DEEPSEEK_API_KEY","unit-test-only")
    backend.calls.clear()
    return {"question":"收入是多少？","history":[],"evidence":[{"page":2,"text":"收入为 12 亿元。"}]}

def test_request(request_data,monkeypatch):
    async def stub(config,payload):
        assert config["key"] == "unit-test-only" and payload["model"] == "deepseek-flash"
        out = {"found":True,"answer":"收入为 12 亿元。","page":2,"quote":"收入为 12 亿元。",
               "value":"12","unit":"亿元","confidence":0.9}
        return {"choices":[{"message":{"content":json.dumps(out)}}]}
    monkeypatch.setattr(backend,"deepseek",stub)
    status,result=post(request_data)
    assert status == "200 OK" and result["status"] == "matched"

def test_stop(request_data,monkeypatch):
    monkeypatch.setenv("CHAT_ENABLED","0")
    assert post(request_data)[0].startswith("503") and not backend.calls

def test_no_key(request_data,monkeypatch):
    monkeypatch.delenv("DEEPSEEK_API_KEY")
    assert post(request_data)[0].startswith("503")

def test_client_cannot_override_model(request_data):
    assert post({**request_data,"model":"other"})[0].startswith("400")

def test_limit(request_data):
    for _ in range(30):
        assert backend.reserve()
    assert post(request_data)[0].startswith("429")
