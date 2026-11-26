let runtime;
async function boot() {
  importScripts("runtime/pyodide.js");
  const base = new URL("runtime/", self.location.href).href;
  const py = await loadPyodide({indexURL:base});
  const [lib, code] = await Promise.all([fetch("runtime/pdf.zip"), fetch("engine.py?v=direct2")]);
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
      const raw = await py.runPythonAsync(`req=json.loads(request_text)
hits=search(chunks,req["question"],req["history"][-1][0] if req["history"] else "")
if req["mode"]=="search":
    result={"status":"search","hits":hits[:4]}
else:
    result=await ask(req["question"],req["history"],hits,req["config"],online)
json.dumps(result)`);
      postMessage({result:JSON.parse(raw)});
    }
  } catch(e) {
    const lines=String(e.message||e).trim().split("\n");
    postMessage({error:lines.at(-1).replace(/^ValueError: /,"")});
  } finally {
    if(py){py.runPython("globals().pop('request_text',None); globals().pop('req',None); None");if(py.FS.analyzePath("input.pdf").exists)py.FS.unlink("input.pdf");}
  }
};
