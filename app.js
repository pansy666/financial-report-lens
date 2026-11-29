const $ = id => document.getElementById(id);
let busy=false, active=null, worker=null, history=[], config={key:"",model:"deepseek-flash"};
const intro=$("intro").cloneNode(true);
function lock(value) {
  busy=value;
  for(const id of ["send","file","sample","mode","settings","stock","lookupBtn","reportList","useReport"]) $(id).disabled=value;
}
function inform(message){$("status").textContent=message;}
function run(instance,data,transfer=[]) {
  return new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>{instance.terminate();if(instance===worker){worker=null;active=null;history=[];$("doc").textContent="请重新载入报告";$("original").hidden=true;}reject(Error("处理超时，请重新载入较小的报告。"));},120000);
    instance.onmessage=({data})=>{clearTimeout(timer);data.error?reject(Error(data.error)):resolve(data.result);};
    instance.onerror=()=>{clearTimeout(timer);reject(Error("无法启动文档处理组件。请刷新页面后重试。"));};
    instance.postMessage(data,transfer);
  });
}
async function load(source,name,disclosure=null){
  if(busy)return;
  lock(true);inform("正在读取文档并建立页码索引…");
  let next;
  try{
    const blob=await source();
    if(blob.size>32*1024**2)throw Error("文件超过 32 MB，请选择较小的 PDF。");
    const bytes=await blob.arrayBuffer();
    next=new Worker("worker.js?v=direct2");
    const result=await run(next,{type:"load",bytes},[bytes]);
    worker?.terminate();worker=next;next=null;
    if(active)URL.revokeObjectURL(active.url);
    active={name,url:URL.createObjectURL(new Blob([blob],{type:"application/pdf"}))};history=[];
    $("stream").replaceChildren(intro.cloneNode(true));$("doc").textContent=name+" · "+result.count+" 页";
    $("disclosure").hidden=!disclosure;
    if(disclosure)$("disclosure").href=disclosure;
    $("original").href=active.url;$("original").hidden=false;
    inform(result.empty?"已就绪，其中 "+result.empty+" 页未提取到文字。":"报告已就绪。");
  }catch(e){inform(e.message);}finally{next?.terminate();lock(false);$("file").value="";}
}
$("file").onchange=e=>{const f=e.target.files[0];if(f)load(()=>f,f.name);};
$("sample").onclick=()=>load(async()=>{const r=await fetch("sample.pdf");if(!r.ok)throw Error("示例下载失败。");return r.blob();},"星禾科技三季度报告（教学示例）");
for(const event of ["dragover","dragleave","drop"]) $("drop").addEventListener(event,e=>{e.preventDefault();$("drop").classList.toggle("over",event==="dragover");if(event==="drop"){const f=e.dataTransfer.files[0];if(f)load(()=>f,f.name);}});
$("stream").onclick=e=>{if(e.target.closest(".prompts button")){$("question").value=e.target.textContent;$("question").focus();}};
$("settings").onclick=()=>{$("key").value=config.key;$("model").value=config.model;$("modal").showModal();};
$("forget").onclick=()=>{config.key="";$("modal").close();inform("本页密钥已清除。");};
$("modal").addEventListener("close",()=>{$("key").value="";});
$("close").onclick=()=>$("modal").close();
$("config").onsubmit=e=>{e.preventDefault();config={key:$("key").value.trim(),model:$("model").value.trim()};$("key").value="";$("modal").close();inform(config.key?"模型设置已保存，可以提问。":"密钥已清除。");};
function bubble(label,text,kind=""){
  const el=document.createElement("article"),name=document.createElement("small");el.className="msg "+kind;
  name.textContent=label;el.append(name,document.createTextNode(text));$("stream").append(el);return el;
}
function cite(el,page,quote){
  const block=document.createElement("blockquote"),link=document.createElement("a");block.textContent=quote;
  link.href=active.url+"#page="+page;link.textContent="查看 PDF 第 "+page+" 页 ↗";link.target="_blank";link.rel="noopener";el.append(block,link);
}
$("question").onkeydown=e=>{if(e.key==="Enter"&&!e.shiftKey&&!e.isComposing&&e.keyCode!==229){e.preventDefault();$("composer").requestSubmit();}};
$("composer").onsubmit=async e=>{
  e.preventDefault();if(busy)return;
  const question=$("question").value.trim(),mode=$("mode").value;
  if(!active){inform("请先载入在线财报、上传 PDF 或选择教学示例。");$("file").focus();return;}
  if(!question){$("question").focus();return;}
  if(mode==="ai"&&!config.key){$("settings").click();return;}
  $("intro")?.remove();bubble("你",question,"user");lock(true);inform(mode==="ai"?"正在检索原文并等待模型回答…":"正在按页检索…");
  try{
    const r=await run(worker,{type:"ask",question,mode,history,config: mode==="ai" ? config : {}});
    if(mode==="search"){
      const el=bubble("原文检索",r.hits.length?"相关原文片段":"未找到相关片段，请换个指标名称。");
      for(const hit of r.hits)cite(el,hit.page,hit.text);
    }else{
      const el=bubble(r.status==="matched"?"研页 · 引文匹配":r.status==="review"?"研页 · 需人工复核":"研页 · 证据不足",r.answer,r.status);
      if(r.quote){cite(el,r.page,r.quote);const note=document.createElement("small");note.textContent=[...r.notes,"模型自评置信度 "+Math.round(r.confidence*100)+"%"].join(" · ");el.append(note);}
      history.push([question,r.status==="matched"?r.answer:"上次回答缺少已核实证据"]);history=history.slice(-4);
    }
    $("question").value="";inform("查询完成。");
  }catch(err){bubble("查询未完成",err.message,"review");inform("可保留问题并重新发送。");}
  finally{lock(false);$("stream").scrollTop=$("stream").scrollHeight;}
};

