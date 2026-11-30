"""Extract labelled report amounts and compare compatible periods using Decimal."""
import re
from decimal import Decimal
from unicodedata import normalize as unicode_normalize

METRICS = ("营业收入", "归母净利润", "经营活动现金流量净额")
SCALES = {"元":1,"千元":1000,"万元":10000,"百万元":1000000,"亿元":100000000}
UNIT = r"(?:百万元|亿元|万元|千元|元)"
NUMBER = r"(?:-?\d[\d,]*(?:\.\d+)?|\(\d[\d,]*(?:\.\d+)?\))"
PERIOD = r"(20\d\d)年(第三季度|第3季度|三季度|第一季度|一季度|半年度|中期|年度|度)"
MONTH = {"第三季度":9,"第3季度":9,"三季度":9,"第一季度":3,"一季度":3,"半年度":6,"中期":6,"年度":12,"度":12}


def amount(value, unit):
    raw = value.replace(",", "").replace("(", "-").replace(")", "")
    return format(Decimal(raw)*SCALES[unit]/100000000, "f")


def extract(pages, title):
    cover = re.sub(r"\s+", "", "".join(pages[:2]))
    period = re.search(PERIOD, cover) or re.search(PERIOD, re.sub(r"\s+","",title))
    year, month = (int(period[1]), MONTH[period[2]]) if period else (0, 0)
    company = re.search(r"[\u4e00-\u9fffA-Za-z]{1,40}(?:股份有限公司|银行有限公司)", pages[0])
    summary = {"company":company[0] if company else "", "year":year, "month":month, "facts":{}}
    facts = summary["facts"]

    def record(metric, basis, value, unit, scope, page, line, context):
        key = metric + "/" + basis
        if month and (key not in facts or (scope=="合并" and facts[key]["scope"]=="母公司")):
            facts[key] = dict(value=amount(value,unit), scope=scope, page=page,
                              quote=line.strip(), context=context.strip(), basis=basis)
    # Direct prose with an explicit amount, unit and reporting period.
    for n,body in enumerate(pages[:12],1):
        for line in body.splitlines():
            for i,label in enumerate(("营业收入","归母净利润","经营活动产生的现金流量净额")):
                m=re.search(r"(本季度|第三季度|前三季度累计|本年累计)"+label+r"为\s*("+NUMBER+r")\s*("+UNIT+r")",line)
                if m:
                    scope="母公司" if "母公司" in line else "合并" if "合并" in line else "报告披露值"
                    record(METRICS[i],"单季" if m[1] in ("本季度","第三季度") else "累计",m[2],m[3],scope,n,line,m[1]+label)
    # Use current-period cells from clearly labelled financial statements.
    section = None
    for n,body in enumerate(pages,1):
        lines=[unicode_normalize("NFKC",x).strip() for x in body.splitlines() if x.strip()]
        for idx,line in enumerate(lines):
            compact=re.sub(r"\s+","",line)
            heading=re.fullmatch(r"(?:[（(]?\d+[）).、]?)?(合并|母公司|公司)?(利润表|现金流量表|资产负债表)(?:\(续\))?",compact)
            if heading:
                scope=heading[1] or "口径未明"
                context="\n".join(lines[idx:idx+9])
                flat=re.sub(r"\s+","",context)
                unit=re.search(r"(?:货币单位|单位)[:：]?(?:人民币)?("+UNIT+r")",flat)
                if unit and str(year) in flat and "美元" not in flat and "港元" not in flat:
                    multi=bool(re.search(r"7[-—至~－]9月",flat)) and bool(re.search(r"1[-—至~－]9月",flat))
                    section=(scope,unit[1],multi,context)
                else: section=None
                continue
            if not section or section[0]=="口径未明":
                continue
            if "法定代表人" in line or "公司负责人" in line or "财务报表附注" in compact:
                section=None
                continue
            item=re.match(r"^(?:[一二三四五六七八九十]+、|其中[:：]|\d+[.、])?\s*(营业收入|经营活动产生的现金流量净额|归属于(?:母公司(?:股东|所有者)|本行股东)的净利(?:润)?)(?:\(净[^\s]*)?\s+(.+)$",line)
            if not item: continue
            metric=METRICS[0 if item[1]=="营业收入" else 2 if "现金" in item[1] else 1]
            cells=item[2].split()
            if not cells or not re.fullmatch(NUMBER,cells[0]):continue
            scope,unit,multi,context=section
            # Prefer group statements when both parent and group are present.
            if scope=="母公司" and any(v["scope"]=="合并" for v in facts.values()):continue
            cols=[("单季",0),("累计",2)] if multi else [("累计",0)]
            for basis,col in cols:
                if col<len(cells) and re.fullmatch(NUMBER,cells[col]):
                    record(metric,basis,cells[col],unit,scope,n,line,context)
    # Third-quarter summary table: the first amount is the current quarter.
    if month==9:
        for n,body in enumerate(pages[:8],1):
            flat=re.sub(r"\s+","",body)
            if not ("主要会计数据" in flat and ("年初至报告期末" in flat or "7-9月" in flat)):continue
            for i,line in enumerate(body.splitlines()):
                before="\n".join(body.splitlines()[:i])
                units=list(re.finditer(r"(?:货币单位|单位)\s*[:：]\s*(?:人民币)?("+UNIT+r")",before))
                if not units or any(x in before for x in ("美元","港元")):continue
                m=re.match(r"\s*(营业收入|归属于上市公司股东的(?:净利润)?|归属于本行股东的净利润)\s+("+NUMBER+r")(?=\s|$)",line)
                if not m:continue
                if m[1].endswith("股东的") and not any(x.strip()=="净利润" for x in body.splitlines()[i+1:i+4]):continue
                scope="主要指标（集团）" if "合并利润表" in "".join(pages).replace(" ","") else "主要指标"
                record(METRICS[0 if m[1]=="营业收入" else 1],"单季",m[2],units[-1][1],scope,n,line,"\n".join(x for x in before.splitlines() if any(k in x for k in ("单位","本报告期","7-9","项目")))[-500:])
                cells=line[m.start(2):].split()
                if len(cells)==4 and re.fullmatch(NUMBER,cells[2]) and "1-9月" in re.sub(r"\s+","",before):
                    record(METRICS[0 if m[1]=="营业收入" else 1],"累计",cells[2],units[-1][1],scope,n,line,
                           "\n".join(x for x in before.splitlines() if "单位" in x or "同比增减" in x)[-500:])
    if month == 3:
        for metric in METRICS:
            cumulative = facts.get(metric + "/累计")
            if cumulative:
                facts.setdefault(metric + "/单季", {**cumulative, "basis":"单季"})
    # Distinguish explicit non-disclosure from an unsupported table layout.
    summary["absent"]=[m for m in METRICS if any(
        re.search(re.escape(m)+r"[:：为]?未披露|未披露"+re.escape(m),re.sub(r"\s+","",body)) for body in pages)]
    return summary


def compare_values(docs, base_id):
    base=next((r for r in docs if r["id"]==base_id),None)
    result={}
    for doc in docs:
        by_metric={}
        for key,fact in doc["facts"].items():
            ref=base["facts"].get(key) if base else None
            if not ref: continue
            def scope(v):return "合并" if v=="主要指标（集团）" else v
            same=doc["company"]==base["company"] and bool(doc["company"])
            verified_scope=scope(fact["scope"]) in ("合并","母公司")
            if (not verified_scope or scope(fact["scope"])!=scope(ref["scope"]) or (doc["month"]!=base["month"] and (not same or fact["basis"]!="单季"))
                or (not same and doc["year"]!=base["year"])):
                by_metric[key]={"reason":"期间或报表口径无法对齐"}
                continue
            val,old=Decimal(fact["value"]),Decimal(ref["value"])
            item={"delta":format(val-old,"f")}
            if same and doc["month"]==base["month"] and doc["year"]==base["year"]+1 and old>0:
                item["yoy"]=format((100*(val-old)/old).quantize(Decimal(".01")),"f")
            by_metric[key]=item
        result[doc["id"]]=by_metric
    return result
