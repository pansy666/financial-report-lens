const $=id=>document.getElementById(id);
const docs=new Map();
let busy=false, history=[], config={key:"",model:"deepseek-flash"}, companies, reports=[], code="";
let worker, queue=Promise.resolve();
const intro=$("intro").cloneNode(true);
function el(tag,text="",cls=""){const n=document.createElement(tag);n.textContent=text;if(cls)n.className=cls;return n;}
function button(text,fn,cls="flat"){const b=el("button",text,cls);b.type="button";b.onclick=fn;return b;}
function link(text,url){const a=el("a",text);a.href=url;a.target="_blank";a.rel="noopener";return a;}
function inform(text){$("status").textContent=text;}
function lock(value){
  busy=value;
  for(const n of document.querySelectorAll("aside input,aside button,aside select,#send,#settings,#mode"))n.disabled=value;
  syncAutoReport();
}
function syncAutoReport(){
  $("autoReport").disabled=busy||$("mode").value!=="ai";
}
$("mode").onchange=syncAutoReport;
function rpc(data,transfer=[]){
  const job=queue.then(()=>new Promise((resolve,reject)=>{
    worker??=new Worker("compare-worker.js?v=agent1");
    worker.onmessage=({data:r})=>r.error?reject(Error(r.error)):resolve(r.result);
    worker.onerror=()=>reject(Error("Python 运行环境出错，请刷新后重新载入。"));
    worker.postMessage(data,transfer);
  }));
  queue=job.catch(()=>{});return job;
}
function selected(){return [...docs.values()].filter(d=>d.checked);}
function label(d){return d.name;}
function resetProof(){const p=$("evidence");p.classList.remove("open");$("hideEv").hidden=true;$("proof").textContent="点击回答中的引用，查看对应报告和页码。";}
$("hideEv").onclick=resetProof;
function proof(d,f){
  $("evidence").classList.add("open");$("hideEv").hidden=false;
  const box=$("proof");box.replaceChildren(el("strong",label(d)),el("small","PDF 第 "+f.page+" 页"));
  if(f.context)box.append(el("pre",f.context));box.append(el("pre",f.quote),link("打开 PDF 此页 ↗",d.url+"#page="+f.page));
}
function refButton(d,f,text){return button(text,()=>proof(d,f),"value");}
function resetChat(){history=[];$("stream").replaceChildren(intro.cloneNode(true));resetProof();}
function drawDocs(){
  const list=$("documents");list.replaceChildren();$("doc").textContent=docs.size?"已选 "+selected().length+" / "+docs.size+" 份":"尚未加入报告";
  for(const d of docs.values()){
    const row=el("div","","docrow"),lbl=el("label"),cb=el("input");cb.type="checkbox";cb.checked=d.checked;
    cb.disabled=busy;
    cb.onchange=()=>{if(busy){cb.checked=d.checked;return;}d.checked=cb.checked;resetChat();drawDocs();};lbl.append(cb,document.createTextNode(label(d)));row.append(lbl,el("small",d.source+" · 已解析 "+d.count+" 页"),link("PDF 原文",d.url));
    if(d.disclosure)row.append(link("公告",d.disclosure));
    const remove=button("移除",async()=>{if(busy)return;docs.delete(d.id);URL.revokeObjectURL(d.url);await rpc({op:"remove",id:d.id});resetChat();drawDocs();});
    remove.disabled=busy;
    row.append(remove);list.append(row);
  }
}
async function fetchSource(url){
  const r=await fetch(url,{credentials:"omit",referrerPolicy:"no-referrer",signal:AbortSignal.timeout(30000)});
  if(!r.ok)throw Error("来源服务返回 HTTP "+r.status);return r;
}
async function add(blob,name,source,meta={},select=true){
  if(blob.size>32*1024**2)throw Error("文件超过 32 MB。");
  const bytes=await blob.arrayBuffer(),digest=await crypto.subtle.digest("SHA-256",bytes);
  const id=Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,"0")).join("");
  if(docs.has(id)){
    const doc=docs.get(id);
    if(select)doc.checked=true;
    return {doc,message:select?"已存在，已选中":"已载入"};
  }
  const data=await rpc({op:"load",id,name,bytes},[bytes]);
  const doc={...data,...meta,id,name,source,checked:select,url:URL.createObjectURL(new Blob([blob],{type:"application/pdf"}))};
  docs.set(id,doc);
  return {doc,message:"已加入"};
}
async function importFiles(files){
  if(busy)return;lock(true);const results=[];
  for(const f of files){inform("正在解析 "+f.name);try{results.push(f.name+"："+(await add(f,f.name,"本地 PDF")).message);}catch(e){results.push(f.name+"："+e.message);}}
  resetChat();drawDocs();inform(results.join("；"));lock(false);$("file").value="";
}
$("file").onchange=e=>importFiles([...e.target.files]);
for(const type of ["dragover","dragleave","drop"])$("drop").addEventListener(type,e=>{e.preventDefault();$("drop").classList.toggle("over",type==="dragover");if(type==="drop")importFiles([...e.dataTransfer.files]);});
$("sample").onclick=async()=>{if(busy)return;lock(true);try{const r=await fetchSource("sample.pdf");inform((await add(await r.blob(),"星禾科技 2025年三季度报告","教学示例")).message);resetChat();drawDocs();}catch(e){inform(e.message);}finally{lock(false);}};
function clearSearch(){$("matches").replaceChildren();$("reports").hidden=true;$("lookupStatus").textContent="";reports=[];}
$("stock").oninput=clearSearch;
async function fetchCatalog(stock){
  const u=new URL("https://np-anotice-stock.eastmoney.com/api/security/ann");
  u.search=new URLSearchParams({sr:"-1",page_size:"100",page_index:"1",ann_type:"A",stock_list:stock,f_node:"1"});
  const data=await(await fetchSource(u)).json();
  return (data.data?.list||[]).filter(r=>/^AN\d+$/.test(r.art_code)&&r.codes?.some(d=>d.stock_code===stock)&&r.columns?.some(col=>/^(一季度|三季度|半年度|年度)报告全文$/.test(col.column_name))).sort((a,b)=>b.notice_date.localeCompare(a.notice_date));
}
async function catalog(c){
  code=c;lock(true);$("reports").hidden=true;$("matches").replaceChildren();$("lookupStatus").textContent="正在查询 "+code+" 的公告…";
  try{
    reports=await fetchCatalog(code);
    const rows=$("reportRows");rows.replaceChildren();
    reports.forEach((r,i)=>{
      const item=el("div","","catalogrow");
      item.append(el("strong",r.title),el("small",r.notice_date.slice(0,10)+" · "+r.columns[0].column_name),button("加入提问",()=>addOnline(i)));
      rows.append(item);
    });
    $("reports").hidden=!reports.length;$("lookupStatus").textContent=reports.length?"东方财富 · "+reports.length+" 份定期报告":"近期公告未找到定期报告。";
  }catch(e){$("lookupStatus").textContent="查询失败："+e.message;}finally{lock(false);}
}
$("lookup").onsubmit=async e=>{
  e.preventDefault();if(busy)return;clearSearch();const q=$("stock").value.trim();
  if(/^\d{6}$/.test(q))return catalog(q);
  if(!q)return;lock(true);
  try{
    companies??=await(await fetchSource("companies.json")).json();
    const result=companies.filter(([c,n,f])=>[n,f,c].some(v=>v?.toLowerCase().includes(q.toLowerCase()))).sort((a,b)=>Number(b.includes(q))-Number(a.includes(q)));
    $("lookupStatus").textContent=result.length?"选择公司以查看报告":"未找到公司，请尝试简称或六位代码。";
    for(const [c,n,f,market] of result.slice(0,30))$("matches").append(button(n+" · "+c+" · "+({SZ:"深交所",SH:"上交所",BJ:"北交所"}[market]||market),()=>catalog(c)));
  }catch(e){$("lookupStatus").textContent=e.message;}finally{lock(false);}
};
async function loadAnnouncement(r,stock,select){
  const u=new URL("https://np-cnotice-stock.eastmoney.com/api/content/ann");
  u.search=new URLSearchParams({art_code:r.art_code,page_index:"1",client_source:"web"});
  const detail=(await(await fetchSource(u)).json()).data;
  const a=detail?.attach_list?.find(v=>v.attach_url?.startsWith("https://pdf.dfcfw.com/pdf/"));
  if(detail?.art_code!==r.art_code||!a)throw Error("公告没有可读取的 PDF。");
  if(Number(a.attach_size)>32768)throw Error("附件超过 32 MB。");
  return add(await(await fetchSource(a.attach_url)).blob(),r.title,
    select?"东方财富公告":"自动补查 · 东方财富公告",
    {announcement:r.art_code,disclosure:"https://data.eastmoney.com/notices/detail/"+stock+"/"+r.art_code+".html"},select);
}
async function addOnline(index){
  const r=reports[index];if(!r||busy)return;
  lock(true);inform("正在下载并解析 "+r.title);
  try{
    const result=await loadAnnouncement(r,code,true);
    resetChat();drawDocs();inform(result.message+" · "+r.title);
  }catch(e){inform(e.message);}finally{lock(false);}
};

