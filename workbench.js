const $=id=>document.getElementById(id);
const docs=new Map();
const metrics=["营业收入","归母净利润","经营活动现金流量净额"];
let busy=false, history=[], config={key:"",model:"deepseek-flash"}, companies, reports=[], code="";
let worker, queue=Promise.resolve(), revision=0, deltas={};
const intro=$("intro").cloneNode(true);
function el(tag,text="",cls=""){const n=document.createElement(tag);n.textContent=text;if(cls)n.className=cls;return n;}
function button(text,fn,cls="flat"){const b=el("button",text,cls);b.type="button";b.onclick=fn;return b;}
function link(text,url){const a=el("a",text);a.href=url;a.target="_blank";a.rel="noopener";return a;}
function inform(text){$("status").textContent=text;}
function lock(value){
  busy=value;
  for(const n of document.querySelectorAll("aside input,aside button,aside select,#send,#settings,#base,#basis,#mode"))n.disabled=value;
}
function rpc(data,transfer=[]){
  const job=queue.then(()=>new Promise((resolve,reject)=>{
    worker??=new Worker("compare-worker.js?v=3");
    worker.onmessage=({data:r})=>r.error?reject(Error(r.error)):resolve(r.result);
    worker.onerror=()=>reject(Error("Python 运行环境出错，请刷新后重新载入。"));
    worker.postMessage(data,transfer);
  }));
  queue=job.catch(()=>{});return job;
}
function selected(){return [...docs.values()].filter(d=>d.checked);}
function period(d){return d.year?d.year+"年"+({3:"一季报",6:"半年报",9:"三季报",12:"年报"}[d.month]):"报告期待核实";}
function label(d){return (d.short||d.company||d.name)+" · "+period(d);}
function tab(chat){$("chatView").hidden=!chat;$("compareView").hidden=chat;$("chatTab").setAttribute("aria-pressed",String(chat));$("compareTab").setAttribute("aria-pressed",String(!chat));}
$("compareTab").onclick=()=>tab(false);$("chatTab").onclick=()=>tab(true);
function resetProof(){const p=$("evidence");p.classList.remove("open");$("hideEv").hidden=true;$("proof").textContent="点击指标数值或回答中的引用，查看对应报告和页码。";}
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
    cb.onchange=()=>{if(busy){cb.checked=d.checked;return;}d.checked=cb.checked;resetChat();tab(selected().length===1);refresh();};lbl.append(cb,document.createTextNode(label(d)));row.append(lbl,el("small",d.source+" · 已解析 "+d.count+" 页"),link("PDF 原文",d.url));
    if(d.disclosure)row.append(link("公告",d.disclosure));
    row.append(button("移除",async()=>{if(busy)return;docs.delete(d.id);URL.revokeObjectURL(d.url);await rpc({op:"remove",id:d.id});resetChat();refresh();}));list.append(row);
  }
}
async function refresh(){
  const version=++revision;drawDocs();const all=selected(),old=$("base").value;
  $("base").replaceChildren(...all.map(d=>new Option(label(d),d.id)));if(all.some(d=>d.id===old))$("base").value=old;
  const base=$("base").value;
  const data=all.map(({id,company,year,month,facts})=>({id,company,year,month,facts}));
  const computed=all.length?await rpc({op:"compare",base,docs:data}):{};
  if(version===revision){deltas=computed;drawTable();}
}
$("base").onchange=refresh;$("basis").onchange=()=>{drawTable();};$("display").onchange=drawTable;
function drawTable(){
  const dest=$("matrix"),all=selected(),basis=$("basis").value,base=docs.get($("base").value);
  dest.replaceChildren();
  if(!all.length){dest.append(el("p","查找公司并加入一份财报，或拖入多个 PDF 开始比较。"));return;}
  if($("display").value==="图表"){drawCharts(dest,all,base,basis);return;}
  const t=el("table"),head=t.createTHead().insertRow();head.append(el("th","指标（亿元）"));
  for(const d of all)head.append(el("th",label(d)+(d===base?" · 基准":"")));
  for(const m of metrics){
    const key=m+"/"+basis,row=t.insertRow();row.append(el("th",m+" · "+basis));
    for(const d of all){
      const c=row.insertCell(),f=d.facts[key];
      if(!f){c.textContent=d.absent?.includes(m)?"未披露":"未找到可核验值";continue;}
      c.append(refButton(d,f,f.value),el("small",f.scope+" · 第 "+f.page+" 页"));
      if(d===base)continue;
      const df=deltas[d.id]?.[key],bf=base?.facts[key];
      if(df?.delta!==undefined&&bf){
        c.append(el("small","差额 "+df.delta+" 亿元"+(df.yoy?" · 同比 "+df.yoy+"%":"")));
        const formula=el("details");formula.append(el("summary","计算与出处"),refButton(d,f,f.value),document.createTextNode(" − "),refButton(base,bf,bf.value),document.createTextNode(" = "+df.delta));c.append(formula);
      }else c.append(el("small",df?.reason||"基准缺少同口径数值"));
    }
  }dest.append(t);
}
function drawCharts(dest,all,base,basis){
  const same=all.every(d=>d.company&&d.company===base.company);
  const date=d=>d.year*12+d.month;
  const sorted=same?[...all].sort((a,b)=>date(a)-date(b)):all;
  const trend=same&&sorted.length>1&&(sorted.every((d,i)=>!i||date(d)-date(sorted[i-1])===12)||(basis==="单季"&&sorted.every((d,i)=>!i||date(d)-date(sorted[i-1])===3)));
  for(const m of metrics){
    const key=m+"/"+basis,rows=sorted.filter(d=>d.facts[key]&&(d===base||deltas[d.id]?.[key]?.delta!==undefined));
    dest.append(el("h3",m+"（亿元）"));
    if(rows.length<2||(same&&!trend)){dest.append(el("p","至少选择两份同口径报告。趋势图支持连续年度同期或连续单季。"));continue;}
    const vals=rows.map(d=>Number(d.facts[key].value)),low=Math.min(0,...vals),span=Math.max(0,...vals)-low||1;
    const svg=document.createElementNS("http://www.w3.org/2000/svg","svg");svg.setAttribute("viewBox","0 0 440 150");svg.classList.add("chart");
    const x=i=>32+i*376/(rows.length-1),y=v=>130-(v-low)/span*110;
    function shape(type,attrs){const n=document.createElementNS(svg.namespaceURI,type);for(const [k,v] of Object.entries(attrs))n.setAttribute(k,v);svg.append(n);return n;}
    shape("line",{x1:8,x2:434,y1:y(0),y2:y(0),stroke:"#92aa9d"});
    if(trend&&rows.length===all.length)shape("polyline",{points:vals.map((v,i)=>x(i)+","+y(v)).join(" "),stroke:"#35806a",fill:"none","stroke-width":3});
    rows.forEach((d,i)=>{const node=trend?shape("circle",{cx:x(i),cy:y(vals[i]),r:5,fill:"#236953"}):shape("rect",{x:x(i)-10,y:Math.min(y(0),y(vals[i])),width:20,height:Math.max(1,Math.abs(y(0)-y(vals[i]))),fill:"#428269"});node.onclick=()=>proof(d,d.facts[key]);});
    dest.append(svg);rows.forEach(d=>dest.append(refButton(d,d.facts[key],label(d)+" "+d.facts[key].value+"　")));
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
  tab(selected().length===1);return "已加入";
}
async function importFiles(files){
  if(busy)return;lock(true);const results=[];
  for(const f of files){inform("正在解析 "+f.name);try{results.push(f.name+"："+await add(f,f.name,"本地 PDF"));}catch(e){results.push(f.name+"："+e.message);}}
  resetChat();await refresh();inform(results.join("；"));lock(false);$("file").value="";
}
$("file").onchange=e=>importFiles([...e.target.files]);
for(const type of ["dragover","dragleave","drop"])$("drop").addEventListener(type,e=>{e.preventDefault();$("drop").classList.toggle("over",type==="dragover");if(type==="drop")importFiles([...e.dataTransfer.files]);});
$("sample").onclick=async()=>{if(busy)return;lock(true);try{const r=await fetchSource("sample.pdf");inform(await add(await r.blob(),"星禾科技 2025年三季度报告","教学示例",{short:"星禾科技"}));resetChat();await refresh();}catch(e){inform(e.message);}finally{lock(false);}};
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
      item.append(el("strong",r.title),el("small",r.notice_date.slice(0,10)+" · "+r.columns[0].column_name),button("加入对比",()=>addOnline(i)));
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
    resetChat();await refresh();inform(msg+" · "+r.title);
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
$("stream").onclick=e=>{const b=e.target.closest(".prompts button");if(b){$("question").value=b.textContent;$("question").focus();}};
function metricQuestion(q){
  if(/原因|为何|为什么|预测|毛利率|占比|增速|增长率|同比|增长多少/.test(q))return null;
  const hits=[/营业收入|营收/,/归母净利|归属于.*净利润/,/现金流量净额|经营现金流/].map((re,i)=>re.test(q)?metrics[i]:null).filter(Boolean);
  return hits.length===1?hits[0]:null;
}
function compareAnswer(q,all,m){
  const basis=/本季|单季|当季|第三季度(?!报告)/.test(q)?"单季":/累计|前三季|年初至/.test(q)?"累计":$("basis").value;
  const key=m+"/"+basis,base=docs.get($("base").value);
  const items=all.filter(d=>d.facts[key]);
  const comparable=items.length===all.length&&items.every(d=>d===base||deltas[d.id]?.[key]?.delta!==undefined);
  const sorted=[...items].sort((a,b)=>Number(b.facts[key].value)-Number(a.facts[key].value));
  const lead=comparable?(Number(sorted[0].facts[key].value)===Number(sorted.at(-1).facts[key].value)?"所选报告披露的数值相同。":label(sorted[0])+"的"+m+"最高，为 "+sorted[0].facts[key].value+" 亿元。"):"部分报告缺少同口径数据，无法对所有报告排名。";
  const answer=bubble("指标对比 · "+basis,lead);
  for(const d of all){
    const f=d.facts[key],line=el("div","","factline");line.append(el("strong",label(d)+"　"));
    if(f)line.append(refButton(d,f,f.value+" 亿元 · 第 "+f.page+" 页"));
    else line.append(document.createTextNode(d.absent?.includes(m)?"未披露":"未找到可核验值"));answer.append(line);
    const diff=deltas[d.id]?.[key];
    if(d!==base&&diff?.delta!==undefined){const bf=base.facts[key];line.append(el("small","相对基准差额（亿元）"),refButton(d,f,f.value),document.createTextNode(" − "),refButton(base,bf,bf.value),document.createTextNode(" = "+diff.delta+(diff.yoy!==undefined?"（同比 "+diff.yoy+"%）":"")));}
    else if(diff?.reason)line.append(el("small",diff.reason));
  }
  return lead;
}
$("composer").onsubmit=async e=>{
  e.preventDefault();if(busy)return;
  const all=selected(),q=$("question").value.trim(),mode=$("mode").value;
  if(!all.length){inform("请先加入并勾选报告。");return;}if(!q)return;
  const metric=all.length>1&&mode==="ai"&&metricQuestion(q);
  if(mode==="ai"&&!config.key&&!metric){$("settings").click();return;}
  $("intro")?.remove();bubble("你",q,"user");lock(true);
  try{
    let summaries=[];
    if(metric){summaries=[compareAnswer(q,all,metric)];}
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
    if(all.length>1 && mode==="ai" && !metric && summaries.length){
      const overview=bubble("多报告回答","");overview.append(el("p",summaries.join("\n")));
      const messages=[...$("stream").querySelectorAll(".msg.user")];
      messages.at(-1)?.after(overview);
    }
    if(summaries.length){history.push([q,summaries.join("；")]);history=history.slice(-4);}
    $("question").value="";inform("查询完成。");
  }catch(err){bubble("查询未完成",err.message,"review");inform("可保留问题并重新发送。");}
  finally{lock(false);$("stream").scrollTop=$("stream").scrollHeight;}
};
drawTable();
