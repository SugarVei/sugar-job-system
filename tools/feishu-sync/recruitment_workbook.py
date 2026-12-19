"""Prepare private, dated Feishu recruitment snapshots; never connects to a service."""
import argparse
from collections import Counter, defaultdict
from datetime import date, datetime
import hashlib
import json
import os
from tempfile import TemporaryDirectory
from pathlib import Path
import re
from urllib.parse import parse_qsl, unquote, urlsplit

import openpyxl
from openpyxl.utils import get_column_letter


KINDS = ("campus", "internship", "directory")
BASE = "https://yal2at57cvq.feishu.cn/base/GtSLbyyR3aCENOsJYC6cdlsVnih"
FIELDS = {
    "company": ("公司名称", "公司"), "roles": ("招聘岗位", "岗位"), "city": ("工作地点",),
    "education": ("学历要求", "学历要求（供参考）"), "cohort": ("届次",),
    "industry": ("行业分类", "公司行业"), "nature": ("企业性质",), "batch": ("批次", "招聘类型"),
    "deadline": ("截止时间", "截止日期"), "updatedDate": ("更新时间", "录入日期"),
    "applyUrl": ("投递链接", "投递方式"), "officialUrl": ("公告链接",),
    "announcementSource": ("公告来源",), "majorRequirements": ("专业要求",), "writtenTest": ("是否笔试",),
}
OPTIONAL = {"officialUrl", "announcementSource", "majorRequirements", "writtenTest"}
PUBLISHER_FIELDS = {"sourceUrl", "sourceLabel", "sourceExportDate", "sourceDateLabel"}
CORE = tuple(k for k in FIELDS if k not in {"announcementSource", "majorRequirements", "writtenTest"})
CONTACT = re.compile(r"(?<!\d)0(?:10|2\d|[3-9]\d{2})[-－ ]\d{7,8}(?!\d)|[\w.+-]+@[\w.-]+\.[a-z]{2,}|(?<!\d)(?:\+?86[- ]?)?1[3-9](?:[- ]?\d){9}(?!\d)|(?:微信号|个人微信|手机号|联系电话|联系人|QQ号|联系人电话)\s*[:：]\s*[^\s，,；;。/]+", re.I)
SENSITIVE_KEY = re.compile(r"token|signature|ticket|secret|password|cookie|session|credential|openid|unionid|^(?:key|auth|access_key|sign|email|phone|mobile|contact)$", re.I)
SENSITIVE_RAW = re.compile(r"(?:^|[?&#])(?:[\w-]*(?:token|signature|ticket|secret|password|cookie|session|credential)[\w-]*|key|auth|sign|openid|unionid|email|phone|mobile)=" ,re.I)
LINK = re.compile(r"https?://[^\s，。；<>]+|\bwww\.[^\s，。；<>]+", re.I)
MARKER = "〔联系方式见原表〕"
EMPTY = {"", "——", "—", "/", "-"}
GUIDE = re.compile(r"^(?:[（(]?必看[)）]?表格使用说明|[☝️⚠ ]*筛选前(?:先看|必看)使用说明)[！! ]*$")
SECTIONS = {"国家公开招聘平台": "国家公开招聘平台", "央企名录": "央企", "地方社保局（事业编公告）": "地方社保局（事业编公告）", "行业招聘平台": "行业招聘平台"}


def text(value):
    if isinstance(value, datetime):
        return value.date().isoformat() if value.time() == datetime.min.time() else value.isoformat(sep=" ")
    return "" if value is None else str(value).strip()


def public_url(value):
    value = text(value)
    if value.lower().startswith("www."):
        value = "https://" + value
    decoded = value
    for _ in range(3):
        decoded = unquote(decoded)
    try:
        url = urlsplit(value)
        if not (url.scheme in ("https","http") and url.hostname) or url.username or url.password:
            return ""
        if re.search(r"\s|[\x00-\x1f\\]", value) or CONTACT.search(decoded) or SENSITIVE_RAW.search(decoded):
            return ""
        if any(SENSITIVE_KEY.search(k) for k,_ in parse_qsl(url.query)):
            return ""
    except ValueError:
        return ""
    return value


