/* ============================================================
   CODELINE APP.JS — Shared by index.html, admin.html, intern.html
   FIXED: saveSession alias + CORS text/plain POST
   ============================================================ */

const API_URL = window.API_URL || "https://script.google.com/macros/s/AKfycbzRhsUieuzQxzDqFLB1HHULHAWpYP2yRtMzM367xHeUl9TVoH1YhvN0jB2Xl12r5Gij/exec";
// ============ GLOBAL STATE ============
let CURRENT_DOC_INTERN = null;
let CURRENT_ENROLLED_ID = null;
let batchChart = null;
let currentInternRequestId = 0;
let warnLevel = 1;
let clProjectCount = 4;
let currentReviewEnrolled = null;
let currentWarnInternId = null;
let currentRemoveInternId = null;
let currentChangeDateInternId = null;
let currentChatInternId = null;
let currentUndoInternId = null;
let currentCompletedInternId = null;
let __initListenersAttached = false;

// ============ SESSION ============
function getSession(key) {
  try {
    const raw = localStorage.getItem(key) || sessionStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch { return null; }
}

function setSession(key, val) {
  try {
    const raw = JSON.stringify(val);
    localStorage.setItem(key, raw);
    sessionStorage.setItem(key, raw);
  } catch {}
}

// ✅ Alias — index.html adminLogin() calls saveSession(...)
function saveSession(key, val) {
  return setSession(key, val);
}

// ✅ Alias — for any logout/clear calls
function clearSession(key) {
  try {
    localStorage.removeItem(key);
    sessionStorage.removeItem(key);
  } catch {}
}

const admin = getSession("admin");

function logout() {
  clearSession("admin");
  window.location.href = "index.html";
}

// ============ TOAST / LOADER ============
function toast(msg, type = "") {
  const el = document.getElementById("toast");
  if (!el) return;
  el.textContent = msg;
  el.className = "toast show " + type;
  clearTimeout(el._timer);
  el._timer = setTimeout(() => { el.className = "toast"; }, 3000);
}

function showLoader(text = "Loading...") {
  const ov = document.getElementById("loaderOverlay");
  const tx = document.getElementById("loaderText");
  if (tx) tx.textContent = text;
  if (ov) ov.classList.add("show");
}

function hideLoader() {
  const ov = document.getElementById("loaderOverlay");
  if (ov) ov.classList.remove("show");
}

// ============ API ============
async function apiGET(params) {
  const qs = new URLSearchParams(params).toString();
  const res = await fetch(`${API_URL}?${qs}`, { method: "GET" });
  if (!res.ok) throw new Error("HTTP " + res.status);
  return res.json();
}

async function apiPOST(body) {
  const res = await fetch(API_URL, {
    method: "POST",
    // ✅ text/plain avoids CORS preflight — GAS parses JSON body via e.postData.contents
    headers: { "Content-Type": "text/plain;charset=utf-8" },
    body: JSON.stringify(body)
  });
  if (!res.ok) throw new Error("HTTP " + res.status);
  return res.json();
}

const __cache = {};
async function cachedGET(params, key, renderFn, force = false) {
  try {
    if (!force && __cache[key]) { renderFn(__cache[key]); return __cache[key]; }
    const data = await apiGET(params);
    __cache[key] = data;
    renderFn(data);
    return data;
  } catch (e) {
    console.error("cachedGET error", key, e);
    renderFn({ success: false, message: e.message || "Load failed" });
    return null;
  }
}

// ============ HELPERS ============
function escapeHTML(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#039;");
}

function firstValue(obj, keys, fallback = "") {
  if (!obj) return fallback;
  for (const key of keys) {
    const val = obj[key];
    if (val !== undefined && val !== null && String(val).trim() !== "") return val;
  }
  return fallback;
}

function normalizeDocLink(link, fallbackLabel = "Document") {
  if (!link) return null;
  if (typeof link === "string") return { label: fallbackLabel, url: link };
  const url = firstValue(link, ["url", "link", "Link", "driveLink", "fileUrl", "pdfUrl", "downloadUrl"]);
  if (!url) return null;
  return {
    label: firstValue(link, ["label", "name", "docName", "document", "type"], fallbackLabel),
    url
  };
}

function normalizeDocLinks(data) {
  const rawLinks = []
    .concat(data?.docLinks || [])
    .concat(data?.documents || [])
    .concat(data?.links || []);
  const links = rawLinks.map((d, i) => normalizeDocLink(d, `Document ${i + 1}`)).filter(Boolean);
  const singleLink = firstValue(data, ["driveLink", "documentLink", "docLink", "link", "url", "fileUrl", "pdfUrl"]);
  if (singleLink && links.length === 0) links.push({ label: "Document Link", url: singleLink });
  return links;
}

// ============ ACTION MENU ============
function toggleActionMenu(internId, e) {
  e.stopPropagation();
  const menu = document.getElementById("am_" + internId);
  if (!menu) return;
  const isOpen = menu.classList.contains("open");
  closeAllMenus();
  if (!isOpen) menu.classList.add("open");
}

function closeAllMenus() {
  document.querySelectorAll(".actionMenu.open").forEach(m => m.classList.remove("open"));
}

document.addEventListener("click", function (e) {
  if (!e.target.closest(".actionWrap")) closeAllMenus();
});

// ============ SIDEBAR ============
function toggleSidebar() {
  const sb = document.getElementById("sidebar");
  if (sb) sb.classList.toggle("show");
}

// ============ PAGE NAVIGATION ============
const visitedAdminPages = {
  studentsPage: false, batchPage: false, assignPage: false,
  subsPage: false, incompletePage: false, analyticsPage: false,
  editRequestsPage: false, sendDocsPage: false, removedPage: false,
  completedPage: false
};

async function switchPage(pageId, navEl) {
  try {
    document.querySelectorAll(".pageSection").forEach(s => s.classList.remove("active"));
    const pageEl = document.getElementById(pageId);
    if (!pageEl) { toast("Page not found: " + pageId, "error"); return; }
    pageEl.classList.add("active");

    document.querySelectorAll("#adminNav a").forEach(a => a.classList.remove("active"));
    if (navEl) navEl.classList.add("active");

    const firstTime = !visitedAdminPages[pageId];
    const loaders = {
      studentsPage: () => loadInterns(!firstTime),
      subsPage: () => loadSubmissions(!firstTime),
      incompletePage: () => loadIncomplete(!firstTime),
      batchPage: () => loadBatches(!firstTime),
      assignPage: () => loadBatches(!firstTime),
      analyticsPage: () => loadAnalytics(!firstTime),
      editRequestsPage: () => loadEditRequests(!firstTime),
      sendDocsPage: () => loadActiveInterns(!firstTime),
      removedPage: () => loadRemovedInterns(!firstTime),
      completedPage: () => loadCompletedInterns(!firstTime)
    };
    if (loaders[pageId]) await loaders[pageId]();
    visitedAdminPages[pageId] = true;

    if (window.innerWidth <= 1000) {
      const sb = document.getElementById("sidebar");
      if (sb) sb.classList.remove("show");
    }
  } catch (e) {
    console.error("switchPage error:", e);
    toast("Failed to load page: " + (e?.message || "unknown"), "error");
  }
}

function switchBatchTab(tabId, el) {
  document.querySelectorAll(".batchTabPanel").forEach(p => p.classList.remove("active"));
  document.querySelectorAll(".batchTab").forEach(t => t.classList.remove("active"));
  document.getElementById(tabId).classList.add("active");
  el.classList.add("active");
  if (tabId === "enrolledTab") loadEnrolledStudents();
}

// ============ INIT ============
async function init() {
  try {
    if (!admin || !admin.adminId) {
      window.location.href = "index.html";
      return;
    }

    const emailInput = document.getElementById("inEmail");
    if (emailInput && !__initListenersAttached) {
      emailInput.addEventListener("keydown", function (e) {
        if (e.key === "Tab" && this.value.endsWith("@")) {
          e.preventDefault();
          this.value = this.value + "gmail.com";
        }
      });
      emailInput.addEventListener("input", function () {
        const hint = document.getElementById("emailHint");
        if (this.value.endsWith("@") && hint) hint.innerText = "→ Tab dabao gmail.com ke liye";
        else if (hint) hint.innerText = "";
      });
    }

    const filter = document.getElementById("filterBatch");
    if (filter && !__initListenersAttached) {
      filter.addEventListener("change", () => loadInterns());
    }
    __initListenersAttached = true;

    const td = document.getElementById("taskDate");
    if (td && !td.value) td.value = new Date().toISOString().slice(0, 10);

    await Promise.all([loadBatches(true), loadInterns(true)]);
  } catch (e) {
    console.log("Init load failed", e);
  }
}

// ============ BATCHES ============
async function loadBatches(silent = false) {
  function renderBatches(data) {
    if (!data || !data.success) {
      if (!silent) toast(data?.message || "Failed to load batches", "error");
      return;
    }
    const list = Array.isArray(data.batches) ? data.batches : [];
    const opts = list.map(b =>
      `<option value="${escapeHTML(b.BatchID)}">${escapeHTML(b.BatchName)} (${escapeHTML(b.BatchID)})</option>`
    ).join("");
    const fb = document.getElementById("filterBatch");
    const ib = document.getElementById("inBatch");
    const ab = document.getElementById("assignBatch");
    if (fb) fb.innerHTML = `<option value="">All</option>` + opts;
    if (ib) ib.innerHTML = opts;
    if (ab) ab.innerHTML = opts;
    const rbf = document.getElementById("removedBatchFilter");
    const cbf = document.getElementById("completedBatchFilter");
    if (rbf && rbf.options.length <= 1) rbf.innerHTML = `<option value="">All Batches</option>` + opts;
    if (cbf && cbf.options.length <= 1) cbf.innerHTML = `<option value="">All Batches</option>` + opts;
  }
  await cachedGET(
    { action: "getBatches", adminId: admin.adminId, adminPass: admin.adminPass },
    "batches",
    renderBatches
  );
}

async function createBatch() {
  const batchName = document.getElementById("batchName").value.trim();
  if (!batchName) return toast("Batch name required", "error");
  showLoader("Creating batch...");
  try {
    const data = await apiPOST({
      action: "adminCreateBatch",
      adminId: admin.adminId, adminPass: admin.adminPass, batchName
    });
    if (data.success) {
      toast("Batch Created ✅", "success");
      document.getElementById("batchMsg").innerHTML =
        `✅ Created: <b>${escapeHTML(data.batchName)}</b> (${escapeHTML(data.batchId)})`;
      document.getElementById("batchName").value = "";
      delete __cache.batches;
      loadBatches();
    } else toast(data.message || "Failed", "error");
  } catch (e) { toast("Error: " + e.message, "error"); }
  finally { hideLoader(); }
}

// ============ INTERNS ============
async function loadInterns(silent = false) {
  const filterBatchId = document.getElementById("filterBatch")?.value || "";
  showLoader("Loading students...");
  try {
    const data = await apiGET({
      action: "adminGetInterns",
      adminId: admin.adminId, adminPass: admin.adminPass, batchId: filterBatchId
    });
    renderInterns(data);
  } catch (e) { toast("Error: " + e.message, "error"); }
  finally { hideLoader(); }
}

function renderInterns(data) {
  const tbody = document.getElementById("internTable");
  if (!tbody) return;
  if (!data || !data.success) {
    tbody.innerHTML = `<tr><td colspan="7" class="emptyTd">${escapeHTML(data?.message || "No data")}</td></tr>`;
    return;
  }
  const list = Array.isArray(data.interns) ? data.interns : [];
  document.getElementById("batchCount").textContent = list.length;

  if (!list.length) {
    tbody.innerHTML = `<tr><td colspan="7" class="emptyTd">No students found</td></tr>`;
    return;
  }

  tbody.innerHTML = list.map(i => `
    <tr>
      <td>${escapeHTML(i.InternID)}</td>
      <td>${escapeHTML(i.Name)}</td>
      <td>${escapeHTML(i.Email)}</td>
      <td>${escapeHTML(i.BatchName || i.BatchID)}</td>
      <td>${escapeHTML(i.Duration)}</td>
      <td>${escapeHTML(i.JoiningDate || "-")}</td>
      <td>
        <div class="actionWrap">
          <button class="dotBtn" onclick="toggleActionMenu('${escapeHTML(i.InternID)}', event)">⋯</button>
          <div class="actionMenu" id="am_${escapeHTML(i.InternID)}">
            <button class="actionMenuItem view" onclick="openInternModal('${escapeHTML(i.InternID)}')">
              <span class="actionMenuIcon">👁️</span> View
            </button>
            <button class="actionMenuItem warn" onclick="openWarnModal('${escapeHTML(i.InternID)}')">
              <span class="actionMenuIcon">⚠️</span> Warn
            </button>
            <button class="actionMenuItem" onclick="openChangeDateModal('${escapeHTML(i.InternID)}', '${escapeHTML(i.JoiningDate || "")}')">
              <span class="actionMenuIcon">📅</span> Change Date
            </button>
            <button class="actionMenuItem remove" onclick="openRemoveModal('${escapeHTML(i.InternID)}')">
              <span class="actionMenuIcon">🗑️</span> Remove
            </button>
          </div>
        </div>
      </td>
    </tr>
  `).join("");
}

async function createIntern() {
  const name = document.getElementById("inName").value.trim();
  const email = document.getElementById("inEmail").value.trim();
  const batchId = document.getElementById("inBatch").value;
  const duration = document.getElementById("inDuration").value;
  if (!name || !email || !batchId) return toast("All fields required", "error");

  showLoader("Creating intern...");
  try {
    const data = await apiGET({
      action: "adminCreateInternGET",
      adminId: admin.adminId, adminPass: admin.adminPass,
      name, email, batchId, duration
    });
    if (data.success) {
      toast("Intern created ✅", "success");
      document.getElementById("createdInternText").innerHTML =
        `✅ Created: <b>${escapeHTML(data.internId)}</b>`;
      document.getElementById("inName").value = "";
      document.getElementById("inEmail").value = "";
      loadInterns();
    } else toast(data.message || "Failed", "error");
  } catch (e) { toast("Error: " + e.message, "error"); }
  finally { hideLoader(); }
}

// ============ TASKS ============
async function assignBatchTask() {
  const date = document.getElementById("taskDate").value;
  const title = document.getElementById("taskTitle").value.trim();
  const description = document.getElementById("taskDescription").value.trim();
  const batchId = document.getElementById("assignBatch").value;
  if (!date || !title || !batchId) return toast("Date, Title, Batch required", "error");

  showLoader("Assigning task...");
  try {
    const data = await apiPOST({
      action: "adminAssignBatchTask",
      adminId: admin.adminId, adminPass: admin.adminPass,
      date, title, description, batchId
    });
    if (data.success) {
      toast("Task assigned ✅", "success");
      document.getElementById("assignBatchMsg").innerHTML = `✅ Assigned to batch ${escapeHTML(batchId)}`;
      document.getElementById("taskTitle").value = "";
      document.getElementById("taskDescription").value = "";
    } else toast(data.message || "Failed", "error");
  } catch (e) { toast("Error: " + e.message, "error"); }
  finally { hideLoader(); }
}

async function assignIndividualTask() {
  const date = document.getElementById("taskDate").value;
  const title = document.getElementById("taskTitle").value.trim();
  const description = document.getElementById("taskDescription").value.trim();
  const internId = document.getElementById("assignInternId").value.trim();
  if (!date || !title || !internId) return toast("Date, Title, InternID required", "error");

  showLoader("Assigning task...");
  try {
    const data = await apiPOST({
      action: "adminAssignIndividualTask",
      adminId: admin.adminId, adminPass: admin.adminPass,
      date, title, description, internId
    });
    if (data.success) {
      toast("Task assigned ✅", "success");
      document.getElementById("assignIndivMsg").innerHTML = `✅ Assigned to ${escapeHTML(internId)}`;
    } else toast(data.message || "Failed", "error");
  } catch (e) { toast("Error: " + e.message, "error"); }
  finally { hideLoader(); }
}

// ============ SUBMISSIONS ============
async function loadSubmissions(silent = false) {
  showLoader("Loading submissions...");
  try {
    const data = await apiGET({
      action: "adminGetSubmissions",
      adminId: admin.adminId, adminPass: admin.adminPass
    });
    const tbody = document.getElementById("subsTable");
    if (!tbody) return;
    if (!data.success) {
      tbody.innerHTML = `<tr><td colspan="9" class="emptyTd">${escapeHTML(data.message || "Failed")}</td></tr>`;
      return;
    }
    const list = Array.isArray(data.submissions) ? data.submissions : [];
    if (!list.length) {
      tbody.innerHTML = `<tr><td colspan="9" class="emptyTd">No submissions</td></tr>`;
      return;
    }
    tbody.innerHTML = list.map(s => `
      <tr>
        <td>${escapeHTML(s.SubmissionID)}</td>
        <td>${escapeHTML(s.TaskID || s.AssignedTaskID)}</td>
        <td>${escapeHTML(s.InternID)}</td>
        <td><a href="${escapeHTML(s.Link || "#")}" target="_blank" class="btn smallBtn">Open</a></td>
        <td>${escapeHTML(s.Details || "-")}</td>
        <td>${escapeHTML(s.SubmittedAt || "-")}</td>
        <td><input type="text" value="${escapeHTML(s.Grade || "")}" placeholder="A/B/C" onchange="updateGrade('${escapeHTML(s.SubmissionID)}', this.value)" style="width:60px;margin:0;" /></td>
        <td><input type="text" value="${escapeHTML(s.Remarks || "")}" placeholder="Remarks" onchange="updateRemarks('${escapeHTML(s.SubmissionID)}', this.value)" style="width:120px;margin:0;" /></td>
        <td><button class="btn" onclick="approveSubmission('${escapeHTML(s.SubmissionID)}')">✅ Approve</button></td>
      </tr>
    `).join("");
  } catch (e) { toast("Error: " + e.message, "error"); }
  finally { hideLoader(); }
}

async function updateGrade(subId, grade) {
  try {
    await apiPOST({ action: "adminUpdateGrade", adminId: admin.adminId, adminPass: admin.adminPass, submissionId: subId, grade });
  } catch (e) { toast("Failed to save grade", "error"); }
}

async function updateRemarks(subId, remarks) {
  try {
    await apiPOST({ action: "adminUpdateRemarks", adminId: admin.adminId, adminPass: admin.adminPass, submissionId: subId, remarks });
  } catch (e) { toast("Failed to save remarks", "error"); }
}

async function approveSubmission(subId) {
  showLoader("Approving...");
  try {
    const data = await apiPOST({ action: "adminApproveSubmission", adminId: admin.adminId, adminPass: admin.adminPass, submissionId: subId });
    if (data.success) { toast("Approved ✅", "success"); loadSubmissions(); }
    else toast(data.message || "Failed", "error");
  } catch (e) { toast("Error: " + e.message, "error"); }
  finally { hideLoader(); }
}

// ============ INCOMPLETE ============
async function loadIncomplete(silent = false) {
  showLoader("Loading incomplete...");
  try {
    const data = await apiGET({
      action: "adminGetIncomplete",
      adminId: admin.adminId, adminPass: admin.adminPass
    });
    const tbody = document.getElementById("incompleteTable");
    if (!tbody) return;
    if (!data.success) {
      tbody.innerHTML = `<tr><td colspan="6" class="emptyTd">${escapeHTML(data.message || "Failed")}</td></tr>`;
      return;
    }
    const list = Array.isArray(data.incomplete) ? data.incomplete : [];
    document.getElementById("incompleteCount").textContent = list.length;
    if (!list.length) {
      tbody.innerHTML = `<tr><td colspan="6" class="emptyTd">All students submitted 🎉</td></tr>`;
      return;
    }
    tbody.innerHTML = list.map(i => `
      <tr>
        <td>${escapeHTML(i.InternID)}</td>
        <td>${escapeHTML(i.Name)}</td>
        <td>${escapeHTML(i.Email)}</td>
        <td>${escapeHTML(i.BatchName || i.BatchID)}</td>
        <td>${escapeHTML(i.Pending || i.PendingTasks || 0)}</td>
        <td>${escapeHTML(i.Message || "Not submitted")}</td>
      </tr>
    `).join("");
  } catch (e) { toast("Error: " + e.message, "error"); }
  finally { hideLoader(); }
}

// ============ EDIT REQUESTS ============
async function loadEditRequests(silent = false) {
  showLoader("Loading edit requests...");
  try {
    const data = await apiGET({
      action: "adminGetEditRequests",
      adminId: admin.adminId, adminPass: admin.adminPass
    });
    const tbody = document.getElementById("editReqTable");
    if (!tbody) return;
    if (!data.success) {
      tbody.innerHTML = `<tr><td colspan="8" class="emptyTd">${escapeHTML(data.message || "Failed")}</td></tr>`;
      return;
    }
    const list = Array.isArray(data.requests) ? data.requests : [];
    if (!list.length) {
      tbody.innerHTML = `<tr><td colspan="8" class="emptyTd">No requests</td></tr>`;
      return;
    }
    tbody.innerHTML = list.map(r => `
      <tr>
        <td>${escapeHTML(r.SubmissionID)}</td>
        <td>${escapeHTML(r.InternID)}</td>
        <td>${escapeHTML(r.TaskID || r.AssignedTaskID)}</td>
        <td><a href="${escapeHTML(r.CurrentLink || "#")}" target="_blank" class="btn smallBtn">View</a></td>
        <td><a href="${escapeHTML(r.NewLink || "#")}" target="_blank" class="btn smallBtn">View</a></td>
        <td>${escapeHTML(r.RequestedAt || "-")}</td>
        <td><span class="statusPill ${r.Status === 'approved' ? 'approved' : r.Status === 'rejected' ? 'rejected' : 'pending'}">${escapeHTML(r.Status || "pending")}</span></td>
        <td>
          <button class="btn success" onclick="approveEditRequest('${escapeHTML(r.SubmissionID)}', true)">✅ Approve</button>
          <button class="btn danger" onclick="approveEditRequest('${escapeHTML(r.SubmissionID)}', false)">❌ Reject</button>
        </td>
      </tr>
    `).join("");
  } catch (e) { toast("Error: " + e.message, "error"); }
  finally { hideLoader(); }
}

async function approveEditRequest(subId, approve) {
  showLoader(approve ? "Approving..." : "Rejecting...");
  try {
    const data = await apiPOST({
      action: "adminApproveEditRequest",
      adminId: admin.adminId, adminPass: admin.adminPass,
      submissionId: subId, approve
    });
    if (data.success) { toast(approve ? "Approved ✅" : "Rejected", "success"); loadEditRequests(); }
    else toast(data.message || "Failed", "error");
  } catch (e) { toast("Error: " + e.message, "error"); }
  finally { hideLoader(); }
}

// ============ ANALYTICS ============
async function loadAnalytics(silent = false) {
  showLoader("Loading analytics...");
  try {
    const data = await apiGET({
      action: "adminGetAnalytics",
      adminId: admin.adminId, adminPass: admin.adminPass
    });
    if (!data.success) { toast(data.message || "Failed", "error"); return; }

    document.getElementById("kTotal").textContent = data.total ?? 0;
    document.getElementById("kActive").textContent = data.active ?? 0;
    document.getElementById("kPending").textContent = data.pending ?? 0;
    document.getElementById("kApproved").textContent = data.approved ?? 0;
    document.getElementById("kPercent").textContent = (data.approvalPercent ?? 0) + "%";
    document.getElementById("kAvg").textContent = data.avgGrade ?? 0;
    document.getElementById("kDay").textContent = data.mostActiveDay ?? "-";

    const box = document.getElementById("batchPerformanceBox");
    if (box) {
      const batches = Array.isArray(data.batchPerformance) ? data.batchPerformance : [];
      box.innerHTML = batches.map(b => `
        <div class="colItem">
          <div class="colPercent">${b.percent ?? 0}%</div>
          <div class="colBarWrap"><div class="colBar" style="height:${Math.min(b.percent ?? 0, 100)}%"></div></div>
          <div class="colLabel">${escapeHTML(b.batchName)}</div>
        </div>
      `).join("");
    }

    const topBox = document.getElementById("topInternsBox");
    if (topBox) {
      const top = Array.isArray(data.topInterns) ? data.topInterns : [];
      topBox.innerHTML = top.map((i, idx) => `
        <div class="topInternCard">
          <div class="topInternLeft">
            <span class="rankBadge">${idx === 0 ? "🥇" : idx === 1 ? "🥈" : idx === 2 ? "🥉" : "#" + (idx + 1)}</span>
            <span class="topInternName">${escapeHTML(i.Name)}</span>
          </div>
          <span class="topInternScore">${escapeHTML(i.AvgGrade)}</span>
        </div>
      `).join("");
    }
  } catch (e) { toast("Error: " + e.message, "error"); }
  finally { hideLoader(); }
}

function openAnalysis(batchId) {
  showLoader("Loading analysis...");
  apiGET({ action: "adminGetBatchAnalysis", adminId: admin.adminId, adminPass: admin.adminPass, batchId })
    .then(data => {
      const tbody = document.getElementById("analysisTable");
      if (!tbody) return;
      if (!data.success) { tbody.innerHTML = `<tr><td colspan="4" class="emptyTd">${escapeHTML(data.message || "Failed")}</td></tr>`; return; }
      const list = Array.isArray(data.analysis) ? data.analysis : [];
      tbody.innerHTML = list.map((i, idx) => `
        <tr><td>${idx + 1}</td><td>${escapeHTML(i.Name)}</td><td>${escapeHTML(i.AvgGrade)}</td><td>${escapeHTML(i.Approved)}</td></tr>
      `).join("");
      document.getElementById("analysisModal").classList.add("show");
    })
    .catch(e => toast("Error: " + e.message, "error"))
    .finally(() => hideLoader());
}
function closeAnalysis() { document.getElementById("analysisModal").classList.remove("show"); }

// ============ ACTIVE INTERNS (Send Docs) ============
let __activeInterns = [];
async function loadActiveInterns(silent = false) {
  showLoader("Loading active interns...");
  try {
    const data = await apiGET({
      action: "adminGetActiveInterns",
      adminId: admin.adminId, adminPass: admin.adminPass
    });
    const tbody = document.getElementById("activeInternsTable");
    if (!tbody) return;
    if (!data.success) {
      tbody.innerHTML = `<tr><td colspan="6" class="emptyTd">${escapeHTML(data.message || "Failed")}</td></tr>`;
      return;
    }
    __activeInterns = Array.isArray(data.interns) ? data.interns : [];
    renderActiveInterns();
  } catch (e) { toast("Error: " + e.message, "error"); }
  finally { hideLoader(); }
}

function renderActiveInterns() {
  const tbody = document.getElementById("activeInternsTable");
  if (!tbody) return;
  const q = (document.getElementById("docSearchInput")?.value || "").toLowerCase().trim();
  const list = __activeInterns.filter(i => {
    if (!q) return true;
    return (i.Name || "").toLowerCase().includes(q) ||
      (i.InternID || "").toLowerCase().includes(q) ||
      (i.Email || "").toLowerCase().includes(q);
  });
  if (!list.length) { tbody.innerHTML = `<tr><td colspan="6" class="emptyTd">No interns found</td></tr>`; return; }
  tbody.innerHTML = list.map((i, idx) => `
    <tr>
      <td>${idx + 1}</td>
      <td>${escapeHTML(i.Name)}<br><span class="subTh">${escapeHTML(i.InternID)}</span></td>
      <td>${escapeHTML(i.Email)}</td>
      <td>${escapeHTML(i.BatchName || i.BatchID)}<br><span class="subTh">${escapeHTML(i.BatchID || "")}</span></td>
      <td>${escapeHTML(i.Duration)}<br><span class="subTh">${escapeHTML(i.Duration)}</span></td>
      <td style="text-align:center;"><button class="btn primary" onclick="openSendDocModal('${escapeHTML(i.InternID)}')">📄 Create</button></td>
    </tr>
  `).join("");
}
function filterDocInterns() { renderActiveInterns(); }

// ============ REMOVED INTERNS ============
let __removedInterns = [];
async function loadRemovedInterns(silent = false) {
  showLoader("Loading removed interns...");
  try {
    const data = await apiGET({
      action: "adminGetRemovedInterns",
      adminId: admin.adminId, adminPass: admin.adminPass
    });
    const tbody = document.getElementById("removedTableBody");
    if (!tbody) return;
    if (!data.success) {
      tbody.innerHTML = `<tr><td colspan="9" class="emptyTd">${escapeHTML(data.message || "Failed")}</td></tr>`;
      return;
    }
    __removedInterns = Array.isArray(data.interns) ? data.interns : [];
    renderRemovedInterns();
  } catch (e) { toast("Error: " + e.message, "error"); }
  finally { hideLoader(); }
}

function renderRemovedInterns() {
  const tbody = document.getElementById("removedTableBody");
  if (!tbody) return;
  const q = (document.getElementById("removedSearch")?.value || "").toLowerCase().trim();
  const batchFilter = document.getElementById("removedBatchFilter")?.value || "";

  const filtered = __removedInterns.filter(i => {
    if (batchFilter && i.BatchID !== batchFilter) return false;
    if (!q) return true;
    return (i.Name || "").toLowerCase().includes(q) ||
      (i.InternID || "").toLowerCase().includes(q) ||
      (i.Email || "").toLowerCase().includes(q);
  });

  const total = __removedInterns.length;
  const thisMonth = __removedInterns.filter(i => {
    if (!i.RemovedAt) return false;
    const d = new Date(i.RemovedAt), now = new Date();
    return d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear();
  }).length;
  const voluntary = __removedInterns.filter(i => i.Reason === "voluntary").length;
  const terminated = total - voluntary;

  const st = document.getElementById("removedStatTotal"); if (st) st.textContent = total;
  const sm = document.getElementById("removedStatMonth"); if (sm) sm.textContent = thisMonth;
  const sv = document.getElementById("removedStatVoluntary"); if (sv) sv.textContent = voluntary;
  const stm = document.getElementById("removedStatTerminated"); if (stm) stm.textContent = terminated;

  if (!filtered.length) {
    tbody.innerHTML = `<tr><td colspan="9" class="emptyTd">No removed interns</td></tr>`;
    return;
  }
  tbody.innerHTML = filtered.map(i => `
    <tr>
      <td>${escapeHTML(i.InternID)}</td>
      <td>${escapeHTML(i.Name)}</td>
      <td>${escapeHTML(i.Email)}</td>
      <td>${escapeHTML(i.Phone || "-")}</td>
      <td>${escapeHTML(i.BatchName || i.BatchID)}</td>
      <td>${escapeHTML(i.Duration)}</td>
      <td>${escapeHTML(i.Reason || "-")}</td>
      <td>${escapeHTML(i.JoiningDate || "-")}</td>
      <td>${escapeHTML(i.RemovedAt || "-")}</td>
      <td><button class="btn success" onclick="openUndoRemoveModal('${escapeHTML(i.InternID)}')">↩️ Undo</button></td>
    </tr>
  `).join("");
}
function filterRemovedInterns() { renderRemovedInterns(); }

// ============ COMPLETED INTERNS ============
let __completedInterns = [];
async function loadCompletedInterns(silent = false) {
  showLoader("Loading completed interns...");
  try {
    const data = await apiGET({
      action: "adminGetCompletedInterns",
      adminId: admin.adminId, adminPass: admin.adminPass
    });
    const tbody = document.getElementById("completedTableBody");
    if (!tbody) return;
    if (!data.success) {
      tbody.innerHTML = `<tr><td colspan="10" class="emptyTd">${escapeHTML(data.message || "Failed")}</td></tr>`;
      return;
    }
    __completedInterns = Array.isArray(data.interns) ? data.interns : [];
    renderCompletedInterns();
  } catch (e) { toast("Error: " + e.message, "error"); }
  finally { hideLoader(); }
}

function renderCompletedInterns() {
  const tbody = document.getElementById("completedTableBody");
  if (!tbody) return;
  const q = (document.getElementById("completedSearch")?.value || "").toLowerCase().trim();
  const batchFilter = document.getElementById("completedBatchFilter")?.value || "";

  const filtered = __completedInterns.filter(i => {
    if (batchFilter && i.BatchID !== batchFilter) return false;
    if (!q) return true;
    return (i.Name || "").toLowerCase().includes(q) ||
      (i.InternID || "").toLowerCase().includes(q) ||
      (i.Email || "").toLowerCase().includes(q);
  });

  const total = __completedInterns.length;
  const thisMonth = __completedInterns.filter(i => {
    if (!i.EndDate) return false;
    const d = new Date(i.EndDate), now = new Date();
    return d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear();
  }).length;
  const sixM = __completedInterns.filter(i => (i.Duration || "").includes("6")).length;
  const nineM = __completedInterns.filter(i => (i.Duration || "").includes("9")).length;

  const st = document.getElementById("completedStatTotal"); if (st) st.textContent = total;
  const sm = document.getElementById("completedStatMonth"); if (sm) sm.textContent = thisMonth;
  const s6 = document.getElementById("completedStat6M"); if (s6) s6.textContent = sixM;
  const s9 = document.getElementById("completedStat9M"); if (s9) s9.textContent = nineM;

  if (!filtered.length) {
    tbody.innerHTML = `<tr><td colspan="10" class="emptyTd">No completed interns</td></tr>`;
    return;
  }
  tbody.innerHTML = filtered.map(i => `
    <tr>
      <td>${escapeHTML(i.InternID)}</td>
      <td>${escapeHTML(i.Name)}</td>
      <td>${escapeHTML(i.Email)}</td>
      <td>${escapeHTML(i.Phone || "-")}</td>
      <td>${escapeHTML(i.BatchName || i.BatchID)}</td>
      <td>${escapeHTML(i.Duration)}</td>
      <td>${escapeHTML(i.JoiningDate || "-")}</td>
      <td>${escapeHTML(i.EndDate || "-")}</td>
      <td>${escapeHTML(i.Projects ?? 0)}</td>
      <td><button class="btn primary" onclick="openCompletedDetail('${escapeHTML(i.InternID)}')">👁️ View</button></td>
    </tr>
  `).join("");
}
function filterCompletedInterns() { renderCompletedInterns(); }

function openCompletedDetail(internId) {
  currentCompletedInternId = internId;
  const i = __completedInterns.find(x => x.InternID === internId);
  if (!i) return toast("Intern not found", "error");

  document.getElementById("cdAvatar").textContent = (i.Name || "?").charAt(0).toUpperCase();
  document.getElementById("cdName").textContent = i.Name || "—";
  document.getElementById("cdEmail").textContent = i.Email || "—";
  document.getElementById("cdInternId").textContent = i.InternID || "—";
  document.getElementById("cdPhone").textContent = i.Phone || "—";
  document.getElementById("cdBatch").textContent = i.BatchName || i.BatchID || "—";
  document.getElementById("cdDuration").textContent = i.Duration || "—";
  document.getElementById("cdJoiningDate").textContent = i.JoiningDate || "—";
  document.getElementById("cdEndDate").textContent = i.EndDate || "—";

  const projectsBox = document.getElementById("cdProjectsList");
  const projects = Array.isArray(i.Projects) ? i.Projects : [];
  projectsBox.innerHTML = projects.length
    ? projects.map(p => `<div class="mutedText">📁 ${escapeHTML(p)}</div>`).join("")
    : `<div class="mutedText">No projects recorded</div>`;

  const docsBox = document.getElementById("cdDocStatus");
  const docs = normalizeDocLinks(i);
  docsBox.innerHTML = docs.length
    ? docs.map(d => `<a href="${escapeHTML(d.url)}" target="_blank" class="btn smallBtn">${escapeHTML(d.label)}</a>`).join("")
    : `<div class="mutedText">No documents sent</div>`;

  document.getElementById("completedDetailModal").classList.add("show");
}
function closeCompletedDetail() {
  document.getElementById("completedDetailModal").classList.remove("show");
  currentCompletedInternId = null;
}

// ============ ENROLLED STUDENTS ============
async function loadEnrolledStudents() {
  showLoader("Loading enrolled...");
  try {
    const data = await apiGET({
      action: "adminGetEnrolledStudents",
      adminId: admin.adminId, adminPass: admin.adminPass
    });
    const tbody = document.getElementById("enrolledTable");
    if (!tbody) return;
    if (!data.success) {
      tbody.innerHTML = `<tr><td colspan="7" class="emptyTd">${escapeHTML(data.message || "Failed")}</td></tr>`;
      return;
    }
    const list = Array.isArray(data.enrolled) ? data.enrolled : [];
    const total = list.length;
    const pending = list.filter(e => String(e.Status || "").toLowerCase() === "pending").length;
    const approved = list.filter(e => String(e.Status || "").toLowerCase() === "approved" || String(e.Status || "").toLowerCase() === "accepted").length;
    const rejected = list.filter(e => String(e.Status || "").toLowerCase() === "rejected" || String(e.Status || "").toLowerCase() === "declined").length;

    document.getElementById("tagTotal").textContent = `${total} Total`;
    document.getElementById("tagPending").textContent = `${pending} Pending`;
    document.getElementById("tagApproved").textContent = `${approved} Approved`;
    document.getElementById("tagRejected").textContent = `${rejected} Rejected`;

    if (!list.length) {
      tbody.innerHTML = `<tr><td colspan="7" class="emptyTd">No enrolled students</td></tr>`;
      return;
    }
    tbody.innerHTML = list.map((e, idx) => {
      const st = String(e.Status || "pending").toLowerCase();
      const cls = (st === "approved" || st === "accepted") ? "approved" : (st === "rejected" || st === "declined") ? "rejected" : "pending";
      const id = e.EnrolledID || e.ID || e.Email || "";
      return `
        <tr>
          <td>${idx + 1}</td>
          <td>${escapeHTML(e.Name || e.FullName || "-")}</td>
          <td>${escapeHTML(e.Email || "-")}</td>
          <td>${escapeHTML(e.Phone || "-")}</td>
          <td>${escapeHTML(e.AppliedDate || e.CreatedAt || "-")}</td>
          <td><span class="statusPill ${cls}">${escapeHTML(e.Status || "pending")}</span></td>
          <td><button class="btn primary" onclick="openEnrolledReview('${escapeHTML(id)}')">Review</button></td>
        </tr>
      `;
    }).join("");
  } catch (e) { toast("Error: " + e.message, "error"); }
  finally { hideLoader(); }
}

// ============ ENROLLED REVIEW MODAL ============
function openEnrolledReview(enrolledId) {
  CURRENT_ENROLLED_ID = enrolledId;
  showLoader("Loading application...");
  apiGET({ action: "adminGetEnrolledStudent", adminId: admin.adminId, adminPass: admin.adminPass, enrolledId })
    .then(data => {
      if (!data.success) return toast(data.message || "Failed", "error");
      const e = data.student;
      currentReviewEnrolled = e;

      document.getElementById("reviewAvatar").textContent = (e.Name || "?").charAt(0).toUpperCase();
      document.getElementById("reviewName").textContent = e.Name || "-";
      document.getElementById("reviewEmail").textContent = e.Email || "-";
      document.getElementById("reviewPhone").textContent = e.Phone || "-";
      document.getElementById("reviewDate").textContent = e.JoiningDate || "-";
      document.getElementById("reviewCourse").textContent = e.Duration || "-";
      document.getElementById("reviewCurrentStatus").innerHTML =
        `<span class="statusPill pending">${escapeHTML(e.Status || "pending")}</span>`;

      const noteBox = document.getElementById("reviewNote");
      const cvLink = document.getElementById("reviewCVLink");
      const letterLink = document.getElementById("reviewLetterLink");
      noteBox.innerHTML = "";
      cvLink.style.display = "none";
      letterLink.style.display = "none";
      if (e.CVLink) { cvLink.href = e.CVLink; cvLink.style.display = "inline-block"; }
      if (e.LetterLink) { letterLink.href = e.LetterLink; letterLink.style.display = "inline-block"; }
      if (!e.CVLink && !e.LetterLink) noteBox.innerHTML = `<span class="mutedText">No documents</span>`;

      const batchSel = document.getElementById("reviewBatchSelect");
      const fb = document.getElementById("filterBatch");
      if (batchSel && fb) batchSel.innerHTML = fb.innerHTML;

      document.getElementById("reviewDefaultActions").style.display = "block";
      document.getElementById("acceptPanel").style.display = "none";
      document.getElementById("rejectPanel").style.display = "none";
      document.getElementById("reviewMsg").textContent = "";

      document.getElementById("enrolledReviewModal").classList.add("show");
    })
    .catch(e => toast("Error: " + e.message, "error"))
    .finally(() => hideLoader());
}

function closeEnrolledReview() {
  document.getElementById("enrolledReviewModal").classList.remove("show");
  CURRENT_ENROLLED_ID = null;
  currentReviewEnrolled = null;
}

function switchReviewAction(action) {
  document.getElementById("reviewDefaultActions").style.display = "none";
  document.getElementById("acceptPanel").style.display = action === "accept" ? "block" : "none";
  document.getElementById("rejectPanel").style.display = action === "reject" ? "block" : "none";
}

async function confirmAccept() {
  const batchId = document.getElementById("reviewBatchSelect").value;
  const duration = document.getElementById("reviewDurationSelect").value;
  if (!batchId) return toast("Select batch", "error");
  showLoader("Creating intern...");
  try {
    const data = await apiPOST({
      action: "adminAcceptEnrollment",
      adminId: admin.adminId, adminPass: admin.adminPass,
      enrolledId: CURRENT_ENROLLED_ID, batchId, duration
    });
    if (data.success) {
      toast("Accepted ✅", "success");
      closeEnrolledReview();
      loadEnrolledStudents();
    } else toast(data.message || "Failed", "error");
  } catch (e) { toast("Error: " + e.message, "error"); }
  finally { hideLoader(); }
}

async function confirmReject() {
  const reason = document.getElementById("rejectReasonInput").value.trim();
  if (!reason) return toast("Reason required", "error");
  showLoader("Rejecting...");
  try {
    const data = await apiPOST({
      action: "adminRejectEnrollment",
      adminId: admin.adminId, adminPass: admin.adminPass,
      enrolledId: CURRENT_ENROLLED_ID, reason
    });
    if (data.success) {
      toast("Rejected", "success");
      closeEnrolledReview();
      loadEnrolledStudents();
    } else toast(data.message || "Failed", "error");
  } catch (e) { toast("Error: " + e.message, "error"); }
  finally { hideLoader(); }
}

function toggleInlineDateEdit() {
  const ed = document.getElementById("inlineDateEditor");
  const inp = document.getElementById("inlineDateInput");
  if (!ed) return;
  const showing = ed.style.display !== "none";
  if (showing) ed.style.display = "none";
  else {
    ed.style.display = "block";
    if (inp && currentReviewEnrolled?.JoiningDate) {
      try { inp.value = new Date(currentReviewEnrolled.JoiningDate).toISOString().slice(0, 10); } catch {}
    }
  }
}

async function saveInlineDate() {
  const val = document.getElementById("inlineDateInput").value;
  const msg = document.getElementById("inlineDateMsg");
  if (!val) { if (msg) msg.textContent = "Select a date"; return; }
  showLoader("Saving...");
  try {
    const data = await apiPOST({
      action: "adminUpdateEnrolledDate",
      adminId: admin.adminId, adminPass: admin.adminPass,
      enrolledId: CURRENT_ENROLLED_ID, joiningDate: val
    });
    if (data.success) {
      if (msg) msg.textContent = "✅ Saved";
      document.getElementById("reviewDate").textContent = val;
      toggleInlineDateEdit();
      toast("Updated ✅", "success");
    } else { if (msg) msg.textContent = data.message || "Failed"; }
  } catch (e) { if (msg) msg.textContent = "Error: " + e.message; }
  finally { hideLoader(); }
}

// ============ INTERN OVERVIEW MODAL ============
function openInternModal(internId) {
  currentInternRequestId = Date.now();
  showLoader("Loading...");
  apiGET({ action: "adminGetInternDetails", adminId: admin.adminId, adminPass: admin.adminPass, internId })
    .then(data => {
      if (!data.success) return toast(data.message || "Failed", "error");
      const i = data.intern;
      document.getElementById("modalMeta").textContent = `${i.Name} · ${i.InternID} · ${i.BatchName || i.BatchID}`;
      document.getElementById("mStreak").textContent = i.Streak ?? 0;
      document.getElementById("mTotalSub").textContent = i.TotalSub ?? 0;
      document.getElementById("mPending").textContent = i.Pending ?? 0;
      document.getElementById("mApproved").textContent = i.Approved ?? 0;
      const hist = Array.isArray(i.History) ? i.History : [];
      document.getElementById("modalHistory").innerHTML = hist.length ? hist.map(h => `
        <tr>
          <td>${escapeHTML(h.Date || "-")}</td>
          <td>${escapeHTML(h.Task || "-")}</td>
          <td>${escapeHTML(h.Status || "-")}</td>
          <td>${escapeHTML(h.Grade || "-")}</td>
          <td>${h.Link ? `<a href="${escapeHTML(h.Link)}" target="_blank" class="btn smallBtn">Open</a>` : "-"}</td>
        </tr>
      `).join("") : `<tr><td colspan="5" class="emptyTd">No history</td></tr>`;
      document.getElementById("internModal").classList.add("show");
    })
    .catch(e => toast("Error: " + e.message, "error"))
    .finally(() => hideLoader());
}
function closeInternModal() { document.getElementById("internModal").classList.remove("show"); }

// ============ WARN MODAL ============
function openWarnModal(internId) {
  currentWarnInternId = internId;
  warnLevel = 1;
  document.getElementById("warnInternMeta").textContent = `Intern: ${internId}`;
  document.getElementById("warnReason").value = "absent";
  setWarnLevel(1);
  document.getElementById("warnMsg").textContent = "";
  document.getElementById("warnModal").classList.add("show");
}
function closeWarnModal() {
  document.getElementById("warnModal").classList.remove("show");
  currentWarnInternId = null;
}
function setWarnLevel(level) {
  warnLevel = level;
  document.querySelectorAll(".warnLvlBtn").forEach((b, i) => b.classList.toggle("active", i === level - 1));
  updateWarnPreview();
}
function updateWarnPreview() {
  const reason = document.getElementById("warnReason").value;
  const reasonText = {
    absent: "Not Coming (Absent / No Show)",
    late_submit: "Late Task Submission",
    incomplete: "Project / Task Not Completed"
  }[reason] || reason;
  const levelText = {
    1: "First Notice — This is an official warning. Please take this seriously.",
    2: "Second Notice — Continued non-compliance. Immediate improvement required.",
    3: "Final Notice — This is your last warning. Further action will be taken."
  }[warnLevel];
  document.getElementById("warnPreviewBox").innerHTML =
    `<b>Subject:</b> Warning ${warnLevel} — ${reasonText}<br><b>Body:</b> ${levelText}`;
}
async function sendWarnEmail() {
  const reason = document.getElementById("warnReason").value;
  const msg = document.getElementById("warnMsg");
  if (!currentWarnInternId) return;
  showLoader("Sending warning...");
  try {
    const data = await apiPOST({
      action: "adminSendWarning",
      adminId: admin.adminId, adminPass: admin.adminPass,
      internId: currentWarnInternId, reason, level: warnLevel
    });
    if (data.success) {
      msg.textContent = "✅ Warning sent";
      msg.className = "formMsg success";
      toast("Warning sent ✅", "success");
      setTimeout(closeWarnModal, 1200);
    } else { msg.textContent = data.message || "Failed"; msg.className = "formMsg error"; }
  } catch (e) { msg.textContent = "Error: " + e.message; msg.className = "formMsg error"; }
  finally { hideLoader(); }
}

// ============ REMOVE MODAL ============
function openRemoveModal(internId) {
  currentRemoveInternId = internId;
  document.getElementById("removeInternMeta").textContent = `Intern: ${internId}`;
  document.getElementById("removeConfirmId").value = "";
  document.getElementById("removeMsg").textContent = "";
  document.getElementById("removeModal").classList.add("show");
}
function closeRemoveModal() {
  document.getElementById("removeModal").classList.remove("show");
  currentRemoveInternId = null;
}
async function confirmRemoveIntern() {
  const typed = document.getElementById("removeConfirmId").value.trim();
  const reason = document.getElementById("removeReason").value;
  const msg = document.getElementById("removeMsg");
  if (typed !== currentRemoveInternId) {
    msg.textContent = "Intern ID mismatch. Please type exactly: " + currentRemoveInternId;
    msg.className = "formMsg error";
    return;
  }
  showLoader("Removing intern...");
  try {
    const data = await apiPOST({
      action: "adminRemoveIntern",
      adminId: admin.adminId, adminPass: admin.adminPass,
      internId: currentRemoveInternId, reason
    });
    if (data.success) {
      toast("Intern removed", "success");
      closeRemoveModal();
      loadInterns();
    } else { msg.textContent = data.message || "Failed"; msg.className = "formMsg error"; }
  } catch (e) { msg.textContent = "Error: " + e.message; msg.className = "formMsg error"; }
  finally { hideLoader(); }
}

// ============ CHANGE DATE MODAL ============
function openChangeDateModal(internId, currentDate) {
  currentChangeDateInternId = internId;
  document.getElementById("changeDateMeta").textContent = `Intern: ${internId}`;
  document.getElementById("changeDateCurrent").textContent = currentDate || "—";
  document.getElementById("changeDateInput").value = "";
  document.getElementById("changeDateMsg").textContent = "";
  document.getElementById("changeDateModal").classList.add("show");
}
function closeChangeDateModal() {
  document.getElementById("changeDateModal").classList.remove("show");
  currentChangeDateInternId = null;
}
async function confirmChangeDate() {
  const val = document.getElementById("changeDateInput").value;
  const msg = document.getElementById("changeDateMsg");
  if (!val) { msg.textContent = "Select a date"; msg.className = "formMsg error"; return; }
  showLoader("Updating...");
  try {
    const data = await apiPOST({
      action: "adminChangeJoiningDate",
      adminId: admin.adminId, adminPass: admin.adminPass,
      internId: currentChangeDateInternId, joiningDate: val
    });
    if (data.success) {
      toast("Date updated ✅", "success");
      closeChangeDateModal();
      loadInterns();
    } else { msg.textContent = data.message || "Failed"; msg.className = "formMsg error"; }
  } catch (e) { msg.textContent = "Error: " + e.message; msg.className = "formMsg error"; }
  finally { hideLoader(); }
}

// ============ UNDO REMOVE ============
function openUndoRemoveModal(internId) {
  currentUndoInternId = internId;
  const i = __removedInterns.find(x => x.InternID === internId);
  if (!i) return toast("Intern not found", "error");

  document.getElementById("undoAvatar").textContent = (i.Name || "?").charAt(0).toUpperCase();
  document.getElementById("undoName").textContent = i.Name || "—";
  document.getElementById("undoEmail").textContent = i.Email || "—";
  document.getElementById("undoInternId").textContent = i.InternID || "—";
  document.getElementById("undoBatch").textContent = i.BatchName || i.BatchID || "—";
  document.getElementById("undoDuration").textContent = i.Duration || "—";
  document.getElementById("undoReason").textContent = i.Reason || "—";

  const batchSel = document.getElementById("undoBatchSelect");
  const fb = document.getElementById("filterBatch");
  if (batchSel && fb) { batchSel.innerHTML = fb.innerHTML; batchSel.value = i.BatchID || ""; }
  document.getElementById("undoMsg").textContent = "";
  document.getElementById("undoRemoveModal").classList.add("show");
}
function closeUndoRemoveModal() {
  document.getElementById("undoRemoveModal").classList.remove("show");
  currentUndoInternId = null;
}
async function confirmUndoRemove() {
  const batchId = document.getElementById("undoBatchSelect").value;
  const msg = document.getElementById("undoMsg");
  if (!batchId) { msg.textContent = "Select a batch"; msg.className = "formMsg error"; return; }
  showLoader("Restoring...");
  try {
    const data = await apiPOST({
      action: "adminUndoRemoveIntern",
      adminId: admin.adminId, adminPass: admin.adminPass,
      internId: currentUndoInternId, batchId
    });
    if (data.success) {
      toast("Restored ✅", "success");
      closeUndoRemoveModal();
      loadRemovedInterns();
      loadInterns();
    } else { msg.textContent = data.message || "Failed"; msg.className = "formMsg error"; }
  } catch (e) { msg.textContent = "Error: " + e.message; msg.className = "formMsg error"; }
  finally { hideLoader(); }
}

// ============ CHAT ============
function openChat(internId) {
  currentChatInternId = internId;
  document.getElementById("chatMeta").textContent = `Intern: ${internId}`;
  document.getElementById("chatModal").classList.add("show");
  loadChat();
}
function closeChat() {
  document.getElementById("chatModal").classList.remove("show");
  currentChatInternId = null;
}
async function loadChat() {
  showLoader("Loading chat...");
  try {
    const data = await apiGET({
      action: "adminGetChat",
      adminId: admin.adminId, adminPass: admin.adminPass,
      internId: currentChatInternId
    });
    const tbody = document.getElementById("chatTable");
    if (!tbody) return;
    if (!data.success) {
      tbody.innerHTML = `<tr><td colspan="3" class="emptyTd">${escapeHTML(data.message || "Failed")}</td></tr>`;
      return;
    }
    const list = Array.isArray(data.messages) ? data.messages : [];
    tbody.innerHTML = list.length ? list.map(m => `
      <tr><td>${escapeHTML(m.Sender)}</td><td>${escapeHTML(m.Message)}</td><td>${escapeHTML(m.Time)}</td></tr>
    `).join("") : `<tr><td colspan="3" class="emptyTd">No messages</td></tr>`;
  } catch (e) { toast("Error: " + e.message, "error"); }
  finally { hideLoader(); }
}
async function adminSendMsg() {
  const msgEl = document.getElementById("chatMsg");
  const msg = msgEl.value.trim();
  if (!msg) return;
  showLoader("Sending...");
  try {
    const data = await apiPOST({
      action: "adminSendChat",
      adminId: admin.adminId, adminPass: admin.adminPass,
      internId: currentChatInternId, message: msg
    });
    if (data.success) { msgEl.value = ""; loadChat(); }
    else toast(data.message || "Failed", "error");
  } catch (e) { toast("Error: " + e.message, "error"); }
  finally { hideLoader(); }
}
async function adminClearChat() {
  if (!confirm("Clear all messages?")) return;
  showLoader("Clearing...");
  try {
    const data = await apiPOST({
      action: "adminClearChat",
      adminId: admin.adminId, adminPass: admin.adminPass,
      internId: currentChatInternId
    });
    if (data.success) { toast("Cleared", "success"); loadChat(); }
    else toast(data.message || "Failed", "error");
  } catch (e) { toast("Error: " + e.message, "error"); }
  finally { hideLoader(); }
}

// ============ SEND DOCUMENTS WIZARD ============
let selectedDocKeys = [];
let generatedDocs = [];

function openSendDocModal(internId) {
  const i = __activeInterns.find(x => x.InternID === internId);
  if (!i) return toast("Intern not found", "error");

  CURRENT_DOC_INTERN = i;
  selectedDocKeys = [];
  generatedDocs = [];

  document.getElementById("docInternAvatar").textContent = (i.Name || "?").charAt(0).toUpperCase();
  document.getElementById("docInternName").textContent = i.Name || "-";
  document.getElementById("docInternEmail").textContent = i.Email || "-";
  document.getElementById("docInternBatch").textContent = `${i.BatchName || i.BatchID} · ${i.Duration}`;
  document.getElementById("docModalMeta").textContent = "Select documents to send";

  document.querySelectorAll(".docOptRow").forEach(r => {
    r.classList.remove("selected", "sent");
    const chk = r.querySelector("input[type=checkbox]");
    if (chk) chk.checked = false;
    const badge = r.querySelector(".sentBadgeWrap");
    if (badge) badge.style.display = "none";
  });

  const sentKeys = new Set((i.SentDocs || []).map(s => s.key || s));
  document.querySelectorAll(".docOptRow").forEach(r => {
    const key = r.dataset.key;
    if (sentKeys.has(key)) {
      r.classList.add("sent");
      const badge = r.querySelector(".sentBadgeWrap");
      if (badge) badge.style.display = "block";
      const date = r.querySelector(".sentDate");
      const info = (i.SentDocs || []).find(s => s.key === key);
      if (date && info?.date) date.textContent = info.date;
    }
  });

  document.getElementById("docSelectedSummary").style.display = "none";
  document.getElementById("docStep1Msg").textContent = "";
  showDocStep("step1");
  document.getElementById("sendDocModal").classList.add("show");
}

function closeSendDocModal() {
  document.getElementById("sendDocModal").classList.remove("show");
  CURRENT_DOC_INTERN = null;
}

function showDocStep(step) {
  ["docStep1", "docStepVerify", "docStepVerifyLoi", "docStepVerifyJoining",
   "docStepVerifyCertificate", "docStepVerifyBestPerformer", "docStepVerifyCompletion",
   "docStep2", "docStep3"].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.style.display = "none";
  });
  const map = {
    step1: "docStep1",
    verify: "docStepVerify",
    verifyLoi: "docStepVerifyLoi",
    verifyJoining: "docStepVerifyJoining",
    verifyCert: "docStepVerifyCertificate",
    verifyBp: "docStepVerifyBestPerformer",
    verifyCompletion: "docStepVerifyCompletion",
    step2: "docStep2",
    step3: "docStep3"
  };
  const target = document.getElementById(map[step]);
  if (target) target.style.display = "block";

  const pills = ["stepPill1", "stepPillVerify", "stepPill2", "stepPill3"];
  pills.forEach(id => {
    const p = document.getElementById(id);
    if (p) p.classList.remove("active", "done");
  });
  const order = { step1: 0, verify: 1, verifyLoi: 1, verifyJoining: 1, verifyCert: 1, verifyBp: 1, verifyCompletion: 1, step2: 2, step3: 3 };
  const activeIdx = order[step] ?? 0;
  pills.forEach((id, idx) => {
    const p = document.getElementById(id);
    if (!p) return;
    if (idx < activeIdx) p.classList.add("done");
    else if (idx === activeIdx) p.classList.add("active");
  });
}

