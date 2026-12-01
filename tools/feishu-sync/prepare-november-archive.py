"""Prepare the November 4 authorized Feishu export for an authenticated archive import."""
import argparse
import datetime
import hashlib
import json
from pathlib import Path
import re
from urllib.parse import urlsplit

import openpyxl

EXPORT_SHA256 = "8783f5708e76902650e760fdec5385872f7a6e77e44e2ab2c377c067875d171e"
BASE_URL = "https://yal2at57cvq.feishu.cn/base/GtSLbyyR3aCENOsJYC6cdlsVnih"
PRIVATE = re.compile(r"[\w.+-]+@[\w.-]+\.[a-z]{2,}|(?<!\d)(?:\+86[- ]?)?1[3-9]\d{9}(?!\d)", re.I)
SENSITIVE = re.compile(r"(?:^|[?&#])(?:[\w-]*(?:token|signature|ticket|secret|password|cookie|session|credential)[\w-]*|key|auth)=", re.I)
MAP = {
    "campus": {"company": "公司名称", "updatedDate":"更新时间", "nature":"企业性质", "industry":"行业分类", "roles":"招聘岗位", "city":"工作地点","deadline":"截止时间","cohort":"届次","education":"学历要求","batch":"批次", "officialUrl":"公告链接","applyUrl":"投递链接"},
    "internship": {"company":"公司","updatedDate":"录入日期","nature":"企业性质","industry":"公司行业","roles":"岗位","city":"工作地点","deadline":"截止日期","cohort":"届次","education":"学历要求（供参考）","batch":"招聘类型","officialUrl":"公告链接","applyUrl":"投递链接"},
}


def clean(value):
    if isinstance(value, datetime.datetime):
        return value.date().isoformat() if value.time() == datetime.time() else value.isoformat(sep=" ")
    return "" if value is None else str(value).strip()


def public_url(value):
    if not value or re.search(r"\s", value) or PRIVATE.search(value):
        return ""
    if value.startswith("www."):
        value = "https://" + value
    try:
        url = urlsplit(value)
        if url.scheme not in ("http","https") or not url.hostname or url.username or url.password or SENSITIVE.search(value):
            return ""
        return value
    except ValueError:
        return ""


def record(kind, rownum, fields, label, column=None):
    id_ = f"archive:20261104:{kind}:{rownum}" + (f":{column}" if column else "")
    fields.update(sourceUrl=BASE_URL, sourceLabel=f"飞书 {label} · 2026-11-04 导出 · 第 {rownum} 行" + (f" {column} 列" if column else ""))
    return {"id":id_, "kind":kind, "fields":{key:value for key,value in fields.items() if value}}


def announcements(sheet, kind):
    rows = sheet.iter_rows(values_only=True)
    header = next(rows)
    mapping = {key:header.index(field) for key,field in MAP[kind].items()}
    for rownum, row in enumerate(rows,2):
        fields = {key:clean(row[col]) for key,col in mapping.items()}
        if kind == "campus" and rownum in (2,3):
            if "使用说明" not in fields["company"]:
                raise ValueError("Unexpected guide row")
            continue
        if not fields["company"] or PRIVATE.search(fields["company"]):
            raise ValueError(f"Missing public identity for {kind} row {rownum}")
        for key,value in list(fields.items()):
            if key.endswith("Url"):
                fields[key] = public_url(value)
            elif PRIVATE.search(value):
                fields[key] = PRIVATE.sub("〔联系方式见公告〕", value)
            elif value in ("—", "/", "-"):
                fields[key] = ""
        yield record(kind,rownum,fields,sheet.title)


def directory(sheet):
    rows = list(sheet.iter_rows(values_only=True))
    if rows[0][:4] != ("公司","链接","公司2","链接2") or rows[6][0] != "央企名录" or rows[60][0] != "地方社保局（事业编公告）":
        raise ValueError("Unrecognized directory layout")
    for rownum,row in enumerate(rows,1):
        if 3 <= rownum <= 5:
            columns,section = (0,), "国家公开招聘平台"
        elif 8 <= rownum <= 56:
            columns,section = (0,2), "央企"
        elif rownum == 59:
            columns,section = (0,3,7), "行业招聘平台"
        elif 62 <= rownum <= 68:
            columns,section = (0,2,4,6,8), "地方社保局（事业编公告）"
        else:
            continue
        for col in columns:
            name=clean(row[col])
            if not name or name == "——":
                continue
            name=" / ".join(dict.fromkeys(line.strip() for line in name.splitlines() if line.strip()))
            fields={"company":name,"officialUrl":public_url(clean(row[col+1]))}
            if section == "央企":
                fields["nature"] = section
            else:
                fields["title"] = section
            yield record("directory",rownum,fields,sheet.title,chr(65+col))


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("workbook",type=Path)
    parser.add_argument("private_output_directory",type=Path)
    args=parser.parse_args()
    if hashlib.sha256(args.workbook.read_bytes()).hexdigest() != EXPORT_SHA256:
        raise ValueError("This converter supports only the audited November 4 export.")
    if args.private_output_directory.resolve().is_relative_to(Path(__file__).resolve().parents[2]):
        raise ValueError("Use a private output directory outside the repository.")
    book=openpyxl.load_workbook(args.workbook,read_only=True,data_only=True)
    result={}
    for kind,sheet in zip(("campus","internship","directory"),book.worksheets,strict=True):
        sheet.reset_dimensions()
        rows=list(directory(sheet) if kind == "directory" else announcements(sheet,kind))
        if len(rows) != len({r["id"] for r in rows}) or len(rows) < (100 if kind == "directory" else 1000):
            raise ValueError("Incomplete export")
        result[kind]=rows
    args.private_output_directory.mkdir(parents=True,exist_ok=True)
    for kind,rows in result.items():
        path=args.private_output_directory / (kind+".json")
        path.write_text(json.dumps(rows,ensure_ascii=False,separators=(",", ":")),encoding="utf-8")
        print(kind,len(rows),path.stat().st_size)


if __name__ == "__main__":
    main()