$("settings").onclick=()=>{$("key").value=config.key;$("model").value=config.model;$("modal").showModal();};
$("forget").onclick=()=>{config.key="";$("modal").close();inform("本页密钥已清除。");};
$("modal").addEventListener("close",()=>{$("key").value="";});
$("close").onclick=()=>$("modal").close();
$("config").onsubmit=e=>{e.preventDefault();config={key:$("key").value.trim(),model:$("model").value.trim()};$("key").value="";$("modal").close();inform(config.key?"模型设置已保存，可以提问。":"密钥已清除。");};
function bubble(label,text,kind=""){
  const el=document.createElement("article"),name=document.createElement("small");el.className="msg "+kind;
  name.textContent=label;el.append(name,document.createTextNode(text));$("stream").append(el);return el;
}
const reportPeriods={
  "第一季度":{category:"一季度报告全文",title:"(?:第[一1]|一)季度报告"},
  "半年度":{category:"半年度报告全文",title:"(?:半年度|半年|中期)报告"},
  "第三季度":{category:"三季度报告全文",title:"(?:第[三3]|三)季度报告"},
  "年度":{category:"年度报告全文",title:"年度报告"}
};
function reportProgress(message){
  const item=bubble("自动补查财报",message,"agent-progress");
  $("stream").scrollTop=$("stream").scrollHeight;
  return item;
}
async function companyCode(company){
  if(/^\d{6}$/.test(company))return company;
  companies??=await(await fetchSource("companies.json")).json();
  const normalized=company.toLowerCase();
  const names=companies.filter(([,short,full])=>[short,full].some(n=>n?.toLowerCase()===normalized));
  const matches=names.length?names:companies.filter(([,short,full])=>[short,full].some(n=>n?.toLowerCase().includes(normalized)));
  if(matches.length!==1)throw Error("公司无法唯一确定，请提供准确名称或股票代码。");
  return matches[0][0];
}
async function supplement(call,seen,inScope){
  if(call.function.name!=="find_public_report")return {status:"invalid",message:"无此工具。"};
  try{
    const args=JSON.parse(call.function.arguments);
    const company=typeof args?.company==="string"?args.company.trim():"";
    const {year,period}=args??{};
    if(!/^(?:\d{6}|[\p{Script=Han}\p{L}0-9·*()（）\s-]{2,80})$/u.test(company)||
       !Number.isInteger(year)||year<1990||year>new Date().getFullYear()||
       typeof period!=="string"||!Object.hasOwn(reportPeriods,period)){
      return {status:"invalid",message:"补查需要有效公司名称或代码、年度及报告期。"};
    }
    const stock=await companyCode(company);
    const lookup=[stock,year,period].join("/");
    if(seen.has(lookup))return {status:"duplicate",message:"该公司及报告期已补查过。"};
    seen.add(lookup);
    const requestName=company+" "+year+"年"+period+"报告";
    reportProgress("正在查找 "+requestName+"…");
    const {category,title}=reportPeriods[period];
    const pattern=new RegExp(year+"年"+title);
    const disclosure=(await fetchCatalog(stock)).find(row=>
      row.columns.some(c=>c.column_name===category)&&pattern.test(row.title.replace(/\s/g,"")));
    if(!disclosure){
      reportProgress("未找到 "+requestName+"。");
      return {status:"missing",message:"在公开公告目录中未找到 "+requestName};
    }
    let doc=[...docs.values()].find(d=>d.announcement===disclosure.art_code);
    if(!doc){
      reportProgress("正在读取 "+disclosure.title+"…");
      ({doc}=await loadAnnouncement(disclosure,stock,false));
      drawDocs();
    }
    if(inScope.some(d=>d.id===doc.id))return {status:"duplicate",message:"这份报告的原文已在当前问答范围。"};
    inScope.push(doc);
    const entry=reportProgress("已补查 "+disclosure.title+"。");
    entry.append(document.createTextNode(" "),link("打开报告原文",doc.url));
    return {status:"loaded",report:{id:doc.id,name:label(doc)}};
  }catch(error){
    const message=error instanceof SyntaxError?"补查参数格式错误。":error.message;
    reportProgress("补查未完成 · "+message);
    return {status:"error",message};
  }
}
async function askWithSupplement(all,q){
  const initial=all.map(d=>({id:d.id,name:label(d)}));
  const inScope=[...all],turns=[],seen=new Set();
  let remaining=2;
  reportProgress(all.length?"正在核对已选报告…":"正在识别需要查找的报告…");
  for(;;){
    const result=await rpc({op:"agent",reports:initial,q,history,config,turns,allow_tools:remaining>0,
      date:new Date().toLocaleDateString("sv-SE",{timeZone:"Asia/Shanghai"})});
    if(result.kind==="answer"){
      const text=result.verified?result.answer:result.missing?
        "目前找到的报告证据不足以回答这个问题。":"现有引文未能支持完整回答，请查看已匹配的原文或明确公司与报告期。";
      const answer=bubble("财报问答",text,result.verified?"":"review");
      appendCitations(answer,result.citations,inScope);
      return result.verified?result.answer:"上轮缺少完整证据";
    }
    const results=[];
    for(const call of result.assistant.tool_calls){
      const data=remaining>0?await supplement(call,seen,inScope):
        {status:"limit",message:"本轮补查次数已用完，请使用已取得的证据作答。"};
      if(remaining>0)remaining--;
      results.push({id:call.id,data});
    }
    turns.push([result.assistant,results]);
    reportProgress("正在核对证据并整理回答…");
  }
}
function appendCitations(answer,citations,scope){
  for(const ref of citations){
    const doc=scope[ref.doc-1];
    if(doc)answer.append(el("blockquote",ref.quote),refButton(doc,ref,"["+ref.doc+"] "+label(doc)+" · 第 "+ref.page+" 页"));
  }
}
$("question").onkeydown=e=>{if(e.key==="Enter"&&!e.shiftKey&&!e.isComposing&&e.keyCode!==229){e.preventDefault();$("composer").requestSubmit();}};
$("composer").onsubmit=async e=>{
  e.preventDefault();if(busy)return;
  const all=selected(),q=$("question").value.trim(),mode=$("mode").value;
  const auto=mode==="ai"&&$("autoReport").checked;
  if(!all.length&&!auto){inform("请先加入并勾选报告。");return;}if(!q)return;
  if(mode==="ai"&&!config.key){$("settings").click();return;}
  $("intro")?.remove();bubble("你",q,"user");lock(true);
  try{
    let summaries=[];
    if(auto){
      summaries=[await askWithSupplement(all,q)];
    }
    else if(all.length>1 && mode==="ai"){
      inform("正在从所选 "+all.length+" 份报告中检索依据并生成回答…");
      const r=await rpc({op:"multi",reports:all.map(d=>({id:d.id,name:label(d)})),q,history,config});
      const a=bubble("跨报告回答",r.answer);
      appendCitations(a,r.citations,all);
      if(r.missing.length)a.append(el("small","缺少已核验引用："+r.missing.map(i=>label(all[i-1])).join("、")));
      if(r.unverified)a.append(el("small","部分引用未匹配原文，请核对结论。"));
      summaries=[r.unverified||!r.citations.length?"上轮缺少完整证据":r.answer];
    }
    else{
      for(const d of all){
        inform("正在查询 "+label(d));
        const r=await rpc({op:"query",id:d.id,q,mode,history,config:mode==="ai"?config:{}});
        if(mode==="search"){
          const a=bubble(label(d),r.hits.length?"相关原文":"未找到相关片段");
          for(const h of r.hits){a.append(el("blockquote",h.text),refButton(d,{page:h.page,quote:h.text},"核对第 "+h.page+" 页"));}
        }else{
          const a=bubble(label(d)+" · "+({matched:"引文匹配",review:"需复核",missing:"证据不足"}[r.status]),r.answer,r.status);
          if(r.quote){a.append(el("blockquote",r.quote),refButton(d,r,"核对第 "+r.page+" 页"),el("small",[...r.notes,"模型自评 "+Math.round(r.confidence*100)+"%"].join(" · ")));}
          summaries.push(label(d)+"："+(r.status==="matched"?r.answer:"证据不足或待核实"));
        }
      }
    }
    if(summaries.length){history.push([q,summaries.join("；")]);history=history.slice(-4);}
    $("question").value="";inform("查询完成。");
  }catch(err){bubble("查询未完成",err.message,"review");inform("可保留问题并重新发送。");}
  finally{lock(false);$("stream").scrollTop=$("stream").scrollHeight;}
};
drawDocs();