function toggleDocOpt(el) {
  if (el.classList.contains("sent")) return;
  const chk = el.querySelector("input[type=checkbox]");
  if (!chk) return;
  chk.checked = !chk.checked;
  el.classList.toggle("selected", chk.checked);

  selectedDocKeys = [];
  document.querySelectorAll(".docOptRow").forEach(r => {
    const c = r.querySelector("input[type=checkbox]");
    if (c && c.checked && !r.classList.contains("sent")) selectedDocKeys.push(r.dataset.key);
  });

  const summary = document.getElementById("docSelectedSummary");
  const list = document.getElementById("docSelectedList");
  if (selectedDocKeys.length) {
    summary.style.display = "block";
    const labels = {
      loi: "LOI", offerLetter: "Offer Letter", joiningLetter: "Joining Letter",
      completion: "Completion Letter", certificate: "Certificate", bestPerformer: "Best Performer"
    };
    list.textContent = selectedDocKeys.map(k => labels[k] || k).join(", ");
  } else summary.style.display = "none";
}

function docGoToStep2() {
  const msg = document.getElementById("docStep1Msg");
  if (!selectedDocKeys.length) { msg.textContent = "Select at least one document"; return; }
  msg.textContent = "";
  const first = selectedDocKeys[0];
  if (first === "offerLetter") { showDocStep("verify"); initVerifyOffer(); }
  else if (first === "loi") { showDocStep("verifyLoi"); initVerifyLoi(); }
  else if (first === "joiningLetter") { showDocStep("verifyJoining"); initVerifyJoining(); }
  else if (first === "certificate") { showDocStep("verifyCert"); initVerifyCert(); }
  else if (first === "bestPerformer") { showDocStep("verifyBp"); initVerifyBp(); }
  else if (first === "completion") { showDocStep("verifyCompletion"); initVerifyCompletion(); }
}
function docGoToStep1() { showDocStep("step1"); }
function docGoToStep3() {
  const summary = document.getElementById("docStep3Summary");
  const labels = {
    loi: "LOI", offerLetter: "Offer Letter", joiningLetter: "Joining Letter",
    completion: "Completion Letter", certificate: "Certificate", bestPerformer: "Best Performer"
  };
  summary.innerHTML = `📌 Sending: <b>${selectedDocKeys.map(k => labels[k] || k).join(", ")}</b>`;
  document.getElementById("docEmailTo").value = CURRENT_DOC_INTERN?.Email || "";
  document.getElementById("docWhatsappNum").value = CURRENT_DOC_INTERN?.Phone || "";
  document.getElementById("docSendMsg").textContent = "";
  showDocStep("step3");
}