def public_text(value):
    value = text(value)
    if value in EMPTY:
        return ""
    return CONTACT.sub(MARKER, LINK.sub(lambda m: public_url(m[0]) or "〔链接见原表〕", value))


def index_columns(header):
    result = {}
    for key, alternatives in FIELDS.items():
        found = [i for i, value in enumerate(header) if value in alternatives]
        if len(found) > 1 or not found and key not in OPTIONAL:
            raise ValueError("Unrecognized or ambiguous header: " + key)
        if found:
            result[key] = found[0]
    return result


def sheet_kind(name):
    if "实习汇总表" in name:
        return "internship"
    if "央国企" in name and "事业单位名录" in name:
        return "directory"
    if "校招汇总表" in name:
        return "campus"
    return None


def announcements(rows, header, counts):
    cols = index_columns(header)
    for lineno, row in enumerate(rows, 2):
        if not any(text(v) for v in row):
            continue
        counts["nonemptyRows"] += 1
        fields = {}
        company = text(row[cols["company"]])
        if GUIDE.fullmatch(company):
            counts["guideRows"] += 1
            continue
        if not company or CONTACT.search(company):
            raise ValueError(f"Missing public company identity at row {lineno}")
        for key, i in cols.items():
            val = text(row[i]) if i < len(row) else ""
            if key.endswith("Url"):
                safe = public_url(val)
                if val not in EMPTY and not safe:
                    counts["suppressedLinkCells"] += 1
                    if key == "applyUrl":
                        fields["sourceNote"] = "投递方式见来源表。"
            else:
                safe = public_text(val)
            if safe:
                fields[key] = safe
        fields["sourceDateLabel"] = "来源录入" if header[cols["updatedDate"]] == "录入日期" else "来源更新"
        yield lineno, None, fields


def directory(rows, header, counts):
    if list(header[:4]) != ["公司","链接","公司2","链接2"]:
        raise ValueError("Unrecognized directory name/link columns")
    # Parent-record columns are internal hierarchy data, not unit entries.
    end = next((i for i,h in enumerate(header) if h and str(h).startswith("父记录")), len(header))
    section, columns = None, []
    seen_sections = set()
    for lineno, raw in enumerate(rows, 2):
        row = [text(v) for v in raw[:end]]
        nonempty = [(i,v) for i,v in enumerate(row) if v not in EMPTY]
        if not nonempty:
            continue
        counts["nonemptyRows"] += 1
        if len(nonempty) == 1 and nonempty[0][0] == 0 and row[0] in SECTIONS:
            section = SECTIONS[row[0]]
            # The national and central/local lists use ordinary adjacent pairs.
            columns = list(range(0, end-1, 2))
        elif all(v.endswith("体系") for _,v in nonempty):
            section = "行业招聘平台"
            columns = [i for i,_ in nonempty]
        else:
            if not section:
                raise ValueError(f"Missing directory section before row {lineno}")
            used = set()
            for col in columns:
                name = row[col] if col < len(row) else ""
                if name in EMPTY:
                    continue
                if LINK.match(name) or CONTACT.search(name):
                    raise ValueError(f"Invalid public unit name at {lineno}/{col}")
                name = " / ".join(dict.fromkeys(p.strip() for p in name.splitlines() if p.strip()))
                fields = {"company": name, ("nature" if section == "央企" else "title"):section}
                raw_url = row[col+1] if col+1 < len(row) else ""
                if raw_url not in EMPTY:
                    if not (raw_url == name or LINK.match(raw_url) or raw_url.lower().startswith(("mailto:","http")) or CONTACT.search(raw_url)):
                        raise ValueError(f"Unrecognized directory link column at {lineno}/{col+1}")
                    url = public_url(raw_url)
                    if url:
                        fields["officialUrl"] = url
                    else:
                        counts["suppressedLinkCells"] += 1
                used.update((col,col+1))
                yield lineno, get_column_letter(col+1), fields
            if any(i not in used for i,_ in nonempty):
                raise ValueError(f"Unmapped populated directory cells at row {lineno}")
            continue
        counts["sectionRows"] += 1
        seen_sections.add(section)
    if seen_sections != set(SECTIONS.values()):
        raise ValueError("Incomplete directory sections")


