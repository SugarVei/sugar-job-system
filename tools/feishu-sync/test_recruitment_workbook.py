import json
import subprocess
import sys
import unittest
from collections import Counter
from copy import deepcopy
from datetime import datetime
from pathlib import Path
from tempfile import TemporaryDirectory

from openpyxl import Workbook

from recruitment_workbook import (
    CORE, FIELDS, KINDS, announcements, check_automatic, directory, prepare, public_text, public_url, reconcile, sheet_kind,
)


def item(key, company, **fields):
    return {"id":"archive:20261104:internship:"+key, "kind":"internship", "fields":{"company":company,**fields}}


class WorkbookTests(unittest.TestCase):
    def test_sheets_follow_names_and_headers_after_schema_change(self):
        self.assertEqual([sheet_kind(n) for n in ("央国企&事业单位名录","实习汇总表","26、27校招汇总表")],
                         ["directory","internship","campus"])
        for target, expected in (("录入日期","来源录入"),("更新时间","来源更新")):
            fields = {k: names[0] for k,names in FIELDS.items() if k in CORE and k != "officialUrl"}
            fields.update(company="公司名称",updatedDate=target,applyUrl="投递方式")
            header = tuple(reversed(fields.values()))
            row = {target:datetime(2026,12,1),"公司名称":"测试公司","投递方式":"qa@test.invalid"}
            counts = Counter()
            results = list(announcements([[row.get(h) for h in header]],header,counts))
            record = results[0][2]
            self.assertEqual(record["company"], "测试公司")
            self.assertEqual(record["updatedDate"], "2026-12-01")
            self.assertEqual(record["sourceDateLabel"], expected)
            self.assertNotIn("applyUrl",record)
            self.assertNotIn("roles",record)
            self.assertEqual(counts["suppressedLinkCells"],1)

    def test_only_identified_guide_rows_are_removed(self):
        header = tuple(names[0] for names in FIELDS.values())
        names = ["（必看）表格使用说明","测试公司","☝筛选前必看使用说明","招考说明出版社"]
        rows = [[name if head == "公司名称" else "" for head in header] for name in names]
        self.assertEqual([fields["company"] for _,_,fields in announcements(rows,header,Counter())],
                         ["测试公司","招考说明出版社"])

    def test_no_contacts_tokens_or_encoded_nested_secrets_in_output(self):
        for raw in ("mailto:example@test.invalid","https://valid.test/path?%74oken=secret",
                    "https://valid.test/?url=https%3A%2F%2Fx.invalid%2F%3Fsession%3Dprivate",
                    "https://someone:pass@valid.test","https://valid.test/?cid=alice%40example.test",
                    "https://valid.test/?mobile=13800000000"):
            self.assertFalse(public_url(raw),raw)
        self.assertEqual(public_url("https://example.test/job?id=12"),"https://example.test/job?id=12")
        safe = public_text("微信号：abc 电话：010-87654321 qa@example.test https://test.invalid/?token=private")
        self.assertFalse(any(x in safe for x in ("abc","87654321","example.test","private")))

    def test_directory_sections_may_move_and_positions_may_be_sparse(self):
        header = ["公司","链接","公司2","链接2","字段 1","字段 2","字段 3","字段 4","字段 5","父记录"]
        rows = [
            ["国家公开招聘平台"],[],["服务平台","https://test.invalid"],
            ["央企名录"],["某公司","某公司","某集团","https://test.invalid/jobs"],[],[],
            ["烟草体系","","","电网体系","","","","铁路体系"],
            ["烟草平台","","","电网平台","","","","铁路平台"],
            ["地方社保局（事业编公告）"],["北京","","上海"],
        ]
        units = list(directory(rows,header,Counter()))
        self.assertEqual(len(units),8)
        self.assertEqual([col for _,col,f in units if f.get("title")=="行业招聘平台"],["A","D","H"])
        self.assertNotIn("officialUrl", next(f for _,_,f in units if f["company"]=="某公司"))
        self.assertTrue(any(f.get("nature")=="央企" for _,_,f in units))

    def test_moving_excel_rows_does_not_move_identities(self):
        prev = [item("2","A",roles="岗一"), item("3","B",roles="岗二")]
        current = [item("fresh2","B",roles="岗二"),item("fresh3","A",roles="岗一"),item("fresh4","A",roles="新岗位")]
        result = reconcile("internship", prev, current)
        self.assertEqual([r["id"] for r in current], [prev[1]["id"],prev[0]["id"],item("fresh4","A")["id"]])
        self.assertEqual((result["added"],result["changed"],result["missing"]),(1,0,0))
        second = deepcopy(current)
        result = reconcile("internship",current,second)
        self.assertEqual((result["added"],result["changed"],result["missing"]),(0,0,0))

    def test_cross_column_article_match_and_ambiguous_bulletin(self):
        article = "https://mp.weixin.qq.com/s/articleIdentifier12345"
        old = [item("101","甲",roles="一岗",officialUrl=article)]
        current = [item("new","甲",roles="二岗",applyUrl=article)]
        self.assertEqual(reconcile("internship",old,current)["changed"],1)
        self.assertEqual(current[0]["id"],old[0]["id"])
        old.append(item("102","甲",roles="三岗",officialUrl=article))
        current = [item("ambiguous","甲",roles="四岗",applyUrl=article)]
        result = reconcile("internship",old,current)
        self.assertEqual(result["ambiguous"],1)
        self.assertEqual(result["missingIds"],[old[0]["id"],old[1]["id"]])
        self.assertTrue(current[0]["id"].endswith("ambiguous"))

    def test_generic_career_homepage_cannot_merge_announcements(self):
        portal = "https://company.test/careers"
        old = [item("101","甲",roles="运营岗",applyUrl=portal)]
        current = [item("new","甲",roles="销售岗",applyUrl=portal)]
        result = reconcile("internship",old,current)
        self.assertEqual((result["added"],result["missing"],result["changed"]),(1,1,0))

    def test_conflicting_sources_cannot_overwrite_either_identity(self):
        article_a, article_b = ["https://mp.weixin.qq.com/s/articleIdentifier"+suffix for suffix in ("001","002")]
        old = [item("101","甲",officialUrl=article_a),item("102","甲",officialUrl=article_b)]
        current = [item("new","甲",officialUrl=article_a,applyUrl=article_b)]
        result = reconcile("internship",old,current)
        self.assertEqual(result["ambiguous"],1)
        self.assertEqual(len(result["ambiguousRecords"][0]["previousCandidates"]),2)