function initVerifyOffer() {
  const i = CURRENT_DOC_INTERN;
  document.getElementById("vfFullName").value = i?.Name || "";
  document.getElementById("vfEmail").value = i?.Email || "";
  document.getElementById("vfMobile").value = i?.Phone || "";
  document.getElementById("vfCurrentDate").value = new Date().toISOString().slice(0, 10);
  document.getElementById("vfJoiningDate").value = i?.JoiningDate ? new Date(i.JoiningDate).toISOString().slice(0, 10) : "";
  document.getElementById("vfDuration").value = (i?.Duration || "").includes("9") ? "9" : "6";
  document.getElementById("vfRole").value = "Software Development Intern";
  document.getElementById("vfStipend").value = "Unpaid";
  document.getElementById("vfRefSerial").value = "";
  buildVfRefNo();
  calcVerifyEndDate();
  document.getElementById("vfMsg").textContent = "";
}
function docVerifyBack() { showDocStep("step1"); }
function calcVerifyEndDate() {
  const j = document.getElementById("vfJoiningDate").value;
  const d = parseInt(document.getElementById("vfDuration").value, 10);
  const disp = document.getElementById("vfEndDateDisplay");
  const durDisp = document.getElementById("vfDurationDisplay");
  if (!j) { disp.textContent = "— Joining date select karein"; durDisp.textContent = d + " Months"; return; }
  const date = new Date(j); date.setMonth(date.getMonth() + d);
  disp.textContent = date.toISOString().slice(0, 10);
  durDisp.textContent = d + " Months";
}
function docVerifyConfirm() {
  const msg = document.getElementById("vfMsg");
  const name = document.getElementById("vfFullName").value.trim();
  const join = document.getElementById("vfJoiningDate").value;
  if (!name) { msg.textContent = "Name required"; return; }
  if (!join) { msg.textContent = "Joining date required"; return; }
  msg.textContent = "";
  generatedDocs.push({ key: "offerLetter", data: collectOfferData() });
  advanceToNextVerify("offerLetter");
}