def business(fields):
    return {k:v for k,v in fields.items() if k not in PUBLISHER_FIELDS and v}


def common_core(fields):
    return tuple(fields.get(k,"") for k in (*CORE, "title"))


def evidence_keys(f, kind):
    company = f["company"]
    yield "same-core", common_core(f)
    if kind == "directory":
        section = f.get("nature") or f.get("title")
        if section:
            yield "unit-name-section", (company, section)
        return
    roles, day, city, batch = (f.get(k) for k in ("roles","updatedDate","city","batch"))
    # The newer internship sheet moved some original bulletin URLs into 投递方式.
    # A single published article or job-detail address can corroborate identity
    # across source columns; general company portals and survey forms cannot.
    for link in set(filter(None, (f.get("officialUrl"), f.get("applyUrl")))):
        parsed = urlsplit(link)
        if ((parsed.hostname == "mp.weixin.qq.com" and re.fullmatch(r"/s/[A-Za-z0-9_-]{12,}/?", parsed.path))
                or re.search(r"/(?:jobdetail|job-detail|position/detail|requisition)/[A-Za-z0-9_-]{5,}/?$",parsed.path,re.I)):
            yield "company-specific-bulletin", (company, link)
        if roles and day:
            yield "company-link-roles-date", (company, link, roles, day)
    if roles and day and city:
        yield "company-roles-date-city", (company, roles, day, city)
    if roles and day and batch:
        yield "company-roles-date-batch", (company, roles, day, batch)
    if day and f.get("officialUrl"):
        yield "company-announcement-date", (company,f["officialUrl"],day)
    if roles and f.get("officialUrl"):
        yield "company-announcement-roles", (company,f["officialUrl"],roles)