const catalogURL = "https://np-anotice-stock.eastmoney.com/api/security/ann";
const detailURL = "https://np-cnotice-stock.eastmoney.com/api/content/ann";
let reports = [];

async function fetchSource(url) {
  const response = await fetch(url, {credentials:"omit", referrerPolicy:"no-referrer", signal:AbortSignal.timeout(30000)});
  if (!response.ok) throw Error("公告服务暂时不可用（HTTP " + response.status + "）。");
  return response;
}

function clearReports() {
  reports = [];
  $("reports").hidden = true;
  $("reportList").replaceChildren();
  $("lookupStatus").textContent = "";
}
$("stock").oninput = clearReports;
$("lookup").onsubmit = async event => {
  event.preventDefault();
  if (busy) return;
  clearReports();
  const code = $("stock").value.trim();
  const status = $("lookupStatus");
  if (!/^\d{6}$/.test(code)) {
    status.textContent = "请输入六位 A 股股票代码。";
    return;
  }
  lock(true);
  status.textContent = "正在查询东方财富公告…";
  try {
    const url = new URL(catalogURL);
    url.search = new URLSearchParams({sr:"-1",page_size:"100",page_index:"1",ann_type:"A",stock_list:code,f_node:"1"});
    const payload = await (await fetchSource(url)).json();
    if (!Array.isArray(payload.data?.list)) throw Error("公告目录未能返回，请稍后重试。");
    reports = payload.data.list.filter(row =>
      /^AN[0-9]+$/.test(row.art_code) && row.codes?.some(c => c.stock_code === code)
      && row.columns?.some(c => /^(一季度|三季度|半年度|年度)报告全文$/.test(c.column_name))
    );
    for (const [i,row] of reports.entries()) {
      $("reportList").add(new Option(row.title, String(i)));
    }
    $("reports").hidden = !reports.length;
    status.textContent = reports.length ? "东方财富 · 找到 " + reports.length + " 份定期报告" : "近期公告中未找到定期报告，请核对代码或上传 PDF。";
  } catch (error) {
    status.textContent = "查询失败，请检查网络后重试。" + (error.message || "");
  } finally {
    lock(false);
  }
};

$("useReport").onclick = () => {
  const row = reports[$("reportList").selectedIndex];
  if (!row || busy) return;
  const code = $("stock").value.trim();
  load(async () => {
    const url = new URL(detailURL);
    url.search = new URLSearchParams({art_code:row.art_code,page_index:"1",client_source:"web"});
    const detail = (await (await fetchSource(url)).json()).data;
    const attachment = detail?.attach_list?.find(a => a.attach_url?.startsWith("https://pdf.dfcfw.com/pdf/"));
    if (detail?.art_code !== row.art_code || !attachment) throw Error("公告缺少可读取的 PDF 附件，请选择其他报告。");
    if (Number(attachment.attach_size) > 32768) throw Error("财报超过 32 MB，请选择较小的报告。");
    return (await fetchSource(attachment.attach_url)).blob();
  }, row.title, "https://data.eastmoney.com/notices/detail/" + code + "/" + row.art_code + ".html");
};