function initVerifyLoi() {
  const i = CURRENT_DOC_INTERN;
  document.getElementById("loiFullName").value = i?.Name || "";
  document.getElementById("loiMobile").value = i?.Phone || "";
  document.getElementById("loiCurrentDate").value = new Date().toISOString().slice(0, 10);
  document.getElementById("loiJoiningDate").value = i?.JoiningDate ? new Date(i.JoiningDate).toISOString().slice(0, 10) : "";
  document.getElementById("loiDuration").value = (i?.Duration || "").includes("9") ? "9" : "6";
  document.getElementById("loiCollege").value = "";
  document.getElementById("loiRole").value = "Software Development Intern";
  calcLoiEndDate();
  document.getElementById("loiVfMsg").textContent = "";
}
function docLoiVerifyBack() { showDocStep("step1"); }
function calcLoiEndDate() {
  const j = document.getElementById("loiJoiningDate").value;
  const d = parseInt(document.getElementById("loiDuration").value, 10);
  const disp = document.getElementById("loiEndDateDisplay");
  const durDisp = document.getElementById("loiDurationDisplay");
  if (!j) { disp.textContent = "— Joining date select karein"; durDisp.textContent = d + " Months"; return; }
  const date = new Date(j); date.setMonth(date.getMonth() + d);
  disp.textContent = date.toISOString().slice(0, 10);
  durDisp.textContent = d + " Months";
}
function docLoiVerifyConfirm() {
  const msg = document.getElementById("loiVfMsg");
  const name = document.getElementById("loiFullName").value.trim();
  if (!name) { msg.textContent = "Name required"; return; }
  msg.textContent = "";
  generatedDocs.push({ key: "loi", data: collectLoiData() });
  advanceToNextVerify("loi");
}