def reconcile(kind, previous, current, automatic=False):
    old = {r["id"]: r["fields"] for r in previous}
    if len(old) != len(previous) or any(r["kind"] != kind or not r["id"].startswith("archive:") for r in previous):
        raise ValueError("Baseline must be a unique same-kind workbook snapshot")
    candidates = {i: item for i,item in enumerate(current)}
    matched, rules = {}, Counter()
    remaining = set(old)

    def pair(i, old_id, rule):
        matched[i] = old_id
        remaining.remove(old_id)
        del candidates[i]
        rules[rule] += 1

    def exact_key_phase(key, label, pair_duplicates=False):
        left, right = defaultdict(list), defaultdict(list)
        for identity in remaining:
            left[key(old[identity])].append(identity)
        for i,item in candidates.items():
            right[key(item["fields"])].append(i)
        for signature, indexes in right.items():
            identities = left.get(signature, ())
            if pair_duplicates:
                # Only fully identical business records are interchangeable. Use
                # the workbook order and sorted prior IDs, never set/DB order.
                for i, identity in zip(indexes, sorted(identities)):
                    pair(i, identity, label)
            elif len(indexes) == len(identities) == 1:
                pair(indexes[0], identities[0], label)

    exact_key_phase(lambda f: tuple(sorted(business(f).items())), "identicalFields", automatic)
    exact_key_phase(common_core, "identicalCore")
    # Never infer an update if independent matching rules point at different records.
    left, right = defaultdict(list), defaultdict(list)
    for identity in remaining:
        for key in evidence_keys(old[identity],kind):
            left[key].append(identity)
    for i,item in candidates.items():
        for key in evidence_keys(item["fields"],kind):
            right[key].append(i)
    proposals, inverse, conflicts = defaultdict(set), defaultdict(set), defaultdict(set)
    for key,indexes in right.items():
        ids = left.get(key, [])
        for i in indexes:
            conflicts[i].update(ids)
        if len(ids) == len(indexes) == 1:
            proposals[indexes[0]].add(ids[0])
            inverse[ids[0]].add(indexes[0])
    if automatic:
        # A single strong proposal must not hide competing, non-unique evidence.
        for i,ids in conflicts.items():
            for identity in ids:
                inverse[identity].add(i)
    for i,ids in proposals.items():
        if len(ids) == 1 and (not automatic or conflicts[i] == ids):
            identity = next(iter(ids))
            if len(inverse[identity]) == 1:
                pair(i, identity, "uniqueCorroborated")
    ambiguous = [{"newId":item["id"],"previousCandidates":sorted(conflicts[i] & remaining)}
                 for i,item in candidates.items() if conflicts[i] & remaining]
    changed_ids, same_ids, added_ids = [], [], []
    changed_columns = Counter()
    changed_core = 0
    reserved = set(old) | {row["id"] for row in current}
    for i,row in enumerate(current):
        if i not in matched:
            if row["id"] in old:
                if not automatic or row["id"] in remaining:
                    raise ValueError("Unmatched row collides with a baseline identity")
                # A moved record already retained this ID. Never overwrite it
                # when a new row occupies its old position on a same-day retry.
                suffix = 1
                while f"{row['id']}:new{suffix}" in reserved:
                    suffix += 1
                row["id"] = f"{row['id']}:new{suffix}"
                reserved.add(row["id"])
            added_ids.append(row["id"])
            continue
        row["id"] = identity = matched[i]
        prior, latest = business(old[identity]), business(row["fields"])
        keys = {k for k in prior.keys() | latest.keys() if prior.get(k) != latest.get(k)}
        if keys:
            changed_ids.append(identity)
            changed_columns.update(keys)
            changed_core += int(common_core(prior) != common_core(latest))
        else:
            same_ids.append(identity)
    if len(current) != len({r["id"] for r in current}):
        raise ValueError("Duplicate output identity")
    return {"count":len(current), "previous":len(previous), "added":len(added_ids),
            "changed":len(changed_ids), "unchanged":len(same_ids), "missing":len(remaining),
            "ambiguous":len(ambiguous), "addedIds":added_ids, "changedIds":changed_ids,
            "missingIds":sorted(remaining),"ambiguousRecords":ambiguous, "matchingRules":dict(rules),
            "changedFields":dict(changed_columns), "changedCore":changed_core,
            "enrichmentOnly":len(changed_ids)-changed_core}


def load_json(path):
    return json.loads(path.read_text(encoding="utf8"))


def write_json(path, data):
    path.write_text(json.dumps(data, ensure_ascii=False,separators=(",",":")),encoding="utf8")


