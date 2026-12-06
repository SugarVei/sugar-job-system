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


test("SugarCloud converts Sugar cloud autofill_profiles schema to extension ResumeSchema and back", () => {
  const cloudSample = {
    personal: { name: "唐维", gender: "男", currentResidence: "上海" },
    contact: { phone: "18190199757", email: "tang@example.com", wechat: "sugarv" },
    preferences: { targetRoles: ["前端开发", "AI Agent"], preferredCities: ["上海", "杭州"] },
    education: [{ school: "中国矿业大学", degree: "本科", major: "工业工程", college: "经管学院" }],
    skills: { programming: ["TypeScript", "React"], software: ["Figma"], englishLevel: "CET-6", englishScore: "560" },
  };
  const ext = SugarCloud.cloudProfileToExtensionSchema(cloudSample);
  assert.equal(ext.personal.fullName, "唐维");
  assert.equal(ext.personal.phoneNumber, "18190199757");
  assert.equal(ext.personal.email, "tang@example.com");
  assert.equal(ext.jobPreferences.targetRole, "前端开发");
  assert.equal(ext.educations[0].school, "中国矿业大学");
  assert.equal(ext.educations[0].faculty, "经管学院");
  assert.equal(ext.languages[0].score, "560");

  const roundtrip = SugarCloud.extensionSchemaToCloudProfile(ext);
  assert.equal(roundtrip.personal.name, "唐维");
  assert.equal(roundtrip.contact.phone, "18190199757");
  assert.equal(roundtrip.education[0].school, "中国矿业大学");
});
