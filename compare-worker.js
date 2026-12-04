importScripts("runtime/pyodide.js");
let runtime;
async function boot() {
  const py = await loadPyodide({indexURL:new URL("runtime/",self.location.href).href});
  const [pdf,engine,questions,agent]=await Promise.all(["runtime/pdf.zip","engine.py?v=direct2","report_qa.py?v=agent1","report_agent.py?v=agent1"].map(async url=>{
    const r=await fetch(url); if(!r.ok)throw Error("解析组件加载失败"); return r;
  }));
  py.unpackArchive(await pdf.arrayBuffer(),"zip");
  await py.runPythonAsync(await engine.text());
  await py.runPythonAsync(await questions.text());
  await py.runPythonAsync(await agent.text());
  py.runPython("indexes = {}");
  return py;
}
self.onmessage=async ({data})=>{
  let py;
  try{
    py=await(runtime??=boot());
    const {bytes,...params}=data;
    py.globals.set("request_text",JSON.stringify(params));
    if(bytes)py.FS.writeFile("report.pdf",new Uint8Array(bytes));
    const json=await py.runPythonAsync(`req=json.loads(request_text)
def dispatch():
    if req["op"]=="load":
        pages=read_pdf(open("report.pdf","rb").read())
        indexes[req["id"]]=index_pages(pages)
        return {"count":len(pages)}
    if req["op"]=="remove":
        indexes.pop(req["id"],None)
        return {}
    raise ValueError("未知操作")
if req["op"]=="multi":
    result=await ask_selected(req["q"],req["reports"],indexes,req["history"],req["config"],search,online)
elif req["op"]=="agent":
    result=await agent_step(req,indexes,search,online,report_sources,verify_report_answer)
elif req["op"]=="query":
    hits=search(indexes[req["id"]],req["q"],req["history"][-1][0] if req["history"] else "")
    result={"hits":hits[:4]} if req["mode"]=="search" else await ask(req["q"],req["history"],hits,req["config"],online)
else:
    result=dispatch()
json.dumps(result)`);
    postMessage({result:JSON.parse(json)});
  }catch(e){postMessage({error:String(e.message||e).trim().split("\n").at(-1).replace(/^ValueError: /,"")});}
  finally{if(py){py.runPython("globals().pop('request_text',None);globals().pop('req',None);None");if(py.FS.analyzePath("report.pdf").exists)py.FS.unlink("report.pdf");}}
};
