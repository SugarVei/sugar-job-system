(function initSugarCloud(root, factory) {
  const api = factory(root);
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  }
  root.SugarCloud = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function (root) {
  "use strict";

  const KEYS = Object.freeze({
    connection: "sugar_copilot_connection",
    contextCache: "sugar_copilot_context_v1",
    searchConfig: "sugar_copilot_search_cfg",
    activeLeadByTab: "sugar_copilot_tab_leads",
  });

  const DEFAULT_ORIGIN = "https://www.sugarv.mom";
  const KNOWN_SUGAR_ORIGINS = Object.freeze([
    "https://www.sugarv.mom",
    "https://sugarv.mom",
    "https://sugar-job-system.vercel.app",
    "http://localhost:5173",
    "http://127.0.0.1:5173",
  ]);

  function normalizeOrigin(raw) {
    const text = String(raw || "").trim().replace(/\/+$/, "");
    if (!text) return DEFAULT_ORIGIN;
    try {
      const parsed = new URL(text);
      if (parsed.protocol === "https:" || (parsed.protocol === "http:" && /^(localhost|127\.0\.0\.1)$/.test(parsed.hostname))) {
        return parsed.origin;
      }
    } catch (_) {
      // ignore
    }
    return DEFAULT_ORIGIN;
  }

  function normalizeCompanyKey(name) {
    return String(name || "")
      .toLowerCase()
      .replace(/有限责任公司|股份有限公司|有限公司|集团|科技|网络|信息|技术|中国|\s|[()（）\-—_.·、,，]/g, "")
      .trim();
  }

  function findDuplicateApplications(companyHint, pageUrl, appliedHistory) {
    const list = Array.isArray(appliedHistory) ? appliedHistory : [];
    if (!list.length) return [];
    const cleanUrl = String(pageUrl || "").split("#")[0].split("?")[0].toLowerCase();
    const hintKey = normalizeCompanyKey(companyHint);

    return list.filter((item) => {
      if (!item) return false;
      const itemUrl = String(item.job_url || "").split("#")[0].split("?")[0].toLowerCase();
      if (cleanUrl && itemUrl && cleanUrl === itemUrl) return true;
      const itemKey = normalizeCompanyKey(item.company_name);
      if (hintKey && hintKey.length >= 2 && itemKey && itemKey.length >= 2) {
        return itemKey.includes(hintKey) || hintKey.includes(itemKey);
      }
      return false;
    });
  }

  function findMatchingReferralCode(companyHint, referralCodes) {
    const list = Array.isArray(referralCodes) ? referralCodes : [];
    const hintKey = normalizeCompanyKey(companyHint);
    if (!hintKey || hintKey.length < 2 || !list.length) return null;

    const sorted = [...list].sort((a, b) => (a.scope === "private" ? -1 : 1) - (b.scope === "private" ? -1 : 1));
    for (const item of sorted) {
      const key = normalizeCompanyKey(item.company_name);
      if (key && key.length >= 2 && (key === hintKey || key.includes(hintKey) || hintKey.includes(key))) {
        return item;
      }
    }
    return null;
  }

  async function getConnection(storageOverride) {
    const storage = storageOverride || root?.chrome?.storage?.local;
    if (!storage) return null;
    const data = await storage.get(KEYS.connection);
    const conn = data?.[KEYS.connection];
    return conn?.device_token ? conn : null;
  }

  async function saveConnection(conn, storageOverride) {
    const storage = storageOverride || root?.chrome?.storage?.local;
    if (!storage) return;
    if (!conn) {
      await storage.remove(KEYS.connection);
      return;
    }
    await storage.set({ [KEYS.connection]: conn });
  }

  async function getCachedContext(storageOverride) {
    const storage = storageOverride || root?.chrome?.storage?.local;
    if (!storage) return null;
    const data = await storage.get(KEYS.contextCache);
    return data?.[KEYS.contextCache] || null;
  }

  async function saveCachedContext(ctx, storageOverride) {
    const storage = storageOverride || root?.chrome?.storage?.local;
    if (!storage) return;
    await storage.set({
      [KEYS.contextCache]: {
        ...ctx,
        cachedAt: new Date().toISOString(),
      },
    });
  }

  async function getSearchConfig(storageOverride) {
    const storage = storageOverride || root?.chrome?.storage?.local;
    const defaults = {
      keywords: "",
      cities: "",
      route: "all",
      searchProvider: "auto",
      searchApiKey: "",
      selectedResumeId: "",
    };
    if (!storage) return defaults;
    const data = await storage.get(KEYS.searchConfig);
    return { ...defaults, ...(data?.[KEYS.searchConfig] || {}) };
  }

  async function saveSearchConfig(patch, storageOverride) {
    const storage = storageOverride || root?.chrome?.storage?.local;
    const current = await getSearchConfig(storageOverride);
    const next = { ...current, ...(patch || {}) };
    if (storage) {
      await storage.set({ [KEYS.searchConfig]: next });
    }
    return next;
  }

  async function apiFetch(origin, path, options = {}, deviceToken = "") {
    const base = normalizeOrigin(origin);
    const headers = {
      "Content-Type": "application/json",
      ...(options.headers || {}),
    };
    if (deviceToken) {
      headers["X-Device-Token"] = deviceToken;
    }
    const response = await fetch(`${base}${path}`, {
      ...options,
      headers,
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(payload?.error || `云端请求失败 (${response.status})`);
    }
    return payload;
  }

  async function pairWithCode(pairCode, origin = DEFAULT_ORIGIN) {
    const cleanCode = String(pairCode || "").trim();
    if (!/^\d{6}$/.test(cleanCode)) {
      throw new Error("请输入 6 位数字配对码");
    }
    const normalizedOrigin = normalizeOrigin(origin);
    const manifestVersion = root?.chrome?.runtime?.getManifest?.()?.version || "1.3.0";
    const isEdge = /Edg\//i.test(root?.navigator?.userAgent || "");
    const result = await apiFetch(normalizedOrigin, "/api/extension-pair-exchange", {
      method: "POST",
      body: JSON.stringify({
        pair_code: cleanCode,
        display_name: isEdge ? "Edge Copilot" : "Chrome Copilot",
        browser: isEdge ? "Edge" : "Chrome",
        platform: root?.navigator?.platform || "Desktop",
        extension_version: manifestVersion,
      }),
    });

    const conn = {
      origin: normalizedOrigin,
      device_token: result.device_token,
      device: result.device,
      paired_at: new Date().toISOString(),
    };
    await saveConnection(conn);
    return conn;
  }

  function joinArr(val, sep = "、") {
    if (Array.isArray(val)) return val.map((v) => String(v ?? "").trim()).filter(Boolean).join(sep);
    return String(val ?? "").trim();
  }

  function splitListText(val) {
    if (Array.isArray(val)) return val.map((v) => String(v ?? "").trim()).filter(Boolean);
    return String(val ?? "").split(/[，,\n、;；]+/).map((s) => s.trim()).filter(Boolean);
  }

  function cloudProfileToExtensionSchema(cloudProfile) {
    if (!cloudProfile || typeof cloudProfile !== "object") return {};
    // If already in extension schema shape (e.g. has fullName or educations array), keep + supplement
    const hasExtShape = Boolean(
      cloudProfile.personal?.fullName ||
      cloudProfile.personal?.phoneNumber ||
      Array.isArray(cloudProfile.educations) ||
      Array.isArray(cloudProfile.workExperiences)
    );

    const p = cloudProfile.personal || {};
    const c = cloudProfile.contact || {};
    const idn = cloudProfile.identity || {};
    const pref = cloudProfile.preferences || {};
    const sk = cloudProfile.skills || {};
    const online = cloudProfile.online || {};
    const extra = cloudProfile.extra || {};

    const fullName = String(p.fullName || p.name || `${p.surname || ""}${p.givenName || ""}`).trim();
    const mapped = hasExtShape ? structuredClone(cloudProfile) : {};

    mapped.personal = {
      ...(mapped.personal || {}),
      fullName: mapped.personal?.fullName || fullName,
      lastName: mapped.personal?.lastName || String(p.lastName || p.surname || (fullName ? fullName.slice(0, 1) : "")),
      firstName: mapped.personal?.firstName || String(p.firstName || p.givenName || (fullName ? fullName.slice(1) : "")),
      gender: mapped.personal?.gender || String(p.gender || ""),
      birthDate: mapped.personal?.birthDate || String(p.birthDate || ""),
      nationality: mapped.personal?.nationality || String(p.nationality || p.ethnicity || ""),
      currentCity: mapped.personal?.currentCity || String(p.currentCity || p.currentResidence || ""),
      email: mapped.personal?.email || String(p.email || c.email || ""),
      phoneNumber: mapped.personal?.phoneNumber || String(p.phoneNumber || c.phone || ""),
      wechatId: mapped.personal?.wechatId || String(p.wechatId || c.wechat || ""),
      summary: mapped.personal?.summary || String(p.summary || extra.summary || ""),
    };

    if (!mapped.jobPreferences || !Object.values(mapped.jobPreferences).some(Boolean)) {
      const targetRoles = splitListText(pref.targetRoles || pref.targetRole);
      const preferredCities = splitListText(pref.preferredCities || pref.expectedCity);
      mapped.jobPreferences = {
        ...(mapped.jobPreferences || {}),
        targetRole: targetRoles[0] || "",
        expectedCity: preferredCities[0] || "",
        preferredLocations: preferredCities.join("、"),
        expectedSalary: String(pref.expectedSalary || ""),
      };
    }

    if (!mapped.onlinePresence || !Object.values(mapped.onlinePresence).some(Boolean)) {
      mapped.onlinePresence = {
        ...(mapped.onlinePresence || {}),
        githubUrl: String(online.github || online.githubUrl || ""),
        linkedinUrl: String(online.linkedin || online.linkedinUrl || ""),
        portfolioUrl: String(online.portfolio || online.portfolioUrl || ""),
        websiteUrl: String(online.website || online.websiteUrl || ""),
      };
    }

    if (!mapped.identityAndAuthorization || !Object.values(mapped.identityAndAuthorization).some(Boolean)) {
      mapped.identityAndAuthorization = {
        ...(mapped.identityAndAuthorization || {}),
        personalIdNumber: String(idn.idNumber || ""),
        politicalStatus: String(idn.politicalStatus || p.politicalStatus || ""),
      };
    }

    if (!mapped.skills || !Object.values(mapped.skills).some(Boolean)) {
      mapped.skills = {
        ...(mapped.skills || {}),
        programmingLanguages: joinArr(sk.programming || sk.programmingLanguages),
        tooling: joinArr(sk.software || sk.tooling),
        primarySkills: joinArr(sk.primarySkills || [...splitListText(sk.programming), ...splitListText(sk.software)]),
        interests: joinArr(sk.hobbies || sk.interests),
      };
    }

    const rawEdu = Array.isArray(cloudProfile.educations) ? cloudProfile.educations : Array.isArray(cloudProfile.education) ? cloudProfile.education : [];
    if (rawEdu.length && (!Array.isArray(mapped.educations) || !mapped.educations.length)) {
      mapped.educations = rawEdu.map((e) => ({
        school: String(e.school || ""),
        degree: String(e.degree || "").replace(/研究生$/, ""),
        faculty: String(e.faculty || e.college || ""),
        major: String(e.major || ""),
        studyMode: String(e.studyMode || ""),
        startDate: String(e.startDate || ""),
        endDate: String(e.endDate || ""),
        gpa: String(e.gpa || ""),
        ranking: String(e.ranking || ""),
        researchDirection: String(e.researchDirection || ""),
      }));
      if (!mapped.personal.highestEducationLevel && mapped.educations[0]?.degree) {
        mapped.personal.highestEducationLevel = mapped.educations[0].degree;
      }
    }

    const rawInterns = Array.isArray(cloudProfile.internships) ? cloudProfile.internships : [];
    if (rawInterns.length) {
      mapped.internships = rawInterns.map((i) => ({
        company: String(i.company || ""),
        title: String(i.title || ""),
        department: String(i.department || ""),
        city: String(i.city || i.location || ""),
        startDate: String(i.startDate || ""),
        endDate: String(i.endDate || ""),
        description: String(i.description || joinArr(i.highlights, "\n")),
        achievements: String(i.achievements || ""),
        technologies: String(i.technologies || ""),
      }));
    }

    const rawWork = Array.isArray(cloudProfile.workExperiences) ? cloudProfile.workExperiences : Array.isArray(cloudProfile.work) ? cloudProfile.work : [];
    if (rawWork.length && (!Array.isArray(mapped.workExperiences) || !mapped.workExperiences.length)) {
      mapped.workExperiences = rawWork.map((w) => ({
        company: String(w.company || ""),
        title: String(w.title || ""),
        industry: String(w.industry || ""),
        city: String(w.city || w.location || ""),
        startDate: String(w.startDate || ""),
        endDate: String(w.endDate || ""),
        description: String(w.description || joinArr(w.highlights, "\n")),
        achievements: String(w.achievements || ""),
      }));
    }

    const rawProjects = Array.isArray(cloudProfile.projects) ? cloudProfile.projects : [];
    if (rawProjects.length) {
      mapped.projects = rawProjects.map((pr) => ({
        name: String(pr.name || ""),
        role: String(pr.role || ""),
        organization: String(pr.organization || ""),
        url: String(pr.url || ""),
        startDate: String(pr.startDate || ""),
        endDate: String(pr.endDate || ""),
        description: String(pr.description || joinArr(pr.highlights, "\n")),
        achievements: String(pr.achievements || ""),
        technologies: String(pr.technologies || ""),
      }));
    }

    const rawCampus = Array.isArray(cloudProfile.campusExperiences) ? cloudProfile.campusExperiences : Array.isArray(cloudProfile.campus) ? cloudProfile.campus : [];
    if (rawCampus.length && (!Array.isArray(mapped.campusExperiences) || !mapped.campusExperiences.length)) {
      mapped.campusExperiences = rawCampus.map((ca) => ({
        organization: String(ca.organization || ""),
        role: String(ca.role || ca.title || ""),
        startDate: String(ca.startDate || ""),
        endDate: String(ca.endDate || ""),
        description: String(ca.description || joinArr(ca.highlights, "\n")),
      }));
    }

    if ((sk.englishLevel || sk.englishScore) && (!Array.isArray(mapped.languages) || !mapped.languages.length)) {
      mapped.languages = [{
        language: "英语",
        proficiency: String(sk.englishLevel || ""),
        testName: String(sk.englishLevel || ""),
        score: String(sk.englishScore || ""),
      }];
    }

    return mapped;
  }

  function extensionSchemaToCloudProfile(extProfile) {
    if (!extProfile || typeof extProfile !== "object") return {};
    const p = extProfile.personal || {};
    const pref = extProfile.jobPreferences || {};
    const sk = extProfile.skills || {};
    const on = extProfile.onlinePresence || {};
    return {
      personal: {
        name: p.fullName || `${p.lastName || ""}${p.firstName || ""}`,
        surname: p.lastName || "",
        givenName: p.firstName || "",
        gender: p.gender || "",
        birthDate: p.birthDate || "",
        nationality: p.nationality || "",
        currentResidence: p.currentCity || "",
        summary: p.summary || "",
      },
      contact: {
        phone: p.phoneNumber || "",
        email: p.email || "",
        wechat: p.wechatId || "",
      },
      identity: {},
      online: {
        github: on.githubUrl || "",
        linkedin: on.linkedinUrl || "",
        portfolio: on.portfolioUrl || "",
        website: on.websiteUrl || "",
      },
      preferences: {
        preferredCities: splitListText(pref.preferredLocations || pref.expectedCity),
        targetRoles: splitListText(pref.targetRole),
        expectedSalary: pref.expectedSalary || "",
      },
      skills: {
        programming: splitListText(sk.programmingLanguages),
        software: splitListText(sk.tooling),
        hobbies: splitListText(sk.interests),
        englishLevel: extProfile.languages?.[0]?.testName || extProfile.languages?.[0]?.proficiency || "",
        englishScore: extProfile.languages?.[0]?.score || "",
      },
      education: (extProfile.educations || []).filter((e) => e?.school || e?.major).map((e) => ({
        school: e.school || "",
        degree: e.degree || "",
        college: e.faculty || "",
        major: e.major || "",
        studyMode: e.studyMode || "",
        startDate: e.startDate || "",
        endDate: e.endDate || "",
        ranking: e.ranking || "",
        researchDirection: e.researchDirection || "",
      })),
      internships: (extProfile.internships || []).filter((i) => i?.company || i?.title).map((i) => ({
        company: i.company || "",
        title: i.title || "",
        location: i.city || "",
        startDate: i.startDate || "",
        endDate: i.endDate || "",
        highlights: splitListText(i.description),
      })),
      work: (extProfile.workExperiences || []).filter((w) => w?.company || w?.title).map((w) => ({
        company: w.company || "",
        title: w.title || "",
        startDate: w.startDate || "",
        endDate: w.endDate || "",
        highlights: splitListText(w.description),
      })),
      projects: (extProfile.projects || []).filter((pr) => pr?.name || pr?.role).map((pr) => ({
        name: pr.name || "",
        role: pr.role || "",
        startDate: pr.startDate || "",
        endDate: pr.endDate || "",
        highlights: splitListText(pr.description),
      })),
      campus: (extProfile.campusExperiences || []).filter((ca) => ca?.organization || ca?.role).map((ca) => ({
        organization: ca.organization || "",
        title: ca.role || "",
        startDate: ca.startDate || "",
        endDate: ca.endDate || "",
        highlights: splitListText(ca.description),
      })),
      certificates: extProfile.certificates || [],
      languages: extProfile.languages || [],
      extra: extProfile.additional || {},
    };
  }

  return Object.freeze({
    KEYS,
    DEFAULT_ORIGIN,
    KNOWN_SUGAR_ORIGINS,
    normalizeOrigin,
    normalizeCompanyKey,
    findDuplicateApplications,
    findMatchingReferralCode,
    cloudProfileToExtensionSchema,
    extensionSchemaToCloudProfile,
    getConnection,
    saveConnection,
    getCachedContext,
    saveCachedContext,
    getSearchConfig,
    saveSearchConfig,
    apiFetch,
    pairWithCode,
  });
});