function initVerifyJoining() {
  const i = CURRENT_DOC_INTERN;
  document.getElementById("jlFullName").value = i?.Name || "";
  document.getElementById("jlMobile").value = i?.Phone || "";
  document.getElementById("jlCurrentDate").value = new Date().toISOString().slice(0, 10);
  document.getElementById("jlJoiningDate").value = i?.JoiningDate ? new Date(i.JoiningDate).toISOString().slice(0, 10) : "";
  document.getElementById("jlRefSerial").value = "";
  buildJlRefNo();
  document.getElementById("jlVfMsg").textContent = "";
}
function docJlVerifyBack() { showDocStep("step1"); }
function docJlVerifyConfirm() {
  const msg = document.getElementById("jlVfMsg");
  const name = document.getElementById("jlFullName").value.trim();
  if (!name) { msg.textContent = "Name required"; return; }
  msg.textContent = "";
  generatedDocs.push({ key: "joiningLetter", data: collectJoiningData() });
  advanceToNextVerify("joiningLetter");
}

function initVerifyCert() {
  const i = CURRENT_DOC_INTERN;
  document.getElementById("certFullName").value = i?.Name || "";
  document.getElementById("certVfMsg").textContent = "";
}
function docCertVerifyBack() { showDocStep("step1"); }
function docCertVerifyConfirm() {
  const msg = document.getElementById("certVfMsg");
  const name = document.getElementById("certFullName").value.trim();
  if (!name) { msg.textContent = "Name required"; return; }
  msg.textContent = "";
  generatedDocs.push({ key: "certificate", data: { fullName: name } });
  advanceToNextVerify("certificate");
}

