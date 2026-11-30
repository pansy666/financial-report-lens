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
}
function rpc(data,transfer=[]){
  const job=queue.then(()=>new Promise((resolve,reject)=>{
    worker??=new Worker("compare-worker.js?v=freeqa1");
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
    cb.onchange=()=>{if(busy){cb.checked=d.checked;return;}d.checked=cb.checked;resetChat();drawDocs();};lbl.append(cb,document.createTextNode(label(d)));row.append(lbl,el("small",d.source+" · 已解析 "+d.count+" 页"),link("PDF 原文",d.url));
    if(d.disclosure)row.append(link("公告",d.disclosure));
    row.append(button("移除",async()=>{if(busy)return;docs.delete(d.id);URL.revokeObjectURL(d.url);await rpc({op:"remove",id:d.id});resetChat();drawDocs();}));list.append(row);
  }
}
async function fetchSource(url){
  const r=await fetch(url,{credentials:"omit",referrerPolicy:"no-referrer",signal:AbortSignal.timeout(30000)});
  if(!r.ok)throw Error("来源服务返回 HTTP "+r.status);return r;
}
async function add(blob,name,source,meta={}){
  if(blob.size>32*1024**2)throw Error("文件超过 32 MB。");
  const bytes=await blob.arrayBuffer(),digest=await crypto.subtle.digest("SHA-256",bytes);
  const id=Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,"0")).join("");
  if(docs.has(id)){docs.get(id).checked=true;return "已存在，已选中";}
  const data=await rpc({op:"load",id,name,bytes},[bytes]);
  docs.set(id,{...data,...meta,company:data.company||meta.short||name,id,name,source,checked:true,url:URL.createObjectURL(new Blob([blob],{type:"application/pdf"}))});
  return "已加入";
}
async function importFiles(files){
  if(busy)return;lock(true);const results=[];
  for(const f of files){inform("正在解析 "+f.name);try{results.push(f.name+"："+await add(f,f.name,"本地 PDF"));}catch(e){results.push(f.name+"："+e.message);}}
  resetChat();drawDocs();inform(results.join("；"));lock(false);$("file").value="";
}
$("file").onchange=e=>importFiles([...e.target.files]);
for(const type of ["dragover","dragleave","drop"])$("drop").addEventListener(type,e=>{e.preventDefault();$("drop").classList.toggle("over",type==="dragover");if(type==="drop")importFiles([...e.dataTransfer.files]);});
$("sample").onclick=async()=>{if(busy)return;lock(true);try{const r=await fetchSource("sample.pdf");inform(await add(await r.blob(),"星禾科技 2025年三季度报告","教学示例",{short:"星禾科技"}));resetChat();drawDocs();}catch(e){inform(e.message);}finally{lock(false);}};
function clearSearch(){$("matches").replaceChildren();$("reports").hidden=true;$("lookupStatus").textContent="";reports=[];}
$("stock").oninput=clearSearch;
async function catalog(c){
  code=c;lock(true);$("reports").hidden=true;$("matches").replaceChildren();$("lookupStatus").textContent="正在查询 "+code+" 的公告…";
  try{
    const u=new URL("https://np-anotice-stock.eastmoney.com/api/security/ann");
    u.search=new URLSearchParams({sr:"-1",page_size:"100",page_index:"1",ann_type:"A",stock_list:code,f_node:"1"});
    const data=await(await fetchSource(u)).json();
    reports=(data.data?.list||[]).filter(r=>/^AN\d+$/.test(r.art_code)&&r.codes?.some(d=>d.stock_code===code)&&r.columns?.some(col=>/^(一季度|三季度|半年度|年度)报告全文$/.test(col.column_name))).sort((a,b)=>b.notice_date.localeCompare(a.notice_date));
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
async function addOnline(index){
  const r=reports[index];if(!r||busy)return;
  lock(true);inform("正在下载并解析 "+r.title);
  try{
    const u=new URL("https://np-cnotice-stock.eastmoney.com/api/content/ann");
    u.search=new URLSearchParams({art_code:r.art_code,page_index:"1",client_source:"web"});
    const detail=(await(await fetchSource(u)).json()).data;
    const a=detail?.attach_list?.find(v=>v.attach_url?.startsWith("https://pdf.dfcfw.com/pdf/"));
    if(detail?.art_code!==r.art_code||!a)throw Error("公告没有可读取的 PDF。");
    if(Number(a.attach_size)>32768)throw Error("附件超过 32 MB。");
    const msg=await add(await(await fetchSource(a.attach_url)).blob(),r.title,"东方财富公告",{short:r.codes.find(v=>v.stock_code===code).short_name,disclosure:"https://data.eastmoney.com/notices/detail/"+code+"/"+r.art_code+".html"});
    resetChat();drawDocs();inform(msg+" · "+r.title);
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
$("question").onkeydown=e=>{if(e.key==="Enter"&&!e.shiftKey&&!e.isComposing&&e.keyCode!==229){e.preventDefault();$("composer").requestSubmit();}};
$("composer").onsubmit=async e=>{
  e.preventDefault();if(busy)return;
  const all=selected(),q=$("question").value.trim(),mode=$("mode").value;
  if(!all.length){inform("请先加入并勾选报告。");return;}if(!q)return;
  if(mode==="ai"&&!config.key){$("settings").click();return;}
  $("intro")?.remove();bubble("你",q,"user");lock(true);
  try{
    let summaries=[];
    if(all.length>1 && mode==="ai"){
      inform("正在从所选 "+all.length+" 份报告中检索依据并生成回答…");
      const r=await rpc({op:"multi",reports:all.map(d=>({id:d.id,name:label(d)})),q,history,config});
      const a=bubble("跨报告回答",r.answer);
      for(const ref of r.citations){
        const d=all[ref.doc-1];
        a.append(el("blockquote",ref.quote),refButton(d,ref,"["+ref.doc+"] "+label(d)+" · 第 "+ref.page+" 页"));
      }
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
