// Sugar Copilot Page Agent:
// 1) 只读安全验证/登录墙探测（遇到 CAPTCHA 自动挂起，绝不触碰绕过）
// 2) 页面公司名 / 岗位名 / JD 摘要提取
// 3) 内推码输入框精准识别与填入
// 4) 开放性主观题扫描与实时回写
// 5) 云端 PDF 简历 DataTransfer 挂载辅助
// 6) Shadow DOM 隔离的右侧微胶囊提示

(function initSugarCopilotPageAgent(root) {
  "use strict";

  if (root.__SUGAR_COPILOT_PAGE_AGENT_LOADED__) return;
  root.__SUGAR_COPILOT_PAGE_AGENT_LOADED__ = true;

  const REFERRAL_REGEX = /内推码|推荐码|邀请码|伯乐码|内部推荐码|内推口令|referral\s*code|invitation\s*code|promo\s*code/i;
  const OPEN_QUESTION_REGEX = /为什么|原因|动机|优势|劣势|特长|自我介绍|个人简介|个人总结|职业规划|项目难点|最有挑战|代表作|收获|启发|补充说明|其他说明|自荐|求职信|cover\s*letter|why\s+do\s+you|tell\s+us\s+about|strengths/i;
  const CAPTCHA_SELECTOR = [
    'iframe[src*="recaptcha"]',
    'iframe[src*="hcaptcha"]',
    'iframe[src*="turnstile"]',
    '[class*="geetest_panel_box"]',
    '[class*="nc-container"]',
    '[id*="aliyunCaptcha"]',
    '[class*="captcha-modal"]',
    '[class*="verify-wrap"]',
  ].join(",");

  let qaCounter = 0;
  let floatingPillApi = null;

  function isVisible(el) {
    if (!el || !(el instanceof Element)) return false;
    const style = root.getComputedStyle(el);
    if (style.display === "none" || style.visibility === "hidden" || Number(style.opacity) === 0) {
      return false;
    }
    const rect = el.getBoundingClientRect();
    return rect.width > 6 && rect.height > 6;
  }

  function extractControlLabel(el) {
    const parts = [];
    if (el.id && root.document) {
      const explicit = root.document.querySelector(`label[for="${CSS.escape(el.id)}"]`);
      if (explicit?.textContent) parts.push(explicit.textContent.trim());
    }
    const parentLabel = el.closest("label");
    if (parentLabel?.textContent) parts.push(parentLabel.textContent.trim());

    const ariaLabel = el.getAttribute("aria-label") || "";
    const placeholder = el.getAttribute("placeholder") || "";
    const nameAttr = el.getAttribute("name") || "";
    if (ariaLabel) parts.push(ariaLabel.trim());

    const container = el.closest(
      '[class*="form-item"],[class*="FormItem"],[class*="field"],[class*="Field"],[class*="question"],[class*="Question"],fieldset,section,li,tr'
    );
    if (container) {
      const labelNode = container.querySelector(
        'label,legend,[class*="label"],[class*="Label"],[class*="title"],[class*="Title"],h3,h4'
      );
      if (labelNode?.textContent) parts.push(labelNode.textContent.trim());
    }
    if (placeholder) parts.push(placeholder.trim());
    if (nameAttr) parts.push(nameAttr.trim());

    return Array.from(new Set(parts.filter(Boolean))).join(" · ").slice(0, 220);
  }

  function setNativeControlValue(el, value) {
    const text = String(value ?? "");
    if (el.isContentEditable) {
      el.focus();
      el.textContent = text;
      el.dispatchEvent(new InputEvent("input", { bubbles: true, data: text }));
      el.dispatchEvent(new Event("change", { bubbles: true }));
      el.dispatchEvent(new Event("blur", { bubbles: true }));
      return true;
    }

    const proto = el.tagName === "TEXTAREA"
      ? root.HTMLTextAreaElement?.prototype
      : root.HTMLInputElement?.prototype;
    const descriptor = proto ? Object.getOwnPropertyDescriptor(proto, "value") : null;

    el.focus();
    if (descriptor?.set) {
      descriptor.set.call(el, text);
    } else {
      el.value = text;
    }
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
    el.dispatchEvent(new Event("blur", { bubbles: true }));
    return true;
  }

  function detectGateReadOnly() {
    if (!root.document) return { gateDetected: false, reason: "" };
    const nodes = root.document.querySelectorAll(CAPTCHA_SELECTOR);
    for (const node of nodes) {
      if (isVisible(node)) {
        return { gateDetected: true, reason: "检测到人机验证组件" };
      }
    }
    const modalNodes = root.document.querySelectorAll('[role="dialog"],[class*="modal"],[class*="Modal"],[class*="dialog"]');
    for (const modal of modalNodes) {
      if (!isVisible(modal)) continue;
      const txt = (modal.textContent || "").slice(0, 300);
      if (/请完成安全验证|拖动下方滑块|请拖动滑块|人机验证|verify\s+you\s+are\s+human/i.test(txt)) {
        return { gateDetected: true, reason: "检测到页面验证弹窗" };
      }
    }
    return { gateDetected: false, reason: "" };
  }

  function inferAtsChannel(url) {
    const lower = String(url || "").toLowerCase();
    if (lower.includes("feishu.cn") || lower.includes("larksuite.com")) return "飞书招聘";
    if (lower.includes("mokahr.com")) return "Moka 网申";
    if (lower.includes("zhiye.com") || lower.includes("italent.cn")) return "北森网申";
    if (lower.includes("myworkdayjobs.com")) return "Workday";
    if (lower.includes("greenhouse.io")) return "Greenhouse";
    if (lower.includes("lever.co")) return "Lever";
    if (lower.includes("zhipin.com")) return "BOSS直聘";
    if (lower.includes("liepin.com")) return "猎聘";
    if (lower.includes("shixiseng.com")) return "实习僧";
    return "官网网申";
  }

  function extractPageJobContext() {
    const title = String(root.document?.title || "").trim();
    const h1 = root.document?.querySelector("h1")?.textContent?.trim() || "";
    const parts = title
      .replace(/校园招聘|社会招聘|招聘官网|网申|简历投递|Careers|Jobs/gi, " ")
      .split(/\s*[-|｜_·—]\s*/)
      .map((s) => s.trim())
      .filter(Boolean);

    let positionHint = h1 || parts[0] || "";
    let companyHint = parts.length > 1 ? parts[parts.length - 1] : "";
    if (!companyHint && root.location?.hostname) {
      const hostParts = root.location.hostname.replace(/^www\.|^jobs\.|^career\.|^hr\./i, "").split(".");
      companyHint = hostParts[0] || "";
    }

    const jdSelectors = [
      '[class*="job-detail"]',
      '[class*="jobDetail"]',
      '[class*="job-desc"]',
      '[class*="position-desc"]',
      '[class*="description"]',
      "article",
      "main",
    ];
    let jdText = "";
    for (const sel of jdSelectors) {
      const el = root.document?.querySelector(sel);
      if (el && isVisible(el)) {
        const text = (el.innerText || el.textContent || "").replace(/\s+/g, " ").trim();
        if (text.length >= 120) {
          jdText = text.slice(0, 4500);
          break;
        }
      }
    }

    const formControls = root.document
      ? Array.from(root.document.querySelectorAll('input:not([type="hidden"]), textarea, select, [contenteditable="true"]')).filter(isVisible)
      : [];

    const gate = detectGateReadOnly();
    updateFloatingPill(formControls.length, gate.gateDetected);

    return {
      success: true,
      url: root.location?.href || "",
      companyHint: companyHint.slice(0, 80),
      positionHint: positionHint.slice(0, 100),
      atsChannel: inferAtsChannel(root.location?.href || ""),
      jdText,
      visibleControlCount: formControls.length,
      gateDetected: gate.gateDetected,
      gateReason: gate.reason,
    };
  }

  function fillReferralCodeInPage(code) {
    const cleanCode = String(code || "").trim();
    if (!cleanCode || !root.document) return { success: false, filledCount: 0 };

    const gate = detectGateReadOnly();
    if (gate.gateDetected) {
      return { success: false, gateDetected: true, message: gate.reason };
    }

    const inputs = Array.from(
      root.document.querySelectorAll('input[type="text"], input:not([type]), textarea')
    ).filter(isVisible);

    let filledCount = 0;
    for (const input of inputs) {
      if (input.disabled || input.readOnly) continue;
      const label = extractControlLabel(input);
      if (REFERRAL_REGEX.test(label)) {
        setNativeControlValue(input, cleanCode);
        input.style.boxShadow = "0 0 0 2px rgba(158, 62, 86, 0.32)";
        filledCount += 1;
      }
    }
    return { success: filledCount > 0, filledCount };
  }

  function scanSubjectiveQuestions({ includeFilled = false } = {}) {
    if (!root.document) return [];
    const candidates = Array.from(
      root.document.querySelectorAll('textarea, [contenteditable="true"], input[type="text"]')
    ).filter(isVisible);

    const results = [];
    for (const el of candidates) {
      if (el.disabled || el.readOnly) continue;
      const isTextarea = el.tagName === "TEXTAREA" || el.isContentEditable;
      const maxLength = Number(el.getAttribute("maxlength")) || 0;
      const label = extractControlLabel(el);
      if (!label) continue;
      if (REFERRAL_REGEX.test(label)) continue;

      const matchesOpenTopic = OPEN_QUESTION_REGEX.test(label);
      if (!isTextarea && !(matchesOpenTopic && (maxLength === 0 || maxLength >= 80))) {
        continue;
      }
      if (isTextarea && !matchesOpenTopic && label.length < 4) {
        continue;
      }
      // Exclude basic address or short factual fields
      if (/详细地址|家庭住址|通讯地址|证件|密码|邮箱|电话/.test(label)) {
        continue;
      }

      const currentVal = String(el.isContentEditable ? el.textContent : el.value || "").trim();
      if (!includeFilled && currentVal.length > 10) {
        continue;
      }

      let qaId = el.getAttribute("data-sugar-qa-id");
      if (!qaId) {
        qaCounter += 1;
        qaId = `sugar_qa_${qaCounter}`;
        el.setAttribute("data-sugar-qa-id", qaId);
      }

      results.push({
        fieldId: qaId,
        label: label.slice(0, 180),
        placeholder: String(el.getAttribute("placeholder") || "").slice(0, 120),
        maxLength: maxLength > 0 && maxLength < 5000 ? maxLength : 300,
        currentValue: currentVal,
      });
    }
    return results.slice(0, 8);
  }

  function applySubjectiveAnswers(answers) {
    if (!root.document || !Array.isArray(answers)) return { filledCount: 0 };
    const gate = detectGateReadOnly();
    if (gate.gateDetected) {
      return { filledCount: 0, gateDetected: true };
    }

    let filledCount = 0;
    for (const item of answers) {
      const qaId = String(item?.fieldId || "");
      const text = String(item?.answer || "").trim();
      if (!qaId || !text) continue;
      const el = root.document.querySelector(`[data-sugar-qa-id="${CSS.escape(qaId)}"]`);
      if (!el || !isVisible(el)) continue;
      setNativeControlValue(el, text);
      el.style.borderLeft = "3px solid #64448C";
      filledCount += 1;
    }
    return { filledCount };
  }

  function mountPdfResumeToInputs({ base64, fileName, mimeType }) {
    if (!root.document || !base64) return { success: false, mountedCount: 0 };
    const gate = detectGateReadOnly();
    if (gate.gateDetected) {
      return { success: false, gateDetected: true, message: gate.reason };
    }

    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    const file = new File([bytes], fileName || "resume.pdf", {
      type: mimeType || "application/pdf",
      lastModified: Date.now(),
    });

    const fileInputs = Array.from(root.document.querySelectorAll('input[type="file"]')).filter(
      (input) => !input.disabled
    );
    if (!fileInputs.length) {
      return { success: false, mountedCount: 0, message: "当前页面未检测到文件上传控件" };
    }

    // Prioritize inputs accepting PDF or labeled as resume/attachment
    const scoredInputs = fileInputs
      .map((input) => {
        const accept = (input.getAttribute("accept") || "").toLowerCase();
        const label = extractControlLabel(input);
        let score = 1;
        if (accept.includes("pdf") || accept.includes("doc")) score += 5;
        if (/简历|附件|上传|resume|cv|attachment/i.test(label)) score += 6;
        if (/头像|照片|生活照|avatar|photo|image\//i.test(`${accept} ${label}`) && !accept.includes("pdf")) {
          score -= 10;
        }
        return { input, score };
      })
      .filter((entry) => entry.score > 0)
      .sort((a, b) => b.score - a.score);

    const target = scoredInputs[0]?.input;
    if (!target) {
      return { success: false, mountedCount: 0, message: "仅检测到图片/头像上传框，已跳过避免误传" };
    }

    try {
      const dt = new DataTransfer();
      dt.items.add(file);
      target.files = dt.files;
      target.dispatchEvent(new Event("input", { bubbles: true }));
      target.dispatchEvent(new Event("change", { bubbles: true }));
      return { success: true, mountedCount: 1, fileName: file.name };
    } catch (error) {
      return {
        success: false,
        mountedCount: 0,
        message: error?.message || "站点限制脚本直接挂载，请从侧边栏拖拽或手动选择文件",
      };
    }
  }

  function updateFloatingPill(controlCount, gateDetected) {
    if (!root.document?.body) return;
    if (controlCount < 3 && !gateDetected) {
      if (floatingPillApi?.host) floatingPillApi.host.style.display = "none";
      return;
    }

    if (!floatingPillApi) {
      const host = root.document.createElement("div");
      host.id = "sugar-copilot-shadow-host";
      host.style.cssText = "position:fixed; right:14px; bottom:88px; z-index:2147483640; pointer-events:auto;";
      const shadow = host.attachShadow({ mode: "open" });
      shadow.innerHTML = `
        <style>
          .pill {
            display: inline-flex;
            align-items: center;
            gap: 7px;
            height: 36px;
            padding: 0 12px;
            border-radius: 9999px;
            background: rgba(255, 255, 255, 0.88);
            backdrop-filter: blur(16px) saturate(155%);
            -webkit-backdrop-filter: blur(16px) saturate(155%);
            border: 1px solid #E5D6DC;
            box-shadow: 0 8px 24px rgba(31, 24, 27, 0.12);
            font: 600 12px/1 -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif;
            color: #1F181B;
            user-select: none;
            cursor: grab;
          }
          .mark {
            width: 20px;
            height: 20px;
            border-radius: 6px;
            background: #9E3E56;
            color: #FFF;
            display: inline-flex;
            align-items: center;
            justify-content: center;
            font-size: 11px;
            font-weight: 700;
          }
          .pill.gate .mark {
            background: #9E3535;
          }
          .close {
            border: none;
            background: transparent;
            color: #6E5B62;
            cursor: pointer;
            font-size: 13px;
            padding: 2px;
          }
        </style>
        <div class="pill" id="pillBox">
          <span class="mark">S</span>
          <span id="pillLabel">Sugar Copilot</span>
          <button class="close" id="pillClose" title="隐藏悬浮提示">×</button>
        </div>
      `;
      root.document.body.appendChild(host);
      const pillBox = shadow.getElementById("pillBox");
      const pillLabel = shadow.getElementById("pillLabel");
      const pillClose = shadow.getElementById("pillClose");

      pillClose.addEventListener("click", (e) => {
        e.stopPropagation();
        host.style.display = "none";
      });

      let dragging = false;
      let startY = 0;
      let startBottom = 88;
      pillBox.addEventListener("mousedown", (e) => {
        if (e.target === pillClose) return;
        dragging = true;
        startY = e.clientY;
        startBottom = parseInt(host.style.bottom, 10) || 88;
      });
      root.addEventListener("mousemove", (e) => {
        if (!dragging) return;
        const nextBottom = Math.max(16, Math.min(root.innerHeight - 60, startBottom + (startY - e.clientY)));
        host.style.bottom = `${nextBottom}px`;
      });
      root.addEventListener("mouseup", () => {
        dragging = false;
      });

      floatingPillApi = { host, pillBox, pillLabel };
    }

    floatingPillApi.host.style.display = "block";
    floatingPillApi.pillBox.classList.toggle("gate", Boolean(gateDetected));
    floatingPillApi.pillLabel.textContent = gateDetected
      ? "等待手动完成页面验证"
      : `识别约 ${controlCount} 项控件 · 侧边栏可填表`;
  }

  if (root?.chrome?.runtime?.onMessage) {
    root.chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
      const action = message?.action;
      if (action === "copilot:inspectPage") {
        sendResponse(extractPageJobContext());
        return;
      }
      if (action === "copilot:fillReferral") {
        sendResponse(fillReferralCodeInPage(message.referralCode));
        return;
      }
      if (action === "copilot:scanSubjective") {
        sendResponse({
          success: true,
          questions: scanSubjectiveQuestions({ includeFilled: Boolean(message.includeFilled) }),
        });
        return;
      }
      if (action === "copilot:applySubjective") {
        sendResponse({
          success: true,
          ...applySubjectiveAnswers(message.answers),
        });
        return;
      }
      if (action === "copilot:mountPdf") {
        sendResponse(mountPdfResumeToInputs(message));
        return;
      }
    });
  }
})(typeof globalThis !== "undefined" ? globalThis : this);