function initVerifyBp() {
  const i = CURRENT_DOC_INTERN;
  document.getElementById("bpFullName").value = i?.Name || "";
  document.getElementById("bpDate").value = new Date().toISOString().slice(0, 10);
  document.getElementById("bpVfMsg").textContent = "";
}
function docBpVerifyBack() { showDocStep("step1"); }
function docBpVerifyConfirm() {
  const msg = document.getElementById("bpVfMsg");
  const name = document.getElementById("bpFullName").value.trim();
  if (!name) { msg.textContent = "Name required"; return; }
  msg.textContent = "";
  generatedDocs.push({ key: "bestPerformer", data: { fullName: name, date: document.getElementById("bpDate").value } });
  advanceToNextVerify("bestPerformer");
}

function initVerifyCompletion() {
  const i = CURRENT_DOC_INTERN;
  document.getElementById("clFullName").value = i?.Name || "";
  document.getElementById("clCollege").value = "";
  document.getElementById("clRole").value = "Software Development Intern";
  document.getElementById("clJoiningDate").value = i?.JoiningDate ? new Date(i.JoiningDate).toISOString().slice(0, 10) : "";
  document.getElementById("clDuration").value = (i?.Duration || "").includes("9") ? "9" : "6";
  document.getElementById("clRefSerial").value = "";
  setClProjectCount(4);
  buildClRefNo();
  calcClEndDate();
  document.getElementById("clVfMsg").textContent = "";
}
function docClVerifyBack() { showDocStep("step1"); }
function calcClEndDate() {
  const j = document.getElementById("clJoiningDate").value;
  const d = parseInt(document.getElementById("clDuration").value, 10);
  const disp = document.getElementById("clEndDateDisplay");
  const durDisp = document.getElementById("clDurationDisplay");
  if (!j) { disp.textContent = "— Joining date select karein"; durDisp.textContent = d + " Months"; return; }
  const date = new Date(j); date.setMonth(date.getMonth() + d);
  disp.textContent = date.toISOString().slice(0, 10);
  durDisp.textContent = d + " Months";
}
function setClProjectCount(n) {
  clProjectCount = n;
  document.querySelectorAll("#clProjectCountBtns .clPCBtns").forEach((b, i) => b.classList.toggle("active", i === n - 1));
  const wrap = document.getElementById("clProjectsWrap");
  if (!wrap) return;
  const existing = Array.from(wrap.querySelectorAll(".clProjectRow"));
  while (existing.length > n) { const row = existing.pop(); row.remove(); }
  for (let i = existing.length; i < n; i++) {
    const row = document.createElement("div");
    row.className = "clProjectRow";
    row.innerHTML = `
      <input type="text" placeholder="Project ${i + 1} name" class="clProjectName" />
      <input type="text" placeholder="Tech / description" class="clProjectDesc" />
    `;
    wrap.appendChild(row);
  }
}
function docClVerifyConfirm() {
  const msg = document.getElementById("clVfMsg");
  const name = document.getElementById("clFullName").value.trim();
  if (!name) { msg.textContent = "Name required"; return; }
  msg.textContent = "";
  generatedDocs.push({ key: "completion", data: collectCompletionData() });
  advanceToNextVerify("completion");
}

