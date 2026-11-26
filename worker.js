let runtime;
async function boot() {
  importScripts("runtime/pyodide.js");
  const base = new URL("runtime/", self.location.href).href;
  const py = await loadPyodide({indexURL:base});
  const [lib, code] = await Promise.all([fetch("runtime/pdf.zip"), fetch("engine.py")]);
  if (!lib.ok || !code.ok) throw Error("无法加载解析组件，请刷新页面。");
  py.unpackArchive(await lib.arrayBuffer(),"zip");
  await py.runPythonAsync(await code.text());
  return py;
}
self.onmessage = async ({data}) => {
  let py;
  try {
    py = await (runtime ??= boot());
    if (data.type === "load") {
      py.FS.writeFile("input.pdf",new Uint8Array(data.bytes));
      const result = py.runPython('pages = read_pdf(open("input.pdf","rb").read())\nchunks = index_pages(pages)\njson.dumps({"count":len(pages),"empty":sum(not x for x in pages)})');
      postMessage({result:JSON.parse(result)});
    } else {
      py.globals.set("request_text",JSON.stringify(data));
      const evidence = JSON.parse(py.runPython(`req=json.loads(request_text)
hits=search(chunks,req["question"],req["history"][-1][0] if req["history"] else "")
json.dumps(hits)`));
      if (data.mode === "search") {
        postMessage({result:{status:"search", hits:evidence.slice(0,4)}});
      } else if (!evidence.length) {
        postMessage({result:{status:"missing", answer:"相关片段中未找到足够证据。请补充报告期或指标名称。"}});
      } else {
        const config = await (await fetch("api-config.json", {cache:"no-store"})).json();
        if (!config.origin) throw Error("模型服务尚未启用。请先使用原文检索。");
        const endpoint = new URL("/api/chat", config.origin);
        if (endpoint.protocol !== "https:") throw Error("模型服务地址配置错误。");
        let response;
        try {
          response = await fetch(endpoint, {method:"POST", credentials:"omit",
            headers:{"Content-Type":"application/json"}, signal:AbortSignal.timeout(110000),
            body:JSON.stringify({question:data.question, history:data.history, evidence})});
        } catch {
          throw Error("模型服务暂时无法连接，请稍后重试或使用原文检索。");
        }
        const result = await response.json().catch(()=>({error:"模型服务暂时不可用，请稍后重试。"}));
        if (!response.ok || result.error) throw Error(result.error || "模型服务返回错误。");
        postMessage({result});
      }
    }
  } catch(e) {
    const lines=String(e.message||e).trim().split("\n");
    postMessage({error:lines.at(-1).replace(/^ValueError: /,"")});
  } finally {
    if(py){py.runPython("globals().pop('request_text',None); globals().pop('req',None); None");if(py.FS.analyzePath("input.pdf").exists)py.FS.unlink("input.pdf");}
  }
};