class AutomaticWorkbookTests(unittest.TestCase):
    def setUp(self):
        scratch = TemporaryDirectory()
        self.addCleanup(scratch.cleanup)
        self.root = Path(scratch.name)
        self.book = self.root / "source.xlsx"
        self.empty = self.root / "empty"
        self.empty.mkdir()
        for kind in KINDS:
            (self.empty / (kind + ".json")).write_text("[]", encoding="utf8")
        self.baseline = self.root / "baseline"
        self.output = self.root / "prepared"

    def write_book(self, campus, include_directory=True):
        book = Workbook()
        book.remove(book.active)
        for name, companies in (("26、27校招汇总表", campus), ("实习汇总表", ["丁"])):
            sheet = book.create_sheet(name)
            sheet.append([names[0] for names in FIELDS.values()])
            for company in companies:
                sheet.append([company,"研发","深圳"])
        if include_directory:
            sheet = book.create_sheet("央国企与事业单位名录")
            sheet.append(["公司","链接","公司2","链接2"])
            for section in ("国家公开招聘平台","央企名录","地方社保局（事业编公告）","行业招聘平台"):
                sheet.append([section])
                sheet.append([section+"甲"])
        book.save(self.book)
        book.close()

    def baseline_book(self, names):
        self.write_book(names)
        prepare(self.book, self.empty, self.baseline, "2026-12-01", {})

    def automatic(self):
        return prepare(self.book, self.baseline, self.output, "2026-12-02", {}, automatic=True)

    def test_reordered_duplicates_and_same_day_insertions_are_idempotent(self):
        def records(folder):
            return json.loads((folder / "campus.json").read_text(encoding="utf8"))
        self.baseline_book(["甲","乙","甲"])
        old = records(self.baseline)
        self.write_book(["乙","甲","丙","甲"])
        summary = self.automatic()["byKind"]["campus"]
        self.assertEqual((summary["added"],summary["unchanged"],summary["missing"],summary["ambiguous"]), (1,3,0,0))
        first = records(self.output)
        self.assertEqual([first[1]["id"], first[3]["id"]], sorted([old[0]["id"],old[2]["id"]]))
        self.assertEqual(first[0]["id"],old[1]["id"])
        self.assertTrue(all(r["fields"]["sourceExportDate"] == "2026-12-02" for r in first))
        self.write_book(["戊","乙","甲","甲","丙"])
        second = self.root / "second"
        summary = prepare(self.book, self.output, second, "2026-12-02", {}, automatic=True)["byKind"]["campus"]
        self.assertEqual((summary["added"],summary["unchanged"]), (1,4))
        self.assertEqual({r["id"] for r in records(second)}, {r["id"] for r in first} | set(summary["addedIds"]))
        retry = self.root / "retry"
        summary = prepare(self.book, second, retry, "2026-12-03", {}, automatic=True)["byKind"]["campus"]
        self.assertEqual((summary["added"],summary["changed"],summary["unchanged"]), (0,0,5))
        self.assertEqual([r["id"] for r in records(second)], [r["id"] for r in records(retry)])

    def test_id_collision_never_overwrites_a_moved_record(self):
        old = [item("2","甲"),item("2:new1","乙")]
        rows = [item("2","丙"),item("3","乙"),item("4","甲")]
        report = reconcile("internship", old, rows, automatic=True)
        self.assertEqual(report["addedIds"], [item("2:new2","丙")["id"]])
        self.assertEqual([r["id"] for r in rows[1:]], [old[1]["id"],old[0]["id"]])

    def test_cli_rejects_missing_row_even_when_replaced_by_another(self):
        self.baseline_book(["甲","乙"])
        self.write_book(["甲","丙"])
        script = Path(__file__).with_name("recruitment_workbook.py")
        result = subprocess.run([sys.executable,"-B",script,self.book,self.baseline,self.output,
                                 "--export-date","2026-12-02","--automatic"], capture_output=True)
        self.assertNotEqual(result.returncode, 0)
        self.assertIn(b"missing=1", result.stderr)
        self.assertFalse(self.output.exists())
        manual = prepare(self.book, self.baseline, self.output, "2026-12-02", {})
        self.assertEqual(manual["byKind"]["campus"]["missing"], 1)

    def test_ambiguous_article_matches_require_review(self):
        url = "https://mp.weixin.qq.com/s/articleIdentifier12345"
        old = [item("1","甲",roles="一岗",officialUrl=url), item("2","甲",roles="二岗",officialUrl=url)]
        rows = [item("3","甲",roles="三岗",applyUrl=url)]
        report = reconcile("internship",old,rows,automatic=True)
        with self.assertRaisesRegex(ValueError, "ambiguous=1"):
            check_automatic("internship",old,rows,report,"2026-12-02")

    def test_missing_sheet_empty_base_stale_date_and_mass_changes_fail_before_writes(self):
        self.baseline_book(["甲"])
        with self.assertRaisesRegex(ValueError, "nonempty baseline"):
            prepare(self.book,self.empty,self.output,"2026-12-02",{},automatic=True)
        with self.assertRaisesRegex(ValueError, "predates"):
            prepare(self.book,self.baseline,self.output,"2026-11-30",{},automatic=True)
        self.write_book(["甲"],include_directory=False)
        with self.assertRaisesRegex(ValueError, "three-sheet"):
            self.automatic()
        self.write_book(["甲"] + ["新增"+str(i) for i in range(11)])
        with self.assertRaisesRegex(ValueError, "unexpected volume"):
            self.automatic()
        self.assertFalse(self.output.exists())

    def test_column_loss_on_a_small_subset_is_detected(self):
        old = [item(str(i),str(i),majorRequirements="专业") for i in range(5)]
        rows = [item("new"+str(i),str(i)) for i in range(5)]
        report = reconcile("internship",old,rows,automatic=True)
        with self.assertRaisesRegex(ValueError, "loss of populated fields"):
            check_automatic("internship",old,rows,report,"2026-12-02")


if __name__ == "__main__":
    unittest.main()