def check_automatic(kind, previous, items, summary, export_date):
    # Excel carries no stable Feishu record IDs. Missing records can only be
    # retired after review, even when total row counts stayed the same.
    if not previous:
        raise ValueError(f"{kind}: automatic import requires a nonempty baseline")
    if summary["ambiguous"] or summary["missingIds"]:
        raise ValueError(f"{kind}: review required, ambiguous={summary['ambiguous']} missing={summary['missing']}")
    if summary["added"] + summary["changed"] > max(10, len(previous) // 4):
        raise ValueError(f"{kind}: unexpected volume of additions or changes, review required")
    prior = {row["id"]:row["fields"] for row in previous}
    if any((fields.get("sourceExportDate") or "") > export_date for fields in prior.values()):
        raise ValueError(f"{kind}: export predates published records")
    # A renamed or stripped column can affect a small minority of rows.
    populated, lost = Counter(), Counter()
    for row in items:
        fields = row["fields"]
        if not fields.get("company"):
            raise ValueError(f"{kind}: missing company")
        if row["id"] in prior:
            keys = business(prior[row["id"]]).keys()
            populated.update(keys)
            lost.update(k for k in keys if not fields.get(k))
    if any(n >= 5 and lost[key] * 2 > n for key,n in populated.items()):
        raise ValueError(f"{kind}: unexpected loss of populated fields, review required")


def prepare(book_path, baseline, output, export_date, tables, automatic=False):
    repo = Path(__file__).resolve().parents[2]
    if output.resolve().is_relative_to(repo) or output.resolve() == baseline.resolve():
        raise ValueError("Use a separate private output directory outside the repository")
    export_date = date.fromisoformat(export_date).isoformat()
    digest = hashlib.sha256(book_path.read_bytes()).hexdigest()
    workbook = openpyxl.load_workbook(book_path, read_only=True, data_only=True)
    result, reports, samples = {}, {}, {}
    try:
        for sheet in workbook:
            kind = sheet_kind(sheet.title)
            if not kind:
                continue
            if kind in result:
                raise ValueError(f"Ambiguous workbook sheet for {kind}")
            sheet.reset_dimensions()
            rows = sheet.iter_rows(values_only=True)
            header = next(rows)
            counts = Counter()
            reader = directory if kind == "directory" else announcements
            table = tables.get(kind)
            if table and not re.fullmatch(r"tbl[A-Za-z0-9]+", table):
                raise ValueError("Invalid verified table identifier")
            url = BASE + ("?table=" + table if table else "")
            items = []
            for lineno, column, fields in reader(rows,header,counts):
                identity = f"archive:{export_date.replace('-','')}:{kind}:{digest[:16]}:{lineno}" + (":"+column if column else "")
                fields.update(sourceUrl=url,sourceExportDate=export_date, sourceLabel=f"飞书 {sheet.title} · {export_date} 导出 · 第 {lineno} 行" + (f" {column} 列" if column else ""))
                items.append({"id":identity,"kind":kind,"fields":fields})
            if not items:
                raise ValueError("Empty recruitment sheet: " + kind)
            previous = load_json(baseline/(kind+".json"))
            summary = reconcile(kind, previous, items, automatic=automatic)
            if automatic:
                check_automatic(kind, previous, items, summary, export_date)
            summary.update(sheet=sheet.title,sourceColumns=header,**counts)
            reports[kind] = summary
            result[kind] = items
            # First, middle and last source rows can be reopened from their sourceLabel.
            samples[kind] = [items[i] for i in sorted({0,len(items)//2,len(items)-1})]
    finally:
        workbook.close()
    if set(result) != set(KINDS):
        raise ValueError("A complete three-sheet workbook is required")
    report = {"workbookSha256":digest, "exportDate":export_date, "byKind":reports}
    output.mkdir(parents=True,exist_ok=True)
    # A consumer can verify the completed manifest before staging any files.
    with TemporaryDirectory(dir=output) as scratch:
        temp = Path(scratch)
        for kind,items in result.items():
            name = kind+".json"
            write_json(temp/name,items)
            reports[kind]["fileSha256"] = hashlib.sha256((temp/name).read_bytes()).hexdigest()
        write_json(temp/"samples.json",samples)
        write_json(temp/"report.json",report)
        for name in (*(kind+".json" for kind in result), "samples.json", "report.json"):
            os.replace(temp/name, output/name)
    return report


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    for name in ("workbook","baseline","output"):
        cli.add_argument(name,type=Path)
    cli.add_argument("--export-date",required=True)
    cli.add_argument("--automatic", action="store_true", help="Require a safe update to all three sheets without archiving any records")
    for kind in KINDS:
        cli.add_argument("--"+kind+"-table",help="Verified visible source table ID")
    args = cli.parse_args()
    result = prepare(args.workbook, args.baseline, args.output, args.export_date,
                     {k:getattr(args,k+"_table") for k in KINDS}, automatic=args.automatic)
    for k,s in result["byKind"].items():
        print(k, {key:s[key] for key in ("count","added","changed","unchanged","missing","ambiguous")})
