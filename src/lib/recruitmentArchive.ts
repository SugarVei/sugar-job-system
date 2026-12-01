import { CAMPUS_RECRUITMENT_AUDIT } from '../data/campusRecruitmentAudit20260811';
import { STATE_OWNED_STANDARD_COMPANIES } from '../data/stateOwnedStandardCompanies20260813';
import { EXCEL_CAMPUS_COMPANIES_ALL } from '../data/excelCampusRecruitment2027';
import { EXCEL_CAMPUS_UPDATE_DATES } from '../data/excelCampusRecruitmentUpdateDates';
import type { RecruitmentRecord } from './recruitmentBrowser';

const source = 'https://github.com/SugarVei/sugar-job-system/blob/d31b687/';
const historicalInternshipLeads = new Set(['国家电投','中国联通','中国五矿','中粮集团','零跑','特斯拉','安克创新']);
const directoryUnits = new Set<string>(STATE_OWNED_STANDARD_COMPANIES.map(unit => unit.name));

// Only individual, previously published announcements have a one-to-one legacy row.
// Multi-announcement company summaries remain in the company directory.
export const archivedRecruitment: RecruitmentRecord[] = [
  ...EXCEL_CAMPUS_COMPANIES_ALL.filter(row => row.records === 1).map(row => ({
    id: 'archive:excel-20260818:'+row.name, kind:'campus' as const,
    fields: { company:row.name, city:row.city, industry:row.industry, nature:row.companyType,
      updatedDate:EXCEL_CAMPUS_UPDATE_DATES[row.name], deadline:row.deadlineText, officialUrl:row.noticeUrl,
      applyUrl:row.applyUrl, sourceLabel:'2027届招聘信息 · 2026年8月存档', sourceUrl:source+'src/data/excelCampusRecruitment2027.ts' },
  })),
  ...Object.entries(CAMPUS_RECRUITMENT_AUDIT).filter(([company]) => historicalInternshipLeads.has(company)).map(([company,audit]) => ({
    id:'archive:internship-audit-202608:'+company, kind:'internship' as const,
    fields:{ company, recordType:'historical-lead', title:'历史实习核查线索', sourceNote:audit.evidence, checkedDate:audit.checkedAt,
      nature:directoryUnits.has(company) ? '央国企' : undefined,
      batch:audit.evidence.includes('暑期') ? '暑期实习' : '实习', officialUrl:audit.entry,
      linkState:/失效|报错|疑误|error|404/iu.test(audit.evidence) ? '历史核查记录提示入口异常' : undefined,
      sourceLabel:'站内企业官网核查记录', sourceUrl:source+(directoryUnits.has(company) ? 'src/data/stateOwnedStandardCompanies20260813.ts' : 'docs/2027届校招核查结果-20260811.md') },
  })),
  ...STATE_OWNED_STANDARD_COMPANIES.map(unit => ({
    id:'archive:organization-20260813:'+unit.name, kind:'directory' as const,
    fields:{ company:unit.name, nature:'央国企', industry:unit.industry, officialUrl:unit.url,
      checkedDate:'2026-08-13', sourceLabel:'国企央企推荐50家 · 校招网址', sourceUrl:source+'src/data/stateOwnedStandardCompanies20260813.ts' },
  })),
];