function advanceToNextVerify(currentKey) {
  const remaining = selectedDocKeys.filter(k => !generatedDocs.some(g => g.key === k));
  if (!remaining.length) { generateDocsAndShowStep2(); return; }
  const next = remaining[0];
  if (next === "offerLetter") { showDocStep("verify"); initVerifyOffer(); }
  else if (next === "loi") { showDocStep("verifyLoi"); initVerifyLoi(); }
  else if (next === "joiningLetter") { showDocStep("verifyJoining"); initVerifyJoining(); }
  else if (next === "certificate") { showDocStep("verifyCert"); initVerifyCert(); }
  else if (next === "bestPerformer") { showDocStep("verifyBp"); initVerifyBp(); }
  else if (next === "completion") { showDocStep("verifyCompletion"); initVerifyCompletion(); }
}

function collectOfferData() {
  return {
    fullName: document.getElementById("vfFullName").value.trim(),
    email: document.getElementById("vfEmail").value.trim(),
    mobile: document.getElementById("vfMobile").value.trim(),
    currentDate: document.getElementById("vfCurrentDate").value,
    role: document.getElementById("vfRole").value.trim(),
    joiningDate: document.getElementById("vfJoiningDate").value,
    duration: document.getElementById("vfDuration").value,
    stipend: document.getElementById("vfStipend").value,
    refNo: document.getElementById("vfRefNo").value,
    endDate: document.getElementById("vfEndDateDisplay").textContent
  };
}
function collectLoiData() {
  return {
    fullName: document.getElementById("loiFullName").value.trim(),
    mobile: document.getElementById("loiMobile").value.trim(),
    currentDate: document.getElementById("loiCurrentDate").value,
    college: document.getElementById("loiCollege").value.trim(),
    role: document.getElementById("loiRole").value.trim(),
    joiningDate: document.getElementById("loiJoiningDate").value,
    duration: document.getElementById("loiDuration").value,
    endDate: document.getElementById("loiEndDateDisplay").textContent
  };
}
function collectJoiningData() {
  return {
    fullName: document.getElementById("jlFullName").value.trim(),
    mobile: document.getElementById("jlMobile").value.trim(),
    currentDate: document.getElementById("jlCurrentDate").value,
    joiningDate: document.getElementById("jlJoiningDate").value,
    refNo: document.getElementById("jlRefNo").value
  };
}
function collectCompletionData() {
  const projects = [];
  document.querySelectorAll("#clProjectsWrap .clProjectRow").forEach(r => {
    const name = r.querySelector(".clProjectName")?.value.trim();
    const desc = r.querySelector(".clProjectDesc")?.value.trim();
    if (name) projects.push({ name, desc });
  });
  return {
    fullName: document.getElementById("clFullName").value.trim(),
    gender: document.getElementById("clGender").value,
    college: document.getElementById("clCollege").value.trim(),
    role: document.getElementById("clRole").value.trim(),
    duration: document.getElementById("clDuration").value,
    joiningDate: document.getElementById("clJoiningDate").value,
    endDate: document.getElementById("clEndDateDisplay").textContent,
    projects,
    refNo: document.getElementById("clRefNo").value
  };
}

