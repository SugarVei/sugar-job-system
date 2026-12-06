const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const SugarTheme = require("../shared/sugar-theme.js");
const SugarCloud = require("../shared/sugar-cloud.js");

test("SugarTheme defines all 7 preset palettes matching main site", () => {
  assert.deepEqual(
    SugarTheme.ORDER,
    ["pink", "neutral", "cream", "peach", "green", "blue", "gray"]
  );
  const pinkTokens = SugarTheme.buildTokens("pink");
  assert.equal(pinkTokens["--sugar-accent"], "#9E3E56");
  assert.equal(pinkTokens["--sugar-background"], "#FAF4F6");

  const neutralTokens = SugarTheme.buildTokens("neutral");
  assert.equal(neutralTokens["--sugar-accent"], "#0066CC");
});

test("SugarCloud matches duplicate applications and referral codes accurately", () => {
  const history = [
    {
      id: "1",
      company_name: "北京字节跳动科技有限公司",
      position_name: "前端开发工程师",
      status: "一面",
      job_url: "https://jobs.feishu.cn/campus/position/123?source=share",
    },
  ];

  const byCompany = SugarCloud.findDuplicateApplications("字节跳动", "https://example.com", history);
  assert.equal(byCompany.length, 1);

  const byUrl = SugarCloud.findDuplicateApplications("", "https://jobs.feishu.cn/campus/position/123#apply", history);
  assert.equal(byUrl.length, 1);

  const referrals = [
    { company_name: "腾讯", referral_code: "SHARED99", scope: "shared" },
    { company_name: "腾讯科技", referral_code: "VIP888", scope: "private" },
  ];
  const matched = SugarCloud.findMatchingReferralCode("腾讯", referrals);
  assert.equal(matched.referral_code, "VIP888");
});

test("background supports open_question_answer and cloud AI fallback", () => {
  const bgSource = fs.readFileSync(path.join(__dirname, "../background.js"), "utf8");
  assert.match(bgSource, /open_question_answer/);
  assert.match(bgSource, /\/api\/extension-ai-assist/);
  assert.match(bgSource, /sugarCloud:huntJobs/);
  assert.match(bgSource, /sugarCloud:recordApplication/);
});