async function generateDocsAndShowStep2() {
  showLoader("Generating documents...");
  try {
    const data = await apiPOST({
      action: "adminGenerateDocuments",
      adminId: admin.adminId, adminPass: admin.adminPass,
      internId: CURRENT_DOC_INTERN.InternID,
      docs: generatedDocs
    });
    if (!data.success) { toast(data.message || "Failed", "error"); return; }
    const list = document.getElementById("docLinkDocList");
    const links = Array.isArray(data.links) ? data.links : (Array.isArray(data.docLinks) ? data.docLinks : []);
    list.innerHTML = links.map(l => `
      <div class="selectedSummary" style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
        <span>📄 ${escapeHTML(l.label)}</span>
        <a href="${escapeHTML(l.url)}" target="_blank" class="btn smallBtn">Open</a>
      </div>
    `).join("");
    showDocStep("step2");
  } catch (e) { toast("Error: " + e.message, "error"); }
  finally { hideLoader(); }
}

async function submitSendDocs() {
  const email = document.getElementById("docEmailTo").value.trim();
  const msg = document.getElementById("docSendMsg");
  if (!email) { msg.textContent = "Email required"; msg.className = "formMsg error"; return; }
  showLoader("Sending...");
  try {
    const data = await apiPOST({
      action: "adminSendDocumentsEmail",
      adminId: admin.adminId, adminPass: admin.adminPass,
      internId: CURRENT_DOC_INTERN.InternID,
      email, docs: generatedDocs, docKeys: selectedDocKeys
    });
    if (data.success) {
      msg.textContent = "✅ Sent";
      msg.className = "formMsg success";
      toast("Sent ✅", "success");
      setTimeout(closeSendDocModal, 1200);
    } else { msg.textContent = data.message || "Failed"; msg.className = "formMsg error"; }
  } catch (e) { msg.textContent = "Error: " + e.message; msg.className = "formMsg error"; }
  finally { hideLoader(); }
}

function sendViaWhatsApp() {
  const num = document.getElementById("docWhatsappNum").value.trim();
  const msg = document.getElementById("docSendMsg");
  if (!num) { msg.textContent = "Phone required"; msg.className = "formMsg error"; return; }
  const link = generatedDocs[0]?.url || "";
  const text = encodeURIComponent(`Hi ${CURRENT_DOC_INTERN.Name}, here is your document: ${link}`);
  const clean = num.replace(/[^\d]/g, "");
  window.open(`https://wa.me/${clean}?text=${text}`, "_blank");
  msg.textContent = "✅ WhatsApp opened";
  msg.className = "formMsg success";
}

// ============ NOTIFICATIONS ============
function toggleNotifDropdown(e) {
  e.stopPropagation();
  const dd = document.getElementById("notifDropdown");
  if (dd) dd.classList.toggle("open");
}
document.addEventListener("click", function (e) {
  if (!e.target.closest(".notifWrap")) {
    const dd = document.getElementById("notifDropdown");
    if (dd) dd.classList.remove("open");
  }
});
async function refreshNotifications(e) {
  e?.stopPropagation();
  const btn = document.getElementById("notifRefreshBtn");
  const body = document.getElementById("notifBody");
  const chip = document.getElementById("notifTotalChip");
  const last = document.getElementById("notifLastUpdated");
  const badge = document.getElementById("notifBadge");

  btn?.classList.add("spinning");
  body.innerHTML = `
    <div class="notifSkeleton"><div class="skeletonCircle"></div><div style="flex:1;"><div class="skeletonLine" style="width:70%;"></div><div class="skeletonLine" style="width:40%;"></div></div></div>
  `;
  try {
    const data = await apiGET({
      action: "adminGetNotifications",
      adminId: admin.adminId, adminPass: admin.adminPass
    });
    if (!data.success) {
      body.innerHTML = `<div class="notifEmpty"><span>⚠️</span>${escapeHTML(data.message || "Failed")}</div>`;
      return;
    }
    const notifs = Array.isArray(data.notifications) ? data.notifications : [];
    const total = notifs.length;
    chip.textContent = `${total} total`;
    last.textContent = new Date().toLocaleTimeString();
    if (total > 0) {
      badge.textContent = total > 99 ? "99+" : total;
      badge.classList.remove("hidden");
    } else badge.classList.add("hidden");
    if (!total) {
      body.innerHTML = `<div class="notifEmpty"><span>🔔</span>No new notifications</div>`;
      return;
    }
    const groups = {};
    notifs.forEach(n => {
      const key = n.type || "other";
      if (!groups[key]) groups[key] = [];
      groups[key].push(n);
    });
    const groupLabels = { sub: "Submissions", join: "Enrollments", edit: "Edit Requests", other: "Other" };
    const groupIcons = { sub: "✅", join: "👤", edit: "✏️", other: "🔔" };
    body.innerHTML = Object.entries(groups).map(([key, items]) => `
      <div class="notifGroup">
        <div class="notifGroupLabel">${groupLabels[key] || key}</div>
        ${items.map(n => `
          <div class="notifItem" onclick="handleNotifClick('${escapeHTML(n.type)}', '${escapeHTML(n.refId || "")}')">
            <div class="notifIcon ${escapeHTML(key)}">${groupIcons[key] || "🔔"}</div>
            <div class="notifText">
              <div class="notifItemTitle">${escapeHTML(n.title || "Notification")}</div>
              <div class="notifItemSub">${escapeHTML(n.subtitle || "")}</div>
            </div>
            <div class="notifArrow">→</div>
          </div>
        `).join("")}
      </div>
    `).join("");
  } catch (e) {
    body.innerHTML = `<div class="notifEmpty"><span>⚠️</span>${escapeHTML(e.message || "Failed")}</div>`;
  } finally { btn?.classList.remove("spinning"); }
}
function handleNotifClick(type, refId) {
  document.getElementById("notifDropdown")?.classList.remove("open");
  if (type === "sub") switchPage("subsPage", document.querySelector("#adminNav a[onclick*='subsPage']"));
  else if (type === "join") switchPage("batchPage", document.querySelector("#adminNav a[onclick*='batchPage']"));
  else if (type === "edit") switchPage("editRequestsPage", document.querySelector("#adminNav a[onclick*='editRequestsPage']"));
}

// ============ REF NUMBER BUILDERS ============
function buildAstRefNo(serialInputId, prefixElId, previewElId, hiddenInputId) {
  const today = new Date();
  const yr = today.getFullYear();
  const nextYr = String(yr + 1).slice(-2);
  const session = String(yr).slice(-2) + "-" + nextYr;
  const batchN = (CURRENT_DOC_INTERN?.BatchName || CURRENT_DOC_INTERN?.batchName || "").toLowerCase();
  let branch = "TC";
  if (batchN.includes("bansi") || batchN.includes("bn")) branch = "BN";
  else if (batchN.includes("ramdev") || batchN.includes("rdb")) branch = "RDB";
  const prefix = `AST${session}/INS/ME/${branch}`;
  const serial = document.getElementById(serialInputId)?.value.trim() || "";
  const prefixEl = document.getElementById(prefixElId);
  const previewEl = document.getElementById(previewElId);
  const hiddenEl = document.getElementById(hiddenInputId);
  if (prefixEl) prefixEl.innerText = prefix;
  const full = serial ? prefix + serial : "";
  if (previewEl) previewEl.innerText = full || "— Serial number daalo";
  if (hiddenEl) hiddenEl.value = full;
}
function buildClRefNo() { buildAstRefNo("clRefSerial", "clRefAutoPrefix", "clRefPreview", "clRefNo"); }
function buildVfRefNo() { buildAstRefNo("vfRefSerial", "vfRefAutoPrefix", "vfRefPreview", "vfRefNo"); }
function buildJlRefNo() { buildAstRefNo("jlRefSerial", "jlRefAutoPrefix", "jlRefPreview", "jlRefNo"); }

// ============ AUTO INIT ============
if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", () => {
    if (document.getElementById("adminNav")) init();
  });
} else {
  if (document.getElementById("adminNav")) init();
}